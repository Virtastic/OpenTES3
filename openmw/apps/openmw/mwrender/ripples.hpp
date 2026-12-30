// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#ifndef OPENMW_MWRENDER_RIPPLES_H
#define OPENMW_MWRENDER_RIPPLES_H

#include <array>

#include <osg/Camera>
#include <osg/Geometry>

#include <components/sceneutil/rtt.hpp>
#include <components/sceneutil/statesetupdater.hpp>

#include "ripplestep.hpp"

namespace Resource
{
    class ResourceSystem;
}

namespace osg
{
    class Camera;
    class Geometry;
    class Program;
    class Texture;
    class StateSet;
    class NodeVisitor;
    class Texture;
    class Texture2D;
    class FrameBufferObject;
}

namespace MWRender
{
    class RipplesSurface : public osg::Geometry
    {
    public:
        RipplesSurface(Resource::ResourceSystem* resourceSystem);

        osg::Texture* getColorTexture() const;

        /// strength: how deep the ring is pressed, 1 as ever (OT3-1196)
        void emit(const osg::Vec3f pos, float sizeInCellUnits, float strength);

        void drawImplementation(osg::RenderInfo& renderInfo) const override;

        void setPaused(bool paused) { mPaused = paused; }

        void traverse(osg::NodeVisitor& nv) override;

        void releaseGLObjects(osg::State* state) const override;

        // The default (mid and high) map. OT3-1174: [Water] ripple map size picks the instance's
        // own (getRTTSize, getWorldScaleFactor): 512 at 5 units a texel on low.
        static constexpr size_t sRTTSize = 1024;
        // e.g. texel to cell unit ratio
        static constexpr float sWorldScaleFactor = 2.5;

        std::size_t getRTTSize() const { return mLayout.mSize; }
        float getWorldScaleFactor() const { return mLayout.mWorldScale; }

    private:
        struct State
        {
            bool mPaused = true;
            // OT3-1174: the first stepping frame after a sleep clears both textures (the blobber
            // reads nothing and stamps nothing: rippleReset, the offset off the map).
            bool mReset = false;
            // OT3-1180 (WR2): simulation steps this frame (RippleStep::stepsFor). Each step past the
            // first is a stampless, unshifted blobber pass (a copy, mCopyStateset) and a simulation.
            int mSteps = 1;
            osg::ref_ptr<osg::StateSet> mStateset;
            osg::ref_ptr<osg::StateSet> mCopyStateset;
        };

        void setupFragmentPipeline();

        void setupComputePipeline();

        inline void updateState(const osg::FrameStamp& frameStamp, State& state);

        Resource::ResourceSystem* mResourceSystem;

        size_t mPositionCount = 0;
        std::array<osg::Vec4f, 100> mPositions; // x, y, radius, strength

        std::array<State, 2> mState;

        osg::Vec2f mCurrentPlayerPos;
        osg::Vec2f mLastPlayerPos;

        std::array<osg::ref_ptr<osg::Texture2D>, 2> mTextures;
        std::array<osg::ref_ptr<osg::FrameBufferObject>, 2> mFBOs;

        osg::ref_ptr<osg::Program> mProgramBlobber;
        osg::ref_ptr<osg::Program> mProgramSimulation;

        bool mPaused = false;
        bool mUseCompute = false;

        double mLastSimulationTime = 0;
        double mRemainingWaveTime = 0;

        // OT3-1174 (WR1): the map's layout from [Water] ripple map size, and its sleep ([Water] web
        // ripple sleep): no passes after RippleStep::kSleepAfter seconds without a stamp.
        RippleStep::Layout mLayout;
        bool mSleepEnabled = true;
        bool mFixedStep = true; // OT3-1180: [Water] web ripple fixed step
        bool mAsleep = true;
        double mLastStampTime = -1.0;
    };

    class Ripples : public osg::Camera
    {
    public:
        Ripples(Resource::ResourceSystem* resourceSystem);

        osg::Texture* getColorTexture() const;

        void emit(const osg::Vec3f pos, float sizeInCellUnits, float strength);

        void setPaused(bool paused);

        osg::ref_ptr<RipplesSurface> mRipples;
    };
}

#endif
