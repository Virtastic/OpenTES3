#include "roundshape.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <initializer_list>
#include <numeric>
#include <unordered_map>

#include "roundmath.hpp"

namespace Nif
{
    using namespace Round;

    namespace
    {
        // Points closer than this are one point of the surface.
        constexpr double sWeld = 1.0 / 128;
        // A side may turn away from the curve's tangent by 6 to 33 degrees at each end: from about
        // 30 sides (round enough) to 6 (fewer is a shape of its own: a box, a prism).
        constexpr double sMinTilt = 0.105;
        constexpr double sMaxTilt = 0.545;
        constexpr double sBendRatio = 2.6;
        // And go on in about the same direction (45 degrees, seen along the surface).
        constexpr double sStraightOn = 0.707;

        struct Edge
        {
            unsigned mP = 0, mQ = 0; // welded points, mP < mQ
            int mTriangles = 0;
            // The vertices at mP and mQ of the first two triangles (as corners into the vertex table).
            unsigned mVertexP[2] = {}, mVertexQ[2] = {};
            unsigned mTriangle[2] = {};
            bool mForward[2] = {};
            bool mFixed = false;
            bool mCrease = false; // open, or its two sides shade apart
            // Sine of the angle between the edge and the curve's tangent at each end; > 0 bulges out.
            double mTiltP = 0, mTiltQ = 0;
            D3 mOffset; // from the middle of the edge to the curve
            double mOffsetLength = 0;
            double mLength = 0;
            bool mUsable = false; // both ends bend alike, within the limits
            bool mSplit = false;
        };

        class Rounder
        {
        public:
            Rounder(const std::vector<RoundPart>& parts, const RoundOptions& options)
                : mParts(parts)
                , mOptions(options)
            {
            }

            std::vector<RoundedShape> run()
            {
                std::vector<RoundedShape> out(mParts.size());
                gather();
                if (mTriangles.empty())
                    return out;
                buildEdges();
                measureSmooth();
                measureCreases();
                if (!choose())
                    return out;
                emit(out);
                return out;
            }

        private:
            struct Triangle
            {
                unsigned mPart;
                unsigned mVertex[3]; // into mPoint / mNormal
                unsigned mEdge[3]; // 0-1, 1-2, 2-0
            };

