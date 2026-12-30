#ifndef OPENMW_COMPONENTS_NIF_ROUNDSHAPE_HPP
#define OPENMW_COMPONENTS_NIF_ROUNDSHAPE_HPP

#include <array>
#include <string_view>
#include <vector>

#include <osg/Vec3f>

namespace Nif
{
    /// OT3-2501: rounder outlines, worked out on the player's device from the mesh as it loads.
    ///
    /// Retail Morrowind already shades its round things smoothly (its normals are shared across the
    /// sides of a pot); what still shows is the outline, a pot of eight sides. This finds the edges
    /// that run ALONG a round profile and gives each one a point in its middle, on the curve the
    /// authored normals describe (the PN triangle construction), so eight sides become sixteen.
    /// Everything else keeps its triangles.
    ///
    /// Closed by construction: whether an edge is split, and where its middle goes, is decided once
    /// per edge of the welded surface, over all shapes of the file, so every triangle at that edge
    /// (both sides of a crease, a UV seam or a material border) gets the same point.
    struct RoundPart
    {
        const std::vector<osg::Vec3f>* mVertices = nullptr;
        const std::vector<osg::Vec3f>* mNormals = nullptr;
        const std::vector<unsigned short>* mTriangles = nullptr;
        /// Shape space to the space the parts share: row-major rotation times scale, then translation.
        std::array<double, 9> mRotation{ 1, 0, 0, 0, 1, 0, 0, 0, 1 };
        std::array<double, 3> mTranslation{ 0, 0, 0 };
        /// The part takes no new point (a leaf card, a glow quad), but its edges still hold their neighbours'.
        bool mFixed = false;
    };

    struct RoundOptions
    {
        /// An outline closer to the curve than this (units) is left as it is.
        double mMinOffset = 0.12;
        /// Edges only one triangle uses never move: the next piece of a hall or of a body meets them.
        bool mLockOpenEdges = true;
    };

    /// A new vertex halfway between two vertices of the shape. Every attribute but the position is
    /// the mean of the two (the normal normalised).
    struct RoundVertex
    {
        unsigned short mA = 0;
        unsigned short mB = 0;
        osg::Vec3f mPosition;
    };

    /// The finer form of one shape: its own vertices, then mAdded; mTriangles indexes both.
    struct RoundedShape
    {
        std::vector<RoundVertex> mAdded;
        std::vector<unsigned short> mTriangles;
        bool empty() const { return mAdded.empty(); }
    };

    /// One result per part, in order; empty where nothing is round.
    std::vector<RoundedShape> roundOutlines(const std::vector<RoundPart>& parts, const RoundOptions& options = {});

    /// Whether a mesh (VFS path: lowercase, forward slashes) is of a kind that gets rounder outlines:
    /// things held, found, stood on a floor or worn, lamps, plants, and of the buildings only what is
    /// one piece in one file (columns, posts, rails). Not rocks (a player stands on them, and collision
    /// keeps the old shape), not walls, halls, doors and domes (their arches meet the arch of the next
    /// file), not the shapes that are hard on purpose (Dwemer, Daedric, ice, crystal, glass armour).
    bool mayRound(std::string_view path);

    /// Appends to a per-vertex array what the new vertices carry: the mean of the two they lie between.
    template <class Array>
    void appendMeans(Array& array, const std::vector<RoundVertex>& added)
    {
        array.reserve(array.size() + added.size());
        for (const RoundVertex& v : added)
        {
            const auto mean = (array[v.mA] + array[v.mB]) * 0.5f;
            array.push_back(mean);
        }
    }

    template <class Array>
    void appendNormals(Array& array, const std::vector<RoundVertex>& added)
    {
        array.reserve(array.size() + added.size());
        for (const RoundVertex& v : added)
        {
            auto sum = array[v.mA] + array[v.mB];
            sum.normalize();
            array.push_back(sum);
        }
    }
}

#endif
