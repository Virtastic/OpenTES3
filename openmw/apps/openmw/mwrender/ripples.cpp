// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#include "ripples.hpp"

#include <osg/Geometry>
#include <osg/Texture2D>
#include <osgUtil/CullVisitor>

#include <components/debug/debuglog.hpp>
#include <components/resource/imagemanager.hpp>
#include <components/resource/resourcesystem.hpp>
#include <components/resource/scenemanager.hpp>
#include <components/sceneutil/color.hpp>
#include <components/sceneutil/depth.hpp>
#include <components/sceneutil/glextensions.hpp>
#include <components/sceneutil/rendertargets.hpp>
#include <components/sceneutil/teststill.hpp>
#include <components/settings/values.hpp>
#include <components/shader/shadermanager.hpp>

#include "../mwworld/ptr.hpp"

#include "../mwmechanics/actorutil.hpp"

#include "vismask.hpp"

namespace MWRender
{
    RipplesSurface::RipplesSurface(Resource::ResourceSystem* resourceSystem)
        : osg::Geometry()
        , mResourceSystem(resourceSystem)
        , mLayout(RippleStep::layoutFor(Settings::water().mRippleMapSize))
        , mSleepEnabled(Settings::water().mWebRippleSleep)
        , mFixedStep(Settings::water().mWebRippleFixedStep)
    {
        setUseDisplayList(false);
        setUseVertexBufferObjects(true);

        osg::ref_ptr<osg::Vec3Array> verts = new osg::Vec3Array;
        verts->push_back(osg::Vec3f(-1, -1, 0));
        verts->push_back(osg::Vec3f(-1, 3, 0));
        verts->push_back(osg::Vec3f(3, -1, 0));

        setVertexArray(verts);

        setCullingActive(false);

        addPrimitiveSet(new osg::DrawArrays(osg::PrimitiveSet::TRIANGLES, 0, 3));

#ifdef __APPLE__
        // we can not trust Apple :)
        mUseCompute = false;
#else
        constexpr float minimumGLVersionRequiredForCompute = 4.4f;
        osg::GLExtensions& exts = SceneUtil::getGLExtensions();
        mUseCompute = exts.glVersion >= minimumGLVersionRequiredForCompute
            && exts.glslLanguageVersion >= minimumGLVersionRequiredForCompute;
#endif

        for (size_t i = 0; i < mState.size(); ++i)
        {
            osg::ref_ptr<osg::StateSet> stateset = new osg::StateSet;
            // bindings are set in the compute shader
            if (!mUseCompute)
                stateset->addUniform(new osg::Uniform("imageIn", 0));

            stateset->addUniform(new osg::Uniform("offset", osg::Vec2f()));
            stateset->addUniform(new osg::Uniform("positionCount", 0));
            stateset->addUniform(new osg::Uniform(osg::Uniform::Type::FLOAT_VEC4, "positions", 100));
            stateset->addUniform(new osg::Uniform("rippleReset", 0)); // OT3-1174
            stateset->setAttributeAndModes(new osg::Viewport(0, 0, static_cast<int>(mLayout.mSize), static_cast<int>(mLayout.mSize)));
            mState[i].mStateset = stateset;
        }
        // OT3-1180: the extra steps' blobber: no stamps, no shift, no reset (a copy of the field).
        osg::ref_ptr<osg::StateSet> copyStateset = new osg::StateSet;
        copyStateset->addUniform(new osg::Uniform("offset", osg::Vec2f()));
        copyStateset->addUniform(new osg::Uniform("positionCount", 0));
        copyStateset->addUniform(new osg::Uniform("rippleReset", 0));
        for (State& state : mState)
            state.mCopyStateset = copyStateset;

        for (size_t i = 0; i < mTextures.size(); ++i)
        {
            osg::ref_ptr<osg::Texture2D> texture = new osg::Texture2D;
            texture->setSourceFormat(GL_RGBA);
            texture->setInternalFormat(GL_RGBA16F);
#ifdef __EMSCRIPTEN__
            // WebGL2: RGBA16F requires an explicit FLOAT/HALF_FLOAT source type (the default
            // UNSIGNED_BYTE is an invalid combination -> the texture never allocates and the
            // ripples FBO draws fail every frame with "attachment has zero size").
            // CLAMP_TO_BORDER is also not in ES 3.00 core; edge clamp with the shader's own
            // coordinate clipping is equivalent here.
            texture->setSourceType(GL_FLOAT);
            texture->setFilter(osg::Texture2D::MIN_FILTER, osg::Texture::LINEAR);
            texture->setFilter(osg::Texture2D::MAG_FILTER, osg::Texture::LINEAR);
            texture->setWrap(osg::Texture::WRAP_S, osg::Texture::CLAMP_TO_EDGE);
            texture->setWrap(osg::Texture::WRAP_T, osg::Texture::CLAMP_TO_EDGE);
#else
            texture->setFilter(osg::Texture2D::MIN_FILTER, osg::Texture::LINEAR);
            texture->setFilter(osg::Texture2D::MAG_FILTER, osg::Texture::LINEAR);
            texture->setWrap(osg::Texture::WRAP_S, osg::Texture::CLAMP_TO_BORDER);
            texture->setWrap(osg::Texture::WRAP_T, osg::Texture::CLAMP_TO_BORDER);
            texture->setBorderColor(osg::Vec4(0, 0, 0, 0));
#endif
            texture->setTextureSize(static_cast<int>(mLayout.mSize), static_cast<int>(mLayout.mSize));

            mTextures[i] = texture;

            mFBOs[i] = new osg::FrameBufferObject;
            mFBOs[i]->setAttachment(osg::Camera::COLOR_BUFFER0, osg::FrameBufferAttachment(mTextures[i]));
        }

        if (mUseCompute)
            setupComputePipeline();
        else
            setupFragmentPipeline();

        if (mProgramBlobber != nullptr)
        {
            [[maybe_unused]] static const bool pipelineLogged = [&] {
                if (mUseCompute)
                    Log(Debug::Info) << "Initialized compute shader pipeline for water ripples";
                else
                    Log(Debug::Info) << "Initialized fallback fragment shader pipeline for water ripples";
                return true;
            }();
        }

        setCullCallback(new osg::NodeCallback);
        setUpdateCallback(new osg::NodeCallback);
    }

