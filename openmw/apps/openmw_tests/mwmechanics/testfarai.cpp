#include "apps/openmw/mwmechanics/farai.hpp"

#include <gtest/gtest.h>

namespace
{
    using MWMechanics::FarAiClock;
    using MWMechanics::FarAiSettings;
    using MWMechanics::parseFarAiSettings;

    constexpr float dt = 0.05f; // the peer's fixed step (20 Hz)

    TEST(MWMechanicsFarAiTest, offUnlessSimPeerAndSwitchedOn)
    {
        EXPECT_FALSE(parseFarAiSettings(false, "1", "3500", "2").mEnabled); // a browser client never decimates
        EXPECT_FALSE(parseFarAiSettings(true, nullptr, nullptr, nullptr).mEnabled);
        EXPECT_FALSE(parseFarAiSettings(true, "0", "3500", "2").mEnabled);
        EXPECT_FALSE(parseFarAiSettings(true, "true", "3500", "2").mEnabled);
        EXPECT_TRUE(parseFarAiSettings(true, "1", "3500", "2").mEnabled);
    }

    TEST(MWMechanicsFarAiTest, distanceAndEveryDefaultAndClamp)
    {
        const FarAiSettings d = parseFarAiSettings(true, "1", nullptr, nullptr);
        EXPECT_EQ(d.mDistance, 3500.f);
        EXPECT_EQ(d.mEvery, 2);
        EXPECT_EQ(parseFarAiSettings(true, "1", "5000", "3").mDistance, 5000.f);
        EXPECT_EQ(parseFarAiSettings(true, "1", "5000", "3").mEvery, 3);
        EXPECT_EQ(parseFarAiSettings(true, "1", "10", "1").mDistance, FarAiSettings::sMinDistance);
        EXPECT_EQ(parseFarAiSettings(true, "1", "10", "1").mEvery, FarAiSettings::sMinEvery);
        EXPECT_EQ(parseFarAiSettings(true, "1", "1e9", "99").mDistance, FarAiSettings::sMaxDistance);
        EXPECT_EQ(parseFarAiSettings(true, "1", "1e9", "99").mEvery, FarAiSettings::sMaxEvery);
        EXPECT_EQ(parseFarAiSettings(true, "1", "abc", "x").mDistance, 3500.f);
        EXPECT_EQ(parseFarAiSettings(true, "1", "abc", "x").mEvery, 2);
        EXPECT_EQ(parseFarAiSettings(true, "1", "nan", "").mDistance, 3500.f);
    }

    TEST(MWMechanicsFarAiTest, nearActorRunsEveryFrameWithItsOwnDt)
    {
        FarAiClock clock(0);
        for (unsigned frame = 0; frame < 12; ++frame)
            EXPECT_FLOAT_EQ(clock.step(false, dt, frame, 4), dt);
    }

    TEST(MWMechanicsFarAiTest, farActorRunsOncePerEveryFramesAndLosesNoTime)
    {
        for (int every = 2; every <= 4; ++every)
            for (unsigned phase = 0; phase < 5; ++phase)
            {
                FarAiClock clock(phase);
                float total = 0.f;
                int runs = 0;
                int run = 0; // frames since the last run, including the run frame
                for (unsigned frame = 0; frame < 120; ++frame)
                {
                    const float aiDt = clock.step(true, dt, frame, every);
                    ++run;
                    if (aiDt < 0.f)
                    {
                        EXPECT_LT(run, every) << "never more than every-1 frames skipped in a row";
                        continue;
                    }
                    EXPECT_FLOAT_EQ(aiDt, dt * static_cast<float>(run)) << "the run gets the banked frames";
                    total += aiDt;
                    ++runs;
                    run = 0;
                }
                EXPECT_NEAR(total + clock.banked(), 120 * dt, 1e-3f) << "every frame's time reaches the AI";
                EXPECT_GE(runs, 120 / every);
                EXPECT_LE(runs, 120 / every + 1);
            }
    }

    TEST(MWMechanicsFarAiTest, phasesStaggerActors)
    {
        // Two far actors with consecutive phases do not run on the same frames (every = 2).
        FarAiClock a(0);
        FarAiClock b(1);
        for (unsigned frame = 0; frame < 4; ++frame)
        {
            a.step(true, dt, frame, 2);
            b.step(true, dt, frame, 2);
        }
        for (unsigned frame = 4; frame < 20; ++frame)
        {
            const bool ranA = a.step(true, dt, frame, 2) >= 0.f;
            const bool ranB = b.step(true, dt, frame, 2) >= 0.f;
            EXPECT_NE(ranA, ranB) << frame;
        }
    }

    TEST(MWMechanicsFarAiTest, comingNearCatchesUpAtOnce)
    {
        FarAiClock clock(1);
        // phase 1, every 4: frames 0..2 are skipped (frame 3 is its phase frame)
        EXPECT_LT(clock.step(true, dt, 0, 4), 0.f);
        EXPECT_LT(clock.step(true, dt, 1, 4), 0.f);
        EXPECT_FLOAT_EQ(clock.banked(), 2 * dt);
        // a player walks up: the next frame runs with everything banked plus its own dt
        EXPECT_FLOAT_EQ(clock.step(false, dt, 2, 4), 3 * dt);
        EXPECT_FLOAT_EQ(clock.banked(), 0.f);
        EXPECT_FLOAT_EQ(clock.step(false, dt, 3, 4), dt);
    }

    TEST(MWMechanicsFarAiTest, rememberedMovementIsReplayed)
    {
        FarAiClock clock(0);
        EXPECT_EQ(clock.forward(), 0.f);
        clock.rememberMovement(0.25f, 1.f);
        EXPECT_EQ(clock.side(), 0.25f);
        EXPECT_EQ(clock.forward(), 1.f);
    }
}
