#include "meshfixes.hpp"

#include <algorithm>
#include <format>
#include <memory>
#include <stdexcept>

#include <yaml-cpp/yaml.h>

#include <components/misc/strings/algorithm.hpp>
#include <components/misc/strings/lower.hpp>

#include "data.hpp"
#include "niffile.hpp"
#include "node.hpp"
#include "property.hpp"
#include "texture.hpp"

namespace Nif
{
    namespace
    {
        std::string normalizePath(std::string_view path)
        {
            std::string out = Misc::StringUtils::lowerCase(path);
            for (char& c : out)
                if (c == '\\')
                    c = '/';
            return out;
        }

        template <class Vec, std::size_t N>
        Vec readVec(const YAML::Node& node, const std::string& where)
        {
            if (!node.IsSequence() || node.size() != N)
                throw std::runtime_error(std::format("{}: expected a list of {} numbers", where, N));
            Vec v;
            for (std::size_t i = 0; i < N; ++i)
                v[static_cast<unsigned>(i)] = node[i].as<float>();
            return v;
        }

        NiTriShape* findShape(NIFFile& file, std::string_view name)
        {
            for (const auto& rec : file.mRecords)
                if (rec && rec->mRecordType == RC_NiTriShape)
                {
                    auto& shape = static_cast<NiTriShape&>(*rec);
                    if (Misc::StringUtils::ciEqual(shape.mName, name))
                        return &shape;
                }
            return nullptr;
        }

        // OT3-1131: every NiTriShape / NiTriStrips of that name leaves the collision shape.
        bool removeCollision(NIFFile& file, std::string_view name)
        {
            bool hit = false;
            for (const auto& rec : file.mRecords)
                if (rec && (rec->mRecordType == RC_NiTriShape || rec->mRecordType == RC_NiTriStrips))
                {
                    auto& geometry = static_cast<NiGeometry&>(*rec);
                    if (Misc::StringUtils::ciEqual(geometry.mName, name))
                    {
                        geometry.mNoCollision = true;
                        hit = true;
                    }
                }
            return hit;
        }

        // OT3-1400: every NiTriShape / NiTriStrips of that name gets the hidden flag.
        bool hideShape(NIFFile& file, std::string_view name)
        {
            bool hit = false;
            for (const auto& rec : file.mRecords)
                if (rec && (rec->mRecordType == RC_NiTriShape || rec->mRecordType == RC_NiTriStrips))
                {
                    auto& geometry = static_cast<NiGeometry&>(*rec);
                    if (Misc::StringUtils::ciEqual(geometry.mName, name))
                    {
                        geometry.mFlags |= NiAVObject::Flag_Hidden;
                        hit = true;
                    }
                }
            return hit;
        }

        // OT3-964: a drawn shape and the NiAlphaProperty the loader gives it -- the last one on
        // the way from the root to the shape (collectDrawableProperties: root first, later wins),
        // then the shape's own mAlphaProperty (newer formats).
        struct AlphaUse
        {
            NiGeometry* mShape;
            NiAlphaProperty* mProperty;
        };

        void collectAlphaUses(NiAVObject& object, NiAlphaProperty* inherited, std::vector<AlphaUse>& out, int depth)
        {
            if (depth > 256) // a malformed file with a cycle; the loader would not get here either
                return;
            NiAlphaProperty* effective = inherited;
            for (auto& property : object.mProperties)
                if (!property.empty() && property->mRecordType == RC_NiAlphaProperty)
                    effective = static_cast<NiAlphaProperty*>(property.getPtr());
            if (auto* geometry = dynamic_cast<NiGeometry*>(&object))
            {
                if (!geometry->mAlphaProperty.empty())
                    effective = geometry->mAlphaProperty.getPtr();
                if (effective != nullptr)
                    out.push_back({ geometry, effective });
                return;
            }
            if (auto* node = dynamic_cast<NiNode*>(&object))
                for (auto& child : node->mChildren)
                    if (!child.empty())
                        collectAlphaUses(child.get(), effective, out, depth + 1);
        }

