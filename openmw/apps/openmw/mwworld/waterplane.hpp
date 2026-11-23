#ifndef GAME_MWWORLD_WATERPLANE_H
#define GAME_MWWORLD_WATERPLANE_H

#include <optional>

namespace MWWorld
{
    // MP: THE PHYSICS WATER PLANE ON THE SIM PEER (OT3-912).
    //
    // PhysicsSystem has ONE water collision object: an infinite plane that water walking
    // (CollisionType_Water on the actor's mask) and every ray cast against CollisionType_Water
    // meet. Vanilla's Scene::loadCell sets it from the cell it just loaded, which is right when
    // one area is loaded at a time: the exterior grid, or one interior. The sim peer holds the
    // exteriors and many interiors side by side (Scene::setSimAnchors, loadSimAnchorQueue), so
    // the LAST cell loaded decided the plane for all of them: a dry interior anchor queued after
    // the exteriors switched the plane off for every held exterior, and an interior with water
    // moved it to its own level.
    //
    // The plane carries no PtrHolder, so on the peer it is in room 0 (mwphysics/phasefilter.hpp
    // roomOf), the exterior: only the exterior's bodies ever meet it through the room-filtered
    // sweeps and rays. So on the peer the plane belongs to the exterior: while any exterior is
    // held it stays on at the exterior level, whatever interior loads, unloads, or runs
    // SetWaterLevel. With no exterior held, the cell that decides (the one just loaded, or the
    // peer's current cell) sets it as in vanilla. A client and single player keep vanilla's rule.
    struct WaterPlane
    {
        bool mEnabled = false;
        float mHeight = 0.f;

        bool operator==(const WaterPlane& other) const
        {
            return mEnabled == other.mEnabled && (!mEnabled || mHeight == other.mHeight);
        }
    };

    struct WaterCellInfo
    {
        bool mExterior = false;
        bool mHasWater = false;
        float mLevel = 0.f;
    };

    /// Vanilla: the plane a cell's own load sets (an exterior always has water).
    inline WaterPlane cellWaterPlane(const WaterCellInfo& cell)
    {
        return WaterPlane{ cell.mHasWater || cell.mExterior, cell.mLevel };
    }

    /// The sim peer: `heldExteriorLevel` is the water level of a held exterior (nullopt when none
    /// is held), `deciding` the cell vanilla would ask (nullptr when there is none). nullopt:
    /// leave the plane as it is.
    inline std::optional<WaterPlane> simPeerWaterPlane(
        const std::optional<float>& heldExteriorLevel, const WaterCellInfo* deciding)
    {
        if (heldExteriorLevel.has_value())
            return WaterPlane{ true, *heldExteriorLevel };
        if (deciding != nullptr)
            return cellWaterPlane(*deciding);
        return std::nullopt;
    }
}

#endif
