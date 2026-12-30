// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#include "ownshadow.hpp"

#include <limits>
#include <vector>

#include <osg/Camera>
#include <osg/MatrixTransform>
#include <osgUtil/CullVisitor>
#include <osgUtil/IntersectionVisitor>

#include <components/esm3/loadnpc.hpp>
#include <components/esm3/loadrace.hpp>
#include <components/esm3/loadweap.hpp>
#include <components/sceneutil/lightmanager.hpp>

#include "../mwbase/environment.hpp"
#include "../mwbase/world.hpp"

#include "../mwmechanics/character.hpp"
#include "../mwmechanics/creaturestats.hpp"
#include "../mwmechanics/weapontype.hpp"

#include "../mwworld/class.hpp"
#include "../mwworld/esmstore.hpp"
#include "../mwworld/inventorystore.hpp"

#include "ownshadowsteps.hpp"

namespace MWRender
{
    namespace
    {
        /// Drawn into the shadow maps and nowhere else: every other camera (the player's eye, the two water cameras, the
        /// map) and every ray passes by. By the camera's name and not by a node mask: the shadow pass only sees what the
        /// eye's own mask lets through (MWShadowTechnique::cullShadowCastingScene), and no camera made later can forget it.
        class ShadowOnlyNode : public osg::MatrixTransform
        {
        public:
            void traverse(osg::NodeVisitor& nv) override
            {
                if (nv.getVisitorType() == osg::NodeVisitor::CULL_VISITOR)
                {
                    osgUtil::CullVisitor* const cv = nv.asCullVisitor();
                    if (cv == nullptr || cv->getCurrentCamera() == nullptr
                        || cv->getCurrentCamera()->getName() != "ShadowCamera")
                        return;
                }
                else if (dynamic_cast<osgUtil::IntersectionVisitor*>(&nv) != nullptr)
                    return;
                osg::MatrixTransform::traverse(nv);
            }
        };
    }

    osg::ref_ptr<OwnShadow> OwnShadow::make(
        const NpcAnimation& arms, osg::Group& playerNode, Resource::ResourceSystem* resourceSystem)
    {
        const MWWorld::Ptr player = arms.mPtr;
        const ESM::NPC* const npc = player.get<ESM::NPC>()->mBase;
        const ESM::Race* const race = MWBase::Environment::get().getESMStore()->get<ESM::Race>().find(npc->mRace);
        const float height = npc->isMale() ? race->mData.mMaleHeight : race->mData.mFemaleHeight;
        const float weight = npc->isMale() ? race->mData.mMaleWeight : race->mData.mFemaleWeight;

        osg::ref_ptr<ShadowOnlyNode> body = new ShadowOnlyNode;
        body->setName("Own Shadow");
        // In first person the player's node is as wide as it is high (Npc::adjustScale); a body is as wide as its race.
        if (height > 0.f)
            body->setMatrix(osg::Matrix::scale(weight / height, weight / height, 1.f));
        playerNode.addChild(body);

        osg::ref_ptr<OwnShadow> shadow = new OwnShadow(player, body, resourceSystem);
        shadow->mPlayerNode = &playerNode;
        shadow->mGearSeen = arms.mGearWorn;
        return shadow;
    }

    OwnShadow::OwnShadow(
        const MWWorld::Ptr& player, osg::ref_ptr<osg::Group> body, Resource::ResourceSystem* resourceSystem)
        : NpcAnimation(player, body, resourceSystem, true, VM_ShadowOnly)
        , mBody(std::move(body))
    {
        enableHeadAnimation(false);
        // A thing that shines in the pack (ActorAnimation) shines once, at the player.
        for (unsigned int i = mBody->getNumChildren(); i-- > 0;)
            if (dynamic_cast<SceneUtil::LightSource*>(mBody->getChild(i)) != nullptr)
                mBody->removeChild(i);
    }

    OwnShadow::~OwnShadow()
    {
        if (mPlayerNode != nullptr)
            mPlayerNode->removeChild(mBody);
    }

    void OwnShadow::setCasting(bool casting)
    {
        mBody->setNodeMask(casting ? ~0u : 0u);
    }