            void gather()
            {
                std::size_t vertices = 0, triangles = 0;
                for (const RoundPart& part : mParts)
                {
                    vertices += part.mVertices->size();
                    triangles += part.mTriangles->size() / 3;
                }
                mPoint.reserve(vertices);
                mNormal.reserve(vertices);
                mPosition.reserve(vertices);
                mTriangles.reserve(triangles);
                // A hash of cells, the points of one chained through `next`.
                std::unordered_map<std::uint64_t, unsigned> grid;
                std::vector<unsigned> next;
                grid.reserve(vertices);
                next.reserve(vertices);
                const auto key = [](const std::array<long long, 3>& c) {
                    std::uint64_t h = static_cast<std::uint64_t>(c[0]) * 0x9e3779b97f4a7c15ull;
                    h ^= static_cast<std::uint64_t>(c[1]) * 0xc2b2ae3d27d4eb4full;
                    h ^= static_cast<std::uint64_t>(c[2]) * 0x165667b19e3779f9ull;
                    return h ^ (h >> 29);
                };
                constexpr double cell = 16 * sWeld;
                for (const RoundPart& part : mParts)
                {
                    mFirstVertex.push_back(static_cast<unsigned>(mPoint.size()));
                    const auto& m = part.mRotation;
                    for (std::size_t v = 0; v < part.mVertices->size(); ++v)
                    {
                        const osg::Vec3f& s = (*part.mVertices)[v];
                        const osg::Vec3f& n = (*part.mNormals)[v];
                        const D3 p{ m[0] * s.x() + m[1] * s.y() + m[2] * s.z() + part.mTranslation[0],
                            m[3] * s.x() + m[4] * s.y() + m[5] * s.z() + part.mTranslation[1],
                            m[6] * s.x() + m[7] * s.y() + m[8] * s.z() + part.mTranslation[2] };
                        mNormal.push_back(unit({ m[0] * n.x() + m[1] * n.y() + m[2] * n.z(),
                            m[3] * n.x() + m[4] * n.y() + m[5] * n.z(), m[6] * n.x() + m[7] * n.y() + m[8] * n.z() }));
                        if (!(std::abs(p.x) < 1e7 && std::abs(p.y) < 1e7 && std::abs(p.z) < 1e7))
                        {
                            mPoint.push_back(sNone);
                            continue;
                        }
                        // The cell the point is in, and the one next to it where it lies at the border.
                        std::array<long long, 3> at[2];
                        const double c[3] = { p.x / cell, p.y / cell, p.z / cell };
                        for (int k = 0; k < 3; ++k)
                        {
                            const double low = std::floor(c[k]), part2 = c[k] - low;
                            at[0][k] = static_cast<long long>(low);
                            at[1][k] = at[0][k] + (part2 < sWeld / cell ? -1 : part2 > 1 - sWeld / cell ? 1 : 0);
                        }
                        unsigned found = sNone;
                        for (int i = 0; i < 8 && found == sNone; ++i)
                        {
                            const int pick[3] = { i & 1, (i >> 1) & 1, i >> 2 };
                            bool again = false;
                            for (int k = 0; k < 3; ++k)
                                again = again || (pick[k] == 1 && at[1][k] == at[0][k]);
                            if (again)
                                continue;
                            const auto it = grid.find(key({ at[pick[0]][0], at[pick[1]][1], at[pick[2]][2] }));
                            for (unsigned q = it == grid.end() ? sNone : it->second; q != sNone; q = next[q])
                                if (const D3 d = mPosition[q] - p; dot(d, d) <= sWeld * sWeld)
                                {
                                    found = q;
                                    break;
                                }
                        }
                        if (found == sNone)
                        {
                            found = static_cast<unsigned>(mPosition.size());
                            mPosition.push_back(p);
                            const auto [it, added] = grid.emplace(key(at[0]), found);
                            next.push_back(added ? sNone : it->second);
                            it->second = found;
                        }
                        mPoint.push_back(found);
                    }
                }
                for (unsigned p = 0; p < mParts.size(); ++p)
                {
                    const auto& t = *mParts[p].mTriangles;
                    const std::size_t nv = mParts[p].mVertices->size();
                    for (std::size_t i = 0; i + 2 < t.size(); i += 3)
                    {
                        // A triangle that cannot be used still goes out as it came (emit()).
                        Triangle tri{ p, { sNone, sNone, sNone }, { sNone, sNone, sNone } };
                        if (t[i] < nv && t[i + 1] < nv && t[i + 2] < nv)
                            for (int k = 0; k < 3; ++k)
                                tri.mVertex[k] = mFirstVertex[p] + t[i + k];
                        mTriangles.push_back(tri);
                    }
                }
            }

            void buildEdges()
            {
                std::unordered_map<std::uint64_t, unsigned> index;
                index.reserve(mTriangles.size() * 2);
                mEdges.reserve(mTriangles.size() * 2);
                for (unsigned t = 0; t < mTriangles.size(); ++t)
                {
                    Triangle& tri = mTriangles[t];
                    if (tri.mVertex[0] == sNone)
                        continue;
                    const unsigned c[3] = { mPoint[tri.mVertex[0]], mPoint[tri.mVertex[1]], mPoint[tri.mVertex[2]] };
                    if (c[0] == sNone || c[1] == sNone || c[2] == sNone || c[0] == c[1] || c[1] == c[2] || c[0] == c[2])
                        continue;
                    for (int k = 0; k < 3; ++k)
                    {
                        const unsigned va = tri.mVertex[k], vb = tri.mVertex[(k + 1) % 3];
                        const unsigned a = mPoint[va], b = mPoint[vb];
                        const bool forward = a < b;
                        const std::uint64_t id = (static_cast<std::uint64_t>(std::min(a, b)) << 32) | std::max(a, b);
                        const auto [it, added] = index.emplace(id, static_cast<unsigned>(mEdges.size()));
                        if (added)
                        {
                            Edge e;
                            e.mP = std::min(a, b);
                            e.mQ = std::max(a, b);
                            e.mLength = length(mPosition[e.mQ] - mPosition[e.mP]);
                            mEdges.push_back(e);
                        }
                        Edge& e = mEdges[it->second];
                        if (e.mTriangles < 2)
                        {
                            e.mVertexP[e.mTriangles] = forward ? va : vb;
                            e.mVertexQ[e.mTriangles] = forward ? vb : va;
                            e.mTriangle[e.mTriangles] = t;
                            e.mForward[e.mTriangles] = forward;
                        }
                        ++e.mTriangles;
                        e.mFixed = e.mFixed || mParts[tri.mPart].mFixed;
                        tri.mEdge[k] = it->second;
                    }
                }
                // The edges at each point, packed: mAtPoint[mFirstAt[p]] .. mAtPoint[mFirstAt[p + 1]].
                mFirstAt.assign(mPosition.size() + 1, 0);
                for (const Edge& e : mEdges)
                {
                    ++mFirstAt[e.mP + 1];
                    ++mFirstAt[e.mQ + 1];
                }
                std::partial_sum(mFirstAt.begin(), mFirstAt.end(), mFirstAt.begin());
                mAtPoint.resize(2 * mEdges.size());
                std::vector<unsigned> fill(mFirstAt.begin(), mFirstAt.end() - 1);
                for (unsigned i = 0; i < mEdges.size(); ++i)
                {
                    mAtPoint[fill[mEdges[i].mP]++] = i;
                    mAtPoint[fill[mEdges[i].mQ]++] = i;
                }
            }

