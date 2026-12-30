// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// When a group is recorded and when its recording is void (gen/gen_record_plan.hpp).
#include "../gen/gen_record_plan.hpp"
#include "check.hpp"

#include <map>
#include <random>
#include <set>

using namespace omw::gen;

namespace
{
    // The card: which shapes are on it, and what each recording names. Running one that names something gone is the fault
    // everything here is about.
    struct Card : Recorder
    {
        std::set<std::uint64_t> there;
        std::map<std::uint64_t, int> moved; // how often a shape was uploaded to another place; the old one is gone
        std::map<std::uint32_t, std::vector<std::pair<std::uint64_t, int>>> names;
        std::vector<std::pair<std::uint32_t, bool>> said;
        std::set<std::uint32_t> badSlots;
        std::uint32_t last = 0;
        double clock = 0, perGroup = 1;
        int asked = 0;

        std::uint32_t record(const GroupHandle& h, const std::vector<Part>& parts, std::size_t& from) override
        {
            for (std::size_t k = 0; k < parts.size(); ++k)
            {
                const std::size_t p = (from + k) % parts.size();
                ++asked;
                if (!there.count(parts[p].mesh.geometryId))
                {
                    from = p;
                    return 0;
                }
            }
            clock += perGroup;
            auto& n = names[++last];
            for (const Part& p : parts)
                n.push_back({ p.mesh.geometryId, moved[p.mesh.geometryId] });
            said.push_back({ last, badSlots.count(h.slot) == 0 });
            return last;
        }
        void drop(std::uint32_t number) override { CHECK(names.erase(number) == 1); }
        void takeChecked(std::vector<std::pair<std::uint32_t, bool>>& out) override
        {
            out.clear();
            out.swap(said);
        }
        double nowMs() override { return clock; }
        bool runs(std::uint32_t number)
        {
            const auto it = names.find(number);
            if (it == names.end())
                return false;
            for (const auto& [id, place] : it->second)
                if (!there.count(id) || moved[id] != place)
                    return false;
            return true;
        }
    };

    GroupHandle handle(std::uint32_t slot, std::uint32_t serial = 1)
    {
        GroupHandle h;
        h.slot = slot;
        h.serial = serial;
        return h;
    }
    // What part material says of a group.
    void says(RecordPlan& plan, Readiness state, std::initializer_list<GroupHandle> groups)
    {
        for (const GroupHandle& h : groups)
        {
            Answer a;
            a.group = h;
            a.state = state;
            plan.material(a);
        }
    }
    void enter(WorldChanges& c, GroupHandle h, std::initializer_list<std::uint64_t> geometries)
    {
        c.entered.emplace_back();
        c.entered.back().handle = h;
        for (const std::uint64_t id : geometries)
        {
            c.entered.back().group.parts.emplace_back();
            c.entered.back().group.parts.back().mesh.geometryId = id;
            c.entered.back().group.parts.back().mesh.primitiveId = id + 1000000;
        }
    }
    bool is(const std::vector<Answer>& a, std::initializer_list<std::pair<std::uint32_t, Readiness>> want)
    {
        if (a.size() != want.size())
            return false;
        std::size_t n = 0;
        for (const auto& [slot, state] : want)
        {
            if (a[n].group.slot != slot || a[n].state != state)
                return false;
            ++n;
        }
        return true;
    }

