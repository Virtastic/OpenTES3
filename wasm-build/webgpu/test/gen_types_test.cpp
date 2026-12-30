// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The frozen types of the WebGPU engine rebuild (gen/gen_types.hpp): the layouts are static_asserts in the header;
// here is what a default value means, and that everything handed over can go to another thread (plain copies).
#include "../gen/gen_types.hpp"
#include "check.hpp"

#include <type_traits>

using namespace omw::gen;

static_assert(kFrozen && kVersion == 1);
static_assert(std::is_trivially_copyable_v<GpuGroupMatrices> && std::is_trivially_copyable_v<GpuFrameBlock2>
    && std::is_trivially_copyable_v<GpuLight> && std::is_trivially_copyable_v<GpuGroupLights>
    && std::is_trivially_copyable_v<GpuDrawArgs> && std::is_trivially_copyable_v<Mesh>
    && std::is_trivially_copyable_v<LightReach> && std::is_trivially_copyable_v<View>);
static_assert(std::is_nothrow_move_constructible_v<WorldChanges> && std::is_copy_constructible_v<WorldChanges>);

int main()
{
    const WorldChanges none;
    CHECK(none.empty());
    WorldChanges c;
    c.refined.emplace_back();
    CHECK(!c.empty());
    c = {};
    c.everythingLeft = true;
    CHECK(!c.empty());

    GroupHandle a, b;
    a.slot = b.slot = 3;
    a.serial = 1;
    b.serial = 2;
    CHECK(!(a == b)); // a slot used again is another group

    const Group g;
    CHECK(g.bounds.max[0] < g.bounds.min[0]); // empty
    CHECK(g.sphere.r < 0);
    CHECK(g.ignoredLight == kNone);
    CHECK(Part().finer.empty()); // step 1 draws Part::mesh
    CHECK(Answer().state == Readiness::Waiting); // the old path draws it until somebody says otherwise
    const GroupsInView v;
    CHECK(v.farDepth < v.nearDepth); // must not widen the shadow maps' range
    CHECK(View().samples == 1);

    return CHECK_DONE();
}
