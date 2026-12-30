// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#include "water.hpp"

#include <sstream>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

#include <osg/ClipNode>
#include <osg/Depth>
#include <osg/Fog>
#include <osg/FrontFace>
#include <osg/Geometry>
#include <osg/Group>
#include <osg/Material>
#include <osg/PositionAttitudeTransform>
#include <osg/ViewportIndexed>

#include <osgUtil/CullVisitor>
#include <osgUtil/IncrementalCompileOperation>

#include <components/resource/imagemanager.hpp>
#include <components/resource/resourcesystem.hpp>
#include <components/resource/scenemanager.hpp>

#include <components/sceneutil/depth.hpp>
#include <components/sceneutil/pbrlite.hpp>
#include <components/sceneutil/rtt.hpp>
#include <components/sceneutil/shadow.hpp>
#include <components/sceneutil/lightmanager.hpp>
#include <components/sceneutil/waterlamps.hpp>
#include <components/sceneutil/waterutil.hpp>
#include <components/settings/values.hpp>

#include <components/misc/constants.hpp>
#include <components/stereo/stereomanager.hpp>

#include <components/nifosg/controller.hpp>

#include <components/shader/shadermanager.hpp>

#include <components/terrain/heightcull.hpp>

#include <components/esm3/loadcell.hpp>

#include <components/fallback/fallback.hpp>

#include <components/settings/values.hpp>

#include "../mwmechanics/actorutil.hpp"
#include "../mwworld/cellstore.hpp"
#include "../mwworld/refdata.hpp"

#include "renderbin.hpp"
#include "ripples.hpp"
#include "ripplesimulation.hpp"
#include "util.hpp"
#include "vismask.hpp"
#include "waterlook.hpp"
#include "webrtcaps.hpp"

namespace MWRender
{

    // --------------------------------------------------------------------------------------------------------------------------------

#ifdef __EMSCRIPTEN__
    /// OT3-1014: the plane desktop's ClipCullNode clips at, as the web scene shaders' `clipPlane`.
    /// FlipCallback places ClipCullNode's ClipNode plane (normal, 0) under translate(-d * normal),
    /// the flip scale(1, 1, -1) when the eye is on the plane's positive side, and the clipFudge
    /// translate (applied in that order to a point of the node's frame), so in the scene's frame
    /// it keeps the points where dot(Sn, p) + d * dot(Sn, n) - clipFudge >= 0 (Sn: the normal,
    /// flipped in z when flipped; S is its own inverse). The web shaders (@useGLES, objects.vert
    /// etc.) compute passClipDist on osg_ViewMatrixInverse * viewPos, i.e. a scene point times the
    /// RTT camera's own (RELATIVE_RF) view matrix, so the plane is carried into that frame
    /// (identity for the refraction at the default refraction scale of 1; for the reflection the
    /// mirror scale(1, 1, -1) * translate(0, 0, 2 * waterLevel), OT3-1016).
    static osg::Vec4f webShaderClipPlane(
        const osg::Plane& cullPlane, bool flipped, double clipFudge, const osg::Matrixd& cameraView)
    {
        const osg::Vec3d n = cullPlane.getNormal();
        const osg::Vec3d sn = flipped ? osg::Vec3d(n.x(), n.y(), -n.z()) : n;
        osg::Plane plane(sn, cullPlane[3] * (sn * n) - clipFudge);
        plane.transform(cameraView);
        return osg::Vec4f(static_cast<float>(plane[0]), static_cast<float>(plane[1]),
            static_cast<float>(plane[2]), static_cast<float>(plane[3]));
    }
#endif

    /// @brief Allows to cull and clip meshes that are below a plane. Useful for reflection & refraction camera effects.
    /// Also handles flipping of the plane when the eye point goes below it.
    /// To use, simply create the scene as subgraph of this node, then do setPlane(const osg::Plane& plane);
    class ClipCullNode : public osg::Group
    {
        class PlaneCullCallback : public SceneUtil::NodeCallback<PlaneCullCallback, osg::Node*, osgUtil::CullVisitor*>
        {
        public:
            /// @param cullPlane The culling plane (in world space).
            /// @param maxDistance Cull what is farther than this in front of the eye (0 = no limit).
            /// @param distancePerHeight OT3-1529: with a limit, how much further for each unit the eye is on the side
            /// the plane culls; no limit from the other side (0 = the limit alone, from either side).
            /// @param hiddenMask Node masks left out while the eye is on the side the plane culls (0 = none).
            PlaneCullCallback(const osg::Plane* cullPlane, const float* maxDistance, const float* distancePerHeight,
                const unsigned int* hiddenMask)
                : mCullPlane(cullPlane)
                , mMaxDistance(maxDistance)
                , mDistancePerHeight(distancePerHeight)
                , mHiddenMask(hiddenMask)
            {
            }

            void operator()(osg::Node* node, osgUtil::CullVisitor* cv)
            {
                osg::Polytope::PlaneList origPlaneList
                    = cv->getProjectionCullingStack().back().getFrustum().getPlaneList();

                osg::Plane plane = *mCullPlane;
                plane.transform(*cv->getCurrentRenderStage()->getInitialViewMatrix());

                osg::Vec3d eyePoint = cv->getEyePoint();
                if (mCullPlane->intersect(osg::BoundingSphere(osg::Vec3d(0, 0, eyePoint.z()), 0)) > 0)
                    plane.flip();

                cv->getProjectionCullingStack().back().getFrustum().add(plane);
                const float maxDistance = WaterLook::waterPictureDistance(
                    *mMaxDistance, *mDistancePerHeight, static_cast<float>(-mCullPlane->distance(eyePoint)));
                if (maxDistance > 0.f) // in eye space; the sky takes only the frustum's own planes
                    cv->getProjectionCullingStack().back().getFrustum().add(osg::Plane(0.0, 0.0, 1.0, maxDistance));

                const auto traversalMask = cv->getTraversalMask();
                if (*mHiddenMask != 0 && mCullPlane->distance(eyePoint) < 0)
                    cv->setTraversalMask(traversalMask & ~*mHiddenMask);
                traverse(node, cv);
                cv->setTraversalMask(traversalMask);

                // undo
                cv->getProjectionCullingStack().back().getFrustum().set(origPlaneList);
            }

        private:
            const osg::Plane* mCullPlane;
            const float* mMaxDistance;
            const float* mDistancePerHeight;
            const unsigned int* mHiddenMask;
        };

        class FlipCallback : public SceneUtil::NodeCallback<FlipCallback, osg::Node*, osgUtil::CullVisitor*>
        {
        public:
            FlipCallback(const osg::Plane* cullPlane, const bool* publishWebClip)
                : mCullPlane(cullPlane)
                , mPublishWebClip(publishWebClip)
            {
            }