        bool sortedBlend(const NiAlphaProperty& property)
        {
            return property.useAlphaBlending() && !property.noSorter();
        }

        /// One alpha test for a set of shapes (empty names = every sorted blended shape). A property
        /// only selected shapes use changes in place; one an unselected shape also draws with is
        /// copied, and the copy goes on each selected shape (replacing its own reference, or after
        /// its own properties when inherited, so it wins as the loader applies them). Returns, per
        /// name, whether it selected a shape (the "all" case is index 0).
        std::vector<bool> applyAlphaTest(
            NIFFile& file, const std::vector<std::string_view>& names, std::uint8_t threshold)
        {
            std::vector<AlphaUse> uses;
            for (Record* root : file.mRoots)
                if (auto* object = dynamic_cast<NiAVObject*>(root))
                    collectAlphaUses(*object, nullptr, uses, 0);
            const bool all = names.empty();
            std::vector<bool> matched(all ? 1 : names.size(), false);
            auto selects = [&](const AlphaUse& use) -> bool {
                if (!sortedBlend(*use.mProperty))
                    return false;
                if (all)
                {
                    matched[0] = true;
                    return true;
                }
                bool hit = false;
                for (std::size_t i = 0; i < names.size(); ++i)
                    if (Misc::StringUtils::ciEqual(use.mShape->mName, names[i]))
                    {
                        matched[i] = true;
                        hit = true;
                    }
                return hit;
            };
            std::vector<bool> selected(uses.size());
            for (std::size_t i = 0; i < uses.size(); ++i)
                selected[i] = selects(uses[i]);

            std::vector<NiAlphaProperty*> done;
            for (std::size_t i = 0; i < uses.size(); ++i)
            {
                NiAlphaProperty* const property = uses[i].mProperty;
                if (!selected[i] || std::find(done.begin(), done.end(), property) != done.end())
                    continue;
                done.push_back(property);
                bool shared = false;
                for (std::size_t j = 0; j < uses.size(); ++j)
                    shared = shared || (!selected[j] && uses[j].mProperty == property);
                if (!shared)
                {
                    makeAlphaTested(*property, threshold);
                    continue;
                }
                auto copy = std::make_unique<NiAlphaProperty>(*property);
                copy->mRecordIndex = static_cast<unsigned>(file.mRecords.size());
                makeAlphaTested(*copy, threshold);
                NiAlphaProperty* const tested = copy.get();
                file.mRecords.push_back(std::move(copy));
                done.push_back(tested);
                for (std::size_t j = i; j < uses.size(); ++j)
                {
                    if (!selected[j] || uses[j].mProperty != property)
                        continue;
                    NiGeometry& shape = *uses[j].mShape;
                    bool replaced = false;
                    if (!shape.mAlphaProperty.empty() && shape.mAlphaProperty.getPtr() == property)
                    {
                        shape.mAlphaProperty = NiAlphaPropertyPtr(tested);
                        replaced = true;
                    }
                    for (auto& own : shape.mProperties)
                        if (!replaced && !own.empty() && own.getPtr() == property)
                        {
                            own = RecordPtrT<NiProperty>(tested);
                            replaced = true;
                        }
                    const bool has = std::any_of(shape.mProperties.begin(), shape.mProperties.end(),
                        [&](const RecordPtrT<NiProperty>& own) { return !own.empty() && own.getPtr() == tested; });
                    if (!replaced && !has)
                        shape.mProperties.emplace_back(tested);
                }
            }
            return matched;
        }

