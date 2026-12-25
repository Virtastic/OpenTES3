#include "../mwmp/puppets.hpp"
#include <components/debug/debuglog.hpp>

#include <components/sceneutil/positionattitudetransform.hpp>

#include <components/esm3/loadcell.hpp>

#include <components/esm/util.hpp>

#include <components/compiler/opcodes.hpp>

#include <components/interpreter/interpreter.hpp>
#include <components/interpreter/opcodes.hpp>
#include <components/interpreter/runtime.hpp>

#include "../mwbase/environment.hpp"
#include "../mwbase/luamanager.hpp"
#include "../mwbase/world.hpp"

#include "../mwworld/cellstore.hpp"
#include "../mwworld/class.hpp"
#include "../mwworld/manualref.hpp"
#include "../mwworld/player.hpp"
#include "../mwworld/scene.hpp"
#include "../mwworld/worldmodel.hpp"

#include "../mwmechanics/actorutil.hpp"
#include "../mwmechanics/creaturestats.hpp"
#include "../mwmechanics/levelledlist.hpp"
#include "../mwworld/esmstore.hpp"
#include <components/esm3/loadlevlist.hpp>
#include <optional>

#include "interpretercontext.hpp"
#include "ref.hpp"

namespace MWScript
{
    namespace Transformation
    {
        namespace
        {
            // Multiplayer client (1.7.1, backlog 216's other half): SetPos, SetAngle, Move,
            // MoveWorld and SetAtStart moved an actor the peer simulates, on an AI-off puppet,
            // and only PositionCell/Position told the holder. Same note, under the cell the
            // actor was in BEFORE the op (the one somebody holds), with where it ended up and
            // its facing. `settle` (count 0) marks a per-frame op: the Lua side sends only the
            // position the actor comes to rest at, never one claim a frame.
            bool notesScriptMove(const MWWorld::Ptr& ptr)
            {
                return MWMP::isClient() && ptr.isInCell() && ptr.getClass().isActor()
                    && ptr != MWMechanics::getPlayer();
            }

            void noteScriptMove(const MWWorld::Ptr& moved, const std::string& cellKeyBefore, bool settle)
            {
                if (!moved.isInCell())
                    return;
                const ESM::Position& pos = moved.getRefData().getPosition();
                MWMP::ScriptNote note{ "position", moved.getCellRef().getRefNum(), false, {}, settle ? 0 : 1,
                    cellKeyBefore,
                    moved.getCell()->isExterior() ? std::string() : std::string(moved.getCell()->getCell()->getNameId()),
                    { pos.pos[0], pos.pos[1], pos.pos[2] } };
                note.mHasRot = true;
                note.mRotZ = pos.rot[2];
                MWMP::recordScriptNote(std::move(note));
            }

            // OT3-286: any script move of a world ref (not the player), on client AND peer,
            // reported as an effect -- unlike the client-only 'position' relay above, which
            // drives puppets and stays as it was. `cellKeyBefore` is the cell it left.
            std::string moveEffectCell(const MWWorld::Ptr& ptr)
            {
                return MWMP::notesEffectOn(ptr) ? MWMP::cellKeyOf(*ptr.getCell()) : std::string();
            }

            void noteMoveEffect(const MWWorld::Ptr& moved, const std::string& cellKeyBefore)
            {
                if (cellKeyBefore.empty() || !moved.isInCell())
                    return;
                const ESM::Position& pos = moved.getRefData().getPosition();
                MWMP::ScriptNote note = MWMP::effectNote("move", moved);
                note.mCellKey = cellKeyBefore;
                note.mDestCellKey = MWMP::cellKeyOf(*moved.getCell());
                note.mCellName
                    = moved.getCell()->isExterior() ? std::string() : std::string(moved.getCell()->getCell()->getNameId());
                note.mPos[0] = pos.pos[0];
                note.mPos[1] = pos.pos[1];
                note.mPos[2] = pos.pos[2];
                note.mHasRot = true;
                note.mRotZ = pos.rot[2];
                MWMP::recordScriptNote(std::move(note));
            }

            // Finding 702 (OT3-1063): `float` puts every bobbing crate back at its start each 4 s, which
            // moves it nowhere. 80 of them (a Vivec Underworks) filled the 20/s script-note queue with moves
            // that were none. An actor's always counts: a position claim waits for its cause.
            bool sameRestingPlace(const ESM::Position& before, const MWWorld::Ptr& moved)
            {
                if (!moved.isInCell() || moved.getClass().isActor())
                    return false;
                const ESM::Position& now = moved.getRefData().getPosition();
                return before.pos[0] == now.pos[0] && before.pos[1] == now.pos[1] && before.pos[2] == now.pos[2]
                    && before.rot[2] == now.rot[2];
            }

            // OT3-349: a script moved the local player (noteMoveEffect skips the player). Kept for
            // player.lua, which names the script on the same-cell jump it declares.
            void noteSelfMove(const MWWorld::Ptr& moved)
            {
                if (MWMP::isClient() && moved.isInCell() && moved == MWMechanics::getPlayer())
                    MWMP::noteSelfScriptMove(moved);
            }