            void operator()(osg::Node* node, osgUtil::CullVisitor* cv)
            {
                osg::Vec3d eyePoint = cv->getEyePoint();

                osg::RefMatrix* modelViewMatrix = new osg::RefMatrix(*cv->getModelViewMatrix());

                // apply the height of the plane
                // we can't apply this height in the addClipPlane() since the "flip the below graph" function would
                // otherwise flip the height as well
                modelViewMatrix->preMultTranslate(mCullPlane->getNormal() * ((*mCullPlane)[3] * -1));

                // flip the below graph if the eye point is above the plane
                const bool flipped
                    = mCullPlane->intersect(osg::BoundingSphere(osg::Vec3d(0, 0, eyePoint.z()), 0)) > 0;
                if (flipped)
                {
                    modelViewMatrix->preMultScale(osg::Vec3(1, 1, -1));
                }

                // move the plane back along its normal a little bit to prevent bleeding at the water shore
                const float fov = Settings::camera().mFieldOfView;
                constexpr double clipFudgeMin = 2.5; // minimum offset of clip plane
                constexpr double clipFudgeScale = -15000.0;
                double clipFudge
                    = std::abs(std::abs((*mCullPlane)[3]) - eyePoint.z()) * fov / clipFudgeScale - clipFudgeMin;
                modelViewMatrix->preMultTranslate(mCullPlane->getNormal() * clipFudge);

#ifdef __EMSCRIPTEN__
                // OT3-1014: GLES has no ClipNode; the RTT camera's `clipPlane` uniform is the shader
                // clip (WASM_ADAPTATIONS.md). Publish the plane this callback just placed, clipFudge
                // and flip included, so the web clips where desktop does: without the fudge the
                // refraction lost the geometry right at the waterline, and those texels kept the RTT
                // clear colour, a dotted bright fringe once the water reads the shore depth. Set here
                // in the camera's cull, before anything it culled draws.
                if (*mPublishWebClip)
                {
                    osg::Camera* camera = cv->getCurrentCamera();
                    osg::StateSet* stateset = camera ? camera->getStateSet() : nullptr;
                    if (osg::Uniform* clip = stateset ? stateset->getUniform("clipPlane") : nullptr)
                        clip->set(webShaderClipPlane(*mCullPlane, flipped, clipFudge, camera->getViewMatrix()));
                }
#endif

                cv->pushModelViewMatrix(modelViewMatrix, osg::Transform::RELATIVE_RF);
                traverse(node, cv);
                cv->popModelViewMatrix();
            }

        private:
            const osg::Plane* mCullPlane;
            const bool* mPublishWebClip;
        };

    public:
        ClipCullNode()
        {
            addCullCallback(new PlaneCullCallback(&mPlane, &mMaxDistance, &mDistancePerHeight, &mHiddenMask));

            mClipNodeTransform = new osg::Group;
            mClipNodeTransform->addCullCallback(new FlipCallback(&mPlane, &mPublishWebClip));
            osg::Group::addChild(mClipNodeTransform);

            mClipNode = new osg::ClipNode;

            mClipNodeTransform->addChild(mClipNode);
        }

        void setPlane(const osg::Plane& plane)
        {
            if (plane == mPlane)
                return;
            mPlane = plane;

            mClipNode->getClipPlaneList().clear();
            mClipNode->addClipPlane(
                new osg::ClipPlane(0, osg::Plane(mPlane.getNormal(), 0))); // mPlane.d() applied in FlipCallback
            mClipNode->setStateSetModes(*getOrCreateStateSet(), osg::StateAttribute::ON);
            mClipNode->setCullingActive(false);
        }

        /// Web only (OT3-1014, OT3-1016): the clip node's plane is also written to the culling camera's
        /// `clipPlane` uniform each cull (webShaderClipPlane). No effect on desktop.
        void setPublishWebClip(bool publish) { mPublishWebClip = publish; }

        void setMaxDistance(float distance, float perHeight = 0.f)
        {
            mMaxDistance = distance;
            mDistancePerHeight = perHeight;
        }

        void setHiddenMask(unsigned int mask) { mHiddenMask = mask; }

    private:
        osg::ref_ptr<osg::Group> mClipNodeTransform;
        osg::ref_ptr<osg::ClipNode> mClipNode;

        osg::Plane mPlane;
        bool mPublishWebClip = false;
        float mMaxDistance = 0.f;
        float mDistancePerHeight = 0.f;
        unsigned int mHiddenMask = 0;
    };

    /// This callback on the Camera has the effect of a RELATIVE_RF_INHERIT_VIEWPOINT transform mode (which does not
    /// exist in OSG). We want to keep the View Point of the parent camera so we will not have to recreate LODs.
    class InheritViewPointCallback
        : public SceneUtil::NodeCallback<InheritViewPointCallback, osg::Node*, osgUtil::CullVisitor*>
    {
    public:
        InheritViewPointCallback() {}

        void operator()(osg::Node* node, osgUtil::CullVisitor* cv)
        {
            osg::ref_ptr<osg::RefMatrix> modelViewMatrix = new osg::RefMatrix(*cv->getModelViewMatrix());
            cv->popModelViewMatrix();
            cv->pushModelViewMatrix(modelViewMatrix, osg::Transform::ABSOLUTE_RF_INHERIT_VIEWPOINT);
            traverse(node, cv);
        }
    };

    /// Moves water mesh away from the camera slightly if the camera gets too close on the Z axis.
    /// The offset works around graphics artifacts that occurred with the GL_DEPTH_CLAMP when the camera gets extremely
    /// close to the mesh (seen on NVIDIA at least). Must be added as a Cull callback.
    class FudgeCallback : public SceneUtil::NodeCallback<FudgeCallback, osg::Node*, osgUtil::CullVisitor*>
    {
    public:
        void operator()(osg::Node* node, osgUtil::CullVisitor* cv)
        {
            const float fudge = 0.2f;
            if (std::abs(cv->getEyeLocal().z()) < fudge)
            {
                float diff = fudge - cv->getEyeLocal().z();
                osg::RefMatrix* modelViewMatrix = new osg::RefMatrix(*cv->getModelViewMatrix());

                if (cv->getEyeLocal().z() > 0)
                    modelViewMatrix->preMultTranslate(osg::Vec3f(0, 0, -diff));
                else
                    modelViewMatrix->preMultTranslate(osg::Vec3f(0, 0, diff));

                cv->pushModelViewMatrix(modelViewMatrix, osg::Transform::RELATIVE_RF);
                traverse(node, cv);
                cv->popModelViewMatrix();
            }
            else
                traverse(node, cv);
        }
    };

    class RainSettingsUpdater : public SceneUtil::StateSetUpdater
    {
    public:
        RainSettingsUpdater() = default;

        void setRainIntensity(float rainIntensity) { mRainIntensity = rainIntensity; }

        // OT3-1306 / OT3-1315 / OT3-1147 / OT3-1356: the realistic water's per-frame state.
        void setLook(const Water::Look& look) { mLook = look; }

    protected:
        void setDefaults(osg::StateSet* stateset) override
        {
            osg::ref_ptr<osg::Uniform> rainIntensityUniform = new osg::Uniform("rainIntensity", 0.0f);
            stateset->addUniform(rainIntensityUniform.get());
            stateset->addUniform(new osg::Uniform("waterLook", osg::Vec4f()));
            stateset->addUniform(new osg::Uniform("waterAbsorb", osg::Vec3f()));
            stateset->addUniform(new osg::Uniform("waterDeep", osg::Vec3f()));
            stateset->addUniform(new osg::Uniform("underwaterColour", osg::Vec3f()));
            stateset->addUniform(new osg::Uniform("waterSea", osg::Vec4f()));
        }

        void apply(osg::StateSet* stateset, osg::NodeVisitor* /*nv*/) override
        {
            osg::ref_ptr<osg::Uniform> rainIntensityUniform = stateset->getUniform("rainIntensity");
            if (rainIntensityUniform != nullptr)
                rainIntensityUniform->set(mRainIntensity);
            if (osg::Uniform* u = stateset->getUniform("waterLook"))
                u->set(mLook.mLook);
            if (osg::Uniform* u = stateset->getUniform("waterAbsorb"))
                u->set(mLook.mAbsorb);
            if (osg::Uniform* u = stateset->getUniform("waterDeep"))
                u->set(mLook.mDeep);
            if (osg::Uniform* u = stateset->getUniform("underwaterColour"))
                u->set(mLook.mUnderwaterColour);
            if (osg::Uniform* u = stateset->getUniform("waterSea"))
                u->set(mLook.mSea);
        }

