// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1919 (OT3-3089): over a slow line a blow at an enemy that runs away lands where the player saw it. The server
// tells the simulator whose line is slow (core/lines.ts), by its own clock and only with [rules] forgivenLineMs set; the
// simulator remembers where each NPC stood (mwmp/lagrewind.hpp). The rule is compiled with the host c++ and played with
// a chase; the wiring in combat.cpp is read. The dice, the swing and the real bodies need the game.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { helpFor } from '../src/net/admin/help';
import { TestClient, tmpDataDir } from './helpers';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const MWMP = join(APP, 'mwmp');
const CXX = process.env.CXX || 'c++';
const engine = existsSync(join(MWMP, 'meleelag.hpp')); // not lagrewind.hpp: without it this must fail, not skip
const srcOpts = engine ? {} : { skip: 'openmw/ is not part of the server image' };
const cxxOpts = !engine ? srcOpts
  : spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status !== 0 ? { skip: `no host C++ compiler (${CXX})` } : {};
const PASS = 'peer-secret-lines';

/** A simulator, and two players: one whose page answers a ping after `lateMs`, one at once. What the simulator is told. */
async function told(t: import('node:test').TestContext, rules: Record<string, unknown>, lateMs: number) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, authority: { rttProbeSec: 1 }, rules } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS); // in the world: only such a one is told
  const slow = await TestClient.connect(server.port), near = await TestClient.connect(server.port);
  t.after(() => { slow.close(); near.close(); peer.close(); });
  (slow.ws as unknown as { _autoPong: boolean })._autoPong = false;
  slow.ws.on('ping', (d: Buffer) => { setTimeout(() => { if (slow.ws.readyState === slow.ws.OPEN) slow.ws.pong(d); }, lateMs); });
  const a = await slow.joinAsNew('Farlander'), b = await near.joinAsNew('Neighbour');
  return { server, peer, slow: String(a.playerId), near: String(b.playerId), nearClient: near };
}

test('finding 1919: the simulator is told whose line is slow, as the server measured it, and nobody else\'s', async (t) => {
  const w = await told(t, { forgivenLineMs: 600 }, 300);
  const linesOf = (v: unknown): Record<string, number> => (v as { l?: Record<string, number> }).l ?? {};
  const l = linesOf((await w.peer.waitEvent('PlayerLines', (v) => linesOf(v)[w.slow] !== undefined, 20_000)).value);
  assert.ok(l[w.slow]! >= 0.29 && l[w.slow]! <= 0.6, `${l[w.slow]} s`);
  assert.equal(l[w.near], undefined, 'a good line needs nothing');
});

test('finding 1919: the question whether everything was heard is no measurement of the line', async (t) => {
  const w = await told(t, { forgivenLineMs: 600 }, 0);
  const conn = w.server.roster.get(Number(w.near))!.peer as unknown as { rttSamples: number[]; whenHeard(maxMs: number, then: () => void): void };
  let pings = 0;
  w.nearClient.ws.on('ping', (d: Buffer) => { if (d.length === 8) pings++; });
  await w.nearClient.waitUntil(() => conn.rttSamples.length > 0, 'a measurement');
  const before = conn.rttSamples.length, asked = pings;
  for (let i = 0; i < 20; i++) await new Promise<void>((r) => { conn.whenHeard(5_000, r); });
  await new Promise((r) => { setImmediate(r); });
  const more = conn.rttSamples.length - before, measured = pings - asked;
  assert.ok(more <= measured + 1, `${more} times noted, ${measured} pings (and one may have been on its way)`);
});

