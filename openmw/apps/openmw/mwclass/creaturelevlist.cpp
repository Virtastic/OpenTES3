#include "creaturelevlist.hpp"

#include "../mwmp/puppets.hpp"
#include <components/debug/debuglog.hpp>

#include <components/esm3/actoridconverter.hpp>
#include <components/esm3/creaturelevliststate.hpp>
#include <components/esm3/loadlevlist.hpp>

#include "../mwmechanics/levelledlist.hpp"

#include "../mwworld/cellstore.hpp"
#include "../mwworld/customdata.hpp"
#include "../mwworld/esmstore.hpp"
#include "../mwworld/manualref.hpp"
#include "../mwworld/scene.hpp"
#include "../mwworld/worldmodel.hpp"

#include "../mwmechanics/creaturestats.hpp"

#include "../mwbase/environment.hpp"
#include "../mwbase/mechanicsmanager.hpp"
#include "../mwbase/world.hpp"

namespace MWClass
{
    class CreatureLevListCustomData : public MWWorld::TypedCustomData<CreatureLevListCustomData>
    {
    public:
        ESM::RefNum mSpawnedActor;
        bool mSpawn = true; // Should a new creature be spawned?

        MWWorld::Ptr getSpawnedPtr() const
        {
            if (mSpawnedActor.isSet())
                return MWBase::Environment::get().getWorldModel()->getPtr(mSpawnedActor);
            return {};
        }

        CreatureLevListCustomData& asCreatureLevListCustomData() override { return *this; }
        const CreatureLevListCustomData& asCreatureLevListCustomData() const override { return *this; }
    };

    CreatureLevList::CreatureLevList()
        : MWWorld::RegisteredClass<CreatureLevList>(ESM::CreatureLevList::sRecordId)
    {
    }

    MWWorld::Ptr CreatureLevList::copyToCellImpl(const MWWorld::ConstPtr& ptr, MWWorld::CellStore& cell) const
    {
        const MWWorld::LiveCellRef<ESM::CreatureLevList>* ref = ptr.get<ESM::CreatureLevList>();

        return MWWorld::Ptr(cell.insert(ref), &cell);
    }

    void CreatureLevList::adjustPosition(const MWWorld::Ptr& ptr, bool force) const
    {
        if (ptr.getRefData().getCustomData() == nullptr)
            return;

        CreatureLevListCustomData& customData = ptr.getRefData().getCustomData()->asCreatureLevListCustomData();
        MWWorld::Ptr creature = customData.getSpawnedPtr();
        if (!creature.isEmpty())
            MWBase::Environment::get().getWorld()->adjustPosition(creature, force);
    }

    std::string_view CreatureLevList::getName(const MWWorld::ConstPtr& ptr) const
    {
        return {};
    }

    bool CreatureLevList::hasToolTip(const MWWorld::ConstPtr& ptr) const
    {
        return false;
    }

    void CreatureLevList::respawn(const MWWorld::Ptr& ptr) const
    {
        ensureCustomData(ptr);

        CreatureLevListCustomData& customData = ptr.getRefData().getCustomData()->asCreatureLevListCustomData();
        if (customData.mSpawn)
            return;

        MWWorld::Ptr creature = customData.getSpawnedPtr();
        if (!creature.isEmpty())
        {
            const MWMechanics::CreatureStats& creatureStats = creature.getClass().getCreatureStats(creature);
            if (creature.getCellRef().getCount() == 0)
                customData.mSpawn = true;
            else if (creatureStats.isDead())
            {
                const MWWorld::Store<ESM::GameSetting>& gmst
                    = MWBase::Environment::get().getESMStore()->get<ESM::GameSetting>();
                static const float fCorpseRespawnDelay = gmst.find("fCorpseRespawnDelay")->mValue.getFloat();
                static const float fCorpseClearDelay = gmst.find("fCorpseClearDelay")->mValue.getFloat();

                float delay = std::min(fCorpseRespawnDelay, fCorpseClearDelay);
                if (creatureStats.getTimeOfDeath() + delay <= MWBase::Environment::get().getWorld()->getTimeStamp())
                    customData.mSpawn = true;
            }
        }
        else
            customData.mSpawn = true;
    }