            D3 along(const Edge& e, unsigned from) const
            {
                return unit(e.mP == from ? mPosition[e.mQ] - mPosition[e.mP] : mPosition[e.mP] - mPosition[e.mQ]);
            }

            /// The PN construction: the middle of the cubic whose ends lie flat on the two normals.
            void bend(Edge& e, const D3& np, const D3& nq)
            {
                const D3 d = mPosition[e.mQ] - mPosition[e.mP];
                const double wp = dot(d, np), wq = -dot(d, nq);
                e.mTiltP = -wp / e.mLength;
                e.mTiltQ = -wq / e.mLength;
                e.mOffset = (np * wp + nq * wq) * (-1.0 / 8);
                e.mOffsetLength = length(e.mOffset);
                const double a = std::abs(e.mTiltP), b = std::abs(e.mTiltQ);
                e.mUsable = !e.mFixed && e.mOffsetLength >= mOptions.mMinOffset && e.mTiltP * e.mTiltQ > 0
                    && a >= sMinTilt && b >= sMinTilt && a <= sMaxTilt && b <= sMaxTilt && alike(a, b, sBendRatio);
            }

            void measureSmooth()
            {
                for (Edge& e : mEdges)
                {
                    if (e.mTriangles == 2 && e.mForward[0] != e.mForward[1])
                    {
                        const D3 np = mNormal[e.mVertexP[0]], nq = mNormal[e.mVertexQ[0]];
                        e.mCrease = dot(np, mNormal[e.mVertexP[1]]) < sSameNormal
                            || dot(nq, mNormal[e.mVertexQ[1]]) < sSameNormal;
                        if (!e.mCrease)
                            bend(e, unit(np + mNormal[e.mVertexP[1]]), unit(nq + mNormal[e.mVertexQ[1]]));
                    }
                    else if (e.mTriangles == 1)
                    {
                        e.mCrease = true;
                        e.mFixed = e.mFixed || mOptions.mLockOpenEdges;
                    }
                    else // three triangles, or two that face opposite ways: left alone
                        e.mFixed = true;
                }
            }

            /// The rim of a pot is a crease: nobody's normal follows it, so its own neighbours say how it bends.
            void measureCreases()
            {
                // At each point, the two creases that meet there, if it is two.
                std::vector<std::array<unsigned, 3>> at(mPosition.size(), { sNone, sNone, 0 });
                for (unsigned i = 0; i < mEdges.size(); ++i)
                    if (mEdges[i].mCrease)
                        for (unsigned p : { mEdges[i].mP, mEdges[i].mQ })
                        {
                            if (at[p][2] < 2)
                                at[p][at[p][2]] = i;
                            ++at[p][2];
                        }
                const auto normalAt = [&](unsigned p) -> D3 {
                    if (at[p][2] != 2)
                        return {};
                    return unit(along(mEdges[at[p][0]], p) + along(mEdges[at[p][1]], p)) * -1.0;
                };
                for (Edge& e : mEdges)
                {
                    if (!e.mCrease || e.mFixed)
                        continue;
                    const D3 np = normalAt(e.mP), nq = normalAt(e.mQ);
                    if (dot(np, np) < 0.5 || dot(nq, nq) < 0.5)
                        continue;
                    bend(e, np, nq);
                }
            }