        bool applyOne(NIFFile& file, const MeshFix& fix)
        {
            NiTriShape* shape = findShape(file, fix.mShape);
            if (shape == nullptr || shape->mData.empty() || shape->mData->mRecordType != RC_NiTriShapeData)
                return false;
            auto& data = static_cast<NiTriShapeData&>(shape->mData.get());
            if (fix.mDropTriangle)
            {
                const std::size_t at = static_cast<std::size_t>(*fix.mDropTriangle) * 3;
                if (at + 3 > data.mTriangles.size())
                    return false;
                data.mTriangles.erase(data.mTriangles.begin() + at, data.mTriangles.begin() + at + 3);
                data.mNumTriangles = static_cast<uint16_t>(data.mTriangles.size() / 3);
                return true;
            }
            const unsigned v = *fix.mVertex;
            if (v >= data.mVertices.size())
                return false;
            if (fix.mNormal && v >= data.mNormals.size())
                return false;
            if (fix.mUV && (fix.mUVSet >= data.mUVList.size() || v >= data.mUVList[fix.mUVSet].size()))
                return false;
            if (fix.mPosition)
                data.mVertices[v] = *fix.mPosition;
            if (fix.mNormal)
                data.mNormals[v] = *fix.mNormal;
            if (fix.mUV)
                data.mUVList[fix.mUVSet][v] = *fix.mUV;
            return true;
        }
        // OT3-1075: every external NiSourceTexture named `from` names `to` instead. Names compare
        // as the VFS does (case-insensitive, either slash). False when the file names no such texture.
        bool remapTexture(NIFFile& file, const MeshFix& fix)
        {
            const std::string from = normalizePath(*fix.mTextureFrom);
            bool hit = false;
            for (const auto& rec : file.mRecords)
                if (rec && rec->mRecordType == RC_NiSourceTexture)
                {
                    auto& texture = static_cast<NiSourceTexture&>(*rec);
                    if (texture.mExternal != 0 && normalizePath(texture.mFile) == from)
                    {
                        texture.mFile = fix.mTextureTo;
                        hit = true;
                    }
                }
            return hit;
        }
    }

    void makeAlphaTested(NiAlphaProperty& property, std::uint8_t threshold)
    {
        constexpr std::uint16_t testModeMask = 0x7 << 10;
        constexpr std::uint16_t greater = 4 << 10; // NiAlphaProperty test mode 100: GL_GREATER
        property.mFlags = static_cast<std::uint16_t>(
            (property.mFlags & ~(NiAlphaProperty::Flag_Blending | testModeMask)) | NiAlphaProperty::Flag_Testing
            | greater);
        property.mThreshold = threshold;
    }

    std::string hashToHex(std::string_view hash)
    {
        static constexpr char digits[] = "0123456789abcdef";
        std::string out;
        out.reserve(hash.size() * 2);
        for (unsigned char c : hash)
        {
            out.push_back(digits[c >> 4]);
            out.push_back(digits[c & 15]);
        }
        return out;
    }

