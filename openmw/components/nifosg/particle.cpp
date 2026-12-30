#include "particle.hpp"

#include <algorithm>
#include <cmath>
#include <limits>
#include <optional>
#include <vector>

#include <osg/Geometry>
#include <osg/Material>
#include <osg/MatrixTransform>
#include <osg/ValueObject>
#include <osg/Viewport>

#include <osgParticle/ModularProgram>
#include <osgParticle/ParticleSystemUpdater>

#include <osgUtil/CullVisitor>

#include <components/debug/debuglog.hpp>
#include <components/misc/rng.hpp>
#include <components/nif/data.hpp>
#include <components/sceneutil/morphgeometry.hpp>
#include <components/sceneutil/riggeometry.hpp>
#include <components/sceneutil/webclamps.hpp>

#include "leastsize.hpp"
#include "upnormal.hpp"

namespace
{
    /// Further than anybody walks between two steps: the object was put somewhere else.
    constexpr double sLongestWay = 300.0;

    /// OT3-1720: the particle system of this modifier is taking a step that makes up for skipped ones.
    bool isLongStep(osgParticle::Program* program)
    {
        auto* partsys = dynamic_cast<NifOsg::ParticleSystem*>(program->getParticleSystem());
        return partsys && partsys->getRest().isLongStep();
    }

    /// OT3-1195: osgParticle has no way to set these two.
    struct ParticleLook : public osgParticle::Particle
    {
        static float& size(osgParticle::Particle& particle) { return particle.*(&ParticleLook::_current_size); }
        static float& alpha(osgParticle::Particle& particle) { return particle.*(&ParticleLook::_current_alpha); }
    };

    class FindFirstGeometry : public osg::NodeVisitor
    {
    public:
        FindFirstGeometry()
            : osg::NodeVisitor(osg::NodeVisitor::TRAVERSE_ALL_CHILDREN)
            , mGeometry(nullptr)
        {
        }

        void apply(osg::Node& node) override
        {
            if (mGeometry)
                return;

            traverse(node);
        }

        void apply(osg::Drawable& drawable) override
        {
            if (auto morph = dynamic_cast<SceneUtil::MorphGeometry*>(&drawable))
            {
                mGeometry = morph->getSourceGeometry();
                return;
            }
            else if (auto rig = dynamic_cast<SceneUtil::RigGeometry*>(&drawable))
            {
                mGeometry = rig->getSourceGeometry();
                return;
            }

            traverse(drawable);
        }

        void apply(osg::Geometry& geometry) override { mGeometry = &geometry; }

        osg::Geometry* mGeometry;
    };

    class LocalToWorldAccumulator : public osg::NodeVisitor
    {
    public:
        LocalToWorldAccumulator(osg::Matrix& matrix)
            : osg::NodeVisitor()
            , mMatrix(matrix)
        {
        }

        virtual void apply(osg::Transform& transform)
        {
            if (&transform != mLastAppliedTransform)
            {
                mLastAppliedTransform = &transform;
                mLastMatrix = mMatrix;
            }
            transform.computeLocalToWorldMatrix(mMatrix, this);
        }

        void accumulate(const osg::NodePath& path)
        {
            if (path.empty())
                return;

            size_t i = path.size();

            for (auto rit = path.rbegin(); rit != path.rend(); rit++, --i)
            {
                const osg::Camera* camera = (*rit)->asCamera();
                if (camera
                    && (camera->getReferenceFrame() != osg::Transform::RELATIVE_RF || camera->getParents().empty()))
                    break;
            }

            for (; i < path.size(); ++i)
                path[i]->accept(*this);
        }

        osg::Matrix& mMatrix;
        std::optional<osg::Matrix> mLastMatrix;
        osg::Transform* mLastAppliedTransform = nullptr;
    };
}

namespace NifOsg
{

    ParticleSystem::ParticleSystem()
        : osgParticle::ParticleSystem()
        , mQuota(std::numeric_limits<int>::max())
    {
        mNormalArray = new osg::Vec3Array(1);
        mNormalArray->setBinding(osg::Array::BIND_OVERALL);
        (*mNormalArray.get())[0] = osg::Vec3(0.3f, 0.3f, 0.3f);
    }

    ParticleSystem::ParticleSystem(const ParticleSystem& copy, const osg::CopyOp& copyop)
        : osgParticle::ParticleSystem(copy, copyop)
        , mQuota(copy.mQuota)
        , mLeastPixels(copy.mLeastPixels)
        , mFacesUp(copy.mFacesUp)
    {
        mNormalArray = new osg::Vec3Array(1);
        mNormalArray->setBinding(osg::Array::BIND_OVERALL);
        (*mNormalArray.get())[0] = osg::Vec3(0.3f, 0.3f, 0.3f);

        // For some reason the osgParticle constructor doesn't copy the particles
        for (int i = 0; i < copy.numParticles() - copy.numDeadParticles(); ++i)
            ParticleSystem::createParticle(copy.getParticle(i));
    }

