// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, step 1: world's one answer out of two (gen/gen_join.hpp).
#include "../gen/gen_join.hpp"
#include "check.hpp"

using namespace omw::gen;

int main()
{
    GroupHandle a, b;
    a.slot = 0, a.serial = 1;
    b.slot = 3, b.serial = 1;
    WorldChanges c;
    c.entered.resize(2);
    c.entered[0].handle = a;
    c.entered[1].handle = b;
    JoinedAnswers j;
    j.apply(c);
    std::vector<Answer> out;
    const auto say = [](GroupHandle h, Readiness r) {
        Answer x;
        x.group = h;
        x.state = r;
        return std::vector<Answer>{ x };
    };
    j.tell(JoinedAnswers::Material, say(a, Readiness::Ready));
    j.take(out);
    CHECK(out.empty()); // not recorded yet
    j.tell(JoinedAnswers::Recording, say(a, Readiness::Ready));
    j.take(out);
    CHECK(out.size() == 1 && out[0].group == a && out[0].state == Readiness::Ready);
    j.take(out);
    CHECK(out.empty()); // once
    j.tell(JoinedAnswers::Material, say(a, Readiness::Waiting));
    j.take(out);
    CHECK(out.size() == 1 && out[0].state == Readiness::Waiting);
    j.tell(JoinedAnswers::Recording, say(b, Readiness::Never));
    j.take(out);
    CHECK(out.size() == 1 && out[0].group == b && out[0].state == Readiness::Never);
    // Another group in the slot of the first: an answer for the old one is nobody's, and nothing is left of its state.
    WorldChanges d;
    d.left.push_back(a);
    d.entered.resize(1);
    d.entered[0].handle = a;
    d.entered[0].handle.serial = 2;
    j.apply(d);
    j.tell(JoinedAnswers::Material, say(a, Readiness::Ready));
    j.tell(JoinedAnswers::Recording, say(d.entered[0].handle, Readiness::Ready));
    j.take(out);
    CHECK(out.empty());
    // OT3-2576: the depth pipelines are asked only with their switch, and stand in nobody's way without it. Above all said Ready without them.
    WorldChanges s;
    s.entered.resize(1);
    s.entered[0].handle.slot = 7;
    s.entered[0].handle.serial = 1;
    const GroupHandle fence = s.entered[0].handle;
    j.apply(s);
    j.tell(JoinedAnswers::Depth, say(fence, Readiness::Never));
    j.tell(JoinedAnswers::Material, say(fence, Readiness::Ready));
    j.tell(JoinedAnswers::Recording, say(fence, Readiness::Ready));
    j.take(out);
    CHECK(out.size() == 1 && out[0].group == fence && out[0].state == Readiness::Never);
    WorldChanges e;
    e.everythingLeft = true;
    j.apply(e);
    j.tell(JoinedAnswers::Recording, say(b, Readiness::Ready));
    j.take(out);
    CHECK(out.empty());
    return CHECK_DONE();
}
