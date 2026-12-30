#ifndef OPENMW_COMPONENTS_NIF_CLEANUP_HPP
#define OPENMW_COMPONENTS_NIF_CLEANUP_HPP

#include <cstddef>

namespace Nif
{
    struct NIFFile;
    struct NiTriShapeData;

    /// What one cleanup pass removed. Used for logging and by the tests.
    struct CleanupStats
    {
        std::size_t mDegenerateTriangles = 0;
        std::size_t mRepeatedTriangles = 0;
        std::size_t mEmptyShapes = 0;
        std::size_t mEmptyNodes = 0;
        std::size_t mRedundantProperties = 0;
        std::size_t mCollapsedNodes = 0; // OT3-1131
        std::size_t mSliverTriangles = 0; // OT3-1131 repairGeometry
        std::size_t mRepairedNormals = 0;
        std::size_t mWeldedVertices = 0;
        std::size_t mFoliageShapes = 0; // OT3-1131 foliageNormals
        std::size_t mSmoothedShapes = 0; // OT3-1123 smoothFileNormals
        std::size_t mWeighedShapes = 0; // OT3-2609 weighFileNormals

        std::size_t total() const
        {
            return mDegenerateTriangles + mRepeatedTriangles + mEmptyShapes + mEmptyNodes + mRedundantProperties
                + mCollapsedNodes + mSliverTriangles + mRepairedNormals + mWeldedVertices + mFoliageShapes
                + mSmoothedShapes + mWeighedShapes;
        }
    };

    /// What cleanupFile may do beyond the always-on, invisible part.
    struct CleanupOptions
    {
        /// OT3-1131: collapseStaticNodes ([Models] mesh merge nodes, the page's ?meshmerge=).
        bool mCollapseNodes = true;
        /// OT3-1131: repairGeometry ([Models] mesh repair, the page's ?meshrepair=).
        bool mRepairGeometry = true;
        /// OT3-1131: foliageNormals ([Models] mesh foliage normals, the page's ?meshfoliage=). Off by
        /// default: a look change for the maintainer to judge.
        bool mFoliageNormals = false;
        /// OT3-1123: smoothFileNormals ([Models] mesh smooth normals, the page's ?meshsmooth=). Off by
        /// default until the maintainer has seen it.
        bool mSmoothNormals = false;
        /// OT3-2609: weighFileNormals ([Models] mesh face normals, the page's ?meshflat=). Off by default
        /// until the maintainer has seen it.
        bool mFaceNormals = false;
    };

    /// OT3-210: load-time mesh cleanup ("our MOP"), the automatable half of what the Morrowind
    /// Optimization Patch does by hand, written from scratch and applied to the player's own files.
    ///
    /// Runs on the parsed file BEFORE either consumer sees it (NifFileManager::get), so the
    /// renderer (nifosg) and the collision builder (nifbullet) read the same cleaned tree, and the
    /// browser engine and the native peer produce the same collision. Every decision is made with
    /// integer and exact-equality comparisons only -- no float arithmetic -- so the result cannot
    /// differ between wasm and x86-64.
    ///
    /// What it does, all of it invisible by construction:
    ///  - drops triangles that cannot be drawn or collided with: repeated vertex indices, indices
    ///    past the vertex array, or two corners at the exact same position (NiTriShapeData; shared
    ///    data is cleaned once);
    ///  - OT3-1015: drops the later copy of a triangle one NiTriShape lists twice in the same
    ///    winding, every corner the same vertex in all it carries (dropRepeatedTriangles). Only for
    ///    a drawn NiTriShape outside any RootCollisionNode subtree, with no skin, one parent, and
    ///    data no other geometry uses; a shape with a controller (a morpher moves vertices one by
    ///    one) only loses copies on the very same vertex indices. Runs after the mesh fix list
    ///    (Nif::applyMeshFixes), whose drop_triangle entries index the retail triangle order and
    ///    only ever drop copies that are NOT bit-identical (OT3-214), so the two never overlap;
    ///  - OT3-2480: gives a vertex whose normal is no number the mean of its faces (fillNormals);
    ///  - detaches NiTriShapes left with no triangles (no skin, controller, extra data or
    ///    collision object);
    ///  - detaches unnamed leaf NiNodes with nothing attached (no children, effects, controller,
    ///    extra data, collision object; not a bone);
    ///  - drops a node's property when the very same property record is already in effect from an
    ///    ancestor (texturing and controlled properties are left alone).
    /// Nodes are only removed from plain NiNode / RootCollisionNode parents (switch, LOD and other
    /// index-sensitive parents are never touched), and not at all in a file that has controllers,
    /// skins, particles or dynamic effects, any of which can point at a node from outside the tree.
    /// Only Morrowind-era files (version <= 4.0.0.2) are touched.
    ///
    /// Geometry merging under shared state is NOT done here: SceneManager's SceneUtil::Optimizer
    /// (MERGE_GEOMETRY, FLATTEN_STATIC_TRANSFORMS) and object paging already do it on the osg side.
    /// What it cannot do is merge shapes that sit under separate parent nodes: that is
    /// collapseStaticNodes, run last when `options.mCollapseNodes`.
    CleanupStats cleanupFile(NIFFile& file, const CleanupOptions& options = {});

