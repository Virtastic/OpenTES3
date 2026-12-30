#ifndef OPENMW_MWPHYSICS_PROJECTILE_H
#define OPENMW_MWPHYSICS_PROJECTILE_H

#include <atomic>
#include <memory>
#include <mutex>

#include <LinearMath/btVector3.h>

#include "ptrholder.hpp"

class btCollisionObject;
class btCollisionShape;
class btConvexShape;

namespace osg
{
    class Vec3f;
}

namespace MWPhysics
{
    class PhysicsTaskScheduler;
    class PhysicsSystem;

    class Projectile final : public PtrHolder
    {
    public:
        Projectile(const MWWorld::Ptr& caster, const osg::Vec3f& position, float radius,
            PhysicsTaskScheduler* scheduler, PhysicsSystem* physicssystem);
        ~Projectile() override;

        btConvexShape* getConvexShape() const { return mConvexShape; }

        void updateCollisionObjectPosition();

        bool isActive() const { return mActive.load(std::memory_order_acquire); }

        MWWorld::Ptr getTarget() const;

        MWWorld::Ptr getCaster() const;
        /// The shot goes past the caster's body, by its room and phases. Not when that body stands in another room than
        /// the shot's own: the shot is still in the air in the old one.
        void setCaster(const MWWorld::Ptr& caster);
        const btCollisionObject* getCasterCollisionObject() const
        {
            std::scoped_lock lock(mMutex);
            return mCasterColObj;
        }

        /// OT3-3496: `body` leaves the collision world and is freed next. A shot of that body flies on, as an arrow
        /// does in the original game after its archer is gone, and keeps what its flight is judged by: the room and
        /// the phases the body was in (`kept`: made for the first of its shots, shared by all). A shot that hit
        /// that body and has not been asked about it yet has hit nobody. Called by the scheduler while it holds the
        /// collision world for itself, so no shot is being moved.
        void forgetBody(const btCollisionObject* body, std::shared_ptr<const PtrHolder>& kept);

        /// OT3-3497: `body` is about to change rooms. Its shots stay in the air where they are, as in forgetBody; whom
        /// they have hit stays hit.
        void leaveCaster(const btCollisionObject* body, std::shared_ptr<const PtrHolder>& kept);

        void setHitWater() { mHitWater = true; }

        bool getHitWater() const { return mHitWater; }

        void hit(const btCollisionObject* target, btVector3 pos, btVector3 normal);

        void setValidTargets(const std::vector<MWWorld::Ptr>& targets);
        bool isValidTarget(const btCollisionObject* target) const;
        /// Finding 961: actors this shot goes past whatever the valid targets say.
        void setPassedBy(const std::vector<MWWorld::Ptr>& actors);

        btVector3 getHitPosition() const { return mHitPosition; }

    private:
        std::unique_ptr<btCollisionShape> mShape;
        btConvexShape* mConvexShape;

        bool mHitWater;
        std::atomic<bool> mActive;
        MWWorld::Ptr mCaster;
        const btCollisionObject* mCasterColObj; // the caster's body, or what mFormerCaster keeps of it
        const btCollisionObject* mHitTarget;
        std::shared_ptr<const PtrHolder> mFormerCaster;
        btVector3 mHitPosition;
        btVector3 mHitNormal;

        std::vector<const btCollisionObject*> mValidTargets;
        std::vector<const btCollisionObject*> mPassedBy;

        mutable std::mutex mMutex;

        PhysicsSystem* mPhysics;
        PhysicsTaskScheduler* mTaskScheduler;

        Projectile(const Projectile&);
        Projectile& operator=(const Projectile&);
    };

}

#endif
