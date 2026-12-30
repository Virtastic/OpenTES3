// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1077: the engine glue of the sim peer's threat table (see threat.hpp and mwmp/aggro.hpp).
#include "threat.hpp"

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <limits>
#include <map>
#include <string>
#include <vector>

#include <components/debug/debuglog.hpp>
#include <components/esm/refid.hpp>
#include <components/esm3/loadmgef.hpp>

#include "../mwbase/environment.hpp"
#include "../mwbase/mechanicsmanager.hpp"
#include "../mwworld/cellref.hpp"
#include "../mwworld/class.hpp"
#include "../mwworld/ptr.hpp"
#include "../mwworld/refdata.hpp"
#include "../mwworld/worldmodel.hpp"

#include "../mwmp/aggro.hpp"
#include "../mwmp/phases.hpp"
#include "../mwmp/puppets.hpp"

#include "actorutil.hpp"
#include "aicombataction.hpp"
#include "aipackage.hpp"
#include "aisequence.hpp"
#include "creaturestats.hpp"
#include "magiceffects.hpp"

namespace MWMechanics::Threat
{
    namespace
    {
        using MWMP::Aggro::Key;

        // A busy region forgets old grudges rather than grow without end (noteAvatarHit's bound).
        constexpr std::size_t kMaxTables = 4096;

        const MWMP::Aggro::Tunables& tunables()
        {
            static const MWMP::Aggro::Tunables t = [] {
                MWMP::Aggro::Tunables v;
                if (const char* spec = std::getenv("OPENMW_MP_AGGRO"))
                    MWMP::Aggro::parseTunables(spec, v);
                return v;
            }();
            return t;
        }

        MWMP::Aggro::Registry& registry()
        {
            static MWMP::Aggro::Registry r;
            return r;
        }

        Key keyOf(const MWWorld::Ptr& ptr)
        {
            if (ptr.isEmpty())
                return 0;
            const ESM::RefNum r = ptr.getCellRef().getRefNum();
            if (!r.isSet())
                return 0;
            return MWMP::Aggro::keyOf(r.mContentFile, r.mIndex);
        }

        ESM::RefNum refOf(Key k)
        {
            ESM::RefNum r;
            r.mIndex = static_cast<std::uint32_t>(k & 0xffffffffu);
            r.mContentFile = static_cast<std::int32_t>(static_cast<std::uint32_t>(k >> 32));
            return r;
        }

        bool isAvatarPtr(const MWWorld::Ptr& ptr)
        {
            return !ptr.isEmpty() && ptr != getPlayer() && MWMP::isAvatar(ptr.getCellRef().getRefNum());
        }

        /** The player side an actor fights for: the avatar itself, or the avatar it follows or was
         *  summoned by (AiFollow on its summoner, summoning.cpp). 0 = not a player's. */
        Key ownerKeyOf(const MWWorld::Ptr& actor)
        {
            if (actor.isEmpty() || !actor.getClass().isActor())
                return 0;
            if (isAvatarPtr(actor))
                return keyOf(actor);
            const MWWorld::Ptr leader = getPlayerLeader(actor);
            return isAvatarPtr(leader) ? MWMP::Aggro::creditOf(keyOf(actor), keyOf(leader)) : 0;
        }

        MWWorld::Ptr ptrOf(Key k)
        {
            if (k == 0)
                return {};
            return MWBase::Environment::get().getWorldModel()->getPtr(refOf(k));
        }

        /** The player id behind an avatar key, also for a body the avatar registry already let go
         *  (a disconnect: the puppet despawned before the table's tick): the id last seen. */
        int pidOf(Key k)
        {
            return k == 0 ? 0 : registry().playerOf(k, MWMP::avatarPlayer(refOf(k)));
        }

