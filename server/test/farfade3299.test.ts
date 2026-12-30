// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3299: on mid and high a friend was there from one picture to the next, 8,192 units and more away: their body is
// made nearer than the distance at which the land's edge fades people. mwmp/farfade.hpp is the rule, played here behind
// the engine's own lines (actors.cpp updateVisibility, cut out), frame by frame.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const ACTORS = join(APP, 'mwmechanics', 'actors.cpp');
const CXX = process.env.CXX || 'c++';
const srcOpts = existsSync(ACTORS) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(ACTORS) ? srcOpts
  : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };

/** updateVisibility from the distance on: which range counts, who is hidden, how much shows. */
function rule(): string {
  const s = readFileSync(ACTORS, 'utf8');
  const fn = s.slice(s.indexOf('void Actors::updateVisibility('), s.indexOf('void Actors::removeActor('));
  const from = fn.indexOf('        float actorsProcessingRange = ');
  assert.ok(from > 0, 'updateVisibility is not as this test knows it');
  return fn.slice(from);
}

/** Plays `main` (C++) behind the engine's own lines. */
function play(main: string): void {
  const fade = existsSync(join(APP, 'mwmp', 'farfade.hpp')) ? '#include "farfade.hpp"' : 'struct Nothing { void advance(float) {} }; ';
  const driver = `
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <vector>
${fade}
// The body is \`ptr\` itself: its node, its number and the player behind it (0: a townsperson).
struct Ptr { int ref; int player; bool* hidden;
  const Ptr& getRefData() const { return *this; } const Ptr& getCellRef() const { return *this; } int getRefNum() const { return ref; }
  const Ptr* getBaseNode() const { return this; } void setNodeMask(int m) const { *hidden = m == 0; } };
struct Ctrl { float shown = -1; void setVisibility(float v) { shown = v; } };
struct Game { float mActorsProcessingRange = 7168.f; bool mWebFarPlayersLeave = false; };
struct Settings { static Game& game() { static Game g; return g; } };
static float actorProcessingRange(const Ptr&) { return Settings::game().mActorsProcessingRange; } // OT3-3717: actorutil.cpp, farbeasts3717.test.ts
namespace MWRender { constexpr int Mask_Actor = 8; }
static int behind = 0;
namespace MWMP { int playerOfPuppet(int) { return behind; } }
struct Places { bool all = true; bool shows(int) const { return all && behind != 0; } } mFarPlayers;
float mFarPlayersLand = 12288.f;
${fade.startsWith('#') ? 'MWMP::FarFade' : 'Nothing'} mFarFade;
constexpr bool heldInterior = false;

static void updateVisibility(const Ptr& ptr, Ctrl& ctrl, const float dist)
{
${rule()}

// A picture: \`dt\` long, with a body at \`dist\`. How much of it shows; 0 when hidden.
static float picture(float dist, int player = 7, int ref = 1, float dt = 1 / 60.f)
{
    bool hidden = false;
    Ctrl c;
    behind = player;
    mFarFade.advance(dt);
    updateVisibility({ ref, player, &hidden }, c, dist);
    return hidden ? 0.f : c.shown;
}
static void nobody(float s) { for (float t = 0; t < s; t += 0.05f) mFarFade.advance(0.05f); }
static int bad = 0;
#define CHECK(c) do { if (!(c)) { ++bad; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
int main()
{
${main}
    return bad ? 1 : 0;
}
`;
  const dir = tmpDir('farfade-');
  writeFileSync(join(dir, 'd.cpp'), driver);
  const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Werror', '-I', join(APP, 'mwmp'), '-o', join(dir, 'd'), join(dir, 'd.cpp')], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr?.slice(0, 2000));
  const run = spawnSync(join(dir, 'd'), [], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout?.slice(0, 1500));
}

test('OT3-3299: who comes into view in the distance fades in over half a second, once', opts, () => play(`
    // Mid: land 12,288, so the edge fades people from 11,059 on. A body is made at 9,000.
    float before = picture(9000.f), most = before;
    int n = 1;
    for (; before < 1.f && n < 200; ++n)
    {
        const float now = picture(9000.f);
        most = std::max(most, now - before);
        CHECK(now >= before);
        before = now;
    }
    CHECK(most < 0.05f);                                  // never more than a twentieth in one picture
    CHECK(n > 25 && n < 35);                              // half a second at 60 pictures a second
    CHECK(picture(9000.f) == 1.f);
    // New clothes: another body for the same player, three pictures later.
    for (int i = 0; i < 3; ++i) mFarFade.advance(1 / 60.f);
    CHECK(picture(9000.f, 7, 2) == 1.f);
    // They walk nearer and away again: whole all the way.
    for (float d = 9000.f; d > 5000.f; d -= 100.f) CHECK(picture(d, 7, 2) == 1.f);
    for (float d = 5000.f; d < 11000.f; d += 100.f) CHECK(picture(d, 7, 2) == 1.f);
    // The land's edge fades them as it did.
    CHECK(std::fabs(picture(11673.6f, 7, 2) - 0.5f) < 0.01f);
    CHECK(picture(12300.f, 7, 2) == 0.f);
    // Away for a while, and back.
    nobody(3.f);
    CHECK(picture(9000.f, 7, 3) < 0.1f);
    // Somebody who steps out of a door near by is there at once, and stays so when they walk off.
    CHECK(picture(300.f, 8, 4) == 1.f);
    CHECK(picture(9000.f, 8, 4) == 1.f);
    // The long picture in which a place was loaded does not use the fade up.
    nobody(3.f);
    CHECK(picture(9000.f, 9, 5, 4.f) < 0.1f);
    CHECK(picture(9000.f, 9, 5, 4.f) < 0.3f);
    // Without a place among the far ones: hidden, as before; with one, faded in.
    mFarPlayers.all = false;
    CHECK(picture(9000.f, 10, 6) == 0.f);
    mFarPlayers.all = true;
    CHECK(picture(9000.f, 10, 6) < 0.1f);
    // Everybody who is no player: as before.
    CHECK(picture(300.f, 0, 20) == 1.f);
    CHECK(std::fabs(picture(6809.6f, 0, 20) - 0.5f) < 0.01f);
    CHECK(picture(9000.f, 0, 20) == 0.f);
`));

