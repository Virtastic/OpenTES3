// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#include "sky.hpp"

#include <algorithm>
#include <cmath>
#include <random>

#include <osg/BlendFunc>
#include <osg/Depth>
#include <osg/Geometry>
#include <osg/Image>
#include <osg/Texture2D>
#include <osg/TriangleIndexFunctor>
#include <osg/PositionAttitudeTransform>

#include <osgParticle/BoxPlacer>
#include <osgParticle/ModularEmitter>
#include <osgParticle/ModularProgram>
#include <osgParticle/Operator>
#include <osgParticle/ParticleSystemUpdater>

#include <components/settings/values.hpp>

#include <components/sceneutil/controller.hpp>
#include <components/sceneutil/depth.hpp>
#include <components/sceneutil/extradata.hpp>
#include <components/sceneutil/lightmanager.hpp>
#include <components/sceneutil/rtt.hpp>
#include <components/sceneutil/shadow.hpp>
#include <components/sceneutil/teststill.hpp>
#include <components/sceneutil/visitor.hpp>

#include <components/resource/imagemanager.hpp>
#include <components/resource/scenemanager.hpp>

#include <components/vfs/manager.hpp>

#include <components/misc/osguservalues.hpp>
#include <components/misc/resourcehelpers.hpp>
#include <components/stereo/stereomanager.hpp>

#include <components/nifosg/particle.hpp>

#include "../mwworld/datetimemanager.hpp"
#include "../mwworld/timestamp.hpp"
#include "../mwworld/weather.hpp"

#include "../mwbase/environment.hpp"
#include "../mwbase/world.hpp"

#include "renderbin.hpp"
#include "skyutil.hpp"
#include "lowwind.hpp"
#include "stormanchor.hpp"
#include "stormgrit.hpp"
#include "util.hpp"
#include "vismask.hpp"

namespace
{
    class WrapAroundOperator : public osgParticle::Operator
    {
    public:
        WrapAroundOperator(osg::Camera* camera, const osg::Vec3& wrapRange)
            : osgParticle::Operator()
            , mCamera(camera)
            , mWrapRange(wrapRange)
            , mHalfWrapRange(mWrapRange / 2.0)
        {
            mPreviousCameraPosition = getCameraPosition();
        }

        osg::Object* cloneType() const override { return nullptr; }

        osg::Object* clone(const osg::CopyOp& op) const override { return nullptr; }

        void operate(osgParticle::Particle* particle, double dt) override {}

        void operateParticles(osgParticle::ParticleSystem* ps, double dt) override
        {
            osg::Vec3 position = getCameraPosition();
            osg::Vec3 positionDifference = position - mPreviousCameraPosition;

            osg::Matrix toWorld, toLocal;

            std::vector<osg::Matrix> worldMatrices = ps->getWorldMatrices();

            if (!worldMatrices.empty())
            {
                toWorld = worldMatrices[0];
                toLocal.invert(toWorld);
            }

            for (int i = 0; i < ps->numParticles(); ++i)
            {
                osgParticle::Particle* p = ps->getParticle(i);
                p->setPosition(toWorld.preMult(p->getPosition()));
                p->setPosition(p->getPosition() - positionDifference);

                for (int j = 0; j < 3; ++j) // wrap-around in all 3 dimensions
                {
                    osg::Vec3 pos = p->getPosition();

                    if (pos[j] < -mHalfWrapRange[j])
                        pos[j] = mHalfWrapRange[j] + fmod(pos[j] - mHalfWrapRange[j], mWrapRange[j]);
                    else if (pos[j] > mHalfWrapRange[j])
                        pos[j] = fmod(pos[j] + mHalfWrapRange[j], mWrapRange[j]) - mHalfWrapRange[j];

                    p->setPosition(pos);
                }

                p->setPosition(toLocal.preMult(p->getPosition()));
            }

            mPreviousCameraPosition = position;
        }

    protected:
        osg::Camera* mCamera;
        osg::Vec3 mPreviousCameraPosition;
        osg::Vec3 mWrapRange;
        osg::Vec3 mHalfWrapRange;

        osg::Vec3 getCameraPosition() { return mCamera->getInverseViewMatrix().getTrans(); }
    };

    /// OT3-1651: StormAnchor over a storm's particles. storm: the node the storm hangs on, turned with the wind.
    class StormAnchorOperator : public osgParticle::Operator
    {
    public:
        StormAnchorOperator(osg::Camera* camera, const osg::PositionAttitudeTransform* storm)
            : mCamera(camera)
            , mStorm(storm)
            , mPreviousCameraPosition(getCameraPosition())
        {
        }

        osg::Object* cloneType() const override { return nullptr; }
        osg::Object* clone(const osg::CopyOp&) const override { return nullptr; }

        void operate(osgParticle::Particle*, double) override {}

        void operateParticles(osgParticle::ParticleSystem* ps, double) override
        {
            const osg::Vec3 position = getCameraPosition();
            const osg::Vec3 moved = position - mPreviousCameraPosition;
            mPreviousCameraPosition = position;

            osg::Vec3 across = mStorm->getAttitude() * osg::Vec3(0, 1, 0);
            across.z() = 0;
            if (across.normalize() == 0)
                return;

            osg::Matrix toWorld, toLocal;
            const osg::MatrixList worldMatrices = ps->getWorldMatrices();
            if (!worldMatrices.empty())
            {
                toWorld = worldMatrices[0];
                toLocal.invert(toWorld);
            }

            for (int i = 0; i < ps->numParticles(); ++i)
            {
                osgParticle::Particle* p = ps->getParticle(i);
                osg::Vec3 place = toWorld.preMult(p->getPosition());
                MWRender::StormAnchor::hold(place.x(), place.y(), moved.x(), moved.y(), across.x(), across.y());
                p->setPosition(toLocal.preMult(place));
            }
        }

    private:
        osg::Vec3 getCameraPosition() { return mCamera->getInverseViewMatrix().getTrans(); }

        osg::Camera* mCamera;
        const osg::PositionAttitudeTransform* mStorm; // the programs are its children
        osg::Vec3 mPreviousCameraPosition;
    };

    /// OT3-1272: StormStream over one particle system of an ash or blight storm. After WeatherAlphaOperator, whose alpha it thins.
    class StormStreamOperator : public osgParticle::Operator
    {
    public:
        explicit StormStreamOperator(osg::Camera* camera)
            : mCamera(camera)
            , mPreviousCameraPosition(getCameraPosition())
        {
        }

        osg::Object* cloneType() const override { return nullptr; }
        osg::Object* clone(const osg::CopyOp&) const override { return nullptr; }

        void operate(osgParticle::Particle*, double) override {}

        void operateParticles(osgParticle::ParticleSystem* ps, double dt) override
        {
            const osg::Vec3 position = getCameraPosition();
            const osg::Vec3 moved = position - mPreviousCameraPosition;
            mPreviousCameraPosition = position;
            mStream.begin({ moved.x(), moved.y(), moved.z() }, static_cast<float>(dt));

            osg::Matrix toWorld, toLocal;
            const osg::MatrixList worldMatrices = ps->getWorldMatrices();
            if (!worldMatrices.empty())
            {
                toWorld = worldMatrices[0];
                toLocal.invert(toWorld);
            }

            for (int i = 0; i < ps->numParticles(); ++i)
            {
                osgParticle::Particle* p = ps->getParticle(i);
                if (!p->isAlive())
                    continue;
                const osg::Vec3 from = toWorld.preMult(p->getPosition());
                MWRender::StormStream::Vec place{ from.x(), from.y(), from.z() };
                const float share = mStream.hold(static_cast<std::size_t>(i), static_cast<float>(p->getAge()),
                    static_cast<float>(p->getLifeTime()), place);
                p->setPosition(toLocal.preMult(osg::Vec3(place[0], place[1], place[2])));
                if (share < 1.f)
                {
                    const osgParticle::rangef& alpha = p->getAlphaRange();
                    p->setAlphaRange(osgParticle::rangef(alpha.minimum * share, alpha.maximum * share));
                }
            }
        }

    private:
        osg::Vec3 getCameraPosition() { return mCamera->getInverseViewMatrix().getTrans(); }

        osg::Camera* mCamera;
        osg::Vec3 mPreviousCameraPosition;
        MWRender::StormStream mStream;
    };

    /// OT3-1291: each streak faces the eye, and is seen by its place (stormgrit.hpp).
    class StormGritOperator : public osgParticle::Operator
    {
    public:
        explicit StormGritOperator(const float& alpha)
            : mAlpha(alpha)
        {
        }

        osg::Object* cloneType() const override { return nullptr; }
        osg::Object* clone(const osg::CopyOp&) const override { return nullptr; }

