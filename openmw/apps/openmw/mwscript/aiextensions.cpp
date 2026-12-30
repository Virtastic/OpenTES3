#include "aiextensions.hpp"

#include <stdexcept>
#include <vector>

#include <components/debug/debuglog.hpp>

#include <components/compiler/extensions.hpp>
#include <components/compiler/opcodes.hpp>

#include <components/interpreter/interpreter.hpp>
#include <components/interpreter/opcodes.hpp>
#include <components/interpreter/runtime.hpp>
#include <components/misc/strings/lower.hpp>

#include "../mwworld/cell.hpp"
#include "../mwworld/cellstore.hpp"
#include "../mwworld/class.hpp"
#include "../mwworld/esmstore.hpp"
#include "../mwworld/worldmodel.hpp"

#include "../mwmechanics/actorutil.hpp"
#include "../mwmechanics/aiactivate.hpp"
#include "../mwmechanics/aiescort.hpp"
#include "../mwmechanics/aiface.hpp"
#include "../mwmechanics/aifollow.hpp"
#include "../mwmechanics/aitravel.hpp"
#include "../mwmechanics/aiwander.hpp"
#include "../mwmechanics/creaturestats.hpp"
#include "../mwmechanics/greetingstate.hpp"

#include "../mwbase/environment.hpp"
#include "../mwbase/mechanicsmanager.hpp"
#include "../mwbase/world.hpp"

#include "../mwmp/clanlair.hpp"
#include "../mwmp/namedbody.hpp"
#include "../mwmp/phases.hpp"
#include "../mwmp/puppets.hpp"

#include "interpretercontext.hpp"
#include "ref.hpp"

namespace MWScript
{
    namespace Ai
    {
        // OT3-286: a script set an AI package that relocates or redirects an actor. `package`
        // is travel | follow | escort | wander; `target` the actor followed / escorted;
        // `cellId` the AiFollowCell / AiEscortCell destination (as the script named it).
        // OT3-291: returns true when it was an ORDER (MWMP::ordersPuppet: a client-class script
        // on a client, the actor a puppet): the caller must then NOT stack the package -- on an
        // AI-off puppet it would never run, and the holder's stream would overwrite it -- and the
        // server forwards the note to the holder. `duration` (follow / escort) and `range`
        // (wander) ride along for the peer to rebuild the package.
        static bool noteAiEffect(const MWWorld::Ptr& ptr, const char* package, const ESM::RefId& target,
            std::string_view cellId, float x, float y, float z, float duration = 0.f, int range = 0)
        {
            if (!MWMP::notesEffectOn(ptr))
                return false;
            const bool order = MWMP::ordersPuppet(ptr);
            MWMP::ScriptNote note = MWMP::effectNote("ai", ptr);
            note.mOrder = order;
            // Finding 2062: ForceSneak is said with the walk it is for; on the puppet alone nobody else saw it.
            note.mOn = ptr.getClass().isActor()
                && ptr.getClass().getCreatureStats(ptr).getMovementFlag(MWMechanics::CreatureStats::Flag_ForceSneak);
            note.mRun = ptr.getClass().isActor() // finding 2680: ForceRun as well
                && ptr.getClass().getCreatureStats(ptr).getMovementFlag(MWMechanics::CreatureStats::Flag_ForceRun);
            note.mValue = duration;
            note.mLevel = range;
            note.mRecordId = package;
            if (!target.empty())
                note.mTarget = target.getRefIdString();
            note.mDestCellKey = Misc::StringUtils::lowerCase(cellId);
            note.mPos[0] = x;
            note.mPos[1] = y;
            note.mPos[2] = z;
            MWMP::deferWalk(ptr, note); // finding 709
            MWMP::recordScriptNote(std::move(note));
            // OT3-307: an ordered package is a NEW package, so it is not done -- what stack() does
            // (aisequence.cpp, backlog 221). The order skips stack(), so the puppet kept the holder's
            // sticky aidone from the PREVIOUS leg and a GetAiPackageDone poller (lookoutScript,
            // HentusTravel) raced through every leg at once with [sharing] scriptClasses on.
            if (order && ptr.getClass().isActor())
                ptr.getClass().getCreatureStats(ptr).getAiSequence().setPackageDone(false);
            return order;
        }