    void ParticleSystem::setQuota(int quota)
    {
        mQuota = quota;
    }

    void ParticleSystem::removeOver(double dt)
    {
        for (int i = 0; i < numParticles(); ++i)
        {
            osgParticle::Particle* particle = getParticle(i);
            if (!particle->isAlive() || !ParticleRest::isOver(particle->getAge(), particle->getLifeTime(), dt))
                continue;
            // It is dead only once it has been updated.
            particle->kill();
            particle->update(0.0, true);
            reuseParticle(i);
        }
    }

    void RestUnseenParticles::operator()(osg::Node* node, osg::NodeVisitor* nv)
    {
        osgParticle::ParticleSystemUpdater* updater = dynamic_cast<osgParticle::ParticleSystemUpdater*>(node);
        ParticleSystem* partsys = nullptr;
        if (updater)
            partsys = updater->getNumParticleSystems() == 1 ? dynamic_cast<ParticleSystem*>(updater->getParticleSystem(0))
                                                            : nullptr;
        else if (auto* processor = dynamic_cast<osgParticle::ParticleProcessor*>(node))
            partsys = dynamic_cast<ParticleSystem*>(processor->getParticleSystem());

        const osg::FrameStamp* stamp = nv->getFrameStamp();
        if (!partsys || !stamp)
        {
            traverse(node, nv);
            return;
        }

        ParticleRest& rest = partsys->getRest();
        const unsigned int frame = stamp->getFrameNumber();
        // What is not visited keeps its last time, so its next step is as long as all that it has missed.
        if (rest.run(frame, stamp->getSimulationTime()))
        {
            traverse(node, nv);
            if (updater)
                rest.setAged();
        }

        if (!updater)
            return;
        // The updater stands beside what is drawn (the system, or the transform that keeps it in the world), so the camera's
        // frustum is the one the cull visitor holds against it next.
        const osg::Node* drawn = partsys;
        const osg::NodePath& path = nv->getNodePath();
        if (partsys->getNumParents() == 1 && path.size() > 1 && partsys->getParent(0) != path[path.size() - 2])
            drawn = partsys->getParent(0);
        bool visible = true;
        osgUtil::CullVisitor* cv = nv->asCullVisitor();
        if (cv && !(nv->validNodeMask(*drawn) && nv->validNodeMask(*partsys)))
            visible = false; // a camera that draws no particles
        else if (cv)
        {
            osg::BoundingSphere bound = drawn->getBound();
            if (bound.valid())
            {
                bound.radius() += ParticleRest::sMargin;
                visible = !cv->isCulled(bound);
            }
        }
        rest.look(frame, visible);
    }

    void ParticleSystem::setNormal(const osg::Vec3f& normal)
    {
        (*mNormalArray)[0] = normal;
        mNormalArray->dirty();
    }

    osgParticle::Particle* ParticleSystem::createParticle(const osgParticle::Particle* ptemplate)
    {
        if (numParticles() - numDeadParticles() < mQuota)
            return osgParticle::ParticleSystem::createParticle(ptemplate);
        return nullptr;
    }

    void ParticleSystem::drawImplementation(osg::RenderInfo& renderInfo) const
    {
        // OT3-1526: one normal for all of them is a constant, as osg::Geometry gives it, with vertex array objects too. As an
        // array it had no buffer: osgParticle switched it off again before it drew, or, while there was no particle yet, returned
        // without; then emscripten took the next things drawn (rocks, walls, land) to have their normals in memory as well, tied a
        // buffer of one byte to their vertex array objects for good, and they stayed black.
        osg::State& state = *renderInfo.getState();
        turnNormal(state);
        osg::AttributeDispatchers& constants = state.getAttributeDispatchers();
        constants.reset();
        constants.setUseVertexAttribAlias(state.getUseVertexAttributeAliasing());
        constants.activateNormalArray(mNormalArray);
        const float wider = getWiden(state);
        if (wider <= 1.f)
        {
            osgParticle::ParticleSystem::drawImplementation(renderInfo);
            return;
        }
        // OT3-1195: OSG makes the quads from the particles as they are, so they are wider and dimmer for this one draw. Only on the web
        // (nifloader.cpp asks for it), where nothing else runs beside it.
        static thread_local std::vector<osg::Vec2f> sKept;
        sKept.clear();
        ParticleSystem& self = const_cast<ParticleSystem&>(*this);
        const float dim = LeastSize::dim(wider);
        for (int i = 0; i < numParticles(); ++i)
        {
            float& size = ParticleLook::size(*self.getParticle(i));
            float& alpha = ParticleLook::alpha(*self.getParticle(i));
            sKept.emplace_back(size, alpha);
            size *= wider;
            alpha *= dim;
        }
        osgParticle::ParticleSystem::drawImplementation(renderInfo);
        for (int i = 0; i < numParticles(); ++i)
        {
            ParticleLook::size(*self.getParticle(i)) = sKept[i].x();
            ParticleLook::alpha(*self.getParticle(i)) = sKept[i].y();
        }
    }

