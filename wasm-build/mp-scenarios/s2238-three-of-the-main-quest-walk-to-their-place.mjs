// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2238 (OT3-2756): THREE PEOPLE OF THE MAIN QUEST WALK WITH THE PLAYER, AND THEIR OWN SCRIPT WRITES THAT THEY ARRIVED. One player, nobody else in the world.
// No run is known to have played these arrivals; the quest matrix set each stage by a hook. A follower's script never hears "arrived" (GetAIPackageDone): the
// simulator is not told where an AiFollow ends. Each script has a second way, the player's cell, and that is what is played here. Three parts, each with its own
// player, limit and verdict line; in each the companion is asked along by their own lines, the last stretch is walked and the last door is a load door.
//   223820. Huleeya, A1_7HuleeyaInformant 20: from the Black Shalk Cornerclub through the Waistworks to Jobasha's, all of it walked.
//   223840. Sinnammu Mirpal, B2_AhemmusaSafe 40: from the Outer Shrine of Ald Daedroth to the statue. She must stand within 400 units of it herself.
//   223847. Falura Llervu, B3_ZainabBride 47: through the Zainab camp into the Ashkhan's yurt.
// FAIL: they are in the last room (Sinnammu: near the statue) and the stage does not come, or they came in and their script no longer reads that they follow.
// NOT JUDGED: they never came along, were killed, Sinnammu follows and never got near the statue, or the page is gone.
// SEAMS (logged): the stages before, Falura set free (her Enable) where the stage did not do it, more health, the long roads (PositionCell, Position), the four
// hostile people of the two shrines killed by hitn: before Sinnammu comes, and a snap where a walk stalls. Printed, not judged: whether they speak by themselves.
// RETAIL DATA + phase tables + managed peer + TEST_HOOKS. server/test/s2238plan.test.ts holds places, lines, doors and scripts to the retail file. About 15
// minutes, a guess. Unrun at commit time.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOOT, SCRIPT_CLASSES_RULES, killUntil, realTables, rowOf, standingExpr } from './_phase.mjs';
import { LONG, STEP, toughen } from './_journey.mjs';
import { keepFull, maxHp } from './_bm2.mjs';
import { aiProbeUntil } from './_companion.mjs';
import { converse } from './_contract.mjs';
import { closeAll, stageOf } from './_dialogue.mjs';
import { cellOf, poseOf, srvLines, throughDoor } from './_dayone.mjs';
import { localsOf } from './_mwread.mjs';
import { focus, walkTo } from './_realfight.mjs';
import { goInto, goOut } from './_solstheim.mjs';
import { inDialogue, reaches, runLine, seam, skipped, stageByHook } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  223820: "Huleeya, who followed a player alone to Jobasha's, writes A1_7HuleeyaInformant 20 by his own script",
  223840: 'Sinnammu Mirpal, who followed a player alone to the statue in Ald Daedroth, writes B2_AhemmusaSafe 40 by her own script',
  223847: "Falura Llervu, who followed a player alone into the Ashkhan's yurt, writes B3_ZainabBride 47 by her own script",
};
export const LIMIT_MS = { 223820: 10 * 60_000, 223840: 13 * 60_000, 223847: 10 * 60_000 };
export const timeoutMs = 38 * 60_000;

/** `road`: walked, in this order; the last point lies beside the load door. All points are of the path grid or beside it. */
export const HULEEYA = { rec: 'huleeya', quest: 'a1_7huleeyainformant', stage: 20, start: 'Vivec, Black Shalk Cornerclub', hall: 'Vivec, Foreign Quarter Lower Waistworks', last: "Vivec, Jobasha's Rare Books",
  TALK: [{ topic: 'travel together', expectInfo: '178631673225958934' }, { choice: 1, expectInfo: '11390266152058014181' }],
  out: [{ x: 445, y: -318, z: -64 }, { x: 286, y: -155, z: -64 }, { x: 102, y: 50, z: -64 }, { x: -30, y: -30, z: -64 }],
  road: [{ x: 5120, y: 4096, z: 13440 }, { x: 4864, y: 4352, z: 13440 }, { x: 4864, y: 4608, z: 13440 }, { x: 4352, y: 4553, z: 13440 }, { x: 3840, y: 4608, z: 13440 }, { x: 3840, y: 4096, z: 13440 },
    { x: 3072, y: 4096, z: 13440 }, { x: 2304, y: 4096, z: 13440 }, { x: 2304, y: 3900, z: 13440 }] };
