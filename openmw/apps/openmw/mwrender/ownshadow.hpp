// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef GAME_RENDER_OWNSHADOW_H
#define GAME_RENDER_OWNSHADOW_H

#include "npcanimation.hpp"

#include <map>
#include <memory>
#include <string>

namespace MWRender
{
    /// OT3-1211 ([Shadows] web own shadow): in first person only the player's arms are drawn, and arms cast no shadow, so
    /// the player had none. This is the player's whole body, seen by the shadow maps' camera alone. It stands at the
    /// player's feet, not at the eye, and is a likeness: it follows what the arms do and wear, once a frame, and changes
    /// nothing of the player (NpcAnimation::VM_ShadowOnly).
    class OwnShadow : public NpcAnimation
    {
    public:
        /// The player's body as `arms` is dressed now, below the player's node.
        static osg::ref_ptr<OwnShadow> make(
            const NpcAnimation& arms, osg::Group& playerNode, Resource::ResourceSystem* resourceSystem);

        ~OwnShadow();

        /// Once a frame, after the arms were moved.
        void follow(const NpcAnimation& arms, float duration);

        /// false: no shadow map is drawn (night, rain, a room without shadows), so the body rests.
        void setCasting(bool casting);

        /// The arrow on the bow, like the arms'. Never a weapon that is thrown: taking that in hand is a sound, whoever
        /// shows it, and the arms made it already.
        void attachArrow() override;

    private:
        struct Step
        {
            std::shared_ptr<float> mArmsTime; // a new one for every time the arms start a movement
            std::string mGroup;
            bool mOwnPace = false; // goes round by itself; otherwise it stands where the arms stand
            float mPace = 1.f;
        };

        OwnShadow(const MWWorld::Ptr& player, osg::ref_ptr<osg::Group> body, Resource::ResourceSystem* resourceSystem);

        void followGear(const NpcAnimation& arms);
        void followMovements(const NpcAnimation& arms);
        void startStep(const AnimState& arms, const AnimPriority& priority, int mask, Step& step);

        osg::ref_ptr<osg::Group> mBody;
        osg::ref_ptr<osg::Group> mPlayerNode;
        osg::ref_ptr<osg::Group> mSteppedRoot; // the skeleton mSteps was started on; a rebuilt one starts again
        std::map<std::string, Step, std::less<>> mSteps; // by the arms' group
        unsigned int mGearSeen = 0;
    };
}

#endif