// OT3-3725: nine people want five places, somebody comes nearer, and the sixth was gone from one picture to the next.
test('OT3-3725: who loses a far place fades out over half a second and comes back the same way; off, all is as before', opts, () => play(`
    CHECK(picture(300.f) == 1.f);
    CHECK(picture(9000.f) == 1.f);
    mFarPlayers.all = false;
    CHECK(picture(9000.f) == 0.f);                        // off: gone at once
    nobody(3.f);

    Settings::game().mWebFarPlayersLeave = true;
    float last = 0.f, most = 0.f;
    // so many pictures at \`dist\`, with a place or without; the greatest step goes into \`most\`
    const auto go = [&](int n, bool has, float dist) {
        mFarPlayers.all = has;
        for (int i = 0; i < n; ++i) { const float now = picture(dist); most = std::max(most, std::fabs(now - last)); last = now; }
        return last;
    };
    CHECK(go(1, true, 9000.f) < 0.05f);                   // new out there: from nothing, as OT3-3299
    CHECK(go(35, true, 9000.f) == 1.f);
    const float half = go(15, false, 9000.f);             // the place is lost: a quarter of a second later half is left
    CHECK(half > 0.4f && half < 0.6f);
    CHECK(go(5, true, 9000.f) > half);                    // and won again: on from there, not from nothing and not whole
    CHECK(go(35, true, 9000.f) == 1.f);
    CHECK(go(35, false, 9000.f) == 0.f);                  // gone, and hidden
    CHECK(go(1, true, 9000.f) < 0.05f);
    CHECK(go(35, true, 9000.f) == 1.f);
    // The last tenth of the bodies' own range: half there without a place, whole with one, and no jump between them.
    for (float d = 9000.f; d >= 6809.f; d -= 40.f) go(1, true, d);
    CHECK(go(1, true, 6809.6f) == 1.f);
    CHECK(std::fabs(go(35, false, 6809.6f) - 0.5f) < 0.01f);
    CHECK(go(35, true, 6809.6f) == 1.f);
    CHECK(most < 0.05f);                                  // never more than a twentieth in one picture, in all of this
    // The land's edge, and new clothes (another body, three pictures later), as before.
    CHECK(std::fabs(go(1, true, 11673.6f) - 0.5f) < 0.01f);
    CHECK(go(1, true, 12300.f) == 0.f);
    CHECK(go(1, true, 9000.f) == 1.f);
    for (int i = 0; i < 3; ++i) mFarFade.advance(1 / 60.f);
    CHECK(picture(9000.f, 7, 2) == 1.f);
    // ...and when the body took a quarter of a second to make, and is asked about before the places are given out (addActor).
    for (int i = 0; i < 15; ++i) mFarFade.advance(1 / 60.f);
    mFarPlayers.all = false;
    CHECK(picture(9000.f, 7, 3) > 0.79f);
    mFarPlayers.all = true;
    for (int i = 0; i < 6; ++i) picture(9000.f, 7, 3);
    CHECK(picture(9000.f, 7, 3) == 1.f);
    // Out of a door near by: there at once, place or not. A townsperson: as before.
    CHECK(picture(300.f, 8, 4) == 1.f);
    mFarPlayers.all = false;
    CHECK(picture(300.f, 9, 5) == 1.f);
    CHECK(picture(9000.f, 10, 6) == 0.f);
    CHECK(std::fabs(picture(6809.6f, 0, 20) - 0.5f) < 0.01f);
    CHECK(picture(9000.f, 0, 20) == 0.f);
`));

test('OT3-3299: its clock runs once a frame, before the bodies are looked at', srcOpts, () => {
  const s = readFileSync(ACTORS, 'utf8');
  srcMatch(s, /\n +chooseFarPlayers\(\);\s*mFarFade\.advance\(duration\);/);
  assert.equal(s.split('mFarFade.advance(').length - 1, 1, 'once');
});
