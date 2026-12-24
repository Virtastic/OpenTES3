// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2237 (OT3-3456, finding 2464): WHO FOLLOWS YOU IS SENT ON BY HIS OWN SCRIPT, AND WALKS. One player, nobody else in the world: with a friend beside
// them the friend's page sent the same order again and hid the fault (s2060). Two parts, each with its own player, limit and verdict line.
//   2464. Urvel Dulni, TR_ShrineDead 50 to 60. The player asks him along in the temple (his own lines), takes him into the Temple Shrine and kills the five
//         Profane (their script writes 50). He speaks by himself, walks up to the shrine and down again, and dulniScript writes 60. No hook writes 50 or 60.
//   2464105. Rigmor Halfhand, BM_Trial 105. He admits his crime and follows (his own line, 60); outside, at 105, rigmorScript walks him to the wolves' pen, and
//         on into it once he has arrived.
// FAIL: he stands where he was sent off, or the word that he arrived never reached his script. NOT JUDGED: he never came along, never spoke, or the page is gone.
// MUST BE RED ON 65b8c54f (and on the live 8093645c, script classes on), which have the fault: the server ended the following and dropped the walk. A pass
// there means this scenario proves nothing.
// SEAMS (logged): the stages before, the letter, the trips (PositionCell, Position), more health, blows by hitn:, 105 (Heart-Fang's verdict; his wolves are not enabled).
// Printed, not judged: Rigmor's second walk, through the fence of the pen.
// RETAIL DATA with Tribunal and Bloodmoon + phase tables + managed peer + TEST_HOOKS. server/test/s2237plan.test.ts holds places, lines and scripts to the
// retail files. About 8 minutes, a guess. Unrun at commit time.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOOT, SCRIPT_CLASSES_RULES, realTables, rowOf, standingExpr } from './_phase.mjs';
import { LONG, STEP, give, toughen } from './_journey.mjs';
import { keepFull, maxHp } from './_bm2.mjs';
import { aiProbeUntil } from './_companion.mjs';
import { converse } from './_contract.mjs';
import { closeAll, stageOf } from './_dialogue.mjs';
import { cellOf, poseOf, snapTo, srvLines } from './_dayone.mjs';
import { localsOf } from './_mwread.mjs';
import { goInto, goOut, skipWithoutBloodmoon } from './_solstheim.mjs';
import { inDialogue, reaches, seam, skipped, stageByHook } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  2464: 'Urvel Dulni walks up to the shrine and down again for a player alone, and TR_ShrineDead 60 is written by his script',
  2464105: 'Rigmor Halfhand, who followed a player alone, walks to the pen at BM_Trial 105, and his script hears that he is there',
};
export const LIMIT_MS = { 2464: 10 * 60_000, 2464105: 9 * 60_000 };
export const timeoutMs = 25 * 60_000;

export const DULNI = { rec: 'urvel dulni', quest: 'tr_shrinedead', office: 'Mournhold Temple: Office of the Lord Archcanon', via: 'in_mh_int_center_01', shrine: 'Old Mournhold: Temple Shrine', in: { x: 1840, y: -2146, z: -173 },
  lich: 'lich_profane_unique', TALK: [{ topic: 'travel together', expectInfo: '2091021750732311715' }, { choice: 1, expectInfo: '18372162080003293' }], legs: [{ x: 2190, y: -2471 }, { x: 1900, y: -2146 }], REACH: 256 };
export const RIGMOR = { rec: 'rigmor halfhand', quest: 'bm_trial', hut: "Skaal Village, Rigmor's Hut", via: 'com_chest_11_clothing', letter: 'bk_bmtrial_unique', out: { x: -157896, y: 211796, z: 3052 }, cell: '-20,25',
  TALK: [{ topic: 'investigate a crime', expectInfo: '27611331103032161' }], legs: [{ x: -159112, y: 209704 }, { x: -159960, y: 209424 }] };
/** He is at a place within this: a walk ends short of its goal, and he is seen about once a second. */
export const NEAR = 150;
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'harness-out', 's2237');
const d2 = (p, q) => Math.hypot(p.x - q.x, p.y - q.y), at = (p) => (p ? [p.x, p.y, p.z ?? 0].map(Math.round).join(',') : '?');
const first = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);
const follows = (s) => /Follow/.test(s) && /player=true/.test(s);

