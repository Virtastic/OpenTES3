#ifndef OPENMW_MWPHYSICS_PHASEFILTER_H
#define OPENMW_MWPHYSICS_PHASEFILTER_H

#include <BulletCollision/BroadphaseCollision/btBroadphaseProxy.h>
#include <BulletCollision/CollisionDispatch/btCollisionObject.h>
#include <BulletCollision/CollisionDispatch/btCollisionWorld.h>

#include "ptrholder.hpp"

#include "../mwmp/phases.hpp"
#include "../mwmp/puppets.hpp"

namespace MWPhysics
{
    // OT3-207: PER-VIEWER COLLISION. On the sim peer a cell holds every active phase side by side
    // (mwmp/phases.hpp), so an actor must only touch what is present in its own phase. Each
    // PtrHolder caches its phase mask; two objects collide when either is untagged (empty mask, every
    // ref in an unphased world) or they share a phase. The moving object is tested first, so an
    // untagged mover pays the room check (two atomic loads) and nothing else.
    inline const PtrHolder* phasedHolderOf(const btCollisionObject* object)
    {
        const auto* holder = static_cast<const PtrHolder*>(object->getUserPointer());
        return holder != nullptr && holder->isPhased() ? holder : nullptr;
    }

    // OT3-874: ONE ROOM, ONE WORLD. The sim peer holds every occupied interior at once in a single
    // collision world, and interiors share coordinates (Balmora's, Vivec's and Ald-ruhn's Guilds of
    // Fighters all sit within ~1500 u of the origin). Nothing kept them apart: an NPC in one held
    // room was pushed by another held room's floors and walls, out through its own floor -- Eydis
    // Fire-Eye onto the storey below, Lorbumol gro-Aglakh out of the world (the 80f43aa0 pair
    // matrix, where A and B stand in two different interiors at once; solo holds one). Two objects
    // meet only in the same room: 0 is the exterior (and every object on a client or in single
    // player, where the rule is inert), a null user pointer (heightfield, the shared water plane)
    // counts as 0 -- unless it is a held interior's own water plane (OT3-913, isRoomWater), which
    // carries its room in user index 3.
    inline bool isRoomWater(const btCollisionObject* object)
    {
        return object->getUserPointer() == nullptr && object->getUserIndex3() > 0;
    }

    inline std::uint32_t roomOf(const btCollisionObject* object)
    {
        const auto* holder = static_cast<const PtrHolder*>(object->getUserPointer());
        if (holder != nullptr)
            return holder->getRoom();
        return isRoomWater(object) ? static_cast<std::uint32_t>(object->getUserIndex3()) : 0;
    }

    // OT3-913: a query that is cast for no body (no room to keep it in) never meets a held
    // interior's water plane: the planes are infinite, so another room's would stop it anywhere,
    // the exterior included. It still meets everything else, as before.
    inline bool unroomedQueryMeets(const btCollisionObject* other)
    {
        return !isRoomWater(other);
    }

    inline bool sameRoom(const btCollisionObject* me, const btCollisionObject* other)
    {
        return roomOf(me) == roomOf(other);
    }

    // OT3-874: a ray that only meets the geometry of `me`'s own room (traceDown's ground ray).
    // OT3-875: the line of sight between two actors keeps to the room too (RoomRayBlockedCallback), so a
    // wall of another held room neither hides an NPC's foe in its own room nor lets it see through.
    class RoomRayResultCallback : public btCollisionWorld::ClosestRayResultCallback
    {
    public:
        RoomRayResultCallback(const btCollisionObject* me, const btVector3& from, const btVector3& to)
            : btCollisionWorld::ClosestRayResultCallback(from, to)
            , mMe(me)
        {
        }

        bool needsCollision(btBroadphaseProxy* proxy) const override
        {
            return btCollisionWorld::ClosestRayResultCallback::needsCollision(proxy)
                && sameRoom(mMe, static_cast<const btCollisionObject*>(proxy->m_clientObject));
        }

    private:
        const btCollisionObject* mMe;
    };

    // OT3-2212 (upstream !5790, Ember2528): IS ANYTHING IN THE WAY, in `me`'s own room. The first blocker is
    // answer enough, and a fraction of zero makes Bullet drop the rest. It does not say what was hit first or
    // where: a ray that needs the nearest hit (traceDown's ground) takes RoomRayResultCallback above.
    class RoomRayBlockedCallback final : public btCollisionWorld::RayResultCallback
    {
    public:
        explicit RoomRayBlockedCallback(const btCollisionObject* me)
            : mMe(me)
        {
        }

        bool needsCollision(btBroadphaseProxy* proxy) const override
        {
            return btCollisionWorld::RayResultCallback::needsCollision(proxy)
                && sameRoom(mMe, static_cast<const btCollisionObject*>(proxy->m_clientObject));
        }

        btScalar addSingleResult(btCollisionWorld::LocalRayResult& result, bool /*normalInWorldSpace*/) override
        {
            m_collisionObject = result.m_collisionObject;
            m_closestHitFraction = 0;
            return 0;
        }

    private:
        const btCollisionObject* mMe;
    };

    inline bool phasesCollide(const btCollisionObject* me, const btCollisionObject* other)
    {
        if (!sameRoom(me, other))
            return false;
        const PtrHolder* mine = phasedHolderOf(me);
        if (mine == nullptr)
            return true;
        const PtrHolder* theirs = phasedHolderOf(other);
        return theirs == nullptr || MWMP::phaseMasksMeet(mine->getPhaseMask(), theirs->getPhaseMask());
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
    // phasesCollide, so a duel's bolts and a party heal still land. Finding 688: the same on a client,
    // where a party friend's copy is not tagged (ghosts.lua) and blocked our way.
    // Findings 1232, 1233: and an NPC that walks with a player stops no player, and one that people hold up walks
    // past them (mwmp/bodypass.hpp has the rule and the reasons). Finding 1146: nor does another player's summon.
    inline bool bodiesPass(const btCollisionObject* me, const btCollisionObject* other)
    {
        const auto* mine = static_cast<const PtrHolder*>(me->getUserPointer());
        const auto* theirs = static_cast<const PtrHolder*>(other->getUserPointer());
        return mine != nullptr && theirs != nullptr
            && MWMP::walksPast(mine->getSide(), theirs->getSide(), MWMP::playerCollision());
    }

    inline bool bodiesCollide(const btCollisionObject* me, const btBroadphaseProxy* proxy)
    {
        const auto* other = static_cast<const btCollisionObject*>(proxy->m_clientObject);
        return phasesCollide(me, other) && !bodiesPass(me, other);
    }
}

#endif