            // OT3-307: a WORLD script moved or turned an object on the sim peer (a bardoor gate's
            // Rotate, a lever's Move) and nobody saw it. Noted as "pose" with the whole placement
            // -- position and all three angles -- under the cell it is in (`cellKeyBefore`, from
            // moveEffectCell; "" = not noted). recordScriptNote keeps the latest per ref and
            // scripts/mp sends the pose the object comes to rest at, once. Not an actor (the
            // actor stream carries those) and not a move into another cell.
            void notePose(const MWWorld::Ptr& ptr, const std::string& cellKeyBefore)
            {
                if (cellKeyBefore.empty() || !ptr.isInCell() || ptr.getClass().isActor()
                    || !MWMP::notesWorldEffect(ptr) || MWMP::cellKeyOf(*ptr.getCell()) != cellKeyBefore)
                    return;
                const ESM::Position& pos = ptr.getRefData().getPosition();
                MWMP::ScriptNote note = MWMP::effectNote("pose", ptr);
                note.mPos[0] = pos.pos[0];
                note.mPos[1] = pos.pos[1];
                note.mPos[2] = pos.pos[2];
                note.mHasRot = true;
                note.mRotX = pos.rot[0];
                note.mRotY = pos.rot[1];
                note.mRotZ = pos.rot[2];
                MWMP::recordScriptNote(std::move(note));
            }
        }

        void moveStandingActors(const MWWorld::Ptr& ptr, const osg::Vec3f& diff)
        {
            std::vector<MWWorld::Ptr> actors;
            MWBase::Environment::get().getWorld()->getActorsStandingOn(ptr, actors);
            for (auto& actor : actors)
                MWBase::Environment::get().getWorld()->moveObjectBy(actor, diff, false);
        }

        template <class R>
        class OpGetDistance : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr from = R()(runtime, !R::implicit);
                ESM::RefId name = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                runtime.pop();

                if (from.isEmpty())
                {
                    std::string error = "Missing implicit ref";
                    runtime.getContext().report(error);
                    Log(Debug::Error) << error;
                    runtime.push(0.f);
                    return;
                }

                if (from.getContainerStore()) // is the object contained?
                {
                    MWWorld::Ptr container = MWBase::Environment::get().getWorld()->findContainer(from);

                    if (!container.isEmpty())
                        from = container;
                    else
                    {
                        const std::string error
                            = "Failed to find the container of object " + from.getCellRef().getRefId().toDebugString();
                        runtime.getContext().report(error);
                        Log(Debug::Error) << error;
                        runtime.push(0.f);
                        return;
                    }
                }

                // 1.7.1: on the sim peer "Player" is a parked dummy, so GetDistance Player (area
                // triggers, a guard's approach, Fargoth's lookout) measured to nobody. There it
                // is the nearest avatar; singleplayer and clients get an empty Ptr and the
                // unchanged lookup below.
                MWWorld::Ptr to;
                if (name == "player")
                    to = MWMechanics::nearestAvatarTo(from);
                if (to.isEmpty())
                    to = MWBase::Environment::get().getWorld()->searchPtr(name, false);
                if (to.isEmpty())
                {
                    const std::string error = "Failed to find an instance of object " + name.toDebugString();
                    runtime.getContext().report(error);
                    Log(Debug::Error) << error;
                    runtime.push(0.f);
                    return;
                }

                float distance;
                // If the objects are in different worldspaces, return a large value (just like vanilla)
                if (!to.isInCell() || !from.isInCell()
                    || to.getCell()->getCell()->getWorldSpace() != from.getCell()->getCell()->getWorldSpace())
                    distance = std::numeric_limits<float>::max();
                else
                {
                    double diff[3];

                    const float* const pos1 = to.getRefData().getPosition().pos;
                    const float* const pos2 = from.getRefData().getPosition().pos;
                    for (int i = 0; i < 3; ++i)
                        diff[i] = pos1[i] - pos2[i];

                    distance = static_cast<float>(std::sqrt(diff[0] * diff[0] + diff[1] * diff[1] + diff[2] * diff[2]));
                }