        void operate(osgParticle::Particle* p, double) override
        {
            const osg::Vec3& at = p->getPosition();
            const MWRender::StormGrit::Vec place{ at.x(), at.y(), at.z() };
            const float alpha = mAlpha * MWRender::StormGrit::seen(place);
            p->setAlphaRange(osgParticle::rangef(alpha, alpha));
            p->setAngle(osg::Vec3(0.f, MWRender::StormGrit::turn(place), 0.f));
        }

    private:
        const float& mAlpha;
    };

    class WeatherAlphaOperator : public osgParticle::Operator
    {
    public:
        WeatherAlphaOperator(float& alpha, bool rain)
            : mAlpha(alpha)
            , mIsRain(rain)
        {
        }

        osg::Object* cloneType() const override { return nullptr; }

        osg::Object* clone(const osg::CopyOp& op) const override { return nullptr; }

        void operate(osgParticle::Particle* particle, double dt) override
        {
            constexpr float rainThreshold = 0.6f; // Rain_Threshold?
            float alpha = mIsRain ? mAlpha * rainThreshold : mAlpha;
            particle->setAlphaRange(osgParticle::rangef(alpha, alpha));
        }

    private:
        float& mAlpha;
        bool mIsRain;
    };

    // Updater for alpha value on a node's StateSet. Assumes the node has an existing Material StateAttribute.
    class AlphaFader : public SceneUtil::StateSetUpdater
    {
    public:
        /// @param alpha the variable alpha value is recovered from
        AlphaFader(const float& alpha)
            : mAlpha(alpha)
        {
        }

        void setDefaults(osg::StateSet* stateset) override
        {
            // need to create a deep copy of StateAttributes we will modify
            osg::Material* mat = static_cast<osg::Material*>(stateset->getAttribute(osg::StateAttribute::MATERIAL));
            stateset->setAttribute(osg::clone(mat, osg::CopyOp::DEEP_COPY_ALL), osg::StateAttribute::ON);
        }

        void apply(osg::StateSet* stateset, osg::NodeVisitor* nv) override
        {
            osg::Material* mat = static_cast<osg::Material*>(stateset->getAttribute(osg::StateAttribute::MATERIAL));
            mat->setDiffuse(osg::Material::FRONT_AND_BACK, osg::Vec4f(0.f, 0.f, 0.f, mAlpha));
        }

    protected:
        const float& mAlpha;
    };

    // Helper for adding AlphaFaders to a subgraph
    class SetupVisitor : public osg::NodeVisitor
    {
    public:
        SetupVisitor(const float& alpha)
            : osg::NodeVisitor(TRAVERSE_ALL_CHILDREN)
            , mAlpha(alpha)
        {
        }

        void apply(osg::Node& node) override
        {
            if (osg::StateSet* stateset = node.getStateSet())
            {
                if (stateset->getAttribute(osg::StateAttribute::MATERIAL))
                {
                    SceneUtil::CompositeStateSetUpdater* composite = nullptr;
                    osg::Callback* callback = node.getUpdateCallback();

                    while (callback)
                    {
                        composite = dynamic_cast<SceneUtil::CompositeStateSetUpdater*>(callback);
                        if (composite)
                            break;

                        callback = callback->getNestedCallback();
                    }

                    osg::ref_ptr<AlphaFader> alphaFader = new AlphaFader(mAlpha);

                    if (composite)
                        composite->addController(alphaFader);
                    else
                        node.addUpdateCallback(alphaFader);
                }
            }

            traverse(node);
        }

    private:
        const float& mAlpha;
    };

    // OT3-1284: what glows below a node, each with a state and a uniform of its own (the web shaders read the uniform,
    // not the material; the template's are shared). After the shaders are made, before the first update copies the state.
    class CollectGlowVisitor : public osg::NodeVisitor
    {
    public:
        explicit CollectGlowVisitor(std::vector<std::pair<osg::ref_ptr<osg::Uniform>, osg::Vec4f>>& found)
            : osg::NodeVisitor(TRAVERSE_ALL_CHILDREN)
            , mFound(found)
        {
        }

        void apply(osg::Node& node) override
        {
            constexpr const char* name = "osg_FrontMaterial_emission";
            const osg::StateSet* old = node.getStateSet();
            const osg::Uniform* uniform = old ? old->getUniform(name) : nullptr;
            osg::Vec4f glow;
            if (uniform && uniform->get(glow) && glow.r() + glow.g() + glow.b() > 0.f)
            {
                osg::ref_ptr<osg::StateSet> stateset = new osg::StateSet(*old, osg::CopyOp::SHALLOW_COPY);
                osg::ref_ptr<osg::Uniform> own = new osg::Uniform(name, glow);
                stateset->addUniform(own);
                node.setStateSet(stateset);
                mFound.emplace_back(own, glow);
            }
            traverse(node);
        }

    private:
        std::vector<std::pair<osg::ref_ptr<osg::Uniform>, osg::Vec4f>>& mFound;
    };

    /// OT3-1256: the triangles of a small model, corner by corner.
    class CollectCornersVisitor : public osg::NodeVisitor
    {
    public:
        CollectCornersVisitor()
            : osg::NodeVisitor(TRAVERSE_ALL_CHILDREN)
        {
        }

        void apply(osg::Geometry& geometry) override
        {
            const auto* places = dynamic_cast<const osg::Vec3Array*>(geometry.getVertexArray());
            const auto* uvs = dynamic_cast<const osg::Vec2Array*>(geometry.getTexCoordArray(0));
            if (!places || !uvs || uvs->size() != places->size())
                return;
            osg::TriangleIndexFunctor<Corners> corners;
            geometry.accept(corners);
            const osg::Matrix toModel = osg::computeLocalToWorld(getNodePath());
            for (const unsigned int i : corners.mFound)
                if (i < places->size())
                    mFound.emplace_back(osg::Vec3f((*places)[i] * toModel), (*uvs)[i]);
        }

        std::vector<std::pair<osg::Vec3f, osg::Vec2f>> mFound;

    private:
        struct Corners
        {
            std::vector<unsigned int> mFound;
            void operator()(unsigned int a, unsigned int b, unsigned int c) { mFound.insert(mFound.end(), { a, b, c }); }
        };
    };

    constexpr VFS::Path::NormalizedView sRainSplashModel("meshes/rainsplash.nif");
    constexpr float sFarRainNear = 900.f; // the first ring of the rain beyond the drops

    class SkyRTT : public SceneUtil::RTTNode
    {
    public:
        SkyRTT(osg::Vec2f size, osg::Group* earlyRenderBinRoot)
            : RTTNode(static_cast<int>(size.x()), static_cast<int>(size.y()), 0, false, 1, StereoAwareness::Aware,
                MWRender::shouldAddMSAAIntermediateTarget())
            , mEarlyRenderBinRoot(earlyRenderBinRoot)
        {
            setDepthBufferInternalFormat(GL_DEPTH24_STENCIL8);
        }

        void setDefaults(osg::Camera* camera) override
        {
            camera->setReferenceFrame(osg::Camera::RELATIVE_RF);
            camera->setName("SkyCamera");
            camera->setNodeMask(MWRender::Mask_RenderToTexture);
            camera->setCullMask(MWRender::Mask_Sky);
            camera->addChild(mEarlyRenderBinRoot);
            SceneUtil::ShadowManager::instance().disableShadowsForStateSet(*camera->getOrCreateStateSet());
        }

    private:
        osg::ref_ptr<osg::Group> mEarlyRenderBinRoot;
    };

}

namespace MWRender
{
    namespace
    {
        // OT3-1260: a weather puff fades out over its last 450 units to the eye (a 400-unit puff's
        // radius plus the near band).
        constexpr float sWeatherEyeFadeDepth = 450.f;
        // OT3-1305: tells the flakes of a storm (ash and blight 4.5 units, blizzard 150) from its puffs (400 and 500).
        constexpr float sStormFlakeSize = 250.f;
    }

