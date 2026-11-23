#include "apps/openmw/mwworld/waterplane.hpp"

#include <gtest/gtest.h>

// OT3-912: the sim peer's one physics water plane. The same vectors as
// server/test/simpeerwater.test.ts.
namespace
{
    using MWWorld::cellWaterPlane;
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
}
