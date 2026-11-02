#include "meshfixes.hpp"

#include <algorithm>
#include <format>
#include <stdexcept>

#include <yaml-cpp/yaml.h>

#include <components/misc/strings/algorithm.hpp>
#include <components/misc/strings/lower.hpp>

#include "data.hpp"
#include "niffile.hpp"
#include "node.hpp"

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

    MeshFixStats applyMeshFixes(NIFFile& file, const std::vector<MeshFixEntry>& entries)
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
            // Drops are applied highest index first, so one drop does not move the next.
            std::vector<const MeshFix*> order;
            for (const MeshFix& fix : entry.mFixes)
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