    SkyManager::SkyManager(osg::Group* parentNode, osg::Group* rootNode, osg::Camera* camera,
        Resource::SceneManager* sceneManager, bool enableSkyRTT)
        : mSceneManager(sceneManager)
        , mCamera(camera)
        , mCreated(false)
        , mIsStorm(false)
        , mTimescaleClouds(Fallback::Map::getBool("Weather_Timescale_Clouds"))
        , mCloudAnimationTimer(0.f)
        , mStormParticleDirection(MWWorld::Weather::defaultDirection())
        , mStormDirection(MWWorld::Weather::defaultDirection())
        , mClouds()
        , mNextClouds()
        , mCloudBlendFactor(0.f)
        , mCloudSpeed(0.f)
        , mStarsOpacity(0.f)
        , mRainSpeed(0.f)
        , mRainDiameter(0.f)
        , mRainMinHeight(0.f)
        , mRainMaxHeight(0.f)
        , mRainEntranceSpeed(1.f)
        , mRainMaxRaindrops(0)
        , mRainRipplesEnabled(Fallback::Map::getBool("Weather_Rain_Ripples"))
        , mSnowRipplesEnabled(Fallback::Map::getBool("Weather_Snow_Ripples"))
        , mWindSpeed(0.f)
        , mBaseWindSpeed(0.f)
        , mEnabled(true)
        , mSunglareEnabled(true)
        , mPrecipitationAlpha(0.f)
        , mDirtyParticlesEffect(false)
    {
        mSkyRootNode = new CameraRelativeTransform;
        mSkyRootNode->setName("Sky Root");
        mSceneManager->setUpNormalsRTForStateSet(mSkyRootNode->getOrCreateStateSet(), false);
        SceneUtil::ShadowManager::instance().disableShadowsForStateSet(*mSkyRootNode->getOrCreateStateSet());
        parentNode->addChild(mSkyRootNode);

        mEarlyRenderBinRoot = new osg::Group;
        // render before the world is rendered
        mEarlyRenderBinRoot->getOrCreateStateSet()->setRenderBinDetails(RenderBin_Sky, "RenderBin");
        // Prevent unwanted clipping by water reflection camera's clipping plane
        mEarlyRenderBinRoot->getOrCreateStateSet()->setMode(GL_CLIP_PLANE0, osg::StateAttribute::OFF);

        if (enableSkyRTT)
        {
            mSkyRTT = new SkyRTT(Settings::fog().mSkyRttResolution, mEarlyRenderBinRoot);
            mSkyRootNode->addChild(mSkyRTT);
        }

        mSkyNode = new osg::Group;
        mSkyNode->setNodeMask(Mask_Sky);
        mSkyNode->addChild(mEarlyRenderBinRoot);
        mSkyRootNode->addChild(mSkyNode);

        mUnderwaterSwitch = new UnderwaterSwitchCallback(mSkyRootNode);

        mPrecipitationOcclusion = Settings::shaders().mWeatherParticleOcclusion;
        mPrecipitationOccluder = std::make_unique<PrecipitationOccluder>(mSkyRootNode, parentNode, rootNode, camera);
    }

    void SkyManager::create()
    {
        assert(!mCreated);

        mAtmosphereDay = mSceneManager->getInstance(Settings::models().mSkyatmosphere.get(), mEarlyRenderBinRoot);
        ModVertexAlphaVisitor modAtmosphere(ModVertexAlphaVisitor::Atmosphere);
        mAtmosphereDay->accept(modAtmosphere);

        mAtmosphereUpdater = new AtmosphereUpdater;
        mAtmosphereDay->addUpdateCallback(mAtmosphereUpdater);

        mAtmosphereNightNode = new osg::PositionAttitudeTransform;
        mAtmosphereNightNode->setNodeMask(0);
        mEarlyRenderBinRoot->addChild(mAtmosphereNightNode);

        osg::ref_ptr<osg::Node> atmosphereNight;
        if (mSceneManager->getVFS()->exists(Settings::models().mSkynight02.get()))
            atmosphereNight = mSceneManager->getInstance(Settings::models().mSkynight02.get(), mAtmosphereNightNode);
        else
            atmosphereNight = mSceneManager->getInstance(Settings::models().mSkynight01.get(), mAtmosphereNightNode);
        atmosphereNight->getOrCreateStateSet()->setAttributeAndModes(
            createAlphaTrackingUnlitMaterial(), osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE);

        ModVertexAlphaVisitor modStars(ModVertexAlphaVisitor::Stars);
        atmosphereNight->accept(modStars);
        mAtmosphereNightUpdater = new AtmosphereNightUpdater(mSceneManager->getImageManager());
        atmosphereNight->addUpdateCallback(mAtmosphereNightUpdater);

        // OT3-2068: the star field, drawn right after the vanilla stars and turning with them (one draw a
        // night view). Behind the moons and the clouds, which are drawn later.
        if (Settings::shaders().mWebStarField)
        {
            osg::ref_ptr<osg::Node> stars = createStarDome(Settings::shaders().mWebStarQuads);
            mStarFieldUpdater = new AtmosphereNightUpdater(mSceneManager->getImageManager());
            stars->addUpdateCallback(mStarFieldUpdater);
            mAtmosphereNightNode->addChild(stars);
        }

        mSun = std::make_unique<Sun>(mEarlyRenderBinRoot, *mSceneManager);
        mSun->setSunglare(mSunglareEnabled);
        mMasser = std::make_unique<Moon>(
            mEarlyRenderBinRoot, *mSceneManager, Fallback::Map::getFloat("Moons_Masser_Size") / 115, Moon::Type_Masser);
        mSecunda = std::make_unique<Moon>(mEarlyRenderBinRoot, *mSceneManager,
            Fallback::Map::getFloat("Moons_Secunda_Size") / 115, Moon::Type_Secunda);

        mCloudNode = new osg::Group;
        mEarlyRenderBinRoot->addChild(mCloudNode);

        mCloudMesh = new osg::PositionAttitudeTransform;
        osg::ref_ptr<osg::Node> cloudMeshChild
            = mSceneManager->getInstance(Settings::models().mSkyclouds.get(), mCloudMesh);
        mCloudUpdater = new CloudUpdater();
        mCloudUpdater->setOpacity(1.f);
        cloudMeshChild->addUpdateCallback(mCloudUpdater);
        mCloudMesh->addChild(cloudMeshChild);

        mNextCloudMesh = new osg::PositionAttitudeTransform;
        osg::ref_ptr<osg::Node> nextCloudMeshChild
            = mSceneManager->getInstance(Settings::models().mSkyclouds.get(), mNextCloudMesh);
        mNextCloudUpdater = new CloudUpdater();
        mNextCloudUpdater->setOpacity(0.f);
        nextCloudMeshChild->addUpdateCallback(mNextCloudUpdater);
        mNextCloudMesh->setNodeMask(0);
        mNextCloudMesh->addChild(nextCloudMeshChild);

        mCloudNode->addChild(mCloudMesh);
        mCloudNode->addChild(mNextCloudMesh);

        ModVertexAlphaVisitor modClouds(ModVertexAlphaVisitor::Clouds);
        mCloudMesh->accept(modClouds);
        mNextCloudMesh->accept(modClouds);

        Shader::ShaderManager::DefineMap defines = {};
        Stereo::shaderStereoDefines(defines);
#ifdef __EMSCRIPTEN__
        // OT3-923: the clouds scroll by their unit 0 TexMat (CloudUpdater), which GLES cannot apply;
        // sky.vert reads it from osg_TextureMatrix0 instead. Identity here for every other pass,
        // the cloud statesets set their own.
        defines["textureMatrixUniforms"] = "0";
        mEarlyRenderBinRoot->getOrCreateStateSet()->addUniform(new osg::Uniform("osg_TextureMatrix0", osg::Matrixf()));
#endif
        auto program = mSceneManager->getShaderManager().getProgram("sky", defines);
        mEarlyRenderBinRoot->getOrCreateStateSet()->addUniform(new osg::Uniform("pass", -1));
        mEarlyRenderBinRoot->getOrCreateStateSet()->addUniform(new osg::Uniform("starLayer", 0.f)); // OT3-2068
#ifdef __EMSCRIPTEN__
        {
            // OT3-1788: sky.frag declares maskMap (the moon circle, read only by the moon pass), so every
            // sky draw's program has it active. Only the moon statesets bound it (MoonUpdater: unit 1),
            // so the clouds, the night atmosphere and the sun sampled whatever unit 1 held: in GL a dead
            // branch, on WebGPU an imageless 0x0 texture counted every frame as missingTextures=12
            // ("textures missing maskMap") in 55 of 64 live sessions, hiding any real miss. A 1x1 white
            // default here (no OVERRIDE: the moon's own unit 1 wins) gives every sky draw a real texture;
            // what is drawn does not change.
            osg::ref_ptr<osg::Image> white = new osg::Image;
            white->allocateImage(1, 1, 1, GL_RGBA, GL_UNSIGNED_BYTE);
            white->setInternalTextureFormat(GL_RGBA);
            std::fill_n(white->data(), 4, static_cast<unsigned char>(255));
            osg::ref_ptr<osg::Texture2D> maskDefault = new osg::Texture2D(white);
            maskDefault->setName("omw-sky-maskmap-default");
            maskDefault->setUnRefImageDataAfterApply(false);
            mEarlyRenderBinRoot->getOrCreateStateSet()->setTextureAttribute(1, maskDefault);
            mEarlyRenderBinRoot->getOrCreateStateSet()->addUniform(new osg::Uniform("maskMap", 1));
            // OT3-3486: and the rest of what sky.frag declares, one program for every pass. A pass reads only
            // its own of these, but a name its state does not answer keeps what an earlier sky draw left in
            // the program, and WebGPU keeps no draw that depends on that order (its bridge,
            // completeKeep): the dome, the stars, the moons and the sun were built anew in every frame and
            // for every camera. The children's own values win.
            osg::StateSet* sky = mEarlyRenderBinRoot->getOrCreateStateSet();
            sky->setTextureAttribute(0, maskDefault);
            sky->addUniform(new osg::Uniform("diffuseMap", 0));
            sky->addUniform(new osg::Uniform("opacity", 1.f));
            sky->addUniform(new osg::Uniform("moonBlend", osg::Vec4f()));
            sky->addUniform(new osg::Uniform("atmosphereFade", osg::Vec4f()));
            sky->addUniform(new osg::Uniform("skyMaterialEmission", osg::Vec4f()));
            sky->addUniform(new osg::Uniform("skyMaterialDiffuse", osg::Vec4f()));
        }
#endif
        mEarlyRenderBinRoot->getOrCreateStateSet()->setAttributeAndModes(
            program, osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE);

        osg::ref_ptr<osg::Depth> depth = new SceneUtil::AutoDepth;
        depth->setWriteMask(false);
#ifdef __EMSCRIPTEN__
        // The sky's child NIF meshes (atmosphere/clouds/sun/moon) carry their own osg::Depth with
        // writeMask=true (from each NIF's ZBufferProperty, via nifloader handleDepthFlags). Without
        // OVERRIDE the child wins, so the camera-relative sky dome writes a near depth into the scene
        // FBO and every opaque terrain/object (drawn later, farther) fails GL_LEQUAL and is discarded
        // — leaving only the flat sky colour. OVERRIDE forces writeMask=false down to the sky meshes.
        mEarlyRenderBinRoot->getOrCreateStateSet()->setAttributeAndModes(
            depth, osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE);
#else
        mEarlyRenderBinRoot->getOrCreateStateSet()->setAttributeAndModes(depth);
#endif
        mEarlyRenderBinRoot->getOrCreateStateSet()->setMode(GL_BLEND, osg::StateAttribute::ON);
        mEarlyRenderBinRoot->getOrCreateStateSet()->setMode(GL_FOG, osg::StateAttribute::OFF);

        mMoonScriptColor = Fallback::Map::getColour("Moons_Script_Color");

        mCreated = true;
    }