            /// Whether the profile goes on past `point` with a side like this one.
            bool goesOn(unsigned index, unsigned point) const
            {
                const Edge& e = mEdges[index];
                const D3 dir = along(e, point) * -1.0; // leaving the edge at `point`
                const double bendHere = std::abs(point == e.mP ? e.mTiltP : e.mTiltQ) / e.mLength;
                double best = sStraightOn;
                const Edge* next = nullptr;
                for (unsigned at = mFirstAt[point]; at < mFirstAt[point + 1]; ++at)
                {
                    const unsigned i = mAtPoint[at];
                    if (i == index || mEdges[i].mCrease != e.mCrease)
                        continue;
                    const double c = dot(dir, along(mEdges[i], point));
                    if (c > best)
                    {
                        best = c;
                        next = &mEdges[i];
                    }
                }
                if (next == nullptr || !next->mUsable || next->mTiltP * e.mTiltP <= 0)
                    return false;
                const double bendNext = std::abs(point == next->mP ? next->mTiltP : next->mTiltQ) / next->mLength;
                return alike(next->mLength, e.mLength, sLengthRatio) && alike(bendNext, bendHere, sBendRatio);
            }

            bool choose()
            {
                std::vector<bool> round(mEdges.size(), false);
                bool any = false;
                for (unsigned i = 0; i < mEdges.size(); ++i)
                    if (mEdges[i].mUsable && (goesOn(i, mEdges[i].mP) || goesOn(i, mEdges[i].mQ)))
                        round[i] = any = true;
                if (!any)
                    return false;
                // The diagonal of a side has no next one, but must follow the sides' edges it lies between.
                std::vector<bool> diagonal(mEdges.size(), false);
                for (unsigned i = 0; i < mEdges.size(); ++i)
                {
                    const Edge& e = mEdges[i];
                    if (round[i] || e.mCrease || e.mFixed || e.mTriangles != 2 || e.mTiltP * e.mTiltQ <= 0
                        || std::abs(e.mTiltP) > sMaxTilt || std::abs(e.mTiltQ) > sMaxTilt)
                        continue;
                    bool both = true;
                    for (unsigned t : e.mTriangle)
                    {
                        bool side = false;
                        for (unsigned o : mTriangles[t].mEdge)
                            side = side
                                || (o != i && round[o] && dot(mEdges[o].mOffset, e.mOffset) > 0
                                    && alike(mEdges[o].mOffsetLength, e.mOffsetLength, 2.0));
                        both = both && side;
                    }
                    diagonal[i] = both;
                }
                for (unsigned i = 0; i < mEdges.size(); ++i)
                    mEdges[i].mSplit = round[i] || diagonal[i];
                return clear();
            }

