#include "finershape.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <unordered_map>
#include <utility>

#include "roundmath.hpp"

namespace Nif
{
    using namespace Round;

    namespace
    {
        constexpr unsigned sNone = ~0u;
        // Points closer than this are one point of the surface.
        constexpr double sWeld = 1.0 / 128;
        // Two normals at a point this alike (18 degrees) belong to one smooth surface.
        constexpr double sOneSurface = 0.95;

        // The middle of a side moves by no more than this share of the height of the higher triangle beside it.
        constexpr double sMostSwing = 0.2;

        // The sides of a haft are this alike in width; a blade and its bevel are not.
        constexpr double sSidesAlike = 1.8;
        // Between unlike sides an edge is one from this share of the angle on. At a third the six sides of a sword's
        // grip, which are not quite alike, came out faceted.
        constexpr double sBevel = 2.0 / 3;

        std::uint64_t pairKey(unsigned a, unsigned b)
        {
            return (static_cast<std::uint64_t>(std::min(a, b)) << 32) | std::max(a, b);
        }

        class Refiner
        {
        public:
            Refiner(const std::vector<RoundPart>& parts, const FinerOptions& options)
                : mParts(parts)
                , mOptions(options)
                , mMaxTilt(std::sin(options.mMaxTilt * 3.14159265358979 / 180))
            {
            }

            std::vector<FinerShape> run()
            {
                mOut.resize(mParts.size());
                gather();
                bool any = false;
                if (mOptions.mHardEdge > 0)
                {
                    findEdges();
                    any = partLight();
                }
                for (int level = 0; level < mOptions.mLevels; ++level)
                {
                    findEdges();
                    bendSmooth();
                    if (!mOptions.mStraightLines)
                        bendCreases();
                    dropPillows();
                    dropFolds();
                    keepClear();
                    dropPillows();
                    dropFolds();
                    if (!halve())
                        break;
                    any = true;
                }
                if (!any || mTooMany)
                    return std::vector<FinerShape>(mParts.size());
                for (const Triangle& t : mTriangles)
                    for (const unsigned v : t.mVertex)
                        mOut[t.mPart].mTriangles.push_back(static_cast<unsigned short>(v));
                for (FinerShape& shape : mOut)
                    if (shape.mAdded.empty())
                        shape = {};
                return std::move(mOut);
            }

        private:
            struct Part
            {
                std::vector<unsigned> mPoint; // vertex -> welded point
                std::vector<D3> mNormal; // shared space
            };
            struct Triangle
            {
                unsigned mPart;
                std::array<unsigned, 3> mVertex; // in the part
                std::array<unsigned, 3> mEdge; // 0-1, 1-2, 2-0
                bool mUsed; // a surface: three points
            };
            struct Use
            {
                unsigned mTriangle, mSide;
            };
            struct Edge
            {
                unsigned mP = 0, mQ = 0; // mP < mQ
                std::array<Use, 2> mUse{ Use{ sNone, 0 }, Use{ sNone, 0 } };
                int mUses = 0;
                bool mFixed = false;
                bool mCrease = false;
                bool mSplit = false;
                D3 mOffset;
                unsigned mMiddle = sNone; // the welded point it gets
            };