    void life()
    {
        Card card;
        RecordPlan plan;
        std::vector<Answer> out;
        WorldChanges c;
        enter(c, handle(0), { 10, 11 });
        enter(c, handle(1), { 12 });
        enter(c, handle(2), {});
        card.there = { 10, 11 };
        plan.apply(c, card);
        plan.step(card, 100, out);
        CHECK(is(out, { { 2, Readiness::Never } }) && card.asked == 0); // nothing to draw; the others wait for part material
        says(plan, Readiness::Ready, { handle(0), handle(1), handle(2) });
        plan.step(card, 100, out);
        CHECK(out.empty()); // the first is recorded but nobody has looked at it yet
        CHECK(plan.recording(0) == 0 && plan.counts().thisStep == 1);
        plan.step(card, 100, out);
        CHECK(is(out, { { 0, Readiness::Ready } }) && plan.recording(0) != 0 && plan.recording(1) == 0);
        plan.step(card, 100, out);
        CHECK(out.empty()); // told once
        card.there.insert(12);
        plan.step(card, 100, out);
        plan.step(card, 100, out);
        CHECK(is(out, { { 1, Readiness::Ready } }));

        // A shape goes in the middle of a frame: that frame still runs the recording, the next one has none.
        const std::uint32_t was = plan.recording(0);
        says(plan, Readiness::Waiting, { handle(0) });
        CHECK(plan.recording(0) == was);
        card.there.erase(11);
        plan.step(card, 100, out);
        CHECK(is(out, { { 0, Readiness::Waiting } }) && plan.recording(0) == 0 && plan.recording(1) != 0);
        card.there.insert(11);
        plan.step(card, 100, out);
        CHECK(plan.counts().thisStep == 0); // not before part material says so
        says(plan, Readiness::Ready, { handle(0) });
        plan.step(card, 100, out);
        plan.step(card, 100, out);
        CHECK(is(out, { { 0, Readiness::Ready } }) && plan.recording(0) != was);

        // An old handle voids nobody; and all at once.
        says(plan, Readiness::Waiting, { handle(0, 7) });
        plan.step(card, 100, out);
        CHECK(out.empty() && plan.recording(0) != 0);
        says(plan, Readiness::Waiting, { handle(0) });
        plan.step(card, 100, out);
        CHECK(is(out, { { 0, Readiness::Waiting } }));
        says(plan, Readiness::Ready, { handle(0) });
        plan.step(card, 100, out);
        plan.step(card, 100, out);
        CHECK(plan.caughtUp());
        plan.voidedAll();
        CHECK(!plan.caughtUp() && plan.recording(0) != 0);
        plan.step(card, 100, out);
        CHECK(out.size() == 2 && plan.recording(0) == 0 && plan.recording(1) == 0 && !plan.caughtUp());

        // It leaves, and another takes its slot in the same changes.
        plan.step(card, 100, out);
        CHECK(plan.caughtUp());
        WorldChanges d;
        d.left.push_back(handle(1));
        enter(d, handle(1, 2), { 13 });
        plan.apply(d, card);
        CHECK(plan.recording(1) == 0);
        plan.step(card, 100, out);
        CHECK(out.empty()); // the new one waits, as everybody does until told otherwise
        WorldChanges e;
        e.everythingLeft = true;
        plan.apply(e, card);
        plan.step(card, 100, out);
        CHECK(out.empty() && card.names.empty() && plan.counts().groups == 0);
    }

    void faults()
    {
        // The browser finds an error: that group stays old for good, the others do not care.
        Card card;
        RecordPlan plan;
        std::vector<Answer> out;
        WorldChanges c;
        enter(c, handle(0), { 1 });
        enter(c, handle(1), { 2 });
        card.there = { 1, 2 };
        card.badSlots = { 0 };
        plan.apply(c, card);
        says(plan, Readiness::Ready, { handle(0), handle(1) });
        plan.step(card, 100, out);
        plan.step(card, 100, out);
        CHECK(is(out, { { 0, Readiness::Never }, { 1, Readiness::Ready } }));
        const std::uint32_t n = card.last;
        plan.voidedAll();
        plan.step(card, 100, out);
        CHECK(card.last == n + 1 && is(out, { { 1, Readiness::Waiting } }));

        // Void before the browser has answered: its answer is nobody's.
        says(plan, Readiness::Waiting, { handle(1) });
        plan.step(card, 100, out);
        CHECK(plan.recording(1) == 0 && out.empty());
        says(plan, Readiness::Ready, { handle(1) });
        plan.step(card, 100, out);
        CHECK(plan.recording(1) == 0 && out.empty());
        plan.step(card, 100, out);
        CHECK(is(out, { { 1, Readiness::Ready } }));
    }

