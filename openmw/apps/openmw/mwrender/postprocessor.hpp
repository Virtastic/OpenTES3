// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#ifndef OPENMW_MWRENDER_POSTPROCESSOR_H
#define OPENMW_MWRENDER_POSTPROCESSOR_H

#include <array>
#include <string>
#include <unordered_map>
#include <vector>

#include <filesystem>

#include <osg/Camera>
#include <osg/FrameBufferObject>
#include <osg/Group>
#include <osg/Texture2D>

#include <osgViewer/Viewer>

#include <components/debug/debuglog.hpp>
#include <components/fx/stateupdater.hpp>
#include <components/fx/technique.hpp>
#include <components/misc/strings/algorithm.hpp>
#include <components/sceneutil/postcloudshade.hpp>
#include <components/sceneutil/postsunshadow.hpp>

#include "pingpongcanvas.hpp"
#include "transparentpass.hpp"

#include <memory>

namespace osgViewer
{
    class Viewer;
}

namespace Stereo
{
    class MultiviewFramebuffer;
}

namespace VFS
{
    class Manager;
}

namespace Shader
{
    class ShaderManager;
}

namespace MWRender
{
    class RenderingManager;
    class PingPongCull;
    class PingPongCanvas;
    class TransparentDepthBinCallback;
    class DistortionCallback;

    class PostProcessor : public osg::Group
    {
    public:
        using FBOArray = std::array<osg::ref_ptr<osg::FrameBufferObject>, 6>;
        using TextureArray = std::array<osg::ref_ptr<osg::Texture>, 6>;
        using TechniqueList = std::vector<std::shared_ptr<Fx::Technique>>;

        enum TextureIndex
        {
            Tex_Scene,
            Tex_Scene_LDR,
            Tex_Depth,
            Tex_OpaqueDepth,
            Tex_Normal,
            Tex_Distortion,
        };

        enum FBOIndex
        {
            FBO_Primary,
            FBO_Multisample,
            FBO_FirstPerson,
            FBO_OpaqueDepth,
            FBO_Intercept,
            FBO_Distortion,
        };

        enum TextureUnits
        {
            Unit_LastShader = 0,
            Unit_LastPass,
            Unit_Depth,
            Unit_EyeAdaptation,
            Unit_Normals,
            Unit_Distortion,
            Unit_SunShadow, // OT3-2420: SceneUtil::PostSunShadow's two maps
            Unit_CloudShade = Unit_SunShadow + SceneUtil::PostSunShadow::sMaps, // OT3-1205: SceneUtil::PostCloudShade's two layers
            Unit_NextFree = Unit_CloudShade + SceneUtil::PostCloudShade::sLayers
        };

        enum Status
        {
            Status_Error,
            Status_Toggled,
            Status_Unchanged
        };

        PostProcessor(
            RenderingManager& rendering, osgViewer::Viewer* viewer, osg::Group* rootNode, const VFS::Manager* vfs);

        ~PostProcessor();

        void traverse(osg::NodeVisitor& nv) override;

        osg::ref_ptr<osg::FrameBufferObject> getFbo(FBOIndex index, unsigned int frameId)
        {
            return mFbos[slot(frameId)][index];
        }

        osg::ref_ptr<osg::Texture> getTexture(TextureIndex index, unsigned int frameId)
        {
            return mTextures[slot(frameId)][index];
        }

        osg::ref_ptr<osg::FrameBufferObject> getPrimaryFbo(unsigned int frameId)
        {
            const FBOArray& fbos = mFbos[slot(frameId)];
            return fbos[FBO_Multisample] ? fbos[FBO_Multisample] : fbos[FBO_Primary];
        }

        osg::ref_ptr<osg::Camera> getHUDCamera() { return mHUDCamera; }

        osg::ref_ptr<Fx::StateUpdater> getStateUpdater() { return mStateUpdater; }

        SceneUtil::PostSunShadow* getSunShadow() { return mSunShadow.get(); }

        /// Null while [Post Processing] web cloud shade is off.
        SceneUtil::PostCloudShade* getCloudShade() { return mCloudShade.get(); }

        const TechniqueList& getTechniques() { return mTechniques; }

        const TechniqueList& getTemplates() const { return mTemplates; }

        const auto& getTechniqueFiles() const { return mTechniqueFiles; }

        void resize();

#ifdef __EMSCRIPTEN__
        // Finding 1772: makes this frame's missing render targets through State, before a framebuffer needs them.
        void makeTargets(osg::State& state) const;
#endif

        Status enableTechnique(std::shared_ptr<Fx::Technique> technique, std::optional<int> location = std::nullopt);

        Status disableTechnique(std::shared_ptr<Fx::Technique> technique, bool dirty = true);

        void dropScreenEffects();

        bool getSupportsNormalsRT() const { return mNormalsSupported; }

        template <class T>
        void setUniform(std::shared_ptr<Fx::Technique> technique, const std::string& name, const T& value)
        {
            if (!isEnabled())
                return;

            auto it = technique->findUniform(name);

            if (it == technique->getUniformMap().end())
                return;

            if ((*it)->mStatic)
            {
                Log(Debug::Warning) << "Attempting to set a configration variable [" << name << "] as a uniform";
                return;
            }

            (*it)->setValue(value);
        }

        std::optional<size_t> getUniformSize(std::shared_ptr<Fx::Technique> technique, const std::string& name)
        {
            auto it = technique->findUniform(name);

            if (it == technique->getUniformMap().end())
                return std::nullopt;

            return (*it)->getNumElements();
        }

        bool isTechniqueEnabled(const std::shared_ptr<Fx::Technique>& technique) const;