            void gather()
            {
                std::unordered_map<std::uint64_t, unsigned> grid;
                std::vector<unsigned> next;
                constexpr double cell = 16 * sWeld;
                const auto key = [](long long x, long long y, long long z) {
                    std::uint64_t h = static_cast<std::uint64_t>(x) * 0x9e3779b97f4a7c15ull;
                    h ^= static_cast<std::uint64_t>(y) * 0xc2b2ae3d27d4eb4full;
                    h ^= static_cast<std::uint64_t>(z) * 0x165667b19e3779f9ull;
                    return h ^ (h >> 29);
                };
                mPart.resize(mParts.size());
                for (std::size_t i = 0; i < mParts.size(); ++i)
                {
                    const RoundPart& in = mParts[i];
                    const auto& m = in.mRotation;
                    Part& part = mPart[i];
                    for (std::size_t v = 0; v < in.mVertices->size(); ++v)
                    {
                        const osg::Vec3f& s = (*in.mVertices)[v];
                        const osg::Vec3f& n = (*in.mNormals)[v];
                        part.mNormal.push_back(unit({ m[0] * n.x() + m[1] * n.y() + m[2] * n.z(),
                            m[3] * n.x() + m[4] * n.y() + m[5] * n.z(), m[6] * n.x() + m[7] * n.y() + m[8] * n.z() }));
                        const D3 p{ m[0] * s.x() + m[1] * s.y() + m[2] * s.z() + in.mTranslation[0],
                            m[3] * s.x() + m[4] * s.y() + m[5] * s.z() + in.mTranslation[1],
                            m[6] * s.x() + m[7] * s.y() + m[8] * s.z() + in.mTranslation[2] };
                        if (!(std::abs(p.x) < 1e7 && std::abs(p.y) < 1e7 && std::abs(p.z) < 1e7))
                        {
                            part.mPoint.push_back(sNone);
                            continue;
                        }
                        const auto low = [&](double c) { return static_cast<long long>(std::floor((c - sWeld) / cell)); };
                        const auto high = [&](double c) { return static_cast<long long>(std::floor((c + sWeld) / cell)); };
                        unsigned found = sNone;
                        for (long long x = low(p.x); x <= high(p.x) && found == sNone; ++x)
                            for (long long y = low(p.y); y <= high(p.y) && found == sNone; ++y)
                                for (long long z = low(p.z); z <= high(p.z) && found == sNone; ++z)
                                    if (const auto it = grid.find(key(x, y, z)); it != grid.end())
                                        for (unsigned q = it->second; q != sNone && found == sNone; q = next[q])
                                            if (length(mPosition[q] - p) <= sWeld)
                                                found = q;
                        if (found == sNone)
                        {
                            found = static_cast<unsigned>(mPosition.size());
                            mPosition.push_back(p);
                            const auto at = [&](double c) { return static_cast<long long>(std::floor(c / cell)); };
                            const auto [it, added] = grid.emplace(key(at(p.x), at(p.y), at(p.z)), found);
                            next.push_back(added ? sNone : it->second);
                            it->second = found;
                        }
                        part.mPoint.push_back(found);
                    }
                    const auto& t = *in.mTriangles;
                    for (std::size_t k = 0; k + 2 < t.size(); k += 3)
                    {
                        Triangle tri{ static_cast<unsigned>(i), { t[k], t[k + 1], t[k + 2] }, { sNone, sNone, sNone }, false };
                        const std::size_t nv = in.mVertices->size();
                        if (tri.mVertex[0] < nv && tri.mVertex[1] < nv && tri.mVertex[2] < nv)
                        {
                            const unsigned a = part.mPoint[t[k]], b = part.mPoint[t[k + 1]], c = part.mPoint[t[k + 2]];
                            tri.mUsed = a != sNone && b != sNone && c != sNone && a != b && b != c && a != c;
                        }
                        mTriangles.push_back(tri);
                    }
                }
            }

            unsigned pointOf(const Triangle& t, int corner) const { return mPart[t.mPart].mPoint[t.mVertex[corner % 3]]; }
            const D3& normalOf(const Triangle& t, int corner) const
            {
                return mPart[t.mPart].mNormal[t.mVertex[corner % 3]];
            }

