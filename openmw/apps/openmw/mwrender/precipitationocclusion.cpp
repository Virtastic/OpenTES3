#include "precipitationocclusion.hpp"

#include <cassert>

#include <osgUtil/CullVisitor>

#include <components/misc/constants.hpp>
#include <components/misc/notanumber.hpp>
#include <components/resource/resourcesystem.hpp>
#include <components/resource/scenemanager.hpp>
#include <components/sceneutil/depth.hpp>
#include <components/sceneutil/positionattitudetransform.hpp>
#include <components/sceneutil/rendertargets.hpp>
#include <components/sceneutil/util.hpp>
#include <components/settings/values.hpp>
#include <components/shader/shadermanager.hpp>

#include "../mwbase/environment.hpp"

#include "vismask.hpp"

namespace
{
    class PrecipitationOcclusionUpdater : public SceneUtil::StateSetUpdater
    {
    public:
        PrecipitationOcclusionUpdater(
            osg::ref_ptr<osg::Texture2D> depthTexture, std::shared_ptr<const osg::Matrixf> depthSpaceMatrix)
            : mDepthSpaceMatrix(std::move(depthSpaceMatrix))
            , mDepthTexture(std::move(depthTexture))
        {
        }

    private:
        void setDefaults(osg::StateSet* stateset) override
        {
            stateset->setTextureAttributeAndModes(3, mDepthTexture);
            stateset->addUniform(new osg::Uniform("orthoDepthMap", 3));
            stateset->addUniform(new osg::Uniform("depthSpaceMatrix", *mDepthSpaceMatrix));
        }
        void apply(osg::StateSet* stateset, osg::NodeVisitor* /*nv*/) override
        {
            // OT3-1148: the matrix the map was drawn with. This was the matrix of whichever camera walked the sky, and
            // right only because the map's own camera walked it last; now it does not walk every frame.
            stateset->getUniform("depthSpaceMatrix")->set(*mDepthSpaceMatrix);
        }

        std::shared_ptr<const osg::Matrixf> mDepthSpaceMatrix;
        osg::ref_ptr<osg::Texture2D> mDepthTexture;
    };

    class DepthCameraUpdater : public SceneUtil::StateSetUpdater
    {
    public:
        DepthCameraUpdater()
            : mDummyTexture(new osg::Texture2D)
        {
            mDummyTexture->setInternalFormat(GL_RGB);
            mDummyTexture->setWrap(osg::Texture::WRAP_S, osg::Texture::CLAMP_TO_EDGE);
            mDummyTexture->setWrap(osg::Texture::WRAP_T, osg::Texture::CLAMP_TO_EDGE);
            mDummyTexture->setTextureSize(1, 1);

            Shader::ShaderManager& shaderMgr
                = MWBase::Environment::get().getResourceSystem()->getSceneManager()->getShaderManager();
            mProgram = shaderMgr.getProgram("depthclipped");
        }

    private:
        void setDefaults(osg::StateSet* stateset) override
        {
            stateset->addUniform(new osg::Uniform("projectionMatrix", osg::Matrixf()));
            stateset->setAttributeAndModes(mProgram, osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE);
            stateset->setTextureAttributeAndModes(0, mDummyTexture);
            stateset->setRenderBinDetails(
                osg::StateSet::OPAQUE_BIN, "RenderBin", osg::StateSet::OVERRIDE_PROTECTED_RENDERBIN_DETAILS);
        }
        void apply(osg::StateSet* stateset, osg::NodeVisitor* nv) override
        {
            osg::Camera* camera = nv->asCullVisitor()->getCurrentCamera();
            stateset->getUniform("projectionMatrix")->set(camera->getProjectionMatrix());
        }

        osg::Matrixf mProjectionMatrix;
        osg::ref_ptr<osg::Texture2D> mDummyTexture;
        osg::ref_ptr<osg::Program> mProgram;
    };
}