            /// A plate lying on the round side (the eyes of a bucket's handle) stays where it is, so a
            /// side that would come out through it stays flat. False when no split is left.
            bool clear()
            {
                struct Still
                {
                    D3 mCorner, mU, mV, mLow, mHigh;
                    unsigned mPoints[3];
                };
                std::vector<Still> still;
                for (const Triangle& t : mTriangles)
                {
                    if (t.mEdge[0] == sNone || mEdges[t.mEdge[0]].mSplit || mEdges[t.mEdge[1]].mSplit
                        || mEdges[t.mEdge[2]].mSplit)
                        continue;
                    Still s;
                    D3 c[3];
                    for (int k = 0; k < 3; ++k)
                    {
                        s.mPoints[k] = mPoint[t.mVertex[k]];
                        c[k] = mPosition[s.mPoints[k]];
                    }
                    s.mCorner = c[0];
                    s.mU = c[1] - c[0];
                    s.mV = c[2] - c[0];
                    s.mLow = { std::min({ c[0].x, c[1].x, c[2].x }), std::min({ c[0].y, c[1].y, c[2].y }),
                        std::min({ c[0].z, c[1].z, c[2].z }) };
                    s.mHigh = { std::max({ c[0].x, c[1].x, c[2].x }), std::max({ c[0].y, c[1].y, c[2].y }),
                        std::max({ c[0].z, c[1].z, c[2].z }) };
                    still.push_back(s);
                }
                std::sort(still.begin(), still.end(), [](const Still& a, const Still& b) { return a.mLow.x < b.mLow.x; });
                bool any = false;
                for (Edge& e : mEdges)
                {
                    if (!e.mSplit)
                        continue;
                    const D3 p = mPosition[e.mP], q = mPosition[e.mQ], tip = (p + q) * 0.5 + e.mOffset;
                    const D3 low{ std::min({ p.x, q.x, tip.x }), std::min({ p.y, q.y, tip.y }),
                        std::min({ p.z, q.z, tip.z }) };
                    const D3 high{ std::max({ p.x, q.x, tip.x }), std::max({ p.y, q.y, tip.y }),
                        std::max({ p.z, q.z, tip.z }) };
                    for (const Still& s : still)
                    {
                        if (s.mLow.x > high.x)
                            break;
                        if (s.mHigh.x < low.x || s.mLow.y > high.y || s.mHigh.y < low.y
                            || s.mLow.z > high.z || s.mHigh.z < low.z)
                            continue;
                        if (std::any_of(s.mPoints, s.mPoints + 3, [&](unsigned c) { return c == e.mP || c == e.mQ; }))
                            continue;
                        if (comesThrough(s.mCorner, s.mU, s.mV, p * 0.75 + q * 0.25, e.mOffset * 0.5)
                            || comesThrough(s.mCorner, s.mU, s.mV, (p + q) * 0.5, e.mOffset)
                            || comesThrough(s.mCorner, s.mU, s.mV, p * 0.25 + q * 0.75, e.mOffset * 0.5))
                        {
                            e.mSplit = false;
                            break;
                        }
                    }
                    any = any || e.mSplit;
                }
                return any;
            }

            static bool comesThrough(const D3& corner, const D3& u, const D3& v, const D3& from, const D3& move)
            {
                const D3 h = cross(move, v);
                const double det = dot(u, h);
                if (std::abs(det) < 1e-12)
                    return false;
                const D3 s = from - corner, w = cross(s, u);
                const double a = dot(s, h) / det, b = dot(move, w) / det, t = dot(v, w) / det;
                // A little past the end too: just under a plate is through it as far as the depth buffer can tell.
                return a >= 0 && b >= 0 && a + b <= 1 && t >= 0 && t <= 1.25;
            }

            void emit(std::vector<RoundedShape>& out) const
            {
                std::vector<std::unordered_map<std::uint32_t, unsigned short>> added(mParts.size());
                for (std::size_t p = 0; p < mParts.size(); ++p)
                    out[p].mTriangles.reserve(mParts[p].mTriangles->size() * 2);
                std::size_t inPart = 0;
                for (std::size_t t = 0; t < mTriangles.size(); ++t)
                {
                    const Triangle& tri = mTriangles[t];
                    inPart = t == 0 || mTriangles[t - 1].mPart != tri.mPart ? 0 : inPart + 1;
                    const RoundPart& part = mParts[tri.mPart];
                    RoundedShape& shape = out[tri.mPart];
                    const unsigned short* v = part.mTriangles->data() + 3 * inPart;
                    unsigned short mid[3] = {};
                    int splits = 0;
                    for (int k = 0; k < 3; ++k)
                    {
                        if (tri.mEdge[k] == sNone || !mEdges[tri.mEdge[k]].mSplit)
                            continue;
                        const unsigned short a = std::min(v[k], v[(k + 1) % 3]), b = std::max(v[k], v[(k + 1) % 3]);
                        const auto [it, isNew] = added[tri.mPart].emplace((static_cast<std::uint32_t>(a) << 16) | b, 0);
                        if (isNew)
                        {
                            const std::size_t at = part.mVertices->size() + shape.mAdded.size();
                            // All or nothing: a shape past 16-bit indices would leave its neighbours' edges open.
                            // 65535 vertices are the most: index 65535 ends a strip on WebGL2.
                            if (at >= 65535)
                            {
                                out.assign(mParts.size(), RoundedShape{});
                                return;
                            }
                            it->second = static_cast<unsigned short>(at);
                            shape.mAdded.push_back({ a, b, place(part, a, b, mEdges[tri.mEdge[k]].mOffset) });
                        }
                        mid[k] = it->second;
                        ++splits;
                    }
                    const auto put = [&](unsigned short a, unsigned short b, unsigned short c) {
                        shape.mTriangles.insert(shape.mTriangles.end(), { a, b, c });
                    };
                    if (splits == 0)
                        put(v[0], v[1], v[2]);
                    else if (splits == 3)
                    {
                        put(v[0], mid[0], mid[2]);
                        put(mid[0], v[1], mid[1]);
                        put(mid[2], mid[1], v[2]);
                        put(mid[0], mid[1], mid[2]);
                    }
                    else
                    {
                        // Turned so that the odd edge (the split one of one, the whole one of two) is a-b.
                        int k = 0;
                        while ((mid[k] != 0) != (splits == 1))
                            ++k;
                        const unsigned short a = v[k], b = v[(k + 1) % 3], c = v[(k + 2) % 3];
                        if (splits == 1)
                        {
                            put(a, mid[k], c);
                            put(mid[k], b, c);
                        }
                        else
                        {
                            const unsigned short bc = mid[(k + 1) % 3], ca = mid[(k + 2) % 3];
                            put(ca, bc, c);
                            put(a, b, bc);
                            put(a, bc, ca);
                        }
                    }
                }
                for (RoundedShape& shape : out)
                    if (shape.mAdded.empty())
                        shape.mTriangles = {};
            }

