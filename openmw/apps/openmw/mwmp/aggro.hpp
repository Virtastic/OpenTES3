// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_AGGRO_H
#define OPENMW_MWMP_AGGRO_H

// OT3-1077: THE SIM PEER'S MMO-STYLE THREAT TABLE, pure (no engine headers), so the host compiler
// tests it (server/test/aggro.test.ts drives mwmp/aggro_test.cpp). The engine glue that feeds it
// and obeys it is mwmechanics/threat.cpp.
//
// Before this an NPC fighting player A ignored player B who hit it: the OT3-478 threat-lite rank
// (threatrule.hpp) is a distance bonus for the ONE avatar that hit last, so a ranged B never beat a
// melee A and two melee players ping-ponged it. Here every actor COPY (the original, or a fork's
// variant: keyed by its own RefNum) keeps a table of who has earned its anger:
//   - damage: threat per point of health taken (weapon `damage`, spells and damage over time
//     `magic`), credited to the OWNER of the blow (a companion's or a summon's to its player);
//   - support: healing an ally the actor fights earns `heal` x the healed amount, a beneficial
//     effect cast on that ally `buff`, split evenly among every actor engaged with that ally;
//   - pulling: ANY hit attempt (a miss too) puts the attacker in the table at once with `pull`,
//     plus `first` the first time it engages and `near` more when it stands in melee range then;
//   - hysteresis: the actor changes target only when a challenger's threat exceeds the current
//     target's by `melee` (in melee range of the actor, default 110%) or `ranged` (130%);
//   - decay: out of `leash` range or invisible, an entry decays by `decay` per second, cannot be
//     picked, and is dropped after `forget` seconds; death, another room or phase (a fork the
//     player left) and a disconnect drop it at once. An empty table = the vanilla reset;
//   - reach (finding 1144): the most hated player is no target while the actor cannot get at them and
//     can at somebody else in the table. Without it an archer over a drop, or a healer behind the
//     fighter in a corridor, held an enemy that never struck anybody.
// The table only ranks the targets the actor already fights (a Combat package): it never starts
// a fight, so vanilla's own rules about who fights back (OnPCHitMe peace, friendly hits) stand.

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <functional>
#include <string>
#include <string_view>
#include <unordered_map>
#include <utility>
#include <vector>

namespace MWMP::Aggro
{
    /** An attacker or actor, as its RefNum packed (contentFile << 32 | index). 0 = nobody. */
    using Key = std::uint64_t;

    inline Key keyOf(std::int32_t contentFile, std::uint32_t index)
    {
        return (static_cast<Key>(static_cast<std::uint32_t>(contentFile)) << 32) | index;
    }

    /** Who a blow is credited to: the attacker's leader (the player it follows or was summoned
     *  by) when it has one, else the attacker itself. */
    inline Key creditOf(Key attacker, Key leader)
    {
        return leader != 0 ? leader : attacker;
    }

    struct Tunables
    {
        bool enabled = true;
        float damage = 1.f; // threat per health point of weapon / hand-to-hand / projectile damage
        float magic = 1.f; // threat per health point of spell damage (direct and over time)
        float heal = 0.5f; // threat per health point healed on an engaged ally (split)
        float buff = 4.f; // threat per beneficial effect cast on an engaged ally (split)
        float first = 5.f; // first-engagement bonus
        float nearBonus = 5.f; // extra first-engagement bonus inside meleeRange
        float pull = 1.f; // every hit attempt, a miss included
        float melee = 1.10f; // challenger inside meleeRange must exceed current x this
        float ranged = 1.30f; // challenger outside meleeRange must exceed current x this
        float meleeRange = 320.f; // world units
        float leash = 4096.f; // beyond this an entry decays and cannot be picked
        float decay = 0.25f; // fraction lost per second while out of range or invisible
        float forget = 10.f; // seconds out of range or invisible before the entry is dropped
        bool resetHeal = true; // an actor whose table empties (everyone left) heals to full
        std::vector<std::string> hired; // record ids of companions no quest needs alive (OT3-3409): see onlySummons
    };

    /** "key=value;key=value" (the server's OPENMW_MP_AGGRO). Unknown keys are ignored; a bad value
     *  leaves that key at its default. Returns how many keys were applied. Bounds are clamped. */
    int parseTunables(std::string_view spec, Tunables& out);
    std::string formatTunables(const Tunables& t);

