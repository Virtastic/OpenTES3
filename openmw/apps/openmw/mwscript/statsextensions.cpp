#include "statsextensions.hpp"

#include <cmath>

#include <components/esm3/loadcrea.hpp>
#include <components/esm3/loadnpc.hpp>

#include "../mwworld/esmstore.hpp"

#include <components/compiler/opcodes.hpp>
#include <components/debug/debuglog.hpp>
#include <components/esm3/loadfact.hpp>
#include <components/interpreter/interpreter.hpp>
#include <components/interpreter/opcodes.hpp>
#include <components/interpreter/runtime.hpp>

#include <components/esm3/loadmgef.hpp>

#include "../mwbase/environment.hpp"
#include "../mwbase/mechanicsmanager.hpp"
#include "../mwbase/statemanager.hpp"
#include "../mwbase/windowmanager.hpp"
#include "../mwbase/world.hpp"

#include "../mwworld/class.hpp"
#include "../mwworld/player.hpp"
#include "../mwworld/scene.hpp"

#include "../mwmechanics/actorutil.hpp"
#include "../mwmechanics/creaturestats.hpp"
#include "../mwmechanics/npcstats.hpp"

#include "../mwmp/puppets.hpp"

#include "ref.hpp"

namespace
{
    ESM::RefId getDialogueActorFaction(const MWWorld::ConstPtr& actor)
    {
        ESM::RefId factionId = actor.getClass().getPrimaryFaction(actor);
        if (factionId.empty())
            throw std::runtime_error("failed to determine dialogue actors faction (because actor is factionless)");

        return factionId;
    }

    void modStat(MWMechanics::AttributeValue& stat, float amount)
    {
        const float base = stat.getBase();
        const float modifier = stat.getModifier() - stat.getDamage();
        const float modified = base + modifier;
        // Clamp to 100 unless base < 100 and we have a fortification going
        if ((modifier <= 0.f || base >= 100.f) && amount > 0.f)
            amount = std::clamp(100.f - modified, 0.f, amount);
        // Clamp the modified value in a way that doesn't properly account for negative numbers
        float newModified = modified + amount;
        if (newModified < 0.f)
        {
            if (modified >= 0.f)
                newModified = 0.f;
            else if (newModified < modified)
                newModified = modified;
        }
        // Calculate damage/fortification based on the clamped base value
        stat.setBase(std::clamp(base + amount, 0.f, 100.f), true);
        stat.setModifier(newModified - stat.getBase());
    }

    // OT3-286: a script took a living actor's health to zero (SetHealth 0, ModCurrentHealth
    // -1000...). A script death, told apart from a combat death by where it is recorded.
    void noteScriptKill(const MWWorld::Ptr& ptr, int index, bool wasAlive)
    {
        if (index != 0 || !wasAlive || ptr.getClass().getCreatureStats(ptr).getHealth().getCurrent() > 0.f)
            return;
        if (MWMP::notesEffectOn(ptr))
            MWMP::recordScriptNote(MWMP::effectNote("kill", ptr));
    }

    // OT3-291: a client-class script changing a puppet's health / magicka / fatigue (SetHealth,
    // ModMagicka, ModCurrentFatigue ...) is ORDERED to the holder (MWMP::ordersPuppet) and not
    // applied here: the holder's stats stream would overwrite it a frame later. `op` is set |
    // mod | modcurrent. A LETHAL health change is not an order: it stays the script kill it was
    // (applied, noteScriptKill), and the kill path's rules decide it.
    bool orderDynamic(const MWWorld::Ptr& ptr, int index, const char* op, float value, bool lethal)
    {
        if (lethal || index < 0 || index > 2 || !MWMP::notesEffectOn(ptr) || !MWMP::ordersPuppet(ptr))
            return false;
        static const char* const names[] = { "health", "magicka", "fatigue" };
        MWMP::ScriptNote note = MWMP::effectNote("stat", ptr);
        note.mOrder = true;
        note.mRecordId = std::string(op) + ":" + names[index];
        note.mValue = value;
        MWMP::recordScriptNote(std::move(note));
        return true;
    }

    // OT3-1063 finding 065: a client-class script's Set/Mod<Attribute> and Set/Mod<Skill> on a
    // puppet NPC (karrodScript's Ra'tesh bribe: Strength -40, Speed -30, Short Blade -20 ...;
    // ColonyAssassin's Falco Agility 5; mastriusScript's curse) changed only this engine's puppet:
    // the sim peer's actor, the one that fights, kept its full stats. Still applied here (the
    // script's own Get<Stat> reads it back) and ORDERED to the holder as a `stat` order whose
    // recordId is "set:<id>" | "mod:<id>" with the Lua stat id (strength, shortblade ...).
    void orderBaseStat(const MWWorld::Ptr& ptr, const char* op, const ESM::RefId& id, float value)
    {
        if (!MWMP::notesEffectOn(ptr))
            return;
        // Finding 147: an actor the holder has not marked yet gets the order at the mark.
        const bool now = MWMP::ordersPuppet(ptr);
        if (!now && !MWMP::defersOrder(ptr))
            return;
        MWMP::ScriptNote note = MWMP::effectNote("stat", ptr);
        note.mOrder = true;
        note.mRecordId = std::string(op) + ":" + id.serializeText();
        note.mValue = value;
        if (now)
            MWMP::recordScriptNote(std::move(note));
        else
            MWMP::deferOrder(std::move(note));
    }

    // OT3-1063 finding 1572: a client-class script's ModResist<effect> on a puppet (the spriggans, at each rising) changed
    // this engine's copy only. The holder decides what a spell or an enchanted blow does to it: the same `stat` order.
    void orderResist(const MWWorld::Ptr& ptr, const ESM::RefId& effect, int value)
    {
        if (effect.empty())
            return;
        const std::string id = Misc::StringUtils::lowerCase(effect.getRefIdString());
        if (!id.starts_with("resist") || !MWMP::notesEffectOn(ptr) || !MWMP::ordersPuppet(ptr))
            return;
        MWMP::ScriptNote note = MWMP::effectNote("stat", ptr);
        note.mOrder = true;
        note.mRecordId = "mod:" + id;
        note.mValue = static_cast<float>(value);
        MWMP::recordScriptNote(std::move(note));
    }