    void CreatureLevList::insertObjectRendering(
        const MWWorld::Ptr& ptr, const std::string& model, MWRender::RenderingInterface& renderingInterface) const
    {
        ensureCustomData(ptr);

        CreatureLevListCustomData& customData = ptr.getRefData().getCustomData()->asCreatureLevListCustomData();
        if (!customData.mSpawn)
            return;
        rollNow(ptr, customData);
    }

    // The roll itself (OT3-664: factored out of insertObjectRendering so the server's respawn pace
    // can re-roll a list in a cell the peer keeps loaded, rerollLevelledSpawn below).
    // Finding 880: `certain` = the spot of a creature the server's pace brings back: never rolled empty.
    void CreatureLevList::rollNow(
        const MWWorld::Ptr& ptr, CreatureLevListCustomData& customData, bool certain) const
    {
        const MWWorld::ESMStore& store = *MWBase::Environment::get().getESMStore();
        auto& prng = MWBase::Environment::get().getWorld()->getPrng();
        // WHAT LEVEL IS "THE PLAYER" HERE? On the sim peer getLevelledItem's own fallback is
        // getPlayer(), an idle dummy at level 1, so every levelled creature in the world spawned
        // at the bottom tier no matter who was actually standing there. Ask for the nearest
        // AVATAR instead and fall through to vanilla when there is none (singleplayer, or a cell
        // this process holds with nobody in it).
        const int avatarLevel
            = MWBase::Environment::get().getMechanicsManager()->nearestAvatarLevel(
                ptr.getRefData().getPosition().asVec3(), ptr.getCell());
        const ESM::RefId& id = MWMechanics::getLevelledItem(
            store.get<ESM::CreatureLevList>().find(ptr.getCellRef().getRefId()), true, prng,
            avatarLevel > 0 ? std::optional<int>(avatarLevel) : std::nullopt, certain);
        // Said once per roll so the harness can see which level the world was scaled to. OT3-663:
        // only where the roll is used (the sim peer; a client never rolls, localSpawnsEnabled, and
        // used to print a level it then threw away), and on the sim peer a roll that found no
        // avatar at all says so too, so a scenario can tell "no roll" from "rolled blind".
        if (MWMP::localSpawnsEnabled() && !id.empty())
        {
            if (avatarLevel > 0)
                Log(Debug::Info) << "[mp] levelled spawn " << ptr.getCellRef().getRefId() << " rolled at level "
                                 << avatarLevel << " (lowest avatar in the cell, else its 3x3, else the nearest)"
                                 << " -> " << id;
            else if (MWMP::isSimPeer())
                Log(Debug::Info) << "[mp] levelled spawn " << ptr.getCellRef().getRefId()
                                 << " rolled at the dummy's level (no avatar) -> " << id;
        }

        // Multiplayer client: the peer rolls this list and its creature arrives as a net
        // object (mwmp/puppets.hpp localSpawnsEnabled). Rolling here too would put a second,
        // differently-rolled creature in the cell that only this screen has.
        if (!id.empty() && !MWMP::localSpawnsEnabled())
        {
            customData.mSpawn = false;
        }
        else if (!id.empty())
        {
            // Delete the previous creature
            MWWorld::Ptr previous = customData.getSpawnedPtr();
            if (!previous.isEmpty())
                MWBase::Environment::get().getWorld()->deleteObject(previous);

            MWWorld::ManualRef manualRef(store, id);
            manualRef.getPtr().getCellRef().setPosition(ptr.getCellRef().getPosition());
            manualRef.getPtr().getCellRef().setScale(ptr.getCellRef().getScale());
            MWWorld::Ptr placed = MWBase::Environment::get().getWorld()->placeObject(
                manualRef.getPtr(), ptr.getCell(), ptr.getRefData().getPosition());
            MWBase::Environment::get().getWorldModel()->registerPtr(placed);
            customData.mSpawnedActor = placed.getCellRef().getRefNum();
            customData.mSpawn = false;
        }
        else
            customData.mSpawn = false;
    }

