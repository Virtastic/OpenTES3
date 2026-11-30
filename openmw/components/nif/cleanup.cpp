#include "cleanup.hpp"

#include <algorithm>
#include <array>
#include <cstdint>
#include <cstring>
#include <numeric>
#include <unordered_map>
#include <unordered_set>

#include "base.hpp"
#include "controller.hpp"
#include "data.hpp"
#include "effect.hpp"
#include "niffile.hpp"
#include "node.hpp"
#include "property.hpp"

namespace Nif
{
    namespace
    {
        bool cleanTriangles(NiTriShapeData& data, CleanupStats& stats)
        {
            std::vector<unsigned short>& tris = data.mTriangles;
            const std::size_t numVerts = data.mVertices.size();
            std::size_t out = 0;
            const std::size_t whole = tris.size() - tris.size() % 3;
            for (std::size_t i = 0; i < whole; i += 3)
            {
                const unsigned short a = tris[i], b = tris[i + 1], c = tris[i + 2];
                bool keep = a != b && b != c && a != c && a < numVerts && b < numVerts && c < numVerts;
                if (keep)
                {
                    const osg::Vec3f& va = data.mVertices[a];
                    const osg::Vec3f& vb = data.mVertices[b];
                    const osg::Vec3f& vc = data.mVertices[c];
                    keep = !(va == vb || vb == vc || va == vc);
                }
                if (!keep)
                {
                    ++stats.mDegenerateTriangles;
                    continue;
                }
                tris[out++] = a;
                tris[out++] = b;
                tris[out++] = c;
            }
            const bool changed = out != tris.size();
            tris.resize(out);
            data.mNumTriangles = static_cast<uint16_t>(out / 3);
            return changed;
        }

        // Exact comparison through the bits: -0 and +0 are one value, as with ==.
        uint32_t floatBits(float f)
        {
            uint32_t u;
            std::memcpy(&u, &f, sizeof(u));
            return (u & 0x7fffffffu) == 0 ? 0u : u;
        }

        bool isNan(float f)
        {
            return f != f;
        }

        // Every attribute the renderer reads per vertex, compared exactly. Attribute arrays that do
        // not cover every vertex make the caller fall back to index identity.
        struct VertexAttributes
        {
            const NiTriShapeData& mData;
            bool mNormals, mColors;

            bool equal(unsigned short a, unsigned short b) const
            {
                if (a == b)
                    return true;
                const auto eq = [](float x, float y) { return floatBits(x) == floatBits(y) && !isNan(x); };
                for (int k = 0; k < 3; ++k)
                    if (!eq(mData.mVertices[a][k], mData.mVertices[b][k]))
                        return false;
                if (mNormals)
                    for (int k = 0; k < 3; ++k)
                        if (!eq(mData.mNormals[a][k], mData.mNormals[b][k]))
                            return false;
                if (mColors)
                    for (int k = 0; k < 4; ++k)
                        if (!eq(mData.mColors[a][k], mData.mColors[b][k]))
                            return false;
                for (const auto& uv : mData.mUVList)
                    for (int k = 0; k < 2; ++k)
                        if (!eq(uv[a][k], uv[b][k]))
                            return false;
                return true;
            }
        };

        // Which shapes the repeated-triangle rule may touch (OT3-1015): every NiTriShape reached
        // from a root, and whether it was reached inside a RootCollisionNode or more than once.
        struct ShapeReach
        {
            bool mInCollision = false;
            unsigned mTimes = 0;
        };

        // A node reached along two paths is walked on both, so its shapes count twice; the path
        // set only stops a cycle (the reader does not refuse one), and the depth a runaway.
        void reachShapes(NiAVObject& obj, bool inCollision, std::unordered_map<NiTriShape*, ShapeReach>& shapes,
            std::unordered_set<const NiAVObject*>& path, unsigned depth)
        {
            if (obj.mRecordType == RC_NiTriShape)
            {
                ShapeReach& r = shapes[static_cast<NiTriShape*>(&obj)];
                r.mInCollision = r.mInCollision || inCollision;
                ++r.mTimes;
                return;
            }
            auto* node = dynamic_cast<NiNode*>(&obj);
            if (node == nullptr || depth > 64 || !path.insert(&obj).second)
                return;
            inCollision = inCollision || obj.mRecordType == RC_RootCollisionNode;
            for (auto& child : node->mChildren)
                if (!child.empty())
                    reachShapes(child.get(), inCollision, shapes, path, depth + 1);
            path.erase(&obj);
        }

