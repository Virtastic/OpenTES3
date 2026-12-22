#ifndef GAME_MWCLASS_CREATURELEVLIST_H
#define GAME_MWCLASS_CREATURELEVLIST_H

#include "../mwworld/registeredclass.hpp"

namespace MWClass
{
    class CreatureLevListCustomData;

    /** OT3-664, SIM PEER: true when `spawned` is the creature a levelled list in a loaded cell rolled
     *  (its mSpawnedActor), so not a summon or a script-placed actor. */
    bool isLevelledSpawn(const MWWorld::Ptr& spawned);
    /** OT3-664, SIM PEER: the server's respawn pace says this list spawn's death is forgotten: delete
     *  the corpse and roll and place a fresh creature now, in a cell the peer keeps loaded (the
     *  engine's own re-roll waits for a cell load, 72 h after the death). False when `spawned` is not
     *  a dead list spawn here. */
    bool rerollLevelledSpawn(const MWWorld::Ptr& spawned);

    class CreatureLevList : public MWWorld::RegisteredClass<CreatureLevList>
    {
        friend MWWorld::RegisteredClass<CreatureLevList>;

        CreatureLevList();

        void ensureCustomData(const MWWorld::Ptr& ptr) const;
        void rollNow(const MWWorld::Ptr& ptr, CreatureLevListCustomData& customData, bool certain = false) const;
        friend bool rerollLevelledSpawn(const MWWorld::Ptr& spawned);

    public:
        std::string_view getName(const MWWorld::ConstPtr& ptr) const override;
        ///< \return name or ID; can return an empty string.

        bool hasToolTip(const MWWorld::ConstPtr& ptr) const override;
        ///< @return true if this object has a tooltip when focused (default implementation: true)

        void insertObjectRendering(const MWWorld::Ptr& ptr, const std::string& model,
            MWRender::RenderingInterface& renderingInterface) const override;
        ///< Add reference into a cell for rendering

        void readAdditionalState(const MWWorld::Ptr& ptr, const ESM::ObjectState& state) const override;
        ///< Read additional state from \a state into \a ptr.

        void writeAdditionalState(const MWWorld::ConstPtr& ptr, ESM::ObjectState& state) const override;
        ///< Write additional state from \a ptr into \a state.

        void respawn(const MWWorld::Ptr& ptr) const override;

        MWWorld::Ptr copyToCellImpl(const MWWorld::ConstPtr& ptr, MWWorld::CellStore& cell) const override;

        void adjustPosition(const MWWorld::Ptr& ptr, bool force) const override;
    };
}

#endif
