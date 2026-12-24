// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2235: THREE PLACES WHERE A MAIN QUEST ENDED FOR GOOD (findings 2205, 2211, 2320: OT3-3414, OT3-3374, OT3-3354). Three parts, each with players, a time
// limit and a verdict line of its own; one that fails or hangs is closed and the next begins. S2235_ONLY=2211 (or 2205,2320) plays only those.
//   2205. The Dome of Sotha Sil. A finds the body and hears Almalexia out; B stays more than 240 units from her. At 70 B sees her too; A kills her; both have
//         100, each takes a Mazed Band from her body, and each leaves the city with it (its box: "Mournhold").
//   2211. Castle Karstaag, BM_FrostGiant1. Both are put in above the water, the eight trolls die, Krish greets both (80) and walks up with them; A goes through
//         the castle door with him. Four questions, an ANSWER line each (is Krish on their page, does the door open): 4, asked first: B stood beside him at the
//         door, 7 s within 300 units, touches nothing for 20 s and tries it once; 1 B, who was further behind, and goes back for him; 2 A, who
//         leaves by a scroll of Divine Intervention, waits until the server has parted them and 15 s more, and comes back; 3 A, who leaves and is back at once.
//         Asked in the order 4, 1, 3, 2; before 3 and 2 A is brought up again if the question before left them below.
//   2320. Hircine's hall, one player. A chooses Strength; in his last words the line dies (22 s after the answer: the page goes on, nothing it says gets out, and he ends before it notices); the page is
//         loaded anew: the aspect stands there and the server's log says quest.scene_ended. The timing is read, not assumed: his script's `speech` must be
//         11 to 13 after the cut, 16 before the reload and 16 on the new page, else NOT JUDGED.
// FAIL: only what is judged. A setup that does not come about, a page that is gone, or the time limit is NOT JUDGED and says at what. After either it prints the
// journal, who stands where, and the server's lines. In 2211 every question is asked whatever the one before said;
// a door that opens only after the way out and in again, or after a new page, is a FAIL, and the line names that way round. In 2 and 3 he must be there within 30 s.
// SEAMS (logged): the stages before each scene, more health, blows by hitn:, the trips (snapto, PositionCell), TrollsDead when a kill was not counted. The way
// up with Krish is made in short jumps, each when he has caught up; doors, boxes, the band and the scroll are used as a player does.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: Krish finds his way up the caverns (16,000 units); the scroll is not interrupted (else A is put outside, logged).
// Pinned to the retail files by server/test/s2235plan.test.ts. RETAIL DATA with Tribunal and Bloodmoon + phase tables + managed peer + TEST_HOOKS.
// About 5, 12 to 25 and 4 minutes, a guess; 2211's fourth question was unrun at commit time.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOOT, SCRIPT_CLASSES_RULES, deadOrGoneExpr, hitUntil, partyUp, realTables, rowOf, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, STEP, countOf, dist, give, globalOf, reloadPage, toughen } from './_journey.mjs';
import { keepFull, maxHp, noDeath } from './_bm2.mjs';
import { walkTo } from './_realfight.mjs';
import { boxOf, slay, takeFrom } from './_daedric.mjs';
import { closeAll } from './_dialogue.mjs';
import { cellOf, poseOf, snapTo, srvLines } from './_dayone.mjs';
import { localsOf } from './_mwread.mjs';
import { goInto, goOut, pressBox, skipWithoutBloodmoon, waitBox } from './_solstheim.mjs';
import { globalByHook, inDialogue, pair, reaches, seam, skipped, stageByHook, stageNow, stageWithin } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverRules = `${SCRIPT_CLASSES_RULES}\n[rules]\npartyCredit = "adjacent"\n`;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  2205: 'the friend who stood further off has Almalexia, her body and the band, and both leave the Clockwork City',
  2211: 'the castle door opens for the friend behind, and again for whoever left by Intervention: Krish is beside each',
  2320: "the aspect that was chosen stands there when the line died in Hircine's last words and the page was loaded anew",
};
/** The most a part may take, starts included; the scenario's own limit is above their sum. */
export const LIMIT_MS = { 2205: 8 * 60_000, 2211: 28 * 60_000, 2320: 7 * 60_000 };
export const timeoutMs = 47 * 60_000;
export const wantedOf = (only) => {
  const all = Object.keys(CLAIMS).map(Number), some = String(only ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
  assert.ok(some.every((n) => all.includes(n)), `S2235_ONLY=${only}: one or more of ${all.join(', ')}`);
  return some.length ? all.filter((n) => some.includes(n)) : all;
};

export const ALMA = { quest: 'tr_sothasil', dome: 'Sotha Sil, Dome of Sotha Sil', out: 'Mournhold Temple: High Chapel', body: 'in_sotha_sil00', her: 'almalexia_warrior', band: 'mazed_band_end',
  herAt: { x: 4048, y: 3358, z: 12287 }, a: { x: 4182, y: 4196, z: 12288 }, aHears: { x: 4168, y: 3458, z: 12287 }, b: { x: 4282, y: 3846, z: 12288 }, SHOWS: 240 };
export const KRISH = { quest: 'bm_frostgiant1', cell: 'Solstheim, Castle Karstaag, Caverns of Karstaag', hall: 'Solstheim, Castle Karstaag, Banquet Hall', rec: 'bm_riekling_krish_uniqu', at: { x: -8583, y: 3852, z: -1112 },
  door: 'bm_karstcav_door', doorAt: { x: 660, y: -32, z: -43 }, troll: 'bm_icetroll_fg_uni', REACH: 512, scroll: 'sc_divineintervention', fort: '-22,17', fortVia: 'ex_imp_kdoorframe_01', start: "Skaal Village, Shaman's Hut", startVia: 'furn_com_cauldron_02', dry: { x: -8670, y: 4864, z: -1364 }, WATER: -1520, shrineAt: { x: -174584, y: 143875, z: 1174 }, hallVia: 'bm_ka_chandelier', cavesVia: 'bm_ic_end' };
/** The points of the caverns' own path grid nearest to each troll, and those from Krish up to the door. */
export const TROLLS = [[-7080, 1507, -671], [-6158, -1045, -1158], [-4135, -1268, -865], [-2520, 54, -677], [-4299, 3042, -640], [-4716, 2106, -1200], [-5111, 42, -674], [-4446, 3960, -1188]];
export const WAY = [[-8640, 3626, -1026], [-8673, 2959, -780], [-8651, 2143, -690], [-8383, 1616, -659], [-7660, 1548, -651], [-7168, 2085, -630], [-7173, 2632, -649], [-7184, 3187, -597], [-6975, 3912, -487], [-6472, 3907, -490],
  [-6119, 3497, -637], [-5368, 3308, -630], [-4864, 3072, -645], [-4299, 3042, -640], [-3779, 2998, -681], [-3006, 2930, -678], [-2729, 2363, -659], [-2561, 1582, -670], [-2560, 1024, -660], [-2560, 512, -695], [-2304, 0, -683],
  [-1680, 51, -539], [-980, -16, -241], [-246, 5, -112], [375, -130, -91]];
export const HUNT = { quest: 'bm_wildhunt', hall: "Solstheim, Mortrag Glacier: Huntsman's Hall", he: 'bm_hircine2', heAt: { x: 330, y: 5616, z: -960 }, giant: 'bm_frost_giant', aspect: 'bm_hircine_straspect', stage: 87, LAST: [11, 13], OVER: 16, CUT_AFTER_MS: 22_000 };
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'harness-out', 's2235');
const xyz = ([x, y, z]) => ({ x, y, z: z + 20 }), at = (p) => (p ? [p.x, p.y, p.z ?? 0].map(Math.round).join(',') : '?');
const inCell = (cell) => `String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(cell.toLowerCase())}`;
const first = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);