    private:
        float mRainIntensity{ 0.f };
        Water::Look mLook;
    };

    /// OT3-3577: what the mirror and the refraction have in common: neither is drawn in a frame that shows no water. They
    /// hang behind the land in the scene, so its cull has answered for this very frame; where it has not (rooms, another
    /// kind of land, another order), or while the switch is off, they are drawn.
    class WaterPicture : public SceneUtil::RTTNode
    {
    public:
        using RTTNode::RTTNode;

        void setSight(Terrain::HeightCullCallback* sight) { mSight = sight; }

        bool isNeeded(unsigned int frameNumber) override
        {
            const bool needed = mFresh > 0 || !Settings::water().mWebSkipUnseen || !mSight
                || mSight->getSight().mayBeSeen(frameNumber);
            if (mFresh > 0)
                --mFresh;
#ifdef __EMSCRIPTEN__
            count(needed);
#endif
            return needed;
        }

    private:
        osg::ref_ptr<Terrain::HeightCullCallback> mSight;
        // A new picture is drawn for its first frames in any case: the water's surface is culled by the loose test only,
        // and WebGPU counts (and leaves out) a draw whose texture nobody has drawn to yet.
        int mFresh = 30;

#ifdef __EMSCRIPTEN__
        // globalThis.__omwWaterPictures: running totals of both, for the page's [telemetry] line.
        static void count(bool needed)
        {
            static int sDrawn = 0;
            static int sSkipped = 0;
            ++(needed ? sDrawn : sSkipped);
            if ((sDrawn + sSkipped) % 16 != 0)
                return;
            EM_ASM(
                {
                    var s = {};
                    s.drawn = $0;
                    s.skipped = $1;
                    globalThis.__omwWaterPictures = s;
                },
                sDrawn, sSkipped);
        }
#endif
    };

    class Refraction : public WaterPicture
    {
    public:
        Refraction(uint32_t rttSize, bool isInterior)
            : WaterPicture(rttSize, rttSize, 0, false, 1, StereoAwareness::Aware, shouldAddMSAAIntermediateTarget())
            , mNodeMask(Refraction::sDefaultCullMask)
        {
            setDepthBufferInternalFormat(GL_DEPTH24_STENCIL8);
            mClipCullNode = new ClipCullNode;
            setInterior(isInterior);
            // OT3-2486: seen from above, the water's own colour covers every pixel of the sky in here. What no
            // land covers keeps the clear colour, which is the fog's (inherited from the main camera).
            if (!Settings::water().mWebRefractionSky)
                mClipCullNode->setHiddenMask(Mask_Sky | Mask_Sun);
#ifdef __EMSCRIPTEN__
            // OT3-1014: the shader clip follows the clip node (clipFudge and flip included).
            mClipCullNode->setPublishWebClip(true);
#endif
        }

        void setDefaults(osg::Camera* camera) override
        {
            camera->setReferenceFrame(osg::Camera::RELATIVE_RF);
            camera->setSmallFeatureCullingPixelSize(Settings::water().mSmallFeatureCullingPixelSize);
            camera->setName("RefractionCamera");
            camera->addCullCallback(new InheritViewPointCallback);
            camera->setComputeNearFarMode(osg::CullSettings::DO_NOT_COMPUTE_NEAR_FAR);

            // No need for fog here, we are already applying fog on the water surface itself as well as underwater fog
            // assign large value to effectively turn off fog
            // shaders don't respect glDisable(GL_FOG)
            osg::ref_ptr<osg::Fog> fog(new osg::Fog);
            fog->setStart(10000000);
            fog->setEnd(10000000);
            camera->getOrCreateStateSet()->setAttributeAndModes(
                fog, osg::StateAttribute::OFF | osg::StateAttribute::OVERRIDE);
#ifdef __EMSCRIPTEN__
            // The web's shaders read these and not the osg::Fog above (OT3-1541), and the haze is a uniform of its own:
            // the bottom was fogged here and again with the water's surface.
            const auto force = osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE;
            camera->getOrCreateStateSet()->addUniform(new osg::Uniform("osg_Fog_start", 10000000.f), force);
            camera->getOrCreateStateSet()->addUniform(new osg::Uniform("osg_Fog_end", 10000000.f), force);
            camera->getOrCreateStateSet()->addUniform(new osg::Uniform("osg_Fog_scale", 0.f), force);
            camera->getOrCreateStateSet()->addUniform(new osg::Uniform("osg_Fog_density", 0.f), force); // OT3-1209
            camera->getOrCreateStateSet()->addUniform(
                new osg::Uniform("aerialHaze", osg::Vec4f(0.f, 0.f, 1800.f, 0.f)), force);
#endif

            // OT3-2556: everything in this picture lies under the surface, where no rain falls: dry, and else as
            // RenderingManager::updatePbrLite tells the scene.
            camera->getOrCreateStateSet()->addUniform(new osg::Uniform("pbrState",
                osg::Vec4f(SceneUtil::pbrHighlightState(), 0.f,
                    Settings::shaders().mPbrGlass ? 1.f : 0.f, 0.f)));

            camera->addChild(mClipCullNode);
            camera->setNodeMask(Mask_RenderToTexture);

#ifdef __EMSCRIPTEN__
            // GLES has no gl_ClipVertex/ClipPlane: the scene shaders emulate the clip via a
            // world-space plane uniform + fragment discard (see @useGLES in objects.vert etc.).
            // vec4(N.xyz, d); keep where dot(N, worldPos) + d >= 0. Written every cull by the
            // ClipCullNode (OT3-1014: the plane desktop's ClipNode clips at, clipFudge included).
            camera->getOrCreateStateSet()->addUniform(new osg::Uniform("clipPlane", osg::Vec4f(0.f, 0.f, -1.f, 0.f)));
#endif

            if (Settings::water().mRefractionScale != 1) // TODO: to be removed with issue #5709
                SceneUtil::ShadowManager::instance().disableShadowsForStateSet(*camera->getOrCreateStateSet());
        }

        void apply(osg::Camera* camera) override
        {
            camera->setViewMatrix(mViewMatrix);
            camera->setCullMask(mNodeMask);
        }

        void setScene(osg::Node* scene)
        {
            if (mScene)
                mClipCullNode->removeChild(mScene);
            mScene = scene;
            mClipCullNode->addChild(scene);
        }

        /// OT3-1529: outdoors the floor and the feet of what stands in the water are drawn only so far; what is left
        /// out is under the water's own colour there. The height is asked for in the cull, where the eye is known.
        void setInterior(bool isInterior)
        {
            mClipCullNode->setMaxDistance(
                isInterior ? 0.f : Settings::water().mWebRefractionDistance.get(), WaterLook::kRefractionPerHeight);
        }

        void setWaterLevel(float waterLevel)
        {
            const float refractionScale = Settings::water().mRefractionScale;

            mViewMatrix = osg::Matrix::scale(1, 1, refractionScale)
                * osg::Matrix::translate(0, 0, (1.0 - refractionScale) * waterLevel);

            // Keeps geometry below the water surface plus the clip fudge (on the web too: OT3-1014).
            mClipCullNode->setPlane(osg::Plane(osg::Vec3d(0, 0, -1), osg::Vec3d(0, 0, waterLevel)));
        }

