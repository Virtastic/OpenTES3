#include <BulletCollision/CollisionDispatch/btCollisionObject.h>

#include "collisiontype.hpp"
#include "projectile.hpp"
#include "projectileconvexcallback.hpp"

namespace MWPhysics
{
    btScalar ProjectileConvexCallback::addSingleResult(
        btCollisionWorld::LocalConvexResult& result, bool normalInWorldSpace)
    {
        const auto* hitObject = result.m_hitCollisionObject;
        // don't hit the caster
        if (hitObject == mCaster)
            return 1.f;

        // don't hit the projectile
        if (hitObject == mMe)
            return 1.f;

        // Finding 961: an actor or a shot this one goes past is asked about FIRST. The base class takes
        // whatever it is told of as the closest hit, and Bullet then skips everything farther in the
        // same step: an enemy right behind a friend was never tested.
        const int group = hitObject->getBroadphaseHandle()->m_collisionFilterGroup;
        if (group == CollisionType_Actor && !mProjectile.isValidTarget(hitObject))
            return 1.f;
        if (group == CollisionType_Projectile
            && !mProjectile.isValidTarget(
                static_cast<Projectile*>(hitObject->getUserPointer())->getCasterCollisionObject()))
            return 1.f;

        btCollisionWorld::ClosestConvexResultCallback::addSingleResult(result, normalInWorldSpace);
        switch (group)
        {
            case CollisionType_Projectile:
            {
                auto* target = static_cast<Projectile*>(hitObject->getUserPointer());
                target->hit(mMe, m_hitPointWorld, m_hitNormalWorld);
                break;
            }
            case CollisionType_Water:
            {
                mProjectile.setHitWater();
                break;
            }
        }
        mProjectile.hit(hitObject, m_hitPointWorld, m_hitNormalWorld);

        return result.m_hitFraction;
    }

}