        // OT3-291: SetFight / ModHello ... from a client-class script on a puppet. Still applied
        // to the puppet (a later GetFight in the same script reads it back, and the puppet's AI
        // is off), and ordered to the holder, whose actor is the one that decides to attack.
        static void noteAiSettingOrder(const MWWorld::Ptr& ptr, MWMechanics::AiSetting index, const char* op, int value)
        {
            // Finding 056: with no class table, a dialogue-started global script's calm (PrisonSafe's
            // SetFight 10) is ordered too; the server admits only the content's calming lines.
            // Finding 620: or a calm on an actor of a cell not loaded here, named by its record.
            const bool far = MWMP::scriptCalmsFarActor(ptr);
            const bool now = far || MWMP::ordersPuppet(ptr) || MWMP::globalScriptOrdersPuppet(ptr);
            // OT3-3447: on a FIRST visit the script's first frame comes before the holder's stream marks the
            // actor, and krishScript says its SetFight 30 once: it was never sent, and Krish struck whoever had
            // come to talk to him. Kept for the mark as a spell is (finding 147, deferredorders.hpp). SetFight
            // alone, the last value: Hello/Flee/Alarm decide nothing on a first visit, a ModFight would arrive summed.
            // Not the clan vampires' (Fight 90 to whoever is not of the clan): each such order would send one of
            // a lair's ten at the visitor at the door, all at once; the simulator judges the clan itself (clanlair.hpp).
            const auto clansman = [&] {
                const ESM::RefId own = ptr.getClass().getScript(ptr);
                return own.is<ESM::StringRefId>() && !MWMP::clanSpecialsFor(own.getRefIdString()).empty();
            };
            const bool keep = !now && index == MWMechanics::AiSetting::Fight && std::string_view(op) == "set:"
                && MWMP::defersOrder(ptr) && !clansman();
            if (!now && !keep)
                return;
            const char* name = nullptr;
            switch (index)
            {
                case MWMechanics::AiSetting::Hello:
                    name = "hello";
                    break;
                case MWMechanics::AiSetting::Fight:
                    name = "fight";
                    break;
                case MWMechanics::AiSetting::Flee:
                    name = "flee";
                    break;
                case MWMechanics::AiSetting::Alarm:
                    name = "alarm";
                    break;
            }
            if (name == nullptr)
                return;
            MWMP::ScriptNote note = MWMP::effectNote("aisetting", ptr);
            note.mOrder = true;
            note.mRecordId = std::string(op) + name;
            note.mCount = value;
            if (far)
                note.mTarget = ptr.getCellRef().getRefId().toString();
            if (now)
                MWMP::recordScriptNote(std::move(note));
            else
                MWMP::deferOrder(std::move(note), true);
        }

        static MWMP::BodyPlace placeOf(const MWWorld::Ptr& body, const MWWorld::Ptr& asker)
        {
            MWMP::BodyPlace out;
            if (body.isEmpty() || !body.isInCell())
                return out;
            const MWWorld::Cell& cell = *body.getCell()->getCell();
            out.mShown = body.getRefData().isEnabled() && !body.mRef->isDeleted()
                && !(body.getClass().isActor() && body.getClass().getCreatureStats(body).isDead())
                && MWMP::phasesMeet(body.getCellRef().getRefNum(), asker.getCellRef().getRefNum());
            out.mExterior = cell.isExterior();
            out.mCell = body.getCell();
            out.mGridX = cell.getGridX();
            out.mGridY = cell.getGridY();
            out.mDistance2 = (body.getRefData().getPosition().asVec3() - asker.getRefData().getPosition().asVec3()).length2();
            return out;
        }

        // Finding 1449 (mwmp/namedbody.hpp): the body `found` by name is hidden or elsewhere, and a player's copy of it is here.
        static MWWorld::Ptr bodyHere(const MWWorld::Ptr& found, const MWWorld::Ptr& near)
        {
            if (found.isEmpty() || near.isEmpty() || !near.isInCell())
                return found;
            ESM::RefNum original = MWMP::variantOriginal(found.getCellRef().getRefNum());
            if (!original.isSet())
                original = found.getCellRef().getRefNum();
            std::vector<MWWorld::Ptr> bodies;
            std::vector<MWMP::BodyPlace> places;
            for (const ESM::RefNum copy : MWMP::variantsOf(original))
            {
                const MWWorld::Ptr body = MWBase::Environment::get().getWorldModel()->getPtr(copy);
                if (body.isEmpty())
                    continue;
                bodies.push_back(body);
                places.push_back(placeOf(body, near));
            }
            const auto instead = MWMP::bodyInstead(placeOf(found, near), places, placeOf(near, near));
            return instead ? bodies[*instead] : found;
        }

        // "Player" ON THE SIM PEER is its idle dummy, parked wherever: a guard's GetLOS/GetDetected
        // asked about nobody. There it means the avatar nearest the asking actor
        // (MWMechanics::nearestAvatarTo, empty off the peer); everywhere else, the vanilla lookup.
        static MWWorld::Ptr searchActorOrAvatar(const ESM::RefId& id, const MWWorld::Ptr& near)
        {
            if (id == "Player")
            {
                const MWWorld::Ptr avatar = MWMechanics::nearestAvatarTo(near);
                if (!avatar.isEmpty())
                    return avatar;
            }
            if (!MWMP::isSimPeer() || !MWMP::hasVariants())
                return MWBase::Environment::get().getWorld()->searchPtr(id, true, false);
            return bodyHere(MWBase::Environment::get().getWorld()->searchPtr(id, true, false), near);
        }

