// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The little of the engine mwmechanics/obstacle.cpp touches, so that the file itself is compiled and run on the
// host (finding 523, server/test/blockedwalk.test.ts). The world is a list of boxes, a sea and nothing else.
#pragma once
#include <algorithm>
#include <cmath>
#include <list>
#include <map>
#include <string>
#include <string_view>
#include <vector>

namespace osg
{
    constexpr double PI = 3.14159265358979323846;
    struct Vec3f
    {
        float v[3];
        Vec3f(float x = 0, float y = 0, float z = 0) : v{ x, y, z } {}
        float& x() { return v[0]; }
        float& y() { return v[1]; }
        float& z() { return v[2]; }
        float x() const { return v[0]; }
        float y() const { return v[1]; }
        float z() const { return v[2]; }
        Vec3f operator+(const Vec3f& o) const { return { v[0] + o.v[0], v[1] + o.v[1], v[2] + o.v[2] }; }
        Vec3f operator-(const Vec3f& o) const { return { v[0] - o.v[0], v[1] - o.v[1], v[2] - o.v[2] }; }
        Vec3f operator-() const { return { -v[0], -v[1], -v[2] }; }
        Vec3f operator*(float f) const { return { v[0] * f, v[1] * f, v[2] * f }; }
        float operator*(const Vec3f& o) const { return v[0] * o.v[0] + v[1] * o.v[1] + v[2] * o.v[2]; }
        bool operator!=(const Vec3f& o) const { return v[0] != o.v[0] || v[1] != o.v[1] || v[2] != o.v[2]; }
        float length2() const { return *this * *this; }
        float length() const { return std::sqrt(length2()); }
        void normalize()
        {
            if (const float l = length(); l > 0)
                *this = *this * (1 / l);
        }
    };
    inline const Vec3f Z_AXIS{ 0, 0, 1 };
    struct Quat // about the vertical only
    {
        float a;
        Quat(float angle = 0, const Vec3f& axis = Z_AXIS) : a(angle * axis.z()) {}
        Vec3f operator*(const Vec3f& p) const
        {
            return { p.x() * std::cos(a) - p.y() * std::sin(a), p.x() * std::sin(a) + p.y() * std::cos(a), p.z() };
        }
    };
}

namespace ESM
{
    using RefId = std::string;
    struct Position
    {
        float pos[3]{}, rot[3]{};
        osg::Vec3f asVec3() const { return { pos[0], pos[1], pos[2] }; }
    };
    struct Door
    {
    };
    struct Script
    {
        std::string mScriptText;
    };
}

namespace Misc::StringUtils
{
    inline std::string_view::size_type ciFind(std::string_view s, std::string_view p) { return s.find(p); }
}

namespace MWMechanics
{
    struct Movement;
    struct CreatureStats;
}

namespace MWWorld
{
    enum class DoorState
    {
        Idle,
        Opening,
        Closing
    };
    struct Node
    {
        const ESM::Position* p;
        osg::Quat getAttitude() const { return osg::Quat(p->rot[2], -osg::Z_AXIS); }
    };
    struct RefData
    {
        ESM::Position mPosition;
        Node mNode{ &mPosition };
        const ESM::Position& getPosition() const { return mPosition; }
        const Node* getBaseNode() const { return &mNode; }
        bool isEnabled() const { return true; }
    };
    struct CellRef
    {
        ESM::Position mPosition;
        const ESM::Position& getPosition() const { return mPosition; }
        const CellRef* getRefNum() const { return this; }
    };
    struct LiveCellRefBase
    {
        RefData mData;
        CellRef mRef;
        std::string mScript;
        float mSpeed = 100, mMaxSpeed = 100;
        MWMechanics::Movement* mMovement = nullptr; // crowdstep_test.cpp
        MWMechanics::CreatureStats* mStats = nullptr;
        bool isDeleted() const { return false; }
    };
    template <class T>
    struct LiveCellRef : LiveCellRefBase
    {
    };
    struct CellStore;
    struct Class;
    struct Ptr
    {
        LiveCellRefBase* mRef = nullptr;
        CellStore* mCell = nullptr;
        bool isEmpty() const { return mRef == nullptr; }
        LiveCellRefBase* getBase() const { return mRef; }
        RefData& getRefData() const { return mRef->mData; }
        CellRef& getCellRef() const { return mRef->mRef; }
        CellStore* getCell() const { return mCell; }
        const Class& getClass() const;
        bool operator==(const Ptr& o) const { return mRef == o.mRef; }
    };
    struct ConstPtr : Ptr
    {
        ConstPtr() = default;
        ConstPtr(const Ptr& p) : Ptr(p) {}
    };
    struct Class
    {
        DoorState getDoorState(const Ptr&) const { return DoorState::Idle; }
        ESM::RefId getScript(const Ptr& p) const { return p.mRef->mScript; }
        float getCurrentSpeed(const Ptr& p) const { return p.mRef->mSpeed; }
        float getMaxSpeed(const Ptr& p) const { return p.mRef->mMaxSpeed; }
        MWMechanics::Movement& getMovementSettings(const Ptr& p) const { return *p.mRef->mMovement; }
        MWMechanics::CreatureStats& getCreatureStats(const Ptr& p) const { return *p.mRef->mStats; }
    };
    inline const Class& Ptr::getClass() const
    {
        static const Class c;
        return c;
    }
    struct Cell
    {
        bool mWet = false;
        bool hasWater() const { return mWet; }
    };
    struct CellStore
    {
        Cell mCell;
        float mWater = 0;
        std::list<LiveCellRef<ESM::Door>> mDoors;
        const Cell* getCell() const { return &mCell; }
        float getWaterLevel() const { return mWater; }
        template <class T, class V>
        void forEachType(V& visitor)
        {
            for (auto& d : mDoors)
                if (!visitor(Ptr{ &d, this }))
                    return;
        }
    };
    template <class T>
    struct Store
    {
        const T* search(const ESM::RefId& id) const
        {
            static const T lava{ "if ( GetStandingActor == 1 ) HurtStandingActor 20.0" }, other{ "PlayLoopSound3D" };
            return id == "lava" ? &lava : &other;
        }
    };
    struct ESMStore
    {
        template <class T>
        const Store<T>& get() const
        {
            static const Store<T> s;
            return s;
        }
    };
}

