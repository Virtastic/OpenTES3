// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2474: WHAT A FRIEND SEES OF A FIGHT NEAR A CELL BORDER. The two mends go together, in one peer image (server and simulator). No party, two players.
//   268801 (OT3-3658, finding 2688). Two nix-hounds bite 160 and 353 units from a border. B stands in their cell and gets every message about them; A stands a step over the border. WANTED: A's page draws at
//          least three of four of the bites that B's page draws. Without the mend about one of three. First, as the control, A stands in their cell too: when A's page draws fewer there as well, NOT JUDGED.
//          Counted only while the biting one is on its side and A on the other.
//   268901 (OT3-3677, finding 2689). An enemy falls while the arm is drawn back. B stands in the next cell but one corner, too far off to be sent poses, hears of the death, and walks nearer. WANTED: the body lies
//          on B's page. Without the mend it stands up there ("swings on its holder, dead here: stood up"). A's page strikes when the pose says that the arm goes up; when the blow is out before the death it is
//          the next person's turn, three in all; then NOT JUDGED.
// NOT PLAYED: the slow line of 2688, where the server folds messages that wait (no way to hold a line back is known here; borderbites2688.test.ts), and what the mend costs with 128 players: that is measured, not played.
// HOW IT IS READ: a bite drawn is the page's own line "swing probe blow+0.25" of that body; where somebody is and whether the arm is up is the pose as the server sent it (__omwActorTap); whether a body lies is what the
//   page's own engine answers to GetHealth: the body is some 17,000 units off, where nobody would see it.
// SEAMS (logged): the ways (Position, snapto:), hitn: for the kill, more health for both.
// RETAIL DATA + phase tables + managed peer + TEST_HOOKS. About 12 and 10 minutes, guesses. Unrun at commit time. server/test/s2474plan.test.ts.
import { SCRIPT_CLASSES_RULES, srvEvents } from './_phase.mjs';
import { HOME as START, away } from './_errand.mjs';
import { placedPose, poseOf } from './_realfight.mjs';
import { SCRATCH } from './_mwread.mjs';
import { seam } from './_trib.mjs';
import { Unjudged, inTree, low, ofPlayer, players, runParts, strong, tablesEnv, until } from './_parts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 55 * 60_000;
export const CLAIMS = { 268801: 'a creature that bites a step over the border is seen to bite', 268901: 'who fell in the middle of a blow lies dead for a friend who comes later' };
export const NEEDS = { 268801: ['server/src/core/actorparts.ts', 'export class BatchParts {'], 268901: ['openmw/files/data/scripts/mp/actors.lua', 'actors.fell[obj.id] = actors.fell[obj.id] or core.getRealTime()'] };
export const { ORDER, EXTRA } = inTree([268801, 268901], NEEDS);
export const LIMIT_MS = { 268801: 24 * 60_000, 268901: 26 * 60_000 };

const CELL = 8192;
/** The two nix-hounds, and where the players stand. A is `over` after the control; the border is x = `line`. */
export const HOUNDS = {
  who: 'nix-hound', cell: '-3,7', next: '-4,7', line: -24576, placed: [{ index: 261835, x: -24416, y: 57905, z: 1168 }, { index: 261833, x: -24223, y: 57791, z: 1153 }],
  inside: { x: -24500, y: 57905, z: 1200 }, over: { x: -24640, y: 57905, z: 1200 }, b: { x: -24330, y: 57990, z: 1200 },
};
/** Who may fall, hostile to everybody and in the one world. `side`: in which corner B waits. */
export const PEOPLE = [
  { who: 'mubdan esurnadarpal', index: 276557, x: 58374, y: 99906, z: 1143, side: [1, 1], z0: 1046 },
  { who: 'zennammu urshumusa', index: 276547, x: 115254, y: 102654, z: 341, side: [-1, -1], z0: 926 },
  { who: 'addarnat assardidairan', index: 276568, x: 56823, y: 79061, z: 657, side: [1, 1], z0: 2740 },
];
/** [deploy] actorCull: nobody farther than this from the middle of a cell is sent its people. */
export const REACH = 14_336;
const STEP_U = 200, STEP_MS = 700, WANTED = 12, SHARE = 0.75, WINDOW_MS = 5 * 60_000;