                runtime.push(distance);
            }
        };

        template <class R>
        class OpSetScale : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Float scale = runtime[0].mFloat;
                runtime.pop();

                MWBase::Environment::get().getWorld()->scaleObject(ptr, scale);
            }
        };

        template <class R>
        class OpGetScale : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);
                runtime.push(ptr.getCellRef().getScale());
            }
        };

        template <class R>
        class OpModScale : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Float scale = runtime[0].mFloat;
                runtime.pop();

                // add the parameter to the object's scale.
                MWBase::Environment::get().getWorld()->scaleObject(ptr, ptr.getCellRef().getScale() + scale);
            }
        };

        template <class R>
        class OpSetAngle : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                std::string_view axis = runtime.getStringLiteral(runtime[0].mInteger);
                runtime.pop();
                Interpreter::Type_Float angle = osg::DegreesToRadians(runtime[0].mFloat);
                runtime.pop();

                float ax = ptr.getRefData().getPosition().rot[0];
                float ay = ptr.getRefData().getPosition().rot[1];
                float az = ptr.getRefData().getPosition().rot[2];
                const bool note = notesScriptMove(ptr);
                const std::string noteCell = note ? MWMP::cellKeyOf(*ptr.getCell()) : std::string();

                // XYZ axis use the inverse (XYZ) rotation order like vanilla SetAngle.
                // UVW axis use the standard (ZYX) rotation order like TESCS/OpenMW-CS and the rest of the game.
                if (axis == "x")
                    MWBase::Environment::get().getWorld()->rotateObject(
                        ptr, osg::Vec3f(angle, ay, az), MWBase::RotationFlag_inverseOrder);
                else if (axis == "y")
                    MWBase::Environment::get().getWorld()->rotateObject(
                        ptr, osg::Vec3f(ax, angle, az), MWBase::RotationFlag_inverseOrder);
                else if (axis == "z")
                    MWBase::Environment::get().getWorld()->rotateObject(
                        ptr, osg::Vec3f(ax, ay, angle), MWBase::RotationFlag_inverseOrder);
                else if (axis == "u")
                    MWBase::Environment::get().getWorld()->rotateObject(
                        ptr, osg::Vec3f(angle, ay, az), MWBase::RotationFlag_none);
                else if (axis == "v")
                    MWBase::Environment::get().getWorld()->rotateObject(
                        ptr, osg::Vec3f(ax, angle, az), MWBase::RotationFlag_none);
                else if (axis == "w")
                    MWBase::Environment::get().getWorld()->rotateObject(
                        ptr, osg::Vec3f(ax, ay, angle), MWBase::RotationFlag_none);
                if (note)
                    noteScriptMove(ptr, noteCell, false);
                if (MWMP::worldScriptRunning()) // OT3-307; off mode: no cell key built per frame
                    notePose(ptr, moveEffectCell(ptr));
            }
        };

        template <class R>
        class OpGetStartingAngle : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                std::string_view axis = runtime.getStringLiteral(runtime[0].mInteger);
                runtime.pop();

                float ret = 0.f;
                if (!axis.empty())
                {
                    if (axis[0] == 'x')
                    {
                        ret = osg::RadiansToDegrees(ptr.getCellRef().getPosition().rot[0]);
                    }
                    else if (axis[0] == 'y')
                    {
                        ret = osg::RadiansToDegrees(ptr.getCellRef().getPosition().rot[1]);
                    }
                    else if (axis[0] == 'z')
                    {
                        ret = osg::RadiansToDegrees(ptr.getCellRef().getPosition().rot[2]);
                    }
                }
                runtime.push(ret);
            }
        };

        template <class R>
        class OpGetAngle : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                std::string_view axis = runtime.getStringLiteral(runtime[0].mInteger);
                runtime.pop();

                float ret = 0.f;
                if (!axis.empty())
                {
                    if (axis[0] == 'x')
                    {
                        ret = osg::RadiansToDegrees(ptr.getRefData().getPosition().rot[0]);
                    }
                    else if (axis[0] == 'y')
                    {
                        ret = osg::RadiansToDegrees(ptr.getRefData().getPosition().rot[1]);
                    }
                    else if (axis[0] == 'z')
                    {
                        ret = osg::RadiansToDegrees(ptr.getRefData().getPosition().rot[2]);
                    }
                }
                runtime.push(ret);
            }
        };

        template <class R>
        class OpGetPos : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                std::string_view axis = runtime.getStringLiteral(runtime[0].mInteger);
                runtime.pop();

                float ret = 0.f;
                if (!axis.empty())
                {
                    if (axis[0] == 'x')
                    {
                        ret = ptr.getRefData().getPosition().pos[0];
                    }
                    else if (axis[0] == 'y')
                    {
                        ret = ptr.getRefData().getPosition().pos[1];
                    }
                    else if (axis[0] == 'z')
                    {
                        ret = ptr.getRefData().getPosition().pos[2];
                    }
                }
                runtime.push(ret);
            }
        };

        template <class R>
        class OpSetPos : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                std::string_view axis = runtime.getStringLiteral(runtime[0].mInteger);
                runtime.pop();
                Interpreter::Type_Float pos = runtime[0].mFloat;
                runtime.pop();

                if (!ptr.isInCell())
                    return;

                // Note: SetPos does not skip weather transitions in vanilla engine, so we do not call
                // setTeleported(true) here.

                const auto curPos = ptr.getRefData().getPosition().asVec3();
                auto newPos = curPos;
                if (axis == "x")
                {
                    newPos[0] = pos;
                }
                else if (axis == "y")
                {
                    newPos[1] = pos;
                }
                else if (axis == "z")
                {
                    // We should not place actors under ground
                    if (ptr.getClass().isActor())
                    {
                        float terrainHeight = -std::numeric_limits<float>::max();
                        if (ptr.getCell()->isExterior())
                            terrainHeight = MWBase::Environment::get().getWorld()->getTerrainHeightAt(
                                curPos, ptr.getCell()->getCell()->getWorldSpace());

                        if (pos < terrainHeight)
                            pos = terrainHeight;
                    }

                    newPos[2] = pos;
                }
                else
                {
                    return;
                }

                const bool note = notesScriptMove(ptr);
                const std::string noteCell = note ? MWMP::cellKeyOf(*ptr.getCell()) : std::string();
                const std::string effectCell = moveEffectCell(ptr);
                MWWorld::Ptr moved = MWBase::Environment::get().getWorld()->moveObjectBy(ptr, newPos - curPos, true);
                dynamic_cast<MWScript::InterpreterContext&>(runtime.getContext()).updatePtr(ptr, moved);
                // SetPos x / y / z usually come as a run in one frame: settled, sent once.
                if (note)
                    noteScriptMove(moved, noteCell, true);
                noteMoveEffect(moved, effectCell);
                noteSelfMove(moved); // OT3-349
                notePose(moved, effectCell); // OT3-307
            }
        };

        template <class R>
        class OpGetStartingPos : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                std::string_view axis = runtime.getStringLiteral(runtime[0].mInteger);
                runtime.pop();

                float ret = 0.f;
                if (!axis.empty())
                {
                    if (axis[0] == 'x')
                    {
                        ret = ptr.getCellRef().getPosition().pos[0];
                    }
                    else if (axis[0] == 'y')
                    {
                        ret = ptr.getCellRef().getPosition().pos[1];
                    }
                    else if (axis[0] == 'z')
                    {
                        ret = ptr.getCellRef().getPosition().pos[2];
                    }
                }
                runtime.push(ret);
            }
        };

        template <class R>
        class OpPositionCell : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Float x = runtime[0].mFloat;
                runtime.pop();
                Interpreter::Type_Float y = runtime[0].mFloat;
                runtime.pop();
                Interpreter::Type_Float z = runtime[0].mFloat;
                runtime.pop();
                Interpreter::Type_Float zRot = runtime[0].mFloat;
                runtime.pop();
                std::string_view cellID = runtime.getStringLiteral(runtime[0].mInteger);
                runtime.pop();

                if (ptr.getContainerStore())
                    return;

                bool isPlayer = ptr == MWMechanics::getPlayer();
                auto world = MWBase::Environment::get().getWorld();
                auto worldModel = MWBase::Environment::get().getWorldModel();
                if (ptr.getClass().isActor())
                    ptr.getClass().getCreatureStats(ptr).setTeleported(true);
                if (isPlayer)
                    world->getPlayer().setTeleported(true);

                MWWorld::CellStore* store = worldModel->findCell(cellID);

                if (store != nullptr && store->isExterior())
                    store = &worldModel->getExterior(
                        ESM::positionToExteriorCellLocation(x, y, store->getCell()->getWorldSpace()));

                if (store == nullptr)
                {
                    // cell not found, move to exterior instead if moving the player (vanilla PositionCell
                    // compatibility)
                    std::string error = "PositionCell: unknown interior cell (" + std::string(cellID) + ")";
                    if (isPlayer)
                        error += ", moving to exterior instead";
                    runtime.getContext().report(error);
                    if (!isPlayer)
                    {
                        Log(Debug::Error) << error;
                        return;
                    }
                    Log(Debug::Warning) << error;
                    const ESM::ExteriorCellLocation cellIndex
                        = ESM::positionToExteriorCellLocation(x, y, ESM::Cell::sDefaultWorldspaceId);
                    store = &worldModel->getExterior(cellIndex);
                }

                MWWorld::Ptr base = ptr;
                const std::string effectCell = moveEffectCell(ptr); // OT3-286
                // Multiplayer client (backlog 216): a player-gated script moved an actor the
                // peer simulates (Dagoth Ur to the Heart, Mehra to the Ghostgate). Here it is
                // an AI-off puppet; the holder has to make the same move. Noted under the cell
                // it is LEAVING, which is the one somebody holds.
                if (!isPlayer && ptr.getClass().isActor() && MWMP::isClient())
                    MWMP::recordScriptNote({ "position", ptr.getCellRef().getRefNum(), false, {}, 1,
                        MWMP::cellKeyOf(*ptr.getCell()),
                        store->isExterior() ? std::string() : std::string(store->getCell()->getNameId()),
                        { x, y, z } });
                ptr = world->moveObject(ptr, store, osg::Vec3f(x, y, z));
                dynamic_cast<MWScript::InterpreterContext&>(runtime.getContext()).updatePtr(base, ptr);

                auto rot = ptr.getRefData().getPosition().asRotationVec3();
                // Note that you must specify ZRot in minutes (1 degree = 60 minutes; north = 0, east = 5400, south
                // = 10800, west = 16200) except for when you position the player, then degrees must be used. See
                // "Morrowind Scripting for Dummies (9th Edition)" pages 50 and 54 for reference.
                if (!isPlayer)
                    zRot = zRot / 60.0f;
                rot.z() = osg::DegreesToRadians(zRot);
                world->rotateObject(ptr, rot);

                bool cellActive = MWBase::Environment::get().getWorldScene()->isCellActive(*ptr.getCell());
                ptr.getClass().adjustPosition(ptr, isPlayer || !cellActive);
                MWBase::Environment::get().getLuaManager()->objectTeleported(ptr);
                noteMoveEffect(ptr, effectCell); // OT3-286: with the destination cell
                noteSelfMove(ptr); // OT3-349
            }
        };

        template <class R>
        class OpPosition : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Float x = runtime[0].mFloat;
                runtime.pop();
                Interpreter::Type_Float y = runtime[0].mFloat;
                runtime.pop();
                Interpreter::Type_Float z = runtime[0].mFloat;
                runtime.pop();
                Interpreter::Type_Float zRot = runtime[0].mFloat;
                runtime.pop();

                if (!ptr.isInCell())
                    return;

                bool isPlayer = ptr == MWMechanics::getPlayer();
                auto world = MWBase::Environment::get().getWorld();
                if (ptr.getClass().isActor())
                    ptr.getClass().getCreatureStats(ptr).setTeleported(true);
                if (isPlayer)
                    world->getPlayer().setTeleported(true);
                const ESM::ExteriorCellLocation location
                    = ESM::positionToExteriorCellLocation(x, y, ESM::Cell::sDefaultWorldspaceId);

                // another morrowind oddity: player will be moved to the exterior cell at this location,
                // non-player actors will move within the cell they are in.
                MWWorld::Ptr base = ptr;
                const std::string effectCell = moveEffectCell(ptr); // OT3-286
                if (isPlayer)
                {
                    MWWorld::CellStore* cell = &MWBase::Environment::get().getWorldModel()->getExterior(location);
                    ptr = world->moveObject(ptr, cell, osg::Vec3(x, y, z));
                }
                else
                {
                    if (ptr.getClass().isActor() && MWMP::isClient()) // see OpPositionCell
                        MWMP::recordScriptNote({ "position", ptr.getCellRef().getRefNum(), false, {}, 1,
                            MWMP::cellKeyOf(*ptr.getCell()),
                            ptr.getCell()->isExterior() ? std::string() : std::string(ptr.getCell()->getCell()->getNameId()),
                            { x, y, z } });
                    ptr = world->moveObject(ptr, osg::Vec3f(x, y, z), true, true);
                }
                dynamic_cast<MWScript::InterpreterContext&>(runtime.getContext()).updatePtr(base, ptr);

                auto rot = ptr.getRefData().getPosition().asRotationVec3();
                // Note that you must specify ZRot in minutes (1 degree = 60 minutes; north = 0, east = 5400, south =
                // 10800, west = 16200) except for when you position the player, then degrees must be used. See
                // "Morrowind Scripting for Dummies (9th Edition)" pages 50 and 54 for reference.
                if (!isPlayer)
                    zRot = zRot / 60.0f;
                rot.z() = osg::DegreesToRadians(zRot);
                world->rotateObject(ptr, rot);
                bool cellActive = MWBase::Environment::get().getWorldScene()->isCellActive(*ptr.getCell());
                ptr.getClass().adjustPosition(ptr, isPlayer || !cellActive);
                MWBase::Environment::get().getLuaManager()->objectTeleported(ptr);
                noteMoveEffect(ptr, effectCell); // OT3-286
                noteSelfMove(ptr); // OT3-349
            }
        };

        // OT3-1063 finding 146: A SCRIPT'S PlaceItem / PlaceItemCell OF AN ACTOR ON A CLIENT. The
        // Dome of Serlyn machine (sotha_machine1: PlaceItemCell "fabricant_machine_1") and Hircine's
        // werewolf statues (werestatue1/2script: PlaceItem BM_werewolf_maze1) make creatures this
        // way, from client-class scripts. While a holder simulates the world, a local actor is an
        // AI-off statue only this engine has and nobody asked the holder for: the fabricants never
        // fought anyone. Routed like PlaceAt: a "spawn" note, which scripts/mp turns into the
        // server's private QuestSpawn ask. True when the opcode is done (nothing placed here).
        // OT3-1063 finding 180: THE ACTOR A SCRIPT'S PLACEMENT MAKES, when a holder simulates the
        // world: the record itself for a creature or NPC, and for a levelled creature list
        // (fab_cent_fight_watch's PlaceItem "in_dwe_all_tribunal", Bamz-Amschend) the roll, made
        // here against this player's level as vanilla rolls it. isActor() is false for a LEVC, so
        // it was placed locally: its creature an AI-off statue on this client alone, gone at relog.
        // An empty id: the list rolled nothing. nullopt: not an actor, place it here as before.
        static std::optional<ESM::RefId> holderActorRecord(const MWWorld::Ptr& ptr, const ESM::RefId& itemID)
        {
            // Finding 889: ALSO WHILE THE SIMULATOR IS DOWN. localSpawnsEnabled() goes on for an outage (the body's
            // fall damage and drowning, its own summons), and asking it here built hunterScript's hunter on this
            // page alone: `huntercount` held one nobody else had. The server keeps the ask for the next simulator.
            if (!MWMP::isClient())
                return std::nullopt;
            if (ptr.getClass().isActor())
                return itemID;
            if (ptr.getType() != ESM::CreatureLevList::sRecordId)
                return std::nullopt;
            const MWWorld::ESMStore& esm = *MWBase::Environment::get().getESMStore();
            return MWMechanics::getLevelledItem(esm.get<ESM::CreatureLevList>().find(itemID), true,
                MWBase::Environment::get().getWorld()->getPrng());
        }

        static bool placeActorThroughHolder(const MWWorld::Ptr& ptr, const ESM::RefId& itemID,
            const MWWorld::CellStore& store, const ESM::Position& pos)
        {
            const std::optional<ESM::RefId> actorId = holderActorRecord(ptr, itemID);
            if (!actorId)
                return false;
            if (!actorId->empty())
                MWMP::recordScriptNote({ "spawn", {}, false, actorId->serializeText(), 1, MWMP::cellKeyOf(store), {},
                    { pos.pos[0], pos.pos[1], pos.pos[2] } });
            return true;
        }

        class OpPlaceItemCell : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                const ESM::RefId itemID = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                runtime.pop();
                std::string_view cellName = runtime.getStringLiteral(runtime[0].mInteger);
                runtime.pop();

                Interpreter::Type_Float x = runtime[0].mFloat;
                runtime.pop();
                Interpreter::Type_Float y = runtime[0].mFloat;
                runtime.pop();
                Interpreter::Type_Float z = runtime[0].mFloat;
                runtime.pop();
                Interpreter::Type_Float zRotDegrees = runtime[0].mFloat;
                runtime.pop();

                MWWorld::CellStore* const store = MWBase::Environment::get().getWorldModel()->findCell(cellName);
                if (store == nullptr)
                {
                    const std::string message = "unknown cell (" + std::string(cellName) + ")";
                    runtime.getContext().report(message);
                    Log(Debug::Error) << message;
                    return;
                }

                ESM::Position pos;
                pos.pos[0] = x;
                pos.pos[1] = y;
                pos.pos[2] = z;
                pos.rot[0] = pos.rot[1] = 0;
                pos.rot[2] = osg::DegreesToRadians(zRotDegrees);
                MWWorld::ManualRef ref(*MWBase::Environment::get().getESMStore(), itemID);
                if (placeActorThroughHolder(ref.getPtr(), itemID, *store, pos)) // finding 146
                    return;
                ref.getPtr().mRef->mData.mPhysicsPostponed = !ref.getPtr().getClass().isActor();
                ref.getPtr().getCellRef().setPosition(pos);
                MWWorld::Ptr placed = MWBase::Environment::get().getWorld()->placeObject(ref.getPtr(), store, pos);
                placed.getClass().adjustPosition(placed, true);
                MWMP::markScriptPlaced(placed.getCellRef().getRefNum()); // OT3-75
            }
        };

        class OpPlaceItem : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                ESM::RefId itemID = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                runtime.pop();

                Interpreter::Type_Float x = runtime[0].mFloat;
                runtime.pop();
                Interpreter::Type_Float y = runtime[0].mFloat;
                runtime.pop();
                Interpreter::Type_Float z = runtime[0].mFloat;
                runtime.pop();
                Interpreter::Type_Float zRotDegrees = runtime[0].mFloat;
                runtime.pop();

                MWWorld::Ptr player = MWMechanics::getPlayer();

                if (!player.isInCell())
                    throw std::runtime_error("player not in a cell");

                MWWorld::CellStore* store = nullptr;
                if (player.getCell()->isExterior())
                {
                    const ESM::ExteriorCellLocation cellIndex
                        = ESM::positionToExteriorCellLocation(x, y, player.getCell()->getCell()->getWorldSpace());
                    store = &MWBase::Environment::get().getWorldModel()->getExterior(cellIndex);
                }
                else
                    store = player.getCell();

                ESM::Position pos;
                pos.pos[0] = x;
                pos.pos[1] = y;
                pos.pos[2] = z;
                pos.rot[0] = pos.rot[1] = 0;
                pos.rot[2] = osg::DegreesToRadians(zRotDegrees);
                MWWorld::ManualRef ref(*MWBase::Environment::get().getESMStore(), itemID);
                if (placeActorThroughHolder(ref.getPtr(), itemID, *store, pos)) // finding 146
                    return;
                ref.getPtr().mRef->mData.mPhysicsPostponed = !ref.getPtr().getClass().isActor();
                ref.getPtr().getCellRef().setPosition(pos);
                MWWorld::Ptr placed = MWBase::Environment::get().getWorld()->placeObject(ref.getPtr(), store, pos);
                placed.getClass().adjustPosition(placed, true);
                MWMP::markScriptPlaced(placed.getCellRef().getRefNum()); // OT3-75
            }
        };

        template <class R, bool pc>
        class OpPlaceAt : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr actor = pc ? MWMechanics::getPlayer() : R()(runtime);

                ESM::RefId itemID = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                runtime.pop();

                Interpreter::Type_Integer count = runtime[0].mInteger;
                runtime.pop();
                Interpreter::Type_Float distance = runtime[0].mFloat;
                runtime.pop();
                Interpreter::Type_Integer direction = runtime[0].mInteger;
                runtime.pop();

                if (direction < 0 || direction > 3)
                    throw std::runtime_error("invalid direction");

                if (count < 0)
                    throw std::runtime_error("count must be non-negative");

                // OT3-341: PlaceAtPC ON THE SIM PEER placed beside its idle dummy -- an ambush
                // spawned twice, once where nobody is. Unless the script is WORLD-class (only the
                // peer runs it), the client that ran the same script has already placed it (or
                // asked the holder to): the peer's copy is skipped. A world-class one places at
                // the body of the player it runs for, and is skipped with no such player.
                if (pc && MWMP::isSimPeer())
                {
                    if (MWMP::scriptClassOf(MWMP::runningScript()) != MWMP::ScriptClass::World)
                        return;
                    actor = MWMechanics::causerAvatar();
                    if (actor.isEmpty())
                        return;
                }

                if (!actor.isInCell())
                    throw std::runtime_error("actor is not in a cell");

                for (int i = 0; i < count; ++i)
                {
                    // create item
                    MWWorld::ManualRef ref(*MWBase::Environment::get().getESMStore(), itemID, 1);
                    // Multiplayer client: a scripted ACTOR spawn is the holder's to make; a local
                    // one is a statue. But the holder never runs THIS script (backlog 214: it is
                    // gated on GetPCSleep / OnActivate / a dialogue result, which only happen
                    // here), so the request travels: scripts/mp asks the server to have the
                    // holder spawn it, at the spot vanilla would pick here (safePlaceObject's wall test,
                    // finding 518: the untested first choice was behind the bedroom wall).
                    const std::optional<ESM::RefId> actorId = holderActorRecord(ref.getPtr(), itemID); // finding 180
                    if (actorId)
                    {
                        // A levelled list rolls once per body (vanilla); a plain actor goes once, with the count.
                        const bool levelled = *actorId != itemID;
                        if ((i == 0 || levelled) && !actorId->empty())
                        {
                            const osg::Vec3f at = MWBase::Environment::get().getWorld()->spotBeside(
                                actor, direction, distance);
                            MWMP::recordScriptNote({ "spawn", {}, false, actorId->serializeText(), levelled ? 1 : count,
                                MWMP::cellKeyOf(*actor.getCell()), {}, { at.x(), at.y(), at.z() } });
                        }
                        continue;
                    }
                    ref.getPtr().mRef->mData.mPhysicsPostponed = !ref.getPtr().getClass().isActor();

                    MWWorld::Ptr ptr = MWBase::Environment::get().getWorld()->safePlaceObject(
                        ref.getPtr(), actor, actor.getCell(), direction, distance);
                    MWBase::Environment::get().getWorld()->scaleObject(ptr, actor.getCellRef().getScale());
                    MWMP::markScriptPlaced(ptr.getCellRef().getRefNum()); // OT3-75
                }
            }
        };

        template <class R>
        class OpRotate : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                const MWWorld::Ptr& ptr = R()(runtime);

                std::string_view axis = runtime.getStringLiteral(runtime[0].mInteger);
                runtime.pop();
                Interpreter::Type_Float rotation
                    = osg::DegreesToRadians(runtime[0].mFloat * MWBase::Environment::get().getFrameDuration());
                runtime.pop();

                auto rot = ptr.getRefData().getPosition().asRotationVec3();
                // Regardless of the axis argument, the player may only be rotated on Z
                if (axis == "z" || MWMechanics::getPlayer() == ptr)
                    rot.z() += rotation;
                else if (axis == "x")
                    rot.x() += rotation;
                else if (axis == "y")
                    rot.y() += rotation;
                MWBase::Environment::get().getWorld()->rotateObject(ptr, rot);
                if (MWMP::worldScriptRunning()) // OT3-307: per frame; the latest pose is kept
                    notePose(ptr, moveEffectCell(ptr));
            }
        };

        template <class R>
        class OpRotateWorld : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                std::string_view axis = runtime.getStringLiteral(runtime[0].mInteger);
                runtime.pop();
                Interpreter::Type_Float rotation
                    = osg::DegreesToRadians(runtime[0].mFloat * MWBase::Environment::get().getFrameDuration());
                runtime.pop();

                if (!ptr.getRefData().getBaseNode())
                    return;

                // We can rotate actors only around Z axis
                if (ptr.getClass().isActor() && (axis == "x" || axis == "y"))
                    return;

                osg::Quat rot;
                if (axis == "x")
                    rot = osg::Quat(rotation, -osg::X_AXIS);
                else if (axis == "y")
                    rot = osg::Quat(rotation, -osg::Y_AXIS);
                else if (axis == "z")
                    rot = osg::Quat(rotation, -osg::Z_AXIS);
                else
                    return;

                osg::Quat attitude = ptr.getRefData().getBaseNode()->getAttitude();
                MWBase::Environment::get().getWorld()->rotateWorldObject(ptr, attitude * rot);
            }
        };

        template <class R>
        class OpSetAtStart : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                if (!ptr.isInCell())
                    return;

                const bool note = notesScriptMove(ptr);
                const std::string noteCell = note ? MWMP::cellKeyOf(*ptr.getCell()) : std::string();
                const std::string effectCell = moveEffectCell(ptr);
                const ESM::Position before = ptr.getRefData().getPosition(); // a copy: finding 702

                MWBase::Environment::get().getWorld()->rotateObject(
                    ptr, ptr.getCellRef().getPosition().asRotationVec3());

                MWWorld::Ptr moved
                    = MWBase::Environment::get().getWorld()->moveObject(ptr, ptr.getCellRef().getPosition().asVec3());
                dynamic_cast<MWScript::InterpreterContext&>(runtime.getContext()).updatePtr(ptr, moved);
                if (note)
                    noteScriptMove(moved, noteCell, false);
                if (!sameRestingPlace(before, moved))
                    noteMoveEffect(moved, effectCell);
                noteSelfMove(moved); // OT3-349
                notePose(moved, effectCell); // OT3-307
            }
        };

        template <class R>
        class OpMove : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                const MWWorld::Ptr& ptr = R()(runtime);

                if (!ptr.isInCell())
                    return;

                std::string_view axis = runtime.getStringLiteral(runtime[0].mInteger);
                runtime.pop();
                Interpreter::Type_Float movement = (runtime[0].mFloat * MWBase::Environment::get().getFrameDuration());
                runtime.pop();

                osg::Vec3f posChange;
                if (axis == "x")
                {
                    posChange = osg::Vec3f(movement, 0, 0);
                }
                else if (axis == "y")
                {
                    posChange = osg::Vec3f(0, movement, 0);
                }
                else if (axis == "z")
                {
                    posChange = osg::Vec3f(0, 0, movement);
                }
                else
                    return;

                // is it correct that disabled objects can't be Move-d?
                if (!ptr.getRefData().getBaseNode())
                    return;

                osg::Vec3f diff = ptr.getRefData().getBaseNode()->getAttitude() * posChange;

                // We should move actors, standing on moving object, too.
                // This approach can be used to create elevators.
                moveStandingActors(ptr, diff);
                const bool note = notesScriptMove(ptr);
                const std::string noteCell = note ? MWMP::cellKeyOf(*ptr.getCell()) : std::string();
                const std::string effectCell = moveEffectCell(ptr);
                MWWorld::Ptr moved = MWBase::Environment::get().getWorld()->moveObjectBy(ptr, diff, false);
                dynamic_cast<MWScript::InterpreterContext&>(runtime.getContext()).updatePtr(ptr, moved);
                // Per frame: settled on the Lua side, so a script walking an NPC is one claim.
                if (note)
                    noteScriptMove(moved, noteCell, true);
                // Per frame too: one pending effect per ref (recordScriptNote coalesces).
                noteMoveEffect(moved, effectCell);
                noteSelfMove(moved); // OT3-349
                notePose(moved, effectCell); // OT3-307
            }
        };

        template <class R>
        class OpMoveWorld : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                if (!ptr.isInCell())
                    return;

                std::string_view axis = runtime.getStringLiteral(runtime[0].mInteger);
                runtime.pop();
                Interpreter::Type_Float movement = (runtime[0].mFloat * MWBase::Environment::get().getFrameDuration());
                runtime.pop();

                osg::Vec3f diff;

                if (axis == "x")
                    diff.x() = movement;
                else if (axis == "y")
                    diff.y() = movement;
                else if (axis == "z")
                    diff.z() = movement;
                else
                    return;

                // We should move actors, standing on moving object, too.
                // This approach can be used to create elevators.
                moveStandingActors(ptr, diff);
                const bool note = notesScriptMove(ptr);
                const std::string noteCell = note ? MWMP::cellKeyOf(*ptr.getCell()) : std::string();
                const std::string effectCell = moveEffectCell(ptr);
                MWWorld::Ptr moved = MWBase::Environment::get().getWorld()->moveObjectBy(ptr, diff, false);
                dynamic_cast<MWScript::InterpreterContext&>(runtime.getContext()).updatePtr(ptr, moved);
                // Per frame: settled on the Lua side, so a script walking an NPC is one claim.
                if (note)
                    noteScriptMove(moved, noteCell, true);
                // Per frame too: one pending effect per ref (recordScriptNote coalesces).
                noteMoveEffect(moved, effectCell);
                noteSelfMove(moved); // OT3-349
                notePose(moved, effectCell); // OT3-307
            }
        };

        class OpResetActors : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWBase::Environment::get().getWorld()->resetActors();
            }
        };

        class OpFixme : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWBase::Environment::get().getWorld()->fixPosition();
            }
        };

        void installOpcodes(Interpreter::Interpreter& interpreter)
        {
            interpreter.installSegment5<OpGetDistance<ImplicitRef>>(Compiler::Transformation::opcodeGetDistance);
            interpreter.installSegment5<OpGetDistance<ExplicitRef>>(
                Compiler::Transformation::opcodeGetDistanceExplicit);
            interpreter.installSegment5<OpSetScale<ImplicitRef>>(Compiler::Transformation::opcodeSetScale);
            interpreter.installSegment5<OpSetScale<ExplicitRef>>(Compiler::Transformation::opcodeSetScaleExplicit);
            interpreter.installSegment5<OpSetAngle<ImplicitRef>>(Compiler::Transformation::opcodeSetAngle);
            interpreter.installSegment5<OpSetAngle<ExplicitRef>>(Compiler::Transformation::opcodeSetAngleExplicit);
            interpreter.installSegment5<OpGetScale<ImplicitRef>>(Compiler::Transformation::opcodeGetScale);
            interpreter.installSegment5<OpGetScale<ExplicitRef>>(Compiler::Transformation::opcodeGetScaleExplicit);
            interpreter.installSegment5<OpGetAngle<ImplicitRef>>(Compiler::Transformation::opcodeGetAngle);
            interpreter.installSegment5<OpGetAngle<ExplicitRef>>(Compiler::Transformation::opcodeGetAngleExplicit);
            interpreter.installSegment5<OpGetPos<ImplicitRef>>(Compiler::Transformation::opcodeGetPos);
            interpreter.installSegment5<OpGetPos<ExplicitRef>>(Compiler::Transformation::opcodeGetPosExplicit);
            interpreter.installSegment5<OpSetPos<ImplicitRef>>(Compiler::Transformation::opcodeSetPos);
            interpreter.installSegment5<OpSetPos<ExplicitRef>>(Compiler::Transformation::opcodeSetPosExplicit);
            interpreter.installSegment5<OpGetStartingPos<ImplicitRef>>(Compiler::Transformation::opcodeGetStartingPos);
            interpreter.installSegment5<OpGetStartingPos<ExplicitRef>>(
                Compiler::Transformation::opcodeGetStartingPosExplicit);
            interpreter.installSegment5<OpPosition<ImplicitRef>>(Compiler::Transformation::opcodePosition);
            interpreter.installSegment5<OpPosition<ExplicitRef>>(Compiler::Transformation::opcodePositionExplicit);
            interpreter.installSegment5<OpPositionCell<ImplicitRef>>(Compiler::Transformation::opcodePositionCell);
            interpreter.installSegment5<OpPositionCell<ExplicitRef>>(
                Compiler::Transformation::opcodePositionCellExplicit);
            interpreter.installSegment5<OpPlaceItemCell>(Compiler::Transformation::opcodePlaceItemCell);
            interpreter.installSegment5<OpPlaceItem>(Compiler::Transformation::opcodePlaceItem);
            interpreter.installSegment5<OpPlaceAt<ImplicitRef, true>>(Compiler::Transformation::opcodePlaceAtPc);
            interpreter.installSegment5<OpPlaceAt<ImplicitRef, false>>(Compiler::Transformation::opcodePlaceAtMe);
            interpreter.installSegment5<OpPlaceAt<ExplicitRef, false>>(
                Compiler::Transformation::opcodePlaceAtMeExplicit);
            interpreter.installSegment5<OpModScale<ImplicitRef>>(Compiler::Transformation::opcodeModScale);
            interpreter.installSegment5<OpModScale<ExplicitRef>>(Compiler::Transformation::opcodeModScaleExplicit);
            interpreter.installSegment5<OpRotate<ImplicitRef>>(Compiler::Transformation::opcodeRotate);
            interpreter.installSegment5<OpRotate<ExplicitRef>>(Compiler::Transformation::opcodeRotateExplicit);
            interpreter.installSegment5<OpRotateWorld<ImplicitRef>>(Compiler::Transformation::opcodeRotateWorld);
            interpreter.installSegment5<OpRotateWorld<ExplicitRef>>(
                Compiler::Transformation::opcodeRotateWorldExplicit);
            interpreter.installSegment5<OpSetAtStart<ImplicitRef>>(Compiler::Transformation::opcodeSetAtStart);
            interpreter.installSegment5<OpSetAtStart<ExplicitRef>>(Compiler::Transformation::opcodeSetAtStartExplicit);
            interpreter.installSegment5<OpMove<ImplicitRef>>(Compiler::Transformation::opcodeMove);
            interpreter.installSegment5<OpMove<ExplicitRef>>(Compiler::Transformation::opcodeMoveExplicit);
            interpreter.installSegment5<OpMoveWorld<ImplicitRef>>(Compiler::Transformation::opcodeMoveWorld);
            interpreter.installSegment5<OpMoveWorld<ExplicitRef>>(Compiler::Transformation::opcodeMoveWorldExplicit);
            interpreter.installSegment5<OpGetStartingAngle<ImplicitRef>>(
                Compiler::Transformation::opcodeGetStartingAngle);
            interpreter.installSegment5<OpGetStartingAngle<ExplicitRef>>(
                Compiler::Transformation::opcodeGetStartingAngleExplicit);
            interpreter.installSegment5<OpResetActors>(Compiler::Transformation::opcodeResetActors);
            interpreter.installSegment5<OpFixme>(Compiler::Transformation::opcodeFixme);
        }
    }
}
