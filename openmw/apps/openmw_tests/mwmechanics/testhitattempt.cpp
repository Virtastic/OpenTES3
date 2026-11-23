#include "apps/openmw/mwmechanics/hitattempt.hpp"

#include <gtest/gtest.h>

namespace
{
    using MWMechanics::dropsOwnHitAttempt;
    using MWMechanics::playerBodyHitAttemptStale;

    // OT3-914: a player body (the player, or an avatar on the sim peer) is never in combat (its AI
    // is off), so "not in combat" must not wipe whom it struck: its follower joins that fight on
    // a ~1 s engage timer and needs to see it for longer than one frame.
    TEST(MWMechanicsHitAttemptTest, playerBodyKeepsItsMemoryOutOfCombat)
    {
        EXPECT_FALSE(dropsOwnHitAttempt(true, false, false, true));
        EXPECT_FALSE(dropsOwnHitAttempt(true, false, false, false));
        EXPECT_FALSE(dropsOwnHitAttempt(true, true, false, true)); // the player body's own death: its own branch
    }

    TEST(MWMechanicsHitAttemptTest, anyOtherActorDropsItAsVanilla)
    {
        EXPECT_FALSE(dropsOwnHitAttempt(false, false, true, true));
        EXPECT_TRUE(dropsOwnHitAttempt(false, false, false, true)); // out of combat
        EXPECT_TRUE(dropsOwnHitAttempt(false, true, true, true)); // dead
        EXPECT_TRUE(dropsOwnHitAttempt(false, false, true, false)); // out of the processing range
    }

    TEST(MWMechanicsHitAttemptTest, playerBodyForgetsAFoeThatStopsFighting)
    {
        // the struck mudcrab fights back: remembered, so the companion sides with its leader
        EXPECT_FALSE(playerBodyHitAttemptStale(true, true, false, true, true));
        EXPECT_TRUE(playerBodyHitAttemptStale(false, false, false, false, false)); // gone
        EXPECT_TRUE(playerBodyHitAttemptStale(true, false, false, true, true)); // not in a cell
        EXPECT_TRUE(playerBodyHitAttemptStale(true, true, true, true, true)); // dead
        EXPECT_TRUE(playerBodyHitAttemptStale(true, true, false, false, true)); // stopped fighting
        EXPECT_TRUE(playerBodyHitAttemptStale(true, true, false, true, false)); // out of range
    }
}