        void showWorld(bool show)
        {
            if (show)
                mNodeMask = Refraction::sDefaultCullMask;
            else
                mNodeMask = Refraction::sDefaultCullMask & ~sToggleWorldMask;
        }

    private:
        osg::ref_ptr<ClipCullNode> mClipCullNode;
        osg::ref_ptr<osg::Node> mScene;
        osg::Matrix mViewMatrix{ osg::Matrix::identity() };

        unsigned int mNodeMask;

        static constexpr unsigned int sDefaultCullMask = Mask_Effect | Mask_Scene | Mask_Object | Mask_Static
            | Mask_Claimed | Mask_Terrain | Mask_Actor | Mask_ParticleSystem | Mask_Sky | Mask_Sun | Mask_Player | Mask_Lighting
            | Mask_Groundcover;
    };

    class Reflection : public WaterPicture
    {
    public:
        Reflection(uint32_t rttSize, bool isInterior)
            // NOTE (web): the reflection RTT can't get true opaque-edge MSAA on WebGL2/OSG-GLES — plain
            // samples>0 is a no-op (no multisample textures), and the alpha-to-coverage MSAA-intermediate
            // path is coverage-AA only (alpha-test edges, not opaque geometry). The reflected-edge aliasing
            // is instead smoothed in water.frag with a small multi-tap blur on the reflection sample.
            : WaterPicture(rttSize, rttSize, 0, false, 0, StereoAwareness::Aware, shouldAddMSAAIntermediateTarget())
        {
            mClipCullNode = new ClipCullNode;
            setInterior(isInterior);
            setDepthBufferInternalFormat(GL_DEPTH24_STENCIL8);
#ifdef __EMSCRIPTEN__
            // OT3-1016: the shader clip follows the clip node, as the refraction's does (OT3-1014). The
            // shaders clip in the frame of the camera's mirrored view, so the old world-space plane
            // (0, 0, 1, -waterLevel) kept the geometry UNDER the water and dropped everything above it.
            mClipCullNode->setPublishWebClip(true);
#endif
        }

        void setDefaults(osg::Camera* camera) override
        {
            camera->setReferenceFrame(osg::Camera::RELATIVE_RF);
            camera->setSmallFeatureCullingPixelSize(Settings::water().mSmallFeatureCullingPixelSize);
            camera->setName("ReflectionCamera");
            camera->addCullCallback(new InheritViewPointCallback);

            // Inform the shader that we're in a reflection
            camera->getOrCreateStateSet()->addUniform(new osg::Uniform("isReflection", true));

            // XXX: should really flip the FrontFace on each renderable instead of forcing clockwise.
            osg::ref_ptr<osg::FrontFace> frontFace(new osg::FrontFace);
            frontFace->setMode(osg::FrontFace::CLOCKWISE);
            camera->getOrCreateStateSet()->setAttributeAndModes(frontFace, osg::StateAttribute::ON);

            camera->addChild(mClipCullNode);
            camera->setNodeMask(Mask_RenderToTexture);

#ifdef __EMSCRIPTEN__
            // GLES shader clip (see the Refraction): written every cull by the ClipCullNode (OT3-1016:
            // the plane desktop's ClipNode clips at, carried into the mirrored view's frame).
            camera->getOrCreateStateSet()->addUniform(new osg::Uniform("clipPlane", osg::Vec4f(0.f, 0.f, 1.f, 0.f)));
#endif

            SceneUtil::ShadowManager::instance().disableShadowsForStateSet(*camera->getOrCreateStateSet());

            camera->getOrCreateStateSet()->addUniform(
                mSkyCurve, osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE); // OT3-1209

            if (mDistance > 0.f)
            {
                const auto force = osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE;
                camera->getOrCreateStateSet()->setAttributeAndModes(mFog, force);
                // The web's shaders read these and not the osg::Fog.
                camera->getOrCreateStateSet()->addUniform(mFogStart, force);
                camera->getOrCreateStateSet()->addUniform(mFogEnd, force);
                camera->getOrCreateStateSet()->addUniform(mFogScale, force);
            }
        }

        void apply(osg::Camera* camera) override
        {
            camera->setViewMatrix(mViewMatrix);
            camera->setCullMask(mNodeMask);
        }

        /// OT3-2417: the scene's fog, closer in the mirror, so that what the distance limit leaves out is
        /// already haze. Every frame; without the limit the mirror has the scene's own.
        void setSceneFog(float start, float end, const osg::Vec4f& color)
        {
            if (mDistance <= 0.f)
                return;
            if (!mInterior)
                WaterLook::mirrorFog(start, end, mDistance);
            mFog->setStart(start);
            mFog->setEnd(end);
            mFog->setColor(color);
            mFogStart->set(start);
            mFogEnd->set(end);
            mFogScale->set(end - start > 1e-4f ? 1.f / (end - start) : 0.f);
        }

        /// OT3-1209: below zero, because the shaders find the sky by the main camera's matrix, which has it below here.
        void setSkyCurve(float number)
        {
            float was = 0.f;
            if (!mSkyCurve->get(was) || was != -number)
                mSkyCurve->set(-number);
        }

        void setInterior(bool isInterior)
        {
            mInterior = isInterior;
            mClipCullNode->setMaxDistance(mInterior ? 0.f : mDistance);
            mNodeMask = calcNodeMask();
        }

        void setWaterLevel(float waterLevel)
        {
            mViewMatrix = osg::Matrix::scale(1, 1, -1) * osg::Matrix::translate(0, 0, 2 * waterLevel);
            // Keeps geometry above the water surface minus the clip fudge (on the web too: OT3-1016).
            mClipCullNode->setPlane(osg::Plane(osg::Vec3d(0, 0, 1), osg::Vec3d(0, 0, waterLevel)));
        }

        void setScene(osg::Node* scene)
        {
            if (mScene)
                mClipCullNode->removeChild(mScene);
            mScene = scene;
            mClipCullNode->addChild(scene);
        }

        void showWorld(bool show)
        {
            if (show)
                mNodeMask = calcNodeMask();
            else
                mNodeMask = calcNodeMask() & ~sToggleWorldMask;
        }

    private:
        unsigned int calcNodeMask()
        {
            int reflectionDetail = Settings::water().mReflectionDetail;
            reflectionDetail = std::clamp(reflectionDetail, mInterior ? 2 : 0, 5);
            unsigned int extraMask = 0;
            if (reflectionDetail >= 1)
                extraMask |= Mask_Terrain;
            if (reflectionDetail >= 2)
                extraMask |= Mask_Static;
            if (reflectionDetail >= 3)
                extraMask |= Mask_Effect | Mask_ParticleSystem | Mask_Object;
            if (reflectionDetail >= 4)
                extraMask |= Mask_Player | Mask_Actor;
            if (reflectionDetail >= 5)
                extraMask |= Mask_Groundcover;
            return Mask_Scene | Mask_Sky | Mask_Lighting | Mask_Claimed | extraMask;
        }