            void findEdges()
            {
                mEdges.clear();
                std::unordered_map<std::uint64_t, unsigned> index;
                index.reserve(mTriangles.size() * 2);
                for (unsigned t = 0; t < mTriangles.size(); ++t)
                {
                    Triangle& tri = mTriangles[t];
                    if (!tri.mUsed)
                        continue;
                    for (int k = 0; k < 3; ++k)
                    {
                        const unsigned a = pointOf(tri, k), b = pointOf(tri, k + 1);
                        const auto [it, added] = index.emplace(pairKey(a, b), static_cast<unsigned>(mEdges.size()));
                        if (added)
                        {
                            Edge e;
                            e.mP = std::min(a, b);
                            e.mQ = std::max(a, b);
                            mEdges.push_back(e);
                        }
                        Edge& e = mEdges[it->second];
                        if (e.mUses < 2)
                            e.mUse[e.mUses] = { t, static_cast<unsigned>(k) };
                        ++e.mUses;
                        e.mFixed = e.mFixed || mParts[tri.mPart].mFixed;
                        tri.mEdge[k] = it->second;
                    }
                }
                for (Edge& e : mEdges)
                {
                    // An open edge meets the next piece (a cuff, a neck); more than two sides, or two that lie back to
                    // back (a sheet drawn from both sides), leave nothing to say which way is out.
                    if (e.mUses != 2)
                    {
                        e.mFixed = true;
                        continue;
                    }
                    const Triangle &t = mTriangles[e.mUse[0].mTriangle], &u = mTriangles[e.mUse[1].mTriangle];
                    const bool sameWay = pointOf(t, e.mUse[0].mSide) == pointOf(u, e.mUse[1].mSide);
                    const bool back = pointOf(t, e.mUse[0].mSide + 2) == pointOf(u, e.mUse[1].mSide + 2);
                    e.mFixed = e.mFixed || sameWay || back;
                }
            }

            /// The normals of one use of an edge, at its two points.
            std::pair<D3, D3> normalsAt(const Edge& e, const Use& use) const
            {
                const Triangle& t = mTriangles[use.mTriangle];
                const D3 &a = normalOf(t, use.mSide), &b = normalOf(t, use.mSide + 1);
                return pointOf(t, use.mSide) == e.mP ? std::pair(a, b) : std::pair(b, a);
            }

            /// The middle of the cubic between the two points that starts and ends flat on the two normals.
            void bend(Edge& e, const D3& np, const D3& nq, bool post = false)
            {
                const D3 d = mPosition[e.mQ] - mPosition[e.mP];
                const double l = length(d), rp = dot(d, np), rq = -dot(d, nq);
                if (dot(np, np) < 0.5 || dot(nq, nq) < 0.5)
                    return;
                if (!post && (std::abs(rp) > mMaxTilt * l || std::abs(rq) > mMaxTilt * l))
                    return;
                // One end steep and the other flat is a rim shaded round, not a round side: it would only ripple.
                if (rp * rq <= 0 || !alike(std::abs(rp), std::abs(rq), mOptions.mUnlike))
                    return;
                e.mOffset = (np * rp + nq * rq) * (-1.0 / 8);
                if (length(e.mOffset) < mOptions.mMinOffset)
                    return;
                // A long narrow side (the haft of an axe between two knobs) would swing far out on a small tilt.
                double wide = 0;
                for (const Use& use : e.mUse)
                    wide = std::max(wide, length(faceOf(mTriangles[use.mTriangle])) / l);
                if (length(e.mOffset) > sMostSwing * wide)
                    return;
                if (mOptions.mOutwardOnly && dot(e.mOffset, np + nq) < 0)
                    return;
                e.mSplit = true;
            }

            D3 faceOf(const Triangle& t) const
            {
                const D3 &a = mPosition[pointOf(t, 0)], &b = mPosition[pointOf(t, 1)], &c = mPosition[pointOf(t, 2)];
                return cross(b - a, c - a);
            }

            bool shadedApart(const Edge& e) const
            {
                const auto [p0, q0] = normalsAt(e, e.mUse[0]);
                const auto [p1, q1] = normalsAt(e, e.mUse[1]);
                return dot(p0, p1) < sOneSurface || dot(q0, q1) < sOneSurface;
            }