    /// OT3-1131 (our rebuild of the Morrowind Optimization Patch: "a less bloated mesh structure"):
    /// SceneUtil::Optimizer merges the geometry children of ONE osg group, and the texture atlas
    /// (OT3-211) packs the shapes of one parent. A NiNode carrying a node-level property (texturing,
    /// z-buffer, stencil, wireframe, fog) becomes a group with a state set that the optimizer keeps,
    /// so the shapes under it never meet the shapes under its siblings. This removes such nodes
    /// from the parsed tree, bottom up, so their shapes become siblings and merge by state.
    ///
    /// A NiNode collapses into its parent when: the file has no controller, skin, particles or
    /// dynamic effect (the guard of every structural cleanup); both are plain NiNodes; the node is not
    /// a root, has one parent, no extra data, controller, effects or collision object, is not a bone,
    /// not hidden, not inside a RootCollisionNode, and its name is not one the engine looks up (the
    /// optimizer's reserved names, "Bounding Box"); EVERY child is a NiTriShape / NiTriStrips that
    /// only it holds; and no child carries a different record of a node-level property type the
    /// node carries (their state sets would combine differently). Each child then takes the node's
    /// place in the parent's list, in order; the node's properties of the types the child lacks go in
    /// front of the child's own (a child's own property still wins, as below a node); and the child's
    /// transform becomes child x node, multiplied exactly as osg::Matrixf multiplies, stored with
    /// scale 1 so NiTransform::toMatrix() gives the product back bit for bit. NifBullet composes a
    /// shape's transform as shape x parent x grandparent ..., left to right, so the collision of
    /// every collapsed file is bit-identical (and the navmesh template still matches); a chain
    /// collapses one level at a time in that same order. The renderer sees the same state per shape.
    /// Returns the number of nodes removed. The JS twin is collapseNif in server/tools/mop-merge.mjs.
    std::size_t collapseStaticNodes(NIFFile& file);

    /// OT3-1131 (our rebuild of MOP's fixes of broken vanilla meshes, found by
    /// server/tools/mop-broken.mjs over the retail BSAs; its JS twin is repairPlan there). In a file
    /// with no controller, skin, particles or dynamic effect, on each drawn NiTriShape whose data
    /// only it uses:
    ///  - inverted normals (every shape with no alpha property in effect, blending or testing: a
    ///    foliage card's normals may point away from its face on purpose): a vertex normal that
    ///    points away from the faces that use it (against the sum of their unit normals, at more
    ///    than 120 degrees, the sum at least 0.5 long) becomes that sum, normalised. The face
    ///    shaded black at that corner shades as its neighbours do. Collision never reads normals;
    ///  - only on a shape the collision builder does not read (the file's root has a non-empty
    ///    RootCollisionNode child, and the shape is not inside a RootCollisionNode), so collision
    ///    and the navmesh template stay as they were:
    ///    - sliver triangles: three distinct corners on one line (the cross product of two edges at
    ///      most 1e-6 times the longest edge squared): zero area, dropped;
    ///    - unwelded seams: two edges each used by one triangle whose ends lie within 0.01 u of each
    ///      other but not all exactly together (the same edge modelled twice, a hairline crack): the
    ///      near ends are welded, each group of them to the position of its lowest-indexed vertex.
    /// The tests are computed in double, the same expressions in the same order as the JS twin.
    void repairGeometry(NIFFile& file, CleanupStats& stats);

    /// OT3-1131 (MOP's "custom vertex normals on most trees and flora"): in a flora model (file name
    /// flora_*) with no controller, skin, particles or dynamic effect, each drawn leaf shape (a
    /// NiTriShape with an alpha property in effect, blending or testing, whose data only it uses)
    /// of at least three cards (sets of triangles joined by shared vertices) that form one clump
    /// (every card within 1.5 median card diagonals of another, chained) gets foliage normals: each
    /// vertex's normal points from the centre of the shape's bounding box through the vertex, so
    /// the cards shade as one rounded canopy instead of as flat facets lit edge-on. A vertex at the
    /// centre keeps its normal. Visual only (collision never reads normals). Returns the shapes
    /// changed. The JS twin is foliagePlan in server/tools/mop-foliage.mjs.
    std::size_t foliageNormals(NIFFile& file);

    /// OT3-1015: the repeated-triangle rule of cleanupFile on one data block, for the tests and
    /// the retail cross-check. A triangle is a repeat of an earlier one when its corners, rotated
    /// so the winding is kept ((a,b,c), (b,c,a) or (c,a,b); never (a,c,b), which is the back face),
    /// are the same vertices: with `sameIndicesOnly` the same vertex indices, otherwise vertices
    /// equal in position, normal, colour and every UV set (exact float equality, -0 == +0, NaN
    /// never equal). Such copies draw the same pixels at the same depth, so dropping the later one
    /// changes nothing on screen except where the shape is blended (the copy doubled the alpha) and
    /// nothing in collision. Returns the number of triangles dropped; keeps mNumTriangles in step.
    std::size_t dropRepeatedTriangles(NiTriShapeData& data, bool sameIndicesOnly);
}

#endif
