#ifndef GAME_MWWORLD_WATERPLANE_H
#define GAME_MWWORLD_WATERPLANE_H

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <map>
#include <optional>
#include <string>
#include <utility>
#include <vector>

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

    // MP: ONE WATER PLANE PER HELD INTERIOR ROOM ON THE SIM PEER (OT3-913).
    //
    // The plane above is room 0, the exterior (it has no PtrHolder). Every held interior is its
    // own room (mwphysics/phasefilter.hpp roomOf, OT3-874), and the room-filtered sweeps and rays
    // (actor movement, traceDown, projectiles, door rays) never meet another room's objects, so a
    // held interior with water had no plane at all: water walking and projectiles hitting water
    // failed there. Now each held interior with water gets its own plane, tagged with its room
    // (PhysicsSystem::setRoomWater: btCollisionObject user index 3, a null user pointer), at that
    // interior's own level; SetWaterLevel in it moves only its plane (Scene::syncSimPeerWater).

    /// The level of the plane a held cell's own room gets on the peer; nullopt: none (an
    /// exterior's water is the shared room-0 plane, a dry interior has none).
    inline std::optional<float> simPeerRoomWaterLevel(const WaterCellInfo& cell)
    {
        if (cell.mExterior || !cell.mHasWater)
            return std::nullopt;
        return cell.mLevel;
    }

    struct RoomWaterChanges
    {
        /// Rooms whose plane goes away.
        std::vector<std::uint32_t> mRemove;
        /// Rooms whose plane is added or moved to a new level.
        std::vector<std::pair<std::uint32_t, float>> mSet;
    };

    /// From the room planes that exist (`current`, room -> level) to the ones the held cells want
    /// (`wanted`). Room 0 is the exterior's shared plane and is never a room plane.
    inline RoomWaterChanges diffRoomWater(
        const std::map<std::uint32_t, float>& current, const std::map<std::uint32_t, float>& wanted)
    {
        RoomWaterChanges changes;
        for (const auto& [room, level] : current)
        {
            const auto it = wanted.find(room);
            if (room == 0 || it == wanted.end())
                changes.mRemove.push_back(room);
        }
        for (const auto& [room, level] : wanted)
        {
            if (room == 0)
                continue;
            const auto it = current.find(room);
            if (it == current.end() || it->second != level)
                changes.mSet.emplace_back(room, level);
        }
        return changes;
    }

    // MP: WHAT THE PEER SAYS ABOUT ITS WATER PLANES (OT3-912, OT3-913; s912 reads it).
    //
    // Scene::syncSimPeerWater says "[mp] water planes: ..." whenever the held cells change what
    // it decided: the shared plane's state and why, the held interiors that have their own plane
    // (with their levels) and the held interiors without water. A scenario can then tell on the
    // real peer that a dry interior loaded after the exteriors left the shared plane on, and that a
    // wet interior got a plane of its own at its own level.
    //
    // `shared` is what simPeerWaterPlane decided (nullopt: left as it was), `exteriorHeld` whether
    // that came from a held exterior, `rooms` the (cell, level) of each held interior with water,
    // `dry` the held interiors without. Names are sorted, so the held set's order never changes the
    // text. With `withLevels` false the levels are left out: that is the key a change is judged by,
    // so a SetWaterLevel run every frame (Tribunal's water cranks) does not say a line a frame.
    inline std::string describeSimPeerWater(const std::optional<WaterPlane>& shared, bool exteriorHeld,
        std::vector<std::pair<std::string, float>> rooms, std::vector<std::string> dry, bool withLevels)
    {
        const auto level = [](float v) {
            const float r = std::round(v);
            return std::to_string(static_cast<long long>(r));
        };
        std::string out = "water planes: shared ";
        if (!shared.has_value())
            out += "unchanged (nothing decides)";
        else
        {
            out += shared->mEnabled ? "on" : "off";
            if (shared->mEnabled && withLevels)
                out += " at " + level(shared->mHeight);
            out += exteriorHeld ? " (an exterior is held)" : " (the deciding cell)";
        }
        std::sort(rooms.begin(), rooms.end());
        std::sort(dry.begin(), dry.end());
        out += " | rooms:";
        if (rooms.empty())
            out += " none";
        for (std::size_t i = 0; i < rooms.size(); ++i)
        {
            out += (i == 0 ? " " : "; ") + rooms[i].first;
            if (withLevels)
                out += " at " + level(rooms[i].second);
        }
        out += " | dry:";
        if (dry.empty())
            out += " none";
        for (std::size_t i = 0; i < dry.size(); ++i)
            out += (i == 0 ? " " : "; ") + dry[i];
        return out;
    }
}

#endif