        /** Whether `target` (a body the actor fights) is on the player side `k`: that avatar, or a
         *  pet that follows it. Matched by key, not through the avatar registry, so a player who
         *  disconnected (the registry lets the body go first, ownerKeyOf then says 0) still has its
         *  fight stopped on the drop: s1310 on fb7ea79e kept the crab's combat package against
         *  A's despawned body, the reset saw fights=1, and the crab neither forgave nor healed. */
        bool onSide(const MWWorld::Ptr& target, Key k)
        {
            if (k == 0 || target.isEmpty())
                return false;
            if (keyOf(target) == k || ownerKeyOf(target) == k)
                return true;
            if (!target.getClass().isActor())
                return false;
            for (const auto& package : target.getClass().getCreatureStats(target).getAiSequence())
                if (package->sideWithTarget() && keyOf(package->getTarget()) == k)
                    return true;
            return false;
        }

        /** The avatar `owner` summoned it: no companion, whom a quest may need alive. */
        bool isSummonOf(const MWWorld::Ptr& body, Key owner)
        {
            const ESM::RefNum master = MWMP::summonerOf(body.getCellRef().getRefNum());
            return master.isSet() && MWMP::Aggro::keyOf(master.mContentFile, master.mIndex) == owner;
        }

        /** OT3-3409: a companion the server names as one no quest needs ([aggro] hirelings, empty by default). */
        bool isHired(const MWWorld::Ptr& body)
        {
            static const std::vector<ESM::RefId> ids = [] {
                std::vector<ESM::RefId> v;
                for (const std::string& id : tunables().hired)
                    v.push_back(ESM::RefId::stringRefId(id));
                return v;
            }();
            return !ids.empty() && std::find(ids.begin(), ids.end(), body.getCellRef().getRefId()) != ids.end();
        }

        std::string nameOf(const MWWorld::Ptr& actor)
        {
            const ESM::RefNum r = actor.getCellRef().getRefNum();
            char buf[48];
            std::snprintf(buf, sizeof(buf), " ref=%d:%u", r.mContentFile, r.mIndex);
            // The record id bare ("mudcrab ref=1:341046"), not toDebugString's quoted form: the
            // scenarios match these lines (s1310).
            std::string id = actor.getCellRef().getRefId().toDebugString();
            if (id.size() >= 2 && id.front() == '"' && id.back() == '"')
                id = id.substr(1, id.size() - 2);
            return id + buf;
        }

        float distance(const MWWorld::Ptr& a, const MWWorld::Ptr& b)
        {
            return (a.getRefData().getPosition().asVec3() - b.getRefData().getPosition().asVec3()).length();
        }

        /** A table may be kept for this actor: an actor that is no player's body or follower. */
        bool tableable(const MWWorld::Ptr& victim, const MWWorld::Ptr& attacker)
        {
            return on() && !victim.isEmpty() && !attacker.isEmpty() && victim != attacker
                && victim.getClass().isActor() && attacker.getClass().isActor() && victim != getPlayer()
                && ownerKeyOf(victim) == 0 && !victim.getClass().isClass(victim, "Guard")
                && !victim.getClass().getCreatureStats(victim).getAiSequence().isInPursuit();
        }

        MWMP::Aggro::Table* tableFor(const MWWorld::Ptr& victim)
        {
            const Key k = keyOf(victim);
            if (k == 0)
                return nullptr;
            auto& reg = registry();
            if (reg.size() >= kMaxTables && reg.find(k) == nullptr)
                reg.clear();
            return &reg.get(k);
        }

        void forgetIfDead(const MWWorld::Ptr& victim)
        {
            if (victim.getClass().getCreatureStats(victim).isDead())
                registry().erase(keyOf(victim));
        }

        /** The vanilla rules stand: a guard, an actor in pursuit, an NPC fighting a wanted player
         *  (a crime fight: the criminal stays the target). */
        bool exempt(const MWWorld::Ptr& actor, const AiSequence& seq, const MWWorld::Ptr& front)
        {
            if (seq.isInPursuit() || actor.getClass().isClass(actor, "Guard"))
                return true;
            return actor.getClass().isNpc() && isAvatarPtr(front)
                && MWMP::avatarBounty(front.getCellRef().getRefNum()) > 0;
        }