            /// Where the file shades a sharp edge as if it were round, the corners on its two sides get a vertex of
            /// their own with the normal of their side: the mean of the faces reached without crossing an edge.
            bool partLight()
            {
                const double sharp = std::cos(mOptions.mHardEdge * 3.14159265358979 / 180),
                             bevel = std::cos(mOptions.mHardEdge * sBevel * 3.14159265358979 / 180);
                std::vector<bool> hard(mEdges.size(), false), border(mEdges.size(), false);
                bool any = false;
                for (std::size_t i = 0; i < mEdges.size(); ++i)
                {
                    const Edge& e = mEdges[i];
                    if (e.mUses != 2 || e.mFixed || shadedApart(e))
                    {
                        border[i] = true;
                        continue;
                    }
                    const D3 f = faceOf(mTriangles[e.mUse[0].mTriangle]), g = faceOf(mTriangles[e.mUse[1].mTriangle]);
                    const double wide = length(f), other = length(g); // as heights over the edge they share
                    if (wide < 1e-9 || other < 1e-9)
                        continue;
                    const double c = dot(f, g) / (wide * other);
                    if (c < sharp || (c < bevel && !alike(wide, other, sSidesAlike)))
                        hard[i] = border[i] = any = true;
                }
                if (!any)
                    return false;
                // For each corner at the end of such an edge, the fan of faces on its side.
                const auto neighbour = [&](unsigned t, unsigned edge) {
                    const Edge& e = mEdges[edge];
                    return e.mUse[0].mTriangle == t ? e.mUse[1].mTriangle : e.mUse[0].mTriangle;
                };
                struct Corner
                {
                    unsigned mTriangle, mSide;
                    D3 mNormal;
                };
                std::vector<Corner> corners;
                for (unsigned t = 0; t < mTriangles.size(); ++t)
                {
                    const Triangle& tri = mTriangles[t];
                    for (unsigned k = 0; k < 3 && tri.mUsed; ++k)
                    {
                        const unsigned point = pointOf(tri, k);
                        std::vector<unsigned> fan{ t };
                        bool atEdge = false;
                        D3 sum;
                        for (std::size_t i = 0; i < fan.size(); ++i)
                        {
                            const Triangle& f = mTriangles[fan[i]];
                            unsigned s = 0;
                            while (pointOf(f, s) != point)
                                ++s;
                            const D3 a = mPosition[pointOf(f, s + 1)] - mPosition[point],
                                     b = mPosition[pointOf(f, s + 2)] - mPosition[point];
                            // by the angle at the point: how the sides are cut into triangles must not matter
                            sum = sum + unit(cross(a, b)) * std::atan2(length(cross(a, b)), dot(a, b));
                            for (const unsigned edge : { f.mEdge[s], f.mEdge[(s + 2) % 3] })
                            {
                                atEdge = atEdge || hard[edge];
                                if (border[edge])
                                    continue;
                                const unsigned next = neighbour(fan[i], edge);
                                if (std::find(fan.begin(), fan.end(), next) == fan.end())
                                    fan.push_back(next);
                            }
                        }
                        if (atEdge && dot(sum, sum) > 1e-12)
                            corners.push_back({ t, k, unit(sum) });
                    }
                }
                // One vertex for the corners that share their old one and their side.
                std::vector<std::unordered_map<unsigned, std::vector<unsigned>>> made(mParts.size());
                for (const Corner& c : corners)
                {
                    Triangle& tri = mTriangles[c.mTriangle];
                    const unsigned old = tri.mVertex[c.mSide];
                    Part& own = mPart[tri.mPart];
                    std::vector<unsigned>& list = made[tri.mPart][old];
                    unsigned use = sNone;
                    for (const unsigned v : list)
                        if (dot(own.mNormal[v], c.mNormal) > 0.99999)
                            use = v;
                    if (use == sNone)
                    {
                        use = static_cast<unsigned>(own.mPoint.size());
                        list.push_back(use);
                        const unsigned point = own.mPoint[old];
                        own.mPoint.push_back(point);
                        own.mNormal.push_back(c.mNormal);
                        const osg::Vec3f normal = toShape(mParts[tri.mPart], c.mNormal);
                        const auto v = static_cast<unsigned short>(old);
                        mOut[tri.mPart].mAdded.push_back({ v, v, {}, normal / normal.length() });
                    }
                    tri.mVertex[c.mSide] = use;
                }
                for (const Part& part : mPart)
                    mTooMany = mTooMany || part.mPoint.size() > std::min<std::size_t>(mOptions.mMaxVertices, 65535);
                return !corners.empty();
            }

            /// The normals the surface has at the two ends of an edge; sines of how far the edge leaves it there.
            struct Ends
            {
                D3 mNormalP, mNormalQ;
                double mTiltP = 0, mTiltQ = 0;
                double mLength = 0;
            };