        // OT3-341: AiFollow / AiEscort "Player" ON THE SIM PEER followed its idle dummy: the NPC
        // walked off to wherever the dummy was parked. There the package follows a player's BODY
        // (the running script's causer, else the nearest avatar, by RefNum: avatars share a
        // record); everywhere else, and with no avatar about, the vanilla package by id.
        template <class Package, class Duration>
        static void stackFollowLike(const MWWorld::Ptr& ptr, const ESM::RefId& actorID, std::string_view cellId,
            Duration duration, float x, float y, float z, bool repeat)
        {
            if (actorID == "Player")
            {
                const MWWorld::Ptr avatar = MWMechanics::nearestAvatarTo(ptr);
                if (!avatar.isEmpty())
                {
                    Package package(avatar.getCellRef().getRefNum(), cellId, duration, x, y, z, repeat);
                    ptr.getClass().getCreatureStats(ptr).getAiSequence().stack(package, ptr);
                    return;
                }
            }
            Package package(actorID, cellId, duration, x, y, z, repeat);
            ptr.getClass().getCreatureStats(ptr).getAiSequence().stack(package, ptr);
        }

        template <class R>
        class OpAiActivate : public Interpreter::Opcode1
        {
        public:
            void execute(Interpreter::Runtime& runtime, unsigned int arg0) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                ESM::RefId objectID = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                runtime.pop();

                // The value of the reset argument doesn't actually matter
                bool repeat = arg0;
                for (unsigned int i = 0; i < arg0; ++i)
                    runtime.pop();

                if (!ptr.getClass().isActor() || ptr == MWMechanics::getPlayer())
                    return;

                MWMechanics::AiActivate activatePackage(objectID, repeat);
                ptr.getClass().getCreatureStats(ptr).getAiSequence().stack(activatePackage, ptr);
                Log(Debug::Info) << "AiActivate";
            }
        };

        template <class R>
        class OpAiTravel : public Interpreter::Opcode1
        {
        public:
            void execute(Interpreter::Runtime& runtime, unsigned int arg0) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Float x = runtime[0].mFloat;
                runtime.pop();

                Interpreter::Type_Float y = runtime[0].mFloat;
                runtime.pop();

                Interpreter::Type_Float z = runtime[0].mFloat;
                runtime.pop();

                // The value of the reset argument doesn't actually matter
                bool repeat = arg0;
                for (unsigned int i = 0; i < arg0; ++i)
                    runtime.pop();

                if (!ptr.getClass().isActor() || ptr == MWMechanics::getPlayer())
                    return;

                if (noteAiEffect(ptr, "travel", ESM::RefId(), {}, x, y, z))
                    return; // OT3-291: ordered to the holder, not stacked on the puppet
                MWMechanics::AiTravel travelPackage(x, y, z, repeat);
                ptr.getClass().getCreatureStats(ptr).getAiSequence().stack(travelPackage, ptr);

