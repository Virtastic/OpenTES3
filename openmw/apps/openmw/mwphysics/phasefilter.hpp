#ifndef OPENMW_MWPHYSICS_PHASEFILTER_H
#define OPENMW_MWPHYSICS_PHASEFILTER_H

#include <BulletCollision/BroadphaseCollision/btBroadphaseProxy.h>
#include <BulletCollision/CollisionDispatch/btCollisionObject.h>

#include "ptrholder.hpp"

#include "../mwmp/puppets.hpp"

namespace MWPhysics
{
    // OT3-207: PER-VIEWER COLLISION. On the sim peer a cell holds every active phase side by side
    // (mwmp/phases.hpp), so an actor must only touch what is present in its own phase. Each
    // PtrHolder caches its phase mask; two objects collide when either is untagged (mask 0, every
    // ref in an unphased world) or they share a phase. The moving object is tested first, so an
    // untagged mover pays one atomic load and nothing else.
    inline std::uint64_t phaseMaskOf(const btCollisionObject* object)
    {
        const auto* holder = static_cast<const PtrHolder*>(object->getUserPointer());
        return holder != nullptr ? holder->getPhaseMask() : 0;
    }

    inline bool phasesCollide(const btCollisionObject* me, const btCollisionObject* other)
    {
        const std::uint64_t mine = phaseMaskOf(me);
        if (mine == 0)
            return true;
        const std::uint64_t theirs = phaseMaskOf(other);
        return theirs == 0 || (mine & theirs) != 0;
    }

    inline bool phasesCollide(const btCollisionObject* me, const btBroadphaseProxy* proxy)
    {
        return phasesCollide(me, static_cast<const btCollisionObject*>(proxy->m_clientObject));
    }

    // OT3-505: PLAYERS DO NOT BLOCK PLAYERS, on the sim peer too. A client makes a stranger's
    // body intangible on its own engine (scripts/mp/ghosts.lua); the peer's avatars still
    // blocked each other, so a body standing in a doorway held everyone on the peer and each
    // owner was pulled back to it. Both bodies avatars and the rule off (mp.setPlayerCollision,
    // from the server's flags): they pass. MOVEMENT ONLY -- projectiles and melee keep
    // phasesCollide, so a duel's bolts and a party heal still land.
    inline bool avatarBodiesPass(const btCollisionObject* me, const btCollisionObject* other)
    {
        const auto* mine = static_cast<const PtrHolder*>(me->getUserPointer());
        if (mine == nullptr || !mine->isAvatarBody())
            return false;
        const auto* theirs = static_cast<const PtrHolder*>(other->getUserPointer());
        return theirs != nullptr && theirs->isAvatarBody() && !MWMP::playerCollision();
    }

    inline bool bodiesCollide(const btCollisionObject* me, const btBroadphaseProxy* proxy)
    {
        const auto* other = static_cast<const btCollisionObject*>(proxy->m_clientObject);
        return phasesCollide(me, other) && !avatarBodiesPass(me, other);
    }
}

#endif