    void OwnShadow::follow(const NpcAnimation& arms, float duration)
    {
        followGear(arms);

        if (mAccumulate != arms.mAccumulate)
            setAccumulation(arms.mAccumulate);
        if (mShownRootGroup != arms.mShownRootGroup)
            showRootTravel(arms.mShownRootGroup);
        setPlayScriptedOnly(arms.mPlayScriptedOnly);
        setPitchFactor(arms.mPitchFactor);
        setHeadPitch(arms.mHeadPitchRadians);
        setHeadYaw(arms.mHeadYawRadians);
        setUpperBodyYawRadians(arms.mUpperBodyYawRadians);
        setLegsYawRadians(arms.mLegsYawRadians);
        setBodyPitchRadians(arms.mBodyPitchRadians);
        setAlpha(arms.mAlpha, arms.mGhost, arms.mGhostFade);

        followMovements(arms);
        runAnimation(duration);
    }

    void OwnShadow::followGear(const NpcAnimation& arms)
    {
        if (mGearSeen != arms.mGearWorn)
        {
            mGearSeen = arms.mGearWorn;
            if (!holdKit())
                updateParts(); // builds the body anew for a werewolf or a vampire
        }
        showKitWhenHere();

        if (mShowWeapons != arms.mShowWeapons)
            showWeapons(arms.mShowWeapons);
        if (mShowCarriedLeft != arms.mShowCarriedLeft)
            showCarriedLeft(arms.mShowCarriedLeft);
        if (isArrowAttached() != arms.isArrowAttached())
        {
            if (arms.isArrowAttached())
                attachArrow();
            else
                detachArrow();
        }
        if (mWeaponGroup != arms.mWeaponGroup || mWeaponGroupRelative != arms.mWeaponGroupRelative)
            setWeaponGroup(arms.mWeaponGroup, arms.mWeaponGroupRelative);
    }

    void OwnShadow::attachArrow()
    {
        // Also reached from updateParts() with an arrow on the bow, when the player takes throwing stars instead.
        const MWWorld::InventoryStore& inv = mPtr.getClass().getInventoryStore(mPtr);
        const MWWorld::ConstContainerStoreIterator weapon = inv.getSlot(MWWorld::InventoryStore::Slot_CarriedRight);
        if (weapon != inv.end() && weapon->getType() == ESM::Weapon::sRecordId
            && MWMechanics::getWeaponType(weapon->get<ESM::Weapon>()->mBase->mData.mType)->mWeaponClass
                == ESM::WeaponType::Thrown)
            return;
        NpcAnimation::attachArrow();
    }