    void SkyManager::createRain()
    {
        if (mRainNode)
            return;

        mRainNode = new osg::Group;

        mRainParticleSystem = new NifOsg::ParticleSystem;
        osg::Vec3 rainRange = osg::Vec3(mRainDiameter, mRainDiameter, (mRainMinHeight + mRainMaxHeight) / 2.f);

        mRainParticleSystem->setParticleAlignment(osgParticle::ParticleSystem::FIXED);
        // Vertical placement with some horizontal compression.
        // Z-down alignment is used so that the UV uses Y-down convention
        mRainParticleSystem->setAlignVectors(osg::Vec3f(0.1f, 0, 0), osg::Vec3f(0, 0, -1.f));

        osg::ref_ptr<osg::StateSet> stateset = mRainParticleSystem->getOrCreateStateSet();

        constexpr VFS::Path::NormalizedView raindropImage("textures/tx_raindrop_01.dds");
        osg::ref_ptr<osg::Texture2D> raindropTex
            = new osg::Texture2D(mSceneManager->getImageManager()->getImage(raindropImage));
        raindropTex->setWrap(osg::Texture::WRAP_S, osg::Texture::CLAMP_TO_EDGE);
        raindropTex->setWrap(osg::Texture::WRAP_T, osg::Texture::CLAMP_TO_EDGE);

        stateset->setTextureAttributeAndModes(0, raindropTex);
        stateset->setNestRenderBins(false);
        stateset->setRenderingHint(osg::StateSet::TRANSPARENT_BIN);
        stateset->setMode(GL_CULL_FACE, osg::StateAttribute::OFF);
        stateset->setMode(GL_BLEND, osg::StateAttribute::ON);
        // OT3-2473: a drop is a see-through card, far wider than its streak. On the web the post effects read the whole
        // scene's depth (PostProcessor::cull): in the depth, the cards shaded each other as grey rectangles on the sky.
        osg::ref_ptr<osg::Depth> depth = new SceneUtil::AutoDepth;
        depth->setWriteMask(false);
        stateset->setAttributeAndModes(depth);

        osg::ref_ptr<osg::Material> mat = new osg::Material;
        mat->setAmbient(osg::Material::FRONT_AND_BACK, osg::Vec4f(1, 1, 1, 1));
        mat->setDiffuse(osg::Material::FRONT_AND_BACK, osg::Vec4f(1, 1, 1, 1));
        mat->setColorMode(osg::Material::AMBIENT_AND_DIFFUSE);
        stateset->setAttributeAndModes(mat);

        osgParticle::Particle& particleTemplate = mRainParticleSystem->getDefaultParticleTemplate();
        particleTemplate.setSizeRange(osgParticle::rangef(5.f, 15.f));
        particleTemplate.setAlphaRange(osgParticle::rangef(1.f, 1.f));
        particleTemplate.setLifeTime(1);

        osg::ref_ptr<osgParticle::ModularEmitter> emitter = new osgParticle::ModularEmitter;
        emitter->setParticleSystem(mRainParticleSystem);

        osg::ref_ptr<osgParticle::BoxPlacer> placer = new osgParticle::BoxPlacer;
        placer->setXRange(-rainRange.x() / 2, rainRange.x() / 2);
        placer->setYRange(-rainRange.y() / 2, rainRange.y() / 2);
        placer->setZRange(-rainRange.z() / 2, rainRange.z() / 2);
        emitter->setPlacer(placer);
        mPlacer = placer;

        // FIXME: vanilla engine does not use a particle system to handle rain, it uses a NIF-file with 20 raindrops in
        // it. It spawns the (maxRaindrops-getParticleSystem()->numParticles())*dt/rainEntranceSpeed batches every frame
        // (near 1-2). Since the rain is a regular geometry, it produces water ripples, also in theory it can be removed
        // if collides with something.
        osg::ref_ptr<RainCounter> counter = new RainCounter;
        counter->setNumberOfParticlesPerSecondToCreate(mRainMaxRaindrops / mRainEntranceSpeed * 20);
        emitter->setCounter(counter);
        mCounter = counter;

        osg::ref_ptr<RainShooter> shooter = new RainShooter;
        mRainShooter = shooter;
        emitter->setShooter(shooter);

        osg::ref_ptr<osgParticle::ParticleSystemUpdater> updater = new osgParticle::ParticleSystemUpdater;
        updater->addParticleSystem(mRainParticleSystem);

        osg::ref_ptr<osgParticle::ModularProgram> program = new osgParticle::ModularProgram;
        program->addOperator(new WrapAroundOperator(mCamera, rainRange));
        program->addOperator(new WeatherAlphaOperator(mPrecipitationAlpha, true));
        program->setParticleSystem(mRainParticleSystem);
        mRainNode->addChild(program);

        mRainNode->addChild(emitter);
        const bool lamps = Settings::shaders().mWebRainLamps;
        if (lamps)
        {
            // OT3-1232: the lamps nearest the drops, as every object of the world gets its own.
            osg::ref_ptr<osg::Group> lit = new osg::Group;
            lit->addCullCallback(new SceneUtil::LightListCallback);
            lit->addChild(mRainParticleSystem);
            mRainNode->addChild(lit);
        }
        else
            mRainNode->addChild(mRainParticleSystem);
        mRainNode->addChild(updater);

        // Note: if we ever switch to regular geometry rain, it'll need to use an AlphaFader.
        mRainNode->addCullCallback(mUnderwaterSwitch);
        mRainNode->setNodeMask(Mask_WeatherParticles);

        mRainParticleSystem->setUserValue("simpleLighting", true);
        mRainParticleSystem->setUserValue("particleOcclusion", true);
        if (lamps)
            mRainParticleSystem->setUserValue("rainPointLighting", true);
        mSceneManager->recreateShaders(mRainNode);
        // With shaders of their own, so after recreateShaders: that would put the rain's in their place, OVERRIDE or not.
        createRainSplashes(raindropTex);
        createFarRain();

        mSkyNode->addChild(mRainNode);
        if (mPrecipitationOcclusion)
            mPrecipitationOccluder->enable();
        if (mSplashLight)
            mPrecipitationOccluder->showLand(true);
    }