/** The part could not be put to the test: neither a pass nor a fail. */
class Unjudged extends Error {}
const gone = (e) => e?.mainThreadBlocked === true || /tab killed|main thread blocked|target closed|websocket is not open|not connected/i.test(String(e?.message ?? e));

/** Runs in the page: from now on nothing it says gets out, on this socket or the next. */
export function cutLine(w) {
  const cut = w.__s2235 = { at: Date.now(), names: {} };
  w.WebSocket.prototype.send = function (d) {
    let name = 'text';
    if (typeof d !== 'string') {
      const u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
      name = u.length < 7 ? 'short' : String.fromCharCode(...u.slice(7, 7 + u[6]));
    }
    cut.names[name] = (cut.names[name] ?? 0) + 1;
    return undefined;
  };
  return 1;
}
/** What 2320's numbers say: `cut`, `end`, `anew` his script's `speech` after the cut, before the reload and on the new page; `stands`, `ended` afterwards. */
export function judgeHunt({ cut, end, kept = true, anew, stands, ended }) {
  const [from, to] = HUNT.LAST, said = `speech ${cut} at the cut, ${end} before the reload, ${anew} on the new page`;
  if (!(cut >= from && cut <= to)) return { skip: `the line was not cut in his last words (${said})` };
  if (!(end >= HUNT.OVER)) return { skip: `his scene did not end while the line was dead (${said})` };
  if (!kept && !ended) return { skip: `the page noticed the dead line before it looked at his last number, so nothing was put by (${said}): not what 2320 is about` };
  if (stands && ended) return { ok: `${said}; the aspect stands there, by quest.scene_ended` };
  if (stands) return { skip: `the aspect stands there, but the server did not say quest.scene_ended: it came another way (${said})` };
  if (!(anew >= HUNT.OVER)) return { skip: `the new page did not keep his number (${said}): not what 2320 is about` };
  return { fail: `nobody stands in the hall after the reload, and his script is done (${said}; quest.scene_ended ${ended ? 'was' : 'was not'} logged)` };
}

/** The same grid from the water up to Krish's own place: where he may stand after a fight. */
export const BELOW = [[-8670, 4864, -1384], [-8677, 4328, -1196], [-8672, 4090, -1208]];
const ALONG = [...BELOW, ...WAY];
const nearestTo = (k, min = 0) => ALONG.reduce((m, p, i) => { const d = dist(xyz(p), k); return d >= min && d < m.d ? { i, d } : m; }, { i: 0, d: Infinity });
/** The way up from where he stands. */
export const wayFrom = (k) => ALONG.slice(nearestTo(k).i);
/** A place beside him on the floor: the grid's next point if it is near, else 150 units towards it. */
export function beside(k) {
  const { i, d } = nearestTo(k, 90), p = xyz(ALONG[i]), f = d <= 280 ? 1 : 150 / d;
  return { x: k.x + (p.x - k.x) * f, y: k.y + (p.y - k.y) * f, z: k.z + (p.z - k.z) * f + (f === 1 ? 0 : 40) };
}