namespace MWRender
{
    PrecipitationOccluder::PrecipitationOccluder(
        osg::Group* skyNode, osg::Group* sceneNode, osg::Group* rootNode, osg::Camera* camera)
        : mSkyNode(skyNode)
        , mSceneNode(sceneNode)
        , mRootNode(rootNode)
        , mSceneCamera(camera)
        , mDepthSpaceMatrix(std::make_shared<osg::Matrixf>())
    {
        constexpr int rttSize = 256;

        mDepthTexture = new osg::Texture2D;
        mDepthTexture->setTextureSize(rttSize, rttSize);
        mDepthTexture->setSourceFormat(GL_DEPTH_COMPONENT);
        mDepthTexture->setInternalFormat(GL_DEPTH_COMPONENT24);
        mDepthTexture->setSourceType(GL_UNSIGNED_INT);
        mDepthTexture->setWrap(osg::Texture::WRAP_S, osg::Texture::CLAMP_TO_BORDER);
        mDepthTexture->setWrap(osg::Texture::WRAP_T, osg::Texture::CLAMP_TO_BORDER);
        mDepthTexture->setFilter(osg::Texture::MIN_FILTER, osg::Texture::LINEAR);
        mDepthTexture->setFilter(osg::Texture::MAG_FILTER, osg::Texture::LINEAR);
#ifdef __EMSCRIPTEN__
        // OT3-1014: GLES 3.0 section 3.8.13 leaves a depth texture with no compare mode and a
        // LINEAR filter INCOMPLETE, so WebGL2 read (0,0,0,1) from orthoDepthMap at every texel, the
        // far plane under the web's reverse-Z: applyOcclusionDiscard never discarded and rain fell
        // through roofs. Sampled per texel on the web (as RTTNode's depth and OT3-962's post depth).
        mDepthTexture->setFilter(osg::Texture::MIN_FILTER, osg::Texture::NEAREST);
        mDepthTexture->setFilter(osg::Texture::MAG_FILTER, osg::Texture::NEAREST);
#endif
        mDepthTexture->setBorderColor(
            SceneUtil::AutoDepth::isReversed() ? osg::Vec4(0, 0, 0, 0) : osg::Vec4(1, 1, 1, 1));

        mCamera = new osg::Camera;
        mCamera->setComputeNearFarMode(osg::CullSettings::DO_NOT_COMPUTE_NEAR_FAR);
        mCamera->setRenderOrder(osg::Camera::PRE_RENDER);
        mCamera->setRenderTargetImplementation(osg::Camera::FRAME_BUFFER_OBJECT);
        mCamera->setReferenceFrame(osg::Camera::ABSOLUTE_RF_INHERIT_VIEWPOINT);
        mCamera->setNodeMask(Mask_RenderToTexture);
        showLand(false);
        mCamera->setViewport(0, 0, rttSize, rttSize);
        mCamera->attach(osg::Camera::DEPTH_BUFFER, mDepthTexture);
        SceneUtil::makeTargetsBeforeDraw(*mCamera); // OT3-3289
        mCamera->addChild(mSceneNode);
        mCamera->setSmallFeatureCullingPixelSize(
            Settings::shaders().mWeatherParticleOcclusionSmallFeatureCullingPixelSize);

        SceneUtil::setCameraClearDepth(mCamera);
    }

    void PrecipitationOccluder::update(float duration)
    {
        if (!mRange.has_value())
            return;

        const osg::Vec3 pos = mSceneCamera->getInverseViewMatrix().getTrans();
        if (!Misc::usable3(pos)) // finding 1398; the main camera says it
            return;

        // OT3-1148: not every frame; the texture and its matrix stay as they are in between.
        const bool redraw = mRedraw.needed(duration, pos.x(), pos.y(), pos.z());
        mCamera->setNodeMask(redraw ? Mask_RenderToTexture : 0u);
        if (!redraw)
            return;

        const float zmin = pos.z() - mRange->z() - Constants::CellSizeInUnits;
        const float zmax = pos.z() + mRange->z() + Constants::CellSizeInUnits;
        const float near = 0;
        const float far = zmax - zmin;

        const float left = -mRange->x() / 2;
        const float right = -left;
        const float top = mRange->y() / 2;
        const float bottom = -top;

        if (SceneUtil::AutoDepth::isReversed())
        {
            mCamera->setProjectionMatrix(
                SceneUtil::getReversedZProjectionMatrixAsOrtho(left, right, bottom, top, near, far));
        }
        else
        {
            mCamera->setProjectionMatrix(osg::Matrixf::ortho(left, right, bottom, top, near, far));
        }

        mCamera->setViewMatrixAsLookAt(
            osg::Vec3(pos.x(), pos.y(), zmax), osg::Vec3(pos.x(), pos.y(), zmin), osg::Vec3(0, 1, 0));
        *mDepthSpaceMatrix = mCamera->getViewMatrix() * mCamera->getProjectionMatrix();
    }

    void PrecipitationOccluder::showLand(bool shown)
    {
        mCamera->setCullMask(Mask_Scene | Mask_Object | Mask_Static | Mask_Claimed | (shown ? Mask_Terrain : 0u));
        mRedraw.forget();
    }

    void PrecipitationOccluder::pause()
    {
        mCamera->setNodeMask(0);
        mRedraw.forget();
    }

    void PrecipitationOccluder::enable()
    {
        // OT3-1148: snow asks again after every house; a second callback would stay on the sky for good.
        if (mSkyCullCallback)
            return;

        SceneUtil::depthAlone(*mCamera); // finding 3867; here, not when it is made: by now the page knows who draws
        pause(); // the next update() draws the map
        mSkyCullCallback = new PrecipitationOcclusionUpdater(mDepthTexture, mDepthSpaceMatrix);
        mSkyNode->addCullCallback(mSkyCullCallback);
        mCamera->setCullCallback(new DepthCameraUpdater);

        mRootNode->removeChild(mCamera);
        mRootNode->addChild(mCamera);
    }

    void PrecipitationOccluder::disable()
    {
        if (!mSkyCullCallback)
            return;

        mSkyNode->removeCullCallback(mSkyCullCallback);
        mCamera->setCullCallback(nullptr);
        mSkyCullCallback = nullptr;

        mRootNode->removeChild(mCamera);
        mRange = std::nullopt;
        showLand(false);
    }

    void PrecipitationOccluder::updateRange(const osg::Vec3f range)
    {
        assert(range.x() != 0);
        assert(range.y() != 0);
        assert(range.z() != 0);
        const float margin = 50 + 2 * PrecipitationRedraw::sSlack;
        const osg::Vec3f wanted(range.x() + margin, range.y() + margin, range.z());
        if (mRange == wanted) // asked every frame while it rains
            return;
        mRange = wanted;
        mRedraw.forget();
    }
}