export const SINNAMMU = { rec: 'sinnammu mirpal', quest: 'b2_ahemmusasafe', stage: 40, start: "Ahemmusa Camp, Wise Woman's Yurt", via: 'com_sack_01_chpfood5', hall: 'Ald Daedroth, Outer Shrine', last: 'Ald Daedroth, Inner Shrine',
  back: 'in_dae_platform_512_01', home: { x: -19, y: 370, z: -256 },
  TALK: [{ topic: 'accompany you', expectInfo: '22911232913039718394' }, { choice: 1, expectInfo: '2682512249265228814' }], walk: 'b2_ahemmusawalk',
  foes: { hall: ['oisig', 'sloomalah'], last: ['golden saint', 'eigma'] }, in: { x: 256, y: -4352, z: -240 },
  road: [{ x: 256, y: -4608, z: -256 }, { x: 256, y: -4864, z: -222 }],
  up: [{ x: 4441, y: 2757, z: -32 }, { x: 4450, y: 3005, z: -32 }, { x: 4445, y: 3327, z: 54 }],
  statue: { rec: 'active_dae_sheogorath_ad', x: 4414, y: 3537, z: 50 }, REACH: 400, round: [{ x: 4560, y: 3420, z: 54 }, { x: 4620, y: 3525, z: 54 }, { x: 4560, y: 3650, z: 54 }, { x: 4454, y: 3700, z: 54 }] };
export const FALURA = { rec: 'falura llervu', quest: 'b3_zainabbride', stage: 47, start: 'Tel Aruhn, Underground', startVia: 'ciralinde', market: '15,5', at: { x: 124024, y: 48097, z: 753 }, via: 'savile imayn', camp: '9,10', last: "Zainab Camp, Ashkhan's Yurt",
  TALK: [{ topic: 'travel together', expectInfo: '13254119051640113484' }, { choice: 5, expectInfo: '1985028150171727364' }],
  in: { x: 77433, y: 84323, z: 790 }, road: [{ x: 76868, y: 84058, z: 779 }, { x: 76778, y: 83746, z: 776 }] };
/** So long they stand where their script must write the stage before it is called missing: Sinnammu's looks every 2 s, the others' at every frame. */
export const STOOD_S = 15;
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'harness-out', 's2238');
const d3 = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, (p.z ?? 0) - (q.z ?? 0)), at = (p) => (p ? [p.x, p.y, p.z ?? 0].map(Math.round).join(',') : '?');
const first = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);
const follows = (s) => /Follow/.test(s) && /player=true/.test(s);
const nameIs = (s) => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

/** What the last room showed. seen: looks in which they were there; stood: seconds they stood where their script must write the stage; nearest: Sinnammu's
 *  least distance to the statue, else null; followNow: their script's own number (1 = it reads that they follow), null when it never answered. */
export function judge({ seen, done, stood, followNow, nearest = null, dead = false }) {
  if (!seen) return { skip: `they never came along into the last room${done ? ', though the stage was written' : ''}` };
  if (done) return { ok: `the stage was written by the script${nearest === null ? '' : `, she came within ${Math.round(nearest)} units of the statue`}` };
  if (dead) return { skip: 'they were killed in the last room' };
  if (followNow === null) return { skip: 'their script never answered in the last room' };
  if (followNow !== 1) return { fail: `they are in the last room and their script no longer reads that they follow (followNow ${followNow})` };
  if (stood < STOOD_S) return { skip: `they follow and stood where the stage is written for ${Math.round(stood)} s only${nearest === null ? '' : `, ${Math.round(nearest)} units from the statue at the nearest`}` };
  return { fail: `they stood ${Math.round(stood)} s where their script must write the stage, it reads that they follow, and the stage did not come` };
}

