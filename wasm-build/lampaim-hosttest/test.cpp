// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1178: where an interior's shadows fall (openmw/components/sceneutil/lampaim.hpp).
#include <cstdio>

#include <components/sceneutil/lampaim.hpp>

using namespace SceneUtil::LampAim;

static int failures = 0;
#define CHECK(c)                                                                                                       \
    do                                                                                                                 \
    {                                                                                                                  \
        if (!(c))                                                                                                      \
        {                                                                                                              \
            ++failures;                                                                                                \
            std::printf("FAIL line %d: %s\n", __LINE__, #c);                                                           \
        }                                                                                                              \
    } while (0)

static float degrees(const Vec& a, const Vec& b)
{
    return std::acos(std::min(1.f, std::max(-1.f, dot(a, b)))) * 57.29578f;
}

static Sum lampsAt(const Vec& at, std::initializer_list<Vec> lamps, float strength = 0.8f)
{
    Sum s;
    s.begin(at);
    for (const Vec& l : lamps)
        s.add(l, strength, 448.f);
    return s;
}

int main()
{
    const float highest = std::asin(sHighest) * 57.29578f;
    // One lamp to the east, a little above: the light comes from the east, not lower than 35 degrees.
    const Sum east = lampsAt({ 0, 0, 64 }, { { 150, 0, 90 } });
    CHECK(east.any());
    CHECK(east.direction().x > 0.7f && std::abs(east.direction().y) < 0.2f && std::abs(east.direction().z - sLowest) < 1e-4f);
    // A lamp under a high ceiling keeps its own height; right overhead it stops at 80 degrees, short of the axis swap.
    CHECK(lampsAt({ 0, 0, 64 }, { { 100, 0, 300 } }).direction().z > 0.85f);
    CHECK(std::abs(lampsAt({ 0, 0, 64 }, { { 0, 0, 300 } }).direction().z - 1.f) > 0.01f);
    CHECK(lampsAt({ 0, 0, 64 }, { { 26, -20, 300 } }).direction().z <= sHighest + 1e-4f && highest < 81.f);
    // Two equal lamps on opposite sides cancel out: Morrowind's own direction. From a lower floor: never from below.
    CHECK(degrees(lampsAt({ 0, 0, 64 }, { { 150, 0, 64 }, { -150, 0, 64 } }).direction(), diagonal()) < 5.f);
    CHECK(lampsAt({ 0, 0, 64 }, { { 100, 0, -200 } }).direction().z >= sLowest - 1e-4f);
    // The torch in the player's own hand counts for nothing, whichever way they turn; the lamp on the wall still does.
    CHECK(!lampsAt({ 0, 0, 64 }, { { 25, 15, 80 } }).any());
    CHECK(degrees(lampsAt({ 0, 0, 64 }, { { 25, 15, 80 }, { 150, 0, 90 } }).direction(), east.direction()) < 0.1f);
    // Out of reach, dark or negative: no lamp.
    CHECK(!lampsAt({ 0, 0, 0 }, { { 449, 0, 0 } }).any());
    CHECK(!lampsAt({ 0, 0, 0 }, { { 150, 0, 0 } }, 0.f).any());
    CHECK(!lampsAt({ 0, 0, 0 }, { { 150, 0, 0 } }, -1.f).any());

    // Past two lamps on either side of a corridor. No lamp is picked or dropped, so what is asked for has no steps: a
    // quarter of the way, a quarter of the change. And the light turns with it slowly, running (4 units a frame) too.
    const auto corridor = [](float x) { return lampsAt({ x, 0, 64 }, { { -300, 120, 160 }, { 300, -120, 160 } }); };
    float coarse = 0.f, fine = 0.f, shown = 0.f;
    for (float x = -500.f; x < 500.f; x += 4.f)
        coarse = std::max(coarse, degrees(corridor(x).direction(), corridor(x + 4.f).direction()));
    for (float x = -500.f; x < 500.f; x += 0.25f)
        fine = std::max(fine, degrees(corridor(x).direction(), corridor(x + 0.25f).direction()));
    CHECK(fine < 1.5f && fine < coarse / 4.f);
    Aim run;
    run.reset();
    for (int i = 0; i <= 250; ++i)
    {
        const Vec before = run.now();
        run.update(corridor(-500.f + 4.f * i), 0.016f);
        if (i > 20) // past the entry's quarter second
            shown = std::max(shown, degrees(run.now(), before));
    }
    CHECK(shown < 4.f);

    // Entering a room: at once. Standing there: exactly still, also while the lamps ask for a little less than 10 degrees.
    Aim aim;
    aim.reset();
    CHECK(degrees(aim.now(), diagonal()) < 0.1f);
    Sum none;
    none.begin({ 0, 0, 0 });
    aim.update(none, 0.016f); // the first frame: the lamps are not in the scene yet
    CHECK(degrees(aim.now(), diagonal()) < 0.1f);
    for (int i = 0; i < 20; ++i)
        aim.update(east, 0.016f);
    CHECK(degrees(aim.now(), east.direction()) < 0.1f);
    const Vec still = aim.now();
    const Sum near = lampsAt({ 0, 0, 64 }, { { 150, 20, 90 } });
    CHECK(degrees(near.direction(), east.direction()) > 3.f && degrees(near.direction(), east.direction()) < 10.f);
    for (int i = 0; i < 100; ++i)
        aim.update(i % 2 ? near : east, 0.016f);
    CHECK(aim.now().x == still.x && aim.now().y == still.y && aim.now().z == still.z);

    // To the other side of a lamp: eased, there within 2.5 seconds, then still again.
    const Sum west = lampsAt({ 300, 0, 64 }, { { 150, 0, 90 } });
    float step = 0.f;
    int arrived = 0;
    for (int i = 1; i <= 200; ++i)
    {
        const Vec before = aim.now();
        aim.update(west, 0.016f);
        step = std::max(step, degrees(before, aim.now()));
        if (!arrived && aim.now().x == west.direction().x)
            arrived = i;
    }
    CHECK(step < 10.f);
    CHECK(arrived > 40 && arrived < 156);
    // Out of every lamp's reach, and while the game is paused: it holds.
    const Vec held = aim.now();
    aim.update(none, 0.016f);
    aim.update(east, 0.f);
    CHECK(aim.now().x == held.x && aim.now().z == held.z);

    std::printf("%d failure(s), corridor asked %.2f (4 units) %.2f (0.25 units), shown %.2f degrees; turn %.2f degrees a frame, there after %d frames\n", failures, coarse, fine, shown, step, arrived);
    return failures ? 1 : 0;
}