    void ParticleSystem::turnNormal(const osg::State& state) const
    {
        if (!mFacesUp)
            return;
        const auto [x, y, z] = upNormal(state.getModelViewMatrix(), state.getInitialViewMatrix());
        const osg::Vec3f up(x, y, z);
        if (up.length2() == 0.f || (*mNormalArray)[0] == up)
            return;
        (*mNormalArray)[0] = up;
        mNormalArray->dirty();
    }

    float ParticleSystem::getWiden(const osg::State& state) const
    {
        if (mLeastPixels <= 0.f)
            return 1.f;
        const osg::Viewport* viewport = state.getCurrentViewport();
        const osg::Matrixd& projection = state.getProjectionMatrix();
        const osg::BoundingBox& box = getBoundingBox();
        // A map is drawn without perspective: nothing is far off there.
        if (!viewport || !box.valid() || projection(2, 3) == 0.0)
            return 1.f;
        const osg::Matrixd& modelView = state.getModelViewMatrix();
        const double scale = osg::Vec3d(modelView(0, 0), modelView(0, 1), modelView(0, 2)).length();
        const double focal = std::abs(projection(1, 1)) * viewport->height() * 0.5;
        const double depth = -(osg::Vec3d(box.center()) * modelView).z();
        return LeastSize::widen(mLeastPixels, getDefaultParticleTemplate().getSizeRange().maximum,
            static_cast<float>(scale), static_cast<float>(focal), static_cast<float>(depth));
    }

    void InverseWorldMatrix::operator()(osg::MatrixTransform* node, osg::NodeVisitor* nv)
    {
        osg::NodePath path = nv->getNodePath();
        path.pop_back();

        osg::Matrix mat = osg::computeLocalToWorld(path);
        mat.orthoNormalize(mat); // don't undo the scale
        mat.invert(mat);
        node->setMatrix(mat);

        traverse(node, nv);
    }

    ParticleShooter::ParticleShooter(float minSpeed, float maxSpeed, float horizontalDir, float horizontalAngle,
        float verticalDir, float verticalAngle, float lifetime, float lifetimeRandom)
        : mMinSpeed(minSpeed)
        , mMaxSpeed(maxSpeed)
        , mHorizontalDir(horizontalDir)
        , mHorizontalAngle(horizontalAngle)
        , mVerticalDir(verticalDir)
        , mVerticalAngle(verticalAngle)
        , mLifetime(lifetime)
        , mLifetimeRandom(lifetimeRandom)
    {
    }

    ParticleShooter::ParticleShooter()
        : mMinSpeed(0.f)
        , mMaxSpeed(0.f)
        , mHorizontalDir(0.f)
        , mHorizontalAngle(0.f)
        , mVerticalDir(0.f)
        , mVerticalAngle(0.f)
        , mLifetime(0.f)
        , mLifetimeRandom(0.f)
    {
    }

    ParticleShooter::ParticleShooter(const ParticleShooter& copy, const osg::CopyOp& copyop)
        : osgParticle::Shooter(copy, copyop)
    {
        mMinSpeed = copy.mMinSpeed;
        mMaxSpeed = copy.mMaxSpeed;
        mHorizontalDir = copy.mHorizontalDir;
        mHorizontalAngle = copy.mHorizontalAngle;
        mVerticalDir = copy.mVerticalDir;
        mVerticalAngle = copy.mVerticalAngle;
        mLifetime = copy.mLifetime;
        mLifetimeRandom = copy.mLifetimeRandom;
    }

    void ParticleShooter::shoot(osgParticle::Particle* particle) const
    {
        float hdir = mHorizontalDir + mHorizontalAngle * (2.f * Misc::Rng::rollClosedProbability() - 1.f);
        float vdir = mVerticalDir + mVerticalAngle * (2.f * Misc::Rng::rollClosedProbability() - 1.f);

        osg::Vec3f dir
            = (osg::Quat(vdir, osg::Vec3f(0, 1, 0)) * osg::Quat(hdir, osg::Vec3f(0, 0, 1))) * osg::Vec3f(0, 0, 1);

        float vel = mMinSpeed + (mMaxSpeed - mMinSpeed) * Misc::Rng::rollClosedProbability();
        particle->setVelocity(dir * vel);

        // Not supposed to set this here, but there doesn't seem to be a better way of doing it
        particle->setLifeTime(std::max(
            std::numeric_limits<float>::epsilon(), mLifetime + mLifetimeRandom * Misc::Rng::rollClosedProbability()));
    }

    GrowFadeAffector::GrowFadeAffector(float growTime, float fadeTime)
        : mGrowTime(growTime)
        , mFadeTime(fadeTime)
        , mCachedDefaultSize(0.f)
    {
    }

    GrowFadeAffector::GrowFadeAffector()
        : mGrowTime(0.f)
        , mFadeTime(0.f)
        , mCachedDefaultSize(0.f)
    {
    }

