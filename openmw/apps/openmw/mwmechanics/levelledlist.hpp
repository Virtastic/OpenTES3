#ifndef OPENMW_MECHANICS_LEVELLEDLIST_H
#define OPENMW_MECHANICS_LEVELLEDLIST_H

#include <components/misc/rng.hpp>

#include <optional>

namespace ESM
{
    struct LevelledListBase;
    class RefId;
}

namespace MWWorld
{
    class Ptr;
}

namespace MWMechanics
{

    /// @return ID of resulting item, or empty if none
    ESM::RefId getLevelledItem(
        const ESM::LevelledListBase* levItem, bool creature, Misc::Rng::Generator& prng, std::optional<int> level = {});

    /// OT3-599: the level a levelled ITEM list rolls at for the container, corpse or actor
    /// inventory `holder`: the same rule as levelled creatures (OT3-97/146/598), the lowest level
    /// of the avatars in the holder's cell, else the nearest avatar anywhere
    /// (MechanicsManager::nearestAvatarLevel). nullopt when there is no avatar at all
    /// (singleplayer, or a peer with nobody in), so getLevelledItem keeps the vanilla player.
    std::optional<int> levelledItemLevel(const MWWorld::Ptr& holder);

}

#endif