/** path: [{ x, y }] as he was seen from the moment he was sent off; heard: his script went on after the first arrival; done: the end that is judged was
 *  reached. `legs`: the places he must have been at, in this order. { ok } | { fail } | { skip }. */
export function judge({ path, heard, done, legs, dead = false }) {
  if (!path.length) return { skip: 'he was not seen after he was sent off' };
  const moved = Math.max(...path.map((p) => d2(p, path[0])));
  let from = 0, missed = null;
  for (const [i, q] of legs.entries()) {
    const n = path.slice(from).findIndex((p) => d2(p, q) <= NEAR);
    if (n < 0) { missed = `he was never at place ${i + 1} (${at(q)}): ${Math.round(Math.min(...path.slice(from).map((p) => d2(p, q))))} units away at the nearest`; break; }
    from += n;
  }
  if (done && !missed) return { ok: `he walked, at most ${Math.round(moved)} units from where he was sent off` };
  if (dead) return { skip: `he was killed (${missed ?? 'on the last way'})` };
  if (done) return { fail: `his script went on, but ${missed}` };
  if (moved < 60) return { fail: `he stands at ${at(path.at(-1))} and does not walk: finding 2464` };
  return { fail: heard ? `his script heard of the first arrival and the end did not come${missed ? `; ${missed}` : ''}` : `he walked ${Math.round(moved)} units and his script never heard that he arrived${missed ? `; ${missed}` : ''}` };
}