    GrowFadeAffector::GrowFadeAffector(const GrowFadeAffector& copy, const osg::CopyOp& copyop)
        : osgParticle::Operator(copy, copyop)
    {
        mGrowTime = copy.mGrowTime;
        mFadeTime = copy.mFadeTime;
        mCachedDefaultSize = copy.mCachedDefaultSize;
    }

    void GrowFadeAffector::beginOperate(osgParticle::Program* program)
    {
        mCachedDefaultSize = program->getParticleSystem()->getDefaultParticleTemplate().getSizeRange().minimum;
        mLongStep = isLongStep(program);
    }

    void GrowFadeAffector::operate(osgParticle::Particle* particle, double dt)
    {
        // OT3-1720: a step that makes up for skipped ones is drawn as it ends.
        const double age = mLongStep ? std::clamp(particle->getAge() + dt, 0.0, particle->getLifeTime()) : particle->getAge();
        float size = mCachedDefaultSize;
        if (age < mGrowTime && mGrowTime != 0.f)
            size *= static_cast<float>(age / mGrowTime);
        if (particle->getLifeTime() - age < mFadeTime && mFadeTime != 0.f)
            size *= static_cast<float>(particle->getLifeTime() - age) / mFadeTime;
        particle->setSizeRange(osgParticle::rangef(size, size));
    }

    ParticleColorAffector::ParticleColorAffector(const Nif::NiColorData* clrdata)
        : mData(clrdata->mKeyMap, osg::Vec4f(1, 1, 1, 1))
    {
    }

    ParticleColorAffector::ParticleColorAffector() {}

    ParticleColorAffector::ParticleColorAffector(const ParticleColorAffector& copy, const osg::CopyOp& copyop)
        : osgParticle::Operator(copy, copyop)
    {
        mData = copy.mData;
        mLift = copy.mLift;
    }

    void ParticleColorAffector::beginOperate(osgParticle::Program* program)
    {
        mLongStep = isLongStep(program);
    }

    void ParticleColorAffector::operate(osgParticle::Particle* particle, double dt)
    {
        assert(particle->getLifeTime() > 0);
        float time = static_cast<float>((particle->getAge() + (mLongStep ? dt : 0.0)) / particle->getLifeTime());
        osg::Vec4f color = mData.interpKey(time);
        float alpha = color.a();
        color.a() = 1.0f;
        if (mLift > 0.f)
            for (int i = 0; i < 3; ++i)
                color[i] = SceneUtil::WebClamps::plumeColour(color[i], mLift);

        particle->setColorRange(osgParticle::rangev4(color, color));
        particle->setAlphaRange(osgParticle::rangef(alpha, alpha));
    }

    GravityAffector::GravityAffector(const Nif::NiGravity* gravity)
        : mForce(gravity->mForce)
        , mType(gravity->mType)
        , mPosition(gravity->mPosition)
        , mDirection(gravity->mDirection)
        , mDecay(gravity->mDecay)
    {
    }

    GravityAffector::GravityAffector(const GravityAffector& copy, const osg::CopyOp& copyop)
        : osgParticle::Operator(copy, copyop)
    {
        mForce = copy.mForce;
        mType = copy.mType;
        mPosition = copy.mPosition;
        mDirection = copy.mDirection;
        mDecay = copy.mDecay;
        mCachedWorldPosition = copy.mCachedWorldPosition;
        mCachedWorldDirection = copy.mCachedWorldDirection;
    }

    void GravityAffector::beginOperate(osgParticle::Program* program)
    {
        bool absolute = (program->getReferenceFrame() == osgParticle::ParticleProcessor::ABSOLUTE_RF);

        // We don't need the position for Wind gravity, except if decay is being applied
        if (mType == Nif::ForceType::Point || mDecay != 0.f)
            mCachedWorldPosition = absolute ? program->transformLocalToWorld(mPosition) : mPosition;

        mCachedWorldDirection = absolute ? program->rotateLocalToWorld(mDirection) : mDirection;
        mCachedWorldDirection.normalize();
    }

    void GravityAffector::operate(osgParticle::Particle* particle, double dt)
    {
        const float magic = 1.6f;
        switch (mType)
        {
            case Nif::ForceType::Wind:
            {
                float decayFactor = 1.f;
                if (mDecay != 0.f)
                {
                    osg::Plane gravityPlane(mCachedWorldDirection, mCachedWorldPosition);
                    float distance = std::abs(gravityPlane.distance(particle->getPosition()));
                    decayFactor = std::exp(-1.f * mDecay * distance);
                }

                particle->addVelocity(mCachedWorldDirection * mForce * static_cast<float>(dt) * decayFactor * magic);

                break;
            }
            case Nif::ForceType::Point:
            {
                osg::Vec3f diff = mCachedWorldPosition - particle->getPosition();

                float decayFactor = 1.f;
                if (mDecay != 0.f)
                    decayFactor = std::exp(-1.f * mDecay * diff.length());

                diff.normalize();

                particle->addVelocity(diff * mForce * static_cast<float>(dt) * decayFactor * magic);
                break;
            }
        }
    }

