#include "closestnotmerayresultcallback.hpp"

#include <algorithm>

#include <BulletCollision/CollisionDispatch/btCollisionObject.h>

#include "collisiontype.hpp"
#include "phasefilter.hpp"

namespace MWPhysics
{
    bool ClosestNotMeRayResultCallback::needsCollision(btBroadphaseProxy* proxy) const
    {
        const auto* object = static_cast<const btCollisionObject*>(proxy->m_clientObject);
        if (!btCollisionWorld::ClosestRayResultCallback::needsCollision(proxy)
            || !(mRoomOf == nullptr ? unroomedQueryMeets(object) : sameRoom(mRoomOf, object)))
            return false;

        // Whom the ray goes past is settled here, before Bullet tests the shape (OT3-2212, upstream !5790).
        if (std::find(mIgnoreList.begin(), mIgnoreList.end(), object) != mIgnoreList.end())
            return false;

        return proxy->m_collisionFilterGroup != CollisionType_Actor || mTargets.empty()
            || std::find(mTargets.begin(), mTargets.end(), object) != mTargets.end();
    }
}
