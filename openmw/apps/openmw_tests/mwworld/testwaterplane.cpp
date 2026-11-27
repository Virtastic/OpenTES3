#include "apps/openmw/mwworld/waterplane.hpp"

#include <gtest/gtest.h>

// OT3-912: the sim peer's one physics water plane. The same vectors as
// server/test/simpeerwater.test.ts.
namespace
{
    using MWWorld::actorWaterLevel;
    using MWWorld::cellWaterPlane;
    using MWWorld::describeSimPeerWater;
    using MWWorld::diffRoomWater;
    using MWWorld::scriptWaterCell;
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

    // OT3-912/913: the line the peer says when its planes change (s912 reads it).
    TEST(MWWorldWaterPlaneTest, peerSaysItsPlanesSortedAndKeyedWithoutLevels)
    {
        const std::optional<WaterPlane> shared = WaterPlane{ true, 0.f };
        const std::string said = describeSimPeerWater(shared, true, { { "Zeta Cave", -760.4f }, { "Addamasartus", -760.f } },
            { "Seyda Neen, Census and Excise Office", "Arrille" }, true);
        EXPECT_EQ(said,
            "water planes: shared on at 0 (an exterior is held) | rooms: Addamasartus at -760; Zeta Cave at -760"
            " | dry: Arrille; Seyda Neen, Census and Excise Office");
        // The key: no levels, so a SetWaterLevel run every frame does not change it.
        EXPECT_EQ(describeSimPeerWater(shared, true, { { "Addamasartus", -700.f } }, {}, false),
            describeSimPeerWater(shared, true, { { "Addamasartus", -760.f } }, {}, false));
        EXPECT_NE(describeSimPeerWater(shared, true, { { "Addamasartus", -700.f } }, {}, true),
            describeSimPeerWater(shared, true, { { "Addamasartus", -760.f } }, {}, true));
        EXPECT_EQ(describeSimPeerWater(std::nullopt, false, {}, {}, true),
            "water planes: shared unchanged (nothing decides) | rooms: none | dry: none");
        EXPECT_EQ(describeSimPeerWater(WaterPlane{ false, 0.f }, false, {}, { "Fargoth's House" }, true),
            "water planes: shared off (the deciding cell) | rooms: none | dry: Fargoth's House");
    }

    // OT3-943: a water script acts on its own object's cell, not the peer player's.
    TEST(MWWorldWaterPlaneTest, aWaterScriptMovesItsOwnCellNotThePlayers)
    {
        struct Cell
        {
            const char* mName;
        };
        Cell forgottenSewer{ "Old Mournhold: Forgotten Sewer" }; // the crank's cell
        Cell peerParked{ "Seyda Neen, Census and Excise Office" }; // where the peer's player stands
        // The bug: SetWaterLevel in the crank's script moved the peer player's cell.
        EXPECT_EQ(scriptWaterCell(&forgottenSewer, &peerParked), &forgottenSewer);
        // A global script (no object in a cell): the player's, as vanilla.
        EXPECT_EQ(scriptWaterCell<Cell>(nullptr, &peerParked), &peerParked);
        EXPECT_EQ(scriptWaterCell<Cell>(nullptr, nullptr), nullptr);
        // With one interior loaded (a client, single player) both are the same cell.
        EXPECT_EQ(scriptWaterCell(&forgottenSewer, &forgottenSewer), &forgottenSewer);
    }

    // OT3-943: an avatar's water is its owner's; every other actor keeps the cell's.
    TEST(MWWorldWaterPlaneTest, anAvatarReadsItsOwnersWaterLevel)
    {
        // The Forgotten Sewer's record level is 0; A's crank lowered A's water to -550. A stands
        // at a door landing at z -431: dry for A, 431 under the record's water.
        const std::optional<float> forA = actorWaterLevel(true, 0.f, -550.f);
        ASSERT_TRUE(forA.has_value());
        EXPECT_EQ(*forA, -550.f);
        EXPECT_FALSE(-431.f < *forA); // A's body is not under water
        // B (no lever pulled) and every NPC: the cell's own level.
        const std::optional<float> forB = actorWaterLevel(true, 0.f, std::nullopt);
        ASSERT_TRUE(forB.has_value());
        EXPECT_EQ(*forB, 0.f);
        EXPECT_TRUE(-431.f < *forB);
        // The torch lever raises A's water in Temple Sewers West (record -1500) to 850: A's body
        // swims where A's client swims.
        EXPECT_EQ(actorWaterLevel(true, -1500.f, 850.f), std::optional<float>(850.f));
        // A dry cell has no water for anybody, whatever an owner declares.
        EXPECT_EQ(actorWaterLevel(false, 0.f, 400.f), std::nullopt);
        EXPECT_EQ(actorWaterLevel(false, 0.f, std::nullopt), std::nullopt);
    }
}