    ParticleBomb::ParticleBomb(const Nif::NiParticleBomb* bomb)
        : mRange(bomb->mRange)
        , mStrength(bomb->mStrength)
        , mDecayType(bomb->mDecayType)
        , mSymmetryType(bomb->mSymmetryType)
        , mPosition(bomb->mPosition)
        , mDirection(bomb->mDirection)
    {
    }

    ParticleBomb::ParticleBomb(const ParticleBomb& copy, const osg::CopyOp& copyop)
        : osgParticle::Operator(copy, copyop)
    {
        mRange = copy.mRange;
        mStrength = copy.mStrength;
        mDecayType = copy.mDecayType;
        mSymmetryType = copy.mSymmetryType;
        mCachedWorldPosition = copy.mCachedWorldPosition;
        mCachedWorldDirection = copy.mCachedWorldDirection;
    }

    void ParticleBomb::beginOperate(osgParticle::Program* program)
    {
        bool absolute = (program->getReferenceFrame() == osgParticle::ParticleProcessor::ABSOLUTE_RF);

        mCachedWorldPosition = absolute ? program->transformLocalToWorld(mPosition) : mPosition;

        // We don't need the direction for Spherical bomb
        if (mSymmetryType != Nif::SymmetryType::Spherical)
        {
            mCachedWorldDirection = absolute ? program->rotateLocalToWorld(mDirection) : mDirection;
            mCachedWorldDirection.normalize();
        }
    }

    void ParticleBomb::operate(osgParticle::Particle* particle, double dt)
    {
        float decay = 1.f;
        osg::Vec3f explosionDir;

        osg::Vec3f particleDir = particle->getPosition() - mCachedWorldPosition;
        float distance = particleDir.length();
        particleDir.normalize();

        switch (mDecayType)
        {
            case Nif::DecayType::None:
                break;
            case Nif::DecayType::Linear:
                decay = 1.f - distance / mRange;
                break;
            case Nif::DecayType::Exponential:
                decay = std::exp(-distance / mRange);
                break;
        }

        if (decay <= 0.f)
            return;

        switch (mSymmetryType)
        {
            case Nif::SymmetryType::Spherical:
                explosionDir = particleDir;
                break;
            case Nif::SymmetryType::Cylindrical:
                explosionDir = particleDir - mCachedWorldDirection * (mCachedWorldDirection * particleDir);
                explosionDir.normalize();
                break;
            case Nif::SymmetryType::Planar:
                explosionDir = mCachedWorldDirection;
                if (explosionDir * particleDir < 0)
                    explosionDir = -explosionDir;
                break;
        }

        particle->addVelocity(explosionDir * mStrength * decay * static_cast<float>(dt));
    }

    Emitter::Emitter()
        : osgParticle::Emitter()
        , mFlags(0)
        , mGeometryEmitterTarget(std::nullopt)
    {
    }

    Emitter::Emitter(const Emitter& copy, const osg::CopyOp& copyop)
        : osgParticle::Emitter(copy, copyop)
        , mTargets(copy.mTargets)
        , mPlacer(copy.mPlacer)
        , mShooter(copy.mShooter)
        // need a deep copy because the remainder is stored in the object
        , mCounter(static_cast<osgParticle::Counter*>(copy.mCounter->clone(osg::CopyOp::DEEP_COPY_ALL)))
        , mFlags(copy.mFlags)
        , mGeometryEmitterTarget(copy.mGeometryEmitterTarget)
        , mEvenTrail(copy.mEvenTrail)
        , mCachedGeometryEmitter(copy.mCachedGeometryEmitter)
    {
    }

    Emitter::Emitter(const std::vector<int>& targets)
        : mTargets(targets)
        , mFlags(0)
        , mGeometryEmitterTarget(std::nullopt)
    {
    }

