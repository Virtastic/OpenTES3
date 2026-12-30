// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2375: AN ENEMY LED FAR AWAY AND LEFT THERE GOES HOME AGAIN (finding 1796, OT3-2972), [rules] strayMonstersGoHome = true. One player, A, and the mudcrab placed on Seyda Neen's shore (it attacks on
// sight, base Fight 83, no script). A goes on ahead of it, STEP_U units at a time, through the town to the mouth of Addamasartus, 8,500 units away; the engine walks nobody back over more than 7,168.
//   OFF (the control). A leaves it there and is far from both places for longer than the minute of calm: it is still at the cave. Otherwise 179601 and 179602 are NOT JUDGED.
//   ON. 179601: A leads it back to the shore and goes far away. Home is where this fight began, the cave's mouth: a minute after its last foe it is there, put there unseen.
//       179602: A leads it to the shore once more and stays in sight of it, too far for it to attack: it walks off towards the cave by itself.
// RED: it stays where it was left; or it is put there before A's eyes.
// NOT JUDGED: it does not follow A all the way (what it takes for that, a real run has to show), or something kills it.
// HOOKED (logged as SEAM): A's steps (snapto:, onto the ground), more health for A, kept full. The crab's walk is its own.
// THE SWITCH IS ON ot3-jan-walk AND NOT YET HERE: until then the scenario is a SKIP, and NOT JUDGED when it is named (S2375_ONLY=179601).
// NOT PLAYED: one led by a levelled list, a door between, a friend at its home, a restart of the simulator in between (strayhome1796.test.ts, Lua runner "finding 1796").
// Pinned to the retail files by server/test/s2375plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS. About 20 minutes, a guess: the crab's pace decides. Unrun at commit time.
import { RETAIL, SCRIPT_CLASSES_RULES } from './_phase.mjs';
import { toughen } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { actorTapOf, placedPose } from './_realfight.mjs';
import { keepFull, maxHp } from './_bm2.mjs';
import { runLine, seam } from './_trib.mjs';
import { Unjudged, inTree, leftOut, tablesEnv, until, wantedOf } from './_parts.mjs';
import { rulesOff, turn } from './_switch.mjs';
import { verdicts } from './_verdicts.mjs';

export const STRAY = [['rules', 'strayMonstersGoHome', 'false', 'true']];
export const managedPeer = true;
export const serverRules = `${SCRIPT_CLASSES_RULES}\n${rulesOff(STRAY)}`;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 34 * 60_000;
export const CLAIMS = {
  179601: 'an enemy led far away is back where its fight began a minute after everybody has gone',
  179602: 'with somebody in sight it walks that way instead of being put there',
};
const HOMEWARD = ['openmw/files/data/scripts/mp/strayhome.lua', 'function S.judge('];
export const NEEDS = { 179601: HOMEWARD, 179602: HOMEWARD };
export const { ORDER, EXTRA } = inTree([179601, 179602], NEEDS);

const START = "Seyda Neen, Arrille's Tradehouse";
export const CRAB = { rec: 'mudcrab', index: 341046 };
export const SHORE = { x: -15218, y: -67712, z: 200 }; // its own place (s1310)
export const TOWN = { x: -12288, y: -69632, z: 120 }; // the harness's own place to stand up at, on the way
export const MOUTH = { x: -6735, y: -67063, z: 400 }; // outside Addamasartus
/** A stands there while nobody is to be near: beside the cells of both places, and further from each than the 8,192 of the rule. */
export const FAR = { x: -9000, y: -58600, z: 1500 };
/** In sight of the shore, off the line to the cave. */
export const WATCH = { x: -14712, y: -71601, z: 200 };
export const STEP_U = 600, CALM_MS = 60_000, LEFT_U = 1_500, UNSEEN_U = 8_192, ENGINE_U = 7_168;
export const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
/** The point `d` units along the way `points`. */
export function along(points, d) {
  for (let i = 1; i < points.length; i++) {
    const [p, q] = [points[i - 1], points[i]], len = flat(p, q);
    if (d <= len || i === points.length - 1) { const k = Math.min(1, d / len); return { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, z: Math.max(p.z, q.z) }; }
    d -= len;
  }
}
const poseNow = async (a, freshMs = 5_000) => { const { last, now } = await actorTapOf(a); return placedPose(last, CRAB.index, { now, freshMs }); };