    void SkyManager::createFarRain()
    {
        // Under a roof there is none, and only the map says where that is.
        if (!Settings::shaders().mWebFarRain || !mPrecipitationOcclusion)
            return;

        // Two rings round the eye, seen from within: before a house at the end of the yard, and before the hill behind it.
        constexpr int sides = 24;
        osg::ref_ptr<osg::Vec3Array> places = new osg::Vec3Array;
        osg::ref_ptr<osg::Vec2Array> uvs = new osg::Vec2Array;
        osg::ref_ptr<osg::DrawElementsUShort> tris = new osg::DrawElementsUShort(osg::PrimitiveSet::TRIANGLES);
        for (const float radius : { 2500.f, sFarRainNear }) // the farther first
        {
            const int first = static_cast<int>(places->size());
            for (int i = 0; i <= sides; ++i)
                for (const float height : { -1.4f, 1.4f })
                {
                    const float round = static_cast<float>(i) / sides, angle = 2.f * osg::PIf * round;
                    places->push_back(osg::Vec3f(std::cos(angle), std::sin(angle), height) * radius);
                    uvs->push_back(osg::Vec2f(round, radius));
                }
            for (int i = 0; i < sides; ++i)
                for (const int v : { 0, 2, 3, 0, 3, 1 })
                    tris->push_back(static_cast<unsigned short>(first + 2 * i + v));
        }

        osg::ref_ptr<osg::Geometry> rings = new osg::Geometry;
        rings->setName("omw-far-rain");
        rings->setUseDisplayList(false);
        rings->setUseVertexBufferObjects(true);
        rings->setVertexArray(places);
        rings->setTexCoordArray(0, uvs, osg::Array::BIND_PER_VERTEX);
        rings->addPrimitiveSet(tris);
        rings->setCullingActive(false);

        osg::StateSet* stateset = rings->getOrCreateStateSet();
        setRainProgram(*stateset, "rainfar");
        mFarRainLook = new osg::Uniform("farRainLook", osg::Vec4f());
        mFarRainFall = new osg::Uniform("farRainFall", osg::Vec2f());
        stateset->addUniform(mFarRainLook);
        stateset->addUniform(mFarRainFall);
        mRainNode->addChild(rings);
    }

    void SkyManager::setRainProgram(osg::StateSet& stateset, const std::string& name)
    {
        Shader::ShaderManager::DefineMap defines = {};
        Stereo::shaderStereoDefines(defines);
        stateset.setAttributeAndModes(mSceneManager->getShaderManager().getProgram(name, defines),
            osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE | osg::StateAttribute::PROTECTED);
        stateset.setNestRenderBins(false);
        stateset.setRenderingHint(osg::StateSet::TRANSPARENT_BIN);
        stateset.setMode(GL_CULL_FACE, osg::StateAttribute::OFF);
        stateset.setAttributeAndModes(new osg::BlendFunc(osg::BlendFunc::SRC_ALPHA, osg::BlendFunc::ONE_MINUS_SRC_ALPHA));
        osg::ref_ptr<osg::Depth> depth = new SceneUtil::AutoDepth;
        depth->setWriteMask(false);
        stateset.setAttributeAndModes(depth);
    }

    void SkyManager::createRainSplashes(osg::Texture2D* picture)
    {
        // Only the map of what lies under the sky says where the ground is.
        const int count = Settings::shaders().mWebRainSplashes;
        if (count <= 0 || !mPrecipitationOcclusion || !mSceneManager->getVFS()->exists(sRainSplashModel))
            return;

        CollectCornersVisitor crown;
        mSceneManager->getInstance(sRainSplashModel)->accept(crown);
        if (crown.mFound.empty())
            return;

        // The same crown over and over, told apart by the third number of its texture coordinates; rainsplash.vert does the rest.
        osg::ref_ptr<osg::Vec3Array> places = new osg::Vec3Array;
        osg::ref_ptr<osg::Vec3Array> uvs = new osg::Vec3Array;
        for (int i = 0; i < count; ++i)
            for (const auto& [place, uv] : crown.mFound)
            {
                places->push_back(place);
                uvs->push_back(osg::Vec3f(uv.x(), uv.y(), static_cast<float>(i)));
            }

        osg::ref_ptr<osg::Geometry> splashes = new osg::Geometry;
        splashes->setName("omw-rain-splashes");
        splashes->setUseDisplayList(false);
        splashes->setUseVertexBufferObjects(true);
        splashes->setVertexArray(places);
        splashes->setTexCoordArray(0, uvs, osg::Array::BIND_PER_VERTEX);
        splashes->addPrimitiveSet(new osg::DrawArrays(osg::PrimitiveSet::TRIANGLES, 0, static_cast<int>(places->size())));
        splashes->setCullingActive(false); // they lie elsewhere than their vertices say

        osg::StateSet* stateset = splashes->getOrCreateStateSet();
        setRainProgram(*stateset, "rainsplash");
        stateset->setTextureAttributeAndModes(0, picture);
        stateset->addUniform(new osg::Uniform("diffuseMap", 0));
        mSplashLight = new osg::Uniform("splashLight", osg::Vec3f());
        mSplashAlpha = new osg::Uniform("splashAlpha", 0.f);
        mSplashWater = new osg::Uniform("splashWater", mWaterHeight);
        stateset->addUniform(mSplashLight);
        stateset->addUniform(mSplashAlpha);
        stateset->addUniform(mSplashWater);
        mRainNode->addChild(splashes);
    }

    void SkyManager::createStormGrit(const osgParticle::ParticleSystem& flakes)
    {
        // The game's own flake: its picture hangs on one of the nodes above its particles.
        osg::ref_ptr<osg::Texture2D> picture;
        for (const osg::Node* node = &flakes; node && node != mParticleNode.get() && !picture;
             node = node->getNumParents() ? node->getParent(0) : nullptr)
            if (const osg::StateSet* state = node->getStateSet())
                picture = const_cast<osg::Texture2D*>(
                    dynamic_cast<const osg::Texture2D*>(state->getTextureAttribute(0, osg::StateAttribute::TEXTURE)));
        if (!picture)
            return;

        osg::ref_ptr<NifOsg::ParticleSystem> grit = new NifOsg::ParticleSystem;
        grit->setParticleAlignment(osgParticle::ParticleSystem::FIXED);
        grit->setAlignVectors(osg::Vec3f(StormGrit::kWide, 0.f, 0.f), osg::Vec3f(0.f, StormGrit::kLong, 0.f));

        grit->setFacesUp(Settings::shaders().mWebEvenLight); // as the flakes (nifloader.cpp)

        // As the rain's (createRain): the same shader.
        osg::ref_ptr<osg::StateSet> stateset = grit->getOrCreateStateSet();
        stateset->setTextureAttributeAndModes(0, picture);
        stateset->setNestRenderBins(false);
        stateset->setRenderingHint(osg::StateSet::TRANSPARENT_BIN);
        stateset->setMode(GL_CULL_FACE, osg::StateAttribute::OFF);
        stateset->setMode(GL_BLEND, osg::StateAttribute::ON);
        osg::ref_ptr<osg::Depth> depth = new SceneUtil::AutoDepth;
        depth->setWriteMask(false);
        stateset->setAttributeAndModes(depth);
        osg::ref_ptr<osg::Material> mat = new osg::Material;
        mat->setAmbient(osg::Material::FRONT_AND_BACK, osg::Vec4f(1, 1, 1, 1));
        mat->setDiffuse(osg::Material::FRONT_AND_BACK, osg::Vec4f(1, 1, 1, 1));
        mat->setColorMode(osg::Material::AMBIENT_AND_DIFFUSE);
        stateset->setAttributeAndModes(mat);

        // All of it from the start and for good: what leaves the box on one side comes in on the other.
        std::minstd_rand rng(1291);
        const auto roll = [&](float from, float to) { return std::uniform_real_distribution<float>(from, to)(rng); };
        osgParticle::Particle& one = grit->getDefaultParticleTemplate();
        one.setLifeTime(1e6);
        one.setAlphaRange(osgParticle::rangef(0.f, 0.f));
        for (int i = 0; i < Settings::shaders().mWebStormGrit; ++i)
        {
            const float size = roll(0.6f, 1.4f);
            one.setSizeRange(osgParticle::rangef(size, size));
            one.setPosition(osg::Vec3f(roll(-0.5f, 0.5f) * StormGrit::kBox[0], roll(-0.5f, 0.5f) * StormGrit::kBox[1],
                roll(-0.5f, 0.5f) * StormGrit::kBox[2]));
            one.setVelocity(osg::Vec3f(roll(-40.f, 40.f), StormGrit::kSpeed * roll(0.75f, 1.25f), roll(-60.f, 20.f)));
            grit->createParticle(&one);
        }

        osg::ref_ptr<osgParticle::ModularProgram> program = new osgParticle::ModularProgram;
        program->addOperator(new WrapAroundOperator(
            mCamera, osg::Vec3(StormGrit::kBox[0], StormGrit::kBox[1], StormGrit::kBox[2])));
        program->addOperator(new StormGritOperator(mPrecipitationAlpha));
        program->setParticleSystem(grit);
        osg::ref_ptr<osgParticle::ParticleSystemUpdater> updater = new osgParticle::ParticleSystemUpdater;
        updater->addParticleSystem(grit);

        grit->setUserValue("simpleLighting", true);
        grit->setUserValue("particleOcclusion", true);
        mStormGrit = new osg::Group;
        mStormGrit->addChild(program);
        mStormGrit->addChild(grit);
        mStormGrit->addChild(updater);
        mParticleNode->addChild(mStormGrit);
    }

