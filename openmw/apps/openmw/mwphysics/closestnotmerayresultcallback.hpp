#ifndef OPENMW_MWPHYSICS_CLOSESTNOTMERAYRESULTCALLBACK_H
#define OPENMW_MWPHYSICS_CLOSESTNOTMERAYRESULTCALLBACK_H

#include <span>

#include <BulletCollision/CollisionDispatch/btCollisionWorld.h>

class btCollisionObject;

namespace MWPhysics
{
    class Projectile;

    class ClosestNotMeRayResultCallback : public btCollisionWorld::ClosestRayResultCallback
    {
    public:
        /// OT3-875: `roomOf`, when set, keeps the ray in that body's room (phasefilter.hpp sameRoom).
        explicit ClosestNotMeRayResultCallback(std::span<const btCollisionObject*> ignore,
            std::span<const btCollisionObject*> targets, const btVector3& from, const btVector3& to,
            const btCollisionObject* roomOf = nullptr)
            : btCollisionWorld::ClosestRayResultCallback(from, to)
            , mIgnoreList(ignore)
            , mTargets(targets)
            , mRoomOf(roomOf)
        {
        }

        bool needsCollision(btBroadphaseProxy* proxy) const override;

        btScalar addSingleResult(btCollisionWorld::LocalRayResult& rayResult, bool normalInWorldSpace) override;

    private:
        const std::span<const btCollisionObject*> mIgnoreList;
        const std::span<const btCollisionObject*> mTargets;
        const btCollisionObject* mRoomOf;
    };
}

#endif
