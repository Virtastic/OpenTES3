// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Host driver for PoseBacklog (mwmp/inbounddecode.cpp, OT3-1063 findings 1518, 2673), run by server/test/posebacklog1518.test.ts.
#include "inbounddecode.hpp"

#include <chrono>
#include <cstdio>
#include <map>
#include <vector>

namespace
{
    int checks = 0, failed = 0;
    void check(const char* what, bool ok)
    {
        ++checks;
        if (!ok && ++failed)
            std::printf("FAIL %s\n", what);
    }
    void le(std::string& s, std::uint64_t v, int bytes)
    {
        for (int i = 0; i < bytes; ++i)
            s.push_back(static_cast<char>((v >> (8 * i)) & 0xff));
    }
    // A batch: `mark` goes into the pose's last two bytes, so that a pose can be told from the others.
    std::string batch(bool actors, std::uint32_t seq, const std::vector<std::uint64_t>& who, std::uint16_t mark, std::uint32_t epoch = 5)
    {
        std::string s;
        le(s, actors ? 0x0200 : 0x0101, 2);
        le(s, seq, 4);
        if (actors)
            le(s, epoch, 4);
        le(s, who.size(), 1);
        for (std::uint64_t w : who)
        {
            le(s, w, actors ? 8 : 2);
            s.append(18, '\0');
            le(s, mark, 2);
        }
        return s;
    }
    std::size_t trimAll(std::vector<std::string>& q)
    {
        MWMP::PoseBacklog b;
        std::size_t n = 0;
        for (auto it = q.rbegin(); it != q.rend(); ++it)
            n += b.trim(false, *it);
        return n;
    }
    // who -> the marks left, oldest first.
    std::map<std::uint64_t, std::vector<int>> left(const std::vector<std::string>& q, bool actors)
    {
        std::map<std::uint64_t, std::vector<int>> out;
        const std::size_t head = actors ? 11 : 7, w = actors ? 8 : 2;
        for (const std::string& f : q)
        {
            const auto* p = reinterpret_cast<const unsigned char*>(f.data());
            if (f.size() != head + p[head - 1] * (w + 20))
            {
                check("a batch keeps a right size", false);
                continue;
            }
            for (std::size_t i = 0; i < p[head - 1]; ++i)
            {
                const unsigned char* e = p + head + i * (w + 20);
                std::uint64_t id = 0;
                for (std::size_t b = 0; b < w; ++b)
                    id |= static_cast<std::uint64_t>(e[b]) << (8 * b);
                out[id].push_back(e[w + 18] | e[w + 19] << 8);
            }
        }
        return out;
    }
    std::size_t decodeAll(const std::vector<std::string>& q, std::size_t& bytes)
    {
        std::uint32_t last = 0;
        std::size_t events = 0;
        for (const std::string& f : q)
        {
            MWMP::InboundEvent ev;
            if (MWMP::decodeInbound(false, f, last, ev) == MWMP::InboundResult::Event)
            {
                ++events;
                bytes += ev.mBody.size();
            }
        }
        return events;
    }
}

