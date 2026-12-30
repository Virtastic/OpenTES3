// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2422: DOES AN ARROW REACH ANYBODY IN A ROOM BELOW THE SEA, AND FAR FROM WHERE THE FIRST PLAYER CAME IN? (OT3-1063, findings 2655 and 2656.) S2422_ONLY=265501 plays one part.
//   265501. A shoots at Marasa Aren in the Council Club of Balmora, at -245, from a few steps away. WANTED: the simulator says that the arrow struck her, while she still stood off, and she loses health.
//   265502. A skeleton archer in the same room, against A. WANTED: an arrow of his flies on A's screen, and A is hurt.
//   265503. A shoots up in the flooded hold of a wreck, 700 under the surface. WANTED: as in the original nothing flies on A's page. This is the page's rule only: a shot let through on the simulator
//           would meet the ceiling and write the same line as one held back. The simulator's side is server/test/shotwater2655.test.ts.
//   265601. One player in Seyda Neen, where the simulator's own body is put; A in Ald-ruhn, 120,000 units from there, throws stars almost straight up. They fly ten to thirty seconds. WANTED: they come down
//           (one line of the simulator for each). A star that meets something at once tells nothing: the place is not open, NOT JUDGED.
// RED (the live release): 265501 "victim=none" for every arrow; 265502 he draws and no arrow flies; 265601 not one star comes down. 265503 holds there too: it guards the original's rule.
// NOT JUDGED: she had come close before an arrow was off (whoever stands right before the archer is struck in any case); the archer did not fight; no shot came off; the simulator's own body stands near A.
// HOOKED (logged as SEAM): bow, arrows, stars, skill 100, more health, the places, the archer (scriptspawn:). The draw is the press: hook, which holds the attack as the mouse button does.
// Pinned to the retail files by server/test/s2422plan.test.ts. RETAIL DATA + managed peer + TEST_HOOKS. About 4 minutes a part, a guess. Unrun at commit time.
import assert from 'node:assert/strict';
import { rowOf, standingExpr } from './_phase.mjs';
import { LONG, countOf, poseOf } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { ARROW, BOW, readyBow } from './_sides.mjs';
import { jump, seam } from './_trib.mjs';
import { Unjudged, hurtWithin, players, runParts, strong, until } from './_parts.mjs';
import { HOME, fights } from './_errand.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  265501: 'my arrow strikes somebody in a room below the sea',
  265502: "an enemy archer's arrow flies and strikes me there",
  265503: "an arrow loosed under water does not fly on the shooter's page, as in the original",
  265601: 'what I throw far from the first player comes down again',
};
export const NEEDS = {};
export const ORDER = [265501, 265502, 265503, 265601], EXTRA = [];
export const LIMIT_MS = { 265501: 9 * 60_000, 265502: 9 * 60_000, 265503: 9 * 60_000, 265601: 13 * 60_000 };
export const timeoutMs = 43 * 60_000;

export const MARK = 'marasa aren', ARCHER = 'skeleton archer', STAR = 'steel throwing star';
/** Where A stands in the club; the hook puts the archer 120 to the east of it. */
export const SPOT = { x: 0, y: 225, z: -235 };
export const WRECK = 'Deserted Shipwreck, Lower Level', SUNK = { x: 3930, y: 4673, z: -700 };
export const NEAR = '-2,-9', FAR = '-2,6', OPEN = { x: -13560, y: 52318, z: 2100 };
/** So far from the simulator's own body that the fault shows; so near she may no longer stand; what flies at least this long was not stopped by a roof. */
export const TOO_FAR = 72_000, OFF = 110, IN_THE_AIR_MS = 5_000, LAST_LOOK_MS = 100;

/** The simulator's lines since `mark`. */
const said = (ctx, mark) => ctx.serverLogSince(mark).text.split('\n').flatMap((l) => {
  if (!l.includes('"event":"simpeer.output"')) return [];
  try { const e = JSON.parse(l.slice(l.indexOf('{'))); return Array(e.times ?? 1).fill(String(e.text ?? '')); } catch { return []; }
});
/** What the avatar's shots met, one entry for each: a record id, or "none" for a wall, the ground or the water. */
export const metBy = (lines) => lines.map((l) => /\[mp\] avatar arrow hit: victim=("[^"]*"|\S+) actor=/.exec(l)?.[1]).filter(Boolean).map((s) => s.replace(/"/g, '').toLowerCase());
/** Where the simulator last put its own body, or null when it still is where it started. */
export function idleBody(lines) {
  const m = lines.map((l) => /sim peer moved to .* standing at \((-?\d+),(-?\d+),(-?\d+)\)/.exec(l)).filter(Boolean).at(-1);
  return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
}
const now = (ctx) => ctx.serverLogSince(Infinity).mark;
const flat = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const sentBy = async (c) => Number(await c.eval('window.omw.state.projSent||0')) || 0;
/** One shot of `c` at a point. `last`: what is looked at with the bow drawn, LAST_LOOK_MS before the arrow leaves; its answer comes back. */
async function loose(ctx, c, at, hold = 1_300, last = async () => null) {
  await c.cmd(`face:${Math.round(at.x)},${Math.round(at.y)},${Math.round(at.z)}`);
  await ctx.sleep(400);
  await c.cmd(`press:${hold}`);
  await ctx.sleep(hold - LAST_LOOK_MS);
  const seen = await last();
  await ctx.sleep(LAST_LOOK_MS + 700);
  return seen;
}
const alone = (ctx, P, tag, cell, steps) => P.setup(`one player in ${cell}`, async () => {
  const { cs: [a] } = await players(ctx, P, tag, cell, 1), [stop] = await strong(ctx, P, [a], steps);
  return { a, stop };
});
const bow = async (ctx, c) => { seam(ctx, c, `${BOW}, twenty of ${ARROW}, Marksman 100`); await readyBow(ctx, c); };