            static osg::Vec3f place(const RoundPart& part, unsigned short a, unsigned short b, const D3& offset)
            {
                // Back into the shape's space: the matrix is a rotation times a scale.
                const auto& m = part.mRotation;
                const double s2 = m[0] * m[0] + m[3] * m[3] + m[6] * m[6];
                const double x = (m[0] * offset.x + m[3] * offset.y + m[6] * offset.z) / s2;
                const double y = (m[1] * offset.x + m[4] * offset.y + m[7] * offset.z) / s2;
                const double z = (m[2] * offset.x + m[5] * offset.y + m[8] * offset.z) / s2;
                const osg::Vec3f& p = (*part.mVertices)[a];
                const osg::Vec3f& q = (*part.mVertices)[b];
                return osg::Vec3f(static_cast<float>((static_cast<double>(p.x()) + q.x()) / 2 + x),
                    static_cast<float>((static_cast<double>(p.y()) + q.y()) / 2 + y),
                    static_cast<float>((static_cast<double>(p.z()) + q.z()) / 2 + z));
            }

            static constexpr unsigned sNone = ~0u;

            const std::vector<RoundPart>& mParts;
            const RoundOptions& mOptions;
            std::vector<unsigned> mFirstVertex;
            std::vector<unsigned> mPoint; // vertex -> welded point
            std::vector<D3> mNormal; // per vertex
            std::vector<D3> mPosition; // per point
            std::vector<Triangle> mTriangles;
            std::vector<Edge> mEdges;
            std::vector<unsigned> mAtPoint, mFirstAt;
        };
    }

    std::vector<RoundedShape> roundOutlines(const std::vector<RoundPart>& parts, const RoundOptions& options)
    {
        return Rounder(parts, options).run();
    }
    namespace
    {
        bool hasWord(std::string_view name, std::initializer_list<std::string_view> words)
        {
            return std::any_of(words.begin(), words.end(),
                [&](std::string_view word) { return name.find(word) != std::string_view::npos; });
        }
    }

    bool mayRound(std::string_view path)
    {
        const std::size_t first = path.find('/'), last = path.find_last_of('/');
        if (first == std::string_view::npos || first == last || first + 2 != path.find('/', first + 1))
            return false; // meshes/<one letter>/...
        const char kind = path[first + 1];
        const std::string_view name = path.substr(last + 1);
        const auto has = [&](std::initializer_list<std::string_view> words) { return hasWord(name, words); };
        if (has({ "rock", "boulder", "terrain", "dwrv", "dwe", "dae", "_ice", "crystal", "corpse", "grass", "kelp",
                "vine", "fern" }))
            return false;
        switch (kind)
        {
            case 'a': // armour
                return !has({ "glass", "ebony" });
            case 'f': // furniture and plants
            case 'l': // lamps
            case 'm': // things to pick up
            case 'n': // potions and ingredients
            case 'o': // containers
                return true;
            case 'i': // indoors
            case 'x': // outdoors
                return has({ "column", "pillar", "_pole", "post", "piling", "railing", "barnacle", "waterspout",
                    "flora_", "bell" });
            default:
                return false;
        }
    }
}
