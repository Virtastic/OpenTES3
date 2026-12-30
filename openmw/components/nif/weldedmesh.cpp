#include "weldedmesh.hpp"

#include <algorithm>
#include <cstdint>
#include <unordered_map>

namespace Nif
{
    using namespace Round;

    namespace
    {
        // Points closer than this are one point (as in roundshape.cpp).
        constexpr double sWeld = 1.0 / 128;
    }

    WeldedMesh::WeldedMesh(const std::vector<RoundPart>& parts)
    {
        std::vector<D3> place;
        for (const RoundPart& part : parts)
        {
            mFirstVertex.push_back(static_cast<unsigned>(place.size()));
            const auto& m = part.mRotation;
            for (std::size_t v = 0; v < part.mVertices->size(); ++v)
            {
                const osg::Vec3f& s = (*part.mVertices)[v];
                const osg::Vec3f& n = (*part.mNormals)[v];
                place.push_back({ m[0] * s.x() + m[1] * s.y() + m[2] * s.z() + part.mTranslation[0],
                    m[3] * s.x() + m[4] * s.y() + m[5] * s.z() + part.mTranslation[1],
                    m[6] * s.x() + m[7] * s.y() + m[8] * s.z() + part.mTranslation[2] });
                mNormal.push_back(unit({ m[0] * n.x() + m[1] * n.y() + m[2] * n.z(),
                    m[3] * n.x() + m[4] * n.y() + m[5] * n.z(), m[6] * n.x() + m[7] * n.y() + m[8] * n.z() }));
            }
        }
        // A grid of cells, the points of one chained through `next`. A vertex near a cell's border looks into the
        // neighbour too. A place that is no number welds to nothing.
        constexpr double cell = 16 * sWeld;
        const auto key = [](long long x, long long y, long long z) {
            const std::uint64_t h = static_cast<std::uint64_t>(x) * 0x9e3779b97f4a7c15ull
                ^ static_cast<std::uint64_t>(y) * 0xc2b2ae3d27d4eb4full ^ static_cast<std::uint64_t>(z) * 0x165667b19e3779f9ull;
            return h ^ (h >> 29);
        };
        std::unordered_map<std::uint64_t, unsigned> grid;
        std::vector<unsigned> next;
        grid.reserve(place.size());
        mPoint.assign(place.size(), sNone);
        mPosition.reserve(place.size());
        for (std::size_t v = 0; v < place.size(); ++v)
        {
            const D3& p = place[v];
            if (!(std::abs(p.x) < 1e7 && std::abs(p.y) < 1e7 && std::abs(p.z) < 1e7))
                continue;
            const double c[3] = { p.x / cell, p.y / cell, p.z / cell };
            long long low[3], high[3];
            for (int k = 0; k < 3; ++k)
            {
                low[k] = static_cast<long long>(std::floor(c[k] - sWeld / cell));
                high[k] = static_cast<long long>(std::floor(c[k] + sWeld / cell));
            }
            unsigned found = sNone;
            for (long long x = low[0]; x <= high[0]; ++x)
                for (long long y = low[1]; y <= high[1]; ++y)
                    for (long long z = low[2]; z <= high[2]; ++z)
                        if (const auto it = grid.find(key(x, y, z)); it != grid.end())
                            for (unsigned q = it->second; q != sNone; q = next[q])
                                if (const D3 d = mPosition[q] - p; dot(d, d) <= sWeld * sWeld)
                                    found = std::min(found, q); // the first there was, whatever the cells' order
            if (found == sNone)
            {
                found = static_cast<unsigned>(mPosition.size());
                mPosition.push_back(p);
                const auto [it, added] = grid.emplace(key(static_cast<long long>(std::floor(c[0])),
                                                          static_cast<long long>(std::floor(c[1])),
                                                          static_cast<long long>(std::floor(c[2]))),
                    found);
                next.push_back(added ? sNone : it->second);
                it->second = found;
            }
            mPoint[v] = found;
        }

        struct Side
        {
            std::uint64_t mKey;
            unsigned mTriangle, mCorner;
            bool mForward;
        };
        std::vector<Side> sides;
        for (unsigned p = 0; p < parts.size(); ++p)
        {
            const auto& t = *parts[p].mTriangles;
            const std::size_t nv = parts[p].mVertices->size();
            for (std::size_t i = 0; i + 2 < t.size(); i += 3)
            {
                Triangle tri{ p, { sNone, sNone, sNone }, { sNone, sNone, sNone }, false };
                if (t[i] < nv && t[i + 1] < nv && t[i + 2] < nv)
                {
                    for (int k = 0; k < 3; ++k)
                        tri.mVertex[k] = mFirstVertex[p] + t[i + k];
                    const unsigned a = mPoint[tri.mVertex[0]], b = mPoint[tri.mVertex[1]], c = mPoint[tri.mVertex[2]];
                    tri.mUsable = a != sNone && b != sNone && c != sNone && a != b && b != c && a != c;
                }
                if (tri.mUsable)
                    for (unsigned k = 0; k < 3; ++k)
                    {
                        const std::uint64_t a = mPoint[tri.mVertex[k]], b = mPoint[tri.mVertex[(k + 1) % 3]];
                        sides.push_back({ (std::min(a, b) << 32) | std::max(a, b),
                            static_cast<unsigned>(mTriangles.size()), k, a < b });
                    }
                mTriangles.push_back(tri);
            }
        }
        std::sort(sides.begin(), sides.end(), [](const Side& a, const Side& b) {
            return a.mKey < b.mKey || (a.mKey == b.mKey && a.mTriangle < b.mTriangle);
        });
        for (std::size_t first = 0, last = 0; first < sides.size(); first = last)
        {
            while (last < sides.size() && sides[last].mKey == sides[first].mKey)
                ++last;
            Edge e{ static_cast<unsigned>(sides[first].mKey >> 32), static_cast<unsigned>(sides[first].mKey),
                { sides[first].mTriangle, sNone }, static_cast<unsigned>(last - first), false };
            if (last - first > 1)
            {
                e.mTriangle[1] = sides[first + 1].mTriangle;
                e.mTurned = sides[first].mForward == sides[first + 1].mForward;
            }
            for (std::size_t i = first; i < last; ++i)
                mTriangles[sides[i].mTriangle].mEdge[sides[i].mCorner] = static_cast<unsigned>(mEdges.size());
            mEdges.push_back(e);
        }
    }

    D3 WeldedMesh::areaVector(std::size_t triangle) const
    {
        const Triangle& t = mTriangles[triangle];
        const D3 a = position(t.mVertex[0]);
        return cross(position(t.mVertex[1]) - a, position(t.mVertex[2]) - a);
    }
}