async function mine(ctx, P) {
  const { a } = await alone(ctx, P, 's22bow', HOME.cell, 4);
  await P.setup('bow in hand, a few steps from her', async () => {
    await a.waitFor(standingExpr(MARK), LONG, `A sees ${MARK}`);
    await bow(ctx, a);
    await snapTo(ctx, a, SPOT, { within: 60, what: 'the middle of the room' });
    await ctx.sleep(3_000);
  });
  const hp0 = Number((await rowOf(a, MARK))?.hp);
  let shot = 0, struck = false;
  const all = [];
  for (; shot < 6 && !struck; shot++) {
    const she = await rowOf(a, MARK), me = await poseOf(a);
    if (!she || !me) throw new Unjudged(`${MARK} is not seen before arrow ${shot + 1}`);
    const off = (d, when) => {
      if (d < OFF) throw new Unjudged(`${MARK} has come as near as ${Math.round(d)} ${when} arrow ${shot + 1}; so far: ${all.join(', ') || 'no arrow'}`);
      return d;
    };
    const d0 = off(flat(she, me), 'before'), mark = now(ctx);
    // She walks about while the bow is drawn, and whoever is close is struck on the live release too: so once more just before the arrow leaves.
    const then = await loose(ctx, a, { x: she.x, y: she.y, z: she.z + 70 }, 1_300, async () => [await rowOf(a, MARK), await poseOf(a)]);
    if (!then[0] || !then[1]) throw new Unjudged(`${MARK} is not seen as arrow ${shot + 1} leaves`);
    const d = Math.min(d0, off(flat(then[0], then[1]), 'at the release of'));
    const met = await until(ctx, () => { const m = metBy(said(ctx, mark)); return m.length ? m : null; }, 5_000);
    ctx.log(`   arrow ${shot + 1} from ${Math.round(d)} away or more met: ${met ? met.join(', ') : 'nothing the simulator speaks of'}`);
    if (met) all.push(...met);
    struck = !!met?.includes(MARK);
  }
  if (!all.length) throw new Unjudged(`the simulator saw none of ${shot} arrows leave`);
  assert.ok(struck, `${shot} arrows at ${MARK}, none reached her: ${all.join(', ')}`);
  // The first arrow of a skilled archer may still miss by the original's dice; the next ones need not be from afar.
  const hurt = async () => { const r = await rowOf(a, MARK); return !r || r.dead === true || Number(r.hp) < hp0 - 1 ? `${hp0} -> ${r ? r.hp : 'gone'}` : null; };
  let lost = await until(ctx, hurt, 4_000);
  for (let i = 0; i < 6 && !lost; i++) { const s = await rowOf(a, MARK); if (s) await loose(ctx, a, { x: s.x, y: s.y, z: s.z + 70 }); lost = await until(ctx, hurt, 3_000); }
  assert.ok(lost, `arrows strike ${MARK} and she loses no health (${hp0})`);
  ctx.log(`   ${MARK}: ${lost}`);
}

async function theirs(ctx, P) {
  const { a, stop } = await alone(ctx, P, 's22skel', HOME.cell, 4);
  await P.setup('an archer in the room', async () => {
    await snapTo(ctx, a, SPOT, { within: 60, what: 'the middle of the room' });
    await stop();
    seam(ctx, a, `${ARCHER} by the scriptspawn: hook, 120 away`);
    await a.cmd(`scriptspawn:${ARCHER}`);
    await a.waitFor(`Object.values(JSON.parse(window.omw.state.netObjects||"{}")).some((r) => String(r).toLowerCase() === ${JSON.stringify(ARCHER)})`, LONG, 'the archer stands there');
  });
  const flew = '/^arrow:[^:]+:a/.test(String(window.omw.state.projFlownLast||""))';
  const hurt = hurtWithin(ctx, a, 100_000); // from the start: the first arrow may be the one
  if (!(await a.waitFor(flew, 90_000, 'an arrow').then(() => true, () => false))) {
    if (!(await fights(a, ARCHER))) throw new Unjudged('the archer does not fight');
    throw new Error('the archer fights and no arrow of his flies');
  }
  ctx.log(`   on A's screen: ${await a.eval('window.omw.state.projFlownLast')}`);
  const h = await hurt;
  assert.ok(h, "the archer's arrows fly and A is not hurt");
  ctx.log(`   A is hurt: ${h}`);
}

