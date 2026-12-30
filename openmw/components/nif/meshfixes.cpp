#include "meshfixes.hpp"

#include <algorithm>
#include <charconv>
#include <cmath>
#include <cstdlib>
#include <format>
#include <memory>
#include <stdexcept>
#include <utility>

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
            NIFFile& file, const std::vector<std::string_view>& names, std::uint8_t threshold, bool keepBlend)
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
                    makeAlphaTested(*property, threshold, keepBlend);
                    continue;
                }
                auto copy = std::make_unique<NiAlphaProperty>(*property);
                copy->mRecordIndex = static_cast<unsigned>(file.mRecords.size());
                makeAlphaTested(*copy, threshold, keepBlend);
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

        // OT3-2480: before a drawn_only entry first changes a shape, the collision gets its own copy of
        // the data. Every shape that draws the block gets the same copy.
        void keepCollision(NIFFile& file, NiTriShape& shape)
        {
            if (shape.mCollisionData != nullptr)
                return;
            const Record* const drawn = shape.mData.getPtr();
            auto copy = std::make_unique<NiTriShapeData>(static_cast<const NiTriShapeData&>(*shape.mData.getPtr()));
            copy->mRecordIndex = static_cast<unsigned>(file.mRecords.size());
            for (const auto& rec : file.mRecords)
                if (rec && rec->mRecordType == RC_NiTriShape)
                {
                    auto& other = static_cast<NiTriShape&>(*rec);
                    if (!other.mData.empty() && other.mData.getPtr() == drawn)
                        other.mCollisionData = copy.get();
                }
            file.mRecords.push_back(std::move(copy));
        }

        // OT3-2480: a copy of vertex `v` at the end of every per-vertex list.
        bool copyVertex(NiTriShapeData& data, std::size_t v)
        {
            const std::size_t count = data.mVertices.size();
            const auto covers = [&](const auto& list) { return list.empty() || list.size() == count; };
            if (v >= count || count >= 65535 || !covers(data.mNormals) || !covers(data.mColors)
                || !covers(data.mTangents) || !covers(data.mBitangents)
                || !std::all_of(data.mUVList.begin(), data.mUVList.end(), covers))
                return false;
            const auto extend = [v](auto& list) {
                if (!list.empty())
                {
                    const auto value = list[v];
                    list.push_back(value);
                }
            };
            extend(data.mVertices);
            extend(data.mNormals);
            extend(data.mColors);
            extend(data.mTangents);
            extend(data.mBitangents);
            for (auto& uvs : data.mUVList)
                extend(uvs);
            data.mNumVertices = static_cast<uint16_t>(count + 1);
            return true;
        }

        bool applyStep(NiTriShapeData& data, const MeshPatchStep& step)
        {
            using Kind = MeshPatchStep::Kind;
            const auto& at = step.mIndex;
            const auto setUV = [&](std::size_t v) {
                if (data.mUVList.empty() || v >= data.mUVList[0].size())
                    return false;
                data.mUVList[0][v] = step.mUV;
                return true;
            };
            const auto known = [&](std::size_t first) {
                return at[first] < data.mVertices.size() && at[first + 1] < data.mVertices.size()
                    && at[first + 2] < data.mVertices.size();
            };
            const std::size_t triangle = static_cast<std::size_t>(at[0]) * 3;
            switch (step.mKind)
            {
                case Kind::Uv:
                    return setUV(at[0]);
                case Kind::Copy:
                    return (!step.mHasUV || !data.mUVList.empty()) && copyVertex(data, at[0])
                        && (!step.mHasUV || setUV(data.mVertices.size() - 1));
                case Kind::Back:
                    if (!copyVertex(data, at[0]))
                        return false;
                    if (!data.mNormals.empty())
                        data.mNormals.back() = -data.mNormals.back();
                    return true;
                case Kind::Triangle:
                    if (triangle + 3 > data.mTriangles.size() || !known(1))
                        return false;
                    std::copy(at.begin() + 1, at.end(), data.mTriangles.begin() + triangle);
                    return true;
                case Kind::Add:
                    if (data.mTriangles.size() / 3 >= 65535 || !known(0))
                        return false;
                    data.mTriangles.insert(data.mTriangles.end(), at.begin(), at.begin() + 3);
                    break;
                case Kind::Drop:
                    if (triangle + 3 > data.mTriangles.size())
                        return false;
                    data.mTriangles.erase(data.mTriangles.begin() + triangle, data.mTriangles.begin() + triangle + 3);
                    break;
            }
            data.mNumTriangles = static_cast<uint16_t>(data.mTriangles.size() / 3);
            return true;
        }

        // OT3-2480: "uv 3 0.5 0.25; copy 7; ..." -> steps. Throws on anything else.
        std::vector<MeshPatchStep> readPatch(std::string_view text, bool drawnOnly, const std::string& where)
        {
            using Kind = MeshPatchStep::Kind;
            struct Word
            {
                std::string_view mName;
                Kind mKind;
                int mIndices;
            };
            static constexpr Word words[] = { { "uv", Kind::Uv, 1 }, { "copy", Kind::Copy, 1 },
                { "back", Kind::Back, 1 }, { "tri", Kind::Triangle, 4 }, { "add", Kind::Add, 3 },
                { "drop", Kind::Drop, 1 } };
            std::vector<MeshPatchStep> out;
            out.reserve(static_cast<std::size_t>(std::count(text.begin(), text.end(), ';')) + 1);
            while (!text.empty())
            {
                const std::size_t end = text.find(';');
                std::string_view rest = text.substr(0, end);
                const std::string_view whole = rest;
                text = end == std::string_view::npos ? std::string_view() : text.substr(end + 1);
                const auto next = [&rest] {
                    rest.remove_prefix(std::min(rest.find_first_not_of(' '), rest.size()));
                    const std::string_view token = rest.substr(0, rest.find(' '));
                    rest.remove_prefix(token.size());
                    return token;
                };
                const auto fail = [&](const char* why) {
                    throw std::runtime_error(std::format("{}: patch step \"{}\": {}", where, whole, why));
                };
                const auto number = [&](std::string_view token, std::uint16_t& value) {
                    const auto [stop, error] = std::from_chars(token.data(), token.data() + token.size(), value);
                    if (error != std::errc() || stop != token.data() + token.size())
                        fail("not a number");
                };
                // Not std::from_chars: the browser build's libc++ has none for float.
                const auto real = [&](std::string_view token, float& value) {
                    const std::string copy(token);
                    char* stop = nullptr;
                    value = std::strtof(copy.c_str(), &stop);
                    if (copy.empty() || stop != copy.c_str() + copy.size() || !std::isfinite(value))
                        fail("not a number");
                };
                const std::string_view name = next();
                const auto word = std::find_if(std::begin(words), std::end(words), [&](const Word& w) { return w.mName == name; });
                if (word == std::end(words))
                    fail("uv, copy, back, tri, add or drop");
                if (word->mKind != Kind::Uv && !drawnOnly)
                    fail("needs drawn_only: true on the mesh");
                MeshPatchStep step;
                step.mKind = word->mKind;
                for (int i = 0; i < word->mIndices; ++i)
                    number(next(), step.mIndex[i]);
                std::string_view token = next();
                if (word->mKind == Kind::Uv || (word->mKind == Kind::Copy && !token.empty()))
                {
                    step.mHasUV = true;
                    real(token, step.mUV.x());
                    real(next(), step.mUV.y());
                    token = next();
                }
                if (!token.empty())
                    fail("too many numbers");
                out.push_back(step);
            }
            return out;
        }

        bool applyOne(NIFFile& file, const MeshFix& fix, bool drawnOnly)
        {
            NiTriShape* shape = findShape(file, fix.mShape);
            if (shape == nullptr || shape->mData.empty() || shape->mData->mRecordType != RC_NiTriShapeData)
                return false;
            auto& data = static_cast<NiTriShapeData&>(shape->mData.get());
            if (drawnOnly)
                keepCollision(file, *shape);
            if (!fix.mPatch.empty())
                return std::all_of(fix.mPatch.begin(), fix.mPatch.end(),
                    [&](const MeshPatchStep& step) { return applyStep(data, step); });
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

    void makeAlphaTested(NiAlphaProperty& property, std::uint8_t threshold, bool keepBlend)
    {
        constexpr std::uint16_t testModeMask = 0x7 << 10;
        constexpr std::uint16_t blending = NiAlphaProperty::Flag_Blending;
        constexpr std::uint16_t greater = 4 << 10; // NiAlphaProperty test mode 100: GL_GREATER
        property.mFlags = static_cast<std::uint16_t>(
            (property.mFlags & ~(keepBlend ? testModeMask : blending | testModeMask)) | NiAlphaProperty::Flag_Testing | greater);
        property.mThreshold = threshold;
        property.mWasBlended = true;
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
            // OT3-2480
            entry.mDrawnOnly = m["drawn_only"] && m["drawn_only"].as<bool>();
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
                    if (f["blend"] && f["blend"].as<std::string>() != "keep") // OT3-1190
                        throw std::runtime_error(fwhere + ": blend: the only word is keep");
                    fix.mKeepBlend = static_cast<bool>(f["blend"]);
                    if (f["switch"] && f["switch"].as<std::string>() != "hair")
                        throw std::runtime_error(fwhere + ": switch: the only one is hair");
                    fix.mHairSwitch = static_cast<bool>(f["switch"]);
                    if (f["shape"])
                        fix.mShape = f["shape"].as<std::string>();
                    entry.mFixes.push_back(std::move(fix));
                    continue;
                }
                if (f["threshold"] || f["blend"] || f["switch"])
                    throw std::runtime_error(fwhere + ": threshold, blend and switch belong to an alpha fix");
                if (!f["shape"])
                    throw std::runtime_error(fwhere + ": missing shape");
                fix.mShape = f["shape"].as<std::string>();
                if (f["patch"])
                {
                    if (f.size() != 2)
                        throw std::runtime_error(fwhere + ": a patch takes only shape and patch");
                    fix.mPatch = readPatch(f["patch"].as<std::string>(), entry.mDrawnOnly, fwhere);
                    if (fix.mPatch.empty())
                        throw std::runtime_error(fwhere + ": empty patch");
                }
                else if (f["drop_triangle"])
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
        NIFFile& file, const std::vector<MeshFixEntry>& entries, bool alphaFixes, bool collisionFixes,
        bool hairFixes)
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
            const auto applies = [&](const MeshFix& fix) { return fix.mAlphaTest && (!fix.mHairSwitch || hairFixes); };
            std::vector<std::pair<std::uint8_t, bool>> kinds; // threshold, blending kept (OT3-1190)
            for (const MeshFix& fix : entry.mFixes)
                if (alphaFixes && applies(fix)
                    && std::find(kinds.begin(), kinds.end(), std::pair(*fix.mAlphaTest, fix.mKeepBlend)) == kinds.end())
                    kinds.emplace_back(*fix.mAlphaTest, fix.mKeepBlend);
            for (const auto& [threshold, keepBlend] : kinds)
            {
                std::vector<const MeshFix*> group;
                bool all = false;
                for (const MeshFix& fix : entry.mFixes)
                    if (applies(fix) && *fix.mAlphaTest == threshold && fix.mKeepBlend == keepBlend)
                    {
                        group.push_back(&fix);
                        all = all || fix.mShape.empty();
                    }
                std::vector<std::string_view> names;
                if (!all)
                    for (const MeshFix* fix : group)
                        names.push_back(fix->mShape);
                const std::vector<bool> matched = applyAlphaTest(file, names, threshold, keepBlend);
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
                ++(applyOne(file, *fix, entry.mDrawnOnly) ? stats.mApplied : stats.mSkipped);
        }
        return stats;
    }
}