const gridOf = (p) => [Math.floor(p.x / CELL), Math.floor(p.y / CELL)];
/** From the middle of the cell of `at` to `p`. */
export const fromMiddle = (at, p) => { const [x, y] = gridOf(at); return Math.hypot(p.x - (x + 0.5) * CELL, p.y - (y + 0.5) * CELL); };
/** The place `inward` units, on both axes, from the far corner of the cell that touches that of `w` at a corner only. */
export function cornerSpot(w, inward) {
  const [x, y] = gridOf(w), [sx, sy] = w.side;
  return { x: (x + 0.5 + 1.5 * sx) * CELL - sx * inward, y: (y + 0.5 + 1.5 * sy) * CELL - sy * inward, z: w.z0 };
}
export const FAR_IN = 500, NEAR_IN = 3_000;
/** From `p` to `to` in steps that are no jump (a jump of more than 256 units sends the place's deaths anew). */
export function stepsTo(p, to) {
  const n = Math.max(1, Math.ceil(Math.hypot(to.x - p.x, to.y - p.y) / STEP_U));
  return Array.from({ length: n }, (_, i) => ({ x: p.x + (to.x - p.x) * (i + 1) / n, y: p.y + (to.y - p.y) * (i + 1) / n, z: to.z }));
}
/** The bites the two pages drew: null = as it should be, { skip } or { fail }. */
export function judgeBites({ control, over }) {
  if (control.b < WANTED || over.b < WANTED) return { skip: `too few bites: B's page drew ${control.b} and ${over.b}` };
  if (control.a < SHARE * control.b) return { skip: `A's page draws ${control.a} of ${control.b} bites in their own cell too` };
  return over.a < SHARE * over.b ? { fail: `a step over the border the page drew ${over.a} bites; the page of a friend in the creature's cell drew ${over.b}` } : null;
}
/** Was the arm up as they fell? null, or why not. `up` and `down`: when the poses said so (down: null while it stays up), `died`: the server's word; all in ms of one clock. */
export function moment({ up, down, died }) {
  if (!died) return 'the server has no death';
  if (!up || up >= died) return 'the arm was not up';
  return down !== null && down < died + 150 ? 'the blow was out before the death' : null;
}

const snap = (c, p) => c.cmd(`snapto:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)}`);
const cellIs = async (c) => low(await c.eval('window.omw.state.cell||""'));
const poses = async (c) => JSON.parse(await c.eval('JSON.stringify({ last: (window.__omwActorTap||{}).last||{}, now: Date.now() })'));
const poseHere = async (c, index) => { const v = await poses(c); return placedPose(v.last, index, { now: v.now }); };
/** How many blows of the placed actor `index` this page has drawn so far. */
const drawn = (c, index) => c.logMatches(new RegExp(`L0x${(0x1000000 + index).toString(16)}\\[scripts/mp/puppet\\.lua\\]:\\s+\\[mp\\] swing probe blow\\+0\\.25`)).length;
const jumps = (ctx, id) => srvEvents(ctx, 'player.cell_change', 1e9).filter((e) => e.id === id).length;