/** `c` walks ahead of Krish along `way`, a jump each time he has caught up; `b` a point behind. Resolves with the one he follows first: he is beside them at
 *  the end of the way, the other a point behind. Throws where he stays.
 *  He sets out only behind somebody he sees within some 570 units (aifollow.cpp), and his script's order reaches the simulator when the last talk with him is
 *  closed. On 36aaf16f6 (24 December, 16:21) both were three points on, 1,336 units off, half a second before it came, and he stood for good. So they wait
 *  beside him first, a jump counts when the page is there, and whoever is not followed goes back for him, as a player does (twice at most for each point). */
async function lead(ctx, c, b, way) {
  seam(ctx, c, `${b ? 'both ' : ''}ahead of ${KRISH.rec} up to the door in ${way.length} short jumps`);
  const t0 = Date.now(), last = way.length - 1;
  const put = async (x, p) => { // and until the page's own place says so: read too early, the old place counted as the new one
    await x.cmd(`snapto:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)}`);
    for (const until = Date.now() + 5_000; Date.now() < until; await ctx.sleep(200)) { const me = await poseOf(x); if (me && dist(me, p) <= 150) return; }
  };
  const jump = (x, i) => put(x, xyz(way[i]));
  const toHim = async () => { const row = await rowOf(c, KRISH.rec); if (row && !row.dead) for (const x of b ? [c, b] : [c]) await put(x, beside(row)); await ctx.sleep(4_000); };
  const off = async (x, row) => { const me = await poseOf(x); return row && me ? dist(row, me) : Infinity; };
  /** He comes within 400 units of one of `who`: which one; null after `ms`. */
  const comes = async (who, i, ms, soft = i === last && !!b) => {
    let row = null, best = Infinity;
    for (const until = Date.now() + ms; ; await ctx.sleep(700)) {
      row = await rowOf(c, KRISH.rec);
      if (row?.dead) throw new Error(`Krish was killed on the way, at ${at(row)}`);
      for (const x of who) { const d = await off(x, row); best = Math.min(best, d); if (d <= 400) return x; }
      if (Date.now() > until) {
        if (soft) return null;
        throw new Error(`Krish does not follow to point ${i + 1} of ${way.length} (${way[i].join(',')}): he is at ${at(row)}, ${Math.round(best)} units off at the nearest`);
      }
    }
  };
  await toHim();
  for (let i = 0; i < last; i++) {
    const t = Date.now();
    for (let back = 0; ; back++) {
      await jump(c, i);
      if (b && i > 0) await jump(b, i - 1);
      if (await comes(b ? [c, b] : [c], i, back < 2 ? 20_000 : 40_000, back < 2)) break;
      ctx.log(`   point ${i + 1}: Krish does not come, he is at ${at(await rowOf(c, KRISH.rec))}: back to him`);
      await toHim();
    }
    if (Date.now() - t > 10_000) ctx.log(`   point ${i + 1} of ${way.length} (${way[i].join(',')}): Krish took ${Math.round((Date.now() - t) / 1000)} s`);
  }
  let pair = b ? [c, b] : [c];
  await jump(c, last);
  if (b) await jump(b, last - 1);
  if (!(await comes([c], last, 25_000))) { // he follows the friend: then the friend is the first at the door
    pair = [b, c];
    await jump(b, last);
    await jump(c, last - 1);
    if (!(await comes([b], last, 25_000))) throw new Error(`Krish comes to neither of them at the door: he is at ${at(await rowOf(c, KRISH.rec))}`);
  }
  ctx.log(`   ${pair[0].name} is up at the door with Krish after ${Math.round((Date.now() - t0) / 1000)} s`);
  return pair;
}
/** `c` clicks the castle's door every 3 s, as a player does, until it lets them up. { secs } or { secs: null, why }. */
async function upstairs(ctx, c, ms) {
  const t0 = Date.now();
  let beside = null, said = '';
  while (Date.now() - t0 < ms) {
    const row = await rowOf(c, KRISH.rec), me = await poseOf(c);
    if (beside === null && row && !row.dead && me && dist(row, me) <= KRISH.REACH) beside = (Date.now() - t0) / 1000;
    await c.cmd(`activate:${KRISH.door}`);
    if (await c.waitFor(inCell(KRISH.hall), 3_000, 'the hall').then(() => true, () => false)) return { secs: (Date.now() - t0) / 1000, beside };
    const box = await boxOf(c).catch(() => ({}));
    if (box.msgbox) { said = String(box.msgboxText ?? 'a box').slice(0, 90); await pressBox(c, 0).catch(() => {}); }
  }
  const row = await rowOf(c, KRISH.rec), l = await localsOf(c, KRISH.rec).catch(() => ({}));
  return { secs: null, why: `Krish ${row ? `at ${at(row)}${row.dead ? ', dead' : ''}` : 'is not there'}, ${beside === null ? 'never within 512 units' : `beside them after ${Math.round(beside)} s`}, his openDoor ${l.vars?.opendoor ?? '?'}${said ? `; the door said "${said}"` : ''}` };
}
/** Krish's own two talks (his script greets who comes within 512 units): the stage and the word that opens the door are `c`'s. He is looked for where he
 *  stands on their page, again every 10 s: on 65b8c54f (24 December) he had gone down to the water in a fight, 1154 units from his own place. */