        osg::ref_ptr<ClipCullNode> mClipCullNode;
        osg::ref_ptr<osg::Node> mScene;
        osg::Node::NodeMask mNodeMask;
        osg::Matrix mViewMatrix{ osg::Matrix::identity() };
        bool mInterior;
        float mDistance = Settings::water().mWebReflectionDistance; // OT3-2417: 0 = no limit
        osg::ref_ptr<osg::Fog> mFog{ new osg::Fog };
        osg::ref_ptr<osg::Uniform> mFogStart{ new osg::Uniform("osg_Fog_start", 0.f) };
        osg::ref_ptr<osg::Uniform> mFogEnd{ new osg::Uniform("osg_Fog_end", 100000.f) };
        osg::ref_ptr<osg::Uniform> mFogScale{ new osg::Uniform("osg_Fog_scale", 0.f) };
        osg::ref_ptr<osg::Uniform> mSkyCurve{ new osg::Uniform("osg_Fog_density", 0.f) };
    };

    /// DepthClampCallback enables GL_DEPTH_CLAMP for the current draw, if supported.
    class DepthClampCallback : public osg::Drawable::DrawCallback
    {
    public:
        void drawImplementation(osg::RenderInfo& renderInfo, const osg::Drawable* drawable) const override
        {
            static bool supported = osg::isGLExtensionOrVersionSupported(
                renderInfo.getState()->getContextID(), "GL_ARB_depth_clamp", 3.3f);
            if (!supported)
            {
                drawable->drawImplementation(renderInfo);
                return;
            }

            glEnable(GL_DEPTH_CLAMP);

            drawable->drawImplementation(renderInfo);

            // restore default
            glDisable(GL_DEPTH_CLAMP);
        }
    };

    Water::Water(osg::Group* parent, osg::Group* sceneRoot, Resource::ResourceSystem* resourceSystem,
        osgUtil::IncrementalCompileOperation* ico)
        : mRainSettingsUpdater(nullptr)
        , mParent(parent)
        , mSceneRoot(sceneRoot)
        , mResourceSystem(resourceSystem)
        , mEnabled(true)
        , mToggled(true)
        , mTop(0)
        , mInterior(false)
        , mShowWorld(true)
        , mCullCallback(nullptr)
        , mShaderWaterStateSetUpdater(nullptr)
    {
        mSimulation = std::make_unique<RippleSimulation>(mSceneRoot, resourceSystem);

        mWaterGeom = SceneUtil::createWaterGeometry(Constants::CellSizeInUnits * 150, 40, 900);
        mWaterGeom->setDrawCallback(new DepthClampCallback);
        mWaterGeom->setNodeMask(Mask_Water);
        mWaterGeom->setDataVariance(osg::Object::STATIC);
        mWaterGeom->setName("Water Geometry");

        mWaterNode = new osg::PositionAttitudeTransform;
        mWaterNode->setName("Water Root");
        mWaterNode->addChild(mWaterGeom);
        mWaterNode->addCullCallback(new FudgeCallback);

        // simple water fallback for the local map
        osg::ref_ptr<osg::Geometry> geom2(osg::clone(mWaterGeom.get(), osg::CopyOp::DEEP_COPY_NODES));
        createSimpleWaterStateSet(geom2, Fallback::Map::getFloat("Water_Map_Alpha"));
        geom2->setNodeMask(Mask_SimpleWater);
        geom2->setName("Simple Water Geometry");
        mWaterNode->addChild(geom2);

        mSceneRoot->addChild(mWaterNode);

        setHeight(mTop);

        updateWaterMaterial();

        if (ico)
            ico->add(mWaterNode);
    }

    void Water::setCullCallback(Terrain::HeightCullCallback* callback)
    {
        if (mCullCallback)
            mWaterNode->removeCullCallback(mCullCallback);

        mCullCallback = callback;

        if (callback)
            mWaterNode->addCullCallback(callback);
        // OT3-3577: not added to the pictures, whose own cull callback never calls the next one: they ask.
        if (mReflection)
            mReflection->setSight(callback);
        if (mRefraction)
            mRefraction->setSight(callback);
    }

    void Water::updateWaterMaterial()
    {
        if (mShaderWaterStateSetUpdater)
        {
            mWaterNode->removeCullCallback(mShaderWaterStateSetUpdater);
            mShaderWaterStateSetUpdater = nullptr;
        }
        if (mReflection)
        {
            mParent->removeChild(mReflection);
            mReflection = nullptr;
        }
        if (mRefraction)
        {
            mParent->removeChild(mRefraction);
            mRefraction = nullptr;
        }
        if (mRipples)
        {
            mParent->removeChild(mRipples);
            mRipples = nullptr;
            mSimulation->setRipples(nullptr);
        }

        mWaterNode->setStateSet(nullptr);
        mWaterGeom->setStateSet(nullptr);
        mWaterGeom->setUpdateCallback(nullptr);

        if (Settings::water().mShader)
        {
#ifdef __EMSCRIPTEN__
            const unsigned int rttSize = WebRtCaps::waterTextureSize(Settings::water().mRttSize); // OT3-1822
#else
            const unsigned int rttSize = Settings::water().mRttSize;
#endif

#ifdef __EMSCRIPTEN__
            // OT3-1692 (WS2): an exterior reflection at detail 0 holds only the sky (calcNodeMask), which is
            // low frequency and distorted by the waves: a 256 target looks the same as rtt size (1024 on
            // mid/high) at 1/16 of the fill and memory. Interiors (detail clamped to 2) keep rtt size, and so
            // does any exterior with geometry reflections opted back in (?refldetail=N).
            const unsigned int reflectionRttSize
                = reflectionIsSkyOnly() ? std::min(rttSize, 256u) : rttSize;
#else
            const unsigned int reflectionRttSize = rttSize;
#endif
            mReflection = new Reflection(reflectionRttSize, mInterior);
            mReflection->setWaterLevel(mTop);
            mReflection->setScene(mSceneRoot);
            mReflection->setSight(mCullCallback);
            mParent->addChild(mReflection);

            if (Settings::water().mRefraction)
            {
                mRefraction = new Refraction(rttSize, mInterior);
                mRefraction->setWaterLevel(mTop);
                mRefraction->setScene(mSceneRoot);
                mRefraction->setSight(mCullCallback);
                mParent->addChild(mRefraction);
            }

            mRipples = new Ripples(mResourceSystem);
            mSimulation->setRipples(mRipples);
            mParent->addChild(mRipples);

            showWorld(mShowWorld);

            createShaderWaterStateSet(mWaterNode);
        }
        else
            createSimpleWaterStateSet(mWaterGeom, Fallback::Map::getFloat("Water_World_Alpha"));

        mResourceSystem->getSceneManager()->setUpNormalsRTForStateSet(mWaterGeom->getOrCreateStateSet(), true);

        updateVisible();
    }

    osg::Vec3d Water::getPosition() const
    {
        return mWaterNode->getPosition();
    }