async function sunk(ctx, P) {
  const { a } = await alone(ctx, P, 's22sunk', NEAR, 4); // the health on dry land: on 28 December A drowned in the hold before there was any
  await P.setup('bow in hand, under water', async () => { await bow(ctx, a); await jump(ctx, a, 'fargoth', WRECK, SUNK, 'the flooded hold'); await ctx.sleep(2_000); });
  const me = await poseOf(a), mark = now(ctx), n0 = await sentBy(a);
  if (!(me.z < -200)) throw new Unjudged(`A is at ${Math.round(me.z)}, not deep under the surface at 0`);
  for (let i = 0; i < 4; i++) { const p = await poseOf(a); await loose(ctx, a, { x: p.x + 40, y: p.y, z: p.z + 900 }); }
  await ctx.sleep(3_000);
  const met = metBy(said(ctx, mark)), flown = await sentBy(a) - n0;
  if (!met.length && !flown) throw new Unjudged('no shot came off');
  assert.equal(flown, 0, `${flown} arrows flew under water on A's page`);
  assert.ok(met.every((m) => m === 'none' || m.startsWith('slaughterfish')), `an arrow loosed under water struck ${met.join(', ')}`); // a fish right before the bow is struck in the original too
  ctx.log(`   4 arrows under water, none flew on A's page; the simulator speaks of ${met.length}, which does not tell whether it held them back`);
}

async function faraway(ctx, P) {
  await P.setup('somebody outdoors in Seyda Neen first', () => players(ctx, P, 's22here', NEAR, 1));
  const { a } = await alone(ctx, P, 's22far', FAR, 3);
  await P.setup('stars in hand, under the open sky', async () => {
    await snapTo(ctx, a, OPEN, { cell: FAR, what: 'the open place' });
    const idle = idleBody(said(ctx, 0)), d = idle ? flat(idle, OPEN) : null;
    ctx.log(`   the simulator's own body: ${idle ? `${idle.x},${idle.y}, ${Math.round(d)} from A` : 'where it started, in Seyda Neen'}`);
    if (d !== null && d < TOO_FAR + 5_000) throw new Unjudged(`the simulator's own body is ${Math.round(d)} from A: too near to tell`);
    seam(ctx, a, `ten of ${STAR}, Marksman 100`);
    await a.cmd(`equip:${STAR}:16`);
    for (let i = 0; i < 9; i++) await a.cmd(`give:${STAR}`);
    await a.waitFor(`(window.omw.state.equippedIds||"").includes(${JSON.stringify(STAR)})`, 20_000, "the star in A's hand");
    await a.cmd('setskill:marksman:100');
    await a.cmd('stance:weapon');
    await ctx.sleep(4_000);
  });
  const n0 = await sentBy(a), mark = now(ctx);
  const up = async () => { const p = await poseOf(a); await loose(ctx, a, { x: p.x + 90, y: p.y, z: p.z + 1_100 }); };
  /** What is in A's hand, and how many A has: on 28 December the hand was empty after the first star. */
  const hand = async () => ({ held: String(await a.eval('window.omw.state.equippedIds||""')).includes(STAR), has: await countOf(a, STAR) });
  ctx.log(`   before the first star: ${JSON.stringify(await hand())}`);
  await up();
  await ctx.sleep(IN_THE_AIR_MS);
  const after = await hand();
  ctx.log(`   after the first star: ${JSON.stringify(after)}`);
  if (!after.held && after.has > 0) {
    ctx.log(`   THE HAND IS EMPTY WITH ${after.has} STARS IN THE PACK: what comes while one is held makes a stack of its own (OpenMW's rule, ContainerStore::addImp); taken in hand again`);
    await a.cmd(`equip:${STAR}:16`);
    await a.waitFor(`(window.omw.state.equippedIds||"").includes(${JSON.stringify(STAR)})`, 20_000, 'the stars in hand again');
    await a.cmd('stance:weapon');
    await ctx.sleep(3_000);
  }
  if (metBy(said(ctx, mark)).length) throw new Unjudged('the first star met something at once: no open sky');
  for (let i = 0; i < 3; i++) { await up(); await ctx.sleep(1_500); ctx.log(`   star ${i + 2}: ${JSON.stringify(await hand())}`); }
  const threw = await sentBy(a) - n0;
  if (threw < 3) throw new Unjudged(`only ${threw} of 4 stars left A's hand`);
  const down = () => metBy(said(ctx, mark)).length;
  await until(ctx, () => down() >= threw, 60_000, 1_000);
  ctx.log(`   ${threw} stars thrown, ${down()} came down`);
  assert.ok(down() >= threw - 1, `${threw} stars thrown up, ${down()} came down: the others were taken out of the air`);
}
export const PARTS = { 265501: mine, 265502: theirs, 265503: sunk, 265601: faraway };
const SAID = /avatar arrow hit|avatar use|sim peer moved|phase\.fork|player\.death/i;
export const LOOKS = { 265501: [[], [MARK], SAID], 265502: [[], [ARCHER], SAID], 265503: [[], [], SAID], 265601: [[], [], SAID] };

export default (ctx) => runParts(ctx, NEAR, { id: 's2422', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2422_ONLY);
