#ifndef OPENMW_MWPHYSICS_ACTORCONVEXCALLBACK_H
#define OPENMW_MWPHYSICS_ACTORCONVEXCALLBACK_H

#include <BulletCollision/CollisionDispatch/btCollisionWorld.h>

#include "phasefilter.hpp"

class btCollisionObject;

namespace MWPhysics
{
    class ActorConvexCallback : public btCollisionWorld::ClosestConvexResultCallback
    {
    public:
        explicit ActorConvexCallback(const btCollisionObject* me, const btVector3& motion, btScalar minCollisionDot,
            const btCollisionWorld* world)
            : btCollisionWorld::ClosestConvexResultCallback(btVector3(0.0, 0.0, 0.0), btVector3(0.0, 0.0, 0.0))
            , mMe(me)
            , mMotion(motion)
            , mMinCollisionDot(minCollisionDot)
            , mWorld(world)
        {
        }

        btScalar addSingleResult(btCollisionWorld::LocalConvexResult& convexResult, bool normalInWorldSpace) override;

        // OT3-207: a ref only present in another phase is not there for this actor. The body itself is refused
        // first (OT3-2212, upstream !5790): it always overlaps its own sweep, and working out how deep is the
        // dearest answer Bullet has.
        bool needsCollision(btBroadphaseProxy* proxy) const override
        {
            return proxy->m_clientObject != mMe
                && btCollisionWorld::ClosestConvexResultCallback::needsCollision(proxy) && meets(proxy);
        }

    protected:
        /// OT3-3497: a shot is met as it meets us, by its shooter's room and phases; it has none of its own.
        bool meets(const btBroadphaseProxy* proxy) const;

        const btCollisionObject* mMe;
        const btVector3 mMotion;
        const btScalar mMinCollisionDot;
        const btCollisionWorld* mWorld;
    };
}

#endif