    void Water::createSimpleWaterStateSet(osg::Node* node, float alpha)
    {
        osg::ref_ptr<osg::StateSet> stateset = SceneUtil::createSimpleWaterStateSet(alpha, MWRender::RenderBin_Water);

        node->setStateSet(stateset);
        node->setUpdateCallback(nullptr);
        mRainSettingsUpdater = nullptr;

        // Add animated textures
        std::vector<osg::ref_ptr<osg::Texture2D>> textures;
        const int frameCount = std::clamp(Fallback::Map::getInt("Water_SurfaceFrameCount"), 0, 320);
        std::string_view texture = Fallback::Map::getString("Water_SurfaceTexture");
        for (int i = 0; i < frameCount; ++i)
        {
            std::ostringstream texname;
            texname << "textures/water/" << texture << std::setw(2) << std::setfill('0') << i << ".dds";
            const VFS::Path::Normalized path(texname.str());
            osg::ref_ptr<osg::Texture2D> tex(new osg::Texture2D(mResourceSystem->getImageManager()->getImage(path)));
            tex->setWrap(osg::Texture::WRAP_S, osg::Texture::REPEAT);
            tex->setWrap(osg::Texture::WRAP_T, osg::Texture::REPEAT);
            mResourceSystem->getSceneManager()->applyFilterSettings(tex);
            textures.push_back(tex);
        }

        if (textures.empty())
            return;

        float fps = Fallback::Map::getFloat("Water_SurfaceFPS");

        osg::ref_ptr<NifOsg::FlipController> controller(new NifOsg::FlipController(0, 1.f / fps, textures));
        controller->setSource(std::make_shared<SceneUtil::FrameTimeSource>());
        node->setUpdateCallback(controller);

        stateset->setTextureAttributeAndModes(0, textures[0], osg::StateAttribute::ON);

        // use a shader to render the simple water, ensuring that fog is applied per pixel as required.
        // this could be removed if a more detailed water mesh, using some sort of paging solution, is implemented.
        Resource::SceneManager* sceneManager = mResourceSystem->getSceneManager();
        sceneManager->recreateShaders(node);
    }

    class ShaderWaterStateSetUpdater : public SceneUtil::StateSetUpdater
    {
    public:
        ShaderWaterStateSetUpdater(Water* water, Reflection* reflection, Refraction* refraction, Ripples* ripples,
            osg::ref_ptr<osg::Program> program, osg::ref_ptr<osg::Texture2D> normalMap)
            : mWater(water)
            , mReflection(reflection)
            , mRefraction(refraction)
            , mRipples(ripples)
            , mProgram(std::move(program))
            , mNormalMap(std::move(normalMap))
        {
        }

        void setDefaults(osg::StateSet* stateset) override
        {
            stateset->addUniform(new osg::Uniform("normalMap", 0));
            stateset->setTextureAttributeAndModes(0, mNormalMap, osg::StateAttribute::ON);
            stateset->setMode(GL_CULL_FACE, osg::StateAttribute::OFF);
            stateset->setAttributeAndModes(mProgram, osg::StateAttribute::ON);

            stateset->addUniform(new osg::Uniform("reflectionMap", 1));
            if (mRefraction)
            {
                stateset->addUniform(new osg::Uniform("refractionMap", 2));
                stateset->addUniform(new osg::Uniform("refractionDepthMap", 3));
                stateset->setRenderBinDetails(MWRender::RenderBin_Default, "RenderBin");
            }
            else
            {
                stateset->setMode(GL_BLEND, osg::StateAttribute::ON);
                stateset->setRenderBinDetails(MWRender::RenderBin_Water, "RenderBin");
                osg::ref_ptr<osg::Depth> depth = new SceneUtil::AutoDepth;
                depth->setWriteMask(false);
                stateset->setAttributeAndModes(depth, osg::StateAttribute::ON);
            }
            if (mRipples)
            {
                stateset->addUniform(new osg::Uniform("rippleMap", 4));
            }
            stateset->addUniform(new osg::Uniform("nodePosition", osg::Vec3f(mWater->getPosition())));
            // OT3-1517 IW1: interior water drops the fake sun's glint and takes the 4 nearest lamps'. Exterior and
            // [Water] web interior lamp glint = false: waterInterior 0, count 0, the stock shader path.
            stateset->addUniform(new osg::Uniform("waterInterior", 0.f));
            stateset->addUniform(new osg::Uniform("waterLightCount", 0));
            stateset->addUniform(new osg::Uniform(
                osg::Uniform::FLOAT_VEC4, "waterLights", static_cast<int>(SceneUtil::WaterLamps::sMaxLamps)));
            stateset->addUniform(new osg::Uniform(
                osg::Uniform::FLOAT_VEC4, "waterLightColors", static_cast<int>(SceneUtil::WaterLamps::sMaxLamps)));
            // OT3-1257: where waterfalls land. 0: the stock path.
            stateset->addUniform(new osg::Uniform("fallFoamCount", 0));
            stateset->addUniform(
                new osg::Uniform(osg::Uniform::FLOAT_VEC4, "fallFoam", static_cast<int>(FallFoot::sFoams)));
        }

        void apply(osg::StateSet* stateset, osg::NodeVisitor* nv) override
        {
            osgUtil::CullVisitor* cv = static_cast<osgUtil::CullVisitor*>(nv);
            stateset->setTextureAttributeAndModes(1, mReflection->getColorTexture(cv), osg::StateAttribute::ON);

            if (mRefraction)
            {
                stateset->setTextureAttributeAndModes(2, mRefraction->getColorTexture(cv), osg::StateAttribute::ON);
                stateset->setTextureAttributeAndModes(3, mRefraction->getDepthTexture(cv), osg::StateAttribute::ON);
            }
            if (mRipples)
            {
                stateset->setTextureAttributeAndModes(4, mRipples->getColorTexture(), osg::StateAttribute::ON);
            }
            stateset->getUniform("nodePosition")->set(osg::Vec3f(mWater->getPosition()));
            updateLamps(stateset, cv);
            updateFalls(stateset, cv);
        }

    private:
        void updateFalls(osg::StateSet* stateset, osgUtil::CullVisitor* cv)
        {
            std::size_t count = 0;
            if (Settings::water().mWebFallFoam && !mWater->getWaterfalls().empty())
            {
                const osg::Vec3d eye
                    = osg::Matrixd::inverse(*cv->getCurrentRenderStage()->getInitialViewMatrix()).getTrans();
                FallFoot::Foams foams(static_cast<float>(eye.x()), static_cast<float>(eye.y()), mWater->getWaterLevel(),
                    FallFoot::sFoamFrom, FallFoot::sFoamTo);
                for (const auto& waterfall : mWater->getWaterfalls())
                    foams.add(waterfall.mFall);
                count = foams.finish();
                osg::Uniform* places = stateset->getUniform("fallFoam");
                for (std::size_t i = 0; i < count; ++i)
                {
                    const FallFoot::Foams::Entry& found = foams.at(i);
                    places->setElement(static_cast<unsigned int>(i),
                        osg::Vec4f(
                            found.mFall.mX, found.mFall.mY, found.mFall.mHalf * FallFoot::sFoamRadius, found.mShare));
                }
            }
            stateset->getUniform("fallFoamCount")->set(static_cast<int>(count));
        }

