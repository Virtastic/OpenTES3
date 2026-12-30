#ifndef OPENMW_COMPONENTS_SCENEUTIL_WGEN_H
#define OPENMW_COMPONENTS_SCENEUTIL_WGEN_H

#include <vector>

namespace osg
{
    class Camera;
    class Group;
    class Node;
    class Polytope;
    class Vec3f;
}
namespace osgUtil
{
    class CullVisitor;
}

/// The WebGPU engine rebuild (docs/webgpu-engine/PLAN.md): what the engine tells the new path. Nobody listens unless the
/// page was opened with ?wgen=1 on WebGPU: otherwise hooks() is null for good, and every call site is one comparison:
///     if (auto* wgen = SceneUtil::WGen::hooks()) wgen->drop(node);
/// The implementation is wasm-build/webgpu/osg/gen_glue.cpp. All calls come from the main thread but chunkMade().
namespace SceneUtil::WGen
{
    /// Why a node goes back to the old path (Hooks::change); for the log and the counters.
    enum class Change
    {
        Look, ///< transparency, colour, glow, an effect on it, another texture
        Script, ///< it got a script or an animation that may move or hide a part
        Children, ///< something was attached to it or taken off
    };

    /// Smallest and largest depth of the claimed boxes in view, by OSG's rule. mFar < mNear: nothing in view.
    struct DepthRange
    {
        double mNear = 1.0;
        double mFar = 0.0;
        bool empty() const { return mFar < mNear; }
    };

    class Hooks
    {
    public:
        virtual ~Hooks() = default;

        /// The node mask bit of what the new path draws (MWRender::Mask_Claimed). A claimed node carries this bit and no
        /// other; a node that is not claimed has it among all the others. 0: nothing is claimed in this frame.
        /// Whoever walks the main scene for the scene camera takes the bit off its traversal mask for that walk alone.
        virtual unsigned int claimedMask() const = 0;

        // ---- once, and once a frame --------------------------------------------------------------------------------------
        /// The scene's root (a LightManager) is made: the new path hangs its one drawable under it.
        virtual void sceneMade(osg::Group& sceneRoot) = 0;
        /// The update is over and the frame's cull has not begun. The only place where claims and masks change. A picture
        /// drawn without it (a loading screen, a screenshot) shows the claims of the frame before.
        virtual void frameBegins() = 0;

        // ---- update: live objects, by their base node -------------------------------------------------------------------
        /// It came in, or changed so that it has to be read again.
        virtual void offer(osg::Node& base) = 0;
        /// Removed, picked up, deleted, disabled, its cell unloaded, swallowed by a chunk. Before the node is let go.
        virtual void drop(osg::Node& base) = 0;
        /// Its place, turn or size changed. Read from the node.
        virtual void move(osg::Node& base) = 0;
        /// Something the new path does not draw happened to it: the old path has it until it is offered again.
        virtual void change(osg::Node& base, Change why) = 0;
        /// A new game or a loaded save: everything goes.
        virtual void clear() = 0;
        /// Every shader was made again (a setting: lights, clamp, falloff): everything is read again.
        virtual void reread() = 0;

        // ---- any thread --------------------------------------------------------------------------------------------------
        /// The end of ObjectPaging::createChunk, before anybody else sees the chunk; merged: its merged part or null; origin:
        /// where the chunk will stand. May move nodes inside the chunk, touches nothing else.
        virtual void chunkMade(osg::Group& chunk, osg::Group* merged, const osg::Vec3f& origin, bool active) = 0;

        // ---- cull: the scene camera only ---------------------------------------------------------------------------------
        /// The pieces of ground this camera's view walks in this frame, before they are walked and before chunksInView(): the nodes
        /// that place them, each with its Terrain::TerrainDrawable as the first child.
        virtual void groundInView(osgUtil::CullVisitor& /*cv*/, const std::vector<osg::Group*>& /*places*/) {}
        /// The paging chunks this camera's view walks in this frame, near and far ones, before they are walked. Not called
        /// when the paging view is not walked at all (indoors, a loading screen).
        virtual void chunksInView(osgUtil::CullVisitor& cv, const std::vector<osg::Node*>& chunks) = 0;
        /// The main scene has been walked: tests the claimed groups against the view, once a frame. The answer widens the
        /// range that the shadow maps are fitted to; shadowsFollow is false where no maps are made and nobody reads it.
        virtual DepthRange viewTest(osgUtil::CullVisitor& cv, bool shadowsFollow) = 0;

        // ---- cull: the sun's shadow maps of the main view, one after the other (OT3-2576) ------------------------------------
        /// One of them is about to be walked, with this polygon offset and both faces drawn. The answer is what to take off the
        /// traversal mask: the claimed bit if the new path casts for the claimed groups in this map, else 0.
        virtual unsigned int sunBegins(float /*offsetFactor*/, float /*offsetUnits*/) { return 0; }
        /// Such a walk is under way: tell it the chunks. A shadow camera has a paging view of its own.
        virtual bool sunWalks() const { return false; }
        virtual void sunChunks(const std::vector<osg::Node*>& /*chunks*/) {}
        /// It is over (only after an answer other than 0). inLight: what the map can show, planes in the camera's own space;
        /// mask: the kinds that cast here.
        virtual void sunWalked(const osg::Camera& /*camera*/, const osg::Polytope& /*inLight*/, unsigned int /*mask*/) {}
    };

    namespace Detail
    {
        inline Hooks* sHooks = nullptr;
    }

    inline Hooks* hooks()
    {
        return Detail::sHooks;
    }

    /// Set once, before the threads that load cells start.
    inline void setHooks(Hooks* hooks)
    {
        Detail::sHooks = hooks;
    }
}

#endif
