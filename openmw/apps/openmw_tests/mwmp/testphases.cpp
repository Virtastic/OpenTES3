#include "apps/openmw/mwmp/phases.hpp"

#include <gtest/gtest.h>

#include <atomic>
#include <thread>

namespace
{
    using namespace MWMP;

    ESM::RefNum ref(std::uint32_t index, std::int32_t file = 0)
    {
        return ESM::RefNum{ index, file };
    }

    struct MWMPPhasesTest : ::testing::Test
    {
        void SetUp() override { clearPhases(); }
        void TearDown() override { clearPhases(); }
    };

    TEST_F(MWMPPhasesTest, untaggedRefsMeetEverything)
    {
        EXPECT_FALSE(phaseMaskOf(ref(1)).any());
        EXPECT_TRUE(phasesMeet(ref(1), ref(2)));
        setRefPhases(ref(2), { "a" });
        EXPECT_TRUE(phasesMeet(ref(1), ref(2)));
        EXPECT_EQ(phasedRefCount(), 1u);
    }

    TEST_F(MWMPPhasesTest, differentPhasesDoNotMeet)
    {
        setRefPhases(ref(1), { "a" });
        setRefPhases(ref(2), { "b" });
        setRefPhases(ref(3), { "base", "b" });
        EXPECT_FALSE(phasesMeet(ref(1), ref(2)));
        EXPECT_TRUE(phasesMeet(ref(2), ref(3)));
        EXPECT_FALSE(phasesMeet(ref(1), ref(3)));
    }

    TEST_F(MWMPPhasesTest, tagsAreSortedDedupedAndClearable)
    {
        setRefPhases(ref(1), { "b", "a", "b", "" });
        EXPECT_EQ(refPhases(ref(1)), (std::vector<std::string>{ "a", "b" }));
        EXPECT_FALSE(setRefPhases(ref(1), {}).any());
        EXPECT_TRUE(refPhases(ref(1)).empty());
        EXPECT_EQ(phasedRefCount(), 0u);
    }

    TEST_F(MWMPPhasesTest, aKeptKeyKeepsItsBit)
    {
        const PhaseMask a = setRefPhases(ref(1), { "a" });
        const PhaseMask ab = setRefPhases(ref(1), { "a", "b" });
        for (int i = 0; i < PhaseMask::sBits; ++i)
        {
            PhaseMask one;
            one.set(i);
            if (one.intersects(a))
                EXPECT_TRUE(one.intersects(ab));
        }
    }

    // OT3-1858 (finding 511): two hundred characters with their own worlds on the one peer of the
    // one world. Past 64 two of them shared a bit and fought each other's actors.
    TEST_F(MWMPPhasesTest, twoHundredAndFortyPhasesNeverMeet)
    {
        for (std::uint32_t i = 0; i < 240; ++i)
            setRefPhases(ref(i + 1), { "k" + std::to_string(i) });
        for (std::uint32_t i = 0; i < 240; ++i)
            for (std::uint32_t j = 0; j < 240; ++j)
                ASSERT_EQ(phasesMeet(ref(i + 1), ref(j + 1)), i == j) << i << " " << j;
    }

    TEST_F(MWMPPhasesTest, moreKeysThanBitsShareBitsAndStillMeetThemselves)
    {
        for (std::uint32_t i = 0; i < PhaseMask::sBits + 40; ++i)
            setRefPhases(ref(i + 1), { "k" + std::to_string(i) });
        for (std::uint32_t i = 0; i < PhaseMask::sBits + 40; ++i)
            EXPECT_TRUE(phaseMaskOf(ref(i + 1)).any());
        EXPECT_FALSE(phasesMeet(ref(1), ref(2))); // the first sBits own their bits
    }

    TEST_F(MWMPPhasesTest, theCopyAPhysicsObjectCarriesIsNeverEmptyDuringARetag)
    {
        PhaseMask low, high;
        low.set(3);
        high.set(200);
        AtomicPhaseMask carried;
        EXPECT_FALSE(carried.any());
        carried.store(high);
        std::atomic<bool> stop{ false };
        std::atomic<int> empty{ 0 };
        std::thread reader([&] {
            while (!stop.load())
                if (!carried.load().any())
                    ++empty;
        });
        for (int i = 0; i < 200000; ++i)
            carried.store(i % 2 == 0 ? low : high);
        stop.store(true);
        reader.join();
        EXPECT_EQ(empty.load(), 0);
        EXPECT_TRUE(carried.load() == high);
        carried.store(PhaseMask());
        EXPECT_FALSE(carried.any());
        EXPECT_FALSE(carried.load().any());
    }

    TEST_F(MWMPPhasesTest, releasedBitsAreReused)
    {
        for (std::uint32_t i = 0; i < PhaseMask::sBits; ++i)
            setRefPhases(ref(i + 1), { "k" + std::to_string(i) });
        const PhaseMask freed = phaseMaskOf(ref(1));
        setRefPhases(ref(1), {});
        EXPECT_TRUE(setRefPhases(ref(1000), { "fresh" }) == freed);
    }

    // Finding 2533: a short crowd between two questions is not missed, and is not said for ever.
    TEST_F(MWMPPhasesTest, theMostKeysInUseSinceLastAsked)
    {
        EXPECT_EQ(takeMostPhaseKeys(), 0u);
        setRefPhases(ref(1), { "a", "b" });
        setRefPhases(ref(2), { "b", "c" });
        setRefPhases(ref(2), {});
        setRefPhases(ref(1), { "a" });
        EXPECT_EQ(takeMostPhaseKeys(), 3u);
        EXPECT_EQ(takeMostPhaseKeys(), 1u);
        for (std::uint32_t i = 0; i < PhaseMask::sBits + 4; ++i)
            setRefPhases(ref(i + 10), { "k" + std::to_string(i) });
        EXPECT_EQ(takeMostPhaseKeys(), static_cast<std::size_t>(PhaseMask::sBits) + 5); // keys, not bits
    }

    // OT3-268: a phase-only variant (a runtime copy: generated RefNum, content file -1) tagged K
    // beside its content original tagged "every active phase but K". An avatar in K meets the
    // variant only; an avatar in any other phase meets the original only. getHitContact and AI
    // target picking ask exactly this.
    TEST_F(MWMPPhasesTest, variantAndOriginalNeverShareAPhase)
    {
        const ESM::RefNum original = ref(42, 0);
        const ESM::RefNum variant = ref(7, -1);
        const ESM::RefNum avatarK = ref(100, -1);
        const ESM::RefNum avatarBase = ref(101, -1);
        const ESM::RefNum avatarJ = ref(102, -1);
        setRefPhases(variant, { "K" });
        setRefPhases(original, { "base", "J" });
        setRefPhases(avatarK, { "K" });
        setRefPhases(avatarBase, { "base" });
        setRefPhases(avatarJ, { "J" });
        EXPECT_TRUE(phasesMeet(avatarK, variant));
        EXPECT_FALSE(phasesMeet(avatarK, original));
        EXPECT_TRUE(phasesMeet(avatarBase, original));
        EXPECT_FALSE(phasesMeet(avatarBase, variant));
        EXPECT_TRUE(phasesMeet(avatarJ, original));
        EXPECT_FALSE(phasesMeet(avatarJ, variant));
        EXPECT_FALSE(phasesMeet(variant, original));
        // Retired: the original goes back to base and meets everyone again.
        setRefPhases(variant, {});
        setRefPhases(original, {});
        EXPECT_TRUE(phasesMeet(avatarK, original));
    }
}
