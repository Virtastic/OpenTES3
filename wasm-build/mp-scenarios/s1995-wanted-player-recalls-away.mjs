// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1995: A WANTED PLAYER RECALLS AWAY, A FRIEND STAYS IN TOWN (OT3-1063 finding 805). The friend keeps the town
// running on the sim peer, and the guards ran after the thief to the edge of the loaded map and stood there.
//   1. A casts Mark two cells north of Seyda Neen (-2,-7), comes back and readies Recall. B stands beside A.
//   2. A gets a bounty of 6000 (s78: the guards attack on sight). The peer says a guard is after A.
//   3. A casts Recall and is away, still wanted.
//   4. For 75 s B watches that guard, by its own id: it never gets more than 5000 u from where it stood before
//      the crime, and it is still in sight at the end. At a run it covers four times that.
//   5. Nobody has touched B: no health lost, no arrest window.
// ASSUMPTIONS ONLY A RUN CAN CONFIRM: a guard sees A at the start spot within four minutes (s78 needs the same);
// the Recall takes before that guard has killed A.
// Retail data, managed peer, TEST_HOOKS engine. Unrun at commit time.
import assert from 'node:assert/strict';
import { prepareCast } from './_spell.mjs';
import { BOOT, RETAIL, SEYDA, peerLines } from './_phase.mjs';
import { STEP, cellOf, dist, poseOf } from './_journey.mjs';
import { actorTapOf } from './_realfight.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const serverRules = '\n[content]\nenforce = "off"\n';
export const FAR = { x: -12500, y: -53100, z: 512 }, FAR_CELL = '-2,-7';
export const BOUNTY = 6_000, WATCH_MS = 75_000, LEASH = 5_000, FRESH_MS = 10_000;
export const CHASER = /\[mp\] witness (\d+) remembers a crime of avatar /;

/** null when the guard gave up near its post, else why not. `samples`: { at, x, y } while B had it in sight. */
export function gaveUp(home, samples, watchedMs = WATCH_MS) {
  if (!samples.length) return 'B never saw the guard after the Recall';
  const far = Math.max(...samples.map((s) => Math.hypot(s.x - home.x, s.y - home.y)));
  if (far > LEASH) return `the guard ran ${Math.round(far)} u from its post after a player who was gone (finding 805)`;
  const last = samples.at(-1).at;
  if (watchedMs - last > FRESH_MS) return `B lost sight of the guard ${Math.round(last / 1000)} s after the Recall`;
  return null;
}

/** Press the use key until `ok`; the pool is topped up first, as its own claim (s452). */
async function pressUntil(ctx, c, ok, what, tries = 6) {
  for (let i = 0; i < tries; i++) {
    await c.cmd('press:500');
    await ctx.sleep(2_500);
    if (await ok()) return;
    await c.cmd(`setmp:${c.mpPool || 100}`);
    await ctx.sleep(500);
  }
  assert.fail(`${c.name}: ${what} did not happen after ${tries} presses`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const a = await ctx.launchClient('thief-a', '', BOOT), b = await ctx.launchClient('friend-b', '', BOOT);
  for (const c of [a, b]) {
    await c.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, `${c.name}: the peer reports the bars`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: the peer holds the town`);
  }
  const start = await poseOf(a);

  // --- 1. the mark, and back.
  await a.cmd(`snapto:${FAR.x},${FAR.y},${FAR.z}`);
  await a.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(FAR_CELL)}`, 60_000, `A stands in ${FAR_CELL}`);
  await ctx.sleep(3_000);
  await prepareCast(a, ctx, 'mark', 'mysticism');
  const mark = await poseOf(a);
  await pressUntil(ctx, a, async () => Number(String(await a.eval('window.omw.state.selfMagicka||""')).split('/')[0]) < (a.mpPool || 100) - 5, 'the Mark cast');
  await a.cmd(`snapto:${Math.round(start.x)},${Math.round(start.y)},${Math.round(start.z + 8)}`);
  await a.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(SEYDA)}`, 60_000, 'A is back in Seyda Neen');
  await a.cmd('learnspell:recall'); // selects it
  await a.cmd('stance:spell');
  await a.cmd(`setmp:${a.mpPool || 100}`);
  await a.waitFor(`Number(String(window.omw.state.selfMagicka||"").split("/")[0]) >= ${(a.mpPool || 100) - 1}`, STEP, 'the pool is full again');
  await ctx.sleep(3_000);

  // --- 2. the crime. The posts are noted first; the peer's line says which guard went after A. (The probe has one
  // row per record, the nearest body: of the town's three imperial guards it shows one, and another may go.)
  const posts = (await actorTapOf(b)).last;
  const hpB = Number(await b.eval('Number(window.omw.state.hp||"0")'));
  const idA = Number(await a.eval('window.omw.state.playerId'));
  await a.cmd(`bounty:${BOUNTY}`);
  let guard = null;
  for (const until = Date.now() + 240_000; !guard; await ctx.sleep(250)) {
    guard = peerLines(ctx).map((l) => CHASER.exec(l)?.[1]).find(Boolean) ?? null;
    assert.ok(guard || Date.now() < until, 'no guard went after A in four minutes (s78 covers that part)');
  }
  const key = Object.keys(posts).find((k) => k.endsWith(`:${guard}`));
  assert.ok(key, `B had no pose of guard ${guard} before the crime`);
  const home = posts[key];
  ctx.log(`ok 2: guard ${key} is after A #${idA}`);

  // --- 3. gone.
  await pressUntil(ctx, a, async () => (await cellOf(a)) === FAR_CELL, 'the Recall');
  assert.ok(dist(await poseOf(a), mark) < 400, `A landed at ${JSON.stringify(await poseOf(a))}, not at the mark`);
  assert.ok(Number(await a.eval('Number(window.omw.state.bounty||"0")')) >= BOUNTY, 'the bounty is still on A');

  // --- 4 and 5. the friend's view.
  const samples = [];
  for (const t0 = Date.now(); Date.now() - t0 < WATCH_MS; await ctx.sleep(1_000)) {
    const tap = await actorTapOf(b), at = tap.last[key];
    if (at && tap.now - at.t <= FRESH_MS) samples.push({ at: Date.now() - t0, x: at.x, y: at.y });
  }
  const why = gaveUp(home, samples);
  assert.equal(why, null, why ?? '');
  assert.ok(Number(await b.eval('Number(window.omw.state.hp||"0")')) >= hpB, 'B was hurt');
  assert.notEqual(String(await b.eval('window.omw.state.uiMode||""')), 'Dialogue', 'B was arrested for A\'s crime');
  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
  ctx.log('PASS: the guard gave up near its post once the thief had Recalled away, and the friend was left alone');
}