    void RipplesSurface::setupFragmentPipeline()
    {
        auto& shaderManager = mResourceSystem->getSceneManager()->getShaderManager();

        Shader::ShaderManager::DefineMap defineMap = { { "rippleMapSize", std::to_string(mLayout.mSize) + ".0" } };

        osg::ref_ptr<osg::Shader> vertex = shaderManager.getShader("fullscreen_tri.vert", {}, osg::Shader::VERTEX);
        osg::ref_ptr<osg::Shader> blobber
            = shaderManager.getShader("ripples_blobber.frag", defineMap, osg::Shader::FRAGMENT);
        osg::ref_ptr<osg::Shader> simulate
            = shaderManager.getShader("ripples_simulate.frag", defineMap, osg::Shader::FRAGMENT);
        if (vertex == nullptr || blobber == nullptr || simulate == nullptr)
        {
            Log(Debug::Error) << "Failed to load shaders required for fragment shader ripple pipeline";
            return;
        }

        mProgramBlobber = shaderManager.getProgram(vertex, std::move(blobber));
        mProgramSimulation = shaderManager.getProgram(std::move(vertex), std::move(simulate));
    }

    void RipplesSurface::setupComputePipeline()
    {
        auto& shaderManager = mResourceSystem->getSceneManager()->getShaderManager();

        osg::ref_ptr<osg::Shader> blobber
            = shaderManager.getShader("core/ripples_blobber.comp", {}, osg::Shader::COMPUTE);
        osg::ref_ptr<osg::Shader> simulate
            = shaderManager.getShader("core/ripples_simulate.comp", {}, osg::Shader::COMPUTE);
        if (blobber == nullptr || simulate == nullptr)
        {
            Log(Debug::Error) << "Failed to load shaders required for compute shader ripple pipeline";
            return;
        }

        mProgramBlobber = shaderManager.getProgram(nullptr, std::move(blobber));
        mProgramSimulation = shaderManager.getProgram(nullptr, std::move(simulate));
    }