    void limit()
    {
        Card card;
        RecordPlan plan;
        std::vector<Answer> out;
        WorldChanges c;
        for (std::uint32_t s = 0; s < 10; ++s)
        {
            enter(c, handle(s), { s + 1 });
            card.there.insert(s + 1);
            says(plan, Readiness::Ready, { handle(s) });
        }
        plan.apply(c, card);
        plan.step(card, 3, out);
        CHECK(plan.counts().thisStep == 3 && plan.counts().waiting == 10);
        plan.step(card, 0, out);
        CHECK(plan.counts().thisStep == 1); // never none, or nothing would ever come back
        // Somebody who is void in every frame does not keep the others waiting.
        for (int k = 0; k < 24; ++k)
        {
            says(plan, k % 2 ? Readiness::Ready : Readiness::Waiting, { handle(0) });
            plan.step(card, 0, out);
        }
        CHECK(plan.counts().recorded == 9);
        // Nor does it keep the claimed groups' mask at 0 for ever after the pass has changed.
        plan.voidedAll();
        bool open = false;
        for (int k = 0; k < 40 && !open; ++k)
        {
            says(plan, k % 2 ? Readiness::Ready : Readiness::Waiting, { handle(0) });
            plan.step(card, 0, out);
            open = plan.caughtUp();
        }
        CHECK(open);

        // A group that waits for one part asks about that part alone.
        Card slow;
        RecordPlan waits;
        WorldChanges d;
        enter(d, handle(0), { 1, 2, 3, 4 });
        slow.there = { 1, 2, 4 };
        waits.apply(d, slow);
        says(waits, Readiness::Ready, { handle(0) });
        waits.step(slow, 1, out);
        slow.asked = 0;
        waits.step(slow, 1, out);
        CHECK(slow.asked == 1);
        waits.voidedAll();
        waits.step(slow, 1, out);
        CHECK(waits.caughtUp()); // it was not Ready before, so nobody waits for it
        slow.there.insert(3);
        slow.there.erase(1); // went while it waited: all are asked before it is recorded
        waits.step(slow, 1, out);
        CHECK(slow.last == 0);
    }

    // One who was Ready and has lost its shape as well holds nobody up.
    void owes()
    {
        Card card;
        RecordPlan plan;
        std::vector<Answer> out;
        WorldChanges c;
        for (std::uint32_t s = 0; s < 4; ++s)
        {
            enter(c, handle(s), { s + 1 });
            card.there.insert(s + 1);
            says(plan, Readiness::Ready, { handle(s) });
        }
        plan.apply(c, card);
        plan.step(card, 100, out);
        plan.step(card, 100, out);
        CHECK(out.size() == 4);
        plan.voidedAll();
        card.there.erase(2);
        int steps = 0;
        do
            plan.step(card, 0, out);
        while (++steps < 20 && !plan.caughtUp());
        CHECK(steps == 4 && plan.counts().recorded == 3);
    }

    // Its shape is uploaded to another place while a frame is drawn, and again while the next one is. Part material tells the first
    // loss and then, the group being Waiting already, nothing but that it is Ready.
    void lostTwice()
    {
        Card card;
        RecordPlan plan;
        std::vector<Answer> out;
        WorldChanges c;
        enter(c, handle(0), { 1 });
        card.there = { 1 };
        plan.apply(c, card);
        says(plan, Readiness::Ready, { handle(0) });
        plan.step(card, 100, out);
        plan.step(card, 100, out);
        CHECK(is(out, { { 0, Readiness::Ready } }) && card.runs(plan.recording(0)));
        ++card.moved[1];
        says(plan, Readiness::Waiting, { handle(0) });
        plan.step(card, 100, out);
        CHECK(is(out, { { 0, Readiness::Waiting } }));
        ++card.moved[1];
        says(plan, Readiness::Ready, { handle(0) });
        plan.step(card, 100, out);
        plan.step(card, 100, out);
        CHECK(is(out, { { 0, Readiness::Ready } }) && card.runs(plan.recording(0)));
    }