struct Box
{
    float x0, x1, y0, y1, z0, z1; // z1: its top
    std::string script;
    MWWorld::LiveCellRefBase ref{};
};

namespace MWPhysics
{
    enum
    {
        CollisionType_World = 1,
        CollisionType_HeightMap = 2
    };
    struct RayCastingResult
    {
        bool mHit = false;
        osg::Vec3f mHitPos;
        MWWorld::Ptr mHitObject;
    };
    struct RayCastingInterface
    {
        std::vector<Box> mBoxes;
        mutable long mRays = 0;
        // Straight down only: the highest top under the start of the ray.
        RayCastingResult castRay(const osg::Vec3f& from, const osg::Vec3f& to, const std::vector<MWWorld::ConstPtr>& ignore,
            const std::vector<MWWorld::Ptr>&, int) const
        {
            ++mRays;
            RayCastingResult r;
            if (ignore.empty() || ignore.front().isEmpty())
                std::abort(); // OT3-875: a ray for nobody meets every room of the sim peer
            for (const Box& b : mBoxes)
                if (from.x() >= b.x0 && from.x() <= b.x1 && from.y() >= b.y0 && from.y() <= b.y1 && b.z1 <= from.z()
                    && b.z1 >= to.z() && (!r.mHit || b.z1 > r.mHitPos.z()))
                {
                    r.mHit = true;
                    r.mHitPos = { from.x(), from.y(), b.z1 };
                    auto* ref = const_cast<MWWorld::LiveCellRefBase*>(&b.ref);
                    ref->mScript = b.script;
                    r.mHitObject = { ref, nullptr };
                }
            return r;
        }
    };
}

namespace MWBase
{
    struct MechanicsManager
    {
        bool isAIActive() const { return true; }
        bool awarenessCheck(const MWWorld::Ptr&, const MWWorld::Ptr&) const { return true; }
    };
    struct World
    {
        bool getLOS(const MWWorld::Ptr&, const MWWorld::Ptr&) const { return true; }
        MWPhysics::RayCastingInterface mRays;
        bool isFlying(const MWWorld::Ptr&) const { return false; }
        bool isSwimming(const MWWorld::ConstPtr&) const { return false; }
        osg::Vec3f getHalfExtents(const MWWorld::Ptr&) const { return { 29, 29, 64 }; }
        const MWPhysics::RayCastingInterface* getRayCasting() const { return &mRays; }
    };
    struct Environment
    {
        World mWorld;
        MWWorld::ESMStore mStore;
        float mFrame = 1.f / 30.f;
        World* getWorld() { return &mWorld; }
        MechanicsManager mMechanics;
        MechanicsManager* getMechanicsManager() { return &mMechanics; }
        const MWWorld::ESMStore* getESMStore() const { return &mStore; }
        float getFrameDuration() const { return mFrame; }
        static Environment& get()
        {
            static Environment e;
            return e;
        }
    };
}