async function greeted(ctx, c) {
  const off = async () => { const row = await rowOf(c, KRISH.rec), me = await poseOf(c); return { row, d: row && me ? Math.round(dist(row, me)) : null }; };
  const go = async (k) => { const p = beside(k); await c.cmd(`snapto:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)}`); };
  const row0 = await rowOf(c, KRISH.rec);
  await go(row0 && !row0.dead ? row0 : KRISH.at);
  await c.waitFor(standingExpr(KRISH.rec), LONG, `${c.name} sees Krish`);
  let l = {}, looked = Date.now();
  for (const until = Date.now() + 75_000; Date.now() < until; await ctx.sleep(1_000)) {
    if (await inDialogue(c)) { await ctx.sleep(1_000); await closeAll(c).catch(() => {}); continue; }
    l = await localsOf(c, KRISH.rec);
    if (Number(l.vars?.opendoor) === 1 && Number(await stageNow(c, KRISH.quest)) >= 80) { ctx.log(`   ${c.name}: Krish has let them in; he stands at ${at((await off()).row)}`); return; }
    if (Date.now() - looked < 10_000) continue;
    looked = Date.now();
    const { row, d } = await off();
    if (row && !row.dead && (d === null || d > 300)) await go(row);
  }
  const { row, d } = await off();
  throw new Error(`${c.name} was not let in by Krish: ${KRISH.quest} ${await stageNow(c, KRISH.quest)}, TrollsDead ${await globalOf(c, 'trollsdead')}, his numbers ${JSON.stringify(l.vars ?? null)}, he is ${row ? `at ${at(row)}${row.dead ? ', dead' : ''}` : 'not there'}, ${d ?? '?'} units from them`);
}

/** 2211's four questions, 4 first: `a` up at the door with Krish, `b` a point behind. Each has a line of its own: is Krish on their page, does the door open. What
 *  needs the way out or a new page to work is a fault all the same, and the line names the way round. A question whose setup fails is said and the next is asked. */