int main()
{
    constexpr int K = MWMP::PoseBacklog::sPosesKept;
    for (bool actors : { false, true })
    {
        // 1 walks on, 2 stops after 40, 3 is seen once at the start.
        std::vector<std::string> q;
        for (int i = 0; i < 100; ++i)
        {
            std::vector<std::uint64_t> who = { 1 };
            if (i < 40)
                who.push_back(2);
            if (i == 0)
                who.push_back(3);
            q.push_back(batch(actors, i + 1, who, static_cast<std::uint16_t>(i)));
        }
        const std::size_t dropped = trimAll(q);
        auto l = left(q, actors);
        check("dropped: all but the last 16 of each", dropped == (100 - K) + (40 - K));
        check("who walks on keeps the newest, in order", l[1].size() == std::size_t(K) && l[1].front() == 100 - K && l[1].back() == 99);
        check("who stopped keeps where he stopped", l[2].size() == std::size_t(K) && l[2].back() == 39);
        check("who was seen once is still seen", l[3].size() == 1);
        std::size_t bytes = 0;
        check("every batch still decodes, an empty one too", decodeAll(q, bytes) == 100);
    }
    for (bool actors : { false, true })
    {
        // Nobody left in it: an ordinary batch of none, and the stale-drop watermark moves on with it.
        std::vector<std::string> q;
        for (int i = 0; i <= K; ++i)
            q.push_back(batch(actors, 100 + i, { 1 }, 0));
        const bool one = trimAll(q) == 1 && q[0].size() == (actors ? 11u : 7u);
        std::uint32_t last = 0;
        MWMP::InboundEvent ev;
        const bool event = MWMP::decodeInbound(false, q[0], last, ev) == MWMP::InboundResult::Event;
        const std::string none("\0\x03\x04", 3); // version, table start, table end
        check("a batch of none is an ordinary event", one && event
                && ev.mName == (actors ? "MP_ActorMoveBatch" : "MP_MoveBatch") && ev.mBody.size() >= 3
                && ev.mBody.compare(ev.mBody.size() - 1, 1, none, 2, 1) == 0 && ev.mBody.compare(0, 2, none, 0, 2) == 0);
        check("and moves the watermark on", last == 100
                && MWMP::decodeInbound(false, q[0], last, ev) == MWMP::InboundResult::Stale);
    }
    for (bool actors : { false, true })
    {
        // Finding 2673: the server's count comes round to 0 in the middle of a line.
        const auto took = [&](std::uint32_t seq, std::uint32_t& last) {
            MWMP::InboundEvent ev;
            return MWMP::decodeInbound(false, batch(actors, seq, { 1 }, 0), last, ev) == MWMP::InboundResult::Event;
        };
        std::uint32_t last = 0;
        check("a line that begins late in the count takes its first", took(0xfffffffdu, last));
        check("and the next", took(0xfffffffeu, last) && !took(0xfffffffeu, last) && !took(0xfffffff0u, last));
        check("past the end it goes on", took(0xffffffffu, last) && took(0, last) && took(1, last) && took(2, last));
        check("and what is old is still old", !took(1, last) && !took(0xffffffffu, last) && last == 2);
    }
    {
        // A short stop: nothing is touched.
        std::vector<std::string> q;
        for (int i = 0; i < K; ++i)
            q.push_back(batch(true, i + 1, { 1, 2 }, 0));
        const auto same = q;
        check("16 or fewer: untouched", trimAll(q) == 0 && q == same);
    }
    {
        // The same reference under another holder, and as a player's number, is somebody else.
        std::vector<std::string> q;
        for (int i = 0; i < 20; ++i)
        {
            q.push_back(batch(true, 3 * i + 1, { 7 }, 0, 1));
            q.push_back(batch(true, 3 * i + 2, { 7 }, 0, 2));
            q.push_back(batch(false, 3 * i + 3, { 7 }, 0));
        }
        check("counted apart", trimAll(q) == 3 * (20 - K));
    }
    {
        // Anything else is not a pose: an event, a refused move's correction, text, a batch of a wrong size.
        MWMP::PoseBacklog b;
        std::string event("\x02\x00\x01\x00\x00\x00\x04Give\x00", 12), state("\x03\x01\x01\x00\x00\x00\x00", 7), text("{\"t\":\"SessionPong\"}"),
            bad = batch(false, 1, { 1, 2 }, 0).substr(0, 30), tiny("\x00\x02", 2);
        bool same = true;
        for (int i = 0; i < 40; ++i)
            for (std::string* s : { &event, &state, &bad, &tiny })
            {
                const std::string was = *s;
                same = same && b.trim(false, *s) == 0 && *s == was;
            }
        std::string likeText = batch(false, 1, { 1 }, 0);
        for (int i = 0; i < 40; ++i)
            same = same && b.trim(true, likeText) == 0;
        same = same && b.trim(true, text) == 0;
        check("all else is left alone", same);
    }
    {
        // The cost: 30 s of 100 players and 60 people, 15 times a second.
        std::vector<std::string> q;
        std::vector<std::uint64_t> players, people;
        for (int i = 1; i <= 100; ++i)
            players.push_back(i);
        for (int i = 1; i <= 60; ++i)
            people.push_back(0x100000000ull | i);
        std::uint32_t seq = 0;
        for (int t = 0; t < 450; ++t)
        {
            q.push_back(batch(false, ++seq, players, 0));
            q.push_back(batch(true, ++seq, people, 0));
        }
        auto ms = [](auto f) {
            const auto t = std::chrono::steady_clock::now();
            f();
            return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t).count();
        };
        std::size_t before = 0, after = 0, dropped = 0;
        const double full = ms([&] { decodeAll(q, before); });
        const double trim = ms([&] { dropped = trimAll(q); });
        const double rest = ms([&] { decodeAll(q, after); });
        check("72,000 poses: 2,560 are left", dropped == 72000 - 160 * K);
        check("and the bytes handed to Lua", after * 20 < before);
        std::printf("bytes for Lua %zu -> %zu; decode %.0f ms -> look %.0f + decode %.0f ms\n", before, after, full, trim, rest);
    }
    std::printf("%d checks, %d failed\n", checks, failed);
    return failed ? 1 : 0;
}
