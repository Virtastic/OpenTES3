#include "smoothnormals.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <initializer_list>
#include <numeric>

#include "data.hpp"
#include "drawnshapes.hpp"
#include "node.hpp"
#include "roundmath.hpp"

namespace Nif
{
    using namespace Round;

    std::size_t smoothRoundNormals(const std::vector<osg::Vec3f>& vertices, std::vector<osg::Vec3f>& normals,
        const std::vector<osg::Vec2f>* uv, const std::vector<unsigned short>& triangles)
    {
        const std::size_t nv = vertices.size();
        if (normals.size() != nv || (uv != nullptr && uv->size() != nv) || triangles.size() < 9)
            return 0;
        const auto at = [&](unsigned v) { return D3{ vertices[v].x(), vertices[v].y(), vertices[v].z() }; };
        const auto normalOf = [&](unsigned v) { return unit({ normals[v].x(), normals[v].y(), normals[v].z() }); };
        const auto root = [](std::vector<unsigned>& parent, unsigned v) {
            while (parent[v] != v)
                v = parent[v] = parent[parent[v]];
            return v;
        };

        // Vertices at exactly one position are one point.
        std::vector<unsigned> order(nv), point(nv);
        std::iota(order.begin(), order.end(), 0u);
        std::sort(order.begin(), order.end(), [&](unsigned a, unsigned b) {
            return vertices[a] < vertices[b] || (!(vertices[b] < vertices[a]) && a < b);
        });
        for (std::size_t i = 0; i < nv; ++i)
            point[order[i]] = i > 0 && vertices[order[i]] == vertices[order[i - 1]] ? point[order[i - 1]] : order[i];

        struct Side
        {
            unsigned mVertex[3];
            D3 mNormal;
        };
        struct Fold
        {
            std::uint64_t mKey;
            unsigned mSide, mFrom, mTo;
        };
        std::vector<Side> sides;
        std::vector<Fold> folds;
        for (std::size_t t = 0; t + 2 < triangles.size(); t += 3)
        {
            const unsigned v[3] = { triangles[t], triangles[t + 1], triangles[t + 2] };
            if (v[0] >= nv || v[1] >= nv || v[2] >= nv)
                continue;
            const D3 n = cross(at(v[1]) - at(v[0]), at(v[2]) - at(v[0]));
            if (!(length(n) > 1e-9))
                continue;
            for (int k = 0; k < 3; ++k)
            {
                const std::uint64_t a = point[v[k]], b = point[v[(k + 1) % 3]];
                folds.push_back({ (std::min(a, b) << 32) | std::max(a, b), static_cast<unsigned>(sides.size()), v[k],
                    v[(k + 1) % 3] });
            }
            sides.push_back({ { v[0], v[1], v[2] }, unit(n) });
        }
        std::sort(folds.begin(), folds.end(), [](const Fold& a, const Fold& b) {
            return a.mKey < b.mKey || (a.mKey == b.mKey && a.mSide < b.mSide);
        });

        struct Bend
        {
            unsigned mA, mB; // triangles, then the flat sides they are of
            unsigned mFromA, mToA, mFromB, mToB; // the edge's two ends as each triangle has them
            double mAngle;
            bool mConvex, mSplit;
            D3 mDirection;
        };
        std::vector<Bend> bends;
        std::vector<unsigned> flat(sides.size());
        std::iota(flat.begin(), flat.end(), 0u);
        for (std::size_t i = 0; i < folds.size();)
        {
            std::size_t end = i + 1;
            while (end < folds.size() && folds[end].mKey == folds[i].mKey)
                ++end;
            const Fold &a = folds[i], &b = folds[end - 1];
            if (end == i + 2 && point[a.mFrom] == point[b.mTo] && a.mSide != b.mSide)
            {
                const double c = std::clamp(dot(sides[a.mSide].mNormal, sides[b.mSide].mNormal), -1.0, 1.0);
                if (c > 0.99863) // 3 degrees: one flat side
                    flat[root(flat, a.mSide)] = root(flat, b.mSide);
                else if (c > 0.64279 && c < 0.99027) // 50 to 8 degrees
                {
                    D3 other{};
                    for (unsigned v : sides[b.mSide].mVertex)
                        if (v != b.mFrom && v != b.mTo)
                            other = at(v);
                    bends.push_back({ a.mSide, b.mSide, a.mFrom, a.mTo, b.mTo, b.mFrom, std::acos(c),
                        dot(sides[a.mSide].mNormal, other - at(a.mFrom)) < 0,
                        dot(normalOf(a.mFrom), normalOf(b.mTo)) < sSameNormal
                            || dot(normalOf(a.mTo), normalOf(b.mFrom)) < sSameNormal,
                        unit(at(a.mTo) - at(a.mFrom)) });
                }
            }
            i = end;
        }
        if (std::none_of(bends.begin(), bends.end(), [](const Bend& b) { return b.mSplit; }))
            return 0;

        std::vector<std::vector<unsigned>> verticesOf(sides.size()), bendsOf(sides.size());
        for (unsigned s = 0; s < sides.size(); ++s)
            for (unsigned v : sides[s].mVertex)
                verticesOf[root(flat, s)].push_back(v);
        for (unsigned i = 0; i < bends.size(); ++i)
        {
            bends[i].mA = root(flat, bends[i].mA);
            bends[i].mB = root(flat, bends[i].mB);
            bendsOf[bends[i].mA].push_back(i);
            bendsOf[bends[i].mB].push_back(i);
        }
        const auto away = [&](const Bend& b, unsigned v) { return length(cross(at(v) - at(b.mFromA), b.mDirection)); };
        const auto width = [&](const Bend& b, unsigned side) {
            double w = 0;
            for (unsigned v : verticesOf[side])
                w = std::max(w, away(b, v));
            return w;
        };

        std::vector<unsigned> joined(nv);
        std::iota(joined.begin(), joined.end(), 0u);
        std::vector<bool> touched(nv, false);
        const auto join = [&](unsigned a, unsigned b) {
            touched[a] = touched[b] = true;
            joined[root(joined, a)] = root(joined, b);
        };
        for (const Bend& b : bends)
        {
            if (!b.mSplit || b.mA == b.mB)
                continue;
            const auto sameUv = [&](unsigned p, unsigned q) { return ((*uv)[p] - (*uv)[q]).length2() < 1e-8f; };
            if (uv != nullptr && (!sameUv(b.mFromA, b.mFromB) || !sameUv(b.mToA, b.mToB)))
                continue;
            const double wa = width(b, b.mA), wb = width(b, b.mB);
            if (!alike(wa, wb, sLengthRatio))
                continue;
            bool goesOn = false;
            for (const auto& [side, w] : { std::pair{ b.mA, wa }, std::pair{ b.mB, wb } })
                for (unsigned i : bendsOf[side])
                {
                    const Bend& o = bends[i];
                    goesOn = goesOn
                        || (&o != &b && o.mConvex == b.mConvex && alike(o.mAngle, b.mAngle, 2.0)
                            && std::abs(dot(o.mDirection, b.mDirection)) > 0.9 && away(b, o.mFromA) > 0.3 * w);
                }
            if (!goesOn)
                continue;
            join(b.mFromA, b.mFromB);
            join(b.mToA, b.mToB);
        }
        if (std::none_of(touched.begin(), touched.end(), [](bool t) { return t; }))
            return 0;
        // What shaded as one before goes on as one, across a UV seam too.
        for (std::size_t i = 0, first = 0; i < nv; ++i)
        {
            if (point[order[i]] != point[order[first]])
                first = i;
            for (std::size_t j = first; j < i; ++j)
                if (dot(normalOf(order[i]), normalOf(order[j])) > 0.99999)
                    joined[root(joined, order[i])] = root(joined, order[j]);
        }
        std::vector<D3> sum(nv);
        std::vector<bool> changed(nv, false);
        for (unsigned v = 0; v < nv; ++v)
            if (touched[v])
                changed[root(joined, v)] = true;
        for (const Side& s : sides)
            for (int k = 0; k < 3; ++k)
            {
                const unsigned r = root(joined, s.mVertex[k]);
                if (!changed[r])
                    continue;
                // Weighted by the angle at the corner, so how a side is cut into triangles does not matter.
                const D3 u = unit(at(s.mVertex[(k + 1) % 3]) - at(s.mVertex[k]));
                const D3 w = unit(at(s.mVertex[(k + 2) % 3]) - at(s.mVertex[k]));
                sum[r] = sum[r] + s.mNormal * std::acos(std::clamp(dot(u, w), -1.0, 1.0));
            }
        std::size_t count = 0;
        for (unsigned v = 0; v < nv; ++v)
        {
            const unsigned r = root(joined, v);
            if (!changed[r] || length(sum[r]) < 1e-3)
                continue;
            const D3 n = unit(sum[r]);
            normals[v] = osg::Vec3f(static_cast<float>(n.x), static_cast<float>(n.y), static_cast<float>(n.z));
            ++count;
        }
        return count;
    }

    bool isHardStyle(std::string_view path)
    {
        const std::string_view name = path.substr(path.find_last_of('/') + 1);
        const std::initializer_list<std::string_view> words{ "rock", "boulder", "terrain", "dwrv", "dwe", "dae", "_ice", "_ic_", "crystal", "glass" };
        return std::any_of(words.begin(), words.end(),
            [&](std::string_view word) { return name.find(word) != std::string_view::npos; });
    }

    std::size_t smoothFileNormals(NIFFile& file)
    {
        if (isHardStyle(file.mPath.value()) || !standsStill(file))
            return 0;
        std::size_t changed = 0;
        for (const DrawnShape& s : drawnShapes(file))
        {
            if (s.mAlpha || s.mFixed)
                continue;
            auto& data = static_cast<NiTriShapeData&>(s.mShape->mData.get());
            const auto* uv = data.mUVList.empty() ? nullptr : &data.mUVList.front();
            if (smoothRoundNormals(data.mVertices, data.mNormals, uv, data.mTriangles) != 0)
                ++changed;
        }
        return changed;
    }
}
