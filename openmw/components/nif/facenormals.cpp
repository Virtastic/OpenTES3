#include "facenormals.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <initializer_list>
#include <numeric>

#include "data.hpp"
#include "drawnshapes.hpp"
#include "node.hpp"
#include "roundmath.hpp"
#include "weldedmesh.hpp"

namespace Nif
{
    using namespace Round;

    namespace
    {
        // Triangles within 3 degrees of the first one are one flat face.
        constexpr double sFlat = 0.99863;
        // A normal further than this (25 degrees) from every mean of its faces is not one of them.
        constexpr double sByHand = 0.90631;
        // Less than half a degree is no change.
        constexpr double sUnchanged = 0.99996;
        // Faces that turn by more than this (65 degrees) at one vertex get a normal each, if both are flat faces
        // in their own right: two triangles or more, and no smaller than a third of the largest there. Six-sided
        // posts turn by 60, chamfers by 45.
        constexpr double sApart = 0.42262;
        constexpr double sLikeSize = 0.35;
    }

    std::vector<WeighedShape> weighFaceNormals(const std::vector<RoundPart>& parts)
    {
        std::vector<WeighedShape> out(parts.size());
        const WeldedMesh mesh(parts);
        const std::size_t count = mesh.mTriangles.size();

        // The flat faces, grown from the largest triangle on, each judged against its first one so that a dome of
        // many small steps does not become one face.
        std::vector<D3> normal(count);
        std::vector<double> area(count, 0.0);
        for (std::size_t t = 0; t < count; ++t)
        {
            if (!mesh.mTriangles[t].mUsable)
                continue;
            const D3 n = mesh.areaVector(t);
            area[t] = length(n) / 2;
            normal[t] = unit(n);
        }
        std::vector<unsigned> order(count);
        std::iota(order.begin(), order.end(), 0u);
        std::sort(order.begin(), order.end(),
            [&](unsigned a, unsigned b) { return area[a] > area[b] || (area[a] == area[b] && a < b); });
        std::vector<unsigned> face(count, WeldedMesh::sNone);
        std::vector<double> faceArea;
        std::vector<unsigned> faceTriangles;
        std::vector<D3> faceNormal;
        std::vector<unsigned> open;
        for (const unsigned seed : order)
        {
            if (face[seed] != WeldedMesh::sNone || !(area[seed] > 0))
                continue;
            const unsigned id = static_cast<unsigned>(faceArea.size());
            double sum = 0;
            unsigned triangles = 0;
            D3 mean;
            face[seed] = id;
            open.assign(1, seed);
            while (!open.empty())
            {
                const unsigned t = open.back();
                open.pop_back();
                sum += area[t];
                ++triangles;
                mean = mean + normal[t] * area[t];
                for (const unsigned e : mesh.mTriangles[t].mEdge)
                    for (const unsigned o : mesh.mEdges[e].mTriangle)
                        if (o != WeldedMesh::sNone && face[o] == WeldedMesh::sNone && area[o] > 0
                            && dot(normal[o], normal[seed]) > sFlat)
                        {
                            face[o] = id;
                            open.push_back(o);
                        }
            }
            faceArea.push_back(sum);
            faceTriangles.push_back(triangles);
            faceNormal.push_back(unit(mean));
        }

        // The corners at each welded point.
        struct Corner
        {
            unsigned mPoint, mVertex, mTriangle;
            double mAngle;
        };
        std::vector<Corner> corners;
        corners.reserve(3 * count);
        for (unsigned t = 0; t < count; ++t)
        {
            const auto& tri = mesh.mTriangles[t];
            if (!(area[t] > 0))
                continue;
            for (int k = 0; k < 3; ++k)
            {
                const D3 at = mesh.position(tri.mVertex[k]);
                const D3 u = unit(mesh.position(tri.mVertex[(k + 1) % 3]) - at);
                const D3 w = unit(mesh.position(tri.mVertex[(k + 2) % 3]) - at);
                corners.push_back({ mesh.mPoint[tri.mVertex[k]], tri.mVertex[k], t,
                    std::acos(std::clamp(dot(u, w), -1.0, 1.0)) });
            }
        }
        // By point, in the triangles' order (a counting sort).
        {
            std::vector<unsigned> start(mesh.mPosition.size() + 1, 0);
            for (const Corner& c : corners)
                ++start[c.mPoint + 1];
            std::partial_sum(start.begin(), start.end(), start.begin());
            std::vector<Corner> sorted(corners.size());
            for (const Corner& c : corners)
                sorted[start[c.mPoint]++] = c;
            corners.swap(sorted);
        }

        // Per corner of a triangle: its new normal, if it has one, and which of its vertex's normals that is.
        struct New
        {
            D3 mNormal;
            unsigned mOf = 0;
            bool mSet = false;
        };
        std::vector<std::array<New, 3>> corner(count);
        const auto set = [&](const Corner& c, const D3& n, unsigned of) {
            for (int k = 0; k < 3; ++k)
                if (mesh.mTriangles[c.mTriangle].mVertex[k] == c.mVertex)
                    corner[c.mTriangle][k] = { n, of, true };
        };
        std::vector<bool> done;
        std::vector<const Corner*> group;
        std::vector<unsigned> apart; // the first face of each normal
        for (std::size_t first = 0, end = 0; first < corners.size(); first = end)
        {
            while (end < corners.size() && corners[end].mPoint == corners[first].mPoint)
                ++end;
            done.assign(end - first, false);
            for (std::size_t i = first; i < end; ++i)
            {
                if (done[i - first])
                    continue;
                // The corners that shade as one: their normals are the same.
                const D3 was = mesh.mNormal[corners[i].mVertex];
                group.clear();
                bool fixed = !(dot(was, was) > 0.5);
                for (std::size_t j = i; j < end; ++j)
                    if (!done[j - first]
                        && (j == i || dot(was, mesh.mNormal[corners[j].mVertex]) > sSameNormal))
                    {
                        done[j - first] = true;
                        group.push_back(&corners[j]);
                        fixed = fixed || parts[mesh.mTriangles[corners[j].mTriangle].mPart].mFixed;
                    }
                if (fixed)
                    continue;
                D3 plain, byAngle;
                double largest = 0;
                for (const Corner* c : group)
                {
                    plain = plain + normal[c->mTriangle];
                    byAngle = byAngle + normal[c->mTriangle] * c->mAngle;
                    largest = std::max(largest, faceArea[face[c->mTriangle]]);
                }
                if (dot(was, unit(plain)) < sByHand && dot(was, unit(byAngle)) < sByHand)
                    continue;

                // One normal, or one for each direction a large face has.
                std::stable_sort(group.begin(), group.end(), [&](const Corner* a, const Corner* b) {
                    return faceArea[face[a->mTriangle]] > faceArea[face[b->mTriangle]];
                });
                apart.clear();
                for (const Corner* c : group)
                {
                    const unsigned f = face[c->mTriangle];
                    if (apart.empty()
                        || (faceTriangles[f] > 1 && faceTriangles[apart[0]] > 1 && faceArea[f] > sLikeSize * largest
                            && std::all_of(apart.begin(), apart.end(),
                                [&](unsigned a) { return dot(faceNormal[a], faceNormal[f]) < sApart; })))
                        apart.push_back(f);
                }
                const auto nearest = [&](const Corner* c) {
                    const D3& n = faceNormal[face[c->mTriangle]];
                    return static_cast<unsigned>(std::max_element(apart.begin(), apart.end(),
                                                     [&](unsigned a, unsigned b) {
                                                         return dot(faceNormal[a], n) < dot(faceNormal[b], n);
                                                     })
                        - apart.begin());
                };
                for (unsigned a = 0; a < apart.size(); ++a)
                {
                    D3 weighed;
                    for (const Corner* c : group)
                        if (nearest(c) == a)
                        {
                            // Squared: a strip a tenth of the wall turns its normal by less than half a degree,
                            // and faces of like size keep their mean.
                            const double share = faceArea[face[c->mTriangle]] / largest;
                            weighed = weighed + faceNormal[face[c->mTriangle]] * (c->mAngle * share * share);
                        }
                    const D3 now = unit(weighed);
                    if (!(dot(now, now) > 0.5) || (apart.size() == 1 && (dot(now, was) > sUnchanged || dot(now, was) <= 0)))
                        continue;
                    for (const Corner* c : group)
                        if (nearest(c) == a)
                            set(*c, now, a);
                }
            }
        }

        // Back to the parts: the first normal of a vertex takes its place, the others get a copy of it. (Where one
        // direction came out without a normal, a sum that cancels out, its corners take the first one's too.)
        std::vector<std::size_t> next(parts.size(), 0);
        struct Have
        {
            unsigned mOf, mNext;
            unsigned short mVertex;
        };
        std::vector<Have> have; // the normals given so far, those of one vertex chained from haveFirst
        std::vector<unsigned> haveFirst(mesh.mPoint.size(), WeldedMesh::sNone);
        have.reserve(mesh.mPoint.size());
        for (std::size_t t = 0; t < count; ++t)
        {
            const auto& tri = mesh.mTriangles[t];
            const RoundPart& part = parts[tri.mPart];
            WeighedShape& shape = out[tri.mPart];
            const std::size_t at = next[tri.mPart];
            next[tri.mPart] += 3;
            for (int k = 0; k < 3; ++k)
            {
                const New& n = corner[t][k];
                if (!n.mSet)
                    continue;
                if (shape.empty())
                    shape.mNormals = *part.mNormals;
                if (shape.mTriangles.empty())
                    shape.mTriangles = *part.mTriangles;
                unsigned& chain = haveFirst[tri.mVertex[k]];
                unsigned found = chain;
                while (found != WeldedMesh::sNone && have[found].mOf != n.mOf)
                    found = have[found].mNext;
                if (found == WeldedMesh::sNone)
                {
                    const unsigned short own = (*part.mTriangles)[at + k];
                    unsigned short vertex = own;
                    if (chain != WeldedMesh::sNone)
                    {
                        // 65535 vertices are the most: the file's count has 16 bits, and index 65535 ends a
                        // strip on WebGL2.
                        if (shape.mNormals.size() >= 65535)
                            return std::vector<WeighedShape>(parts.size());
                        vertex = static_cast<unsigned short>(shape.mNormals.size());
                        shape.mCopies.push_back(own);
                        shape.mNormals.emplace_back();
                    }
                    // The matrix is a rotation times a scale, so its transpose leads back.
                    const auto& m = part.mRotation;
                    const D3& w = n.mNormal;
                    const D3 local = unit({ m[0] * w.x + m[3] * w.y + m[6] * w.z, m[1] * w.x + m[4] * w.y + m[7] * w.z,
                        m[2] * w.x + m[5] * w.y + m[8] * w.z });
                    shape.mNormals[vertex] = osg::Vec3f(
                        static_cast<float>(local.x), static_cast<float>(local.y), static_cast<float>(local.z));
                    found = static_cast<unsigned>(have.size());
                    have.push_back({ n.mOf, chain, vertex });
                    chain = found;
                }
                shape.mTriangles[at + k] = have[found].mVertex;
            }
        }
        for (WeighedShape& shape : out)
            if (shape.mCopies.empty())
                shape.mTriangles.clear();
        return out;
    }