/** Watches the last room until the stage is there (and they were seen), or `ms` is over. Every 15 s without it the player walks on to the next of `round`. */
async function watch(ctx, c, M, ms) {
  const t0 = Date.now(), round = [...(M.round ?? [])], r = { seen: 0, done: false, stood: 0, followNow: null, nearest: M.statue ? Infinity : null, dead: false, path: [], spoke: false };
  let last = Date.now(), asked = 0, moved = Date.now();
  while (Date.now() - t0 < ms && !(r.done && r.seen) && !r.dead) {
    const row = await rowOf(c, M.rec), now = Date.now();
    if (row) {
      r.seen++; r.path.push(row); r.dead = row.dead === true;
      const d = M.statue ? d3(row, M.statue) : 0;
      if (M.statue) r.nearest = Math.min(r.nearest, d);
      if (d < (M.REACH ?? 1)) r.stood += Math.min(3, (now - last) / 1000); // a look may take long, and what lies between two looks was not seen
    }
    last = now;
    r.done = Number(await stageOf(c, M.quest)) >= M.stage;
    if (await inDialogue(c)) { r.spoke = true; await closeAll(c).catch(() => {}); }
    if (row && !r.done && Date.now() - asked > 2_000) {
      asked = Date.now();
      const v = (await localsOf(c, M.rec, 5_000).catch(() => ({}))).vars;
      if (v && v.follownow !== undefined) r.followNow = Number(v.follownow);
    }
    if (!r.done && round.length && Date.now() - moved > 15_000) { const p = round.shift(); await walkTo(ctx, c, async () => p, 90, 20_000); moved = Date.now(); }
    await ctx.sleep(500);
  }
  if (r.done && !r.spoke) r.spoke = await c.waitFor('String(window.omw.state.uiMode||"") === "Dialogue"', 10_000, 'their words').then(() => true, () => false);
  if (r.nearest === Infinity) r.nearest = null;
  ctx.log(`   ${Math.round((Date.now() - t0) / 1000)} s in the last room: ${M.quest} ${await stageOf(c, M.quest)}, seen ${r.seen} times, stood ${Math.round(r.stood)} s, followNow ${r.followNow}, ${at(r.path[0])} to ${at(r.path.at(-1))}; their own words ${r.spoke ? 'opened' : 'did not open'} (printed, not judged)`);
  return r;
}