    MeshFixList MeshFixList::parse(std::string_view yaml)
    {
        MeshFixList list;
        const YAML::Node root = YAML::Load(std::string(yaml));
        if (!root || root.IsNull())
            return list;
        if (!root.IsMap())
            throw std::runtime_error("mesh fix list: top level must be a map");
        if (const YAML::Node version = root["version"]; !version || version.as<int>() != 1)
            throw std::runtime_error("mesh fix list: expected version: 1");
        const YAML::Node meshes = root["meshes"];
        if (!meshes || meshes.IsNull())
            return list;
        if (!meshes.IsSequence())
            throw std::runtime_error("mesh fix list: meshes must be a list");
        for (std::size_t i = 0; i < meshes.size(); ++i)
        {
            const YAML::Node m = meshes[i];
            const std::string where = std::format("mesh fix list: meshes[{}]", i);
            if (!m["mesh"])
                throw std::runtime_error(where + ": missing mesh");
            MeshFixEntry entry;
            if (m["hash"])
                entry.mHash = Misc::StringUtils::lowerCase(m["hash"].as<std::string>());
            const YAML::Node fixes = m["fixes"];
            if (!fixes || !fixes.IsSequence())
                throw std::runtime_error(where + ": fixes must be a list");
            for (std::size_t j = 0; j < fixes.size(); ++j)
            {
                const YAML::Node f = fixes[j];
                const std::string fwhere = std::format("{}.fixes[{}]", where, j);
                MeshFix fix;
                if (f["texture"])
                {
                    // OT3-1075: texture: {from: <name>, to: <name>}
                    const YAML::Node t = f["texture"];
                    if (f["shape"] || f["vertex"] || f["drop_triangle"] || f["alpha"] || f["threshold"])
                        throw std::runtime_error(fwhere + ": texture is a fix of its own (no shape, vertex, drop_triangle or alpha)");
                    if (!t.IsMap() || !t["from"] || !t["to"])
                        throw std::runtime_error(fwhere + ": texture needs {from: <name>, to: <name>}");
                    fix.mTextureFrom = t["from"].as<std::string>();
                    fix.mTextureTo = t["to"].as<std::string>();
                    if (fix.mTextureFrom->empty() || fix.mTextureTo.empty())
                        throw std::runtime_error(fwhere + ": texture from and to must not be empty");
                    entry.mFixes.push_back(std::move(fix));
                    continue;
                }
                if (f["hide"])
                {
                    // OT3-1400: hide: <shape name>
                    if (f["shape"] || f["vertex"] || f["drop_triangle"] || f["alpha"] || f["threshold"] || f["collision"])
                        throw std::runtime_error(fwhere + ": hide is a fix of its own (the shape name is its value)");
                    fix.mShape = f["hide"].as<std::string>();
                    if (fix.mShape.empty())
                        throw std::runtime_error(fwhere + ": hide needs a shape name");
                    fix.mHide = true;
                    entry.mFixes.push_back(std::move(fix));
                    continue;
                }
                if (f["collision"])
                {
                    // OT3-1131: collision: none, shape: <name>
                    if (f["vertex"] || f["drop_triangle"] || f["alpha"] || f["threshold"])
                        throw std::runtime_error(fwhere + ": collision is a fix of its own (no vertex, drop_triangle or alpha)");
                    if (f["collision"].as<std::string>() != "none")
                        throw std::runtime_error(fwhere + ": collision: the only kind is none");
                    if (!f["shape"] || f["shape"].as<std::string>().empty())
                        throw std::runtime_error(fwhere + ": collision: none needs a shape");
                    fix.mNoCollision = true;
                    fix.mShape = f["shape"].as<std::string>();
                    entry.mFixes.push_back(std::move(fix));
                    continue;
                }
                if (f["alpha"])
                {
                    if (f["vertex"] || f["drop_triangle"])
                        throw std::runtime_error(fwhere + ": alpha is a fix of its own (no vertex or drop_triangle)");
                    if (f["alpha"].as<std::string>() != "test")
                        throw std::runtime_error(fwhere + ": alpha: the only kind is test");
                    const unsigned threshold = f["threshold"] ? f["threshold"].as<unsigned>() : 128u;
                    if (threshold > 255)
                        throw std::runtime_error(fwhere + ": threshold is 0-255");
                    fix.mAlphaTest = static_cast<std::uint8_t>(threshold);
                    if (f["shape"])
                        fix.mShape = f["shape"].as<std::string>();
                    entry.mFixes.push_back(std::move(fix));
                    continue;
                }
                if (f["threshold"])
                    throw std::runtime_error(fwhere + ": threshold belongs to an alpha fix");
                if (!f["shape"])
                    throw std::runtime_error(fwhere + ": missing shape");
                fix.mShape = f["shape"].as<std::string>();
                if (f["drop_triangle"])
                {
                    if (f["vertex"])
                        throw std::runtime_error(fwhere + ": vertex and drop_triangle are separate fixes");
                    fix.mDropTriangle = f["drop_triangle"].as<unsigned>();
                }
                else if (f["vertex"])
                {
                    fix.mVertex = f["vertex"].as<unsigned>();
                    if (f["position"])
                        fix.mPosition = readVec<osg::Vec3f, 3>(f["position"], fwhere + ".position");
                    if (f["normal"])
                        fix.mNormal = readVec<osg::Vec3f, 3>(f["normal"], fwhere + ".normal");
                    if (f["uv"])
                        fix.mUV = readVec<osg::Vec2f, 2>(f["uv"], fwhere + ".uv");
                    if (f["uvset"])
                        fix.mUVSet = f["uvset"].as<unsigned>();
                    if (!fix.mPosition && !fix.mNormal && !fix.mUV)
                        throw std::runtime_error(fwhere + ": a vertex fix needs position, normal or uv");
                }
                else
                    throw std::runtime_error(fwhere + ": needs vertex or drop_triangle");
                entry.mFixes.push_back(std::move(fix));
            }
            list.mEntries[normalizePath(m["mesh"].as<std::string>())].push_back(std::move(entry));
        }
        return list;
    }