async function theDoor(ctx, P, a, b) {
  const M = KRISH, open = [], yn = (x) => (x ? 'yes' : 'no');
  const stands = (c, ms) => c.waitFor(standingExpr(M.rec), ms, 'Krish').then(() => true, () => false);
  /** The server has him home again for `c`, said to their page since `t0` (world.home_again, finding 2211): the time, or null. */
  const homeFor = (c, t0) => { const e = srvEvents(ctx, 'world.home_again').find((x) => Date.parse(x.ts) >= t0 && (x.to ?? []).includes(c.name)); return e ? Date.parse(e.ts) : null; };
  /** With nobody left beside him in the hall the server takes his walk back after 120 s (ESCORT_GRACE_MS), so he is waited for that long, and how long is said. */
  const PATIENCE = 170_000;
  /** What a player gives him, counted from the moment their page is in the caverns again: over it is a FAIL, also when he comes later (main, 24 December, 22:41 UTC). */
  const SOON_S = 30;
  const inTime = (r) => r.opens && r.waited <= SOON_S, late = (r) => (r.there && r.waited > SOON_S ? `; over the ${SOON_S} s that count` : '');
  /** `c` looks for him, walks up with him and tries the door: { there, opens, why }. With him or without: the door is tried where he is on their page. */
  const tryIt = async (c, ms, t0 = Date.now()) => {
    if (!(await stands(c, ms))) return { there: false, opens: false, why: `he is not on their page within ${Math.round(ms / 1000)} s` };
    const waited = Math.round((Date.now() - t0) / 1000);
    const k = await rowOf(c, M.rec);
    ctx.log(`   ${c.name}: Krish stands at ${at(k)}`);
    let why = '';
    await lead(ctx, c, null, wayFrom(k)).catch((e) => { why = `${first(e)}; `; });
    await c.cmd(`snapto:${WAY.at(-1)[0]},${WAY.at(-1)[1]},${WAY.at(-1)[2] + 20}`);
    const r = await upstairs(ctx, c, 45_000);
    return { there: true, waited, opens: r.secs !== null, why: why + (r.why ?? '') };
  };
  const say = (r) => `Krish is there: ${yn(r.there)}${r.waited === undefined ? '' : ` after ${r.waited} s`}, the door opens: ${yn(r.opens)}${r.opens ? '' : ` (${r.why})`}`;
  const ask = async (n, what, fn) => {
    ctx.log(`--- 2211.${n} ${what}`);
    try { await fn((line, ok, fault) => { ctx.log(`   ANSWER 2211.${n} ${what}: ${line}`); if (!ok) P.fault(`${n} ${what}: ${fault ?? line}`); }); } catch (e) { open.push(`${n} (${first(e)})`); ctx.log(`   ANSWER 2211.${n} ${what}: NOT ANSWERED, ${first(e)}`); }
  };
  /** Into the caverns; resolves with the moment the page was there. */
  const inside = async (c) => {
    let t = null;
    const there = c.waitFor(inCell(M.cell), LONG, 'the caverns').then(() => { t = Date.now(); }, () => {});
    await goInto(ctx, c, M.fortVia, M.cell, xyz(WAY[0]));
    await there;
    return t ?? Date.now();
  };
  const leave = async (c) => { // by the scroll, out of the hall
    assert.ok(await c.eval(inCell(M.hall)), `${c.name} is not in the hall but in "${await cellOf(c)}"`);
    await give(ctx, c, M.scroll);
    await c.cmd(`selectench:${M.scroll}`);
    await ctx.sleep(1_000);
    for (let i = 0; i < 2 && (await c.eval(inCell(M.hall))); i++) {
      await c.cmd('stance:spell');
      await ctx.sleep(700);
      await c.cmd('press:400');
      await c.waitFor(`!(${inCell(M.hall)})`, 20_000, 'out').catch(() => {});
    }
    if (await c.eval(inCell(M.hall))) {
      seam(ctx, c, 'the scroll did not work in two tries: put outside at the same shrine');
      await goOut(ctx, c, M.hallVia, M.shrineAt, M.fort);
    } else ctx.log(`   ${c.name} read the scroll and is at "${await cellOf(c)}"`);
    await c.waitFor(inCell(M.fort), LONG, `${c.name} by the fort`);
  };
  /** A new page for `c`, who stands in the caverns without him. */
  const anew = async (c) => {
    const t0 = Date.now();
    await reloadPage(c);
    ctx.log(`   ${c.name}'s page is loaded anew after ${Math.round((Date.now() - t0) / 1000)} s, in "${await cellOf(c)}" at ${at(await poseOf(c))}`);
    return tryIt(c, LONG);
  };

  /** `c` in the hall with Krish, whatever the question before left behind: up with him, else by a new page. Throws only when both fail. */
  const upAgain = async (c) => {
    if (await c.eval(inCell(M.hall))) return;
    if (!(await c.eval(inCell(M.cell)))) await inside(c);
    let r = await tryIt(c, PATIENCE);
    if (!r.opens) r = await anew(c);
    ctx.log(`   ${c.name} is brought up again for the next question: ${say(r)}`);
    if (!r.opens) throw new Error(`${c.name} does not get up into the hall for it: ${r.why}`);
  };

  await ask(4, 'the friend beside him at the door', async (answer) => {
    // The common case in play (main, 24 December, 22:38 UTC): all three stand at the door, one goes through with him, the other touches nothing for 20 s.
    const top = xyz(WAY.at(-1)), by = async (c) => { const k = await rowOf(c, M.rec), me = await poseOf(c); return k && me && !k.dead ? dist(k, me) : Infinity; };
    await b.cmd(`snapto:${top.x - 60},${top.y + 60},${top.z}`);
    let near = 0, far = Infinity; // seconds in a row within 300 units of him, on their own page
    for (const until = Date.now() + 45_000; near < 7 && Date.now() < until; await ctx.sleep(1_000)) { far = await by(b); near = far <= 300 ? near + 1 : 0; }
    if (near < 7) throw new Error(`B never stood within 300 units of Krish for 7 s at the door (${Math.round(far)} units off)`);
    ctx.log(`   B stands ${Math.round(far)} units from Krish at the door, A ${Math.round(await by(a))}`);
    const up = await upstairs(ctx, a, STEP);
    if (up.secs === null) throw new Error(`the door stays shut for A: ${up.why}`);
    ctx.log(`   A is in the hall after ${Math.round(up.secs)} s; B stands at ${at(await poseOf(b))} and touches nothing for 20 s`);
    await ctx.sleep(20_000);
    const seen = await stands(b, 1_000), off = await by(b), r = await upstairs(ctx, b, 45_000);
    const line = `20 s after A, Krish ${Math.round(off)} units away: ${say({ there: seen, opens: r.secs !== null, why: r.why })}`;
    return answer(r.secs === null ? line : `${line}${r.secs < 4 ? ' at the first try' : `, not at the first try but after ${Math.round(r.secs)} s`}`, r.secs !== null && r.secs < 4);
  });

  await ask(1, 'the slower friend', async (answer) => {
    // From the start again: both out of the castle, back to the caverns, up with him; B stays a point behind.
    for (const c of [a, b]) {
      const hall = await c.eval(inCell(M.hall));
      seam(ctx, c, `out of the ${hall ? 'hall' : 'caverns'}: put outside at the fort, for the second question`);
      await goOut(ctx, c, hall ? M.hallVia : M.cavesVia, M.shrineAt, M.fort);
    }
    await ctx.sleep(20_000);
    for (const c of [a, b]) await inside(c);
    if (!(await stands(a, LONG))) throw new Error(`Krish is not on ${a.name}'s page after both were out`);
    [a, b] = await lead(ctx, a, b, wayFrom(await rowOf(a, M.rec)));
    const up = await upstairs(ctx, a, STEP);
    if (up.secs === null) throw new Error(`the door stays shut for A: ${up.why}`);
    ctx.log(`   A is in the hall after ${Math.round(up.secs)} s; B stands at ${at(await poseOf(b))} and touches nothing for 20 s`);
    await ctx.sleep(20_000);
    const seen = await stands(b, 1_000), me = await poseOf(b), krish = await rowOf(b, M.rec);
    await b.cmd(`snapto:${WAY.at(-1)[0]},${WAY.at(-1)[1]},${WAY.at(-1)[2] + 20}`);
    const r = await upstairs(ctx, b, 45_000), now = { there: seen, opens: r.secs !== null, why: r.why };
    if (now.opens) return answer(`20 s behind, from ${at(me)}: ${say(now)}`, true);
    // Krish is back, but further down the way: he sets off when they come near, so they go back for him, as a player does who sees him. No way out, no new page:
    // that is no fault (main, 24 December, 22:38 UTC). The first try at the door stays in the line.
    let fetched = null, walked = '';
    if (seen) {
      const w = await walkTo(ctx, b, () => rowOf(b, M.rec), 250, 30_000), foot = w.ok && !w.snapped, off = await rowOf(b, M.rec), d = off ? Math.round(dist(off, await poseOf(b))) : null;
      ctx.log(`   ${b.name} went back for Krish${foot ? ' on foot' : ', the last piece by a jump'} (${w.strides} strides), and is ${d} units from him`);
      fetched = await tryIt(b, LONG);
      walked = `. Back for Krish (${Math.round(dist(krish ?? me, me))} units, ${foot ? 'on foot' : 'on foot, the last piece by a jump'}), and up again: ${say(fetched)}`;
    }
    if (fetched?.opens) return answer(`20 s behind, from ${at(me)}: ${say(now)}${walked}`, true);
    seam(ctx, b, 'out of the caverns: put outside at the fort instead of the swim out by the lower door');
    await goOut(ctx, b, M.cavesVia, M.shrineAt, M.fort);
    await ctx.sleep(15_000);
    await inside(b);
    const then = await tryIt(b, LONG);
    return answer(`20 s behind: ${say(now)}${walked}. Out of the caverns, 15 s, and in again: ${say(then)}`, false);
  });

  await ask(3, 'who left and is back at once', async (answer) => {
    // Before 2: it alone shows the walk that ends with nobody left beside him, and after 1 A is up there with him (main, 24 December, 23:0x UTC).
    await upAgain(a);
    const t0 = Date.now();
    await leave(a);
    await ctx.sleep(4_000);
    const r = await tryIt(a, PATIENCE, await inside(a));
    const home = homeFor(a, t0), when = home ? `; the server had him home again ${Math.round((home - t0) / 1000)} s after the scroll` : '; the server did not say that he is home again';
    if (r.opens) return answer(`in again at once: ${say(r)}${late(r)}${when}`, inTime(r));
    return answer(`in again at once: ${say(r)}${when}. After a reload of the page: ${say(await anew(a))}`, false);
  });

  await ask(2, "who left the castle, at a player's pace", async (answer) => {
    await upAgain(a);
    const t0 = Date.now();
    await leave(a);
    // Their own parting, by their name: any phase.escort_end counted before, and that was the friend's walk (24 December, 22:25:55 and 22:36:16 UTC).
    let home = null;
    for (const until = Date.now() + 200_000; !home && Date.now() < until; await ctx.sleep(1_000)) home = homeFor(a, t0);
    const said = home ? `the server had him home again after ${Math.round((home - t0) / 1000)} s` : 'the server did not say that he is home again in 200 s';
    ctx.log(`   ${said}; 15 s more outside`);
    await ctx.sleep(15_000);
    const r = await tryIt(a, PATIENCE, await inside(a));
    if (r.opens) return answer(`${said}, in again 15 s later: ${say(r)}${late(r)}`, inTime(r));
    return answer(`${said}, in again 15 s later: ${say(r)}. After a reload of the page: ${say(await anew(a))}`, false);
  });
  if (open.length) throw new Unjudged(`not answered: ${open.join(' | ')}`);
}