        void reset(const MWWorld::Ptr& actor, AiSequence& seq, bool heal = true)
        {
            CreatureStats& stats = actor.getClass().getCreatureStats(actor);
            const bool fights = seq.isInCombat();
            bool healed = false;
            if (!fights && !stats.isDead())
            {
                // Forgive: the next player it meets is a stranger again.
                stats.setAttacked(false);
                stats.setHitAttemptActor(ESM::RefNum{});
                stats.resetFriendlyHits();
                if (heal && tunables().resetHeal)
                {
                    DynamicStat<float> health = stats.getHealth();
                    if (health.getCurrent() < health.getModified())
                    {
                        health.setCurrent(health.getModified());
                        stats.setHealth(health);
                        healed = true;
                    }
                }
            }
            Log(Debug::Info) << "[mp] aggro reset: " << nameOf(actor) << " fights=" << (fights ? 1 : 0)
                             << " healed=" << (healed ? 1 : 0);
        }
    }

    bool on()
    {
        static const bool v = [] {
            const bool peer = std::getenv("OPENMW_MP_SYSTEM") != nullptr; // as threatRuleOn
            const bool enabled = peer && tunables().enabled;
            if (peer)
                Log(Debug::Info) << "[mp] aggro: " << (enabled ? "on" : "off") << " "
                                 << MWMP::Aggro::formatTunables(tunables());
            return enabled;
        }();
        return v;
    }

    void notePull(const MWWorld::Ptr& victim, const MWWorld::Ptr& attacker)
    {
        if (!tableable(victim, attacker))
            return;
        const Key who = ownerKeyOf(attacker);
        if (who == 0)
            return; // NPC against NPC: vanilla
        if (MWMP::Aggro::Table* t = tableFor(victim))
            t->hit(who, distance(victim, attacker), tunables());
    }

    void noteDamage(const MWWorld::Ptr& victim, const MWWorld::Ptr& attacker, float amount, bool magic)
    {
        if (!(amount > 0.f) || !tableable(victim, attacker))
            return;
        const Key who = ownerKeyOf(attacker);
        if (who == 0)
            return;
        if (MWMP::Aggro::Table* t = tableFor(victim))
        {
            t->damage(who, amount, magic, tunables());
            // Triage-only on a real server (server/src/core/triage.ts): one line per blow.
            Log(Debug::Info) << "[mp] aggro hit: " << nameOf(victim) << " pid=" << pidOf(who) << " +" << amount
                             << (magic ? " magic" : "") << " threat=" << t->threatOf(who)
                             << " target=pid=" << pidOf(t->current());
        }
        forgetIfDead(victim);
    }

    void noteMagic(const MWWorld::Ptr& target, const MWWorld::Ptr& caster, float healthDelta, bool harmful,
        bool firstApply, bool temporary)
    {
        if (!on() || target.isEmpty() || caster.isEmpty() || !target.getClass().isActor()
            || !caster.getClass().isActor())
            return;
        if (harmful)
        {
            if (healthDelta < 0.f && target != caster)
                noteDamage(target, caster, -healthDelta, true);
            return;
        }
        // Support: healing or buffing a player's side (a player, a companion, a summon) credits
        // the healer's side with every actor engaged with the one helped.
        const Key healer = ownerKeyOf(caster);
        const Key ally = ownerKeyOf(target);
        if (healer == 0 || ally == 0)
            return;
        // A cast or a potion only: a player's own regeneration gear or ability is nobody's help.
        if (!temporary)
            return;
        if (healthDelta > 0.f)
            registry().support(healer, ally, healthDelta, tunables());
        else if (firstApply)
            registry().buff(healer, ally, tunables());
    }