        void dropRepeatedInShapes(NIFFile& file, CleanupStats& stats)
        {
            std::unordered_map<const NiGeometryData*, unsigned> dataUses;
            for (const auto& rec : file.mRecords)
                if (auto* geom = dynamic_cast<const NiGeometry*>(rec.get()); geom && !geom->mData.empty())
                    ++dataUses[geom->mData.getPtr()];

            std::unordered_map<NiTriShape*, ShapeReach> shapes;
            std::unordered_set<const NiAVObject*> path;
            for (Record* root : file.mRoots)
                if (auto* obj = dynamic_cast<NiAVObject*>(root))
                    reachShapes(*obj, false, shapes, path, 0);

            for (auto& [shape, reach] : shapes)
            {
                if (reach.mInCollision || reach.mTimes != 1 || shape->mParents.size() > 1 || !shape->mSkin.empty()
                    || shape->mData.empty() || shape->mData->mRecordType != RC_NiTriShapeData
                    || dataUses[shape->mData.getPtr()] != 1)
                    continue;
                auto& data = static_cast<NiTriShapeData&>(shape->mData.get());
                stats.mRepeatedTriangles += Nif::dropRepeatedTriangles(data, !shape->mController.empty());
            }
        }

        bool hasAttachments(const NiAVObject& obj)
        {
            return !obj.mController.empty() || !obj.mExtra.empty() || !obj.mExtraList.empty()
                || !obj.mCollision.empty() || obj.mIsBone;
        }

        bool isRemovable(const NiAVObject& obj)
        {
            if (hasAttachments(obj))
                return false;
            if (obj.mRecordType == RC_NiTriShape)
            {
                const auto& shape = static_cast<const NiTriShape&>(obj);
                if (!shape.mSkin.empty())
                    return false;
                if (shape.mData.empty())
                    return true;
                const auto& data = static_cast<const NiTriShapeData&>(shape.mData.get());
                return data.mTriangles.empty();
            }
            if (obj.mRecordType == RC_NiNode)
            {
                const auto& node = static_cast<const NiNode&>(obj);
                if (!obj.mName.empty())
                    return false;
                if (!node.mEffects.empty())
                    return false;
                return std::all_of(node.mChildren.begin(), node.mChildren.end(), [](const auto& c) { return c.empty(); });
            }
            return false;
        }

        // Which property record of each type is in effect on the way down.
        using Effective = std::unordered_map<int, const NiProperty*>;

        void dedupeProperties(NiAVObject& obj, Effective& effective, CleanupStats& stats)
        {
            auto& props = obj.mProperties;
            props.erase(std::remove_if(props.begin(), props.end(),
                            [&](const RecordPtrT<NiProperty>& p) {
                                if (p.empty() || p->mRecordType == RC_NiTexturingProperty || !p->mController.empty())
                                    return false;
                                auto it = effective.find(p->mRecordType);
                                if (it == effective.end() || it->second != p.getPtr())
                                    return false;
                                ++stats.mRedundantProperties;
                                return true;
                            }),
                props.end());
            for (const auto& p : props)
                if (!p.empty())
                    effective[p->mRecordType] = p.getPtr();
        }

        void walk(NiAVObject& obj, Effective effective, bool mayRemoveNodes, CleanupStats& stats)
        {
            dedupeProperties(obj, effective, stats);

            if (obj.mRecordType != RC_NiNode && obj.mRecordType != RC_RootCollisionNode)
            {
                // Other node types (switch, LOD, billboard...) still get their subtree cleaned,
                // but never lose a child: some of them address children by index.
                if (auto* node = dynamic_cast<NiNode*>(&obj))
                    for (auto& child : node->mChildren)
                        if (!child.empty())
                            walk(child.get(), effective, mayRemoveNodes, stats);
                return;
            }

            auto& node = static_cast<NiNode&>(obj);
            for (auto& child : node.mChildren)
                if (!child.empty())
                    walk(child.get(), effective, mayRemoveNodes, stats);

            if (!mayRemoveNodes)
                return;

            auto& children = node.mChildren;
            children.erase(std::remove_if(children.begin(), children.end(),
                               [&](NiAVObjectPtr& child) {
                                   if (child.empty() || !isRemovable(child.get()))
                                       return false;
                                   // A node with two parents stays: the other one still draws it.
                                   if (child->mParents.size() > 1)
                                       return false;
                                   if (child->mRecordType == RC_NiTriShape)
                                       ++stats.mEmptyShapes;
                                   else
                                       ++stats.mEmptyNodes;
                                   auto& parents = child->mParents;
                                   parents.erase(std::remove(parents.begin(), parents.end(), &node), parents.end());
                                   return true;
                               }),
                children.end());
        }

        bool fileHasOutsidePointers(const NIFFile& file)
        {
            for (const auto& rec : file.mRecords)
            {
                const Record* r = rec.get();
                if (r == nullptr)
                    continue;
                if (dynamic_cast<const NiTimeController*>(r) || dynamic_cast<const NiDynamicEffect*>(r)
                    || dynamic_cast<const NiParticles*>(r) || r->mRecordType == RC_NiSkinInstance)
                    return true;
            }
            return false;
        }
    }

    CleanupStats cleanupFile(NIFFile& file)
    {
        CleanupStats stats;
        if (file.mVersion > NIFFile::VER_MW)
            return stats;

        for (const auto& rec : file.mRecords)
            if (rec && rec->mRecordType == RC_NiTriShapeData)
                cleanTriangles(static_cast<NiTriShapeData&>(*rec), stats);

        dropRepeatedInShapes(file, stats);

        const bool mayRemoveNodes = !fileHasOutsidePointers(file);
        for (Record* root : file.mRoots)
            if (auto* obj = dynamic_cast<NiAVObject*>(root))
                walk(*obj, Effective(), mayRemoveNodes, stats);
        return stats;
    }

