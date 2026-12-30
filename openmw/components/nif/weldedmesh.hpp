#ifndef OPENMW_COMPONENTS_NIF_WELDEDMESH_HPP
#define OPENMW_COMPONENTS_NIF_WELDEDMESH_HPP

#include <vector>

#include "roundmath.hpp"
#include "roundshape.hpp"

namespace Nif
{
    /// The shapes of one file as one surface: vertices at one place are one point, whatever their normal, texture
    /// coordinates or material. For a pass that must give both sides of a seam the same answer
    /// (facenormals.cpp).
    struct WeldedMesh
    {
        static constexpr unsigned sNone = ~0u;

        struct Triangle
        {
            unsigned mPart;
            unsigned mVertex[3]; // over all parts, see mFirstVertex
            unsigned mEdge[3]; // 0-1, 1-2, 2-0; meaningless unless usable
            bool mUsable; // three different points
        };

        struct Edge
        {
            unsigned mP, mQ; // points, mP < mQ
            unsigned mTriangle[2]; // the first two, or sNone
            unsigned mTriangles; // how many there are
            bool mTurned; // two triangles that both run along it the same way: they face opposite ways
        };

        explicit WeldedMesh(const std::vector<RoundPart>& parts);

        Round::D3 position(unsigned vertex) const { return mPosition[mPoint[vertex]]; }
        /// Twice the triangle's area, along its normal.
        Round::D3 areaVector(std::size_t triangle) const;

        std::vector<unsigned> mFirstVertex; // per part
        std::vector<unsigned> mPoint; // per vertex
        std::vector<Round::D3> mNormal; // per vertex, unit length, in the space the parts share
        std::vector<Round::D3> mPosition; // per point
        std::vector<Triangle> mTriangles; // every triangle of every part, in order
        std::vector<Edge> mEdges;
    };
}

#endif
