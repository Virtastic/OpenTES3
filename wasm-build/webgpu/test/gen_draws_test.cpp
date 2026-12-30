// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Part cull's draw arguments (gen/gen_draws.hpp): a buffer that gets only the ranges show() names must, in every frame, draw
// exactly the shapes in view, at places that never move while a group is in.

#include "../gen/gen_draws.hpp"
#include "check.hpp"

#include <map>
#include <random>

using namespace omw::gen;

namespace
{
    GroupHandle handle(std::uint32_t slot, std::uint32_t serial)
    {
        GroupHandle h;
        h.slot = slot;
        h.serial = serial;
        return h;
    }

    // The graphics card's side: knows nothing but what was written.
    struct Card
    {
        std::vector<GpuDrawArgs> buffer;
        std::uint32_t generation = 0;
        std::uint64_t written = 0;

        DrawList::Shown frame(DrawList& list, const std::vector<PartInView>& parts)
        {
            const DrawList::Shown s = list.show(parts);
            if (generation != list.generation())
            {
                generation = list.generation();
                buffer.assign(list.data(), list.data() + list.capacity());
                return s;
            }
            CHECK(s.first + s.count <= buffer.size());
            std::copy(list.data() + s.first, list.data() + s.first + s.count, buffer.begin() + s.first);
            written += s.count;
            return s;
        }
    };

    struct Known
    {
        std::uint32_t serial = 0;
        std::vector<std::uint32_t> shape; // indexCount, 0: not there
        std::vector<std::uint32_t> places;
    };

    bool same(const GpuDrawArgs& a, const GpuDrawArgs& b)
    {
        return a.indexCount == b.indexCount && a.instanceCount == b.instanceCount && a.firstIndex == b.firstIndex
            && a.baseVertex == b.baseVertex && a.firstInstance == b.firstInstance;
    }

    void churn()
    {
        std::mt19937 gen(20261223);
        const auto below = [&](std::uint32_t n) { return std::uint32_t(gen() % n); };
        DrawList list;
        Card card;
        std::map<std::uint32_t, Known> known;
        std::uint32_t serial = 0, indices = 1000, most = 0;
        std::uint64_t drawn = 0;
        for (int frame = 0; frame < 1500; ++frame)
        {
            WorldChanges changes;
            if (frame == 900)
            {
                changes.everythingLeft = true;
                known.clear();
            }
            else
                for (auto it = known.begin(); it != known.end();)
                    if (below(150) == 0)
                    {
                        changes.left.push_back(handle(it->first, it->second.serial));
                        it = known.erase(it);
                    }
                    else
                        ++it;
            if (frame % 100 < 60)
                for (int n = 0; n < 25; ++n)
                {
                    const std::uint32_t slot = below(1500);
                    if (known.count(slot))
                        continue; // also a slot that left just now
                    Known k;
                    k.serial = ++serial;
                    k.shape.assign(1 + below(30), 0);
                    WorldChanges::Enter in;
                    in.handle = handle(slot, k.serial);
                    in.group.parts.resize(k.shape.size());
                    changes.entered.push_back(in);
                    known[slot] = k;
                }
            list.apply(changes);
            most = std::max(most, list.capacity());

            // shapes arrive, and now and then one moves to another place in its arena or goes
            bool ok = true;
            for (auto& [slot, k] : known)
            {
                const GroupHandle h = handle(slot, k.serial);
                std::uint32_t missing = 0;
                for (std::uint32_t p = 0; p < k.shape.size(); ++p)
                {
                    if (below(k.shape[p] ? 200 : 3) == 0)
                    {
                        k.shape[p] = k.shape[p] && below(4) == 0 ? 0 : 3 * ++indices;
                        ok = ok && list.setShape(h, p, k.shape[p], k.shape[p] * 2, std::int32_t(k.shape[p]) - 5000);
                    }
                    missing += k.shape[p] == 0;
                    const std::uint32_t at = list.place(h, p);
                    if (k.places.size() <= p)
                        k.places.push_back(at);
                    ok = ok && k.places[p] == at && at < list.capacity();
                }
                ok = ok && list.complete(h) == (missing == 0);
            }
            CHECK(ok);

            std::vector<PartInView> view;
            std::vector<GpuDrawArgs> want(list.capacity());
            std::uint32_t missing = 0, draws = 0;
            std::uint64_t triangles = 0;
            const bool still = frame % 10 == 9; // nothing in view at all
            for (const auto& [slot, k] : known)
                for (std::uint32_t p = 0; p < k.shape.size(); ++p)
                {
                    GpuDrawArgs& a = want[k.places[p]];
                    ok = ok && a.firstInstance == 0; // nobody else has this place
                    a = { k.shape[p], 0, k.shape[p] * 2, std::int32_t(k.shape[p]) - 5000, 1 };
                    if (k.shape[p] == 0)
                        a.firstIndex = 0, a.baseVertex = 0;
                    if (still || (slot + frame / 7) % 3 != 0)
                        continue;
                    view.push_back({ slot, p });
                    if (k.shape[p] == 0)
                        ++missing;
                    else
                        a.instanceCount = 1, ++draws, triangles += k.shape[p] / 3;
                }
            CHECK(ok);
            const DrawList::Shown s = card.frame(list, view);
            CHECK(s.missing == missing && s.draws == draws && s.triangles == triangles);
            CHECK(card.buffer.size() == want.size());
            std::size_t wrong = 0;
            for (std::size_t i = 0; i < want.size() && i < card.buffer.size(); ++i)
            {
                GpuDrawArgs w = want[i];
                w.firstInstance = 0;
                if (w.indexCount == 0)
                {
                    // free, or without a shape: only that it draws nothing matters
                    wrong += card.buffer[i].instanceCount != 0 || card.buffer[i].indexCount != 0;
                    continue;
                }
                wrong += !same(card.buffer[i], w);
            }
            CHECK(wrong == 0);
            drawn += draws;
        }
        CHECK(most > DrawList::kFirstCapacity); // the buffer had to grow, and nothing moved
        CHECK(drawn > 100000);
        CHECK(card.written > 0);
    }