    void OwnShadow::followMovements(const NpcAnimation& arms)
    {
        if (mSteppedRoot != mObjectRoot)
        {
            mSteppedRoot = mObjectRoot;
            mSteps.clear();
        }

        const MWBase::World& world = *MWBase::Environment::get().getWorld();
        const bool swims = world.isSwimming(mPtr);
        const bool sneaks = !swims && world.isOnGround(mPtr)
            && mPtr.getClass().getCreatureStats(mPtr).getStance(MWMechanics::CreatureStats::Stance_Sneak);

        struct Wanted
        {
            const AnimState* mArms;
            Step* mStep;
            AnimPriority mPriority;
            int mMask;
        };
        std::vector<Wanted> start;
        std::map<std::string, Step, std::less<>> steps;
        bool changed = false;
        for (const auto& [name, state] : arms.mStates)
        {
            const std::string group = OwnShadowSteps::bodyGroup(
                name, sneaks, swims, [&](std::string_view g) { return arms.hasAnimation(g); },
                [&](std::string_view g) { return hasAnimation(g); });
            if (!hasAnimation(group))
                continue;

            AnimPriority priority = state.mPriority;
            int mask = state.mBlendMask;
            if (group != name) // as CharacterController plays them in third person
            {
                mask = BlendMask_All;
                if (group == "idleswim")
                    priority = AnimPriority(MWMechanics::Priority_SwimIdle);
                else if (group == "idlesneak")
                {
                    priority = AnimPriority(MWMechanics::Priority_Default);
                    priority[BoneGroup_LowerBody] = MWMechanics::Priority_SneakIdleLowerBody;
                }
            }

            Step step;
            const auto known = mSteps.find(name);
            const auto playing = mStates.find(group);
            const bool same = known != mSteps.end() && known->second.mGroup == group;
            // Standing still starts anew every few seconds; what goes round by itself goes on through that.
            if (same
                && (known->second.mArmsTime == state.mTime
                    || (known->second.mOwnPace && state.mLoopCount > 0 && playing != mStates.end())))
            {
                step = known->second;
                step.mArmsTime = state.mTime;
                // Not playing: it could not be started, and is not tried again every frame.
                if (playing != mStates.end()
                    && (!(playing->second.mPriority == priority) || playing->second.mBlendMask != mask))
                {
                    playing->second.mPriority = priority;
                    playing->second.mBlendMask = mask;
                    changed = true;
                }
                steps[name] = std::move(step);
            }
            else
            {
                step.mArmsTime = state.mTime;
                step.mGroup = group;
                Step& kept = steps[name] = std::move(step);
                start.push_back({ &state, &kept, priority, mask });
            }
        }

        // Dropped here, since what else ends a movement (Animation) tells the scripts that the PLAYER's has ended.
        for (auto it = mStates.begin(); it != mStates.end();)
        {
            bool stays = false;
            for (const auto& [name, step] : steps)
                stays = stays || step.mGroup == it->first;
            for (const Wanted& wanted : start)
                stays = stays && wanted.mStep->mGroup != it->first;
            if (stays)
                ++it;
            else
            {
                it = mStates.erase(it);
                changed = true;
            }
        }
        mSteps.swap(steps); // the nodes, and so the pointers in `start`, stay where they are

        for (const Wanted& wanted : start)
        {
            if (mStates.contains(wanted.mStep->mGroup))
                continue; // two of the arms' movements are one of the body's
            for (auto it = mStates.begin(); it != mStates.end();) // play() would end it, and say so
                it = it->second.mPriority == wanted.mPriority ? mStates.erase(it) : std::next(it);
            startStep(*wanted.mArms, wanted.mPriority, wanted.mMask, *wanted.mStep);
            changed = false; // play() has done it
        }
        if (changed)
            resetActiveGroups();

        for (const auto& [name, step] : mSteps)
        {
            const auto body = mStates.find(step.mGroup);
            const auto real = arms.mStates.find(name);
            if (body == mStates.end() || real == arms.mStates.end())
                continue;
            if (step.mOwnPace)
            {
                body->second.mSpeedMult = real->second.mSpeedMult * step.mPace;
                body->second.mLoopingEnabled = real->second.mLoopingEnabled;
            }
            else
            {
                body->second.mPlaying = false; // runAnimation() leaves it where it is put
                body->second.setTime(body->second.mStartTime
                    + OwnShadowSteps::into(real->second.getTime() - real->second.mStartTime,
                        real->second.mStopTime - real->second.mStartTime,
                        body->second.mStopTime - body->second.mStartTime));
            }
        }
    }

    void OwnShadow::startStep(const AnimState& arms, const AnimPriority& priority, int mask, Step& step)
    {
        const bool other = step.mGroup != arms.mGroupname;
        play(step.mGroup, priority, mask, false, arms.mSpeedMult, arms.mStartKey, arms.mStopKey,
            other ? 0.f : arms.getCompletion(), std::numeric_limits<uint32_t>::max(), true);
        const auto body = mStates.find(step.mGroup);
        if (body == mStates.end())
            return;
        step.mOwnPace = other
            || (arms.mLoopCount > 0
                && !OwnShadowSteps::sameLength(
                    arms.mStopTime - arms.mStartTime, body->second.mStopTime - body->second.mStartTime));
        if (other && !OwnShadowSteps::isStanding(arms.mGroupname))
            step.mPace = OwnShadowSteps::pace(arms.mGroupname, getVelocity(step.mGroup));
    }
}