    bool isBuilding(std::string_view path)
    {
        if (!path.starts_with("meshes/"))
            return false;
        const std::string_view folder = path.substr(7, 2);
        if (folder != "x/" && folder != "i/" && folder != "d/")
            return false;
        const std::string_view name = path.substr(path.find_last_of('/') + 1);
        const std::initializer_list<std::string_view> other{ "rock", "boulder", "terrain", "cave", "cavern", "lava",
            "mudcave", "kwama", "stalag", "stalac", "plant", "tree", "root", "banner", "tapestry", "curtain", "water",
            "menhir", "web", "sign" };
        return std::none_of(other.begin(), other.end(),
                   [&](std::string_view word) { return name.find(word) != std::string_view::npos; })
            && !mayRound(path);
    }

    std::size_t weighFileNormals(NIFFile& file)
    {
        if (!isBuilding(file.mPath.value()) || !standsStill(file))
            return 0;
        const std::vector<DrawnShape> drawn = drawnShapes(file);
        std::vector<RoundPart> parts;
        std::vector<NiTriShapeData*> datas;
        for (const DrawnShape& s : drawn)
        {
            auto& data = static_cast<NiTriShapeData&>(s.mShape->mData.get());
            if (data.mNormals.size() != data.mVertices.size() || data.mVertices.empty())
                continue;
            RoundPart part;
            part.mVertices = &data.mVertices;
            part.mNormals = &data.mNormals;
            part.mTriangles = &data.mTriangles;
            part.mRotation = s.mRotation;
            part.mTranslation = s.mTranslation;
            part.mFixed = s.mFixed || s.mAlpha;
            parts.push_back(part);
            datas.push_back(&data);
        }
        std::vector<WeighedShape> weighed = weighFaceNormals(parts);
        std::size_t changed = 0;
        for (std::size_t p = 0; p < weighed.size(); ++p)
        {
            if (weighed[p].empty())
                continue;
            NiTriShapeData& data = *datas[p];
            const std::vector<unsigned short>& copies = weighed[p].mCopies;
            const auto repeat = [&, own = data.mVertices.size()](auto& array) {
                if (array.size() != own)
                    return; // the renderer ignores what does not cover every vertex
                array.reserve(own + copies.size());
                for (const unsigned short v : copies)
                    array.push_back(array[v]);
            };
            if (!copies.empty())
            {
                repeat(data.mColors);
                for (auto& uv : data.mUVList)
                    repeat(uv);
                repeat(data.mVertices);
                data.mNumVertices = static_cast<uint16_t>(data.mVertices.size());
                data.mTriangles = std::move(weighed[p].mTriangles);
            }
            data.mNormals = std::move(weighed[p].mNormals);
            ++changed;
        }
        return changed;
    }
}