    std::size_t dropRepeatedTriangles(NiTriShapeData& data, bool sameIndicesOnly)
    {
        std::vector<unsigned short>& tris = data.mTriangles;
        const std::size_t numVerts = data.mVertices.size();
        const std::size_t numTris = tris.size() / 3;
        if (numTris < 2)
            return 0;

        // Index identity when an attribute array does not cover every vertex (never in retail).
        const bool normals = data.mNormals.size() == numVerts;
        const bool colors = data.mColors.size() == numVerts;
        bool uvs = true;
        for (const auto& uv : data.mUVList)
            uvs = uvs && uv.size() == numVerts;
        sameIndicesOnly = sameIndicesOnly || (!normals && !data.mNormals.empty())
            || (!colors && !data.mColors.empty()) || !uvs;
        const VertexAttributes attrs{ data, normals, colors };

        // Each triangle's corner positions as bits, rotated so the smallest position comes first
        // (the winding stays), hashed. Only triangles with equal hashes can be copies, and the
        // corners are then compared in full, so a hash collision costs a comparison, never a
        // wrong drop. A triangle with a NaN corner, an out-of-range index or two corners at one
        // position takes no part.
        std::vector<std::pair<uint64_t, uint32_t>> order; // (hash, triangle), sorted: runs in triangle order
        order.reserve(numTris);
        std::vector<uint8_t> firstCorner(numTris, 0);
        for (std::size_t t = 0; t < numTris; ++t)
        {
            const unsigned short* c = &tris[3 * t];
            if (c[0] >= numVerts || c[1] >= numVerts || c[2] >= numVerts)
                continue;
            std::array<std::array<uint32_t, 3>, 3> pos;
            bool nan = false;
            for (int i = 0; i < 3; ++i)
                for (int k = 0; k < 3; ++k)
                {
                    const float f = data.mVertices[c[i]][k];
                    nan = nan || isNan(f);
                    pos[i][k] = floatBits(f);
                }
            if (nan || pos[0] == pos[1] || pos[1] == pos[2] || pos[0] == pos[2])
                continue;
            int first = 0;
            for (int i = 1; i < 3; ++i)
                if (pos[i] < pos[first])
                    first = i;
            firstCorner[t] = static_cast<uint8_t>(first);
            uint64_t h = 0x9e3779b97f4a7c15ull;
            for (int i = 0; i < 3; ++i)
                for (uint32_t bits : pos[(first + i) % 3])
                {
                    h ^= bits;
                    h *= 0xff51afd7ed558ccdull;
                    h ^= h >> 32;
                }
            order.emplace_back(h, static_cast<uint32_t>(t));
        }
        const auto corner = [&](uint32_t t, int i) { return tris[3 * t + (firstCorner[t] + i) % 3]; };
        // Almost every shape has no two equal hashes: a flat open-addressing pass proves it and
        // skips the sort (OT3-1015 boot cost).
        {
            std::size_t size = 16;
            while (size < 2 * order.size())
                size *= 2;
            std::vector<uint64_t> table(size, 0);
            bool candidates = false;
            for (const auto& [hash, t] : order)
            {
                const uint64_t h = hash == 0 ? 1 : hash;
                std::size_t at = static_cast<std::size_t>(h) & (size - 1);
                while (table[at] != 0 && table[at] != h)
                    at = (at + 1) & (size - 1);
                if (table[at] == h)
                {
                    candidates = true;
                    break;
                }
                table[at] = h;
            }
            if (!candidates)
                return 0;
        }
        std::sort(order.begin(), order.end());

        std::vector<bool> drop(numTris, false);
        std::size_t dropped = 0;
        for (std::size_t run = 0; run < order.size();)
        {
            std::size_t end = run + 1;
            while (end < order.size() && order[end].first == order[run].first)
                ++end;
            // In triangle order: each one is a repeat when it matches an earlier one kept.
            for (std::size_t i = run + 1; i < end; ++i)
            {
                const uint32_t ti = order[i].second;
                for (std::size_t j = run; j < i; ++j)
                {
                    const uint32_t tj = order[j].second;
                    if (drop[tj])
                        continue;
                    bool same = true;
                    for (int k = 0; k < 3 && same; ++k)
                        same = sameIndicesOnly ? corner(ti, k) == corner(tj, k)
                                               : attrs.equal(corner(ti, k), corner(tj, k));
                    if (same)
                    {
                        drop[ti] = true;
                        ++dropped;
                        break;
                    }
                }
            }
            run = end;
        }
        if (dropped == 0)
            return 0;

        std::size_t out = 0;
        for (std::size_t t = 0; t < numTris; ++t)
        {
            if (drop[t])
                continue;
            for (int k = 0; k < 3; ++k)
                tris[out + k] = tris[3 * t + k];
            out += 3;
        }
        tris.resize(out);
        data.mNumTriangles = static_cast<uint16_t>(out / 3);
        return dropped;
    }
}
