// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1077: the pure threat table (see aggro.hpp). No engine headers: compiled by the host
// compiler in server/test/aggro.test.ts as well as into the engine.
#include "aggro.hpp"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <iterator>

namespace MWMP::Aggro
{
    namespace
    {
        std::string_view trim(std::string_view s)
        {
            while (!s.empty() && (s.front() == ' ' || s.front() == '\t'))
                s.remove_prefix(1);
            while (!s.empty() && (s.back() == ' ' || s.back() == '\t'))
                s.remove_suffix(1);
            return s;
        }

        bool parseFloat(std::string_view v, float& out)
        {
            // std::from_chars for float is not in every libc++ the wasm toolchain ships; strtof
            // over a bounded copy is enough for a config string read once.
            char buf[64];
            if (v.empty() || v.size() >= sizeof(buf))
                return false;
            std::copy(v.begin(), v.end(), buf);
            buf[v.size()] = '\0';
            char* end = nullptr;
            const float f = std::strtof(buf, &end);
            if (end != buf + v.size() || !std::isfinite(f))
                return false;
            out = f;
            return true;
        }

        bool parseBool(std::string_view v, bool& out)
        {
            if (v == "1" || v == "true" || v == "on")
                out = true;
            else if (v == "0" || v == "false" || v == "off")
                out = false;
            else
                return false;
            return true;
        }

        bool setNum(float& field, std::string_view v, float lo, float hi)
        {
            float f = 0.f;
            if (!parseFloat(v, f))
                return false;
            field = std::clamp(f, lo, hi);
            return true;
        }
    }

    int parseTunables(std::string_view spec, Tunables& out)
    {
        int applied = 0;
        while (!spec.empty())
        {
            const std::size_t semi = spec.find(';');
            std::string_view item = trim(spec.substr(0, semi));
            spec = semi == std::string_view::npos ? std::string_view{} : spec.substr(semi + 1);
            const std::size_t eq = item.find('=');
            if (eq == std::string_view::npos)
                continue;
            const std::string_view k = trim(item.substr(0, eq));
            const std::string_view v = trim(item.substr(eq + 1));
            bool ok = false;
            if (k == "enabled")
                ok = parseBool(v, out.enabled);
            else if (k == "resetHeal")
                ok = parseBool(v, out.resetHeal);
            else if (k == "damage")
                ok = setNum(out.damage, v, 0.f, 100.f);
            else if (k == "magic")
                ok = setNum(out.magic, v, 0.f, 100.f);
            else if (k == "heal")
                ok = setNum(out.heal, v, 0.f, 100.f);
            else if (k == "buff")
                ok = setNum(out.buff, v, 0.f, 10000.f);
            else if (k == "first")
                ok = setNum(out.first, v, 0.f, 10000.f);
            else if (k == "near")
                ok = setNum(out.nearBonus, v, 0.f, 10000.f);
            else if (k == "pull")
                ok = setNum(out.pull, v, 0.f, 10000.f);
            else if (k == "melee")
                ok = setNum(out.melee, v, 1.f, 10.f);
            else if (k == "ranged")
                ok = setNum(out.ranged, v, 1.f, 10.f);
            else if (k == "meleeRange")
                ok = setNum(out.meleeRange, v, 0.f, 8192.f);
            else if (k == "leash")
                ok = setNum(out.leash, v, 256.f, 65536.f);
            else if (k == "decay")
                ok = setNum(out.decay, v, 0.f, 10.f);
            else if (k == "forget")
                ok = setNum(out.forget, v, 0.f, 3600.f);
            else if (k == "hired") // "id,id"
            {
                out.hired.clear();
                for (std::string_view rest = v; !rest.empty();)
                {
                    const std::size_t comma = rest.find(',');
                    if (const std::string_view id = trim(rest.substr(0, comma)); !id.empty())
                        out.hired.emplace_back(id);
                    rest = comma == std::string_view::npos ? std::string_view{} : rest.substr(comma + 1);
                }
                ok = true;
            }
            if (ok)
                ++applied;
        }
        return applied;
    }

    std::string formatTunables(const Tunables& t)
    {
        char buf[512];
        std::snprintf(buf, sizeof(buf),
            "enabled=%d;damage=%g;magic=%g;heal=%g;buff=%g;first=%g;near=%g;pull=%g;melee=%g;ranged=%g;"
            "meleeRange=%g;leash=%g;decay=%g;forget=%g;resetHeal=%d",
            t.enabled ? 1 : 0, t.damage, t.magic, t.heal, t.buff, t.first, t.nearBonus, t.pull, t.melee, t.ranged,
            t.meleeRange, t.leash, t.decay, t.forget, t.resetHeal ? 1 : 0);
        std::string out = buf;
        for (std::size_t i = 0; i < t.hired.size(); ++i)
            out += (i == 0 ? ";hired=" : ",") + t.hired[i];
        return out;
    }

