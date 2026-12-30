#ifndef OPENMW_MWPHYSICS_PROJECTILECONVEXCALLBACK_H
#define OPENMW_MWPHYSICS_PROJECTILECONVEXCALLBACK_H

#include <BulletCollision/CollisionDispatch/btCollisionWorld.h>

#include "phasefilter.hpp"

class btCollisionObject;

namespace MWPhysics
{
    class Projectile;

    class ProjectileConvexCallback : public btCollisionWorld::ClosestConvexResultCallback
    {
    public:
        explicit ProjectileConvexCallback(const btCollisionObject* caster, const btCollisionObject* me,
            const btVector3& from, const btVector3& to, Projectile& projectile)
            : btCollisionWorld::ClosestConvexResultCallback(from, to)
            , mCaster(caster)
            , mMe(me)
            , mProjectile(projectile)
        {
        }

        btScalar addSingleResult(btCollisionWorld::LocalConvexResult& result, bool normalInWorldSpace) override;

        /// OT3-3675: call once, after the sweep, while the collision world is still held: the shot strikes the nearest
        /// thing of this step. It used to strike the first one it was told of, so somebody close behind a wall or a
        /// door, or another person, could be struck through it, and which one was up to the order in the tree of
        /// bodies: the shooter's page, a friend's and the simulator need not agree.
        void settle();

        // OT3-208: a shot flies in its caster's phase: it passes through another phase's refs
        // and actors. It never meets its caster or itself, and those two are refused before Bullet looks at
        // their shapes (OT3-2212, upstream !5790).
        bool needsCollision(btBroadphaseProxy* proxy) const override
        {
            return proxy->m_clientObject != mCaster && proxy->m_clientObject != mMe
                && btCollisionWorld::ClosestConvexResultCallback::needsCollision(proxy)
                && (mCaster == nullptr
                        ? unroomedQueryMeets(static_cast<const btCollisionObject*>(proxy->m_clientObject))
                        : phasesCollide(mCaster, proxy));
        }

    private:
        const btCollisionObject* mCaster;
        const btCollisionObject* mMe;
        Projectile& mProjectile;
    };
}

#endif