                Log(Debug::Info) << "AiTravel: " << x << ", " << y << ", " << z;
            }
        };

        template <class R>
        class OpAiEscort : public Interpreter::Opcode1
        {
        public:
            void execute(Interpreter::Runtime& runtime, unsigned int arg0) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                ESM::RefId actorID = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                runtime.pop();

                Interpreter::Type_Float duration = runtime[0].mFloat;
                runtime.pop();

                Interpreter::Type_Float x = runtime[0].mFloat;
                runtime.pop();

                Interpreter::Type_Float y = runtime[0].mFloat;
                runtime.pop();

                Interpreter::Type_Float z = runtime[0].mFloat;
                runtime.pop();

                // The value of the reset argument doesn't actually matter
                bool repeat = arg0;
                for (unsigned int i = 0; i < arg0; ++i)
                    runtime.pop();

                if (!ptr.getClass().isActor() || ptr == MWMechanics::getPlayer())
                    return;

                if (noteAiEffect(ptr, "escort", actorID, {}, x, y, z, duration))
                    return; // OT3-291
                stackFollowLike<MWMechanics::AiEscort>(
                    ptr, actorID, {}, static_cast<int>(duration), x, y, z, repeat); // OT3-341

                Log(Debug::Info) << "AiEscort: " << x << ", " << y << ", " << z << ", " << duration;
            }
        };

        template <class R>
        class OpAiEscortCell : public Interpreter::Opcode1
        {
        public:
            void execute(Interpreter::Runtime& runtime, unsigned int arg0) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                ESM::RefId actorID = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                runtime.pop();

                std::string_view cellID = runtime.getStringLiteral(runtime[0].mInteger);
                runtime.pop();

                Interpreter::Type_Float duration = runtime[0].mFloat;
                runtime.pop();

                Interpreter::Type_Float x = runtime[0].mFloat;
                runtime.pop();

                Interpreter::Type_Float y = runtime[0].mFloat;
                runtime.pop();

                Interpreter::Type_Float z = runtime[0].mFloat;
                runtime.pop();

                // The value of the reset argument doesn't actually matter
                bool repeat = arg0;
                for (unsigned int i = 0; i < arg0; ++i)
                    runtime.pop();

                if (!ptr.getClass().isActor() || ptr == MWMechanics::getPlayer())
                    return;

                if (cellID.empty())
                    return;

                if (!MWBase::Environment::get().getESMStore()->get<ESM::Cell>().search(cellID))
                    return;

                if (noteAiEffect(ptr, "escort", actorID, cellID, x, y, z, duration))
                    return; // OT3-291
                stackFollowLike<MWMechanics::AiEscort>(
                    ptr, actorID, cellID, static_cast<int>(duration), x, y, z, repeat); // OT3-341

                Log(Debug::Info) << "AiEscort: " << x << ", " << y << ", " << z << ", " << duration;
            }
        };

        template <class R>
        class OpGetAiPackageDone : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                bool done = false;
                if (ptr.getClass().isActor())
                {
                    done = ptr.getClass().getCreatureStats(ptr).getAiSequence().isPackageDone();
                    if (MWMP::isPuppet(ptr.getCellRef().getRefNum()))
                        done = MWMP::puppetDoneAsRead(ptr.getCellRef().getRefNum(), done); // OT3-3620
                }

                runtime.push(done);
            }
        };

        template <class R>
        class OpAiWander : public Interpreter::Opcode1
        {
        public:
            void execute(Interpreter::Runtime& runtime, unsigned int arg0) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Integer range = static_cast<Interpreter::Type_Integer>(runtime[0].mFloat);
                runtime.pop();

                Interpreter::Type_Integer duration = static_cast<Interpreter::Type_Integer>(runtime[0].mFloat);
                runtime.pop();

                Interpreter::Type_Integer time = static_cast<Interpreter::Type_Integer>(runtime[0].mFloat);
                runtime.pop();

                // Chance for Idle is unused
                if (arg0)
                {
                    --arg0;
                    runtime.pop();
                }

                std::vector<unsigned char> idleList;
                bool repeat = false;

                // Chances for Idle2-Idle9
                for (int i = 2; i <= 9 && arg0; ++i)
                {
                    if (!repeat)
                        repeat = true;
                    auto idleValue = static_cast<unsigned char>(std::clamp(runtime[0].mInteger, 0, 255));
                    idleList.push_back(idleValue);
                    runtime.pop();
                    --arg0;
                }

                if (arg0)
                {
                    repeat = runtime[0].mInteger != 0;
                    runtime.pop();
                    --arg0;
                }

                // discard additional arguments, because we have no idea what they mean.
                for (unsigned int i = 0; i < arg0; ++i)
                    runtime.pop();

                if (!ptr.getClass().isActor() || ptr == MWMechanics::getPlayer())
                    return;

                {
                    // OT3-286: where it wanders from (its position now) and how far.
                    const ESM::Position& at = ptr.getRefData().getPosition();
                    if (noteAiEffect(ptr, "wander", ESM::RefId(), {}, at.pos[0], at.pos[1], at.pos[2],
                            static_cast<float>(duration), range))
                        return; // OT3-291
                }
                MWMechanics::AiWander wanderPackage(range, duration, time, idleList, repeat);
                ptr.getClass().getCreatureStats(ptr).getAiSequence().stack(wanderPackage, ptr);
            }
        };

        template <class R>
        class OpGetAiSetting : public Interpreter::Opcode0
        {
            MWMechanics::AiSetting mIndex;

        public:
            OpGetAiSetting(MWMechanics::AiSetting index)
                : mIndex(index)
            {
            }

            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Integer value = 0;
                if (ptr.getClass().isActor())
                    value = ptr.getClass().getCreatureStats(ptr).getAiSetting(mIndex).getModified(false);
                runtime.push(value);
            }
        };
        template <class R>
        class OpModAiSetting : public Interpreter::Opcode0
        {
            MWMechanics::AiSetting mIndex;

        public:
            OpModAiSetting(MWMechanics::AiSetting index)
                : mIndex(index)
            {
            }

            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);
                Interpreter::Type_Integer value = runtime[0].mInteger;
                runtime.pop();

                if (!ptr.getClass().isActor())
                    return;

                noteAiSettingOrder(ptr, mIndex, "mod:", value); // OT3-291 (still applied here)
                int modified = ptr.getClass().getCreatureStats(ptr).getAiSetting(mIndex).getBase() + value;

                ptr.getClass().getCreatureStats(ptr).setAiSetting(mIndex, modified);
                ptr.getClass().setBaseAISetting(ptr.getCellRef().getRefId(), mIndex, modified);
            }
        };
        template <class R>
        class OpSetAiSetting : public Interpreter::Opcode0
        {
            MWMechanics::AiSetting mIndex;

        public:
            OpSetAiSetting(MWMechanics::AiSetting index)
                : mIndex(index)
            {
            }

            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);
                Interpreter::Type_Integer value = runtime[0].mInteger;
                runtime.pop();
                if (ptr.getClass().isActor())
                {
                    noteAiSettingOrder(ptr, mIndex, "set:", value); // OT3-291 (still applied here)
                    ptr.getClass().getCreatureStats(ptr).setAiSetting(mIndex, value);
                    ptr.getClass().setBaseAISetting(ptr.getCellRef().getRefId(), mIndex, value);
                }
            }
        };

        template <class R>
        class OpAiFollow : public Interpreter::Opcode1
        {
        public:
            void execute(Interpreter::Runtime& runtime, unsigned int arg0) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                ESM::RefId actorID = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                runtime.pop();

                Interpreter::Type_Float duration = runtime[0].mFloat;
                runtime.pop();

                Interpreter::Type_Float x = runtime[0].mFloat;
                runtime.pop();

                Interpreter::Type_Float y = runtime[0].mFloat;
                runtime.pop();

                Interpreter::Type_Float z = runtime[0].mFloat;
                runtime.pop();

                // The value of the reset argument doesn't actually matter
                bool repeat = arg0;
                for (unsigned int i = 0; i < arg0; ++i)
                    runtime.pop();

                if (!ptr.getClass().isActor() || ptr == MWMechanics::getPlayer())
                    return;

                if (noteAiEffect(ptr, "follow", actorID, {}, x, y, z, duration))
                    return; // OT3-291
                stackFollowLike<MWMechanics::AiFollow>(ptr, actorID, {}, duration, x, y, z, repeat); // OT3-341

                Log(Debug::Info) << "AiFollow: " << actorID << ", " << x << ", " << y << ", " << z << ", " << duration;
            }
        };

        template <class R>
        class OpAiFollowCell : public Interpreter::Opcode1
        {
        public:
            void execute(Interpreter::Runtime& runtime, unsigned int arg0) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                ESM::RefId actorID = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                runtime.pop();

                std::string_view cellID = runtime.getStringLiteral(runtime[0].mInteger);
                runtime.pop();

                Interpreter::Type_Float duration = runtime[0].mFloat;
                runtime.pop();

                Interpreter::Type_Float x = runtime[0].mFloat;
                runtime.pop();

                Interpreter::Type_Float y = runtime[0].mFloat;
                runtime.pop();

                Interpreter::Type_Float z = runtime[0].mFloat;
                runtime.pop();

                // The value of the reset argument doesn't actually matter
                bool repeat = arg0;
                for (unsigned int i = 0; i < arg0; ++i)
                    runtime.pop();

                if (!ptr.getClass().isActor() || ptr == MWMechanics::getPlayer())
                    return;

                if (noteAiEffect(ptr, "follow", actorID, cellID, x, y, z, duration))
                    return; // OT3-291
                stackFollowLike<MWMechanics::AiFollow>(ptr, actorID, cellID, duration, x, y, z, repeat); // OT3-341
                Log(Debug::Info) << "AiFollow: " << actorID << ", " << x << ", " << y << ", " << z << ", " << duration;
            }
        };

        template <class R>
        class OpGetCurrentAIPackage : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Integer value = -1;
                if (ptr.getClass().isActor())
                {
                    const auto& stats = ptr.getClass().getCreatureStats(ptr);
                    if (!stats.isDead() || !stats.isDeathAnimationFinished())
                    {
                        value = static_cast<Interpreter::Type_Integer>(stats.getAiSequence().getLastRunTypeId());
                        // OT3-356: a puppet runs no AI; the holder's package is the answer.
                        int package = -1;
                        std::string target;
                        if (MWMP::isPuppet(ptr.getCellRef().getRefNum())
                            && MWMP::puppetAiState(ptr.getCellRef().getRefNum(), package, target))
                            value = static_cast<Interpreter::Type_Integer>(package);
                        // Finding 1064: it has arrived, and the script has not been told what it did until then.
                        if (MWMP::isPuppet(ptr.getCellRef().getRefNum()))
                            value = MWMP::puppetPackageAsRead(ptr.getCellRef().getRefNum(), static_cast<int>(value),
                                stats.getAiSequence().isPackageDone());
                    }
                }

                runtime.push(value);
            }
        };

        template <class R>
        class OpGetDetected : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr observer = R()(runtime, false); // required=false

                ESM::RefId actorID = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                runtime.pop();

                MWWorld::Ptr actor = searchActorOrAvatar(actorID, observer);

                Interpreter::Type_Integer value = 0;
                if (!actor.isEmpty())
                    value = MWBase::Environment::get().getMechanicsManager()->isActorDetected(actor, observer);

                runtime.push(value);
            }
        };

        template <class R>
        class OpGetLineOfSight : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {

                MWWorld::Ptr source = R()(runtime);

                ESM::RefId actorID = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                runtime.pop();

                MWWorld::Ptr dest = searchActorOrAvatar(actorID, source);
                bool value = false;
                if (!dest.isEmpty() && source.getClass().isActor() && dest.getClass().isActor())
                {
                    value = MWBase::Environment::get().getWorld()->getLOS(source, dest);
                }
                runtime.push(value);
            }
        };

        template <class R>
        class OpGetTarget : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr actor = R()(runtime);
                ESM::RefId testedTargetId = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                runtime.pop();

                bool targetsAreEqual = false;
                // OT3-356: a puppet's combat target is the holder's ("player" = ours).
                int puppetPackage = -1;
                std::string puppetTarget;
                const bool mirrored = actor.getClass().isActor() && MWMP::isPuppet(actor.getCellRef().getRefNum())
                    && MWMP::puppetAiState(actor.getCellRef().getRefNum(), puppetPackage, puppetTarget)
                    && !puppetTarget.empty();
                if (mirrored)
                    targetsAreEqual = ESM::RefId::deserializeText(puppetTarget) == testedTargetId;
                else if (actor.getClass().isActor())
                {
                    const MWMechanics::CreatureStats& creatureStats = actor.getClass().getCreatureStats(actor);
                    MWWorld::Ptr targetPtr;
                    if (creatureStats.getAiSequence().getCombatTarget(targetPtr))
                    {
                        if (!targetPtr.isEmpty() && targetPtr.getCellRef().getRefId() == testedTargetId)
                            targetsAreEqual = true;
                    }
                    else if (testedTargetId == "Player") // Currently the player ID is hardcoded
                    {
                        MWBase::MechanicsManager* mechMgr = MWBase::Environment::get().getMechanicsManager();
                        if (mechMgr->getGreetingState(actor) == MWMechanics::GreetingState::InProgress)
                            targetsAreEqual = true;
                    }
                }
                runtime.push(targetsAreEqual);
            }
        };

        template <class R>
        class OpStartCombat : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr actor = R()(runtime);
                ESM::RefId targetID = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                runtime.pop();

                // OT3-341: on the sim peer "StartCombat Player" fights a player's body (the causer's,
                // else the nearest avatar), never the idle dummy; elsewhere the vanilla lookup.
                MWWorld::Ptr target = searchActorOrAvatar(targetID, actor);
                if (!target.isEmpty() && !target.getBase()->isDeleted()
                    && !target.getClass().getCreatureStats(target).isDead())
                {
                    // OT3-291: a client-class script on a client fights through the holder: the
                    // order (player = the reporting player's avatar there) replaces both the
                    // local fight on the AI-off puppet and the 'scriptcombat' claim below.
                    if (MWMP::notesEffectOn(actor) && MWMP::ordersPuppet(actor))
                    {
                        MWMP::ScriptNote note = MWMP::effectNote("combat", actor);
                        note.mOn = true;
                        note.mOrder = true;
                        note.mTarget = targetID.getRefIdString();
                        MWMP::recordScriptNote(std::move(note));
                        return;
                    }
                    // Finding 055: a dialogue result's NPC-on-NPC fight is the holder's too (the
                    // server admits it when the data has that line, scriptorders.ts).
                    if (MWMP::notesEffectOn(actor) && MWMP::dialogueOrdersFight(actor, target))
                    {
                        MWMP::ScriptNote note = MWMP::effectNote("combat", actor);
                        note.mOn = true;
                        note.mOrder = true;
                        note.mTarget = targetID.getRefIdString();
                        MWMP::recordScriptNote(std::move(note));
                        return;
                    }
                    // Multiplayer client: "StartCombat Player" from a world script (not a
                    // dialogue result) lands on an AI-off puppet, so the fight never ran on
                    // the holder. Noted like a witness's crime fight; scripts/mp claims it.
                    if (MWMP::isClient() && target == MWMechanics::getPlayer() && actor.isInCell()
                        && MWMP::isPuppet(actor.getCellRef().getRefNum()))
                        MWMP::recordScriptNote({ "scriptcombat", actor.getCellRef().getRefNum(), false, {}, 1,
                            MWMP::cellKeyOf(*actor.getCell()) });
                    MWBase::Environment::get().getMechanicsManager()->startCombat(actor, target, nullptr);
                    // OT3-286: every scripted fight, on client and peer, with whom (the
                    // 'scriptcombat' claim above stays the client/puppet relay it was).
                    if (MWMP::notesEffectOn(actor))
                    {
                        MWMP::ScriptNote note = MWMP::effectNote("combat", actor);
                        note.mOn = true;
                        note.mTarget = targetID.getRefIdString();
                        MWMP::deferFight(actor, note); // finding 2520
                        MWMP::recordScriptNote(std::move(note));
                    }
                }
            }
        };

        template <class R>
        class OpStopCombat : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr actor = R()(runtime);
                if (!actor.getClass().isActor())
                    return;
                // OT3-291: ordered (stop fighting THIS player, on the holder), not applied here.
                const bool order = MWMP::notesEffectOn(actor) && MWMP::ordersPuppet(actor);
                // Finding 2140: and with the simulator away here as well: this page moves the actor itself just then.
                if (!order || !MWMP::isPuppet(actor.getCellRef().getRefNum()))
                    MWBase::Environment::get().getMechanicsManager()->stopCombat(actor);
                if (MWMP::notesEffectOn(actor)) // OT3-286
                {
                    MWMP::ScriptNote note = MWMP::effectNote("combat", actor);
                    note.mOn = false;
                    // Finding 056: still stopped here (no class table), and ordered to the holder.
                    note.mOrder = order || MWMP::globalScriptOrdersPuppet(actor);
                    MWMP::deferFight(actor, note); // finding 2520
                    MWMP::recordScriptNote(std::move(note));
                }
            }
        };

        class OpToggleAI : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                bool enabled = MWBase::Environment::get().getMechanicsManager()->toggleAI();

                runtime.getContext().report(enabled ? "AI -> On" : "AI -> Off");
            }
        };

        template <class R>
        class OpFace : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr actor = R()(runtime);

                Interpreter::Type_Float x = runtime[0].mFloat;
                runtime.pop();

                Interpreter::Type_Float y = runtime[0].mFloat;
                runtime.pop();

                if (!actor.getClass().isActor() || actor == MWMechanics::getPlayer())
                    return;

                // Finding 2681: on an actor of the simulator's a client-class script's Face is an order of its own. No walk:
                // it leaves GetAiPackageDone as it is, which KarrodMovement asks right after it.
                if (MWMP::notesEffectOn(actor) && MWMP::ordersPuppet(actor))
                {
                    MWMP::ScriptNote note = MWMP::effectNote("face", actor);
                    note.mOrder = true;
                    note.mPos[0] = x;
                    note.mPos[1] = y;
                    MWMP::recordScriptNote(std::move(note));
                    return;
                }

                MWMechanics::AiFace facePackage(x, y);
                actor.getClass().getCreatureStats(actor).getAiSequence().stack(facePackage, actor);
            }
        };

        void installOpcodes(Interpreter::Interpreter& interpreter)
        {
            interpreter.installSegment3<OpAiActivate<ImplicitRef>>(Compiler::Ai::opcodeAIActivate);
            interpreter.installSegment3<OpAiActivate<ExplicitRef>>(Compiler::Ai::opcodeAIActivateExplicit);
            interpreter.installSegment3<OpAiTravel<ImplicitRef>>(Compiler::Ai::opcodeAiTravel);
            interpreter.installSegment3<OpAiTravel<ExplicitRef>>(Compiler::Ai::opcodeAiTravelExplicit);
            interpreter.installSegment3<OpAiEscort<ImplicitRef>>(Compiler::Ai::opcodeAiEscort);
            interpreter.installSegment3<OpAiEscort<ExplicitRef>>(Compiler::Ai::opcodeAiEscortExplicit);
            interpreter.installSegment3<OpAiEscortCell<ImplicitRef>>(Compiler::Ai::opcodeAiEscortCell);
            interpreter.installSegment3<OpAiEscortCell<ExplicitRef>>(Compiler::Ai::opcodeAiEscortCellExplicit);
            interpreter.installSegment3<OpAiWander<ImplicitRef>>(Compiler::Ai::opcodeAiWander);
            interpreter.installSegment3<OpAiWander<ExplicitRef>>(Compiler::Ai::opcodeAiWanderExplicit);
            interpreter.installSegment3<OpAiFollow<ImplicitRef>>(Compiler::Ai::opcodeAiFollow);
            interpreter.installSegment3<OpAiFollow<ExplicitRef>>(Compiler::Ai::opcodeAiFollowExplicit);
            interpreter.installSegment3<OpAiFollowCell<ImplicitRef>>(Compiler::Ai::opcodeAiFollowCell);
            interpreter.installSegment3<OpAiFollowCell<ExplicitRef>>(Compiler::Ai::opcodeAiFollowCellExplicit);
            interpreter.installSegment5<OpGetAiPackageDone<ImplicitRef>>(Compiler::Ai::opcodeGetAiPackageDone);

            interpreter.installSegment5<OpGetAiPackageDone<ExplicitRef>>(Compiler::Ai::opcodeGetAiPackageDoneExplicit);
            interpreter.installSegment5<OpGetCurrentAIPackage<ImplicitRef>>(Compiler::Ai::opcodeGetCurrentAiPackage);
            interpreter.installSegment5<OpGetCurrentAIPackage<ExplicitRef>>(
                Compiler::Ai::opcodeGetCurrentAiPackageExplicit);
            interpreter.installSegment5<OpGetDetected<ImplicitRef>>(Compiler::Ai::opcodeGetDetected);
            interpreter.installSegment5<OpGetDetected<ExplicitRef>>(Compiler::Ai::opcodeGetDetectedExplicit);
            interpreter.installSegment5<OpGetLineOfSight<ImplicitRef>>(Compiler::Ai::opcodeGetLineOfSight);
            interpreter.installSegment5<OpGetLineOfSight<ExplicitRef>>(Compiler::Ai::opcodeGetLineOfSightExplicit);
            interpreter.installSegment5<OpGetTarget<ImplicitRef>>(Compiler::Ai::opcodeGetTarget);
            interpreter.installSegment5<OpGetTarget<ExplicitRef>>(Compiler::Ai::opcodeGetTargetExplicit);
            interpreter.installSegment5<OpStartCombat<ImplicitRef>>(Compiler::Ai::opcodeStartCombat);
            interpreter.installSegment5<OpStartCombat<ExplicitRef>>(Compiler::Ai::opcodeStartCombatExplicit);
            interpreter.installSegment5<OpStopCombat<ImplicitRef>>(Compiler::Ai::opcodeStopCombat);
            interpreter.installSegment5<OpStopCombat<ExplicitRef>>(Compiler::Ai::opcodeStopCombatExplicit);
            interpreter.installSegment5<OpToggleAI>(Compiler::Ai::opcodeToggleAI);

            interpreter.installSegment5<OpSetAiSetting<ImplicitRef>>(
                Compiler::Ai::opcodeSetHello, MWMechanics::AiSetting::Hello);
            interpreter.installSegment5<OpSetAiSetting<ExplicitRef>>(
                Compiler::Ai::opcodeSetHelloExplicit, MWMechanics::AiSetting::Hello);
            interpreter.installSegment5<OpSetAiSetting<ImplicitRef>>(
                Compiler::Ai::opcodeSetFight, MWMechanics::AiSetting::Fight);
            interpreter.installSegment5<OpSetAiSetting<ExplicitRef>>(
                Compiler::Ai::opcodeSetFightExplicit, MWMechanics::AiSetting::Fight);
            interpreter.installSegment5<OpSetAiSetting<ImplicitRef>>(
                Compiler::Ai::opcodeSetFlee, MWMechanics::AiSetting::Flee);
            interpreter.installSegment5<OpSetAiSetting<ExplicitRef>>(
                Compiler::Ai::opcodeSetFleeExplicit, MWMechanics::AiSetting::Flee);
            interpreter.installSegment5<OpSetAiSetting<ImplicitRef>>(
                Compiler::Ai::opcodeSetAlarm, MWMechanics::AiSetting::Alarm);
            interpreter.installSegment5<OpSetAiSetting<ExplicitRef>>(
                Compiler::Ai::opcodeSetAlarmExplicit, MWMechanics::AiSetting::Alarm);

            interpreter.installSegment5<OpModAiSetting<ImplicitRef>>(
                Compiler::Ai::opcodeModHello, MWMechanics::AiSetting::Hello);
            interpreter.installSegment5<OpModAiSetting<ExplicitRef>>(
                Compiler::Ai::opcodeModHelloExplicit, MWMechanics::AiSetting::Hello);
            interpreter.installSegment5<OpModAiSetting<ImplicitRef>>(
                Compiler::Ai::opcodeModFight, MWMechanics::AiSetting::Fight);
            interpreter.installSegment5<OpModAiSetting<ExplicitRef>>(
                Compiler::Ai::opcodeModFightExplicit, MWMechanics::AiSetting::Fight);
            interpreter.installSegment5<OpModAiSetting<ImplicitRef>>(
                Compiler::Ai::opcodeModFlee, MWMechanics::AiSetting::Flee);
            interpreter.installSegment5<OpModAiSetting<ExplicitRef>>(
                Compiler::Ai::opcodeModFleeExplicit, MWMechanics::AiSetting::Flee);
            interpreter.installSegment5<OpModAiSetting<ImplicitRef>>(
                Compiler::Ai::opcodeModAlarm, MWMechanics::AiSetting::Alarm);
            interpreter.installSegment5<OpModAiSetting<ExplicitRef>>(
                Compiler::Ai::opcodeModAlarmExplicit, MWMechanics::AiSetting::Alarm);

            interpreter.installSegment5<OpGetAiSetting<ImplicitRef>>(
                Compiler::Ai::opcodeGetHello, MWMechanics::AiSetting::Hello);
            interpreter.installSegment5<OpGetAiSetting<ExplicitRef>>(
                Compiler::Ai::opcodeGetHelloExplicit, MWMechanics::AiSetting::Hello);
            interpreter.installSegment5<OpGetAiSetting<ImplicitRef>>(
                Compiler::Ai::opcodeGetFight, MWMechanics::AiSetting::Fight);
            interpreter.installSegment5<OpGetAiSetting<ExplicitRef>>(
                Compiler::Ai::opcodeGetFightExplicit, MWMechanics::AiSetting::Fight);
            interpreter.installSegment5<OpGetAiSetting<ImplicitRef>>(
                Compiler::Ai::opcodeGetFlee, MWMechanics::AiSetting::Flee);
            interpreter.installSegment5<OpGetAiSetting<ExplicitRef>>(
                Compiler::Ai::opcodeGetFleeExplicit, MWMechanics::AiSetting::Flee);
            interpreter.installSegment5<OpGetAiSetting<ImplicitRef>>(
                Compiler::Ai::opcodeGetAlarm, MWMechanics::AiSetting::Alarm);
            interpreter.installSegment5<OpGetAiSetting<ExplicitRef>>(
                Compiler::Ai::opcodeGetAlarmExplicit, MWMechanics::AiSetting::Alarm);

            interpreter.installSegment5<OpFace<ImplicitRef>>(Compiler::Ai::opcodeFace);
            interpreter.installSegment5<OpFace<ExplicitRef>>(Compiler::Ai::opcodeFaceExplicit);
        }
    }
}