    void SkyManager::destroyRain()
    {
        if (!mRainNode)
            return;

        mSkyNode->removeChild(mRainNode);
        mRainNode = nullptr;
        mPlacer = nullptr;
        mCounter = nullptr;
        mRainParticleSystem = nullptr;
        mRainShooter = nullptr;
        mSplashLight = nullptr;
        mSplashAlpha = nullptr;
        mSplashWater = nullptr;
        mFarRainLook = nullptr;
        mFarRainFall = nullptr;
        mPrecipitationOccluder->disable();
    }

    SkyManager::~SkyManager()
    {
        if (mSkyRootNode)
        {
            mSkyRootNode->getParent(0)->removeChild(mSkyRootNode);
            mSkyRootNode = nullptr;
        }
    }

    int SkyManager::getMasserPhase() const
    {
        if (!mCreated)
            return 0;
        return mMasser->getPhaseInt();
    }

    int SkyManager::getSecundaPhase() const
    {
        if (!mCreated)
            return 0;
        return mSecunda->getPhaseInt();
    }

    bool SkyManager::isEnabled()
    {
        return mEnabled;
    }

    bool SkyManager::hasRain() const
    {
        return mRainNode != nullptr;
    }

    bool SkyManager::getRainRipplesEnabled() const
    {
        if (!mEnabled)
            return false;

        if (hasRain())
            return mRainRipplesEnabled;

        if (mParticleNode && mCurrentParticleEffect == Settings::models().mWeathersnow.get())
            return mSnowRipplesEnabled;

        return false;
    }

    float SkyManager::getPrecipitationAlpha() const
    {
        return mPrecipitationAlpha;
    }

    void SkyManager::update(float duration)
    {
        if (!mEnabled)
            return;

#ifdef OMW_TEST_HOOKS
        // OT3-1193: a hold begins with a new rain, and no drop of the old one.
        static int sStillRun = 0;
        if (const auto& still = SceneUtil::TestStill::clock(); still.held() && sStillRun != still.run())
        {
            sStillRun = still.run();
            if (mRainNode)
            {
                destroyRain();
                createRain();
                updateRainParameters();
            }
        }
#endif

        switchUnderwaterRain();

        if (mIsStorm && mParticleNode)
        {
            osg::Quat quat;
            quat.makeRotate(MWWorld::Weather::defaultDirection(), mStormParticleDirection);
            // Morrowind deliberately rotates the blizzard mesh, so so should we.
            if (mCurrentParticleEffect == Settings::models().mWeatherblizzard.get())
                quat.makeRotate(osg::Vec3f(-1, 0, 0), mStormParticleDirection);
            mParticleNode->setAttitude(quat);
        }

        const MWWorld::DateTimeManager& timeManager = *MWBase::Environment::get().getWorld()->getTimeManager();

        // UV Scroll the clouds
        float cloudDelta = duration * mCloudSpeed / 400.f;
        if (mTimescaleClouds)
            cloudDelta *= timeManager.getGameTimeScale() / 60.f;

        mCloudAnimationTimer += cloudDelta;
        if (mCloudAnimationTimer >= 4.f)
            mCloudAnimationTimer -= 4.f;
#ifdef OMW_TEST_HOOKS
        if (SceneUtil::TestStill::clock().held()) // OT3-1193
            mCloudAnimationTimer = SceneUtil::TestStill::kCloudTimer;
#endif

        mNextCloudUpdater->setTextureCoord(mCloudAnimationTimer);
        mCloudUpdater->setTextureCoord(mCloudAnimationTimer);

        // morrowind rotates each cloud mesh independently
        osg::Quat rotation;
        rotation.makeRotate(MWWorld::Weather::defaultDirection(), mStormDirection);
        mCloudMesh->setAttitude(rotation);

        if (mNextCloudMesh->getNodeMask())
        {
            rotation.makeRotate(MWWorld::Weather::defaultDirection(), mNextStormDirection);
            mNextCloudMesh->setAttitude(rotation);
        }

        if (mAtmosphereNightNode->getNodeMask() != 0)
        {
            // morrowind rotates the stars counter-clockwise (from player pov) by 360 degrees every 4 days
            // OT3-1096: on the sky's clock like sun and moons, not the character's: a rest would turn them for one player only.
            const MWWorld::TimeStamp time = timeManager.getSkyTimeStamp();
            const double rollAngle = (time.getDay() * 24.0 + time.getHour()) * osg::DegreesToRadians(-360.0) / 96.0;
            mAtmosphereNightNode->setAttitude(osg::Quat(rollAngle, osg::Vec3f(0, 0, 1)));
        }
        if (mFarRainFall)
        {
            // The way of the drops (updateRainParameters). Added up here: their speed goes with the wind, and time by speed would jump. It
            // starts anew where both rings of rainfar.frag repeat: after 512 rows of 108 and of 300 units.
            const float angle = LowWind::rainAngle(mWindSpeed);
            mFarRainFallen = std::fmod(mFarRainFallen + duration * mRainSpeed / std::cos(angle), 2700.f * 512.f);
            mFarRainFall->set(osg::Vec2f(mFarRainFallen, std::sin(angle) * std::cos(angle)));
        }
        mPrecipitationOccluder->update(duration);
    }

    void SkyManager::setEnabled(bool enabled)
    {
        if (enabled && !mCreated)
            create();

        const osg::Node::NodeMask mask = enabled ? Mask_Sky : 0u;

        mEarlyRenderBinRoot->setNodeMask(mask);
        mSkyNode->setNodeMask(mask);

        if (!enabled && mParticleNode && mParticleEffect)
        {
            mCurrentParticleEffect.clear();
            mDirtyParticlesEffect = true;
        }

        if (!enabled)
            mPrecipitationOccluder->pause();

        mEnabled = enabled;
    }

    void SkyManager::setMoonColour(bool red)
    {
        if (!mCreated)
            return;
        mSecunda->setColor(red ? mMoonScriptColor : osg::Vec4f(1, 1, 1, 1));
    }

    void SkyManager::updateRainParameters()
    {
        if (mRainShooter)
        {
            float angle = LowWind::rainAngle(mWindSpeed);
            mRainShooter->setVelocity(osg::Vec3f(0, mRainSpeed * std::sin(angle), -mRainSpeed / std::cos(angle)));
            mRainShooter->setAngle(angle);

            osg::Vec3 rainRange = osg::Vec3(mRainDiameter, mRainDiameter, (mRainMinHeight + mRainMaxHeight) / 2.f);

            mPlacer->setXRange(-rainRange.x() / 2, rainRange.x() / 2);
            mPlacer->setYRange(-rainRange.y() / 2, rainRange.y() / 2);
            mPlacer->setZRange(-rainRange.z() / 2, rainRange.z() / 2);

            mCounter->setNumberOfParticlesPerSecondToCreate(mRainMaxRaindrops / mRainEntranceSpeed * 20);
            if (mFarRainFall)
            {
                rainRange.x() = std::max(rainRange.x(), 2.f * sFarRainNear + 100.f); // the map has to reach the first ring
                rainRange.y() = std::max(rainRange.y(), 2.f * sFarRainNear + 100.f);
            }
            mPrecipitationOccluder->updateRange(rainRange);
        }
    }

    void SkyManager::switchUnderwaterRain()
    {
        if (!mRainParticleSystem)
            return;

        bool freeze = mUnderwaterSwitch->isUnderwater();
        mRainParticleSystem->setFrozen(freeze);
    }

    SkyManager::CloudLayers SkyManager::getCloudLayers() const
    {
        if (!mCreated)
            return {};
        return { mCloudUpdater->getTexture().get(), mNextCloudUpdater->getTexture().get(), mCloudBlendFactor, mCloudAnimationTimer };
    }