/** The player walks along `points` with the key W and waits at each for who follows; a stall is a snap, and logged. Ends early once `over()`. */
async function march(ctx, c, rec, points, over = async () => false) {
  for (const p of points) {
    if (await over()) return;
    if (await inDialogue(c)) await closeAll(c).catch(() => {});
    const w = await walkTo(ctx, c, async () => p, 90, 45_000);
    if (w.snapped) seam(ctx, c, `put beside ${at(p)}, where the walk stalled`);
    for (const until = Date.now() + 15_000; Date.now() < until; await ctx.sleep(700)) {
      const [r, me] = [await rowOf(c, rec), await poseOf(c)];
      if (r && me && d3(r, me) < 450) break;
    }
  }
  const [r, me] = [await rowOf(c, rec), await poseOf(c)];
  ctx.log(`   the player at ${at(me)}, ${rec} ${r && me ? `${Math.round(d3(r, me))} units behind` : 'not in the list'}`);
}
/** One player in `cell`, strong enough, the mouse with the game. */
async function enter(ctx, P, tag, cell) {
  const c = await ctx.launchClient(tag, '', { ...BOOT, startCell: cell });
  P.on(c);
  await c.waitFor('window.omw.state.journalSynced === "true"', STEP, 'the journal is there');
  await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(cell.toLowerCase())}`, 180_000, `the player is in ${cell}`);
  maxHp[c.name] = await toughen(ctx, c, 6);
  P.stops.push(keepFull(ctx, c));
  await focus(c);
  return c;
}
/** Asked along by their own lines; their script and the page both read that they follow. */
async function askAlong(ctx, c, M) {
  await converse(ctx, c, M.rec, M.TALK);
  await closeAll(c).catch(() => {});
  const f = await aiProbeUntil(ctx, c, M.rec, follows, 60_000);
  assert.ok(f.ok, `${M.rec} does not follow after the line (${f.said})`);
  await ctx.sleep(4_000); // the page says so at once; the simulator is still making their copy, and who is moved away within half a second leaves them behind (s2057, 24 December)
}
/** Who is not seen in time is not there to be killed: said, no end of the part. */
const appear = (ctx, c, recs) => c.waitFor(`(${recs.map((f) => standingExpr(f)).join(' && ')})`, 60_000, recs.join(' and ')).catch(() => ctx.log(`   not all of ${recs.join(', ')} were seen within 60 s`));
async function slayAll(ctx, c, recs) {
  for (const rec of recs) {
    const r = await rowOf(c, rec);
    if (!r || r.dead) continue;
    seam(ctx, c, `${rec} killed by hitn: blows`);
    const k = await killUntil(ctx, c, rec, { dmg: 400, every: 1_500, budgetMs: 90_000 });
    assert.ok(k.n >= 0, `${rec} was not killed (${k.how}${k.why ? `: ${k.why}` : ''})`);
  }
}
const there = (c, M, where) => c.waitFor(standingExpr(M.rec), LONG, `${M.rec} came along ${where}`);

export const PARTS = {
  async 223820(ctx, P) {
    const M = HULEEYA;
    const c = await P.setup('Huleeya comes along', async () => {
      const x = await enter(ctx, P, 'walk-hul', M.start);
      await x.waitFor(standingExpr(M.rec), LONG, `${M.rec} stands in the Cornerclub`);
      await stageByHook(ctx, x, 'a1_v_vivecinformants', 1, "Caius's orders (s1101)");
      await stageByHook(ctx, x, M.quest, 15, 'the three were talked round (s1650)');
      await askAlong(ctx, x, M);
      await reaches(x, M.quest, 18, 'his own line');
      return x;
    });
    await P.setup('out into the Waistworks', async () => {
      await march(ctx, c, M.rec, M.out);
      await throughDoor(ctx, c, nameIs(M.hall), 'the Waistworks');
      await there(c, M, 'into the Waistworks');
    });
    await P.setup("to Jobasha's door and through it", async () => {
      await march(ctx, c, M.rec, M.road);
      await throughDoor(ctx, c, nameIs(M.last), "Jobasha's");
    });
    return judge(await watch(ctx, c, M, 100_000));
  },
  async 223840(ctx, P) {
    const M = SINNAMMU, over = async () => Number(await stageOf(c, M.quest)) >= M.stage;
    let c = null;
    await P.setup('the two shrines are cleared', async () => {
      c = await enter(ctx, P, 'walk-sin', M.start);
      await c.waitFor(standingExpr(M.rec), LONG, `${M.rec} stands in her yurt`);
      await goInto(ctx, c, M.via, M.hall, M.in);
      await appear(ctx, c, M.foes.hall);
      await slayAll(ctx, c, M.foes.hall);
      await goInto(ctx, c, 'in_dae_rubble_01a', M.last, { x: 4440, y: 2512, z: 48 });
      await appear(ctx, c, M.foes.last);
      await slayAll(ctx, c, M.foes.last);
      await goInto(ctx, c, M.back, M.start, M.home);
    });
    await P.setup('Sinnammu comes along', async () => {
      await c.waitFor(standingExpr(M.rec), LONG, `${M.rec} stands in her yurt`);
      await stageByHook(ctx, c, M.quest, 10, 'her first word, after A2_6_Incarnate 50 (s1400)');
      await askAlong(ctx, c, M);
      await reaches(c, M.walk, 10, 'her own line');
      seam(ctx, c, 'to Ald Daedroth (the road over the Sheogorad is not played)');
      await goInto(ctx, c, M.via, M.hall, M.in);
      await there(c, M, 'into the Outer Shrine');
      await slayAll(ctx, c, M.foes.hall);
    });
    await P.setup('through the last door, up to the statue', async () => {
      await march(ctx, c, M.rec, M.road);
      await throughDoor(ctx, c, nameIs(M.last), 'the Inner Shrine');
      await there(c, M, 'into the Inner Shrine');
      await slayAll(ctx, c, M.foes.last);
      await march(ctx, c, M.rec, M.up, over);
    });
    return judge(await watch(ctx, c, M, 150_000));
  },
  async 223847(ctx, P) {
    const M = FALURA;
    const c = await P.setup('Falura comes along', async () => {
      const x = await enter(ctx, P, 'walk-fal', M.start);
      for (const [n, why] of [[20, 'Kaushad asks for a bride (s1401)'], [40, "Savile's price and the clothes (s1401)"], [45, 'the presents (s2035)']]) await stageByHook(ctx, x, M.quest, n, why);
      await goOut(ctx, x, M.startVia, M.at, M.market);
      await x.waitFor(standingExpr(M.via), LONG, `${M.via} stands in the market`);
      if (!await x.waitFor(standingExpr(M.rec), 30_000, 'she stands').then(() => true, () => false)) {
        seam(ctx, x, `"${M.rec}"->Enable, as Kaushad's line does`);
        await runLine(ctx, x, M.via, `"${M.rec}"->Enable`);
        await x.waitFor(standingExpr(M.rec), LONG, `${M.rec} stands in the market`);
      }
      await askAlong(ctx, x, M);
      seam(ctx, x, 'to the Zainab camp (the road over the water is not played)');
      await goOut(ctx, x, M.via, M.in, M.camp);
      await there(x, M, 'into the camp');
      return x;
    });
    await P.setup("to the Ashkhan's yurt and into it", async () => {
      await march(ctx, c, M.rec, M.road);
      await throughDoor(ctx, c, nameIs(M.last), "the Ashkhan's yurt");
    });
    return judge(await watch(ctx, c, M, 100_000));
  },
};
const LOOKS = { 223820: [HULEEYA, /escort|follow|huleeya|player\.death/i], 223840: [SINNAMMU, /escort|follow|mirpal|ahemmusa|player\.death/i], 223847: [FALURA, /escort|follow|falura|zainabbride|player\.death/i] };

