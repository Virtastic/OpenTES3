#ifndef OPENMW_COMPONENTS_NIF_FINERSHAPE_HPP
#define OPENMW_COMPONENTS_NIF_FINERSHAPE_HPP

#include <cstddef>
#include <optional>
#include <string_view>
#include <vector>

#include <osg/Vec3f>

#include "roundshape.hpp"

namespace Nif
{
    /// Finer outlines for what people wear and carry and for creatures, worked out on the player's device from
    /// the mesh as it loads.
    ///
    /// roundshape.hpp looks for turned things: equal sides round an axis. A helmet, a guar or a sleeve has no such
    /// profile, only a surface that its normals call smooth. Here every edge inside such a surface gets a point in
    /// its middle, on the curve the authored normals describe (PN triangles), and a hard line that runs on as a
    /// curve (the rim of a shield) follows its own neighbours. What the model means as an edge stays one: the ends
    /// of a side that leaves the surface steeply (a spike, a blade, the border of a plate) keep it straight.
    ///
    /// Closed by construction, as in roundshape.hpp: one decision per edge of the welded surface of the file.
    /// Nothing of the file moves: its vertices are the first of the result, so the file's own triangles still draw
    /// the old shape from the same arrays.
    struct FinerVertex
    {
        /// The two it lies between; on the second halving they may be new ones, always with a lower index.
        unsigned short mA = 0;
        unsigned short mB = 0;
        /// From the middle of the two to its place, in the shape's space. Zero gives the old outline exactly.
        osg::Vec3f mOffset;
        /// Set where a hard edge parts the light (mA is mB then); zero: the mean of the two.
        osg::Vec3f mNormal;
    };

    struct FinerShape
    {
        std::vector<FinerVertex> mAdded;
        std::vector<unsigned short> mTriangles;
        /// The farthest any new vertex is from the old surface, in the shared space.
        float mFarthest = 0;
        bool empty() const { return mAdded.empty(); }
    };

    struct FinerOptions
    {
        /// How often a bent edge is halved: 1 makes eight sides sixteen, 2 makes them 32.
        int mLevels = 1;
        /// An outline closer to the curve than this (units, 1.4 cm each) is left as it is.
        double mMinOffset = 0.06;
        /// A side that leaves the surface at an end more steeply than this (degrees) is meant as an edge.
        double mMaxTilt = 33;
        /// The haft of a mace is a post of four or five sides shaded round: up to this tilt a side bends too, when at
        /// both ends a side like it goes on. A slab, wide and narrow in turn, stays one. 0: not looked for.
        double mPostTilt = 0;
        /// How much steeper one end may be than the other.
        double mUnlike = 4;
        /// Edges sharper than this (degrees between the faces) that the file shades as one round surface get the
        /// light of a real edge: the cut of a blade, and from two thirds of the angle on also the line between a
        /// wide and a narrow side (its bevel). Sides alike are a haft and stay round. 0: as the file has it. For
        /// weapons only: the folds of a helmet come out as stains.
        double mHardEdge = 0;
        /// Hard lines stay straight too: what is meant to be angular (Daedric, Dwemer, glass).
        bool mStraightLines = false;
        /// Worn over a body: a hollow keeps its flat sides, so nothing comes nearer to what is under it.
        bool mOutwardOnly = false;
        /// No shape gets more vertices than this; the file then keeps its own.
        std::size_t mMaxVertices = 20000;
    };

    /// One result per part, in order; empty where nothing is bent.
    std::vector<FinerShape> finerShapes(const std::vector<RoundPart>& parts, const FinerOptions& options = {});

    /// The player's own weapon in first person, an arm's length from the eye. Nothing for a mesh (VFS path: lowercase,
    /// forward slashes) that is no weapon: a torch, a lockpick.
    std::optional<FinerOptions> finerWeaponInHand(std::string_view path);

    /// Appends to a per-vertex array what the new vertices carry.
    template <class Array>
    void appendFinerMeans(Array& array, const std::vector<FinerVertex>& added)
    {
        array.reserve(array.size() + added.size());
        for (const FinerVertex& v : added)
        {
            const auto mean = (array[v.mA] + array[v.mB]) * 0.5f;
            array.push_back(mean);
        }
    }

    template <class Array>
    void appendFinerPositions(Array& array, const std::vector<FinerVertex>& added)
    {
        array.reserve(array.size() + added.size());
        for (const FinerVertex& v : added)
        {
            const osg::Vec3f position = (array[v.mA] + array[v.mB]) * 0.5f + v.mOffset;
            array.push_back(position);
        }
    }

    template <class Array>
    void appendFinerNormals(Array& array, const std::vector<FinerVertex>& added)
    {
        array.reserve(array.size() + added.size());
        for (const FinerVertex& v : added)
        {
            osg::Vec3f normal = v.mNormal;
            if (normal.length2() < 0.25f)
                normal = array[v.mA] + array[v.mB];
            if (normal.normalize() < 1e-6f)
                normal = array[v.mA];
            array.push_back(normal);
        }
    }
}

#endif