test('finding 1919: the setting is the most that is forgiven, and 0 (the default) says nothing at all', async (t) => {
  const { LineClock, forgivenLines } = await import('../src/core/lines');
  const one = (ms: number | undefined, most: number, system?: boolean) => forgivenLines([{ id: 7, system, peer: { lineMs: ms } }], most)['7'];
  assert.equal(one(300, 0), undefined);
  assert.equal(one(300, 600), 0.3);
  assert.equal(one(2000, 250), 0.25, 'a page that answers late gets no more than the setting');
  assert.equal(one(2000, 99_999), 0.6);
  assert.equal(one(99, 600), undefined);
  assert.equal(one(undefined, 600), undefined);
  assert.equal(one(300, 600, true), undefined, 'the simulator itself');
  const c = new LineClock();
  for (const ms of [900, 40]) c.note(ms);
  assert.equal(c.ms, undefined, 'two answers are not a line yet');
  for (const ms of [900, 900, Number.NaN, 900]) c.note(ms);
  assert.equal(c.ms, 40, 'one quick answer among slow ones is what the line can do');
  for (let i = 0; i < 6; i++) c.note(300 + i);
  assert.equal(c.ms, 300, 'and it is forgotten after half a minute');
  assert.match(helpFor('rules', 'forgivenLineMs')?.text ?? '', /0 \(default\): off/);
  const w = await told(t, {}, 300);
  await new Promise((r) => { setTimeout(r, 6000); });
  await assert.rejects(w.peer.waitEvent('PlayerLines', () => true, 500));
});

const DRIVER = `
#include "lagrewind.hpp"
#include "meleelag.hpp"
#include <cstdio>
#include <limits>
static int failed = 0, checks = 0;
#define CHECK(x) do { ++checks; if (!(x)) { ++failed; std::printf("line %d: %s\\n", __LINE__, #x); } } while (0)
using namespace MWMP;
constexpr float REACH = 128.f, HALVES = 58.f, SIN = 60.f / 90.f;
// An enemy runs north from t = 2 at 'speed' until 'stop'; the simulator has 20 frames a second. The player keeps 'keep' u
// behind the picture, which is 'line' and 'buffer' old, faces it, and strikes every 0.4 s. How many blows in a hundred land.
static float runner(float t, float speed, float stop) { return speed * std::max(0.f, std::min(t, stop) - 2.f); }
static int land(float speed, float line, float buffer, float said, float keep, bool rewind)
{
    Trail trail;
    int blows = 0, hits = 0;
    double next = 4;
    for (int i = 0; i < 20 * 12; ++i)
    {
        const double t = i / 20.0;
        const float y = runner(static_cast<float>(t), speed, 100.f);
        trail.add(t, 0.f, y, 0.f);
        if (t < next)
            continue;
        next = t + 0.4;
        ++blows;
        const float me = runner(static_cast<float>(t) - line - buffer, speed, 100.f) - keep;
        const float reach = REACH + meleeLagSlack(speed);
        const bool plain = y - me - HALVES < reach;
        const float span = forgivenLine(said) + LagRewind::kPictureMost;
        const bool seen = rewind && forgivenLine(said) > 0.f && trail.lately(t, span, 0.f, y, 0.f, [&](float x, float yy, float) {
            return yy - me - HALVES < REACH + MeleeLag::kBase && inMeleeArc(x, yy - me, 0.f, 1.f, SIN, MeleeLag::kBase);
        });
        if (plain || seen)
            ++hits;
    }
    return hits * 100 / blows;
}
int main()
{
    // The finding: 250 ms each way, the enemy flees at 300 u/s, 100 u off on the screen.
    CHECK(land(300.f, 0.5f, 0.15f, 0.5f, 100.f, false) == 0);
    CHECK(land(300.f, 0.5f, 0.15f, 0.5f, 100.f, true) == 100);
    CHECK(land(300.f, 0.5f, 0.3f, 0.5f, 100.f, true) == 100); // the picture as old as it gets
    CHECK(land(150.f, 0.5f, 0.3f, 0.5f, 100.f, true) == 100);
    // Out of reach on the screen is out of reach: 260 u off, whatever runs.
    CHECK(land(300.f, 0.5f, 0.15f, 0.5f, 260.f, true) == 0);
    // Whoever stands still gives a slow line nothing, and a line that claims seconds has no more than the most.
    CHECK(land(0.f, 0.5f, 0.15f, 0.5f, 240.f, true) == 0);
    CHECK(forgivenLine(5.f) == LagRewind::kLineMost && forgivenLine(0.05f) == 0.f && forgivenLine(-1.f) == 0.f);
    CHECK(forgivenLine(std::numeric_limits<float>::quiet_NaN()) == 0.f && forgivenLine(std::numeric_limits<float>::infinity()) == 0.f);

    const auto any = [](float, float, float) { return true; };
    Trail t;
    Spot s;
    CHECK(!t.at(1, s) && !t.lately(1, 1.f, 0, 0, 0, any));
    for (int i = 0; i < 100; ++i)
        t.add(10 + i * 0.05, 0.f, i * 15.f, 0.f);
    CHECK(t.at(14.525, s) && std::abs(s.y - 90.5f * 15.f) < 0.5f); // between two places
    CHECK(!t.at(12, s)); // not known that far back
    // Never a place further than kMostShift from where it is now, and never one older than the span.
    CHECK(!t.lately(14.95, 0.95f, 0.f, 99 * 15.f, 0.f, [](float, float y, float) { return y < 99 * 15.f - 256.f; }));
    CHECK(t.lately(14.95, 0.95f, 0.f, 99 * 15.f, 0.f, [](float, float y, float) { return y < 99 * 15.f - 230.f; }));
    CHECK(!t.lately(14.95, 0.3f, 0.f, 99 * 15.f, 0.f, [](float, float y, float) { return y < 99 * 15.f - 120.f; }));
    // Through a door it leaves no way behind it; a place that is not a number is none.
    t.add(15, 5000.f, 0.f, 0.f);
    CHECK(!t.at(14.9, s) && t.at(15, s) && s.x == 5000.f);
    t.add(15.1, std::numeric_limits<float>::quiet_NaN(), 0.f, 0.f);
    CHECK(t.newest() == 15);
    // Many frames a second do not shorten what is remembered.
    Trail fast;
    for (int i = 0; i < 240; ++i)
        fast.add(i / 120.0, i * 1.f, 0.f, 0.f);
    CHECK(fast.at(239 / 120.0 - LagRewind::kLineMost - LagRewind::kPictureMost, s));
    std::printf("%d checks, %d failed\\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
`;