    const char* dropName(Drop d)
    {
        switch (d)
        {
            case Drop::Disconnect:
                return "disconnect";
            case Drop::Death:
                return "death";
            case Drop::LeftSpace:
                return "left";
            case Drop::Invisible:
                return "invisible";
            case Drop::OutOfRange:
                return "range";
        }
        return "?";
    }

    Entry& Table::enter(Key who, float distance, const Tunables& t)
    {
        auto it = mEntries.find(who);
        if (it != mEntries.end())
        {
            it->second.distance = distance;
            return it->second;
        }
        Entry e;
        e.threat = t.first + (distance <= t.meleeRange ? t.nearBonus : 0.f);
        e.distance = distance;
        e.pickable = distance <= t.leash;
        return mEntries.emplace(who, e).first->second;
    }

    void Table::hit(Key who, float distance, const Tunables& t)
    {
        if (who == 0)
            return;
        Entry& e = enter(who, distance, t);
        e.threat += t.pull;
        e.petFor = 0.f;
        e.supportOnly = false;
    }

    void Table::damage(Key who, float amount, bool magic, const Tunables& t)
    {
        if (who == 0 || !(amount > 0.f))
            return;
        auto it = mEntries.find(who);
        if (it == mEntries.end())
        {
            // A damage report without its hit (an effect over time outliving a reset): it pulls.
            Entry& e = enter(who, 0.f, t);
            e.threat += amount * (magic ? t.magic : t.damage);
            e.supportOnly = false;
            return;
        }
        it->second.threat += amount * (magic ? t.magic : t.damage);
        it->second.petFor = 0.f;
        it->second.supportOnly = false;
    }

    void Table::engage(Key who, float distance, const Tunables& t)
    {
        if (who == 0 || has(who))
            return;
        enter(who, distance, t);
    }

    void Table::add(Key who, float threat)
    {
        if (who == 0 || !(threat > 0.f))
            return;
        auto [it, inserted] = mEntries.try_emplace(who);
        if (inserted)
            it->second.supportOnly = true;
        it->second.threat += threat;
    }

    void Table::remove(Key who)
    {
        mEntries.erase(who);
        if (mCurrent == who)
            mCurrent = 0;
    }

    float Table::threatOf(Key who) const
    {
        const auto it = mEntries.find(who);
        return it == mEntries.end() ? 0.f : it->second.threat;
    }

    bool Table::probeDue(float dt)
    {
        mProbeIn -= dt;
        if (mEntries.size() < 2 || mProbeIn > 0.f)
            return false;
        mProbeIn = kProbeEvery;
        return true;
    }

    std::vector<std::pair<Key, Drop>> Table::tick(
        float dt, const std::function<Presence(Key)>& presenceOf, const Tunables& t)
    {
        std::vector<std::pair<Key, Drop>> dropped;
        bool otherInReach = false;
        for (auto it = mEntries.begin(); it != mEntries.end();)
        {
            const Presence p = presenceOf(it->first);
            Entry& e = it->second;
            e.distance = p.distance;
            if (p.probed)
            {
                e.fightable = p.fightable;
                e.inReach = p.inReach;
            }
            e.heldOff = p.probed && p.inReach ? 0.f : std::max(0.f, e.heldOff - dt);
            bool drop = false;
            Drop why = Drop::Disconnect;
            if (!p.exists)
                drop = true, why = Drop::Disconnect;
            else if (!p.alive)
                drop = true, why = Drop::Death;
            else if (!p.sameSpace)
                drop = true, why = Drop::LeftSpace;
            else if (p.byPet && p.distance <= t.leash && e.petFor < t.forget)
            {
                e.pickable = true;
                e.outFor = e.petFor += dt; // no blow for too long: unseen counts again, below
            }
            else if (!p.visible || p.distance > t.leash)
            {
                e.pickable = false;
                e.outFor += dt;
                e.threat *= std::exp(-t.decay * dt);
                if (e.outFor >= t.forget)
                    drop = true, why = p.visible ? Drop::OutOfRange : Drop::Invisible;
            }
            else
            {
                e.pickable = true;
                e.outFor = e.petFor = 0.f;
            }
            if (drop)
            {
                dropped.emplace_back(it->first, why);
                if (mCurrent == it->first)
                    mCurrent = 0;
                it = mEntries.erase(it);
            }
            else
            {
                otherInReach = otherInReach || (it->first != mCurrent && e.pickable && e.fightable && e.inReach);
                ++it;
            }
        }
        // Finding 1144: no blow for a while, and somebody it does not strike stands in its reach.
        mIdleFor = otherInReach ? mIdleFor + dt : 0.f;
        if (mIdleFor >= kStuckAfter)
        {
            mIdleFor = 0.f;
            for (auto& [k, e] : mEntries)
                if (!e.inReach)
                    e.heldOff = kHoldOff;
        }
        return dropped;
    }

