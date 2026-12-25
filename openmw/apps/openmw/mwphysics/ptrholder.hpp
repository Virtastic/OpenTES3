#ifndef OPENMW_MWPHYSICS_PTRHOLDER_H
#define OPENMW_MWPHYSICS_PTRHOLDER_H

#include <atomic>
#include <cstdint>
#include <memory>
#include <mutex>
#include <utility>

#include <osg/Vec3d>

#include <BulletCollision/CollisionDispatch/btCollisionObject.h>

#include "../mwmp/phasemask.hpp"
#include "../mwworld/ptr.hpp"

#include "../mwmp/bodypass.hpp"

namespace MWPhysics
{
    class PtrHolder
    {
    public:
        explicit PtrHolder(const MWWorld::Ptr& ptr, const osg::Vec3f& position)
            : mPtr(ptr)
            , mSimulationPosition(position)
            , mPosition(position)
            , mPreviousPosition(position)
        {
        }

        virtual ~PtrHolder() = default;

        void updatePtr(const MWWorld::Ptr& updated) { mPtr = updated; }

        MWWorld::Ptr getPtr() const { return mPtr; }

        btCollisionObject* getCollisionObject() const { return mCollisionObject.get(); }

        void setVelocity(osg::Vec3f velocity) { mVelocity = velocity; }

        osg::Vec3f velocity() { return std::exchange(mVelocity, osg::Vec3f()); }

        void setSimulationPosition(const osg::Vec3f& position) { mSimulationPosition = position; }

        osg::Vec3f getSimulationPosition() const { return mSimulationPosition; }

        void setPosition(const osg::Vec3f& position)
        {
            mPreviousPosition = mPosition;
            mPosition = position;
        }

        osg::Vec3d getPosition() const { return mPosition; }

        osg::Vec3d getPreviousPosition() const { return mPreviousPosition; }

        /// OT3-207: the phases this object is present in (mwmp/phases.hpp); empty = untagged, which
        /// meets everything. Atomic: set on the main thread, read by the physics workers.
        void setPhaseMask(const MWMP::PhaseMask& mask) { mPhaseMask.store(mask); }

        MWMP::PhaseMask getPhaseMask() const { return mPhaseMask.load(); }

        bool isPhased() const { return mPhaseMask.any(); }

        /// OT3-505: this body is a remote player's AVATAR on the sim peer (mwmp/puppets.hpp
        /// setAvatar) or, on a client, our own or another player's copy (finding 688). Two of them
        /// do not block each other when the server's rule says players do not collide
        /// (phasefilter.hpp bodiesCollide). Atomic like the mask.
        void setAvatarBody(bool avatar) { mAvatarBody.store(avatar, std::memory_order_relaxed); }

        bool isAvatarBody() const { return mAvatarBody.load(std::memory_order_relaxed); }

        /// Findings 1232, 1233 (mwmp/bodypass.hpp): an NPC that walks with a player, and one that people
        /// keep from getting on. Set for every frame of the simulation (physicssystem.cpp
        /// prepareSimulation), atomic like the mask.
        void setCompanionBody(bool on) { mCompanionBody.store(on, std::memory_order_relaxed); }
        void setHeldUp(bool on) { mHeldUp.store(on, std::memory_order_relaxed); }

        /// Finding 1146: the player this body is or serves; asked about once a second (Actors::update).
        void setMaster(int player) { mMaster.store(player, std::memory_order_relaxed); }

        MWMP::BodySide getSide() const
        {
            return { mAvatarBody.load(std::memory_order_relaxed), mCompanionBody.load(std::memory_order_relaxed),
                mHeldUp.load(std::memory_order_relaxed), mMaster.load(std::memory_order_relaxed) };
        }

        /// OT3-874: the ROOM this object stands in (physicssystem.cpp roomOfCell): 0 for the
        /// exterior and on every engine but the sim peer, else one id per interior cell. The peer
        /// holds many interiors at once in ONE collision world, and interiors share coordinates
        /// (most sit within a few thousand units of the origin), so without it an NPC collided with
        /// another held room's floors and walls. Atomic like the mask.
        void setRoom(std::uint32_t room) { mRoom.store(room, std::memory_order_relaxed); }

        std::uint32_t getRoom() const { return mRoom.load(std::memory_order_relaxed); }

    protected:
        MWWorld::Ptr mPtr;
        std::unique_ptr<btCollisionObject> mCollisionObject;
        osg::Vec3f mVelocity;
        osg::Vec3f mSimulationPosition;
        osg::Vec3d mPosition;
        osg::Vec3d mPreviousPosition;
        MWMP::AtomicPhaseMask mPhaseMask;
        std::atomic<bool> mAvatarBody{ false };
        std::atomic<bool> mCompanionBody{ false };
        std::atomic<bool> mHeldUp{ false };
        std::atomic<int> mMaster{ 0 };
        std::atomic<std::uint32_t> mRoom{ 0 };
    };
}

#endif