    void RipplesSurface::updateState(const osg::FrameStamp& frameStamp, State& state)
    {
        state.mPaused = mPaused;
        state.mReset = false;

        if (mPaused)
            return;

        const double updateFrequency = mLayout.mFrequency; // OT3-1174: 30 Hz with the 512 map
        const float worldScale = mLayout.mWorldScale;
        const float size = static_cast<float>(mLayout.mSize);

        const double simulationTime = frameStamp.getSimulationTime();
        double frameDuration = simulationTime - mLastSimulationTime;
        mLastSimulationTime = simulationTime;

#ifdef OMW_TEST_HOOKS
        // OT3-1193: a hold begins with a flat map, and one wake of its own stirs it instead of whoever is in the water.
        if (const auto& still = SceneUtil::TestStill::clock(); still.held())
        {
            static int sStillRun = 0;
            if (sStillRun != still.run())
            {
                sStillRun = still.run();
                mAsleep = true;
                mRemainingWaveTime = 0;
                frameDuration = 1.5 / updateFrequency; // the one step that clears the map
            }
            mPositionCount = 0;
            const osg::Vec3f from = MWMechanics::getPlayer().getRefData().getPosition().asVec3();
            if (SceneUtil::TestStill::Spot spot; still.wake(spot))
                emit(osg::Vec3f(from.x() + spot.mX, from.y() + spot.mY, 0.f), 12.f, 1.f);
            mLastStampTime = simulationTime; // the map does not fall asleep
        }
#endif

        // OT3-1174 (WR1): every exterior has water, so the two full-map passes ran on every
        // exterior frame, away from any water too. With no stamp for kSleepAfter seconds the
        // field has decayed below 1%: skip both passes until the next stamp.
        if (mPositionCount > 0)
            mLastStampTime = simulationTime;
        if (mSleepEnabled && RippleStep::asleep(simulationTime, mLastStampTime))
        {
            mAsleep = true;
            mRemainingWaveTime = 0;
            state.mPaused = true;
            return;
        }

        // OT3-1180 (WR2): as many steps as the map's clock owes (at most two), not one a frame
        // whenever a tick is due: below the map's rate the rings spread at the frame rate's share
        // of their speed (38 units/s instead of 79 at 29 fps) and lingered as long again.
        state.mSteps = RippleStep::stepsFor(mRemainingWaveTime, frameDuration, updateFrequency, mFixedStep);
        if (state.mSteps == 0)
        {
            state.mPaused = true;
            return;
        }

        const MWWorld::Ptr player = MWMechanics::getPlayer();
        const ESM::Position& playerPos = player.getRefData().getPosition();

        mCurrentPlayerPos
            = osg::Vec2f(std::floor(playerPos.pos[0] / worldScale), std::floor(playerPos.pos[1] / worldScale));
        osg::Vec2f offset = mCurrentPlayerPos - mLastPlayerPos;
        mLastPlayerPos = mCurrentPlayerPos;

        if (mAsleep)
        {
            // Waking: the field is a sleep old and shifted by everything the player travelled
            // since. The blobber writes zeros (rippleReset on WebGL2; its reads off the map on the
            // compute paths, which load 0 there) and stamps nothing, the simulation copies them:
            // both textures clear. The stamps come again next frame (an emitter emits every frame).
            mAsleep = false;
            state.mReset = true;
            offset = osg::Vec2f(4.f * size, 4.f * size);
            mPositionCount = 0;
        }
        state.mStateset->getUniform("rippleReset")->set(state.mReset ? 1 : 0);

        state.mStateset->getUniform("positionCount")->set(static_cast<int>(mPositionCount));
        state.mStateset->getUniform("offset")->set(offset);

        osg::Uniform* const positions = state.mStateset->getUniform("positions");

        for (std::size_t i = 0; i < mPositionCount; ++i)
        {
            const osg::Vec4f& stamp = mPositions[i];
            osg::Vec3f pos = osg::Vec3f(stamp.x(), stamp.y(), stamp.z())
                - osg::Vec3f(mCurrentPlayerPos.x() * worldScale, mCurrentPlayerPos.y() * worldScale, 0.0)
                + osg::Vec3f(size * worldScale / 2, size * worldScale / 2, 0.0);
            pos /= worldScale;
            positions->setElement(static_cast<unsigned>(i), osg::Vec4f(pos, stamp.w()));
        }
        positions->dirty();

        mPositionCount = 0;
    }

    void RipplesSurface::traverse(osg::NodeVisitor& nv)
    {
        const osg::FrameStamp* const frameStamp = nv.getFrameStamp();

        if (frameStamp == nullptr)
            return;

        if (nv.getVisitorType() == osg::NodeVisitor::CULL_VISITOR)
            updateState(*frameStamp, mState[frameStamp->getFrameNumber() % 2]);

        osg::Geometry::traverse(nv);
    }

