#include "closestnotmerayresultcallback.hpp"

#include <algorithm>

#include <BulletCollision/CollisionDispatch/btCollisionObject.h>

#include "collisiontype.hpp"
#include "phasefilter.hpp"

namespace MWPhysics
{
    bool ClosestNotMeRayResultCallback::needsCollision(btBroadphaseProxy* proxy) const
    {
        return btCollisionWorld::ClosestRayResultCallback::needsCollision(proxy)
            && (mRoomOf == nullptr ? unroomedQueryMeets(static_cast<const btCollisionObject*>(proxy->m_clientObject))
                                   : sameRoom(mRoomOf, static_cast<const btCollisionObject*>(proxy->m_clientObject)));
    }

    btScalar ClosestNotMeRayResultCallback::addSingleResult(
        btCollisionWorld::LocalRayResult& rayResult, bool normalInWorldSpace)
    {
        const auto* hitObject = rayResult.m_collisionObject;
        if (std::find(mIgnoreList.begin(), mIgnoreList.end(), hitObject) != mIgnoreList.end())
            return 1.f;

        if (hitObject->getBroadphaseHandle()->m_collisionFilterGroup == CollisionType_Actor && !mTargets.empty())
        {
            if ((std::find(mTargets.begin(), mTargets.end(), hitObject) == mTargets.end()))
                return 1.f;
        }

        return btCollisionWorld::ClosestRayResultCallback::addSingleResult(rayResult, normalInWorldSpace);
    }
}