    void Emitter::emitParticles(double dt)
    {
        int n = mCounter->numParticlesToCreate(dt);
        if (mEvenTrail)
            mTrail.step(getCurrentTime(), dt);
        if (n == 0)
            return;

        osg::Matrix worldToPs;

        // maybe this could be optimized by halting at the lowest common ancestor of the particle and emitter nodes
        osg::NodePathList partsysNodePaths = getParticleSystem()->getParentalNodePaths();
        if (!partsysNodePaths.empty())
        {
            osg::Matrix psToWorld = osg::computeLocalToWorld(partsysNodePaths[0]);
            worldToPs = osg::Matrix::inverse(psToWorld);
        }

        const osg::Matrix& ltw = getLocalToWorldMatrix();
        osg::Matrix emitterToPs = ltw * worldToPs;
        // Before a node or a corner is picked by chance below: the way of the whole thing.
        const osg::Vec3d trail = mEvenTrail ? mTrail.move(emitterToPs.getTrans()) : osg::Vec3d();

        osg::ref_ptr<osg::Vec3Array> geometryVertices = nullptr;

        const bool useGeometryEmitter = mFlags & Nif::NiParticleSystemController::BSPArrayController_AtVertex;

        if (useGeometryEmitter || !mTargets.empty())
        {
            int recordIndex;

            if (useGeometryEmitter)
            {
                if (!mGeometryEmitterTarget.has_value())
                    return;

                recordIndex = mGeometryEmitterTarget.value();
            }
            else
            {
                size_t randomIndex = Misc::Rng::rollDice(mTargets.size());
                recordIndex = mTargets[randomIndex];
            }

            // we could use a map here for faster lookup
            FindGroupByRecordIndex visitor(recordIndex);
            getParent(0)->accept(visitor);

            if (!visitor.mFound)
            {
                Log(Debug::Info) << "Can't find emitter node" << recordIndex;
                return;
            }

            if (useGeometryEmitter)
            {
                if (!mCachedGeometryEmitter.lock(geometryVertices))
                {
                    FindFirstGeometry geometryVisitor;
                    visitor.mFound->accept(geometryVisitor);

                    if (geometryVisitor.mGeometry)
                    {
                        if (auto* vertices = dynamic_cast<osg::Vec3Array*>(geometryVisitor.mGeometry->getVertexArray()))
                        {
                            mCachedGeometryEmitter = osg::observer_ptr<osg::Vec3Array>(vertices);
                            geometryVertices = vertices;
                        }
                    }
                }
            }

            osg::NodePath path = visitor.mFoundPath;
            path.erase(path.begin());
            if (!useGeometryEmitter && (mFlags & Nif::NiParticleSystemController::BSPArrayController_AtNode)
                && path.size())
            {
                osg::Matrix current;

                LocalToWorldAccumulator accum(current);
                accum.accumulate(path);

                osg::Matrix parent = accum.mLastMatrix.value_or(current);

                auto p1 = parent.getTrans();
                auto p2 = current.getTrans();
                current.setTrans((p2 - p1) * Misc::Rng::rollClosedProbability() + p1);

                emitterToPs = current * emitterToPs;
            }
            else
            {
                emitterToPs = osg::computeLocalToWorld(path) * emitterToPs;
            }
        }

        emitterToPs.orthoNormalize(emitterToPs);

        if (useGeometryEmitter && (!geometryVertices.valid() || geometryVertices->empty()))
            return;

        // OT3-1720: nobody saw the last steps, and this one makes up for them. What they would have made was born all through
        // that time and along the emitter's way, not here and now in one clump.
        ParticleSystem* const rested = dynamic_cast<ParticleSystem*>(getParticleSystem());
        const osg::Vec3d position = emitterToPs.getTrans();
        osg::Vec3d way;
        // (Not where it emits from a node or a corner picked by chance: that is no way it went.)
        if (!useGeometryEmitter && mTargets.empty())
        {
            if (mLastPosition && (*mLastPosition - position).length() < sLongestWay)
                way = *mLastPosition - position;
            mLastPosition = position;
        }
        if (rested && rested->getRest().isLongStep())
        {
            // The updater still has to add dt to every age and way, unless it came first.
            const double ahead = rested->getRest().isAged() ? 0.0 : dt;
            rested->removeOver(ahead);
            for (int i = 0; i < n; ++i)
            {
                const double age = ParticleRest::newbornAge(i, n, Misc::Rng::rollClosedProbability(), dt);
                const ParticleAgeSetter newborn(rested->getDefaultParticleTemplate(), age - ahead);
                osgParticle::Particle* const particle = rested->createParticle(&newborn);
                if (!particle)
                    break;
                if (useGeometryEmitter)
                    particle->setPosition((*geometryVertices)[Misc::Rng::rollDice(geometryVertices->getNumElements())]);
                else if (mPlacer)
                    mPlacer->place(particle);
                mShooter->shoot(particle);
                particle->transformPositionVelocity(emitterToPs);
                particle->setPosition(
                    particle->getPosition() + particle->getVelocity() * static_cast<float>(age - ahead)
                    + osg::Vec3f(way * (age / dt)));
            }
            return;
        }

        for (int i = 0; i < n; ++i)
        {
            osgParticle::Particle* const particle = getParticleSystem()->createParticle(nullptr);
            if (particle)
            {
                if (useGeometryEmitter)
                    particle->setPosition((*geometryVertices)[Misc::Rng::rollDice(geometryVertices->getNumElements())]);
                else if (mPlacer)
                    mPlacer->place(particle);

                mShooter->shoot(particle);

                particle->transformPositionVelocity(emitterToPs);
                if (mEvenTrail)
                    particle->setPosition(particle->getPosition() + osg::Vec3f(trail * mTrail.share(i, n)));
            }
        }
    }

    FindGroupByRecordIndex::FindGroupByRecordIndex(unsigned int recordIndex)
        : osg::NodeVisitor(TRAVERSE_ALL_CHILDREN)
        , mFound(nullptr)
        , mRecordIndex(recordIndex)
    {
    }

    void FindGroupByRecordIndex::apply(osg::Node& node)
    {
        applyNode(node);
    }