    Choice chooseTarget(const MWWorld::Ptr& actor, AiSequence& seq, const std::vector<MWWorld::Ptr>& targets,
        int vanillaPick, float duration)
    {
        Choice out;
        if (!on() || targets.empty() || vanillaPick < 0 || vanillaPick >= static_cast<int>(targets.size()))
            return out;
        const Key self = keyOf(actor);
        const MWWorld::Ptr& front = targets[vanillaPick];
        auto& reg = registry();
        if (self == 0 || ownerKeyOf(actor) != 0 || exempt(actor, seq, front))
        {
            reg.erase(self);
            return out;
        }

        // Each player side the actor fights: the body of it to strike (the player, or its pet: finding 2250).
        struct Side
        {
            int index = -1;
            float dist = std::numeric_limits<float>::max(); // the body `index`
            int fightable = -1; // asked only when the side has a second body: canFight casts a ray
            float nearest = std::numeric_limits<float>::max(); // any body
            float pet = std::numeric_limits<float>::max(); // its nearest creature that fights here
            bool summon = false, other = false; // a summon of the player's own, or a hireling, fights here; anybody else of theirs is in it
        };
        const auto fights = [&](const MWWorld::Ptr& body) {
            const ESM::RefNum ref = body.getCellRef().getRefNum();
            return !body.getClass().getCreatureStats(body).isDead() && !MWMP::isAvatarUnharmed(ref)
                && MWMP::phasesMeet(actor.getCellRef().getRefNum(), ref) && MWMP::roomsMeet(actor, body);
        };
        // Somebody hidden is asked after no further: canFight rolls their Chameleon anew at every call.
        const auto fightable = [&](const MWWorld::Ptr& body) {
            return fights(body) && !isTargetMagicallyHidden(body) && canFight(actor, body) ? 1 : 0;
        };
        std::map<Key, Side> sides;
        for (int i = 0; i < static_cast<int>(targets.size()); ++i)
        {
            const Key owner = ownerKeyOf(targets[i]);
            if (owner == 0)
                continue;
            const float d = distance(actor, targets[i]);
            Side& s = sides[owner];
            s.nearest = std::min(s.nearest, d);
            // Not one that only stands there (an escort that never fights): it must have the actor for a target itself.
            if (keyOf(targets[i]) != owner && d < s.pet && fights(targets[i])
                && targets[i].getClass().getCreatureStats(targets[i]).getAiSequence().isInCombat(actor))
                s.pet = d;
            if (keyOf(targets[i]) != owner)
                (isSummonOf(targets[i], owner) || isHired(targets[i]) ? s.summon : s.other) = true;
            int can = -1;
            if (s.index >= 0)
            {
                if (s.fightable < 0)
                    s.fightable = fightable(targets[s.index]);
                can = fightable(targets[i]);
            }
            if (s.index < 0 || MWMP::Aggro::betterBody(can == 1, d, s.fightable == 1, s.dist))
            {
                s.dist = d;
                s.index = i;
                s.fightable = can;
            }
        }
        MWMP::Aggro::Table* found = reg.find(self);
        if (sides.empty() && found == nullptr)
            return out; // fights no player: vanilla, and nothing to keep
        MWMP::Aggro::Table& table = found ? *found : *tableFor(actor);
        const auto& t = tunables();
        // It attacked on sight: those players are engaged without a hit.
        for (const auto& [owner, s] : sides)
            table.engage(owner, s.nearest, t);
        if (!sides.empty())
            table.noteFight(); // finding 531: this fight can end, and reset the actor

        // Finding 1144: whom it can fight and reach, asked four times a second when two players or more fight it.
        const CreatureStats& own = actor.getClass().getCreatureStats(actor);
        if (own.getAttackingOrSpell() || own.getKnockedDown() || own.isParalyzed())
            table.noteActs();
        const bool probe = table.probeDue(duration);
        const bool had = !table.empty();
        const auto dropped = table.tick(
            duration,
            [&](Key k) {
                MWMP::Aggro::Presence p;
                const MWWorld::Ptr body = ptrOf(k);
                p.exists = isAvatarPtr(body) && body.isInCell() && body.getRefData().isEnabled()
                    && body.getCellRef().getCount() > 0;
                if (!p.exists)
                    return p;
                pidOf(k); // remembered while the body is here: its drop on a disconnect names it
                const CreatureStats& st = body.getClass().getCreatureStats(body);
                // A downed player (or one inside a revive's protection window, OT3-294) is out of
                // the fight as a dead one is: the peer's AI never starts one with it either.
                p.alive = !st.isDead() && !MWMP::isAvatarUnharmed(body.getCellRef().getRefNum());
                p.sameSpace = MWMP::phasesMeet(actor.getCellRef().getRefNum(), body.getCellRef().getRefNum())
                    && MWMP::roomsMeet(actor, body);
                p.visible = st.getMagicEffects().getOrDefault(ESM::MagicEffect::Invisibility).getMagnitude() <= 0.f;
                p.distance = distance(actor, body);
                // A pet in reach keeps its player's side in range.
                const auto side = sides.find(k);
                if (side != sides.end())
                {
                    p.distance = std::min(p.distance, side->second.nearest);
                    p = MWMP::Aggro::onlySummons(p, side->second.summon && !side->second.other);
                    p = MWMP::Aggro::withPet(p, side->second.pet < std::numeric_limits<float>::max(), side->second.pet);
                }
                if (probe && p.alive && p.sameSpace && (p.visible || p.byPet))
                {
                    const MWWorld::Ptr foe = side != sides.end() ? targets[side->second.index] : body;
                    p.probed = true;
                    // A Chameleon's hidden moment is a dice roll per frame, not a place out of reach.
                    p.fightable = isTargetMagicallyHidden(foe) || canFight(actor, foe);
                    p.inReach = getMaxAttackDistance(actor) > getDistanceMinusHalfExtents(actor, foe);
                }
                return p;
            },
            t);
        if (!dropped.empty())
        {
            std::vector<MWWorld::Ptr> stop;
            for (const auto& [k, why] : dropped)
            {
                const auto of = sides.find(k);
                Log(Debug::Info) << "[mp] aggro drop: " << nameOf(actor) << " pid=" << pidOf(k) << " ("
                                 << MWMP::Aggro::dropName(why) << ") foes=" << targets.size()
                                 << (of == sides.end() ? " side=none" : "")
                                 << (of != sides.end() && of->second.summon ? " summon" : "")
                                 << (of != sides.end() && of->second.other ? " other" : "")
                                 << (of != sides.end() && of->second.pet < std::numeric_limits<float>::max() ? " pet fights" : "");
                // Finding 2430: not a protected one, who is out of the fight as the dead are but did not fall.
                if (const MWWorld::Ptr body = ptrOf(k); why == MWMP::Aggro::Drop::Death && !body.isEmpty()
                    && body.getClass().getCreatureStats(body).isDead())
                    noteFallen(actor, body);
                for (const MWWorld::Ptr& target : targets)
                    if (onSide(target, k))
                        stop.push_back(target);
            }
            if (!stop.empty())
            {
                seq.stopCombat(stop);
                out.changed = true;
            }
            if (had && table.empty())
            {
                reset(actor, seq);
                reg.erase(self);
                return out;
            }
            if (out.changed)
                return out;
        }

        // The vanilla choice is not a player's (an NPC or creature foe): it stands.
        if (ownerKeyOf(front) == 0)
            return out;

        const bool first = table.current() == 0;
        const Key before = first ? ownerKeyOf(front) : table.current();
        table.setCurrent(before);
        const auto bodyOk = [&](Key k) {
            const MWWorld::Ptr body = ptrOf(k);
            return isAvatarPtr(body) && !body.getClass().getCreatureStats(body).isDead();
        };
        const Key chosen = table.pick(
            [&](Key k) {
                if (sides.count(k) != 0)
                    return true;
                // A healer the actor does not fight yet: its healing earned the anger.
                const auto& e = table.entries();
                const auto it = e.find(k);
                return it != e.end() && it->second.supportOnly && bodyOk(k);
            },
            t);
        if (chosen == 0)
            return out;
        if (first || chosen != before)
            Log(Debug::Info) << "[mp] aggro target: " << nameOf(actor) << " -> pid=" << pidOf(chosen) << " ("
                             << table.threatOf(chosen) << ") over pid=" << pidOf(before) << " ("
                             << table.threatOf(before) << ") [" << describe(actor) << "]";
        const auto side = sides.find(chosen);
        if (side == sides.end())
        {
            const MWWorld::Ptr healer = ptrOf(chosen);
            MWBase::Environment::get().getMechanicsManager()->startCombat(actor, healer, nullptr);
            out.changed = true;
            return out;
        }
        out.index = side->second.index;
        return out;
    }