        void updateLamps(osg::StateSet* stateset, osgUtil::CullVisitor* cv)
        {
            using namespace SceneUtil::WaterLamps;
            const bool interior = mWater->isUnderRoof();
            const bool enabled = Settings::water().mWebInteriorLampGlint;
            stateset->getUniform("waterInterior")->set(interior && enabled ? 1.f : 0.f);
            Picked picked;
            if (interior && enabled)
            {
                if (!mLightManager)
                {
                    const osg::NodePath& path = cv->getNodePath();
                    for (auto it = path.rbegin(); it != path.rend() && !mLightManager; ++it)
                        mLightManager = dynamic_cast<SceneUtil::LightManager*>(*it);
                }
                if (mLightManager && cv->getFrameStamp())
                {
                    // The same view and list the light manager lights the room with (OT3-1049: per view).
                    const osg::RefMatrix* view = cv->getCurrentRenderStage()->getInitialViewMatrix();
                    const size_t frame = cv->getFrameStamp()->getFrameNumber();
                    const osg::Matrixf invView = osg::Matrixf::inverse(*view);
                    mScratch.clear();
                    for (const auto& b : mLightManager->getLightsInViewSpace(cv, view, frame))
                    {
                        const osg::Vec3f c = b.mViewBound.center();
                        const osg::Vec4f spec = b.mLightSource->getLight(frame)->getSpecular();
                        Lamp l;
                        l.mViewX = c.x();
                        l.mViewY = c.y();
                        l.mViewZ = c.z();
                        l.mWorldZ = (c * invView).z();
                        l.mRadius = b.mViewBound.radius();
                        l.mR = spec.r();
                        l.mG = spec.g();
                        l.mB = spec.b();
                        mScratch.push_back(l);
                    }
                    picked = pick(mScratch, mWater->getWaterLevel(), interior, enabled);
                }
            }
            osg::Uniform* pos = stateset->getUniform("waterLights");
            osg::Uniform* col = stateset->getUniform("waterLightColors");
            for (size_t i = 0; i < sMaxLamps; ++i)
            {
                const Lamp& l = picked.mLamps[i];
                pos->setElement(i, osg::Vec4f(l.mViewX, l.mViewY, l.mViewZ, l.mRadius));
                col->setElement(i, osg::Vec4f(l.mR, l.mG, l.mB, 1.f));
            }
            stateset->getUniform("waterLightCount")->set(static_cast<int>(picked.mCount));
        }

        Water* mWater;
        Reflection* mReflection;
        Refraction* mRefraction;
        Ripples* mRipples;
        osg::ref_ptr<osg::Program> mProgram;
        osg::ref_ptr<osg::Texture2D> mNormalMap;
        SceneUtil::LightManager* mLightManager = nullptr;
        std::vector<SceneUtil::WaterLamps::Lamp> mScratch;
    };

    void Water::createShaderWaterStateSet(osg::Node* node)
    {
        // use a define map to conditionally compile the shader
        std::map<std::string, std::string> defineMap;
        defineMap["waterRefraction"] = std::string(mRefraction ? "1" : "0");
        const int rippleDetail = Settings::water().mRainRippleDetail;
        defineMap["rainRippleDetail"] = std::to_string(rippleDetail);
        // OT3-1174: the ripple map's own layout ([Water] ripple map size: 512 at 5 units a texel on low).
        const RippleStep::Layout rippleLayout = mRipples
            ? RippleStep::Layout{ mRipples->mRipples->getRTTSize(), mRipples->mRipples->getWorldScaleFactor(), 0.0 }
            : RippleStep::layoutFor(static_cast<int>(RipplesSurface::sRTTSize));
        defineMap["rippleMapWorldScale"] = std::to_string(rippleLayout.mWorldScale);
        defineMap["rippleMapSize"] = std::to_string(rippleLayout.mSize) + ".0";
        defineMap["sunlightScattering"] = Settings::water().mSunlightScattering ? "1" : "0";
        defineMap["wobblyShores"] = Settings::water().mWobblyShores ? "1" : "0";
        // OT3-1306 / OT3-1315 / OT3-1147: the realistic water's shader half compiles only when one of its
        // shader-side features is on (the low tier's default leaves the shader as it was: zero cost).
        defineMap["webWaterRealism"] = WaterLook::shaderRealism(Settings::water().mWebCaustics,
                                           Settings::water().mWebWaterColour, Settings::water().mWebShoreFoam)
            ? "1"
            : "0";
        // reflectionBlur: uv radius for the reflection multi-tap AA blur in water.frag. The reflection
        // RTT can't be MSAA'd on WebGL2/OSG-GLES (no multisample textures; the coverage-AA path only
        // touches alpha-test edges), so on web we average a few taps to soften the boxy reflected-edge
        // aliasing. This radius is SCREEN-SPACE: the reflection RTT maps to the whole screen, so a uv
        // radius is a fraction of the screen regardless of rtt size. It must therefore be a CONSTANT uv
        // (0.008, the value confirmed to smooth the boxy reflection), NOT scaled by rttSize — tying it
        // to texel count (3/rttSize) halved the on-screen softening at rtt 1024 and brought the grainy
        // reflection back. A larger rtt still helps: it samples the same-radius blur from a sharper base.
        // 0.006 is tuned as the sweet spot: enough to kill the boxy close-up reflected-edge aliasing,
        // but small enough that it doesn't over-smear the foreshortened distant reflection into a blob
        // (0.008 was noticeably blobby at grazing angles; a 2048 rtt would fix both but drops <60fps).
        // 0 on desktop (real MSAA available there), so the desktop reflection stays pixel-identical.
        // (a separate integer enable-define because the GLSL preprocessor #if is integer-only)
#ifdef __EMSCRIPTEN__
        // OT3-1692 (WS1): the blur exists for reflected geometry edges; a sky-only reflection has none, so
        // it reads one tap (4 texture reads fewer per water pixel, same look).
        defineMap["reflectionBlurEnabled"] = reflectionIsSkyOnly() ? "0" : "1";
        defineMap["reflectionBlur"] = "0.006";
#else
        defineMap["reflectionBlurEnabled"] = "0";
        defineMap["reflectionBlur"] = "0.0";
#endif

        Stereo::shaderStereoDefines(defineMap);

        Shader::ShaderManager& shaderMgr = mResourceSystem->getSceneManager()->getShaderManager();
        osg::ref_ptr<osg::Program> program = shaderMgr.getProgram("water", defineMap);

        constexpr VFS::Path::NormalizedView waterImage("textures/omw/water_nm.png");
        osg::ref_ptr<osg::Texture2D> normalMap(
            new osg::Texture2D(mResourceSystem->getImageManager()->getImage(waterImage)));
        normalMap->setWrap(osg::Texture::WRAP_S, osg::Texture::REPEAT);
        normalMap->setWrap(osg::Texture::WRAP_T, osg::Texture::REPEAT);
        mResourceSystem->getSceneManager()->applyFilterSettings(normalMap);

        mRainSettingsUpdater = new RainSettingsUpdater();
        node->setUpdateCallback(mRainSettingsUpdater);

        mShaderWaterStateSetUpdater = new ShaderWaterStateSetUpdater(
            this, mReflection, mRefraction, mRipples, std::move(program), std::move(normalMap));
        node->addCullCallback(mShaderWaterStateSetUpdater);
    }

    void Water::processChangedSettings(const Settings::CategorySettingVector& settings)
    {
        updateWaterMaterial();
    }

    Water::~Water()
    {
        mParent->removeChild(mWaterNode);

        if (mReflection)
        {
            mParent->removeChild(mReflection);
            mReflection = nullptr;
        }
        if (mRefraction)
        {
            mParent->removeChild(mRefraction);
            mRefraction = nullptr;
        }
        if (mRipples)
        {
            mParent->removeChild(mRipples);
            mRipples = nullptr;
            mSimulation->setRipples(nullptr);
        }
    }

    void Water::listAssetsToPreload(std::vector<VFS::Path::Normalized>& textures)
    {
        const int frameCount = std::clamp(Fallback::Map::getInt("Water_SurfaceFrameCount"), 0, 320);
        std::string_view texture = Fallback::Map::getString("Water_SurfaceTexture");
        for (int i = 0; i < frameCount; ++i)
        {
            std::ostringstream texname;
            texname << "textures/water/" << texture << std::setw(2) << std::setfill('0') << i << ".dds";
            textures.emplace_back(texname.str());
        }
    }