    void FindGroupByRecordIndex::apply(osg::MatrixTransform& node)
    {
        applyNode(node);
    }

    void FindGroupByRecordIndex::apply(osg::Geometry& node)
    {
        applyNode(node);
    }

    void FindGroupByRecordIndex::applyNode(osg::Node& searchNode)
    {
        unsigned int recordIndex;
        if (searchNode.getUserValue("recordIndex", recordIndex) && mRecordIndex == recordIndex)
        {
            osg::Group* group = searchNode.asGroup();
            if (!group)
                group = searchNode.getParent(0);

            mFound = group;
            mFoundPath = getNodePath();
            return;
        }
        traverse(searchNode);
    }

    PlanarCollider::PlanarCollider(const Nif::NiPlanarCollider* collider)
        : mBounceFactor(collider->mBounceFactor)
        , mExtents(collider->mExtents)
        , mPosition(collider->mPosition)
        , mXVector(collider->mXVector)
        , mYVector(collider->mYVector)
        , mPlane(-collider->mPlaneNormal, collider->mPlaneDistance)
    {
    }

    PlanarCollider::PlanarCollider(const PlanarCollider& copy, const osg::CopyOp& copyop)
        : osgParticle::Operator(copy, copyop)
        , mBounceFactor(copy.mBounceFactor)
        , mExtents(copy.mExtents)
        , mPosition(copy.mPosition)
        , mPositionInParticleSpace(copy.mPositionInParticleSpace)
        , mXVector(copy.mXVector)
        , mXVectorInParticleSpace(copy.mXVectorInParticleSpace)
        , mYVector(copy.mYVector)
        , mYVectorInParticleSpace(copy.mYVectorInParticleSpace)
        , mPlane(copy.mPlane)
        , mPlaneInParticleSpace(copy.mPlaneInParticleSpace)
    {
    }

    void PlanarCollider::beginOperate(osgParticle::Program* program)
    {
        mPositionInParticleSpace = mPosition;
        mPlaneInParticleSpace = mPlane;
        mXVectorInParticleSpace = mXVector;
        mYVectorInParticleSpace = mYVector;
        if (program->getReferenceFrame() == osgParticle::ParticleProcessor::ABSOLUTE_RF)
        {
            mPositionInParticleSpace = program->transformLocalToWorld(mPosition);
            mPlaneInParticleSpace.transform(program->getLocalToWorldMatrix());
            mXVectorInParticleSpace = program->rotateLocalToWorld(mXVector);
            mYVectorInParticleSpace = program->rotateLocalToWorld(mYVector);
        }
    }

    void PlanarCollider::operate(osgParticle::Particle* particle, double dt)
    {
        const osg::Vec3 normal = mPlaneInParticleSpace.getNormal();

        // Does the particle in question move towards the collider?
        float distToPlane = mPlaneInParticleSpace.distance(particle->getPosition());
        float velDotProduct = particle->getVelocity() * normal;
        if (distToPlane * velDotProduct >= 0.0f)
            return;

        // Would it cross the collider?
        float nextDistToPlane = distToPlane + velDotProduct * static_cast<float>(dt);
        if (distToPlane * nextDistToPlane > 0.0f)
            return;

        // Is it inside the collider's bounds?
        osg::Vec3f relativePos = particle->getPosition() - mPositionInParticleSpace;
        float xDotProduct = relativePos * mXVectorInParticleSpace;
        float yDotProduct = relativePos * mYVectorInParticleSpace;
        if (-mExtents.x() * 0.5f > xDotProduct || mExtents.x() * 0.5f < xDotProduct)
            return;
        if (-mExtents.y() * 0.5f > yDotProduct || mExtents.y() * 0.5f < yDotProduct)
            return;

        // Deflect the particle
        osg::Vec3 reflectedVelocity = particle->getVelocity() - normal * (2 * velDotProduct);
        reflectedVelocity *= mBounceFactor;
        particle->setVelocity(reflectedVelocity);
    }

    SphericalCollider::SphericalCollider(const Nif::NiSphericalCollider* collider)
        : mBounceFactor(collider->mBounceFactor)
        , mSphere(collider->mCenter, collider->mRadius)
    {
    }

    SphericalCollider::SphericalCollider()
        : mBounceFactor(1.0f)
    {
    }

    SphericalCollider::SphericalCollider(const SphericalCollider& copy, const osg::CopyOp& copyop)
        : osgParticle::Operator(copy, copyop)
        , mBounceFactor(copy.mBounceFactor)
        , mSphere(copy.mSphere)
        , mSphereInParticleSpace(copy.mSphereInParticleSpace)
    {
    }

    void SphericalCollider::beginOperate(osgParticle::Program* program)
    {
        mSphereInParticleSpace = mSphere;
        if (program->getReferenceFrame() == osgParticle::ParticleProcessor::ABSOLUTE_RF)
            mSphereInParticleSpace.center() = program->transformLocalToWorld(mSphereInParticleSpace.center());
    }