        void setExteriorFlag(bool exterior) { mExteriorFlag = exterior; }

        void setUnderwaterFlag(bool underwater) { mUnderwater = underwater; }

        void toggleMode();

        std::shared_ptr<Fx::Technique> loadTechnique(VFS::Path::NormalizedView path, bool loadNextFrame = false);
        std::shared_ptr<Fx::Technique> loadTechnique(std::string_view name, bool loadNextFrame = false);

        TechniqueList getChain();

        bool isEnabled() const { return mUsePostProcessing; }

        void disable();

        void enable();

        // Live MSAA change: update the multisample sample count and rebuild the render FBOs
        // WITHOUT a restart. Clamps to the renderbuffer's GL_MAX_SAMPLES. Used on the web so the
        // Options anti-aliasing dropdown applies immediately (no page reload -> no lost-write race).
        void setSamples(int samples);

        void setRenderTargetSize(int width, int height)
        {
            mWidth = width;
            mHeight = height;
        }

        void disableDynamicShaders();

        int renderWidth() const;
        int renderHeight() const;

        void triggerShaderReload();

        bool mEnableLiveReload = false;

        void loadChain();
        void saveChain();

        // OT3-1068: the edge anti-aliasing pass (shaders/edgeaa.omwfx), [Post Processing] edge
        // antialiasing. loadChain appends it after the user chain; this turns it on or off live
        // (the Options checkbox, RenderingManager::processChangedSettings). It is internal (not in
        // getChain for Lua and the HUD, never saved into 'chain') and stays the last technique.
        static constexpr std::string_view sEdgeAntialiasingTechnique = "edgeaa";
        // OT3-2069: shaders/smaa.omwfx takes edgeaa's place (same slot, same switch) while [Post Processing]
        // web smaa is on.
        static constexpr std::string_view sSmaaTechnique = "smaa";
        static constexpr bool isEdgeAntialiasing(std::string_view name)
        {
            return name == sEdgeAntialiasingTechnique || name == sSmaaTechnique;
        }
        // OT3-1110: shaders/eyeadapt.omwfx, put before the chain by loadChain on a float scene.
        static constexpr std::string_view sEyeAdaptationTechnique = "eyeadapt";
        // OT3-1133: shaders/contact.omwfx, put before the chain by loadChain.
        static constexpr std::string_view sContactTechnique = "contact";
        // OT3-1205: shaders/cloudshade.omwfx, after it; drawn only while cloudShadeDue.
        static constexpr std::string_view sCloudShadeTechnique = "cloudshade";
        void setEdgeAntialiasing(bool enabled);

    private:
        std::shared_ptr<Fx::Technique> edgeAntialiasingTechnique();

        void populateTechniqueFiles();

        size_t frame() const { return mViewer->getFrameStamp()->getFrameNumber(); }

        // OT3-3639: which set of targets, framebuffers and canvas a frame uses: always the first when there is one set.
        size_t slot(size_t frameId) const { return mOneSet ? 0 : frameId; }

        void createObjectsForFrame(size_t frameId);

        void dirtyTechniques(bool dirtyAttachments = false);

        void update(size_t frameId);

        void reloadIfRequired();

        void updateLiveReload();

        void cull(unsigned frameId, osgUtil::CullVisitor* cv);

        /// OT3-1205: on a Cloudy day, and in the first frames outdoors, so that its shader is ready before the first cloud.
        bool cloudShadeDue();

        osg::ref_ptr<osg::Group> mRootNode;
        osg::ref_ptr<osg::Camera> mHUDCamera;
        osg::ref_ptr<SceneUtil::PostSunShadow> mSunShadow;
        osg::ref_ptr<SceneUtil::PostCloudShade> mCloudShade;
        int mCloudShadeFrames = 0; // drawn since the chain was made

        const bool mOneSet;
        std::array<TextureArray, 2> mTextures;
        std::array<FBOArray, 2> mFbos;

        TechniqueList mTechniques;
        TechniqueList mTemplates;
        TechniqueList mQueuedTemplates;
        TechniqueList mInternalTechniques;

        std::unordered_set<VFS::Path::Normalized, VFS::Path::Hash, std::equal_to<>> mTechniqueFiles;

        RenderingManager& mRendering;
        osgViewer::Viewer* mViewer;
        const VFS::Manager* mVFS;

        size_t mDirtyFrameId = 0;
        size_t mLastFrameNumber = 0;
        double mLastSimulationTime = 0.0;

        bool mDirty = false;
        bool mReload = true;
        bool mSamplesDirty = false; // live MSAA change pending an FBO rebuild (see setSamples)
        bool mTriggerShaderReload = false;
        bool mUsePostProcessing = false;

        bool mUBO = false;
        bool mHDR = false;
        bool mNormals = false;
        bool mUnderwater = false;
        bool mPassLights = false;
        bool mPrevNormals = false;
        bool mExteriorFlag = false;
        bool mNormalsSupported = false;
        bool mPrevPassLights = false;

        int mGLSLVersion;
        // Initialised to a valid non-zero size so createObjectsForFrame() (called from the ctor) never
        // builds FBO attachments at a garbage size; overwritten with the real gc size in the ctor.
        int mWidth = 1;
        int mHeight = 1;
        int mSamples;

        osg::ref_ptr<Fx::StateUpdater> mStateUpdater;
        osg::ref_ptr<PingPongCull> mPingPongCull;
        std::array<osg::ref_ptr<PingPongCanvas>, 2> mCanvases;
        osg::ref_ptr<TransparentDepthBinCallback> mTransparentDepthPostPass;
        osg::ref_ptr<DistortionCallback> mDistortionCallback;

        Fx::DispatchArray mTemplateData;
    };
}

#endif