    /** Where an entry's owner stands, as the engine sees it this frame. */
    struct Presence
    {
        bool exists = true; // still connected and loaded (an avatar)
        bool alive = true;
        bool sameSpace = true; // same room (interior) and a phase the actor copy meets
        bool visible = true; // not invisible
        float distance = 0.f;
        bool probed = false; // the two below were asked this time (Table::probeDue)
        bool fightable = true; // vanilla's canFight: not out of its element (water, air, straight overhead)
        bool inReach = true; // its weapon reaches them from where it stands
        bool byPet = false; // finding 2250: the player is invisible, a creature of theirs fights on
    };

    /** Finding 2250: AN INVISIBLE PLAYER WHOSE CREATURE FIGHTS ON. After `forget` seconds unseen the player's side was
     *  dropped and the actor stopped fighting the companion or summon that was still striking it, healed to full and
     *  forgave, again every time: a conjurer could not win. The side stands while one of its creatures fights the actor
     *  (`petFights`: each has the other for a target, both alive in one place) and blows fall; with none for `forget`
     *  seconds (a creature stuck behind a wall) it is dropped as before. A player who is dead or in another room is
     *  dropped at once all the same, or the actor would go on to kill the person they escort for a quest, who is dead
     *  for good (phase/escort.ts): but see onlySummons. */
    inline Presence withPet(Presence owner, bool petFights, float petDistance)
    {
        if (!owner.exists || !owner.alive || !owner.sameSpace || !petFights)
            return owner;
        owner.byPet = !owner.visible;
        owner.distance = owner.byPet ? petDistance : std::min(owner.distance, petDistance);
        return owner;
    }

    /** Finding 2250: the player lies dead or has gone through a door, and all of theirs that the actor fights are summons of
     *  their own, or hirelings the server names (Tunables::hired): the side stands as an unseen player's does (withPet comes
     *  after this). Nobody a quest needs can be lost by it. */
    inline Presence onlySummons(Presence owner, bool summonsAlone)
    {
        if (owner.exists && (!owner.alive || !owner.sameSpace) && summonsAlone)
        {
            owner.alive = owner.sameSpace = true;
            owner.visible = false;
        }
        return owner;
    }

    /** Finding 2250: which body of one side to strike: vanilla's order, one it can fight before one it cannot, then the
     *  nearest. The nearest alone was the invisible or flying player, not the companion in front of it. */
    inline bool betterBody(bool fightable, float distance, bool bestFightable, float bestDistance)
    {
        return fightable != bestFightable ? fightable : distance < bestDistance;
    }

    /** Finding 2251: how a fight ended that ended under the table (Registry::endFight). */
    enum class End
    {
        None, // no fight, or its players are still there
        Spell, // a Calm or a Command took the actor, or its friend, out of it: it forgives and keeps its wounds
        Left, // nobody of it is there any more: it forgives and heals
    };

    enum class Drop
    {
        Disconnect,
        Death,
        LeftSpace,
        Invisible,
        OutOfRange,
    };
    const char* dropName(Drop d);

    struct Entry
    {
        float threat = 0.f;
        float outFor = 0.f; // seconds out of range or invisible
        float distance = 0.f; // last known
        bool pickable = true; // in range and visible
        bool supportOnly = false; // entered by healing or buffing an ally, never hit the actor
        bool fightable = true, inReach = true; // the last probe's
        float petFor = 0.f; // seconds without a blow while only a creature of theirs is seen (finding 2250)
        float heldOff = 0.f; // seconds it is passed over: the actor could not get at it
    };

    constexpr float kProbeEvery = 0.25f; // canFight casts a ray: not every frame
    constexpr float kStuckAfter = 3.f; // no blow for this long with somebody else in reach
    constexpr float kHoldOff = 5.f; // then who is out of reach is passed over for this long

    class Table
    {
    public:
        /** A hit attempt (a miss too) by `who` standing `distance` off: pulls it into the table. */
        void hit(Key who, float distance, const Tunables& t);
        /** Health damage `amount` dealt by `who`; `magic` = a spell or an effect over time. */
        void damage(Key who, float amount, bool magic, const Tunables& t);
        /** The actor fights `who` without having been hit by it (it attacked on sight): `who`
         *  enters with the first-engagement bonus only. No-op when present. */
        void engage(Key who, float distance, const Tunables& t);
        /** Raw threat (support credit). Adds the entry when absent. */
        void add(Key who, float threat);
        void remove(Key who);

        /** Finding 1144: more than one player fights the actor, and it is time to ask whom it can fight. */
        bool probeDue(float dt);
        /** It swings, shoots or casts, or cannot act at all (knocked down, paralysed): it is not stuck. */
        void noteActs()
        {
            mIdleFor = 0.f;
            for (auto& [k, e] : mEntries)
                e.petFor = 0.f;
        }