/** What the engine of `c` says of the health of `who`; null: it knows nobody of that name. */
async function askHealth(ctx, c, who) {
  const re = new RegExp(`\\[mp\\] mpTestRunResult: ran; ${SCRATCH} = (-?[\\d.]+)`, 'i'), gone = new RegExp(`mpTestRunScript: no ref of ${who}`, 'i'), n = c.logMatches(re).length, g = c.logMatches(gone).length;
  await c.cmd(`mwscript:${who}:Set ${SCRATCH} to GetHealth`);
  const line = await until(ctx, () => c.logMatches(re)[n] ?? (c.logMatches(gone).length > g ? 'gone' : null), 10_000, 150);
  if (!line) throw new Unjudged(`the engine of ${c.name} does not say how ${who} is`);
  return line === 'gone' ? null : Number(re.exec(line)[1]);
}
/** Bites drawn by both pages until B's has enough, while A is in `cell` and the biting one in its own. */
async function bites(ctx, a, b, cell, what) {
  const H = HOUNDS, sum = { a: 0, b: 0 };
  const read = async () => {
    const [at, here] = [await cellIs(a), await poses(b)];
    return H.placed.map(({ index }) => { const p = placedPose(here.last, index, { now: here.now }); return { ok: at === cell && !!p && p.x > H.line, a: drawn(a, index), b: drawn(b, index) }; });
  };
  let was = await read(), off = 0;
  for (const end = Date.now() + WINDOW_MS; Date.now() < end && sum.b < WANTED;) {
    await ctx.sleep(3_000);
    const now = await read();
    now.forEach((x, i) => { if (x.ok && was[i].ok) { sum.a += x.a - was[i].a; sum.b += x.b - was[i].b; } else off++; });
    was = now;
  }
  ctx.log(`   ${what}: A's page drew ${sum.a} bites, B's ${sum.b}; ${off} looks did not count`);
  return sum;
}
/** Runs in the page of A: when the pose of `key` says that the arm goes up, `cmd` at once. Its notes are window.__s2474. */
export function strikeWhenUp(w, key, cmd) {
  const note = w.__s2474 = { up: 0, down: null };
  let was = true; // an arm that is up already is not going up
  const t = w.setInterval(() => {
    const p = ((w.__omwActorTap || {}).last || {})[key];
    if (!p) return;
    const up = (p.fl & 8) !== 0;
    if (!note.up) { if (up && !was) { note.up = p.t; w.omw.send(cmd, 5_000); } } else if (!up && note.down === null) { note.down = p.t; w.clearInterval(t); }
    was = up;
  }, 10);
  return 1;
}