    void Water::setEnabled(bool enabled)
    {
        mEnabled = enabled;
        updateVisible();
    }

    void Water::changeCell(const MWWorld::CellStore* store)
    {
        bool isInterior = !store->getCell()->isExterior();
        bool wasInterior = mInterior;
        // OT3-2699: Mournhold's open-air cells are interiors with a sky and the real sun: its glint stays on their water.
        mUnderRoof = isInterior && !store->getCell()->isQuasiExterior();
        if (!isInterior)
        {
            mWaterNode->setPosition(
                getSceneNodeCoordinates(store->getCell()->getGridX(), store->getCell()->getGridY()));
            mInterior = false;
        }
        else
        {
            mWaterNode->setPosition(osg::Vec3f(0, 0, mTop));
            mInterior = true;
        }
        if (mInterior != wasInterior && mReflection)
            mReflection->setInterior(mInterior);
        if (mInterior != wasInterior && mRefraction)
            mRefraction->setInterior(mInterior);
#ifdef __EMSCRIPTEN__
        // OT3-1692: the reflection size and the blur define depend on interior/exterior; rebuild on the
        // switch (a load screen, never per frame).
        if (mInterior != wasInterior && mReflection)
            updateWaterMaterial();
#endif
    }

    bool Water::reflectionIsSkyOnly() const
    {
        return !mInterior && Settings::water().mReflectionDetail <= 0;
    }

    void Water::setHeight(const float height)
    {
        mTop = height;

        mSimulation->setWaterHeight(height);

        osg::Vec3f pos = mWaterNode->getPosition();
        pos.z() = height;
        mWaterNode->setPosition(pos);

        if (mReflection)
            mReflection->setWaterLevel(mTop);
        if (mRefraction)
            mRefraction->setWaterLevel(mTop);
    }

    void Water::setLook(const Look& look)
    {
        if (mRainSettingsUpdater)
            mRainSettingsUpdater->setLook(look);
    }

    void Water::setRainIntensity(float rainIntensity)
    {
        if (mRainSettingsUpdater)
            mRainSettingsUpdater->setRainIntensity(rainIntensity);
    }

    // OT3-1248: every frame, as a swimmer does; the ripple map takes them at its next step, and none lets it sleep.
    template <std::size_t Most>
    void Water::stirWaterfalls()
    {
        const osg::Vec3f player = MWMechanics::getPlayer().getRefData().getPosition().asVec3(); // the map's middle
        FallFoot::Nearest<Most> falls(player.x(), player.y(), mTop, FallFoot::sRingFrom, FallFoot::sRingTo);
        for (const Waterfall& waterfall : mWaterfalls)
            falls.add(waterfall.mFall);
        const std::size_t count = falls.finish();
        for (std::size_t i = 0; i < count; ++i)
        {
            const FallFoot::Fall& fall = falls.at(i).mFall;
            const RippleBody::Stamp stamp
                = FallFoot::ring(fall, falls.at(i).mShare, mFallTime, mRipples->mRipples->getWorldScaleFactor());
            mRipples->emit(osg::Vec3f(fall.mX, fall.mY, 0.f), stamp.mRadius, stamp.mStrength);
        }
    }

    void Water::update(float dt, bool paused)
    {
        if (!paused)
        {
            mSimulation->update(dt);
            if (mRipples && Settings::water().mWebFallRipples && !mWaterfalls.empty())
            {
                mFallTime += dt;
                if (mRipples->mRipples->getRTTSize() <= 512)
                    stirWaterfalls<FallFoot::sRingsLow>();
                else
                    stirWaterfalls<FallFoot::sRings>();
            }
        }

        if (mRipples)
        {
            mRipples->setPaused(paused);
        }
    }

    void Water::updateVisible()
    {
        bool visible = mEnabled && mToggled;
        mWaterNode->setNodeMask(visible ? ~0u : 0u);
        if (mRefraction)
            mRefraction->setNodeMask(visible ? Mask_RenderToTexture : 0u);
        if (mReflection)
            mReflection->setNodeMask(visible ? Mask_RenderToTexture : 0u);
        if (mRipples)
            mRipples->setNodeMask(visible ? Mask_RenderToTexture : 0u);
        mSimulation->setWaterShown(visible); // OT3-1207
    }

    bool Water::toggle()
    {
        mToggled = !mToggled;
        updateVisible();
        return mToggled;
    }

    bool Water::isUnderwater(const osg::Vec3f& pos) const
    {
        return pos.z() < mTop && mToggled && mEnabled;
    }

    osg::Vec3f Water::getSceneNodeCoordinates(int gridX, int gridY)
    {
        return osg::Vec3f(static_cast<float>(gridX * Constants::CellSizeInUnits + (Constants::CellSizeInUnits / 2)),
            static_cast<float>(gridY * Constants::CellSizeInUnits + (Constants::CellSizeInUnits / 2)), mTop);
    }

    void Water::addEmitter(const MWWorld::Ptr& ptr, float scale, float force)
    {
        mSimulation->addEmitter(ptr, scale, force);
    }

    void Water::removeEmitter(const MWWorld::Ptr& ptr)
    {
        mSimulation->removeEmitter(ptr);
    }

    void Water::updateEmitterPtr(const MWWorld::Ptr& old, const MWWorld::Ptr& ptr)
    {
        mSimulation->updateEmitterPtr(old, ptr);
    }

    void Water::emitRipple(const osg::Vec3f& pos)
    {
        mSimulation->emitRipple(pos);
        mSimulation->splashAt(BodySplash::kArrow, pos); // OT3-1207
    }

    void Water::boltMoved(const osg::Vec3f& before, const osg::Vec3f& after)
    {
        const float way = BodySplash::through(before.z(), after.z(), mSimulation->getWaterHeight());
        if (way >= 0.f)
            mSimulation->splashAt(BodySplash::kBolt, before + (after - before) * way);
    }

    void Water::removeCell(const MWWorld::CellStore* store)
    {
        mSimulation->removeCell(store);
        std::erase_if(mWaterfalls, [&](const Waterfall& waterfall) { return waterfall.mPtr.getCell() == store; });
    }

    void Water::addWaterfall(const MWWorld::Ptr& ptr, std::string_view model)
    {
        if (!Settings::water().mWebFallFoam && !Settings::water().mWebFallRipples)
            return;
        const FallFoot::Foot* foot = FallFoot::find(model);
        if (foot == nullptr)
            return;
        const ESM::Position& at = ptr.getRefData().getPosition();
        mWaterfalls.push_back(
            { ptr, FallFoot::place(*foot, at.pos[0], at.pos[1], at.pos[2], at.rot[2], ptr.getCellRef().getScale()) });
    }

    void Water::removeWaterfall(const MWWorld::Ptr& ptr)
    {
        std::erase_if(mWaterfalls, [&](const Waterfall& waterfall) { return waterfall.mPtr == ptr; });
    }

    void Water::clearRipples()
    {
        mSimulation->clear();
    }

    void Water::setSceneFog(float start, float end, const osg::Vec4f& color)
    {
        if (mReflection)
            mReflection->setSceneFog(start, end, color);
    }

    void Water::setSkyCurve(float number)
    {
        if (mReflection)
            mReflection->setSkyCurve(number);
    }

    void Water::showWorld(bool show)
    {
        if (mReflection)
            mReflection->showWorld(show);
        if (mRefraction)
            mRefraction->showWorld(show);
        mShowWorld = show;
    }

}