        /** Decay and removal. Returns the dropped keys and why. */
        std::vector<std::pair<Key, Drop>> tick(float dt, const std::function<Presence(Key)>& presenceOf, const Tunables& t);

        /** The target to fight among the `eligible` keys (those the actor has a Combat package
         *  for; the glue adds a support-only healer, whom it then engages), with hysteresis
         *  against the current one. 0 = no opinion (no pickable eligible entry). Remembers the
         *  answer as the current target. */
        Key pick(const std::function<bool(Key)>& eligible, const Tunables& t);

        bool has(Key who) const { return mEntries.count(who) != 0; }
        float threatOf(Key who) const;
        bool empty() const { return mEntries.empty(); }
        std::size_t size() const { return mEntries.size(); }
        /** The actor really fights a player side in this table (it has a Combat package for one).
         *  Only such a fight can end: see Registry::endFight. */
        void noteFight()
        {
            mFought = true;
            mSpared = mTruce = false;
        }
        bool fought() const { return mFought; }
        /** Finding 2251: a spell ended the fight, and its players have not gone yet. */
        void noteSpared() { mSpared = true; }
        bool spared() const { return mSpared; }
        /** Finding 2251: a friend of the actor's follows the other side now, which ends the actor's own fight with it. */
        void noteTruce() { mTruce = true; }
        bool truce() const { return mTruce; }
        Key current() const { return mCurrent; }
        void setCurrent(Key who) { mCurrent = who; }
        void clear()
        {
            mEntries.clear();
            mCurrent = 0;
            mFought = mSpared = mTruce = false;
            mIdleFor = mProbeIn = 0.f;
        }
        const std::unordered_map<Key, Entry>& entries() const { return mEntries; }

    private:
        Entry& enter(Key who, float distance, const Tunables& t);

        std::unordered_map<Key, Entry> mEntries;
        Key mCurrent = 0;
        bool mFought = false;
        bool mSpared = false;
        bool mTruce = false;
        float mIdleFor = 0.f; // since its last blow
        float mProbeIn = 0.f;
    };

    /** One table per actor copy. */
    class Registry
    {
    public:
        Table* find(Key actor);
        Table& get(Key actor);
        void erase(Key actor);
        /** `actor` is out of combat: its table is forgotten. True when a fight it really fought
         *  ended under it (its last target vanished): the actor then resets. False for one that
         *  took a blow and never fought back, or that an effect over time still burns after its
         *  reset: healing those made them impossible to kill (finding 531).
         *  Finding 2251: A FIGHT SOMEBODY'S SPELL HAS ENDED IS NOT ONE THE PLAYERS LEFT. Calm and Command take the actor
         *  out of combat with everybody still there, and it healed to full: a friend's Calm gave a nearly dead enemy all
         *  its health back. The original leaves the wounds. So with `calmed` (a Calm holds it) or `led` (it follows a
         *  player) the table is kept, and the fight ends for good, with the healing, once none of its players `stays`. */
        End endFight(Key actor, bool calmed, bool led, const std::function<bool(Key)>& stays);
        void clear() { mTables.clear(); }
        std::size_t size() const { return mTables.size(); }

        /** `healer` healed `ally` by `amount` health. Every table that holds `ally` (an actor
         *  engaged with it) gets t.heal x amount / n credited to `healer`, n = the number of such
         *  tables. Returns n. */
        int support(Key healer, Key ally, float amount, const Tunables& t);
        /** A buff on `ally` by `healer`: t.buff split as above. */
        int buff(Key healer, Key ally, const Tunables& t);
        /** Remove `who` from every table (a disconnect). */
        void forget(Key who);
        /** Whether any table holds `who`. */
        bool holds(Key who) const;

        /** The player id behind `who` (an avatar key): `live`, the avatar registry's answer now,
         *  when it has one (remembered), else the id last seen for `who`, 0 if never seen. The
         *  avatar registry lets a player go the moment its puppet despawns, and a table notices
         *  that disconnect on the actor's next frame: without this the drop names nobody
         *  (s1310 on fb7ea79e: "aggro drop: mudcrab ... pid=0 (disconnect)"). Bounded: once
         *  kMaxPlayers ids are kept, those of keys no table holds are let go. */
        int playerOf(Key who, int live);
        std::size_t playersKnown() const { return mPlayers.size(); }
        static constexpr std::size_t kMaxPlayers = 512;

        const std::unordered_map<Key, Table>& tables() const { return mTables; }

    private:
        std::unordered_map<Key, Table> mTables;
        std::unordered_map<Key, int> mPlayers;
    };
}

#endif