    void SphericalCollider::operate(osgParticle::Particle* particle, double dt)
    {
        osg::Vec3f cent
            = (particle->getPosition() - mSphereInParticleSpace.center()); // vector from sphere center to particle

        bool insideSphere = cent.length2() <= mSphereInParticleSpace.radius2();

        if (insideSphere
            || (cent * particle->getVelocity()
                < 0.0f)) // if outside, make sure the particle is flying towards the sphere
        {
            // Collision test (finding point of contact) is performed by solving a quadratic equation:
            // ||vec(cent) + vec(vel)*k|| = R      /^2
            // k^2 + 2*k*(vec(cent)*vec(vel))/||vec(vel)||^2 + (||vec(cent)||^2 - R^2)/||vec(vel)||^2 = 0

            float b = -(cent * particle->getVelocity()) / particle->getVelocity().length2();

            osg::Vec3f u = cent + particle->getVelocity() * b;

            if (insideSphere || (u.length2() < mSphereInParticleSpace.radius2()))
            {
                float d = (mSphereInParticleSpace.radius2() - u.length2()) / particle->getVelocity().length2();
                float k = insideSphere ? (std::sqrt(d) + b) : (b - std::sqrt(d));

                if (k < dt)
                {
                    // collision detected; reflect off the tangent plane
                    osg::Vec3f contact = particle->getPosition() + particle->getVelocity() * k;

                    osg::Vec3 normal = (contact - mSphereInParticleSpace.center());
                    normal.normalize();

                    float dotproduct = particle->getVelocity() * normal;

                    osg::Vec3 reflectedVelocity = particle->getVelocity() - normal * (2 * dotproduct);
                    reflectedVelocity *= mBounceFactor;
                    particle->setVelocity(reflectedVelocity);
                }
            }
        }
    }

    namespace
    {
        class LightPlumeVisitor : public osg::NodeVisitor
        {
        public:
            LightPlumeVisitor()
                : osg::NodeVisitor(osg::NodeVisitor::TRAVERSE_ALL_CHILDREN)
            {
            }

            // The loader hangs a particle system, its programs and its material on one group (handleParticleSystem).
            void apply(osg::Group& node) override
            {
                const osg::StateSet* stateset = node.getStateSet();
                const auto* material = stateset
                    ? static_cast<const osg::Material*>(stateset->getAttribute(osg::StateAttribute::MATERIAL))
                    : nullptr;
                const float emission = material ? material->getEmission(osg::Material::FRONT).r() : 0.f;
                if (emission > 0.f)
                {
                    ParticleSystem* particles = nullptr;
                    osgParticle::ModularProgram* program = nullptr;
                    int index = -1;
                    for (unsigned int i = 0; i < node.getNumChildren(); ++i)
                    {
                        if (auto* p = dynamic_cast<ParticleSystem*>(node.getChild(i)))
                            particles = p;
                        else if (auto* m = dynamic_cast<osgParticle::ModularProgram*>(node.getChild(i)))
                            for (int j = 0; j < m->numOperators() && !program; ++j)
                                if (dynamic_cast<ParticleColorAffector*>(m->getOperator(j)))
                                {
                                    program = m;
                                    index = j;
                                }
                    }
                    // The light leaves the material only when the colour keys can take it.
                    if (particles && program)
                    {
                        const auto* keys = static_cast<const ParticleColorAffector*>(program->getOperator(index));
                        osg::ref_ptr<ParticleColorAffector> lifted = new ParticleColorAffector(*keys);
                        lifted->setLift(emission);
                        program->removeOperator(index);
                        program->addOperator(lifted);
                        particles->setNormal(osg::Vec3f(0.f, 0.f, 1.f));
                        darken(node);
                        darken(*particles);
                    }
                }
                traverse(node);
            }

        private:
            // The state belongs to every clone of the model. The shaders read the uniform, which the shader visitor
            // put beside the program: here or on the particle system.
            static void darken(osg::Node& node)
            {
                const osg::StateSet* old = node.getStateSet();
                if (!old)
                    return;
                const osg::Vec4f none(0.f, 0.f, 0.f, 1.f);
                osg::ref_ptr<osg::StateSet> stateset = new osg::StateSet(*old, osg::CopyOp::SHALLOW_COPY);
                if (const osg::StateSet::RefAttributePair* pair = old->getAttributePair(osg::StateAttribute::MATERIAL))
                {
                    osg::ref_ptr<osg::Material> material = new osg::Material(
                        static_cast<const osg::Material&>(*pair->first), osg::CopyOp::SHALLOW_COPY);
                    material->setEmission(osg::Material::FRONT_AND_BACK, none);
                    stateset->setAttribute(material, pair->second);
                }
                if (old->getUniform("osg_FrontMaterial_emission"))
                    stateset->addUniform(new osg::Uniform("osg_FrontMaterial_emission", none));
                node.setStateSet(stateset);
            }
        };
    }

    void lightPlume(osg::Node& object)
    {
        LightPlumeVisitor visitor;
        object.accept(visitor);
    }

}