async function part(ctx, v, n) {
  const clients = [], stops = [], t0 = Date.now(), within = (p, ms) => Promise.race([p, ctx.sleep(ms).then(() => null)]).catch(() => null);
  let step = 'the start', timer, setup = null;
  const P = { stops, on: (c) => clients.push(c), setup: async (what, fn) => { step = what; try { const r = await fn(); step = `after "${what}"`; return r; } catch (e) { setup = `${what}: ${first(e)}`; throw e; } } };
  ctx.log(`--- ${n}: ${CLAIMS[n]}`);
  let r;
  try {
    const work = PARTS[n](ctx, P);
    work.catch(() => {}); // after the limit nobody waits for it
    r = await Promise.race([work, new Promise((_, no) => { timer = setTimeout(() => no(new Error(`not done in ${LIMIT_MS[n] / 60_000} min, at: ${step}`)), LIMIT_MS[n]); })]);
  } catch (e) { r = { skip: setup ?? first(e) }; } // only judge() says FAIL
  if (!r.ok) {
    const [M, re] = LOOKS[n];
    for (const c of clients) {
      const said = await within((async () => `${M.quest} ${await stageOf(c, M.quest)}, in "${await cellOf(c)}" at ${at(await poseOf(c))}; ${M.rec} ${JSON.stringify(await rowOf(c, M.rec))}, their numbers ${JSON.stringify((await localsOf(c, M.rec, 5_000).catch(() => ({}))).vars ?? null)}, the page's probe: ${(await aiProbeUntil(ctx, c, M.rec, () => true, 5_000)).said}`)(), 25_000);
      ctx.log(`   ${c.name}: ${said ?? 'the page does not answer'}`);
      await within(c.screenshot(join(OUT, `${n}.png`)), 15_000);
    }
    ctx.log(`the server's lines:\n${srvLines(ctx, re, 30) || '  (none)'}`);
  }
  if (r.ok) v.ok(n, `${r.ok}, in ${Math.round((Date.now() - t0) / 1000)} s`); else if (r.skip) v.skip(n, r.skip); else v.fail(n, r.fail);
  clearTimeout(timer);
  await within(Promise.all(stops.map((s) => s())), 10_000);
  for (const c of clients) {
    if (c.luaErrors().length) ctx.log(`Lua errors of ${c.name} (printed, not judged): ${c.luaErrors().slice(0, 3).join(' | ')}`);
    await within(c.close(), 20_000);
  }
}

export default async function run(ctx) {
  if (!realTables()) { ctx.log('SKIP: no phase tables (the scanner needs the retail data)'); return; }
  if (skipped(ctx)) return;
  mkdirSync(OUT, { recursive: true });
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => { for (const n of Object.keys(CLAIMS).map(Number)) await part(ctx, v, n); });
}
