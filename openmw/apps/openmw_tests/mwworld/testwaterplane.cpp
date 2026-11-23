#include "apps/openmw/mwworld/waterplane.hpp"

#include <gtest/gtest.h>

// OT3-912: the sim peer's one physics water plane. The same vectors as
// server/test/simpeerwater.test.ts.
namespace
{
    using MWWorld::cellWaterPlane;
    using MWWorld::diffRoomWater;
    using MWWorld::simPeerRoomWaterLevel;
    using MWWorld::simPeerWaterPlane;
    using MWWorld::WaterCellInfo;
    using MWWorld::WaterPlane;

    const WaterCellInfo exterior{ true, true, 0.f };
    const WaterCellInfo dryInterior{ false, false, -1.f };
    const WaterCellInfo wetInterior{ false, true, -512.f };

    TEST(MWWorldWaterPlaneTest, vanillaFollowsTheCellItLoads)
    {
        EXPECT_EQ(cellWaterPlane(exterior), (WaterPlane{ true, 0.f }));
        EXPECT_EQ(cellWaterPlane(dryInterior), (WaterPlane{ false, 0.f }));
        EXPECT_EQ(cellWaterPlane(wetInterior), (WaterPlane{ true, -512.f }));
        // An exterior always has water, whatever its flag says.
        EXPECT_EQ(cellWaterPlane(WaterCellInfo{ true, false, 0.f }), (WaterPlane{ true, 0.f }));
    }

    TEST(MWWorldWaterPlaneTest, peerKeepsTheExteriorPlaneWhileAnExteriorIsHeld)
    {
        // The bug: a dry interior anchor loaded after the exteriors switched the plane off.
        EXPECT_EQ(simPeerWaterPlane(0.f, &dryInterior), (WaterPlane{ true, 0.f }));
        // An interior with water did not move it to its own level either.
        EXPECT_EQ(simPeerWaterPlane(0.f, &wetInterior), (WaterPlane{ true, 0.f }));
        EXPECT_EQ(simPeerWaterPlane(0.f, &exterior), (WaterPlane{ true, 0.f }));
        EXPECT_EQ(simPeerWaterPlane(0.f, nullptr), (WaterPlane{ true, 0.f }));
    }

    TEST(MWWorldWaterPlaneTest, peerWithNoExteriorHeldFollowsTheDecidingCell)
    {
        EXPECT_EQ(simPeerWaterPlane(std::nullopt, &dryInterior), (WaterPlane{ false, 0.f }));
        EXPECT_EQ(simPeerWaterPlane(std::nullopt, &wetInterior), (WaterPlane{ true, -512.f }));
        EXPECT_FALSE(simPeerWaterPlane(std::nullopt, nullptr).has_value());
    }

    // OT3-913: one plane per held interior room with water, at its own level.
    TEST(MWWorldWaterPlaneTest, peerGivesEachWetInteriorRoomItsOwnPlane)
    {
        EXPECT_EQ(simPeerRoomWaterLevel(wetInterior), std::optional<float>(-512.f));
        EXPECT_FALSE(simPeerRoomWaterLevel(dryInterior).has_value());
        // The exterior's water is the shared room-0 plane, never a room plane.
        EXPECT_FALSE(simPeerRoomWaterLevel(exterior).has_value());
    }

    TEST(MWWorldWaterPlaneTest, roomPlanesFollowTheHeldCells)
    {
        // A wet interior loads: its room gets a plane.
        auto changes = diffRoomWater({}, { { 3, -512.f } });
        EXPECT_TRUE(changes.mRemove.empty());
        ASSERT_EQ(changes.mSet.size(), 1u);
        EXPECT_EQ(changes.mSet[0], (std::pair<std::uint32_t, float>{ 3, -512.f }));

        // SetWaterLevel in room 3 moves only room 3's plane; room 5 is untouched.
        changes = diffRoomWater({ { 3, -512.f }, { 5, 100.f } }, { { 3, -256.f }, { 5, 100.f } });
        EXPECT_TRUE(changes.mRemove.empty());
        ASSERT_EQ(changes.mSet.size(), 1u);
        EXPECT_EQ(changes.mSet[0], (std::pair<std::uint32_t, float>{ 3, -256.f }));

        // Room 5 unloads: its plane goes, room 3 keeps its own.
        changes = diffRoomWater({ { 3, -256.f }, { 5, 100.f } }, { { 3, -256.f } });
        EXPECT_EQ(changes.mRemove, (std::vector<std::uint32_t>{ 5 }));
        EXPECT_TRUE(changes.mSet.empty());

        // Room 0 (the exterior) is never a room plane.
        changes = diffRoomWater({ { 0, 0.f } }, { { 0, 0.f } });
        EXPECT_EQ(changes.mRemove, (std::vector<std::uint32_t>{ 0 }));
        EXPECT_TRUE(changes.mSet.empty());
    }
}