    void SkyManager::setWeather(const WeatherResult& weather)
    {
        if (!mCreated)
            return;

        mRainEntranceSpeed = weather.mRainEntranceSpeed;
        mRainMaxRaindrops = weather.mRainMaxRaindrops;
        mRainDiameter = weather.mRainDiameter;
        mRainMinHeight = weather.mRainMinHeight;
        mRainMaxHeight = weather.mRainMaxHeight;
        mRainSpeed = weather.mRainSpeed;
        mWindSpeed = weather.mWindSpeed;
        mBaseWindSpeed = weather.mBaseWindSpeed;

        if (mRainEffect != weather.mRainEffect)
        {
            mRainEffect = weather.mRainEffect;
            if (!mRainEffect.empty())
            {
                createRain();
            }
            else
            {
                destroyRain();
            }
        }

        updateRainParameters();

        mIsStorm = weather.mIsStorm;

        if (mIsStorm)
            mStormDirection = weather.mStormDirection;

        if (mDirtyParticlesEffect || (mCurrentParticleEffect != weather.mParticleEffect))
        {
            mDirtyParticlesEffect = false;
            mCurrentParticleEffect = weather.mParticleEffect;

            // cleanup old particles
            mAshGlow.clear();
            if (mStormGrit)
            {
                mParticleNode->removeChild(mStormGrit);
                mStormGrit = nullptr;
            }
            if (mParticleEffect)
            {
                mParticleNode->removeChild(mParticleEffect);
                mParticleEffect = nullptr;
            }

            if (mCurrentParticleEffect.empty())
            {
                if (mParticleNode)
                {
                    mSkyNode->removeChild(mParticleNode);
                    mParticleNode = nullptr;
                }
                if (mRainEffect.empty())
                {
                    mPrecipitationOccluder->disable();
                }
            }
            else
            {
                if (!mParticleNode)
                {
                    mParticleNode = new osg::PositionAttitudeTransform;
                    mParticleNode->addCullCallback(mUnderwaterSwitch);
                    mParticleNode->setNodeMask(Mask_WeatherParticles);
                    mSkyNode->addChild(mParticleNode);
                }

                mParticleEffect = mSceneManager->getInstance(mCurrentParticleEffect, mParticleNode);

                SceneUtil::AssignControllerSourcesVisitor assignVisitor(std::make_shared<SceneUtil::FrameTimeSource>());
                mParticleEffect->accept(assignVisitor);

                SetupVisitor alphaFaderSetupVisitor(mPrecipitationAlpha);
                mParticleEffect->accept(alphaFaderSetupVisitor);

                SceneUtil::FindByClassVisitor findPSVisitor("ParticleSystem");
                mParticleEffect->accept(findPSVisitor);

                const osg::Vec3 defaultWrapRange = osg::Vec3(1024, 1024, 800);
                const bool occlusionEnabledForEffect
                    = !mRainEffect.empty() || mCurrentParticleEffect == Settings::models().mWeathersnow.get();
                // OT3-1305: of a storm the flakes stay out from under roofs, not the puffs: a cloud of dust drifts in
                // under a roof, and cut by its edge it would show a straight line.
                const bool storm = mCurrentParticleEffect == Settings::models().mWeatherashcloud.get()
                    || mCurrentParticleEffect == Settings::models().mWeatherblightcloud.get()
                    || mCurrentParticleEffect == Settings::models().mWeatherblizzard.get();

                for (unsigned int i = 0; i < findPSVisitor.mFoundNodes.size(); ++i)
                {
                    osgParticle::ParticleSystem* ps
                        = static_cast<osgParticle::ParticleSystem*>(findPSVisitor.mFoundNodes[i]);

                    // OT3-1195 is for flames: flakes and dust stay as they are.
                    if (auto* nifSystem = dynamic_cast<NifOsg::ParticleSystem*>(ps))
                        nifSystem->setLeastPixels(0.f);

                    osg::ref_ptr<osgParticle::ModularProgram> program = new osgParticle::ModularProgram;
                    if (occlusionEnabledForEffect)
                        program->addOperator(new WrapAroundOperator(mCamera, defaultWrapRange));
                    else if (Settings::game().mWebBlizzardAnchor
                        && mCurrentParticleEffect == Settings::models().mWeatherblizzard.get())
                        program->addOperator(new StormAnchorOperator(mCamera, mParticleNode));
                    program->addOperator(new WeatherAlphaOperator(mPrecipitationAlpha, false));
                    if (Settings::game().mWebAshStream && storm
                        && mCurrentParticleEffect != Settings::models().mWeatherblizzard.get())
                        program->addOperator(new StormStreamOperator(mCamera));
                    program->setParticleSystem(ps);
                    mParticleNode->addChild(program);

                    for (int particleIndex = 0; particleIndex < ps->numParticles(); ++particleIndex)
                    {
                        ps->getParticle(particleIndex)
                            ->setAlphaRange(osgParticle::rangef(mPrecipitationAlpha, mPrecipitationAlpha));
                        ps->getParticle(particleIndex)->update(0, true);
                    }

                    ps->setUserValue("simpleLighting", true);

                    if (occlusionEnabledForEffect
                        || (storm && ps->getDefaultParticleTemplate().getSizeRange().maximum < sStormFlakeSize))
                        ps->setUserValue("particleOcclusion", true);

                    // OT3-1260 (SP3): a storm's puffs (400-500 units: ash, blight, blizzard) fly
                    // through the eye, and the soft effect the loader gave them faded them only into
                    // the ground and walls: a puff kept full alpha until the near plane cut it, so it
                    // filled the screen and vanished in one frame. The near-eye fade (particleFade,
                    // soft.glsl quickstep(distance / softFalloffDepth)) fades it over its last 450
                    // units instead. Only systems the loader made soft (the @softParticles define is
                    // theirs); on the instance's own stateset (a copy), before recreateShaders.
                    bool soft = false;
                    if (Settings::shaders().mWeatherParticleEyeFade
                        && ps->getUserValue(Misc::OsgUserValues::sXSoftEffect, soft) && soft)
                    {
                        if (const osg::StateSet* shared = ps->getStateSet())
                            ps->setStateSet(new osg::StateSet(*shared, osg::CopyOp::SHALLOW_COPY));
                        const float size = ps->getDefaultParticleTemplate().getSizeRange().maximum;
                        // OT3-2838: by the distance alone, and over half a puff's size: 200 units for ash, 2 for its flakes.
                        // By the angle too, some three quarters of the dust were gone, and in two directions nearly all.
                        const bool full = Settings::shaders().mWebFullDust;
                        SceneUtil::setupSoftEffect(*ps,
                            { .mSize = size,
                                .mFalloffDepth = full ? 0.5f * size : sWeatherEyeFadeDepth,
                                .mFalloff = true,
                                .mByAngle = !full });
                    }
                }

                if (Settings::shaders().mWebStormGrit > 0 && storm
                    && mCurrentParticleEffect != Settings::models().mWeatherblizzard.get())
                    for (osg::Node* node : findPSVisitor.mFoundNodes)
                    {
                        const auto& flakes = static_cast<const osgParticle::ParticleSystem&>(*node);
                        if (flakes.getDefaultParticleTemplate().getSizeRange().maximum >= sStormFlakeSize)
                            continue;
                        createStormGrit(flakes);
                        break;
                    }

                mSceneManager->recreateShaders(mParticleNode);

                if (Settings::shaders().mWebAshNight
                    && mCurrentParticleEffect == Settings::models().mWeatherashcloud.get())
                {
                    CollectGlowVisitor visitor(mAshGlow);
                    mParticleEffect->accept(visitor);
                }

                if (mPrecipitationOcclusion && (occlusionEnabledForEffect || storm))
                {
                    mPrecipitationOccluder->enable();
                    // Ash starts 1,013 units upwind, a blizzard 2,560, and neither is wrapped. Beyond the map (1,024 units, 1,050
                    // with its rim) both renderers read its edge, WebGL2 and WebGPU having no border: a flake out there that is lower
                    // than a house or a tree on the edge is left out, so a strip behind it may have none.
                    mPrecipitationOccluder->updateRange(storm ? osg::Vec3(2048, 2048, 800) : defaultWrapRange);
                }
                else if (mRainEffect.empty())
                    mPrecipitationOccluder->disable(); // into weather of a mod's own
            }
        }

        for (const auto& [uniform, glow] : mAshGlow)
        {
            const osg::Vec4f now = osg::componentMultiply(glow, weather.mShareOfDay);
            osg::Vec4f before;
            if (!uniform->get(before) || before != now)
                uniform->set(now);
        }

        const auto loadClouds = [&](const std::string& name) {
            const VFS::Path::Normalized texture
                = Misc::ResourceHelpers::correctTexturePath(VFS::Path::toNormalized(name), *mSceneManager->getVFS());

            osg::ref_ptr<osg::Texture2D> cloudTex
                = new osg::Texture2D(mSceneManager->getImageManager()->getImage(texture));
            cloudTex->setWrap(osg::Texture::WRAP_S, osg::Texture::REPEAT);
            cloudTex->setWrap(osg::Texture::WRAP_T, osg::Texture::REPEAT);
            // OT3-1292: the game's anisotropic filter, as on every other picture; without it clouds near the horizon blur.
            mSceneManager->applyFilterSettings(cloudTex);
            return cloudTex;
        };

        if (mClouds != weather.mCloudTexture)
        {
            mClouds = weather.mCloudTexture;

            // OT3-2654: a change of weather that ends goes on with the picture it faded in: read, uploaded and given its
            // mips once, not a second time in the frame the change ends.
            const bool fadedIn = mClouds == mNextClouds && mNextCloudUpdater->getTexture() != nullptr;
            mCloudUpdater->setTexture(fadedIn ? mNextCloudUpdater->getTexture() : loadClouds(mClouds));
        }

        if (mStormDirection != weather.mStormDirection)
            mStormDirection = weather.mStormDirection;

        if (mNextStormDirection != weather.mNextStormDirection)
            mNextStormDirection = weather.mNextStormDirection;

        if (mNextClouds != weather.mNextCloudTexture)
        {
            mNextClouds = weather.mNextCloudTexture;

            if (!mNextClouds.empty())
            {
                mNextCloudUpdater->setTexture(loadClouds(mNextClouds));
                mNextStormDirection = weather.mStormDirection;
            }
        }

        if (mCloudBlendFactor != weather.mCloudBlendFactor)
        {
            mCloudBlendFactor = std::clamp(weather.mCloudBlendFactor, 0.f, 1.f);

            mCloudUpdater->setOpacity(1.f - mCloudBlendFactor);
            mNextCloudUpdater->setOpacity(mCloudBlendFactor);
            mNextCloudMesh->setNodeMask(mCloudBlendFactor > 0.f ? ~0u : 0);
        }

        if (mCloudColour != weather.mFogColor)
        {
            osg::Vec4f clr(weather.mFogColor);
            clr += osg::Vec4f(0.13f, 0.13f, 0.13f, 0.f);

            mCloudUpdater->setEmissionColor(clr);
            mNextCloudUpdater->setEmissionColor(clr);

            mCloudColour = weather.mFogColor;
        }

        if (mSkyColour != weather.mSkyColor)
        {
            mSkyColour = weather.mSkyColor;

            mAtmosphereUpdater->setEmissionColor(mSkyColour);
            mMasser->setAtmosphereColor(mSkyColour);
            mSecunda->setAtmosphereColor(mSkyColour);
        }

        if (mFogColour != weather.mFogColor)
        {
            mFogColour = weather.mFogColor;
        }

        mCloudSpeed = weather.mCloudSpeed;

        mMasser->adjustTransparency(weather.mGlareView);
        mSecunda->adjustTransparency(weather.mGlareView);

        mSun->setColor(weather.mSunDiscColor);
        mSun->adjustTransparency(weather.mGlareView * weather.mSunDiscColor.a());

        float nextStarsOpacity = weather.mNightFade * weather.mGlareView;

        if (weather.mNight && mStarsOpacity != nextStarsOpacity)
        {
            mStarsOpacity = nextStarsOpacity;

            mAtmosphereNightUpdater->setFade(mStarsOpacity);
            if (mStarFieldUpdater)
                mStarFieldUpdater->setFade(mStarsOpacity);
        }

        mAtmosphereNightNode->setNodeMask(weather.mNight ? ~0u : 0);
        mPrecipitationAlpha = weather.mPrecipitationAlpha;

        if (mSplashLight)
        {
            osg::Vec3f light;
            for (int i = 0; i < 3; ++i) // what falls on it from the sky, and half the sun's: no side of a drop faces it
                light[i] = std::min(1.f, weather.mAmbientColor[i] + 0.5f * weather.mSunColor[i]);
            mSplashLight->set(light);
            mSplashAlpha->set(mPrecipitationAlpha);
        }
        if (mFarRainLook)
        {
            // As strong as the rain has drops: 450 in Rain, 650 in a Thunderstorm.
            const float strength = 0.5f * mPrecipitationAlpha * std::clamp(mRainMaxRaindrops / 450.f, 0.f, 1.5f);
            mFarRainLook->set(osg::Vec4f(weather.mFogColor.r(), weather.mFogColor.g(), weather.mFogColor.b(), strength));
        }
    }