    // OT3-622: A CLIENT SCRIPT HURTING ITS OWN PLAYER (Player->ModCurrentHealth -X: Keening /
    // Sunder wielded without Wraithguard, a scripted trap, a curse). While the peer rules the body
    // (mwmp/puppets.hpp peerRulesBody, the fall's and drowning's gate) a local drop was erased by
    // the peer's next report (MP_SelfStats, 4 Hz), and a lethal one died HERE, was refused by the
    // server (death_unconfirmed: the avatar was alive) and stood back up. So the loss is withheld
    // and handed to Lua (MWMP::recordSelfScriptLoss -> identity.lua hp.script / ft.script); the
    // server takes it off the avatar and the next report brings it back here -- 0 kills through
    // the peer like any other death. Only a LOSS of health or fatigue: a raise stays local and is
    // claimed as the restore it is (budgeted), magicka's drain is a local spend (`d`). `current`
    // is the bar before the op, `after` what the op would leave. True = withheld, do not apply.
    bool withholdSelfLoss(const MWWorld::Ptr& ptr, int index, float current, float after)
    {
        if ((index != 0 && index != 2) || !(after < current) || !MWMP::isClient() || !MWMP::peerRulesBody())
            return false;
        if (ptr != MWMechanics::getPlayer())
            return false;
        // OT3-1031: A NON-LETHAL HEALTH LOSS IS ALSO SHOWN HERE, at once, as vanilla applies it.
        // Withheld only, the script's next GetHealth read the bar from before it until the peer's
        // report came back (a claim's round trip, 4 Hz). werehungerScript takes 23% of
        // Player->GetHealth once per game hour, and the Wait dialog runs an hour a frame: ten
        // hours were ten drains of the SAME stale bar, 230% of it, and the waiting wolf died where
        // vanilla leaves it 7%. The claim still goes to the avatar (the body that fights), and
        // identity.lua holds the peer's reports from undoing the shown part while it is in flight
        // (heldBar). A lethal loss stays withheld: the avatar kills, never this engine.
        const float shown = MWMP::claimOwnLoss(index, current, after);
        if (shown != current)
        {
            MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);
            MWMechanics::DynamicStat<float> stat = stats.getDynamic(index);
            stat.setCurrent(shown);
            stats.setDynamic(index, stat);
        }
        return true;
    }

    // OT3-291: AddSpell / RemoveSpell on a puppet: still applied here (a GetSpell later in the
    // script reads it), and ordered to the holder, whose actor casts with it.
    void noteSpellOrder(const MWWorld::Ptr& ptr, const ESM::RefId& spell, bool added)
    {
        if (!MWMP::notesEffectOn(ptr))
            return;
        // Finding 147: an actor the holder has not marked yet gets the order at the mark.
        const bool now = MWMP::ordersPuppet(ptr);
        if (!now && !MWMP::defersOrder(ptr))
            return;
        MWMP::ScriptNote note = MWMP::effectNote("spell", ptr);
        note.mOrder = true;
        note.mOn = added;
        note.mRecordId = spell.getRefIdString();
        if (now)
            MWMP::recordScriptNote(std::move(note));
        else
            MWMP::deferOrder(std::move(note));
    }

    // OT3-1652 (finding 176): BecomeWerewolf / UndoWerewolf on a puppet NPC, ordered to the holder
    // as a `werewolf` order (mOn = the state). Same deferral as a spell order (finding 147).
    void noteWerewolfOrder(const MWWorld::Ptr& ptr, bool on)
    {
        if (!MWMP::notesEffectOn(ptr))
            return;
        const bool now = MWMP::ordersPuppet(ptr);
        if (!now && !MWMP::defersOrder(ptr))
            return;
        MWMP::ScriptNote note = MWMP::effectNote("werewolf", ptr);
        note.mOrder = true;
        note.mOn = on;
        if (now)
            MWMP::recordScriptNote(std::move(note));
        else
            MWMP::deferOrder(std::move(note));
    }

    // OT3-451: a CLIENT-class script changed a puppet NPC's disposition outside dialogue
    // (SetDisposition / ModDisposition: vivecArenaScript, the Follow scripts, the vampire
    // clans...). Applied here as before; noted so the change becomes this character's own
    // modifier (scripts/mp actors.noteScriptDisposition) instead of being overwritten by the
    // holder's next shared base. `op` is set | mod, `before` the value the op started from.
    // Only where ordersPuppet holds: a world or both-class script changes the shared base on
    // the peer, and with the class table off nothing is noted.
    void noteScriptDisposition(const MWWorld::Ptr& ptr, const char* op, int value, int before)
    {
        if (!MWMP::isClient() || !MWMP::notesEffectOn(ptr)
            || (!MWMP::ordersPuppet(ptr) && !MWMP::lineSwaysAnother(ptr)))
            return;
        MWMP::ScriptNote note = MWMP::effectNote("disposition", ptr);
        note.mRecordId = op;
        note.mValue = static_cast<float>(value);
        note.mLevel = before;
        MWMP::recordScriptNote(std::move(note));
    }

    template <class T>
    void updateBaseRecord(MWWorld::Ptr& ptr)
    {
        const auto& store = *MWBase::Environment::get().getESMStore();
        const T* base = store.get<T>().find(ptr.getCellRef().getRefId());
        ptr.get<T>()->mBase = base;
    }
}

namespace MWScript
{
    namespace Stats
    {
        template <class R>
        class OpGetLevel : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Integer value = -1;
                if (ptr.getClass().isActor())
                    value = ptr.getClass().getCreatureStats(ptr).getLevel();

