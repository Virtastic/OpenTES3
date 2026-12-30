#include <algorithm>
#include <memory>

#include <BulletCollision/CollisionShapes/btSphereShape.h>

#include <components/misc/convert.hpp>

#include "actor.hpp"
#include "collisiontype.hpp"
#include "mtphysics.hpp"
#include "object.hpp"
#include "phasefilter.hpp"
#include "projectile.hpp"

namespace MWPhysics
{
    namespace
    {
        /// OT3-3496: what a shot still needs of a caster whose body is gone. Never in the collision world.
        class FormerCaster final : public PtrHolder
        {
        public:
            explicit FormerCaster(const PtrHolder& caster)
                : PtrHolder(MWWorld::Ptr(), osg::Vec3f())
            {
                mCollisionObject = std::make_unique<btCollisionObject>();
                mCollisionObject->setUserPointer(static_cast<PtrHolder*>(this));
                setPhaseMask(caster.getPhaseMask());
                setRoom(caster.getRoom());
            }
        };
    }

    Projectile::Projectile(const MWWorld::Ptr& caster, const osg::Vec3f& position, float radius,
        PhysicsTaskScheduler* scheduler, PhysicsSystem* physicssystem)
        : PtrHolder(MWWorld::Ptr(), position)
        , mHitWater(false)
        , mActive(true)
        , mCasterColObj(nullptr)
        , mHitTarget(nullptr)
        , mPhysics(physicssystem)
        , mTaskScheduler(scheduler)
    {
        mShape = std::make_unique<btSphereShape>(radius);
        mConvexShape = static_cast<btConvexShape*>(mShape.get());

        mCollisionObject = std::make_unique<btCollisionObject>();
        mCollisionObject->setCollisionFlags(btCollisionObject::CF_KINEMATIC_OBJECT);
        mCollisionObject->setActivationState(DISABLE_DEACTIVATION);
        mCollisionObject->setCollisionShape(mShape.get());
        mCollisionObject->setUserPointer(this);

        mPosition = position;
        mPreviousPosition = position;
        mSimulationPosition = position;
        setCaster(caster);

        const int collisionMask = CollisionType_World | CollisionType_HeightMap | CollisionType_Actor
            | CollisionType_Door | CollisionType_Water | CollisionType_Projectile;
        mTaskScheduler->addCollisionObject(mCollisionObject.get(), CollisionType_Projectile, collisionMask);

        updateCollisionObjectPosition();
    }

    Projectile::~Projectile()
    {
        if (!mActive)
            mPhysics->reportCollision(mHitPosition, mHitNormal);
        mTaskScheduler->removeCollisionObject(mCollisionObject.get());
    }

    void Projectile::updateCollisionObjectPosition()
    {
        std::scoped_lock lock(mMutex);
        auto& trans = mCollisionObject->getWorldTransform();
        trans.setOrigin(Misc::Convert::toBullet(mPosition));
        mCollisionObject->setWorldTransform(trans);
    }

    void Projectile::hit(const btCollisionObject* target, btVector3 pos, btVector3 normal)
    {
        std::scoped_lock lock(mMutex);
        bool active = true;
        if (!mActive.compare_exchange_strong(active, false, std::memory_order_relaxed) || !active)
            return;
        mHitTarget = target;
        mHitPosition = pos;
        mHitNormal = normal;
    }

    MWWorld::Ptr Projectile::getTarget() const
    {
        assert(!mActive);
        std::scoped_lock lock(mMutex);
        if (mHitTarget == nullptr)
            return MWWorld::Ptr();
        auto* target = static_cast<PtrHolder*>(mHitTarget->getUserPointer());
        return target ? target->getPtr() : MWWorld::Ptr();
    }

    MWWorld::Ptr Projectile::getCaster() const
    {
        return mCaster;
    }

    void Projectile::setCaster(const MWWorld::Ptr& caster)
    {
        const btCollisionObject* const body = [this, &caster]() -> const btCollisionObject* {
            const Actor* actor = mPhysics->getActor(caster);
            if (actor)
                return actor->getCollisionObject();
            const Object* object = mPhysics->getObject(caster);
            if (object)
                return object->getCollisionObject();
            return nullptr;
        }();
        std::scoped_lock lock(mMutex);
        mCaster = caster;
        // OT3-3496, OT3-3497: without a body, or with one in another room, the shot keeps the room and the phases it has.
        if (body != nullptr && (mCasterColObj == nullptr || sameRoom(mCasterColObj, body)))
            mCasterColObj = body;
    }

    void Projectile::forgetBody(const btCollisionObject* body, std::shared_ptr<const PtrHolder>& kept)
    {
        {
            std::scoped_lock lock(mMutex);
            if (mHitTarget == body)
                mHitTarget = nullptr;
        }
        leaveCaster(body, kept);
    }

    void Projectile::leaveCaster(const btCollisionObject* body, std::shared_ptr<const PtrHolder>& kept)
    {
        std::scoped_lock lock(mMutex);
        if (mCasterColObj != body)
            return;
        if (kept == nullptr)
            kept = std::make_shared<const FormerCaster>(*static_cast<const PtrHolder*>(body->getUserPointer()));
        mFormerCaster = kept;
        mCasterColObj = kept->getCollisionObject();
    }

    void Projectile::setValidTargets(const std::vector<MWWorld::Ptr>& targets)
    {
        std::scoped_lock lock(mMutex);
        mValidTargets.clear();
        for (const auto& ptr : targets)
        {
            const auto* physicActor = mPhysics->getActor(ptr);
            if (physicActor)
                mValidTargets.push_back(physicActor->getCollisionObject());
        }
    }

    void Projectile::setPassedBy(const std::vector<MWWorld::Ptr>& actors)
    {
        std::scoped_lock lock(mMutex);
        mPassedBy.clear();
        for (const auto& ptr : actors)
        {
            const auto* physicActor = mPhysics->getActor(ptr);
            if (physicActor)
                mPassedBy.push_back(physicActor->getCollisionObject());
        }
    }

    bool Projectile::isValidTarget(const btCollisionObject* target) const
    {
        assert(target);
        std::scoped_lock lock(mMutex);
        if (mCasterColObj == target)
            return false;

        if (std::find(mPassedBy.begin(), mPassedBy.end(), target) != mPassedBy.end())
            return false;

        if (mValidTargets.empty())
            return true;

        return std::any_of(mValidTargets.begin(), mValidTargets.end(),
            [target](const btCollisionObject* actor) { return target == actor; });
    }

}