    void RipplesSurface::drawImplementation(osg::RenderInfo& renderInfo) const
    {
        if (mProgramBlobber == nullptr || mProgramSimulation == nullptr)
            return;

        osg::State& state = *renderInfo.getState();
        const std::size_t currentFrame = state.getFrameStamp()->getFrameNumber() % 2;
        const State& frameState = mState[currentFrame];
        if (frameState.mPaused)
        {
            return;
        }

        osg::GLExtensions& ext = *state.get<osg::GLExtensions>();
        const unsigned contextID = state.getContextID();

        const auto bindImage = [&](osg::Texture2D* texture, GLuint index, GLenum access) {
            osg::Texture::TextureObject* to = texture->getTextureObject(contextID);
            if (!to || texture->isDirty(contextID))
            {
                state.applyTextureAttribute(index, texture);
                to = texture->getTextureObject(contextID);
            }
            ext.glBindImageTexture(index, to->id(), 0, GL_FALSE, 0, access, GL_RGBA16F);
        };

        const auto applyUniforms = [&] {
            for (const auto& [name, stack] : state.getUniformMap())
            {
                if (!stack.uniformVec.empty())
                    state.getLastAppliedProgramObject()->apply(*(stack.uniformVec.back().first));
            }
        };
        const GLuint groups = static_cast<GLuint>(mLayout.mSize / 16);

        if (!mUseCompute)
            for (const osg::ref_ptr<osg::Texture2D>& texture : mTextures)
                SceneUtil::makeTarget(state, texture.get()); // OT3-3289: not by the framebuffers below

        state.pushStateSet(frameState.mStateset);
        // OT3-1180: one step = the blobber (texture 0 -> 1) and the simulation (1 -> 0), so the
        // field always ends in texture 0, which the water samples. The first step's blobber blots in
        // the frame's spawners; a further step's (mCopyStateset on top) only copies the field.
        for (int step = 0; step < frameState.mSteps; ++step)
        {
            if (step == 1)
            {
                state.pushStateSet(frameState.mCopyStateset);
                state.apply();
            }
            else if (step == 0)
                state.apply();

            // PASS: Blot in all ripple spawners
            state.applyAttribute(mProgramBlobber);
            applyUniforms();

            if (mUseCompute)
            {
                bindImage(mTextures[1], 0, GL_WRITE_ONLY_ARB);
                bindImage(mTextures[0], 1, GL_READ_ONLY_ARB);

                ext.glDispatchCompute(groups, groups, 1);
                ext.glMemoryBarrier(GL_ALL_BARRIER_BITS);
            }
            else
            {
                mFBOs[1]->apply(state, osg::FrameBufferObject::DRAW_FRAMEBUFFER);
                state.applyTextureAttribute(0, mTextures[0]);
                osg::Geometry::drawImplementation(renderInfo);
            }

            // PASS: Wave simulation
            state.applyAttribute(mProgramSimulation);
            applyUniforms();

            if (mUseCompute)
            {
                bindImage(mTextures[0], 0, GL_WRITE_ONLY_ARB);
                bindImage(mTextures[1], 1, GL_READ_ONLY_ARB);

                ext.glDispatchCompute(groups, groups, 1);
                ext.glMemoryBarrier(GL_ALL_BARRIER_BITS);
            }
            else
            {
                mFBOs[0]->apply(state, osg::FrameBufferObject::DRAW_FRAMEBUFFER);
                state.applyTextureAttribute(0, mTextures[1]);
                osg::Geometry::drawImplementation(renderInfo);
            }
        }
        if (frameState.mSteps > 1)
            state.popStateSet();

        state.popStateSet();
    }

    osg::Texture* RipplesSurface::getColorTexture() const
    {
        return mTextures[0];
    }

    void RipplesSurface::emit(const osg::Vec3f pos, float sizeInCellUnits, float strength)
    {
        // Emitted positions are reset every frame, don't bother wrapping around when out of buffer space
        if (mPositionCount >= mPositions.size())
        {
            return;
        }

        mPositions[mPositionCount] = osg::Vec4f(pos.x(), pos.y(), sizeInCellUnits, strength);

        mPositionCount++;
    }

    void RipplesSurface::releaseGLObjects(osg::State* state) const
    {
        for (const auto& tex : mTextures)
            tex->releaseGLObjects(state);
        for (const auto& fbo : mFBOs)
            fbo->releaseGLObjects(state);

        if (mProgramBlobber)
            mProgramBlobber->releaseGLObjects(state);
        if (mProgramSimulation)
            mProgramSimulation->releaseGLObjects(state);
    }

    Ripples::Ripples(Resource::ResourceSystem* resourceSystem)
        : osg::Camera()
        , mRipples(new RipplesSurface(resourceSystem))
    {
        getOrCreateStateSet()->setMode(GL_DEPTH_TEST, osg::StateAttribute::OFF);
        setRenderOrder(osg::Camera::PRE_RENDER);
        setReferenceFrame(osg::Camera::ABSOLUTE_RF);
        setNodeMask(Mask_RenderToTexture);
        setClearMask(GL_NONE);
        setViewport(0, 0, static_cast<int>(mRipples->getRTTSize()), static_cast<int>(mRipples->getRTTSize()));
        addChild(mRipples);
        setCullingActive(false);
        setImplicitBufferAttachmentMask(0, 0);
    }

    osg::Texture* Ripples::getColorTexture() const
    {
        return mRipples->getColorTexture();
    }

    void Ripples::emit(const osg::Vec3f pos, float sizeInCellUnits, float strength)
    {
        mRipples->emit(pos, sizeInCellUnits, strength);
    }

    void Ripples::setPaused(bool paused)
    {
        mRipples->setPaused(paused);
    }
}