                runtime.push(value);
            }
        };

        template <class R>
        class OpSetLevel : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Integer value = runtime[0].mInteger;
                runtime.pop();

                if (ptr.getClass().isActor())
                    ptr.getClass().getCreatureStats(ptr).setLevel(value);
            }
        };

        template <class R>
        class OpGetAttribute : public Interpreter::Opcode0
        {
            ESM::RefId mIndex;

        public:
            OpGetAttribute(ESM::RefId index)
                : mIndex(index)
            {
            }

            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Float value = 0.f;
                if (ptr.getClass().isActor())
                    value = ptr.getClass().getCreatureStats(ptr).getAttribute(mIndex).getModified();

                runtime.push(value);
            }
        };

        template <class R>
        class OpSetAttribute : public Interpreter::Opcode0
        {
            ESM::RefId mIndex;

        public:
            OpSetAttribute(ESM::RefId index)
                : mIndex(index)
            {
            }

            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Float value = runtime[0].mFloat;
                runtime.pop();

                if (!ptr.getClass().isActor())
                    return;

                MWMechanics::AttributeValue attribute = ptr.getClass().getCreatureStats(ptr).getAttribute(mIndex);
                attribute.setBase(value, true);
                ptr.getClass().getCreatureStats(ptr).setAttribute(mIndex, attribute);
                orderBaseStat(ptr, "set", mIndex, value);
            }
        };

        template <class R>
        class OpModAttribute : public Interpreter::Opcode0
        {
            ESM::RefId mIndex;

        public:
            OpModAttribute(ESM::RefId index)
                : mIndex(index)
            {
            }

            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Float value = runtime[0].mFloat;
                runtime.pop();

                if (!ptr.getClass().isActor())
                    return;

                MWMechanics::AttributeValue attribute = ptr.getClass().getCreatureStats(ptr).getAttribute(mIndex);
                modStat(attribute, value);
                ptr.getClass().getCreatureStats(ptr).setAttribute(mIndex, attribute);
                orderBaseStat(ptr, "mod", mIndex, value);
            }
        };

        template <class R>
        class OpGetDynamic : public Interpreter::Opcode0
        {
            int mIndex;

        public:
            OpGetDynamic(int index)
                : mIndex(index)
            {
            }

            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);
                Interpreter::Type_Float value = 0.f;

                if (mIndex == 0 && ptr.getClass().hasItemHealth(ptr))
                {
                    // health is a special case
                    value = static_cast<Interpreter::Type_Float>(ptr.getClass().getItemMaxHealth(ptr));
                }
                else if (ptr.getClass().isActor())
                {
                    value = ptr.getClass().getCreatureStats(ptr).getDynamic(mIndex).getCurrent();
                    // Finding 2682: Thirsk's people stand twice, in the hall and before it, and each asks whether the other lives.
                    if (mIndex == 0 && MWMP::isClient() && ptr.isInCell() && ptr.getCellRef().getRefNum().hasContentFile()
                        && !MWBase::Environment::get().getWorldScene()->isCellActive(*ptr.getCell()))
                        value = MWMP::farHealth(value,
                            ptr.getClass().getCreatureStats(ptr).getDynamic(mIndex).getModified(false),
                            MWBase::Environment::get().getMechanicsManager()->countDeaths(ptr.getCellRef().getRefId()));
                    // GetMagicka shouldn't return negative values
                    if (mIndex == 1 && value < 0)
                        value = 0;
                }
                runtime.push(value);
            }
        };

        template <class R>
        class OpSetDynamic : public Interpreter::Opcode0
        {
            int mIndex;

        public:
            OpSetDynamic(int index)
                : mIndex(index)
            {
            }

            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Float value = runtime[0].mFloat;
                runtime.pop();

                if (!ptr.getClass().isActor())
                    return;

                MWMechanics::DynamicStat<float> stat(ptr.getClass().getCreatureStats(ptr).getDynamic(mIndex));
                const bool wasAlive = stat.getCurrent() > 0.f;
                if (orderDynamic(ptr, mIndex, "set", value, mIndex == 0 && value <= 0.f)) // OT3-291
                    return;
                // OT3-622: SetHealth 0 on the player kills through the avatar. A non-lethal Set
                // moves the base too and is claimed as one (identity.lua, the base step).
                if (mIndex == 0 && value <= 0.f && withholdSelfLoss(ptr, mIndex, stat.getCurrent(), value))
                    return;

                stat.setBase(value);
                stat.setCurrent(stat.getModified(false), true, true);

                ptr.getClass().getCreatureStats(ptr).setDynamic(mIndex, stat);
                noteScriptKill(ptr, mIndex, wasAlive);
            }
        };

        template <class R>
        class OpModDynamic : public Interpreter::Opcode0
        {
            int mIndex;

        public:
            OpModDynamic(int index)
                : mIndex(index)
            {
            }

            void execute(Interpreter::Runtime& runtime) override
            {
                int peek = R::implicit ? 0 : runtime[0].mInteger;

                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Float diff = runtime[0].mFloat;
                runtime.pop();

                if (!ptr.getClass().isActor())
                    return;

                // workaround broken endgame scripts that kill dagoth ur
                if (!R::implicit && ptr.getCellRef().getRefId() == "dagoth_ur_1")
                {
                    runtime.push(peek);

                    if (R()(runtime, false, true).isEmpty())
                    {
                        Log(Debug::Warning) << "Warning: Compensating for broken script in Morrowind.esm by "
                                            << "ignoring remote access to dagoth_ur_1";

                        return;
                    }
                }

                MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);

                MWMechanics::DynamicStat<float> stat = stats.getDynamic(mIndex);

                float current = stat.getCurrent();
                if (orderDynamic(ptr, mIndex, "mod", diff, mIndex == 0 && current + diff <= 0.f)) // OT3-291
                    return;
                // OT3-622: a lethal ModHealth on the player kills through the avatar (as SetHealth 0).
                if (mIndex == 0 && current + diff <= 0.f && withholdSelfLoss(ptr, mIndex, current, current + diff))
                    return;
                float base = diff + stat.getBase();
                if (mIndex != 2)
                    base = std::max(base, 0.f);
                stat.setBase(base);
                stat.setCurrent(diff + current, true, true);

                stats.setDynamic(mIndex, stat);
                noteScriptKill(ptr, mIndex, current > 0.f);
            }
        };

        template <class R>
        class OpModCurrentDynamic : public Interpreter::Opcode0
        {
            int mIndex;

        public:
            OpModCurrentDynamic(int index)
                : mIndex(index)
            {
            }

            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Float diff = runtime[0].mFloat;
                runtime.pop();

                if (!ptr.getClass().isActor())
                    return;

                MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);

                Interpreter::Type_Float current = stats.getDynamic(mIndex).getCurrent();
                if (orderDynamic(ptr, mIndex, "modcurrent", diff, mIndex == 0 && current + diff <= 0.f)) // OT3-291
                    return;
                if (withholdSelfLoss(ptr, mIndex, current, current + diff)) // OT3-622
                    return;

                MWMechanics::DynamicStat<float> stat(ptr.getClass().getCreatureStats(ptr).getDynamic(mIndex));

                bool allowDecreaseBelowZero = false;
                if (mIndex == 2) // Fatigue-specific logic
                {
                    // For fatigue, a negative current value is allowed and means the actor will be knocked down
                    allowDecreaseBelowZero = true;
                    // Knock down the actor immediately if a non-positive new value is the case
                    if (diff + current <= 0.f)
                        ptr.getClass().getCreatureStats(ptr).setKnockedDown(true);
                }
                stat.setCurrent(diff + current, allowDecreaseBelowZero);

                ptr.getClass().getCreatureStats(ptr).setDynamic(mIndex, stat);
                noteScriptKill(ptr, mIndex, current > 0.f);
            }
        };

        template <class R>
        class OpGetDynamicGetRatio : public Interpreter::Opcode0
        {
            int mIndex;

        public:
            OpGetDynamicGetRatio(int index)
                : mIndex(index)
            {
            }

            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                if (!ptr.getClass().isActor())
                {
                    runtime.push(0.f);
                    return;
                }

                const MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);

                runtime.push(stats.getDynamic(mIndex).getRatio(false));
            }
        };

        template <class R>
        class OpGetSkill : public Interpreter::Opcode0
        {
            ESM::RefId mId;

        public:
            OpGetSkill(ESM::RefId id)
                : mId(id)
            {
            }

            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                if (!ptr.getClass().isActor())
                {
                    runtime.push(0.f);
                    return;
                }

                Interpreter::Type_Float value = ptr.getClass().getSkill(ptr, mId);

                runtime.push(value);
            }
        };

        template <class R>
        class OpSetSkill : public Interpreter::Opcode0
        {
            ESM::RefId mId;

        public:
            OpSetSkill(ESM::RefId id)
                : mId(id)
            {
            }

            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Float value = runtime[0].mFloat;
                runtime.pop();

                if (!ptr.getClass().isNpc())
                    return;

                MWMechanics::NpcStats& stats = ptr.getClass().getNpcStats(ptr);

                stats.getSkill(mId).setBase(value, true);
                orderBaseStat(ptr, "set", mId, value);
            }
        };

        template <class R>
        class OpModSkill : public Interpreter::Opcode0
        {
            ESM::RefId mId;

        public:
            OpModSkill(ESM::RefId id)
                : mId(id)
            {
            }

            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Float value = runtime[0].mFloat;
                runtime.pop();

                if (!ptr.getClass().isNpc())
                    return;

                MWMechanics::SkillValue& skill = ptr.getClass().getNpcStats(ptr).getSkill(mId);
                modStat(skill, value);
                orderBaseStat(ptr, "mod", mId, value);
            }
        };

        class OpGetPCCrimeLevel : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWBase::World* world = MWBase::Environment::get().getWorld();
                MWWorld::Ptr player = world->getPlayerPtr();
                runtime.push(static_cast<Interpreter::Type_Float>(player.getClass().getNpcStats(player).getBounty()));
            }
        };

        class OpSetPCCrimeLevel : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWBase::World* world = MWBase::Environment::get().getWorld();
                MWWorld::Ptr player = world->getPlayerPtr();

                int bounty = static_cast<int>(runtime[0].mFloat);
                runtime.pop();
                player.getClass().getNpcStats(player).setBounty(bounty);

                if (bounty == 0)
                    MWBase::Environment::get().getWorld()->getPlayer().recordCrimeId();
            }
        };

        class OpModPCCrimeLevel : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWBase::World* world = MWBase::Environment::get().getWorld();
                MWWorld::Ptr player = world->getPlayerPtr();
                int bounty = std::max(
                    0, static_cast<int>(runtime[0].mFloat) + player.getClass().getNpcStats(player).getBounty());
                player.getClass().getNpcStats(player).setBounty(bounty);
                runtime.pop();
                if (bounty == 0)
                    MWBase::Environment::get().getWorld()->getPlayer().recordCrimeId();
            }
        };

        template <class R>
        class OpAddSpell : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                ESM::RefId id = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                runtime.pop();

                if (!ptr.getClass().isActor())
                    return;

                const ESM::Spell* spell = MWBase::Environment::get().getESMStore()->get<ESM::Spell>().find(id);

                noteSpellOrder(ptr, id, true); // OT3-291
                MWMechanics::CreatureStats& creatureStats = ptr.getClass().getCreatureStats(ptr);
                creatureStats.getSpells().add(spell);
                ESM::Spell::SpellType type = static_cast<ESM::Spell::SpellType>(spell->mData.mType);
                if (type != ESM::Spell::ST_Spell && type != ESM::Spell::ST_Power)
                {
                    // Add spell effect to *this actor's* queue immediately
                    creatureStats.getActiveSpells().addSpell(spell, ptr);
                    // Apply looping particles immediately for constant effects
                    MWBase::Environment::get().getWorld()->applyLoopingParticles(ptr);
                }
            }
        };

        template <class R>
        class OpRemoveSpell : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                ESM::RefId id = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                runtime.pop();

                if (!ptr.getClass().isActor())
                    return;

                MWMechanics::CreatureStats& creatureStats = ptr.getClass().getCreatureStats(ptr);
                const ESM::Spell* spell = MWBase::Environment::get().getESMStore()->get<ESM::Spell>().find(id);
                noteSpellOrder(ptr, id, false); // OT3-291
                creatureStats.getSpells().remove(spell);
                if (spell->mData.mType == ESM::Spell::ST_Ability || spell->mData.mType == ESM::Spell::ST_Blight
                    || spell->mData.mType == ESM::Spell::ST_Curse || spell->mData.mType == ESM::Spell::ST_Disease)
                    creatureStats.getActiveSpells().removeEffectsBySourceSpellId(ptr, id);

                MWBase::WindowManager* wm = MWBase::Environment::get().getWindowManager();

                if (ptr == MWMechanics::getPlayer() && id == wm->getSelectedSpell())
                {
                    wm->unsetSelectedSpell();
                }
            }
        };

        template <class R>
        class OpRemoveSpellEffects : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                ESM::RefId spellid = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                runtime.pop();

                if (ptr.getClass().isActor())
                    ptr.getClass().getCreatureStats(ptr).getActiveSpells().removeEffectsBySourceSpellId(ptr, spellid);
            }
        };

        template <class R>
        class OpRemoveEffects : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Integer effectId = runtime[0].mInteger;
                runtime.pop();

                if (ptr.getClass().isActor())
                    ptr.getClass().getCreatureStats(ptr).getActiveSpells().purgeEffect(
                        ptr, ESM::MagicEffect::indexToRefId(static_cast<int>(effectId)));
            }
        };

        template <class R>
        class OpGetSpell : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {

                MWWorld::Ptr ptr = R()(runtime);

                ESM::RefId id = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                runtime.pop();

                Interpreter::Type_Integer value = 0;

                if (ptr.getClass().isActor() && ptr.getClass().getCreatureStats(ptr).getSpells().hasSpell(id))
                    value = 1;

                runtime.push(value);
            }
        };

        template <class R>
        class OpPCJoinFaction : public Interpreter::Opcode1
        {
        public:
            void execute(Interpreter::Runtime& runtime, unsigned int arg0) override
            {
                MWWorld::ConstPtr actor = R()(runtime, false);

                ESM::RefId factionID;

                if (arg0 == 0)
                {
                    factionID = getDialogueActorFaction(actor);
                }
                else
                {
                    factionID = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                    runtime.pop();
                }
                // Make sure this faction exists
                MWBase::Environment::get().getESMStore()->get<ESM::Faction>().find(factionID);

                if (!factionID.empty())
                {
                    MWWorld::Ptr player = MWMechanics::getPlayer();
                    player.getClass().getNpcStats(player).joinFaction(factionID);
                }
            }
        };

        template <class R>
        class OpPCRaiseRank : public Interpreter::Opcode1
        {
        public:
            void execute(Interpreter::Runtime& runtime, unsigned int arg0) override
            {
                MWWorld::ConstPtr actor = R()(runtime, false);

                ESM::RefId factionID;

                if (arg0 == 0)
                {
                    factionID = getDialogueActorFaction(actor);
                }
                else
                {
                    factionID = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                    runtime.pop();
                }
                // Make sure this faction exists
                MWBase::Environment::get().getESMStore()->get<ESM::Faction>().find(factionID);

                if (!factionID.empty())
                {
                    MWWorld::Ptr player = MWMechanics::getPlayer();
                    if (!player.getClass().getNpcStats(player).isInFaction(factionID))
                    {
                        player.getClass().getNpcStats(player).joinFaction(factionID);
                    }
                    else
                    {
                        int currentRank = player.getClass().getNpcStats(player).getFactionRank(factionID);
                        player.getClass().getNpcStats(player).setFactionRank(factionID, currentRank + 1);
                    }
                }
            }
        };

        template <class R>
        class OpPCLowerRank : public Interpreter::Opcode1
        {
        public:
            void execute(Interpreter::Runtime& runtime, unsigned int arg0) override
            {
                MWWorld::ConstPtr actor = R()(runtime, false);

                ESM::RefId factionID;

                if (arg0 == 0)
                {
                    factionID = getDialogueActorFaction(actor);
                }
                else
                {
                    factionID = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                    runtime.pop();
                }
                // Make sure this faction exists
                MWBase::Environment::get().getESMStore()->get<ESM::Faction>().find(factionID);

                if (!factionID.empty())
                {
                    MWWorld::Ptr player = MWMechanics::getPlayer();
                    int currentRank = player.getClass().getNpcStats(player).getFactionRank(factionID);
                    player.getClass().getNpcStats(player).setFactionRank(factionID, currentRank - 1);
                }
            }
        };

        template <class R>
        class OpGetPCRank : public Interpreter::Opcode1
        {
        public:
            void execute(Interpreter::Runtime& runtime, unsigned int arg0) override
            {
                MWWorld::ConstPtr ptr = R()(runtime, false);

                ESM::RefId factionID;
                if (arg0 > 0)
                {
                    factionID = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                    runtime.pop();
                }
                else
                {
                    factionID = ptr.getClass().getPrimaryFaction(ptr);
                }
                // Make sure this faction exists
                MWBase::Environment::get().getESMStore()->get<ESM::Faction>().find(factionID);

                if (!factionID.empty())
                {
                    MWWorld::Ptr player = MWMechanics::getPlayer();
                    runtime.push(player.getClass().getNpcStats(player).getFactionRank(factionID));
                }
                else
                {
                    runtime.push(-1);
                }
            }
        };

        template <class R>
        class OpModDisposition : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Integer value = runtime[0].mInteger;
                runtime.pop();

                if (ptr.getClass().isNpc())
                {
                    const int before = ptr.getClass().getNpcStats(ptr).getBaseDisposition();
                    ptr.getClass().getNpcStats(ptr).setBaseDisposition(before + value);
                    noteScriptDisposition(ptr, "mod", value, before); // OT3-451
                }

                // else: must not throw exception (used by an Almalexia dialogue script)
            }
        };

        template <class R>
        class OpSetDisposition : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Integer value = runtime[0].mInteger;
                runtime.pop();

                if (ptr.getClass().isNpc())
                {
                    const int before = ptr.getClass().getNpcStats(ptr).getBaseDisposition();
                    ptr.getClass().getNpcStats(ptr).setBaseDisposition(value);
                    noteScriptDisposition(ptr, "set", value, before); // OT3-451
                }
            }
        };

        template <class R>
        class OpGetDisposition : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                if (!ptr.getClass().isNpc())
                    runtime.push(0);
                else
                    runtime.push(MWBase::Environment::get().getMechanicsManager()->getDerivedDisposition(ptr));
            }
        };

        class OpGetDeadCount : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                ESM::RefId id = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                runtime[0].mInteger = MWBase::Environment::get().getMechanicsManager()->countDeaths(id);
            }
        };

        template <class R>
        class OpGetPCFacRep : public Interpreter::Opcode1
        {
        public:
            void execute(Interpreter::Runtime& runtime, unsigned int arg0) override
            {
                MWWorld::ConstPtr ptr = R()(runtime, false);

                ESM::RefId factionId;

                if (arg0 == 1)
                {
                    factionId = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                    runtime.pop();
                }
                else
                {
                    factionId = getDialogueActorFaction(ptr);
                }

                if (factionId.empty())
                    throw std::runtime_error("failed to determine faction");

                MWWorld::Ptr player = MWMechanics::getPlayer();
                runtime.push(player.getClass().getNpcStats(player).getFactionReputation(factionId));
            }
        };

        template <class R>
        class OpSetPCFacRep : public Interpreter::Opcode1
        {
        public:
            void execute(Interpreter::Runtime& runtime, unsigned int arg0) override
            {
                MWWorld::ConstPtr ptr = R()(runtime, false);

                Interpreter::Type_Integer value = runtime[0].mInteger;
                runtime.pop();

                ESM::RefId factionId;

                if (arg0 == 1)
                {
                    factionId = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                    runtime.pop();
                }
                else
                {
                    factionId = getDialogueActorFaction(ptr);
                }

                if (factionId.empty())
                    throw std::runtime_error("failed to determine faction");

                MWWorld::Ptr player = MWMechanics::getPlayer();
                player.getClass().getNpcStats(player).setFactionReputation(factionId, value);
            }
        };

        template <class R>
        class OpModPCFacRep : public Interpreter::Opcode1
        {
        public:
            void execute(Interpreter::Runtime& runtime, unsigned int arg0) override
            {
                MWWorld::ConstPtr ptr = R()(runtime, false);

                Interpreter::Type_Integer value = runtime[0].mInteger;
                runtime.pop();

                ESM::RefId factionId;

                if (arg0 == 1)
                {
                    factionId = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                    runtime.pop();
                }
                else
                {
                    factionId = getDialogueActorFaction(ptr);
                }

                if (factionId.empty())
                    throw std::runtime_error("failed to determine faction");

                MWWorld::Ptr player = MWMechanics::getPlayer();
                player.getClass().getNpcStats(player).setFactionReputation(
                    factionId, player.getClass().getNpcStats(player).getFactionReputation(factionId) + value);
            }
        };

        template <class R>
        class OpGetCommonDisease : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                if (ptr.getClass().isActor())
                    runtime.push(ptr.getClass().getCreatureStats(ptr).hasCommonDisease());
                else
                    runtime.push(0);
            }
        };

        template <class R>
        class OpGetBlightDisease : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                if (ptr.getClass().isActor())
                    runtime.push(ptr.getClass().getCreatureStats(ptr).hasBlightDisease());
                else
                    runtime.push(0);
            }
        };

        template <class R>
        class OpGetRace : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::ConstPtr ptr = R()(runtime);

                ESM::RefId race = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                runtime.pop();

                if (ptr.getClass().isNpc())
                {
                    const ESM::RefId& npcRace = ptr.get<ESM::NPC>()->mBase->mRace;

                    runtime.push(race == npcRace);
                }
                else
                {
                    runtime.push(0);
                }
            }
        };

        class OpGetWerewolfKills : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = MWBase::Environment::get().getWorld()->getPlayerPtr();

                runtime.push(ptr.getClass().getNpcStats(ptr).getWerewolfKills());
            }
        };

        template <class R>
        class OpPcExpelled : public Interpreter::Opcode1
        {
        public:
            void execute(Interpreter::Runtime& runtime, unsigned int arg0) override
            {
                MWWorld::ConstPtr ptr = R()(runtime, false);

                ESM::RefId factionID;
                if (arg0 > 0)
                {
                    factionID = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                    runtime.pop();
                }
                else
                {
                    factionID = ptr.getClass().getPrimaryFaction(ptr);
                }
                MWWorld::Ptr player = MWMechanics::getPlayer();
                if (!factionID.empty())
                {
                    runtime.push(player.getClass().getNpcStats(player).getExpelled(factionID));
                }
                else
                {
                    runtime.push(0);
                }
            }
        };

        template <class R>
        class OpPcExpell : public Interpreter::Opcode1
        {
        public:
            void execute(Interpreter::Runtime& runtime, unsigned int arg0) override
            {
                MWWorld::ConstPtr ptr = R()(runtime, false);

                ESM::RefId factionID;
                if (arg0 > 0)
                {
                    factionID = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                    runtime.pop();
                }
                else
                {
                    factionID = ptr.getClass().getPrimaryFaction(ptr);
                }
                MWWorld::Ptr player = MWMechanics::getPlayer();
                if (!factionID.empty())
                {
                    player.getClass().getNpcStats(player).expell(factionID, true);
                }
            }
        };

        template <class R>
        class OpPcClearExpelled : public Interpreter::Opcode1
        {
        public:
            void execute(Interpreter::Runtime& runtime, unsigned int arg0) override
            {
                MWWorld::ConstPtr ptr = R()(runtime, false);

                ESM::RefId factionID;
                if (arg0 > 0)
                {
                    factionID = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
                    runtime.pop();
                }
                else
                {
                    factionID = ptr.getClass().getPrimaryFaction(ptr);
                }
                MWWorld::Ptr player = MWMechanics::getPlayer();
                if (!factionID.empty())
                    player.getClass().getNpcStats(player).clearExpelled(factionID);
            }
        };

        template <class R>
        class OpRaiseRank : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                const ESM::RefId& factionID = ptr.getClass().getPrimaryFaction(ptr);
                if (factionID.empty())
                    return;

                MWWorld::Ptr player = MWMechanics::getPlayer();

                // no-op when executed on the player
                if (ptr == player)
                    return;

                // If we already changed rank for this NPC, modify current rank in the NPC stats.
                // Otherwise take rank from base NPC record, increase it and put it to NPC data.
                int currentRank = ptr.getClass().getNpcStats(ptr).getFactionRank(factionID);
                if (currentRank >= 0)
                    ptr.getClass().getNpcStats(ptr).setFactionRank(factionID, currentRank + 1);
                else
                {
                    int rank = ptr.getClass().getPrimaryFactionRank(ptr);
                    ptr.getClass().getNpcStats(ptr).joinFaction(factionID);
                    ptr.getClass().getNpcStats(ptr).setFactionRank(factionID, rank + 1);
                }
            }
        };

        template <class R>
        class OpLowerRank : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                const ESM::RefId& factionID = ptr.getClass().getPrimaryFaction(ptr);
                if (factionID.empty())
                    return;

                MWWorld::Ptr player = MWMechanics::getPlayer();

                // no-op when executed on the player
                if (ptr == player)
                    return;

                // If we already changed rank for this NPC, modify current rank in the NPC stats.
                // Otherwise take rank from base NPC record, decrease it and put it to NPC data.
                int currentRank = ptr.getClass().getNpcStats(ptr).getFactionRank(factionID);
                if (currentRank == 0)
                    return;
                else if (currentRank > 0)
                    ptr.getClass().getNpcStats(ptr).setFactionRank(factionID, currentRank - 1);
                else
                {
                    int rank = ptr.getClass().getPrimaryFactionRank(ptr);
                    ptr.getClass().getNpcStats(ptr).joinFaction(factionID);
                    ptr.getClass().getNpcStats(ptr).setFactionRank(factionID, std::max(0, rank - 1));
                }
            }
        };

        template <class R>
        class OpOnDeath : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Integer value = 0;
                if (ptr.getClass().isActor())
                {
                    auto& stats = ptr.getClass().getCreatureStats(ptr);
                    value = stats.hasDied();

                    // s214 diagnostics: with a grant stored on this ref, the first read and the
                    // first read on a dead body are logged once each (any script class).
                    const ESM::RefNum traceRef = ptr.isInCell() ? ptr.getCellRef().getRefNum() : ESM::RefNum{};
                    const bool hadDied = stats.hasDied();
                    const bool wasDead = stats.isDead();
                    const bool traceFirst = traceRef.isSet() && MWMP::onDeathTraceOnce(traceRef, 4);
                    const bool traceDead
                        = traceRef.isSet() && (hadDied || wasDead) && MWMP::onDeathTraceOnce(traceRef, 8);
                    const Interpreter::Type_Integer before = value;

                    // OT3-292: on a client, a CLIENT-class script's OnDeath is the server's
                    // credit (ActorOnDeath -> grantOnDeath), not this engine's death animation,
                    // which every client that sees the puppet die plays. Consumed once the actor
                    // is dead here; until then (or with no grant) it reads 0.
                    const ESM::RefId& script = ptr.getClass().getScript(ptr);
                    const MWMP::ScriptClass cls
                        = script.empty() ? MWMP::ScriptClass::Unclassified : MWMP::scriptClassOf(script.getRefIdString());
                    if (MWMP::isClient())
                    {
                        if (!script.empty() && cls == MWMP::ScriptClass::Client)
                        {
                            const bool dead = value || stats.isDead();
                            value = dead && MWMP::takeOnDeathGrant(ptr.getCellRef().getRefNum());
                            if (dead)
                                stats.clearHasDied();
                            // s214: the grant reached the script (paired with "[mp] OnDeath granted").
                            if (value)
                                Log(Debug::Info) << "[mp] OnDeath taken: " << ptr.getCellRef().getRefId()
                                                 << " script " << script;
                        }
                        // OT3-616: a death this client only replayed from the cell's record (it
                        // arrived at a corpse, or relogged beside one) is not a death it saw:
                        // OnDeath reads 0 and the died flag the replay's animation set is dropped.
                        else if ((value || stats.isDead()) && MWMP::onDeathMuted(ptr.getCellRef().getRefNum()))
                        {
                            stats.clearHasDied();
                            value = 0;
                        }
                    }
                    if (traceFirst || traceDead)
                        Log(Debug::Info) << "[mp] OnDeath trace: " << (traceDead ? "dead read" : "first read") << ": "
                                         << traceRef.toString() << " script " << script
                                         << " class=" << static_cast<int>(cls) << " isClient=" << MWMP::isClient()
                                         << " value=" << before << "->" << value << " hasDied=" << hadDied
                                         << " isDead=" << wasDead;

                    if (value)
                    {
                        stats.clearHasDied();
                        // OT3-283: the avatar that killed it is the causer for the rest of the run.
                        MWMP::consumeRefCause(ptr.getCellRef().getRefNum(), MWMP::CauseTrigger::Death);
                    }
                }

                runtime.push(value);
            }
        };

        template <class R>
        class OpOnMurder : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Integer value = 0;
                if (ptr.getClass().isActor())
                {
                    auto& stats = ptr.getClass().getCreatureStats(ptr);
                    value = stats.hasBeenMurdered();

                    // OT3-451: a murder happens on the peer, so a client's copy never has the
                    // flag; the murderer's client holds the server's grant (ActorOnMurder ->
                    // grantOnMurder) instead. A bystander's client has none and reads 0.
                    if (!value && MWMP::isClient() && ptr.isInCell())
                    {
                        value = MWMP::takeOnMurderGrant(ptr.getCellRef().getRefNum());
                        if (value)
                            Log(Debug::Info) << "[mp] OnMurder taken: " << ptr.getCellRef().getRefId();
                    }

                    if (value)
                    {
                        stats.clearHasBeenMurdered();
                        MWMP::consumeRefCause(ptr.getCellRef().getRefNum(), MWMP::CauseTrigger::Death); // OT3-283
                    }
                }

                runtime.push(value);
            }
        };

        template <class R>
        class OpOnKnockout : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                Interpreter::Type_Integer value = 0;
                if (ptr.getClass().isActor())
                {
                    value = ptr.getClass().getCreatureStats(ptr).getKnockedDownOneFrame();

                    // OT3-451: on a client, a CLIENT-class script's OnKnockout is the server's
                    // grant (ActorOnKnockout -> grantOnKnockout) to those who fought it, not
                    // this puppet's knockdown, which every client that watches plays (a
                    // bystander at the same duel stage advanced too).
                    if (MWMP::isClient() && ptr.isInCell())
                    {
                        const ESM::RefId& script = ptr.getClass().getScript(ptr);
                        if (!script.empty()
                            && MWMP::scriptClassOf(script.getRefIdString()) == MWMP::ScriptClass::Client)
                        {
                            value = MWMP::takeOnKnockoutGrant(ptr.getCellRef().getRefNum());
                            if (value)
                                Log(Debug::Info) << "[mp] OnKnockout taken: " << ptr.getCellRef().getRefId();
                        }
                    }
                }

                runtime.push(value);
            }
        };

        template <class R>
        class OpIsWerewolf : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);
                if (ptr.getClass().isNpc())
                    runtime.push(ptr.getClass().getNpcStats(ptr).isWerewolf());
                else
                    runtime.push(0);
            }
        };

        template <class R, bool set>
        class OpSetWerewolf : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);
                if (!ptr.getClass().isNpc())
                    return;
                // OT3-1652 (finding 176): still applied here (the puppet's look, the script's own
                // IsWerewolf), and ORDERED to the holder when this is a client-class script on a
                // puppet (wildwereScript, skaalwere1-6Script, werebearhuntScript,
                // heartfanghuntScript): the sim peer's actor is the one that fights, and as a man
                // its unarmed blows drained fatigue only. Every frame's call coalesces into one
                // pending note; objects.lua and the server drop the repeats.
                noteWerewolfOrder(ptr, set);
                MWBase::Environment::get().getMechanicsManager()->setWerewolf(ptr, set);
            }
        };

        template <class R>
        class OpSetWerewolfAcrobatics : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);
                if (ptr.getClass().isNpc())
                    MWBase::Environment::get().getMechanicsManager()->applyWerewolfAcrobatics(ptr);
            }
        };

        template <class R>
        class OpResurrect : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                if (!ptr.getClass().isActor())
                    return;

                if (ptr == MWMechanics::getPlayer())
                {
                    MWBase::Environment::get().getMechanicsManager()->resurrect(ptr);
                    if (MWBase::Environment::get().getStateManager()->getState() == MWBase::StateManager::State_Ended)
                        MWBase::Environment::get().getStateManager()->resumeGame();
                }
                else if (ptr.getClass().getCreatureStats(ptr).isDead())
                {
                    // OT3-291: the holder resurrects its actor (its revive reaches every client
                    // as ActorRevive); a client-class script does not revive the puppet itself.
                    if (MWMP::notesEffectOn(ptr) && MWMP::ordersPuppet(ptr))
                    {
                        MWMP::ScriptNote note = MWMP::effectNote("resurrect", ptr);
                        note.mOrder = true;
                        MWMP::recordScriptNote(std::move(note));
                        return;
                    }
                    bool wasEnabled = ptr.getRefData().isEnabled();
                    MWBase::Environment::get().getWorld()->undeleteObject(ptr);
                    auto windowManager = MWBase::Environment::get().getWindowManager();
                    bool wasOpen = windowManager->containsMode(MWGui::GM_Container);
                    windowManager->onDeleteCustomData(ptr);
                    // HACK: disable/enable object to re-add it to the scene properly (need a new Animation).
                    MWBase::Environment::get().getWorld()->disable(ptr);
                    // The actor's base record may have changed after this specific reference was created.
                    // So we need to update to the current version
                    if (ptr.getClass().isNpc())
                        updateBaseRecord<ESM::NPC>(ptr);
                    else
                        updateBaseRecord<ESM::Creature>(ptr);
                    if (wasOpen && !windowManager->containsMode(MWGui::GM_Container))
                    {
                        // Reopen the loot GUI if it was closed because we resurrected the actor we were looting
                        MWBase::Environment::get().getMechanicsManager()->resurrect(ptr);
                        windowManager->forceLootMode(ptr);
                    }
                    else
                    {
                        MWBase::Environment::get().getWorld()->removeContainerScripts(ptr);
                        // resets runtime state such as inventory, stats and AI. does not reset position in the world
                        ptr.getRefData().setCustomData(nullptr);
                    }
                    if (wasEnabled)
                        MWBase::Environment::get().getWorld()->enable(ptr);
                }
            }
        };

        template <class R>
        class OpGetStat : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                // dummy
                runtime.pop();
                runtime.push(0);
            }
        };

        template <class R>
        class OpGetMagicEffect : public Interpreter::Opcode0
        {
            ESM::RefId mPositiveEffect;
            ESM::RefId mNegativeEffect;

        public:
            OpGetMagicEffect(ESM::RefId positiveEffect, ESM::RefId negativeEffect)
                : mPositiveEffect(positiveEffect)
                , mNegativeEffect(negativeEffect)
            {
            }

            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                if (!ptr.getClass().isActor())
                {
                    runtime.push(0);
                    return;
                }

                const MWMechanics::MagicEffects& effects = ptr.getClass().getCreatureStats(ptr).getMagicEffects();
                float currentValue = 0.f;
                if (!mPositiveEffect.empty())
                    currentValue += effects.getOrDefault(mPositiveEffect).getMagnitude();
                if (!mNegativeEffect.empty())
                    currentValue -= effects.getOrDefault(mNegativeEffect).getMagnitude();

                // GetResist* should take in account elemental shields
                if (mPositiveEffect == ESM::MagicEffect::ResistFire)
                    currentValue += effects.getOrDefault(ESM::MagicEffect::FireShield).getMagnitude();
                if (mPositiveEffect == ESM::MagicEffect::ResistShock)
                    currentValue += effects.getOrDefault(ESM::MagicEffect::LightningShield).getMagnitude();
                if (mPositiveEffect == ESM::MagicEffect::ResistFrost)
                    currentValue += effects.getOrDefault(ESM::MagicEffect::FrostShield).getMagnitude();

                int ret = static_cast<int>(currentValue);
                runtime.push(ret);
            }
        };

        template <class R>
        class OpSetMagicEffect : public Interpreter::Opcode0
        {
            ESM::RefId mPositiveEffect;
            ESM::RefId mNegativeEffect;

        public:
            OpSetMagicEffect(ESM::RefId positiveEffect, ESM::RefId negativeEffect)
                : mPositiveEffect(positiveEffect)
                , mNegativeEffect(negativeEffect)
            {
            }

            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                int arg = runtime[0].mInteger;
                runtime.pop();

                if (!ptr.getClass().isActor())
                    return;

                MWMechanics::MagicEffects& effects = ptr.getClass().getCreatureStats(ptr).getMagicEffects();
                float currentValue = 0.f;
                if (!mPositiveEffect.empty())
                    currentValue += effects.getOrDefault(mPositiveEffect).getMagnitude();
                if (!mNegativeEffect.empty())
                    currentValue -= effects.getOrDefault(mNegativeEffect).getMagnitude();

                // SetResist* should take in account elemental shields
                if (mPositiveEffect == ESM::MagicEffect::ResistFire)
                    currentValue += effects.getOrDefault(ESM::MagicEffect::FireShield).getMagnitude();
                if (mPositiveEffect == ESM::MagicEffect::ResistShock)
                    currentValue += effects.getOrDefault(ESM::MagicEffect::LightningShield).getMagnitude();
                if (mPositiveEffect == ESM::MagicEffect::ResistFrost)
                    currentValue += effects.getOrDefault(ESM::MagicEffect::FrostShield).getMagnitude();

                arg -= static_cast<int>(currentValue);

                if (!mPositiveEffect.empty())
                    effects.modifyBase(mPositiveEffect, arg);
                else
                    effects.modifyBase(mNegativeEffect, -arg);
            }
        };

        template <class R>
        class OpModMagicEffect : public Interpreter::Opcode0
        {
            ESM::RefId mPositiveEffect;
            ESM::RefId mNegativeEffect;

        public:
            OpModMagicEffect(ESM::RefId positiveEffect, ESM::RefId negativeEffect)
                : mPositiveEffect(positiveEffect)
                , mNegativeEffect(negativeEffect)
            {
            }

            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr ptr = R()(runtime);

                int arg = runtime[0].mInteger;
                runtime.pop();

                if (!ptr.getClass().isActor())
                    return;

                orderResist(ptr, mPositiveEffect, arg);
                MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);
                if (!mPositiveEffect.empty())
                    stats.getMagicEffects().modifyBase(mPositiveEffect, arg);
                else
                    stats.getMagicEffects().modifyBase(mNegativeEffect, -arg);
            }
        };

        class OpGetPCVisionBonus : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                MWWorld::Ptr player = MWMechanics::getPlayer();
                MWMechanics::EffectParam nightEye
                    = player.getClass().getCreatureStats(player).getMagicEffects().getOrDefault(
                        ESM::MagicEffect::NightEye);
                runtime.push(std::clamp(nightEye.getMagnitude() / 100.f, 0.f, 1.f));
            }
        };

        class OpSetPCVisionBonus : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                float arg = runtime[0].mFloat;
                runtime.pop();
                MWWorld::Ptr player = MWMechanics::getPlayer();
                auto& effects = player.getClass().getCreatureStats(player).getMagicEffects();
                float delta = std::clamp(arg * 100.f, 0.f, 100.f)
                    - effects.getOrDefault(ESM::MagicEffect::NightEye).getMagnitude();
                effects.modifyBase(MWMechanics::EffectKey(ESM::MagicEffect::NightEye), static_cast<int>(delta));
            }
        };

        class OpModPCVisionBonus : public Interpreter::Opcode0
        {
        public:
            void execute(Interpreter::Runtime& runtime) override
            {
                float arg = runtime[0].mFloat;
                runtime.pop();
                MWWorld::Ptr player = MWMechanics::getPlayer();
                auto& effects = player.getClass().getCreatureStats(player).getMagicEffects();
                const MWMechanics::EffectParam nightEye = effects.getOrDefault(ESM::MagicEffect::NightEye);
                float newBase = std::clamp(nightEye.getMagnitude() + arg * 100.f, 0.f, 100.f);
                newBase -= nightEye.getModifier();
                float delta = std::clamp(newBase, 0.f, 100.f) - nightEye.getMagnitude();
                effects.modifyBase(MWMechanics::EffectKey(ESM::MagicEffect::NightEye), static_cast<int>(delta));
            }
        };

        struct MagicEffect
        {
            ESM::RefId mPositiveEffect;
            ESM::RefId mNegativeEffect;
        };

        void installOpcodes(Interpreter::Interpreter& interpreter)
        {
            for (int i = 0; i < Compiler::Stats::numberOfAttributes; ++i)
            {
                ESM::RefId id = ESM::Attribute::indexToRefId(i);
                interpreter.installSegment5<OpGetAttribute<ImplicitRef>>(Compiler::Stats::opcodeGetAttribute + i, id);
                interpreter.installSegment5<OpGetAttribute<ExplicitRef>>(
                    Compiler::Stats::opcodeGetAttributeExplicit + i, id);

                interpreter.installSegment5<OpSetAttribute<ImplicitRef>>(Compiler::Stats::opcodeSetAttribute + i, id);
                interpreter.installSegment5<OpSetAttribute<ExplicitRef>>(
                    Compiler::Stats::opcodeSetAttributeExplicit + i, id);

                interpreter.installSegment5<OpModAttribute<ImplicitRef>>(Compiler::Stats::opcodeModAttribute + i, id);
                interpreter.installSegment5<OpModAttribute<ExplicitRef>>(
                    Compiler::Stats::opcodeModAttributeExplicit + i, id);
            }

            for (int i = 0; i < Compiler::Stats::numberOfDynamics; ++i)
            {
                interpreter.installSegment5<OpGetDynamic<ImplicitRef>>(Compiler::Stats::opcodeGetDynamic + i, i);
                interpreter.installSegment5<OpGetDynamic<ExplicitRef>>(
                    Compiler::Stats::opcodeGetDynamicExplicit + i, i);

                interpreter.installSegment5<OpSetDynamic<ImplicitRef>>(Compiler::Stats::opcodeSetDynamic + i, i);
                interpreter.installSegment5<OpSetDynamic<ExplicitRef>>(
                    Compiler::Stats::opcodeSetDynamicExplicit + i, i);

                interpreter.installSegment5<OpModDynamic<ImplicitRef>>(Compiler::Stats::opcodeModDynamic + i, i);
                interpreter.installSegment5<OpModDynamic<ExplicitRef>>(
                    Compiler::Stats::opcodeModDynamicExplicit + i, i);

                interpreter.installSegment5<OpModCurrentDynamic<ImplicitRef>>(
                    Compiler::Stats::opcodeModCurrentDynamic + i, i);
                interpreter.installSegment5<OpModCurrentDynamic<ExplicitRef>>(
                    Compiler::Stats::opcodeModCurrentDynamicExplicit + i, i);

                interpreter.installSegment5<OpGetDynamicGetRatio<ImplicitRef>>(
                    Compiler::Stats::opcodeGetDynamicGetRatio + i, i);
                interpreter.installSegment5<OpGetDynamicGetRatio<ExplicitRef>>(
                    Compiler::Stats::opcodeGetDynamicGetRatioExplicit + i, i);
            }

            for (int i = 0; i < Compiler::Stats::numberOfSkills; ++i)
            {
                ESM::RefId id = ESM::Skill::indexToRefId(i);
                interpreter.installSegment5<OpGetSkill<ImplicitRef>>(Compiler::Stats::opcodeGetSkill + i, id);
                interpreter.installSegment5<OpGetSkill<ExplicitRef>>(Compiler::Stats::opcodeGetSkillExplicit + i, id);

                interpreter.installSegment5<OpSetSkill<ImplicitRef>>(Compiler::Stats::opcodeSetSkill + i, id);
                interpreter.installSegment5<OpSetSkill<ExplicitRef>>(Compiler::Stats::opcodeSetSkillExplicit + i, id);

                interpreter.installSegment5<OpModSkill<ImplicitRef>>(Compiler::Stats::opcodeModSkill + i, id);
                interpreter.installSegment5<OpModSkill<ExplicitRef>>(Compiler::Stats::opcodeModSkillExplicit + i, id);
            }

            interpreter.installSegment5<OpGetPCCrimeLevel>(Compiler::Stats::opcodeGetPCCrimeLevel);
            interpreter.installSegment5<OpSetPCCrimeLevel>(Compiler::Stats::opcodeSetPCCrimeLevel);
            interpreter.installSegment5<OpModPCCrimeLevel>(Compiler::Stats::opcodeModPCCrimeLevel);

            interpreter.installSegment5<OpAddSpell<ImplicitRef>>(Compiler::Stats::opcodeAddSpell);
            interpreter.installSegment5<OpAddSpell<ExplicitRef>>(Compiler::Stats::opcodeAddSpellExplicit);
            interpreter.installSegment5<OpRemoveSpell<ImplicitRef>>(Compiler::Stats::opcodeRemoveSpell);
            interpreter.installSegment5<OpRemoveSpell<ExplicitRef>>(Compiler::Stats::opcodeRemoveSpellExplicit);
            interpreter.installSegment5<OpRemoveSpellEffects<ImplicitRef>>(Compiler::Stats::opcodeRemoveSpellEffects);
            interpreter.installSegment5<OpRemoveSpellEffects<ExplicitRef>>(
                Compiler::Stats::opcodeRemoveSpellEffectsExplicit);
            interpreter.installSegment5<OpResurrect<ImplicitRef>>(Compiler::Stats::opcodeResurrect);
            interpreter.installSegment5<OpResurrect<ExplicitRef>>(Compiler::Stats::opcodeResurrectExplicit);
            interpreter.installSegment5<OpRemoveEffects<ImplicitRef>>(Compiler::Stats::opcodeRemoveEffects);
            interpreter.installSegment5<OpRemoveEffects<ExplicitRef>>(Compiler::Stats::opcodeRemoveEffectsExplicit);

            interpreter.installSegment5<OpGetSpell<ImplicitRef>>(Compiler::Stats::opcodeGetSpell);
            interpreter.installSegment5<OpGetSpell<ExplicitRef>>(Compiler::Stats::opcodeGetSpellExplicit);

            interpreter.installSegment3<OpPCRaiseRank<ImplicitRef>>(Compiler::Stats::opcodePCRaiseRank);
            interpreter.installSegment3<OpPCLowerRank<ImplicitRef>>(Compiler::Stats::opcodePCLowerRank);
            interpreter.installSegment3<OpPCJoinFaction<ImplicitRef>>(Compiler::Stats::opcodePCJoinFaction);
            interpreter.installSegment3<OpPCRaiseRank<ExplicitRef>>(Compiler::Stats::opcodePCRaiseRankExplicit);
            interpreter.installSegment3<OpPCLowerRank<ExplicitRef>>(Compiler::Stats::opcodePCLowerRankExplicit);
            interpreter.installSegment3<OpPCJoinFaction<ExplicitRef>>(Compiler::Stats::opcodePCJoinFactionExplicit);
            interpreter.installSegment3<OpGetPCRank<ImplicitRef>>(Compiler::Stats::opcodeGetPCRank);
            interpreter.installSegment3<OpGetPCRank<ExplicitRef>>(Compiler::Stats::opcodeGetPCRankExplicit);

            interpreter.installSegment5<OpModDisposition<ImplicitRef>>(Compiler::Stats::opcodeModDisposition);
            interpreter.installSegment5<OpModDisposition<ExplicitRef>>(Compiler::Stats::opcodeModDispositionExplicit);
            interpreter.installSegment5<OpSetDisposition<ImplicitRef>>(Compiler::Stats::opcodeSetDisposition);
            interpreter.installSegment5<OpSetDisposition<ExplicitRef>>(Compiler::Stats::opcodeSetDispositionExplicit);
            interpreter.installSegment5<OpGetDisposition<ImplicitRef>>(Compiler::Stats::opcodeGetDisposition);
            interpreter.installSegment5<OpGetDisposition<ExplicitRef>>(Compiler::Stats::opcodeGetDispositionExplicit);

            interpreter.installSegment5<OpGetLevel<ImplicitRef>>(Compiler::Stats::opcodeGetLevel);
            interpreter.installSegment5<OpGetLevel<ExplicitRef>>(Compiler::Stats::opcodeGetLevelExplicit);
            interpreter.installSegment5<OpSetLevel<ImplicitRef>>(Compiler::Stats::opcodeSetLevel);
            interpreter.installSegment5<OpSetLevel<ExplicitRef>>(Compiler::Stats::opcodeSetLevelExplicit);

            interpreter.installSegment5<OpGetDeadCount>(Compiler::Stats::opcodeGetDeadCount);

            interpreter.installSegment3<OpGetPCFacRep<ImplicitRef>>(Compiler::Stats::opcodeGetPCFacRep);
            interpreter.installSegment3<OpGetPCFacRep<ExplicitRef>>(Compiler::Stats::opcodeGetPCFacRepExplicit);
            interpreter.installSegment3<OpSetPCFacRep<ImplicitRef>>(Compiler::Stats::opcodeSetPCFacRep);
            interpreter.installSegment3<OpSetPCFacRep<ExplicitRef>>(Compiler::Stats::opcodeSetPCFacRepExplicit);
            interpreter.installSegment3<OpModPCFacRep<ImplicitRef>>(Compiler::Stats::opcodeModPCFacRep);
            interpreter.installSegment3<OpModPCFacRep<ExplicitRef>>(Compiler::Stats::opcodeModPCFacRepExplicit);

            interpreter.installSegment5<OpGetCommonDisease<ImplicitRef>>(Compiler::Stats::opcodeGetCommonDisease);
            interpreter.installSegment5<OpGetCommonDisease<ExplicitRef>>(
                Compiler::Stats::opcodeGetCommonDiseaseExplicit);
            interpreter.installSegment5<OpGetBlightDisease<ImplicitRef>>(Compiler::Stats::opcodeGetBlightDisease);
            interpreter.installSegment5<OpGetBlightDisease<ExplicitRef>>(
                Compiler::Stats::opcodeGetBlightDiseaseExplicit);

            interpreter.installSegment5<OpGetRace<ImplicitRef>>(Compiler::Stats::opcodeGetRace);
            interpreter.installSegment5<OpGetRace<ExplicitRef>>(Compiler::Stats::opcodeGetRaceExplicit);
            interpreter.installSegment5<OpGetWerewolfKills>(Compiler::Stats::opcodeGetWerewolfKills);

            interpreter.installSegment3<OpPcExpelled<ImplicitRef>>(Compiler::Stats::opcodePcExpelled);
            interpreter.installSegment3<OpPcExpelled<ExplicitRef>>(Compiler::Stats::opcodePcExpelledExplicit);
            interpreter.installSegment3<OpPcExpell<ImplicitRef>>(Compiler::Stats::opcodePcExpell);
            interpreter.installSegment3<OpPcExpell<ExplicitRef>>(Compiler::Stats::opcodePcExpellExplicit);
            interpreter.installSegment3<OpPcClearExpelled<ImplicitRef>>(Compiler::Stats::opcodePcClearExpelled);
            interpreter.installSegment3<OpPcClearExpelled<ExplicitRef>>(Compiler::Stats::opcodePcClearExpelledExplicit);
            interpreter.installSegment5<OpRaiseRank<ImplicitRef>>(Compiler::Stats::opcodeRaiseRank);
            interpreter.installSegment5<OpRaiseRank<ExplicitRef>>(Compiler::Stats::opcodeRaiseRankExplicit);
            interpreter.installSegment5<OpLowerRank<ImplicitRef>>(Compiler::Stats::opcodeLowerRank);
            interpreter.installSegment5<OpLowerRank<ExplicitRef>>(Compiler::Stats::opcodeLowerRankExplicit);

            interpreter.installSegment5<OpOnDeath<ImplicitRef>>(Compiler::Stats::opcodeOnDeath);
            interpreter.installSegment5<OpOnDeath<ExplicitRef>>(Compiler::Stats::opcodeOnDeathExplicit);
            interpreter.installSegment5<OpOnMurder<ImplicitRef>>(Compiler::Stats::opcodeOnMurder);
            interpreter.installSegment5<OpOnMurder<ExplicitRef>>(Compiler::Stats::opcodeOnMurderExplicit);
            interpreter.installSegment5<OpOnKnockout<ImplicitRef>>(Compiler::Stats::opcodeOnKnockout);
            interpreter.installSegment5<OpOnKnockout<ExplicitRef>>(Compiler::Stats::opcodeOnKnockoutExplicit);

            interpreter.installSegment5<OpIsWerewolf<ImplicitRef>>(Compiler::Stats::opcodeIsWerewolf);
            interpreter.installSegment5<OpIsWerewolf<ExplicitRef>>(Compiler::Stats::opcodeIsWerewolfExplicit);

            interpreter.installSegment5<OpSetWerewolf<ImplicitRef, true>>(Compiler::Stats::opcodeBecomeWerewolf);
            interpreter.installSegment5<OpSetWerewolf<ExplicitRef, true>>(
                Compiler::Stats::opcodeBecomeWerewolfExplicit);
            interpreter.installSegment5<OpSetWerewolf<ImplicitRef, false>>(Compiler::Stats::opcodeUndoWerewolf);
            interpreter.installSegment5<OpSetWerewolf<ExplicitRef, false>>(Compiler::Stats::opcodeUndoWerewolfExplicit);
            interpreter.installSegment5<OpSetWerewolfAcrobatics<ImplicitRef>>(
                Compiler::Stats::opcodeSetWerewolfAcrobatics);
            interpreter.installSegment5<OpSetWerewolfAcrobatics<ExplicitRef>>(
                Compiler::Stats::opcodeSetWerewolfAcrobaticsExplicit);
            interpreter.installSegment5<OpGetStat<ImplicitRef>>(Compiler::Stats::opcodeGetStat);
            interpreter.installSegment5<OpGetStat<ExplicitRef>>(Compiler::Stats::opcodeGetStatExplicit);

            static const MagicEffect sMagicEffects[] = {
                { ESM::MagicEffect::ResistMagicka, ESM::MagicEffect::WeaknessToMagicka },
                { ESM::MagicEffect::ResistFire, ESM::MagicEffect::WeaknessToFire },
                { ESM::MagicEffect::ResistFrost, ESM::MagicEffect::WeaknessToFrost },
                { ESM::MagicEffect::ResistShock, ESM::MagicEffect::WeaknessToShock },
                { ESM::MagicEffect::ResistCommonDisease, ESM::MagicEffect::WeaknessToCommonDisease },
                { ESM::MagicEffect::ResistBlightDisease, ESM::MagicEffect::WeaknessToBlightDisease },
                { ESM::MagicEffect::ResistCorprusDisease, ESM::MagicEffect::WeaknessToCorprusDisease },
                { ESM::MagicEffect::ResistPoison, ESM::MagicEffect::WeaknessToPoison },
                { ESM::MagicEffect::ResistParalysis, ESM::RefId() },
                { ESM::MagicEffect::ResistNormalWeapons, ESM::MagicEffect::WeaknessToNormalWeapons },
                { ESM::MagicEffect::WaterBreathing, ESM::RefId() },
                { ESM::MagicEffect::Chameleon, ESM::RefId() },
                { ESM::MagicEffect::WaterWalking, ESM::RefId() },
                { ESM::MagicEffect::SwiftSwim, ESM::RefId() },
                { ESM::MagicEffect::Jump, ESM::RefId() },
                { ESM::MagicEffect::Levitate, ESM::RefId() },
                { ESM::MagicEffect::Shield, ESM::RefId() },
                { ESM::RefId(), ESM::MagicEffect::Sound },
                { ESM::MagicEffect::Silence, ESM::RefId() },
                { ESM::MagicEffect::Blind, ESM::RefId() },
                { ESM::MagicEffect::Paralyze, ESM::RefId() },
                { ESM::MagicEffect::Invisibility, ESM::RefId() },
                { ESM::MagicEffect::FortifyAttack, ESM::RefId() },
                { ESM::MagicEffect::Sanctuary, ESM::RefId() },
            };

            for (int i = 0; i < 24; ++i)
            {
                const ESM::RefId& positive = sMagicEffects[i].mPositiveEffect;
                const ESM::RefId& negative = sMagicEffects[i].mNegativeEffect;

                interpreter.installSegment5<OpGetMagicEffect<ImplicitRef>>(
                    Compiler::Stats::opcodeGetMagicEffect + i, positive, negative);
                interpreter.installSegment5<OpGetMagicEffect<ExplicitRef>>(
                    Compiler::Stats::opcodeGetMagicEffectExplicit + i, positive, negative);

                interpreter.installSegment5<OpSetMagicEffect<ImplicitRef>>(
                    Compiler::Stats::opcodeSetMagicEffect + i, positive, negative);
                interpreter.installSegment5<OpSetMagicEffect<ExplicitRef>>(
                    Compiler::Stats::opcodeSetMagicEffectExplicit + i, positive, negative);

                interpreter.installSegment5<OpModMagicEffect<ImplicitRef>>(
                    Compiler::Stats::opcodeModMagicEffect + i, positive, negative);
                interpreter.installSegment5<OpModMagicEffect<ExplicitRef>>(
                    Compiler::Stats::opcodeModMagicEffectExplicit + i, positive, negative);
            }

            interpreter.installSegment5<OpGetPCVisionBonus>(Compiler::Stats::opcodeGetPCVisionBonus);
            interpreter.installSegment5<OpSetPCVisionBonus>(Compiler::Stats::opcodeSetPCVisionBonus);
            interpreter.installSegment5<OpModPCVisionBonus>(Compiler::Stats::opcodeModPCVisionBonus);
        }
    }
}
