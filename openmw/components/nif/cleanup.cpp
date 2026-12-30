#include "cleanup.hpp"

#include <algorithm>
#include <array>
#include <cstdint>
#include <cmath>
#include <cstring>
#include <map>
#include <numeric>
#include <string_view>
#include <unordered_map>
#include <unordered_set>

#include "base.hpp"
#include "controller.hpp"
#include "data.hpp"
#include "effect.hpp"
#include "facenormals.hpp"
#include "niffile.hpp"
#include "node.hpp"
#include "property.hpp"
#include "smoothnormals.hpp"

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
                // OT3-2480: the collision's own copy goes through the same rule, as it did before the repair.
                if (shape->mCollisionData != nullptr)
                    Nif::dropRepeatedTriangles(*shape->mCollisionData, !shape->mController.empty());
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

        // ---------------------------------------------------------------- OT3-1131: node collapse

        // SceneManager's CanOptimizeCallback reserved names (components/resource/scenemanager.cpp,
        // makeSortedReservedNames), each also with "Tri " in front, matched as a prefix in any case:
        // nodes the engine finds by name. Kept in step by hand; a node of such a name is never collapsed.
        constexpr std::string_view sReservedNames[] = { "Head", "Neck", "Chest", "Groin", "Right Hand", "Left Hand",
            "Right Wrist", "Left Wrist", "Shield Bone", "Right Forearm", "Left Forearm", "Right Upper Arm",
            "Left Upper Arm", "Right Foot", "Left Foot", "Right Ankle", "Left Ankle", "Right Knee", "Left Knee",
            "Right Upper Leg", "Left Upper Leg", "Right Clavicle", "Left Clavicle", "Weapon Bone", "Tail", "Bip01",
            "Root Bone", "BoneOffset", "AttachLight", "Arrow", "Camera", "Collision", "Right_Wrist", "Left_Wrist",
            "Shield_Bone", "Right_Forearm", "Left_Forearm", "Right_Upper_Arm", "Left_Clavicle", "Weapon_Bone",
            "Root_Bone" };

        char asciiLower(char c)
        {
            return c >= 'A' && c <= 'Z' ? static_cast<char>(c - 'A' + 'a') : c;
        }

        bool ciStartsWith(std::string_view s, std::string_view prefix)
        {
            if (s.size() < prefix.size())
                return false;
            for (std::size_t i = 0; i < prefix.size(); ++i)
                if (asciiLower(s[i]) != asciiLower(prefix[i]))
                    return false;
            return true;
        }

        bool isLookedUpName(std::string_view name)
        {
            if (name.empty())
                return false;
            if (name.size() == 12 && ciStartsWith(name, "Bounding Box"))
                return true;
            for (std::string_view r : sReservedNames)
            {
                if (ciStartsWith(name, r))
                    return true;
                if (ciStartsWith(name, "Tri ") && ciStartsWith(name.substr(4), r))
                    return true;
            }
            return false;
        }

        // nifosg applies these to the node's own state set (NifOsg::Loader handleProperty); the
        // material, vertex colour, specular and alpha properties are collected down the chain onto
        // each shape, the nearest of each type winning, wherever they sit.
        bool isNodeLevelProperty(int type)
        {
            return type == RC_NiTexturingProperty || type == RC_NiZBufferProperty || type == RC_NiStencilProperty
                || type == RC_NiWireframeProperty || type == RC_NiFogProperty;
        }

        bool isGeometryLeaf(const NiAVObject& obj)
        {
            return obj.mRecordType == RC_NiTriShape || obj.mRecordType == RC_NiTriStrips;
        }

        // NiTransform::toMatrix() as the 4x4 rows of an osg::Matrixf (row 3 is the translation).
        using Rows = std::array<std::array<float, 4>, 4>;

        Rows toRows(const NiTransform& t)
        {
            Rows m{};
            for (int i = 0; i < 4; ++i)
                m[i][i] = 1.f;
            m[3][0] = t.mTranslation.x();
            m[3][1] = t.mTranslation.y();
            m[3][2] = t.mTranslation.z();
            for (int i = 0; i < 3; ++i)
                for (int j = 0; j < 3; ++j)
                    m[j][i] = t.mRotation.mValues[i][j] * t.mScale;
            return m;
        }

        // lhs x rhs, each element added term by term in float as osg's Matrix_implementation
        // INNER_PRODUCT does (postMult, which `transform *= parent` calls in NifBullet).
        Rows multiply(const Rows& a, const Rows& b)
        {
            Rows out{};
            for (int r = 0; r < 4; ++r)
                for (int c = 0; c < 4; ++c)
                {
                    const float p0 = a[r][0] * b[0][c];
                    const float p1 = a[r][1] * b[1][c];
                    const float p2 = a[r][2] * b[2][c];
                    const float p3 = a[r][3] * b[3][c];
                    out[r][c] = ((p0 + p1) + p2) + p3;
                }
            return out;
        }

        // A transform whose toMatrix() is exactly `m` (x * 1.f == x, bit for bit).
        NiTransform fromRows(const Rows& m)
        {
            NiTransform t;
            for (int i = 0; i < 3; ++i)
                for (int j = 0; j < 3; ++j)
                    t.mRotation.mValues[i][j] = m[j][i];
            t.mTranslation = osg::Vec3f(m[3][0], m[3][1], m[3][2]);
            t.mScale = 1.f;
            return t;
        }

        bool mayCollapse(const NiNode& node, const std::unordered_set<const Record*>& roots)
        {
            if (node.mRecordType != RC_NiNode || roots.count(&node) != 0 || node.mParents.size() != 1)
                return false;
            if (hasAttachments(node) || !node.mEffects.empty() || node.isHidden() || isLookedUpName(node.mName))
                return false;
            for (const auto& child : node.mChildren)
            {
                if (child.empty())
                    continue;
                if (!isGeometryLeaf(child.get()) || child->mParents.size() != 1)
                    return false;
            }
            for (const auto& p : node.mProperties)
            {
                if (p.empty() || !isNodeLevelProperty(p->mRecordType))
                    continue;
                for (const auto& child : node.mChildren)
                    if (!child.empty())
                        for (const auto& q : child->mProperties)
                            if (!q.empty() && q->mRecordType == p->mRecordType && q.getPtr() != p.getPtr())
                                return false;
            }
            return true;
        }

        std::size_t collapseUnder(NiNode& parent, const std::unordered_set<const Record*>& roots,
            std::unordered_set<const NiAVObject*>& path, unsigned depth)
        {
            if (depth > 64 || parent.mRecordType == RC_RootCollisionNode || !path.insert(&parent).second)
                return 0;
            std::size_t collapsed = 0;
            // Children first, so a chain collapses bottom up in NifBullet's multiplication order.
            for (auto& child : parent.mChildren)
                if (!child.empty())
                    if (auto* node = dynamic_cast<NiNode*>(&child.get()))
                        collapsed += collapseUnder(*node, roots, path, depth + 1);
            path.erase(&parent);
            if (parent.mRecordType != RC_NiNode)
                return collapsed;

            auto& children = parent.mChildren;
            for (std::size_t k = 0; k < children.size(); ++k)
            {
                if (children[k].empty())
                    continue;
                auto* node = dynamic_cast<NiNode*>(&children[k].get());
                if (node == nullptr || !mayCollapse(*node, roots))
                    continue;
                const Rows nodeRows = toRows(node->mTransform);
                std::vector<NiAVObjectPtr> moved;
                for (auto& grandchild : node->mChildren)
                {
                    if (grandchild.empty())
                        continue;
                    NiAVObject& obj = grandchild.get();
                    NiPropertyList pushed;
                    for (const auto& p : node->mProperties)
                    {
                        if (p.empty())
                            continue;
                        const bool has = std::any_of(obj.mProperties.begin(), obj.mProperties.end(),
                            [&](const auto& q) { return !q.empty() && q->mRecordType == p->mRecordType; });
                        if (!has)
                            pushed.push_back(p);
                    }
                    obj.mProperties.insert(obj.mProperties.begin(), pushed.begin(), pushed.end());
                    obj.mTransform = fromRows(multiply(toRows(obj.mTransform), nodeRows));
                    obj.mParents.assign(1, &parent);
                    moved.push_back(grandchild);
                }
                node->mChildren.clear();
                node->mParents.clear();
                children.erase(children.begin() + static_cast<std::ptrdiff_t>(k));
                children.insert(children.begin() + static_cast<std::ptrdiff_t>(k), moved.begin(), moved.end());
                k += moved.size();
                --k;
                ++collapsed;
            }
            return collapsed;
        }

        // ---------------------------------------------------------------- OT3-1131: geometry repair

        constexpr double sSliverRel = 1e-6;
        constexpr double sSeamEps = 0.01;

        struct D3
        {
            double x, y, z;
        };
        D3 d3(const osg::Vec3f& v)
        {
            return { v.x(), v.y(), v.z() };
        }
        D3 minus(const D3& a, const D3& b)
        {
            return { a.x - b.x, a.y - b.y, a.z - b.z };
        }
        D3 crossD(const D3& a, const D3& b)
        {
            return { a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x };
        }
        double len2(const D3& a)
        {
            return a.x * a.x + a.y * a.y + a.z * a.z;
        }

        struct ShapeRole
        {
            bool mDrawn = false; // reached outside any RootCollisionNode
            bool mInCollision = false;
            bool mAlpha = false; // an alpha property with blending or testing on is in effect
            unsigned mTimes = 0;
        };

        void roleWalk(NiAVObject& obj, bool inCollision, bool alpha, std::unordered_map<NiTriShape*, ShapeRole>& roles,
            std::unordered_set<const NiAVObject*>& path, unsigned depth)
        {
            for (const auto& p : obj.mProperties)
                if (!p.empty() && p->mRecordType == RC_NiAlphaProperty)
                    alpha = (static_cast<const NiAlphaProperty&>(p.get()).mFlags & 0x201) != 0;
            if (obj.mRecordType == RC_NiTriShape)
            {
                ShapeRole& r = roles[static_cast<NiTriShape*>(&obj)];
                ++r.mTimes;
                (inCollision ? r.mInCollision : r.mDrawn) = true;
                r.mAlpha = r.mAlpha || alpha;
                return;
            }
            auto* node = dynamic_cast<NiNode*>(&obj);
            if (node == nullptr || depth > 64 || !path.insert(&obj).second)
                return;
            inCollision = inCollision || obj.mRecordType == RC_RootCollisionNode;
            for (auto& child : node->mChildren)
                if (!child.empty())
                    roleWalk(child.get(), inCollision, alpha, roles, path, depth + 1);
            path.erase(&obj);
        }

        struct Tri
        {
            unsigned short a, b, c;
            std::size_t index;
        };

        // The triangles the rules judge: in range, three distinct indices at three distinct positions.
        std::vector<Tri> validTriangles(const NiTriShapeData& data)
        {
            std::vector<Tri> out;
            const auto& t = data.mTriangles;
            const std::size_t nv = data.mVertices.size();
            for (std::size_t i = 0; i + 2 < t.size(); i += 3)
            {
                const unsigned short a = t[i], b = t[i + 1], c = t[i + 2];
                if (a >= nv || b >= nv || c >= nv || a == b || b == c || a == c)
                    continue;
                const auto& V = data.mVertices;
                if (V[a] == V[b] || V[b] == V[c] || V[a] == V[c])
                    continue;
                out.push_back({ a, b, c, i / 3 });
            }
            return out;
        }

        bool isSliver(const NiTriShapeData& data, const Tri& t)
        {
            const D3 a = d3(data.mVertices[t.a]), b = d3(data.mVertices[t.b]), c = d3(data.mVertices[t.c]);
            const D3 e1 = minus(b, a), e2 = minus(c, a), e3 = minus(c, b);
            const double longest = std::max({ len2(e1), len2(e2), len2(e3) });
            return std::sqrt(len2(crossD(e1, e2))) <= sSliverRel * longest;
        }

        std::size_t repairNormals(NiTriShapeData& data, const std::vector<Tri>& tris)
        {
            const std::size_t nv = data.mVertices.size();
            if (data.mNormals.size() != nv)
                return 0;
            std::vector<D3> sum(nv, D3{ 0, 0, 0 });
            std::vector<bool> used(nv, false);
            for (const Tri& t : tris)
            {
                const D3 a = d3(data.mVertices[t.a]), b = d3(data.mVertices[t.b]), c = d3(data.mVertices[t.c]);
                const D3 n = crossD(minus(b, a), minus(c, a));
                const double l = std::sqrt(len2(n));
                for (unsigned short v : { t.a, t.b, t.c })
                {
                    sum[v].x += n.x / l;
                    sum[v].y += n.y / l;
                    sum[v].z += n.z / l;
                    used[v] = true;
                }
            }
            std::size_t fixed = 0;
            for (std::size_t i = 0; i < nv; ++i)
            {
                if (!used[i])
                    continue;
                const D3 n = d3(data.mNormals[i]);
                if (!std::isfinite(n.x) || !std::isfinite(n.y) || !std::isfinite(n.z))
                    continue;
                const double l = std::sqrt(len2(n));
                if (l < 0.01)
                    continue;
                const D3& f = sum[i];
                const double fl = std::sqrt(len2(f));
                if (fl > 0.5 && (n.x * f.x + n.y * f.y + n.z * f.z) / (l * fl) < -0.5)
                {
                    data.mNormals[i] = osg::Vec3f(
                        static_cast<float>(f.x / fl), static_cast<float>(f.y / fl), static_cast<float>(f.z / fl));
                    ++fixed;
                }
            }
            return fixed;
        }

        /// OT3-2480: a normal that is no number makes every pixel it reaches black, through any fog. It gets the mean
        /// of its faces instead, or straight up when it has none. Two meshes of the asset pack have some: the tip of the
        /// Dwemer steam stack's rod, and the bonemold bolt.
        std::size_t fillNormals(NiTriShapeData& data)
        {
            const std::size_t nv = data.mVertices.size();
            if (data.mNormals.size() != nv)
                return 0;
            const auto broken = [&](std::size_t i) {
                const osg::Vec3f& n = data.mNormals[i];
                return !std::isfinite(n.x()) || !std::isfinite(n.y()) || !std::isfinite(n.z());
            };
            std::vector<std::size_t> todo;
            for (std::size_t i = 0; i < nv; ++i)
                if (broken(i))
                    todo.push_back(i);
            if (todo.empty())
                return 0;
            const std::vector<Tri> tris = validTriangles(data);
            for (const std::size_t i : todo)
            {
                D3 sum{ 0, 0, 0 };
                for (const Tri& t : tris)
                {
                    if (t.a != i && t.b != i && t.c != i)
                        continue;
                    const D3 a = d3(data.mVertices[t.a]);
                    const D3 n = crossD(minus(d3(data.mVertices[t.b]), a), minus(d3(data.mVertices[t.c]), a));
                    const double l = std::sqrt(len2(n));
                    if (!(l > 0) || !std::isfinite(l))
                        continue;
                    sum = { sum.x + n.x / l, sum.y + n.y / l, sum.z + n.z / l };
                }
                const double l = std::sqrt(len2(sum));
                data.mNormals[i] = l > 1e-6 ? osg::Vec3f(static_cast<float>(sum.x / l), static_cast<float>(sum.y / l),
                                                  static_cast<float>(sum.z / l))
                                            : osg::Vec3f(0, 0, 1);
            }
            return todo.size();
        }

        std::size_t weldSeams(NiTriShapeData& data, const std::vector<Tri>& tris)
        {
            const auto& V = data.mVertices;
            std::map<std::pair<unsigned short, unsigned short>, unsigned> uses;
            for (const Tri& t : tris)
                for (auto [x, y] : { std::pair{ t.a, t.b }, std::pair{ t.b, t.c }, std::pair{ t.c, t.a } })
                    ++uses[{ std::min(x, y), std::max(x, y) }];
            std::vector<std::pair<unsigned short, unsigned short>> boundary;
            for (const auto& [edge, n] : uses)
                if (n == 1)
                    boundary.push_back(edge);
            if (boundary.size() < 2)
                return 0;
            const auto dist = [&](unsigned short u, unsigned short w) { return std::sqrt(len2(minus(d3(V[u]), d3(V[w])))); };
            // Union-find over the ends that meet.
            std::vector<unsigned short> parent(V.size());
            std::iota(parent.begin(), parent.end(), 0);
            const auto find = [&](unsigned short v) {
                while (parent[v] != v)
                    v = parent[v] = parent[parent[v]];
                return v;
            };
            const auto unite = [&](unsigned short u, unsigned short w) {
                u = find(u);
                w = find(w);
                if (u != w)
                    parent[std::max(u, w)] = std::min(u, w);
            };
            // Bucket the edges by the grid cell of their first end; a near end is in a neighbouring cell.
            const auto cellOf = [](float x) { return static_cast<long long>(std::floor(static_cast<double>(x) / sSeamEps)); };
            std::map<std::array<long long, 3>, std::vector<std::size_t>> grid;
            for (std::size_t i = 0; i < boundary.size(); ++i)
            {
                const auto& p = V[boundary[i].first];
                grid[{ cellOf(p.x()), cellOf(p.y()), cellOf(p.z()) }].push_back(i);
            }
            bool any = false;
            for (std::size_t i = 0; i < boundary.size(); ++i)
            {
                const auto [a, b] = boundary[i];
                for (unsigned short end : { a, b })
                {
                    const auto& p = V[end];
                    const std::array<long long, 3> c{ cellOf(p.x()), cellOf(p.y()), cellOf(p.z()) };
                    for (long long dx = -1; dx <= 1; ++dx)
                        for (long long dy = -1; dy <= 1; ++dy)
                            for (long long dz = -1; dz <= 1; ++dz)
                            {
                                auto it = grid.find({ c[0] + dx, c[1] + dy, c[2] + dz });
                                if (it == grid.end())
                                    continue;
                                for (std::size_t j : it->second)
                                {
                                    if (j == i)
                                        continue;
                                    const auto [u, w] = boundary[j];
                                    for (auto [x, y] : { std::pair{ u, w }, std::pair{ w, u } })
                                    {
                                        const double d1 = dist(a, x), d2 = dist(b, y);
                                        if (d1 < sSeamEps && d2 < sSeamEps && (d1 > 0 || d2 > 0))
                                        {
                                            unite(a, x);
                                            unite(b, y);
                                            any = true;
                                            break;
                                        }
                                    }
                                }
                            }
                }
            }
            if (!any)
                return 0;
            std::size_t moved = 0;
            for (std::size_t v = 0; v < V.size(); ++v)
            {
                const unsigned short r = find(static_cast<unsigned short>(v));
                if (r != v && !(data.mVertices[v] == data.mVertices[r]))
                {
                    data.mVertices[v] = data.mVertices[r];
                    ++moved;
                }
            }
            return moved;
        }
    }

    std::size_t foliageNormals(NIFFile& file)
    {
        if (file.mVersion > NIFFile::VER_MW || fileHasOutsidePointers(file))
            return 0;
        const std::string_view path = file.mPath.value();
        const std::size_t slash = path.find_last_of('/');
        if (!ciStartsWith(path.substr(slash == std::string_view::npos ? 0 : slash + 1), "flora_"))
            return 0;
        std::unordered_map<const NiGeometryData*, unsigned> dataUses;
        for (const auto& rec : file.mRecords)
            if (auto* geom = dynamic_cast<const NiGeometry*>(rec.get()); geom && !geom->mData.empty())
                ++dataUses[geom->mData.getPtr()];
        std::unordered_map<NiTriShape*, ShapeRole> roles;
        std::unordered_set<const NiAVObject*> path2;
        for (Record* root : file.mRoots)
            if (auto* obj = dynamic_cast<NiAVObject*>(root))
                roleWalk(*obj, false, false, roles, path2, 0);
        std::size_t changed = 0;
        for (const auto& rec : file.mRecords)
        {
            if (rec == nullptr || rec->mRecordType != RC_NiTriShape)
                continue;
            auto* shape = static_cast<NiTriShape*>(rec.get());
            auto it = roles.find(shape);
            if (it == roles.end() || !it->second.mDrawn || it->second.mInCollision || !it->second.mAlpha
                || it->second.mTimes != 1 || !shape->mSkin.empty() || shape->mData.empty()
                || shape->mData->mRecordType != RC_NiTriShapeData || dataUses[shape->mData.getPtr()] != 1)
                continue;
            auto& data = static_cast<NiTriShapeData&>(shape->mData.get());
            const std::size_t nv = data.mVertices.size();
            if (data.mNormals.size() != nv || nv == 0)
                continue;
            // Cards: the vertices joined by triangles.
            std::vector<std::size_t> parent(nv);
            std::iota(parent.begin(), parent.end(), 0);
            const auto find = [&](std::size_t v) {
                while (parent[v] != v)
                    v = parent[v] = parent[parent[v]];
                return v;
            };
            const auto& t = data.mTriangles;
            std::vector<bool> used(nv, false);
            for (std::size_t i = 0; i + 2 < t.size(); i += 3)
            {
                if (t[i] >= nv || t[i + 1] >= nv || t[i + 2] >= nv)
                    continue;
                const std::size_t a = find(t[i]);
                parent[find(t[i + 1])] = a;
                parent[find(t[i + 2])] = find(a);
                used[t[i]] = used[t[i + 1]] = used[t[i + 2]] = true;
            }
            struct Card
            {
                D3 sum{ 0, 0, 0 }, lo{ 1e30, 1e30, 1e30 }, hi{ -1e30, -1e30, -1e30 };
                double n = 0;
            };
            std::map<std::size_t, Card> cards;
            D3 lo{ 1e30, 1e30, 1e30 }, hi{ -1e30, -1e30, -1e30 };
            for (std::size_t v = 0; v < nv; ++v)
            {
                if (!used[v])
                    continue;
                const D3 p = d3(data.mVertices[v]);
                Card& c = cards[find(v)];
                c.sum = { c.sum.x + p.x, c.sum.y + p.y, c.sum.z + p.z };
                c.n += 1;
                c.lo = { std::min(c.lo.x, p.x), std::min(c.lo.y, p.y), std::min(c.lo.z, p.z) };
                c.hi = { std::max(c.hi.x, p.x), std::max(c.hi.y, p.y), std::max(c.hi.z, p.z) };
                lo = { std::min(lo.x, p.x), std::min(lo.y, p.y), std::min(lo.z, p.z) };
                hi = { std::max(hi.x, p.x), std::max(hi.y, p.y), std::max(hi.z, p.z) };
            }
            if (cards.size() < 3)
                continue;
            std::vector<D3> centres;
            std::vector<double> sizes;
            for (const auto& [root, c] : cards)
            {
                centres.push_back({ c.sum.x / c.n, c.sum.y / c.n, c.sum.z / c.n });
                sizes.push_back(std::sqrt(len2(minus(c.hi, c.lo))));
            }
            std::vector<double> sorted = sizes;
            std::sort(sorted.begin(), sorted.end());
            const double reach = 1.5 * sorted[sorted.size() / 2];
            std::vector<std::size_t> clump(centres.size());
            std::iota(clump.begin(), clump.end(), 0);
            const auto findC = [&](std::size_t v) {
                while (clump[v] != v)
                    v = clump[v] = clump[clump[v]];
                return v;
            };
            for (std::size_t i = 0; i < centres.size(); ++i)
                for (std::size_t j = i + 1; j < centres.size(); ++j)
                    if (std::sqrt(len2(minus(centres[i], centres[j]))) < reach)
                        clump[findC(j)] = findC(i);
            bool one = true;
            for (std::size_t i = 1; i < centres.size() && one; ++i)
                one = findC(i) == findC(0);
            if (!one)
                continue;
            const D3 centre{ (lo.x + hi.x) / 2, (lo.y + hi.y) / 2, (lo.z + hi.z) / 2 };
            for (std::size_t v = 0; v < nv; ++v)
            {
                const D3 r = minus(d3(data.mVertices[v]), centre);
                const double l = std::sqrt(len2(r));
                if (l < 1e-6)
                    continue;
                data.mNormals[v] = osg::Vec3f(
                    static_cast<float>(r.x / l), static_cast<float>(r.y / l), static_cast<float>(r.z / l));
            }
            ++changed;
        }
        return changed;
    }

    void repairGeometry(NIFFile& file, CleanupStats& stats)
    {
        if (file.mVersion > NIFFile::VER_MW || fileHasOutsidePointers(file))
            return;
        std::unordered_map<const NiGeometryData*, unsigned> dataUses;
        for (const auto& rec : file.mRecords)
            if (auto* geom = dynamic_cast<const NiGeometry*>(rec.get()); geom && !geom->mData.empty())
                ++dataUses[geom->mData.getPtr()];
        // The collision builder reads the render geometry unless the root holds a RootCollisionNode
        // with something in it (NifBullet: findRootCollisionNode, an empty one means camera collision).
        bool renderOnly = false;
        for (Record* root : file.mRoots)
            if (auto* node = dynamic_cast<NiNode*>(root))
                for (const auto& child : node->mChildren)
                    if (!child.empty() && child->mRecordType == RC_RootCollisionNode
                        && !static_cast<const NiNode&>(child.get()).mChildren.empty())
                        renderOnly = true;
        std::unordered_map<NiTriShape*, ShapeRole> roles;
        std::unordered_set<const NiAVObject*> path;
        for (Record* root : file.mRoots)
            if (auto* obj = dynamic_cast<NiAVObject*>(root))
                roleWalk(*obj, false, false, roles, path, 0);
        // In record order, so the result never depends on hashing.
        for (const auto& rec : file.mRecords)
        {
            if (rec == nullptr || rec->mRecordType != RC_NiTriShape)
                continue;
            auto* shape = static_cast<NiTriShape*>(rec.get());
            auto it = roles.find(shape);
            if (it == roles.end() || !it->second.mDrawn || it->second.mTimes != 1 || !shape->mSkin.empty()
                || shape->mData.empty() || shape->mData->mRecordType != RC_NiTriShapeData
                || dataUses[shape->mData.getPtr()] != 1)
                continue;
            auto& data = static_cast<NiTriShapeData&>(shape->mData.get());
            std::vector<Tri> tris = validTriangles(data);
            const bool positions = renderOnly && !it->second.mInCollision;
            std::vector<Tri> solid;
            std::vector<std::size_t> slivers;
            for (const Tri& t : tris)
                (isSliver(data, t) ? slivers.push_back(t.index) : solid.push_back(t));
            if (!it->second.mAlpha)
                stats.mRepairedNormals += repairNormals(data, solid);
            if (!positions)
                continue;
            if (!slivers.empty())
            {
                std::vector<unsigned short> kept;
                std::size_t s = 0;
                for (std::size_t t = 0; t * 3 + 2 < data.mTriangles.size(); ++t)
                {
                    if (s < slivers.size() && slivers[s] == t)
                    {
                        ++s;
                        continue;
                    }
                    kept.insert(kept.end(), data.mTriangles.begin() + 3 * t, data.mTriangles.begin() + 3 * t + 3);
                }
                data.mTriangles = std::move(kept);
                data.mNumTriangles = static_cast<uint16_t>(data.mTriangles.size() / 3);
                stats.mSliverTriangles += slivers.size();
            }
            stats.mWeldedVertices += weldSeams(data, solid);
        }
    }

    std::size_t collapseStaticNodes(NIFFile& file)
    {
        if (file.mVersion > NIFFile::VER_MW || fileHasOutsidePointers(file))
            return 0;
        std::unordered_set<const Record*> roots(file.mRoots.begin(), file.mRoots.end());
        std::unordered_set<const NiAVObject*> path;
        std::size_t collapsed = 0;
        for (Record* root : file.mRoots)
            if (auto* node = dynamic_cast<NiNode*>(root))
                collapsed += collapseUnder(*node, roots, path, 0);
        return collapsed;
    }

    CleanupStats cleanupFile(NIFFile& file, const CleanupOptions& options)
    {
        CleanupStats stats;
        if (file.mVersion > NIFFile::VER_MW)
            return stats;

        for (const auto& rec : file.mRecords)
            if (rec && rec->mRecordType == RC_NiTriShapeData)
            {
                auto& data = static_cast<NiTriShapeData&>(*rec);
                cleanTriangles(data, stats);
                stats.mRepairedNormals += fillNormals(data);
            }

        dropRepeatedInShapes(file, stats);

        const bool mayRemoveNodes = !fileHasOutsidePointers(file);
        for (Record* root : file.mRoots)
            if (auto* obj = dynamic_cast<NiAVObject*>(root))
                walk(*obj, Effective(), mayRemoveNodes, stats);

        if (options.mRepairGeometry)
            repairGeometry(file, stats);
        if (options.mSmoothNormals)
            stats.mSmoothedShapes = smoothFileNormals(file);
        if (options.mFaceNormals)
            stats.mWeighedShapes = weighFileNormals(file);
        if (options.mFoliageNormals)
            stats.mFoliageShapes = foliageNormals(file);
        if (options.mCollapseNodes)
            stats.mCollapsedNodes = collapseStaticNodes(file);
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