/** Watches him until `done(vars)` or `ms` is over. */
async function watch(ctx, c, rec, done, ms) {
  const path = [], t0 = Date.now();
  let vars = {}, over = false, dead = false, asked = 0;
  while (Date.now() - t0 < ms && !over && !dead) {
    const row = await rowOf(c, rec);
    if (row) { path.push({ x: row.x, y: row.y, z: row.z }); dead = row.dead === true; }
    if (await inDialogue(c)) await closeAll(c).catch(() => {});
    if (Date.now() - asked > 2_000) { asked = Date.now(); vars = (await localsOf(c, rec, 5_000).catch(() => ({}))).vars ?? vars; }
    over = await done(vars);
    await ctx.sleep(500);
  }
  return { path, vars, done: over, dead, secs: Math.round((Date.now() - t0) / 1000) };
}
/** One player in `cell`, strong enough. */
async function enter(ctx, P, tag, cell) {
  const c = await ctx.launchClient(tag, '', { ...BOOT, startCell: cell });
  P.on(c);
  await c.waitFor('window.omw.state.journalSynced === "true"', STEP, 'the journal is there');
  await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(cell.toLowerCase())}`, 180_000, `the player is in ${cell}`);
  maxHp[c.name] = await toughen(ctx, c, 6);
  P.stops.push(keepFull(ctx, c));
  return c;
}

export const PARTS = {
  async 2464(ctx, P) {
    const M = DULNI;
    const c = await P.setup('Dulni comes along', async () => {
      const x = await enter(ctx, P, 'sent-dul', M.office);
      await x.waitFor(standingExpr(M.rec), LONG, `${M.rec} stands in the office`);
      await stageByHook(ctx, x, M.quest, 40, "Gavas Drin's orders (s715)");
      await converse(ctx, x, M.rec, M.TALK);
      await closeAll(x).catch(() => {});
      const f = await aiProbeUntil(ctx, x, M.rec, follows, 60_000);
      assert.ok(f.ok, `he does not follow after his line (${f.said})`);
      seam(ctx, x, 'into the Temple Shrine (the walk through the sewers is not played)');
      await goInto(ctx, x, M.via, M.shrine, M.in);
      await x.waitFor(standingExpr(M.rec), LONG, `${M.rec} came along into the shrine`);
      return x;
    });
    await P.setup('the five Profane', async () => {
      seam(ctx, c, 'the five Profane killed by blows');
      const none = () => c.logMatches(new RegExp(`mpTestHit: no victim for .*"${M.lich}"`)).length, n0 = none();
      for (const until = Date.now() + 180_000; none() === n0 && Number(await stageOf(c, M.quest)) < 50; await ctx.sleep(1_000)) {
        assert.ok(Date.now() < until, `${M.lich} still stands after 180 s of blows`);
        await c.cmd(`hitn:${M.lich}:600`);
      }
      await reaches(c, M.quest, 50, "the fifth one's death (profaneScript)");
    });
    // Beside the player he speaks at once; else they go to him, as anybody would.
    await P.setup('he speaks at the shrine', async () => {
      const speaks = (ms) => c.waitFor('window.omw.state.uiMode==="Dialogue"', ms, `${M.rec} speaks by himself (dulniScript, TR_ShrineDead 50)`);
      if (await speaks(15_000).then(() => true, () => false)) return;
      const r = await rowOf(c, M.rec);
      assert.ok(r, 'he is not in the room');
      ctx.log(`   he is at ${at(r)}, the player at ${at(await poseOf(c))}: the player goes to him`);
      await snapTo(ctx, c, { x: r.x + 100, y: r.y, z: r.z + 20 }, { cell: M.shrine, within: 200, what: 'his side' });
      await speaks(LONG);
    });
    const w = await watch(ctx, c, M.rec, async () => Number(await stageOf(c, M.quest)) >= 60, 150_000);
    ctx.log(`   ${w.secs} s: ${M.quest} ${await stageOf(c, M.quest)}, his numbers ${JSON.stringify(w.vars)}, he went ${at(w.path[0])} to ${at(w.path.at(-1))}`);
    return judge({ ...w, heard: Number(w.vars.approach) >= 4, legs: M.legs });
  },
  async 2464105(ctx, P) {
    const M = RIGMOR;
    const c = await P.setup('Rigmor comes along', async () => {
      const x = await enter(ctx, P, 'sent-rig', M.hut);
      await x.waitFor(standingExpr(M.rec), LONG, `${M.rec} stands in his hut`);
      await stageByHook(ctx, x, M.quest, 55, "the case up to Risi's word (s722)");
      await give(ctx, x, M.letter, 1);
      await converse(ctx, x, M.rec, M.TALK);
      await reaches(x, M.quest, 60, 'his admission');
      await closeAll(x).catch(() => {});
      const f = await aiProbeUntil(ctx, x, M.rec, follows, 60_000);
      assert.ok(f.ok, `he does not follow after his line (${f.said})`);
      await goOut(ctx, x, M.via, M.out, M.cell);
      await x.waitFor(standingExpr(M.rec), LONG, `${M.rec} came out of the hut with the player`);
      return x;
    });
    await P.setup("Heart-Fang's verdict", () => stageByHook(ctx, c, M.quest, 105, 'sacrifice to the wolves, the Great Hall is not played'));
    let heard = null;
    const w = await watch(ctx, c, M.rec, async (v) => {
      if (Number(v.rigmormove) >= 3) heard ??= Date.now();
      return Number(v.rigmormove) >= 4 || (heard !== null && Date.now() - heard > 30_000);
    }, 240_000);
    ctx.log(`   ${w.secs} s: his numbers ${JSON.stringify(w.vars)}, he went ${at(w.path[0])} to ${at(w.path.at(-1))}; the second walk ${Number(w.vars.rigmormove) >= 4 ? 'ended in the pen' : 'did not end in the pen'} (printed, not judged)`);
    return judge({ ...w, done: heard !== null, heard: heard !== null, legs: M.legs.slice(0, 1) });
  },
};
const LOOKS = { 2464: [DULNI, /escort|dulni|shrinedead|walk_|player\.death/i], 2464105: [RIGMOR, /escort|rigmor|bm_trial|walk_|player\.death/i] };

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
      const said = await within((async () => `${M.quest} ${await stageOf(c, M.quest)}, in "${await cellOf(c)}" at ${at(await poseOf(c))}; ${M.rec} ${JSON.stringify(await rowOf(c, M.rec))}, his numbers ${JSON.stringify((await localsOf(c, M.rec, 5_000).catch(() => ({}))).vars ?? null)}`)(), 25_000);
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
  if (skipWithoutBloodmoon(ctx) || skipped(ctx)) return;
  mkdirSync(OUT, { recursive: true });
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => { for (const n of Object.keys(CLAIMS).map(Number)) await part(ctx, v, n); });
}