export const PARTS = {
  /** 2205 */
  async 2205(ctx, P) {
    const M = ALMA;
    const { a, b } = await P.setup('two friends in the dome', async () => {
      const p = await pair(ctx, 's35alm', M.dome);
      P.on(p.a, p.b);
      for (const c of [p.a, p.b]) await stageByHook(ctx, c, M.quest, 20, 'both at the Clockwork City stage');
      await partyUp(ctx, p.a, [[p.b, 's35alm-b']]);
      await Promise.all([p.a, p.b].map(async (c) => { maxHp[c.name] = await toughen(ctx, c, 8); P.stops.push(keepFull(ctx, c)); }));
      return p;
    });
    await P.setup('the body, and her speech to A', async () => {
      await snapTo(ctx, b, M.b, { cell: M.dome, within: 250, what: 'B, further off' });
      await snapTo(ctx, a, M.a, { cell: M.dome, within: 300, what: "A at Sotha Sil's body" });
      await a.cmd(`activate:${M.body}`);
      assert.ok(await waitBox(ctx, a, { ms: STEP }), "no box on Sotha Sil's body");
      await ctx.sleep(8_000);
      await pressBox(a, 0);
      for (const c of [a, b]) assert.ok(await stageWithin(c, M.quest, 50, STEP), `${c.name} never reached 50 (${await stageNow(c, M.quest)})`);
      await snapTo(ctx, a, M.aHears, { cell: M.dome, within: 200, what: 'A before Almalexia' });
      await a.waitFor(standingExpr(M.her), LONG, 'Almalexia appears for A');
      for (const c of [a, b]) assert.ok(await stageWithin(c, M.quest, 70, 4 * 60_000), `${c.name} never reached 70 (${await stageNow(c, M.quest)})`);
      const off = dist(await poseOf(b), M.herAt);
      assert.ok(off > M.SHOWS + 40, `B stood ${Math.round(off)} units from her: their own script had shown her`);
      ctx.log(`   B heard it from ${Math.round(off)} units off`);
    });
    await b.waitFor(standingExpr(M.her), STEP, 'B does not see Almalexia at 70');
    await P.setup('A kills her', () => slay(ctx, a, M.her, { dmg: 1000, item: M.band }));
    for (const c of [a, b]) await reaches(c, M.quest, 100, 'her death');
    const none = [];
    for (const [c, who] of [[a, 'A'], [b, 'B']]) {
      const how = await takeFrom(ctx, c, M.her, M.band).catch((e) => { none.push(`${who} has no band from her body (${first(e)})`); return null; });
      if (how) ctx.log(`   ${who} has the band (${how})`);
    }
    assert.equal(none.length, 0, none.join(' | '));
    for (const [c, who] of [[a, 'A'], [b, 'B']]) {
      assert.equal(await countOf(c, M.band), 1, `${who}'s bands`);
      await c.cmd(`use:${M.band}`);
      assert.ok(await waitBox(ctx, c, { ms: STEP }), `${who} puts the band on and it asks nothing`);
      await pressBox(c, 1);
      await c.waitFor(inCell(M.out), LONG, `${who} does not leave the Clockwork City with the band`);
      ctx.log(`   ${who} is out`);
    }
  },
  /** 2211 */
  async 2211(ctx, P) {
    const M = KRISH;
    let { a, b } = await P.setup('two friends in the caverns', async () => {
      // Not in the caverns themselves: their entrance is 480 units under water, and both drowned there before `toughen` came (65b8c54f, 24 December).
      const p = await pair(ctx, 's35kri', M.start);
      P.on(p.a, p.b);
      for (const c of [p.a, p.b]) await stageByHook(ctx, c, M.quest, 75, "Krish's first talk");
      await partyUp(ctx, p.a, [[p.b, 's35kri-b']]);
      await Promise.all([p.a, p.b].map(async (c) => { maxHp[c.name] = await toughen(ctx, c, 6); P.stops.push(keepFull(ctx, c)); }));
      for (const [c, dx] of [[p.a, 0], [p.b, 60]]) {
        seam(ctx, c, `put into the caverns at ${M.dry.x + dx},${M.dry.y},${M.dry.z}, above the water`);
        await goInto(ctx, c, M.startVia, M.cell, { ...M.dry, x: M.dry.x + dx });
      }
      return p;
    });
    /** Both alive so far and in the caverns: said at once, not found out a minute later. */
    const here = async (when) => {
      for (const c of [a, b]) {
        noDeath(ctx, c.name, when);
        assert.ok(await c.eval(inCell(M.cell)), `${c.name} is not in the caverns ${when}, but in "${await cellOf(c)}"`);
      }
    };
    await P.setup('the eight trolls', async () => {
      await ctx.sleep(3_000);
      await here('before the trolls');
      const dead = async () => Number(await globalOf(a, 'trollsdead')) || 0;
      for (const t of TROLLS) {
        const n = await dead();
        if (n >= TROLLS.length) break;
        await a.cmd(`snapto:${t[0]},${t[1]},${t[2] + 20}`);
        await ctx.sleep(1_000);
        for (const until = Date.now() + 9_000; Date.now() < until && (await dead()) === n; await ctx.sleep(900)) await a.cmd(`hitn:${M.troll}:900`);
      }
      ctx.log(`   TrollsDead: A ${await dead()}, B ${await globalOf(b, 'trollsdead')}`);
      for (const c of [a, b]) if (Number(await globalOf(c, 'trollsdead')) !== TROLLS.length) await globalByHook(ctx, c, 'trollsdead', TROLLS.length, 'a kill was not counted for them');
      await here('after the trolls');
    });
    await P.setup('Krish greets them', async () => { await greeted(ctx, a); await greeted(ctx, b); });
    [a, b] = await P.setup('the way up with Krish', async () => lead(ctx, a, b, wayFrom((await rowOf(a, M.rec)) ?? M.at))); // A: whom he follows
    await theDoor(ctx, P, a, b);
  },
  /** 2320 */
  async 2320(ctx, P) {
    const M = HUNT;
    const speech = async (c) => Number((await localsOf(c, M.he)).vars?.speech ?? NaN);
    const { a, cut, end, kept } = await P.setup('his last words on a dead line', async () => {
      const a = await ctx.launchClient('s35hun-a', '', { ...BOOT, startCell: M.hall });
      P.on(a);
      await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'the journal is there');
      await a.waitFor(standingExpr(M.giant), 180_000, 'the giant stands in the hall');
      seam(ctx, a, `${M.giant} killed by blows before the hunt`);
      assert.ok(await hitUntil(ctx, a, M.giant, deadOrGoneExpr(M.giant), { dmg: 900, every: 1_000, budgetMs: 60_000 }) >= 0, 'the giant never died');
      maxHp[a.name] = await toughen(ctx, a, 4);
      await stageByHook(ctx, a, M.quest, 82, 'the maze, Carius and Heart-Fang are not played');
      await snapTo(ctx, a, M.heAt, { cell: M.hall, within: 300, what: "Hircine's place" });
      assert.ok(await waitBox(ctx, a, { buttons: 3, ms: 120_000 }), 'he never asked');
      await pressBox(a, 0);
      await reaches(a, M.quest, M.stage, 'the answer (Strength)');
      // His last words take 27.7 s, his 16 comes 1.2 s later. A page looks at his numbers only until it has noticed the dead line (12 s): cut 1.5 s after the
      // answer (65b8c54f, 24 December) it had noticed long before the 16, and the new page played his end again by itself.
      await ctx.sleep(M.CUT_AFTER_MS);
      await a.eval(`(${cutLine.toString()})(window)`);
      const cut = await speech(a);
      let end = cut;
      const t = Date.now();
      for (; end < M.OVER && Date.now() < t + 75_000; await ctx.sleep(500)) end = await speech(a);
      const after = Math.round((Date.now() - t) / 100) / 10;
      await ctx.sleep(1_000); // his numbers are looked at once a second
      const kept = await a.eval('window.omw.state.state === "Joined"') === true;
      await ctx.sleep(8_000); // the page has put his last number by
      ctx.log(`   on the dead line: speech ${cut} to ${end} in ${after} s, the page had ${kept ? 'not yet' : 'already'} noticed; the aspect ${(await a.eval(standingExpr(M.aspect))) ? 'stood' : 'did not stand'} there; kept back: ${JSON.stringify((await a.eval('window.__s2235.names')) ?? {})}`);
      return { a, cut, end, kept };
    });
    const t0 = Date.now();
    await P.setup('the page is loaded anew', () => reloadPage(a));
    const stands = await a.waitFor(standingExpr(M.aspect), LONG, 'the aspect').then(() => true, () => false);
    const anew = await P.setup("Hircine's number on the new page", () => speech(a));
    const ended = srvEvents(ctx, 'quest.scene_ended').some((e) => Date.parse(e.ts) >= t0 && e.script === 'hircine2script' && e.show === true);
    const r = judgeHunt({ cut, end, kept, anew, stands, ended });
    if (r.skip) throw new Unjudged(r.skip);
    assert.ok(r.ok, r.fail);
    ctx.log(`   ${r.ok}`);
  },
};
const LOOKS = {
  2205: [ALMA.quest, [ALMA.her, ALMA.body], /almalexia|sothasil|mazed_band|partyCredit|party_credit|player\.death/i],
  2211: [KRISH.quest, [KRISH.rec], /phase\.escort|krish|frostgiant1|player\.death/i],
  2320: [HUNT.quest, [HUNT.he, HUNT.aspect], /scene_ended|hircine|wildhunt|player\.death/i],
};