    const std::vector<MeshFixEntry>* MeshFixList::find(std::string_view normalizedPath) const
    {
        const auto it = mEntries.find(normalizedPath);
        return it == mEntries.end() ? nullptr : &it->second;
    }

    MeshFixStats applyMeshFixes(
        NIFFile& file, const std::vector<MeshFixEntry>& entries, bool alphaFixes, bool collisionFixes)
    {
        MeshFixStats stats;
        std::string hex;
        for (const MeshFixEntry& entry : entries)
        {
            if (!entry.mHash.empty())
            {
                if (hex.empty())
                    hex = hashToHex(file.mHash);
                if (entry.mHash != hex)
                {
                    stats.mHashMismatch = true;
                    continue;
                }
            }
            // OT3-964: the alpha fixes of one entry apply together, per threshold, so shapes named
            // by separate fixes that share one property keep sharing it.
            std::vector<std::uint8_t> thresholds;
            for (const MeshFix& fix : entry.mFixes)
                if (alphaFixes && fix.mAlphaTest && std::find(thresholds.begin(), thresholds.end(), *fix.mAlphaTest) == thresholds.end())
                    thresholds.push_back(*fix.mAlphaTest);
            for (const std::uint8_t threshold : thresholds)
            {
                std::vector<const MeshFix*> group;
                bool all = false;
                for (const MeshFix& fix : entry.mFixes)
                    if (fix.mAlphaTest == threshold)
                    {
                        group.push_back(&fix);
                        all = all || fix.mShape.empty();
                    }
                std::vector<std::string_view> names;
                if (!all)
                    for (const MeshFix* fix : group)
                        names.push_back(fix->mShape);
                const std::vector<bool> matched = applyAlphaTest(file, names, threshold);
                for (std::size_t i = 0; i < group.size(); ++i)
                    ++((all ? matched[0] : matched[i]) ? stats.mApplied : stats.mSkipped);
            }
            // OT3-1075: texture names. Always applied (no switch): a remap only ever replaces the
            // checker texture of a name no archive holds.
            for (const MeshFix& fix : entry.mFixes)
                if (fix.mTextureFrom)
                    ++(remapTexture(file, fix) ? stats.mApplied : stats.mSkipped);
            // OT3-1400: marker boxes hidden. Always applied (no switch): it only stops a drawn
            // untextured box, and collision does not read the flag.
            for (const MeshFix& fix : entry.mFixes)
                if (fix.mHide)
                    ++(hideShape(file, fix.mShape) ? stats.mApplied : stats.mSkipped);
            // OT3-1131: shapes out of the collision shape, only under the server's switch.
            for (const MeshFix& fix : entry.mFixes)
                if (fix.mNoCollision && collisionFixes)
                    ++(removeCollision(file, fix.mShape) ? stats.mApplied : stats.mSkipped);
            // Drops are applied highest index first, so one drop does not move the next.
            std::vector<const MeshFix*> order;
            for (const MeshFix& fix : entry.mFixes)
                if (!fix.mAlphaTest && !fix.mTextureFrom && !fix.mNoCollision && !fix.mHide)
                    order.push_back(&fix);
            std::stable_sort(order.begin(), order.end(), [](const MeshFix* a, const MeshFix* b) {
                return a->mDropTriangle.value_or(0) > b->mDropTriangle.value_or(0);
            });
            for (const MeshFix* fix : order)
                ++(applyOne(file, *fix) ? stats.mApplied : stats.mSkipped);
        }
        return stats;
    }
}