            Ends endsOf(const Edge& e) const
            {
                const auto [p0, q0] = normalsAt(e, e.mUse[0]);
                const auto [p1, q1] = normalsAt(e, e.mUse[1]);
                Ends out{ unit(p0 + p1), unit(q0 + q1) };
                const D3 d = mPosition[e.mQ] - mPosition[e.mP];
                out.mLength = length(d);
                out.mTiltP = dot(d, out.mNormalP) / out.mLength;
                out.mTiltQ = -dot(d, out.mNormalQ) / out.mLength;
                return out;
            }

            void bendSmooth()
            {
                std::vector<Ends> ends(mEdges.size());
                for (std::size_t i = 0; i < mEdges.size(); ++i)
                {
                    Edge& e = mEdges[i];
                    if (e.mUses != 2)
                        continue;
                    e.mCrease = shadedApart(e);
                    if (e.mCrease || e.mFixed)
                        continue;
                    ends[i] = endsOf(e);
                    bend(e, ends[i].mNormalP, ends[i].mNormalQ);
                }
                if (mOptions.mPostTilt > mOptions.mMaxTilt)
                    bendPosts(ends);
            }

            void bendPosts(const std::vector<Ends>& ends)
            {
                const double most = std::sin(mOptions.mPostTilt * 3.14159265358979 / 180);
                const auto steep = [&](double tilt) { return std::abs(tilt) > mMaxTilt * 0.9 && std::abs(tilt) <= most; };
                const auto sideOf = [&](unsigned i) { return unit(faceOf(mTriangles[mEdges[i].mUse[0].mTriangle])); };
                std::vector<std::vector<unsigned>> at(mPosition.size());
                for (unsigned i = 0; i < mEdges.size(); ++i)
                    if (ends[i].mLength > 0 && steep(ends[i].mTiltP) && steep(ends[i].mTiltQ)
                        && ends[i].mTiltP * ends[i].mTiltQ > 0)
                    {
                        at[mEdges[i].mP].push_back(i);
                        at[mEdges[i].mQ].push_back(i);
                    }
                for (unsigned i = 0; i < mEdges.size(); ++i)
                {
                    Edge& e = mEdges[i];
                    if (e.mSplit)
                        continue;
                    const auto goesOn = [&](unsigned point) {
                        return std::any_of(at[point].begin(), at[point].end(), [&](unsigned o) {
                            return o != i && ends[o].mTiltP * ends[i].mTiltP > 0
                                && alike(ends[o].mLength, ends[i].mLength, 1.5)
                                && dot(sideOf(o), sideOf(i)) < 0.9; // round the corner, not the line across this side
                        });
                    };
                    const auto isSteep = [&](unsigned point) {
                        return std::find(at[point].begin(), at[point].end(), i) != at[point].end();
                    };
                    if (isSteep(e.mP) && goesOn(e.mP) && goesOn(e.mQ))
                        bend(e, ends[i].mNormalP, ends[i].mNormalQ, true);
                }
            }

            /// Nobody's normal follows a hard line, so where just two of them meet, they say how it runs.
            void bendCreases()
            {
                std::vector<std::array<unsigned, 3>> at(mPosition.size(), { sNone, sNone, 0 });
                for (unsigned i = 0; i < mEdges.size(); ++i)
                    if (mEdges[i].mCrease || mEdges[i].mUses != 2)
                        for (const unsigned p : { mEdges[i].mP, mEdges[i].mQ })
                        {
                            if (at[p][2] < 2)
                                at[p][at[p][2]] = i;
                            ++at[p][2];
                        }
                const auto away = [&](unsigned edge, unsigned from) {
                    const Edge& e = mEdges[edge];
                    return unit(mPosition[e.mP == from ? e.mQ : e.mP] - mPosition[from]);
                };
                const auto outward = [&](unsigned p) {
                    return at[p][2] == 2 ? unit(away(at[p][0], p) + away(at[p][1], p)) * -1.0 : D3{};
                };
                for (Edge& e : mEdges)
                {
                    if (!e.mCrease || e.mFixed)
                        continue;
                    const D3 p = outward(e.mP), q = outward(e.mQ);
                    if (dot(p, q) > 0) // bends the same way at both ends
                        bend(e, p, q);
                }
            }