    Key Table::pick(const std::function<bool(Key)>& eligible, const Tunables& t)
    {
        // Finding 1144: who it can get at, else who it could fight, else anybody (vanilla then flees).
        const auto rank = [](const Entry& e) { return !e.fightable ? 0 : e.heldOff > 0.f ? 1 : 2; };
        int top = 0;
        for (const auto& [k, e] : mEntries)
            if (e.pickable && eligible(k))
                top = std::max(top, rank(e));
        Key best = 0;
        float bestThreat = -1.f;
        // Ties: the current target, then the lower key (deterministic across runs).
        const auto wins = [&](Key k, float threat) {
            if (best == 0 || threat > bestThreat)
                return true;
            if (threat < bestThreat || best == mCurrent)
                return false;
            return k == mCurrent || k < best;
        };
        for (const auto& [k, e] : mEntries)
        {
            if (!e.pickable || rank(e) < top || !eligible(k) || !wins(k, e.threat))
                continue;
            best = k;
            bestThreat = e.threat;
        }
        if (best == 0)
            return 0;
        const auto cur = mEntries.find(mCurrent);
        if (mCurrent != 0 && best != mCurrent && cur != mEntries.end() && cur->second.pickable
            && rank(cur->second) == top && eligible(mCurrent))
        {
            const Entry& challenger = mEntries.at(best);
            const float need = cur->second.threat * (challenger.distance <= t.meleeRange ? t.melee : t.ranged);
            if (!(challenger.threat > need))
                return mCurrent;
        }
        mCurrent = best;
        return best;
    }

    Table* Registry::find(Key actor)
    {
        const auto it = mTables.find(actor);
        return it == mTables.end() ? nullptr : &it->second;
    }

    Table& Registry::get(Key actor)
    {
        return mTables[actor];
    }

    void Registry::erase(Key actor)
    {
        mTables.erase(actor);
    }

    End Registry::endFight(Key actor, bool calmed, bool led, const std::function<bool(Key)>& stays)
    {
        const auto it = mTables.find(actor);
        if (it == mTables.end())
            return End::None;
        Table& table = it->second;
        const bool ended = !table.empty() && table.fought();
        if (ended && !table.spared() && (calmed || led || table.truce()))
        {
            table.noteSpared();
            return End::Spell;
        }
        if (ended && table.spared()
            && (led || std::any_of(table.entries().begin(), table.entries().end(), [&](const auto& e) { return stays(e.first); })))
            return End::None;
        mTables.erase(it);
        return ended ? End::Left : End::None;
    }

    int Registry::support(Key healer, Key ally, float amount, const Tunables& t)
    {
        if (healer == 0 || ally == 0 || !(amount > 0.f) || !(t.heal > 0.f))
            return 0;
        int n = 0;
        for (const auto& [actor, table] : mTables)
            if (table.has(ally))
                ++n;
        if (n == 0)
            return 0;
        const float share = amount * t.heal / static_cast<float>(n);
        for (auto& [actor, table] : mTables)
            if (table.has(ally))
                table.add(healer, share);
        return n;
    }

    int Registry::buff(Key healer, Key ally, const Tunables& t)
    {
        if (healer == 0 || ally == 0 || !(t.buff > 0.f))
            return 0;
        int n = 0;
        for (const auto& [actor, table] : mTables)
            if (table.has(ally))
                ++n;
        if (n == 0)
            return 0;
        const float share = t.buff / static_cast<float>(n);
        for (auto& [actor, table] : mTables)
            if (table.has(ally))
                table.add(healer, share);
        return n;
    }

    void Registry::forget(Key who)
    {
        for (auto& [actor, table] : mTables)
            table.remove(who);
    }

    bool Registry::holds(Key who) const
    {
        for (const auto& [actor, table] : mTables)
            if (table.has(who))
                return true;
        return false;
    }

    int Registry::playerOf(Key who, int live)
    {
        if (who == 0)
            return 0;
        if (live > 0)
        {
            if (mPlayers.size() >= kMaxPlayers && mPlayers.count(who) == 0)
            {
                for (auto it = mPlayers.begin(); it != mPlayers.end();)
                    it = holds(it->first) ? std::next(it) : mPlayers.erase(it);
            }
            mPlayers[who] = live;
            return live;
        }
        const auto it = mPlayers.find(who);
        return it == mPlayers.end() ? 0 : it->second;
    }
}