    float SkyManager::getBaseWindSpeed() const
    {
        if (!mCreated)
            return 0.f;

        return mBaseWindSpeed;
    }

    osg::Vec2f SkyManager::getLowWind() const
    {
        if (!mCreated || !mEnabled)
            return osg::Vec2f();
        const osg::Vec3f rain = mRainShooter ? mRainShooter->getVelocity() : osg::Vec3f();
        const LowWind::Way wind = LowWind::of(mRainShooter.valid(), { rain.x(), rain.y() },
            { mStormParticleDirection.x(), mStormParticleDirection.y() }, mBaseWindSpeed);
        return osg::Vec2f(wind.mX, wind.mY);
    }

    void SkyManager::setSunglare(bool enabled)
    {
        mSunglareEnabled = enabled;

        if (mSun)
            mSun->setSunglare(mSunglareEnabled);
    }

    void SkyManager::sunEnable()
    {
        if (!mCreated)
            return;

        mSun->setVisible(true);
    }

    void SkyManager::sunDisable()
    {
        if (!mCreated)
            return;

        mSun->setVisible(false);
    }

    void SkyManager::setStormParticleDirection(const osg::Vec3f& direction)
    {
        mStormParticleDirection = direction;
    }

    void SkyManager::setSunDirection(const osg::Vec3f& direction)
    {
        if (!mCreated)
            return;

        mSun->setDirection(direction);
    }

    void SkyManager::setMasserState(const MoonState& state)
    {
        if (!mCreated)
            return;

        mMasser->setState(state);
    }

    void SkyManager::setSecundaState(const MoonState& state)
    {
        if (!mCreated)
            return;

        mSecunda->setState(state);
    }

    void SkyManager::setGlareTimeOfDayFade(float val)
    {
        mSun->setGlareTimeOfDayFade(val);
    }

    void SkyManager::setWaterHeight(float height)
    {
        mUnderwaterSwitch->setWaterLevel(height);
        mWaterHeight = height;
        if (mSplashWater)
            mSplashWater->set(height);
    }

    void SkyManager::listAssetsToPreload(
        std::vector<VFS::Path::Normalized>& models, std::vector<VFS::Path::Normalized>& textures)
    {
        models.push_back(Settings::models().mSkyatmosphere);
        if (mSceneManager->getVFS()->exists(Settings::models().mSkynight02.get()))
            models.push_back(Settings::models().mSkynight02);
        models.push_back(Settings::models().mSkynight01);
        models.push_back(Settings::models().mSkyclouds);

        models.push_back(Settings::models().mWeatherashcloud);
        models.push_back(Settings::models().mWeatherblightcloud);
        models.push_back(Settings::models().mWeathersnow);
        models.push_back(Settings::models().mWeatherblizzard);
        if (Settings::shaders().mWebRainSplashes > 0 && mSceneManager->getVFS()->exists(sRainSplashModel))
            models.emplace_back(sRainSplashModel);

        textures.emplace_back("textures/tx_mooncircle_full_s.dds");
        textures.emplace_back("textures/tx_mooncircle_full_m.dds");

        textures.emplace_back("textures/tx_masser_new.dds");
        textures.emplace_back("textures/tx_masser_one_wax.dds");
        textures.emplace_back("textures/tx_masser_half_wax.dds");
        textures.emplace_back("textures/tx_masser_three_wax.dds");
        textures.emplace_back("textures/tx_masser_one_wan.dds");
        textures.emplace_back("textures/tx_masser_half_wan.dds");
        textures.emplace_back("textures/tx_masser_three_wan.dds");
        textures.emplace_back("textures/tx_masser_full.dds");

        textures.emplace_back("textures/tx_secunda_new.dds");
        textures.emplace_back("textures/tx_secunda_one_wax.dds");
        textures.emplace_back("textures/tx_secunda_half_wax.dds");
        textures.emplace_back("textures/tx_secunda_three_wax.dds");
        textures.emplace_back("textures/tx_secunda_one_wan.dds");
        textures.emplace_back("textures/tx_secunda_half_wan.dds");
        textures.emplace_back("textures/tx_secunda_three_wan.dds");
        textures.emplace_back("textures/tx_secunda_full.dds");

        textures.emplace_back("textures/tx_sun_05.dds");
        textures.emplace_back("textures/tx_sun_flash_grey_05.dds");

        textures.emplace_back("textures/tx_raindrop_01.dds");
    }

    void SkyManager::setWaterEnabled(bool enabled)
    {
        mUnderwaterSwitch->setEnabled(enabled);
    }
}