    void idle(const MWWorld::Ptr& actor, AiSequence& seq)
    {
        auto& reg = registry();
        if (reg.size() == 0)
            return;
        const Key self = keyOf(actor);
        if (reg.find(self) == nullptr)
            return;
        // The fight ended under the table (its last target vanished, died, or the engine gave
        // up the chase): the table has emptied, so the actor resets as it does after a drop.
        // Finding 531: only a fight it fought. An actor that takes blows and does not fight back
        // (Fight 0 with an OnPCHitMe local) is out of combat with its attacker in the table every
        // frame: resetting it healed it to full after each blow, and it could not be killed.
        // Finding 2251: a Calm or a Command ended it: the wounds stay for as long as one of its players is there.
        const MagicEffects& magic = actor.getClass().getCreatureStats(actor).getMagicEffects();
        const bool calmed = magic.getOrDefault(ESM::MagicEffect::CalmHumanoid).getMagnitude() > 0.f
            || magic.getOrDefault(ESM::MagicEffect::CalmCreature).getMagnitude() > 0.f;
        const auto stays = [&](Key k) {
            const MWWorld::Ptr body = ptrOf(k);
            return isAvatarPtr(body) && body.isInCell() && body.getRefData().isEnabled()
                && body.getCellRef().getCount() > 0 && !body.getClass().getCreatureStats(body).isDead()
                && MWMP::phasesMeet(actor.getCellRef().getRefNum(), body.getCellRef().getRefNum())
                && MWMP::roomsMeet(actor, body) && distance(actor, body) <= tunables().leash;
        };
        const MWMP::Aggro::End end = reg.endFight(self, calmed, !getPlayerLeader(actor).isEmpty(), stays);
        // Never a guard or a pursuer: their fights are vanilla (no table is kept for them; this
        // only guards a table left from before the actor turned to pursuit).
        if (end != MWMP::Aggro::End::None && !seq.isInPursuit() && !actor.getClass().isClass(actor, "Guard"))
            reset(actor, seq, end == MWMP::Aggro::End::Left);
    }

    void noteTruce(const MWWorld::Ptr& actor)
    {
        if (!on())
            return;
        if (MWMP::Aggro::Table* t = registry().find(keyOf(actor)))
            t->noteTruce();
    }

    std::string describe(const MWWorld::Ptr& actor)
    {
        const MWMP::Aggro::Table* t = registry().find(keyOf(actor));
        if (t == nullptr)
            return {};
        std::vector<std::pair<float, Key>> rows;
        for (const auto& [k, e] : t->entries())
            rows.emplace_back(e.threat, k);
        std::sort(rows.begin(), rows.end(), [](const auto& a, const auto& b) { return a.first > b.first; });
        std::string out;
        for (const auto& [threat, k] : rows)
        {
            char buf[64];
            std::snprintf(buf, sizeof(buf), "%spid=%d:%.1f%s", out.empty() ? "" : " ", pidOf(k), threat,
                k == t->current() ? "*" : "");
            out += buf;
        }
        return out;
    }
}
