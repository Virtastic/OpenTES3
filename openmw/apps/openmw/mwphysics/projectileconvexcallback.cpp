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
        // Finding 961: an actor or a shot this one goes past is asked about FIRST. The base class takes
        // whatever it is told of as the closest hit, and Bullet then skips everything farther in the
        // same step: an enemy right behind a friend was never tested.
        const int group = hitObject->getBroadphaseHandle()->m_collisionFilterGroup;
        if (group == CollisionType_Actor && !mProjectile.isValidTarget(hitObject))
            return 1.f;
        if (group == CollisionType_Projectile)
        {
            const auto* other = static_cast<const Projectile*>(hitObject->getUserPointer());
            // OT3-3675: one that has struck already stays on the skin of what it struck until the end of the frame. It
            // is no shield for that: two friends' bolts at one enemy.
            if (!other->isActive() || !mProjectile.isValidTarget(other->getCasterCollisionObject()))
                return 1.f;
        }

        // OT3-3675: only noted here. Bullet tells of the bodies in no order of distance, each one nearer than the last.
        return btCollisionWorld::ClosestConvexResultCallback::addSingleResult(result, normalInWorldSpace);
    }

    void ProjectileConvexCallback::settle()
    {
        // Not when another shot has struck this one during the sweep: that one counts.
        if (m_hitCollisionObject == nullptr || !mProjectile.isActive())
            return;

        switch (m_hitCollisionObject->getBroadphaseHandle()->m_collisionFilterGroup)
        {
            case CollisionType_Projectile:
            {
                auto* target = static_cast<Projectile*>(m_hitCollisionObject->getUserPointer());
                target->hit(mMe, m_hitPointWorld, m_hitNormalWorld);
                break;
            }
            case CollisionType_Water:
            {
                mProjectile.setHitWater();
                break;
            }
        }
        mProjectile.hit(m_hitCollisionObject, m_hitPointWorld, m_hitNormalWorld);
    }

}