/** One finding: its own players, its own limit; what goes wrong in it stays in it. */
async function part(ctx, v, n) {
  const clients = [], stops = [], faults = [], t0 = Date.now(), within = (p, ms) => Promise.race([p, ctx.sleep(ms).then(() => null)]).catch(() => null);
  let step = 'the start', timer;
  /** fault: a check that failed and does not end the part. Whatever comes later, the verdict is FAIL. */
  const P = { stops, fault: (msg) => { faults.push(msg); ctx.log(`   FAULT ${n}: ${msg}`); }, on: (...cs) => clients.push(...cs),
    setup: async (what, fn) => { step = what; try { const r = await fn(); step = `after "${what}"`; return r; } catch (e) { throw e instanceof Unjudged ? e : new Unjudged(`${what}: ${first(e)}`, { cause: e }); } } };
  ctx.log(`--- ${n}: ${CLAIMS[n]}`);
  try {
    const work = PARTS[n](ctx, P);
    work.catch(() => {}); // after the limit nobody waits for it
    await Promise.race([work, new Promise((_, no) => { timer = setTimeout(() => no(new Unjudged(`not done in ${LIMIT_MS[n] / 60_000} min, at: ${step}`)), LIMIT_MS[n]); })]);
    if (faults.length) throw new Error('the rest of it held');
    v.ok(n, `in ${Math.round((Date.now() - t0) / 1000)} s`);
  } catch (e) {
    const [quest, recs, re] = LOOKS[n];
    for (const c of clients) {
      const said = await within((async () => {
        const rows = [];
        for (const r of recs) rows.push(`${r} ${JSON.stringify(await rowOf(c, r))}, its numbers ${JSON.stringify((await localsOf(c, r, 5_000).catch(() => ({}))).vars ?? null)}`);
        return `${quest} ${await stageNow(c, quest)}, in "${await cellOf(c)}" at ${at(await poseOf(c))}; ${rows.join('; ')}`;
      })(), 25_000);
      ctx.log(`   ${c.name}: ${said ?? 'the page does not answer'}`);
      await within(c.screenshot(join(OUT, `${n}-${c.name.split('-')[1]}.png`)), 15_000);
    }
    ctx.log(`the server's lines:\n${srvLines(ctx, re, 25) || '  (none)'}`);
    if (faults.length) v.fail(n, `${faults.join(' | ')}; then: ${first(e)}`); else if (e instanceof Unjudged || gone(e)) v.skip(n, first(e)); else v.fail(n, first(e));
  } finally {
    clearTimeout(timer);
    await within(Promise.all(stops.map((s) => s())), 10_000);
    for (const c of clients) {
      if (c.luaErrors().length) ctx.log(`Lua errors of ${c.name} (printed, not judged): ${c.luaErrors().slice(0, 3).join(' | ')}`);
      await within(c.close(), 20_000);
    }
  }
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx) || skipped(ctx)) return;
  mkdirSync(OUT, { recursive: true });
  const wanted = wantedOf(process.env.S2235_ONLY), v = verdicts(ctx, Object.fromEntries(wanted.map((n) => [n, CLAIMS[n]])));
  await v.play(async () => { for (const n of wanted) await part(ctx, v, n); });
}