    // Four thousand frames in which shapes come, go and move at random, with part material answering as GroupAnswers does: no
    // recording that is run names a place that is gone, and at the end everybody who can be drawn is.
    void anyOrder()
    {
        std::mt19937 rnd(7);
        const auto one = [&](std::uint32_t n) { return static_cast<std::uint32_t>(rnd() % n); };
        struct In
        {
            GroupHandle h;
            std::set<std::uint64_t> uses;
            Readiness material = Readiness::Waiting, recording = Readiness::Waiting;
            bool hit = false; // lost something since material was last asked
        };
        Card card;
        card.perGroup = 0.3;
        RecordPlan plan;
        std::vector<Answer> out;
        std::map<std::uint32_t, In> in;
        std::uint32_t serial = 0;
        int wrong = 0, ran = 0;
        for (std::uint64_t id = 1; id <= 40; ++id)
            card.there.insert(id);
        const auto between = [&] {
            for (auto& [slot, g] : in)
            {
                const Readiness was = g.material;
                if (was == Readiness::Ready)
                    g.material = g.hit ? Readiness::Waiting : was;
                else
                    g.material = std::all_of(g.uses.begin(), g.uses.end(), [&](std::uint64_t id) { return card.there.count(id) != 0; })
                        ? Readiness::Ready
                        : Readiness::Waiting;
                g.hit = false;
                if (g.material != was)
                    says(plan, g.material, { g.h });
            }
            plan.step(card, 0.5, out);
            for (const Answer& a : out)
                in[a.group.slot].recording = a.state;
        };
        for (int frame = 0; frame < 4000; ++frame)
        {
            between();
            if (one(3) == 0) // what comes in now is asked about before the next frame
            {
                WorldChanges c;
                const std::uint32_t slot = one(20);
                if (in.count(slot))
                    c.left.push_back(in[slot].h);
                const std::uint64_t a = one(40) + 1, b = one(40) + 1;
                in[slot] = In();
                in[slot].h = handle(slot, ++serial);
                in[slot].uses = { a, b };
                enter(c, in[slot].h, { a, b });
                plan.apply(c, card);
            }
            for (const auto& [slot, g] : in) // what the frame runs
                if (g.material == Readiness::Ready && g.recording == Readiness::Ready)
                {
                    ++ran;
                    wrong += !card.runs(plan.recording(slot));
                }
            // After the submit what went is destroyed; reported while the frame was drawn.
            for (std::uint32_t k = one(3); k > 0; --k)
            {
                const std::uint64_t id = one(40) + 1;
                if (one(3) != 0)
                    ++card.moved[id];
                else if (!card.there.erase(id))
                {
                    card.there.insert(id);
                    continue;
                }
                for (auto& [slot, g] : in)
                    g.hit |= g.uses.count(id) != 0;
            }
        }
        CHECK(wrong == 0 && ran > 1000);
        for (std::uint64_t id = 1; id <= 40; ++id)
            card.there.insert(id);
        for (int k = 0; k < 60; ++k)
            between();
        CHECK(plan.counts().recorded == in.size() && card.names.size() == in.size());
    }

    void order()
    {
        std::vector<std::uint32_t> out;
        drawOrder({ 9, 4, 9, 4, 1 }, out);
        CHECK((out == std::vector<std::uint32_t>{ 0, 2, 1, 3, 4 }));
        drawOrder({}, out);
        CHECK(out.empty());
    }
}

namespace
{
    // Indoors the street is kept, but nobody waits behind it: its groups keep what is recorded and get nothing new.
    void street()
    {
        Card card;
        RecordPlan plan;
        std::vector<Answer> out;
        WorldChanges c;
        enter(c, handle(0), { 1 });
        enter(c, handle(1), { 2 });
        c.entered[0].group.flags |= Group_Paged;
        card.there = { 1, 2, 3 };
        plan.apply(c, card);
        says(plan, Readiness::Ready, { handle(0), handle(1) });
        plan.step(card, 100, out);
        plan.step(card, 100, out);
        const std::uint32_t was = plan.recording(0);
        CHECK(was && plan.recording(1));
        plan.paged(false);
        plan.step(card, 100, out);
        CHECK(plan.recording(0) == was && out.empty());
        plan.voidedAll(); // the room has other maps
        plan.step(card, 100, out);
        CHECK(plan.counts().thisStep == 1);
        plan.step(card, 100, out);
        CHECK(plan.recording(0) == 0 && plan.recording(1) && plan.caughtUp()); // it does not hold up the rest either
        plan.paged(true);
        plan.step(card, 100, out);
        plan.step(card, 100, out);
        CHECK(plan.recording(0));
    }
}

int main()
{
    life();
    street();
    faults();
    limit();
    owes();
    lostTwice();
    anyOrder();
    order();
    return CHECK_DONE();
}