export const PARTS = {
  async 268801(ctx, P) {
    const H = HOUNDS;
    const got = await P.setup('the bites, in their cell and over the border', async () => {
      const { cs: [a, b] } = await players(ctx, P, 'bite', START.cell, 2);
      await strong(ctx, P, [a, b]);
      for (const [c, p] of [[a, H.inside], [b, H.b]]) await away(ctx, c, START.door, { cell: H.cell, at: [p.x, p.y, p.z] }, 'to the nix-hounds');
      if (!await until(ctx, async () => (await Promise.all(H.placed.map((x) => poseHere(b, x.index)))).some(Boolean), 90_000)) throw new Unjudged('no pose of the two nix-hounds comes');
      const control = await bites(ctx, a, b, H.cell, 'A in their cell');
      seam(ctx, a, 'a step over the border by snapto:');
      await snap(a, H.over);
      if (!await until(ctx, async () => await cellIs(a) === H.next, 20_000)) throw new Unjudged(`A is in "${await cellIs(a)}", not over the border`);
      await ctx.sleep(3_000);
      const over = await bites(ctx, a, b, H.next, 'A over the border');
      ctx.log(`   A stands at ${JSON.stringify(await poseOf(a))}`);
      return { a, control, over };
    });
    const said = judgeBites(got);
    if (said?.skip) throw new Unjudged(said.skip);
    ofPlayer(ctx, P, 268801, got.a, said?.fail ?? null, `${got.over.a} of ${got.over.b} bites drawn a step over the border`);
  },

  async 268901(ctx, P) {
    const { b, w } = await P.setup('somebody falls with the arm drawn back, and B was never near', async () => {
      const { cs: [a, b] } = await players(ctx, P, 'lies', START.cell, 2);
      await strong(ctx, P, [a, b]);
      let via = START.door;
      for (const w of PEOPLE) {
        const spot = cornerSpot(w, FAR_IN), cellOf = (p) => gridOf(p).join(',');
        await away(ctx, b, via, { cell: cellOf(spot), at: [spot.x, spot.y, spot.z] }, 'far from the fight');
        await away(ctx, a, via, { cell: cellOf(w), at: [w.x + 110, w.y, w.z + 30] }, `to ${w.who}`);
        via = w.who; // the next way is ordered on somebody both pages know
        const there = await until(ctx, () => poseHere(a, w.index), 60_000);
        if (!there) throw new Unjudged(`no pose of ${w.who} comes to A`);
        if (!((await askHealth(ctx, b, w.who)) > 0)) throw new Unjudged(`${w.who} does not stand on B's page before the fight`);
        const kills = () => srvEvents(ctx, 'world.kill', 1e9).filter((e) => low(e.refId) === w.who), n = kills().length;
        seam(ctx, a, `hitn: at ${w.who} as the arm goes up`);
        await a.eval(`(${strikeWhenUp})(window, ${JSON.stringify(there.key)}, ${JSON.stringify(`hitn:${w.who}:400`)})`);
        const fell = await until(ctx, () => kills()[n], 120_000, 200);
        await ctx.sleep(3_000);
        const note = JSON.parse(await a.eval('JSON.stringify(window.__s2474)')), died = fell ? Date.parse(fell.ts) : 0, no = moment({ ...note, died });
        ctx.log(`   ${w.who}: the arm up ${died - note.up} ms before the death, down ${note.down === null ? 'not in 3 s' : `${note.down - died} ms after it`}${no ? `: ${no}` : ''}`);
        if (!no) return { b, w };
        if (!fell) throw new Unjudged(`${w.who} did not fall`);
      }
      throw new Unjudged('nobody fell with the arm drawn back');
    });
    const health = await P.setup('B hears of it and walks nearer', async () => {
      if (await poseHere(b, w.index)) throw new Unjudged("B's page was sent poses of the fight");
      if (!await until(ctx, async () => await askHealth(ctx, b, w.who) === 0, 15_000, 1_000)) throw new Unjudged(`B's page has not heard that ${w.who} is dead`);
      await ctx.sleep(3_000); // a page takes no blow for a sign of life for 1.5 s after a death
      const id = Number(await b.eval('window.omw.state.playerId||0')), was = jumps(ctx, id), from = await poseOf(b);
      seam(ctx, b, 'nearer by snapto:, in steps, within one cell');
      for (const p of stepsTo(from, cornerSpot(w, NEAR_IN))) { await snap(b, p); await ctx.sleep(STEP_MS); }
      if (!await until(ctx, () => poseHere(b, w.index), 20_000)) throw new Unjudged('no pose of the body comes to B, who is near enough');
      if (jumps(ctx, id) !== was) throw new Unjudged('B was moved by a jump or over a border: the deaths of the place are sent anew then');
      await ctx.sleep(5_000);
      return await askHealth(ctx, b, w.who);
    });
    const stood = b.logMatches(new RegExp(`\\[mp\\] actor ${w.who} swings on its holder, dead here: stood up`, 'i')).length;
    if (health === null) throw new Unjudged(`${w.who} is gone from B's page`);
    ofPlayer(ctx, P, 268901, b, stood || health > 0 ? `${w.who}, dead, ${health > 0 ? `stands on this page with ${health} health` : 'stood up on this page and fell again'}` : null, `${w.who} lies dead on this page too`);
  },
};
export const LOOKS = { 268801: [[], [HOUNDS.who], /simpeer\.|player\.death/], 268901: [[], PEOPLE.map((w) => w.who), /world\.kill|simpeer\.|player\.death/] };

export default (ctx) => runParts(ctx, '-3,-2', { id: 's2474', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2474_ONLY);