            D3 middle(const Edge& e) const
            {
                const D3 m = (mPosition[e.mP] + mPosition[e.mQ]) * 0.5;
                return e.mSplit ? m + e.mOffset : m;
            }

            /// The line that cuts a flat side in two leans little on the normals at its ends, however far those turn away
            /// from the side: a square post would swell between straight edges. There it only follows the edges round it.
            void dropPillows()
            {
                const double least = std::cos(mOptions.mMaxTilt * 3.14159265358979 / 180);
                std::vector<unsigned> drop;
                for (unsigned i = 0; i < mEdges.size(); ++i)
                {
                    const Edge& e = mEdges[i];
                    if (!e.mSplit || e.mCrease)
                        continue;
                    const D3 f = unit(faceOf(mTriangles[e.mUse[0].mTriangle])), g = unit(faceOf(mTriangles[e.mUse[1].mTriangle]));
                    if (dot(f, g) < 0.98)
                        continue;
                    // A line that runs the way its normals lean (across the side of a haft) says itself how round it is.
                    const Ends ends = endsOf(e);
                    const auto across = [&](const D3& normal, double tilt) {
                        const double upright = dot(normal, f);
                        return upright < least && std::abs(tilt) < 0.9 * std::sqrt(std::max(0.0, 1 - upright * upright));
                    };
                    if (!across(ends.mNormalP, ends.mTiltP) && !across(ends.mNormalQ, ends.mTiltQ))
                        continue;
                    for (const Use& use : e.mUse)
                    {
                        const Triangle& t = mTriangles[use.mTriangle];
                        if (!mEdges[t.mEdge[(use.mSide + 1) % 3]].mSplit && !mEdges[t.mEdge[(use.mSide + 2) % 3]].mSplit)
                        {
                            drop.push_back(i);
                            break;
                        }
                    }
                }
                for (const unsigned i : drop)
                    mEdges[i].mSplit = false;
            }

            /// Where the sides of a triangle bend by unlike amounts it could turn over: then they stay straight. That
            /// can change a neighbour, so until nothing changes.
            void dropFolds()
            {
                for (bool changed = true; changed;)
                {
                    changed = false;
                    for (const Triangle& t : mTriangles)
                    {
                        if (!t.mUsed)
                            continue;
                        std::array<D3, 3> p, m;
                        bool any = false;
                        for (int k = 0; k < 3; ++k)
                        {
                            p[k] = mPosition[pointOf(t, k)];
                            m[k] = middle(mEdges[t.mEdge[k]]);
                            any = any || mEdges[t.mEdge[k]].mSplit;
                        }
                        if (!any)
                            continue;
                        const D3 face = cross(p[1] - p[0], p[2] - p[0]);
                        const double area = length(face);
                        const auto turned = [&](const D3& a, const D3& b, const D3& c) {
                            const D3 n = cross(b - a, c - a);
                            const double l = length(n);
                            return l < area * 0.02 || dot(n, face) < 0.6 * l * area;
                        };
                        if (area > 1e-9 && !turned(p[0], m[0], m[2]) && !turned(m[0], p[1], m[1])
                            && !turned(m[2], m[1], p[2]) && !turned(m[0], m[1], m[2]))
                            continue;
                        for (const unsigned e : t.mEdge)
                            if (mEdges[e].mSplit)
                            {
                                mEdges[e].mSplit = false;
                                changed = true;
                            }
                    }
                }
            }