/** A goes on ahead of the crab along `points`, whenever it has come near; where its fight began, and where it is at the end. */
async function lead(ctx, a, points) {
  const all = points.slice(1).reduce((n, p, i) => n + flat(points[i], p), 0), t0 = Date.now();
  await snapTo(ctx, a, { x: points[0].x + 250, y: points[0].y, z: points[0].z }, { what: 'beside the crab' });
  const began = await until(ctx, () => poseNow(a), 60_000);
  if (!began || flat(began, points[0]) > 2_500) throw new Unjudged(`the crab is not where it was to be: ${JSON.stringify(began)}`);
  if (!(await until(ctx, async () => { const c = await poseNow(a); return c && flat(c, points[0]) > 60; }, 5_000))) await ctx.sleep(3_000);
  let d = 0, crab = began, again = 0;
  while (d < all) {
    d = Math.min(all, d + STEP_U);
    const to = along(points, d);
    await snapTo(ctx, a, to, { what: `the way, ${Math.round(d)} of ${Math.round(all)}` });
    const came = await until(ctx, async () => { const c = await poseNow(a); if (c) crab = c; return c && flat(c, to) < 350; }, 45_000);
    if (came) { again = 0; continue; }
    if (++again > 3) throw new Unjudged(`the crab does not follow: ${Math.round(flat(crab, to))} units behind A after ${Math.round(d)} of ${Math.round(all)}`);
    // Lost or stuck: back to its side, and on from there.
    const back = { x: crab.x + 200 * Math.sign(to.x - crab.x || 1), y: crab.y, z: Math.max(crab.z + 20, to.z) };
    await snapTo(ctx, a, back, { what: 'beside the crab again' });
    await ctx.sleep(3_000);
    d = Math.max(0, d - STEP_U);
  }
  const far = flat(began, crab);
  ctx.log(`the crab came along ${Math.round(all)} units in ${Math.round((Date.now() - t0) / 1000)} s and is ${Math.round(far)} from where the fight began`);
  if (far <= ENGINE_U + 200) throw new Unjudged(`it is only ${Math.round(far)} from there: the engine itself would walk it back`);
  return { began, at: crab };
}
/** A looks at the place `spot` from a distance, and says how far from it the crab is; null: it is not about. */
async function lookAt(ctx, a, spot) {
  const d = flat(FAR, spot), k = LEFT_U / d;
  await snapTo(ctx, a, { x: spot.x + (FAR.x - spot.x) * k, y: spot.y + (FAR.y - spot.y) * k, z: 600 }, { what: 'in sight of the place' });
  const p = await until(ctx, () => poseNow(a, 3_000), 20_000);
  return p ? Math.round(flat(p, spot)) : null;
}
const told = (ctx) => ctx.serverLogTail(400_000).split('\n').filter((l) => l.includes('left there: home again') && l.includes(CRAB.rec)).length;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const wanted = wantedOf(process.env.S2375_ONLY, ORDER, EXTRA);
  if (!process.env.S2375_ONLY) leftOut(ctx, EXTRA, NEEDS);
  if (!wanted.length) return;
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS), out = [SHORE, TOWN, MOUTH], back = [MOUTH, TOWN, SHORE];
  await v.play(async () => {
    let stop;
    try {
      const a = await v.need('A on the shore, with more health', async () => {
        const c = await ctx.launchClient('stray-a', '', { retail: true, joinTimeoutMs: 420_000, startCell: START });
        await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, 'A settled');
        maxHp[c.name] = await toughen(ctx, c, 5);
        stop = keepFull(ctx, c);
        seam(ctx, c, 'out to the shore by Position, and every step ahead of the crab by snapto:');
        await runLine(ctx, c, 'arrille', `Player->Position ${SHORE.x + 400} ${SHORE.y} ${SHORE.z} 0`);
        await c.waitFor('String(window.omw.state.cell||"") === "-2,-9"', 60_000, 'A is outdoors');
        return c;
      });
      // --- Off.
      await v.need('today: led to the cave and left there, it stays', async () => {
        const { began, at } = await lead(ctx, a, out);
        await snapTo(ctx, a, FAR, { what: 'far away' });
        await ctx.sleep(CALM_MS + 40_000);
        const off = await lookAt(ctx, a, at);
        if (off === null || off > LEFT_U) throw new Error(`with the switch off it is ${off ?? 'not about, or more than a cell'} from where it was left (it was led ${Math.round(flat(began, at))} units)`);
      });
      // --- On.
      await v.need('the switch on', () => turn(ctx, STRAY, true, [a]));
      const one = await v.need('led to the shore, with the switch on', async () => { const r = { ...(await lead(ctx, a, back)), told: told(ctx) }; await snapTo(ctx, a, FAR, { what: 'far away' }); return r; });
      const said = await until(ctx, () => told(ctx) > one.told, CALM_MS + 90_000, 2_000);
      const off = await lookAt(ctx, a, one.began);
      if (said && off !== null && off < LEFT_U) v.ok(179601, `${off} units from where the fight began`);
      else v.fail(179601, `the simulator ${said ? 'says it was put home' : 'said nothing of it'}, and it is ${off ?? 'nowhere near'} units from where the fight began`);
      if (off === null || off >= LEFT_U) return v.skip(179602, 'it is not at the cave to be led once more');
      const two = await v.need('led to the shore once more, with A in sight', async () => { const r = { ...(await lead(ctx, a, back)), told: told(ctx) }; await snapTo(ctx, a, WATCH, { what: 'in sight of the shore' }); return r; });
      let near = flat(two.at, two.began);
      const least = near;
      await until(ctx, async () => { const p = await poseNow(a); if (p) near = Math.min(near, flat(p, two.began)); return least - near > 1_000 || told(ctx) > two.told; }, CALM_MS + 120_000, 1_000);
      ctx.log(`with A in sight it is ${Math.round(least - near)} units nearer to where the fight began`);
      if (told(ctx) > two.told) v.fail(179602, 'it was put home before the eyes of A');
      else if (least - near > 1_000) v.ok(179602, `${Math.round(least - near)} units on its way`);
      else v.fail(179602, `three minutes later it has come ${Math.round(least - near)} units nearer`);
    } finally { await stop?.(); }
  });
}