test('finding 1919: a blow at an enemy that runs away lands over a slow line, within its bounds', cxxOpts, () => {
  const dir = tmpDir('lagrewind-');
  try {
    writeFileSync(join(dir, 'main.cpp'), DRIVER);
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX, ['-std=c++20', '-I', MWMP, join(dir, 'main.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(bin, [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('finding 1919: the simulator uses it for a player\'s blow at an NPC only, and still asks for sight', srcOpts, () => {
  const read = (...p: string[]): string => readFileSync(join(APP, ...p), 'utf8');
  const cc = read('mwmechanics', 'combat.cpp');
  const from = cc.indexOf('bool avatarSawInReach(');
  assert.ok(from > 0);
  const saw = cc.slice(from, cc.indexOf('getHitContact(const MWWorld::Ptr& actor', from));
  srcMatch(saw, /if \(line <= 0\.f \|\| MWMP::isAvatar\(body\)\)\s*return false;/, 'never against a player');
  srcMatch(saw, /line \+ MWMP::LagRewind::kPictureMost/);
  const contact = cc.slice(cc.indexOf('std::pair<MWWorld::Ptr, osg::Vec3f> getHitContact('), cc.indexOf('bool friendlyHit('));
  srcMatch(contact, /return seen = whyNot && avatarSawInReach\(/, 'an avatar\'s swing only');
  assert.ok(contact.indexOf('world->getLOS(actor, target)') > contact.indexOf('!sawIt()'), 'sight of where it is now is asked after it');
  srcMatch(read('mwclass', 'npc.cpp'), /if \(!MWMechanics::avatarSawInReach\(ptr, victim, MWMechanics::getMeleeWeaponReach\(ptr, weapon\)\)\s*&& !MWMechanics::isInMeleeReach\(/);
  srcMatch(read('mwmechanics', 'actors.cpp'), /if \(keepsTrails && actor\.getPtr\(\)\.isInCell\(\)\)/);
  srcMatch(read('mwmp', 'puppets.cpp'), /float lineOfAvatar\(ESM::RefNum avatar\)\s*\{\s*if \(sPlayerLines\.empty\(\) \|\| !isAvatar\(avatar\)\)\s*return 0\.f;/);
  const lua = readFileSync(join(APP, '..', '..', 'files', 'data', 'scripts', 'mp', 'avatars.lua'), 'utf8');
  srcMatch(lua, /MP_PlayerLines = function\(data\) if mp\.isSystem\(\) then M\.applyLines\(data\) end end/);
});