    void small()
    {
        DrawList list;
        Card card;
        WorldChanges in;
        in.entered.resize(2);
        in.entered[0].handle = handle(5, 1);
        in.entered[0].group.parts.resize(3);
        in.entered[1].handle = handle(0, 1);
        in.entered[1].group.parts.resize(2);
        list.apply(in);
        CHECK(list.generation() == 1 && list.capacity() == DrawList::kFirstCapacity);
        CHECK(!list.complete(handle(5, 1)));
        CHECK(!list.complete(handle(5, 2)) && !list.complete(handle(9, 1)));
        for (std::uint32_t p = 0; p < 3; ++p)
            CHECK(list.setShape(handle(5, 1), p, 30, 90 * p, 7));
        CHECK(list.complete(handle(5, 1)));
        CHECK(!list.setShape(handle(5, 1), 3, 30, 0, 0) && !list.setShape(handle(5, 2), 0, 30, 0, 0));
        CHECK(list.place(handle(5, 1), 3) == kNone && list.place(handle(5, 2), 0) == kNone);

        // named twice, drawn once; a part without a shape and a slot nobody has are counted
        DrawList::Shown s = card.frame(list, { { 0, 0 }, { 5, 1 }, { 5, 1 }, { 40, 0 } });
        CHECK(s.draws == 1 && s.missing == 2 && s.triangles == 10);
        // the same picture again: nothing to write
        s = card.frame(list, { { 5, 1 } });
        CHECK(s.count == 0 && s.draws == 1);
        // one more: one argument to write
        s = card.frame(list, { { 5, 1 }, { 5, 2 } });
        CHECK(s.count == 1 && s.first == list.place(handle(5, 1), 2));
        // the same shape told again is no change
        CHECK(list.setShape(handle(5, 1), 2, 30, 180, 7));
        CHECK(card.frame(list, { { 5, 1 }, { 5, 2 } }).count == 0);
        // a shape that is lost goes off at once
        CHECK(list.setShape(handle(5, 1), 2, 0, 0, 0));
        CHECK(!list.complete(handle(5, 1)));
        s = card.frame(list, { { 5, 1 }, { 5, 2 } });
        CHECK(s.draws == 1 && s.missing == 1);

        // the slot changes hands in one hand-over: the old draws are off although nobody named them
        const std::uint32_t was = list.place(handle(5, 1), 1);
        WorldChanges swap;
        swap.left.push_back(handle(5, 1));
        swap.entered.resize(1);
        swap.entered[0].handle = handle(5, 2);
        swap.entered[0].group.parts.resize(1);
        list.apply(swap);
        CHECK(!list.complete(handle(5, 1)));
        card.frame(list, {});
        CHECK(card.buffer[was].instanceCount == 0 && card.buffer[was].indexCount == 0);

        // everything goes: the buffer is made again, also when it had room
        const std::uint32_t generation = list.generation();
        WorldChanges gone;
        gone.everythingLeft = true;
        list.apply(gone);
        CHECK(list.generation() != generation && list.capacity() == 0);
        CHECK(card.frame(list, {}).count == 0);

        // one group larger than the first buffer
        WorldChanges big;
        big.entered.resize(1);
        big.entered[0].handle = handle(1, 1);
        big.entered[0].group.parts.resize(DrawList::kFirstCapacity * 3);
        list.apply(big);
        CHECK(list.capacity() >= DrawList::kFirstCapacity * 3);
        CHECK(list.place(handle(1, 1), DrawList::kFirstCapacity * 3 - 1) < list.capacity());
    }
}

int main()
{
    churn();
    small();
    return CHECK_DONE();
}