    namespace
    {
        // OT3-664: the list ref (in a cell this engine has loaded) whose spawned actor is `spawned`,
        // or an empty Ptr. The spawn's own cell first (it rarely wanders out), then every active cell.
        MWWorld::Ptr listOfSpawn(const MWWorld::Ptr& spawned)
        {
            if (spawned.isEmpty() || !spawned.isInCell())
                return {};
            const ESM::RefNum ref = spawned.getCellRef().getRefNum();
            if (!ref.isSet())
                return {};
            MWWorld::Ptr found;
            auto scan = [&](MWWorld::CellStore* cell) {
                cell->forEachType<ESM::CreatureLevList>([&](const MWWorld::Ptr& list) {
                    const MWWorld::CustomData* data = list.getRefData().getCustomData();
                    if (data != nullptr && data->asCreatureLevListCustomData().mSpawnedActor == ref)
                    {
                        found = list;
                        return false;
                    }
                    return true;
                });
            };
            MWWorld::CellStore* own = spawned.getCell();
            scan(own);
            if (found.isEmpty())
            {
                for (MWWorld::CellStore* cell : MWBase::Environment::get().getWorldScene()->getActiveCells())
                {
                    if (cell == own)
                        continue;
                    scan(cell);
                    if (!found.isEmpty())
                        break;
                }
            }
            return found;
        }
    }

    bool isLevelledSpawn(const MWWorld::Ptr& spawned)
    {
        return !listOfSpawn(spawned).isEmpty();
    }

    bool rerollLevelledSpawn(const MWWorld::Ptr& spawned)
    {
        // Only a DEAD list spawn is replaced: the server's word is about a recorded death, and a
        // creature that is up again (a scripted Resurrect) keeps its body.
        if (spawned.isEmpty() || !spawned.getClass().isActor()
            || !spawned.getClass().getCreatureStats(spawned).isDead())
            return false;
        const MWWorld::Ptr list = listOfSpawn(spawned);
        if (list.isEmpty())
            return false;
        CreatureLevListCustomData& customData = list.getRefData().getCustomData()->asCreatureLevListCustomData();
        customData.mSpawn = true;
        // The roll deletes the previous creature (the corpse) and places a fresh one at the list's
        // spot, rolled at the level the avatars around it give (nearestAvatarLevel, OT3-663).
        // OT3-1063 finding 880: AND NEVER ROLLS IT EMPTY. The list's chance of nothing (75% for a cliff racer)
        // is for a cell load. In single player an empty spot is rolled again at the next load; the peer never
        // loads a cell anew while people keep walking through it, so each empty re-roll took the spot out
        // for good and a busy place died out, the corpse left lying.
        static_cast<const CreatureLevList&>(list.getClass()).rollNow(list, customData, true);
        Log(Debug::Info) << "[mp] levelled reroll " << list.getCellRef().getRefId() << " in "
                         << MWMP::cellKeyOf(*list.getCell()) << " (server pace)";
        return true;
    }

    void CreatureLevList::ensureCustomData(const MWWorld::Ptr& ptr) const
    {
        if (!ptr.getRefData().getCustomData())
        {
            ptr.getRefData().setCustomData(std::make_unique<CreatureLevListCustomData>());
        }
    }

    void CreatureLevList::readAdditionalState(const MWWorld::Ptr& ptr, const ESM::ObjectState& state) const
    {
        if (!state.mHasCustomState)
            return;

        ensureCustomData(ptr);
        CreatureLevListCustomData& customData = ptr.getRefData().getCustomData()->asCreatureLevListCustomData();
        const ESM::CreatureLevListState& levListState = state.asCreatureLevListState();
        customData.mSpawnedActor = levListState.mSpawnedActor;
        customData.mSpawn = levListState.mSpawn;
        if (state.mActorIdConverter)
            state.mActorIdConverter->convert(customData.mSpawnedActor, customData.mSpawnedActor.mIndex);
    }

    void CreatureLevList::writeAdditionalState(const MWWorld::ConstPtr& ptr, ESM::ObjectState& state) const
    {
        if (!ptr.getRefData().getCustomData())
        {
            state.mHasCustomState = false;
            return;
        }

        const CreatureLevListCustomData& customData = ptr.getRefData().getCustomData()->asCreatureLevListCustomData();
        ESM::CreatureLevListState& levListState = state.asCreatureLevListState();
        levListState.mSpawnedActor = customData.mSpawnedActor;
        levListState.mSpawn = customData.mSpawn;
    }
}