            /// What lies on a surface (a buckle, a plate over leather) must stay on it: a side that would come out
            /// through anything else stays flat.
            void keepClear()
            {
                struct Sheet
                {
                    D3 mCorner, mU, mV, mLow, mHigh;
                    std::array<unsigned, 3> mPoints;
                };
                std::vector<Sheet> sheets;
                sheets.reserve(mTriangles.size());
                double widest = 0;
                for (const Triangle& t : mTriangles)
                {
                    if (!t.mUsed)
                        continue;
                    Sheet s;
                    for (int k = 0; k < 3; ++k)
                        s.mPoints[k] = pointOf(t, k);
                    const D3 &a = mPosition[s.mPoints[0]], &b = mPosition[s.mPoints[1]], &c = mPosition[s.mPoints[2]];
                    s.mCorner = a;
                    s.mU = b - a;
                    s.mV = c - a;
                    s.mLow = { std::min({ a.x, b.x, c.x }), std::min({ a.y, b.y, c.y }), std::min({ a.z, b.z, c.z }) };
                    s.mHigh = { std::max({ a.x, b.x, c.x }), std::max({ a.y, b.y, c.y }), std::max({ a.z, b.z, c.z }) };
                    widest = std::max(widest, s.mHigh.x - s.mLow.x);
                    sheets.push_back(s);
                }
                std::sort(sheets.begin(), sheets.end(), [](const Sheet& a, const Sheet& b) { return a.mLow.x < b.mLow.x; });
                for (Edge& e : mEdges)
                {
                    if (!e.mSplit)
                        continue;
                    const D3 p = mPosition[e.mP], q = mPosition[e.mQ], tip = middle(e) + e.mOffset * 0.25;
                    const D3 low{ std::min({ p.x, q.x, tip.x }), std::min({ p.y, q.y, tip.y }), std::min({ p.z, q.z, tip.z }) };
                    const D3 high{ std::max({ p.x, q.x, tip.x }), std::max({ p.y, q.y, tip.y }), std::max({ p.z, q.z, tip.z }) };
                    auto s = std::lower_bound(sheets.begin(), sheets.end(), low.x - widest,
                        [](const Sheet& sheet, double x) { return sheet.mLow.x < x; });
                    for (; s != sheets.end() && s->mLow.x <= high.x && e.mSplit; ++s)
                    {
                        if (s->mHigh.x < low.x || s->mLow.y > high.y || s->mHigh.y < low.y || s->mLow.z > high.z
                            || s->mHigh.z < low.z)
                            continue;
                        if (std::any_of(s->mPoints.begin(), s->mPoints.end(),
                                [&](unsigned c) { return c == e.mP || c == e.mQ; }))
                            continue;
                        if (comesThrough(s->mCorner, s->mU, s->mV, p * 0.75 + q * 0.25, e.mOffset * 0.5)
                            || comesThrough(s->mCorner, s->mU, s->mV, (p + q) * 0.5, e.mOffset)
                            || comesThrough(s->mCorner, s->mU, s->mV, p * 0.25 + q * 0.75, e.mOffset * 0.5))
                            e.mSplit = false;
                    }
                }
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
                // And the line between two of its triangles is no gap.
                constexpr double rim = 1e-6;
                return a >= -rim && b >= -rim && a + b <= 1 + rim && t >= 0 && t <= 1.25;
            }

            /// The offset in the shape's own space: the matrix is a rotation times a scale.
            static osg::Vec3f toShape(const RoundPart& part, const D3& o)
            {
                const auto& m = part.mRotation;
                const double s2 = m[0] * m[0] + m[3] * m[3] + m[6] * m[6];
                return osg::Vec3f(static_cast<float>((m[0] * o.x + m[3] * o.y + m[6] * o.z) / s2),
                    static_cast<float>((m[1] * o.x + m[4] * o.y + m[7] * o.z) / s2),
                    static_cast<float>((m[2] * o.x + m[5] * o.y + m[8] * o.z) / s2));
            }

