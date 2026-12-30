#ifndef OPENMW_MWRENDER_PINGPONGCANVAS_H
#define OPENMW_MWRENDER_PINGPONGCANVAS_H

#include <array>
#include <optional>

#include <osg/FrameBufferObject>
#include <osg/Geometry>
#include <osg/Texture2D>

#include <components/fx/technique.hpp>

#include "luminancecalculator.hpp"

namespace Shader
{
    class ShaderManager;
}

namespace MWRender
{
    class PingPongCanvas : public osg::Geometry
    {
    public:
        PingPongCanvas(
            Shader::ShaderManager& shaderManager, const std::shared_ptr<LuminanceCalculator>& luminanceCalculator);

        void drawGeometry(osg::RenderInfo& renderInfo) const;

        void drawImplementation(osg::RenderInfo& renderInfo) const override;

        /// Before a FrameBufferObject::apply that may make a texture (finding 1682).
        static void makeTexturesOnUnitZero(osg::State& state);

        void dirty() { mDirty = true; }

        void setDirtyAttachments(const std::vector<Fx::Types::RenderTarget>& attachments)
        {
            mDirtyAttachments = attachments;
        }

        const Fx::DispatchArray& getPasses() { return mPasses; }

        void setPasses(Fx::DispatchArray&& passes);

        void setMask(bool underwater, bool exterior, bool cloudShade);

        /// OT3-3672: the last of the techniques to draw (`filtered`, as drawImplementation picks them) goes into a free
        /// buffer of the world's size and that onto the canvas. `scaled`: the canvas has another size than the world.
        /// The WebGPU recorder (osg_wgpu_bridge.cpp recordPostCanvas) asks here too.
        bool smoothsFirst(const std::vector<size_t>& filtered, bool scaled) const
        {
            return scaled && !filtered.empty() && mPasses[filtered.back()].mAtWorldSize;
        }

        void setTextureScene(osg::ref_ptr<osg::Texture> tex) { mTextureScene = tex; }

        void setTextureDepth(osg::ref_ptr<osg::Texture> tex) { mTextureDepth = tex; }

        void setTextureNormals(osg::ref_ptr<osg::Texture> tex) { mTextureNormals = tex; }

        void setTextureDistortion(osg::ref_ptr<osg::Texture> tex) { mTextureDistortion = tex; }

        void setCalculateAvgLum(bool enabled) { mAvgLum = enabled; }

        void setPostProcessing(bool enabled) { mPostprocessing = enabled; }

        const osg::ref_ptr<osg::Texture>& getSceneTexture(size_t frameId) const { return mTextureScene; }

    private:
        bool mAvgLum = false;
        bool mPostprocessing = false;

        Fx::DispatchArray mPasses;
        Fx::FlagsType mMask = 0;

        osg::ref_ptr<osg::Program> mFallbackProgram;
        osg::ref_ptr<osg::Program> mMultiviewResolveProgram;
        osg::ref_ptr<osg::StateSet> mFallbackStateSet;
        osg::ref_ptr<osg::StateSet> mMultiviewResolveStateSet;

        osg::ref_ptr<osg::Texture> mTextureScene;
        osg::ref_ptr<osg::Texture> mTextureDepth;
        osg::ref_ptr<osg::Texture> mTextureNormals;
        osg::ref_ptr<osg::Texture> mTextureDistortion;

        mutable bool mDirty = false;
        mutable std::vector<Fx::Types::RenderTarget> mDirtyAttachments;
        mutable osg::ref_ptr<osg::Viewport> mRenderViewport;
        mutable osg::ref_ptr<osg::FrameBufferObject> mMultiviewResolveFramebuffer;
        mutable osg::ref_ptr<osg::FrameBufferObject> mDestinationFBO;
        mutable std::array<osg::ref_ptr<osg::FrameBufferObject>, 3> mFbos;
        mutable unsigned mMadeFbos = 0; // OT3-3639: bit i: mFbos[i] has its texture
        mutable std::shared_ptr<LuminanceCalculator> mLuminanceCalculator;
    };
}

#endif