            bool halve()
            {
                bool any = false;
                for (Edge& e : mEdges)
                    if (e.mSplit)
                    {
                        const D3 at = middle(e);
                        e.mMiddle = static_cast<unsigned>(mPosition.size());
                        mPosition.push_back(at);
                        any = true;
                    }
                if (!any)
                    return false;
                std::vector<std::unordered_map<std::uint64_t, unsigned>> middles(mParts.size());
                std::vector<Triangle> finer;
                finer.reserve(mTriangles.size() * 2);
                for (const Triangle& t : mTriangles)
                {
                    std::array<unsigned, 3> v = t.mVertex, m{ sNone, sNone, sNone };
                    int count = 0;
                    for (int k = 0; k < 3 && t.mUsed; ++k)
                        if (const Edge& e = mEdges[t.mEdge[k]]; e.mSplit)
                        {
                            m[k] = vertexBetween(t.mPart, v[k], v[(k + 1) % 3], e, middles[t.mPart]);
                            ++count;
                        }
                    const auto put = [&](unsigned a, unsigned b, unsigned c) {
                        finer.push_back(Triangle{ t.mPart, { a, b, c }, { sNone, sNone, sNone }, t.mUsed });
                    };
                    const auto turn = [&] {
                        std::rotate(v.begin(), v.begin() + 1, v.end());
                        std::rotate(m.begin(), m.begin() + 1, m.end());
                    };
                    if (count == 0)
                        put(v[0], v[1], v[2]);
                    else if (count == 1)
                    {
                        while (m[0] == sNone)
                            turn();
                        put(v[0], m[0], v[2]);
                        put(m[0], v[1], v[2]);
                    }
                    else if (count == 2)
                    {
                        while (m[2] != sNone)
                            turn();
                        put(m[0], v[1], m[1]);
                        // the shorter way across the four-sided rest
                        const auto apart = [&](unsigned a, unsigned b) {
                            return length(mPosition[mPart[t.mPart].mPoint[a]] - mPosition[mPart[t.mPart].mPoint[b]]);
                        };
                        if (apart(v[0], m[1]) <= apart(m[0], v[2]))
                        {
                            put(v[0], m[0], m[1]);
                            put(v[0], m[1], v[2]);
                        }
                        else
                        {
                            put(v[0], m[0], v[2]);
                            put(m[0], m[1], v[2]);
                        }
                    }
                    else
                    {
                        put(v[0], m[0], m[2]);
                        put(m[0], v[1], m[1]);
                        put(m[2], m[1], v[2]);
                        put(m[0], m[1], m[2]);
                    }
                }
                mTriangles = std::move(finer);
                for (const Part& part : mPart)
                    mTooMany = mTooMany || part.mPoint.size() > std::min<std::size_t>(mOptions.mMaxVertices, 65535);
                return !mTooMany;
            }

            unsigned vertexBetween(unsigned part, unsigned a, unsigned b, const Edge& e,
                std::unordered_map<std::uint64_t, unsigned>& middles)
            {
                Part& own = mPart[part];
                const auto [it, added] = middles.emplace(pairKey(a, b), static_cast<unsigned>(own.mPoint.size()));
                if (added)
                {
                    own.mPoint.push_back(e.mMiddle);
                    const D3 n = unit(own.mNormal[a] + own.mNormal[b]);
                    own.mNormal.push_back(dot(n, n) < 0.5 ? own.mNormal[a] : n);
                    FinerShape& out = mOut[part];
                    out.mAdded.push_back({ static_cast<unsigned short>(std::min(a, b)),
                        static_cast<unsigned short>(std::max(a, b)), toShape(mParts[part], e.mOffset), {} });
                    out.mFarthest = std::max(out.mFarthest, static_cast<float>(length(e.mOffset)));
                }
                return it->second;
            }

            const std::vector<RoundPart>& mParts;
            const FinerOptions& mOptions;
            const double mMaxTilt;
            std::vector<Part> mPart;
            std::vector<D3> mPosition; // per point
            std::vector<Triangle> mTriangles;
            std::vector<Edge> mEdges;
            std::vector<FinerShape> mOut;
            bool mTooMany = false;
        };
    }

    std::vector<FinerShape> finerShapes(const std::vector<RoundPart>& parts, const FinerOptions& options)
    {
        return Refiner(parts, options).run();
    }

    std::optional<FinerOptions> finerWeaponInHand(std::string_view path)
    {
        if (!path.starts_with("meshes/w/"))
            return std::nullopt;
        FinerOptions options;
        options.mLevels = 2;
        options.mMinOffset = 0.015;
        options.mPostTilt = 47;
        options.mHardEdge = 85;
        return options;
    }
}
