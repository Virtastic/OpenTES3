// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1460: THE FACTOR'S ESTATE: ONE RAVEN ROCK, TWO ESTATES ON TWO SITES. Ticket OT3-1043 (the
// colony's last per-character world change, CO_Estate; s1220 plays the colony's first choices and
// s1142/s1341 the line's end). Aldam Berendus follows the player to one of three torches, the torch
// he stands at picks the menu, the answer picks the estate, and two days plus three later the
// colony shows the Factor's house at that site.
//
// Bloodmoon.esm (every INFO below is pinned by server/test/bloodmoon-lines.test.ts, LINES; the
// scripts are matched against their text there too):
//   CO_Estate 10: Falco Galenus' "estate" (6724115091262823093, ColonySide 1) or Constans Atrius'
//     (82322042238015790, ColonySide 2) send the Factor to Aldam Berendus. Aldam (ColonyAldam, client
//     class): greeting 27102120372667311758 and "estate" 27814216492362129784 -> 20; greeting
//     26205267003006131429 and "estate" 2757826167703110895 (menu: 1 "Follow me") -> 1292215343616224410:
//     AiFollow Player, CO_Estate 30. At 30 his local `torch` is 1/2/3 within 1000 u of Colony_torch_1/2/3
//     (the greeting 25366298761596226296 asks "is this where?", 101175769359822988 says "not near a site"),
//     and the "estate" menu is "Yes/No": torch 1 yes 3 (1997585231311824321: factorestate 1), torch 2
//     yes 5 (274902483838241198: 2), torch 3 yes 7 (586020751162134323: 3), each with CO_Estate 40 and
//     StartScript ColonyEstateTimer; a No (4, 6, 8) offers the other sites.
//   ColonyEstateTimer (a global script, the character's own): two days, then (the player out of "Raven
//     Rock") ColonyState 30 -> 31/32/33 by `"Aldam Berendus".factorestate`, three days more, then 34/35/36
//     and CO_Estate 50. The statics (ColonyFactor1/2/3_D, _Mid, _Final, client class) hide and show by
//     ColonyState, and Colony_E_Torch shows the three torches at 30. ColonyState is the character's own.
// One cell, two estates: A's colony ends at ColonyState 34 (site 1), B's at 36 (site 3).
//
// What it proves (A, Falco's man: ColonySide 1, CO_13 70; B, Constans' man: ColonySide 2, CO_13a 60;
// both ColonyState 30 and CO_5 100: SEAMS for the colony line, s1220 and s1142):
//   1. A asks Falco "estate" (CO_Estate 10), B asks Constans (10): the line forks by side.
//   2. In the mine each asks Aldam by real clicks (20, then follow: 30). One at a time, he follows the
//      one who asked.
//   3. A takes him to torch 1 and says yes (40, factorestate 1); B tries torch 2 and says NO, then torch 3
//      and says yes (40, factorestate 3). Each time the menu is the torch's own.
//   4. Both leave Raven Rock (the shrine in Fort Frostmoth) and sleep: A's ColonyState 31, B's 33;
//      the server holds each one's mid-construction layout; then 34 and 36 and CO_Estate 50 for both.
//   5. The final layouts: A's colony shows ColonyFactor1_Final and hides 3's; B's the reverse.
//   6. The stored records agree (A: 50, ColonyState 34; B: 50, 36); both relog and keep them and the layouts.
// THE HOOKS, plainly: quest:/gvar: for the SEAMS; mwscript: PositionCell/Position between the shrine,
// the mine and the colony (scriptMove); sleep: for the days (s724).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - Aldam, following, crosses the mine door to the colony with the player's PositionCell/Position
//     (a follower reaches the player again by walking or by the follow-teleport); the scenario waits
//     up to 3 min for him within 600 u of the player and fails by name when he never comes;
//   - Aldam's local `torch` and `factorestate` live on the character's own copy of him: the dialogue's
//     `set "Aldam Berendus".factorestate` and the timer's read of it work with the player in another cell;
//   - ColonyEstateTimer, started by the dialogue result, runs on the speaker's client and sees Day
//     move on a 24 h sleep under restSky "personal";
//   - the colony's statics run on each client while it is in -25,19 and -24,19; the layout facts are read
//     from the server, which needs one visit to each of the two cells after the last change (the
//     scenario ends with both players in the colony).
// SKIPS without Bloodmoon.esm or the phase tables. RETAIL DATA + managed peer + TEST_HOOKS.
// Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, ownerToken, peerLines, probeAll, realTables, waitSrv } from './_phase.mjs';
import { relogFresh, toughen } from './_journey.mjs';
import { goInto, goOut } from './_solstheim.mjs';
import { keepFull, maxHp, noDeath, sleepDay, stage0 } from './_bm2.mjs';
import {
  factSet, gOf, globalIs, noLuaErrors, pairIn, refsRunning, seamGlobal, seamStage, skipWithoutBloodmoon, stageIs, storedGlobal, storedStage, storedUntil, tablesEnv, talkLines,
} from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = 'restSky = "personal"';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 90 * 60_000;

export const SHRINE = 'Fort Frostmoth, Imperial Cult Shrine', MINE = 'Raven Rock, Mine', CELLS = ['-25,19', '-24,19'];
export const ALDAM = 'aldam berendus', FALCO = 'falco galenus', CONSTANS = 'constans atrius';
const AT_CONSTANS = { x: 3411, y: 4300, z: 16407 }, AT_FALCO = { x: -197322, y: 160200, z: 900 }, AT_ALDAM = { x: 4850, y: 3430, z: 12690 };
/** Colony_torch_1/2/3 (Bloodmoon.esm refs c:30545, c:30543, c:30542), the player 150 u off each. */
export const TORCH = { 1: { x: -201400, y: 159678, z: 1134, cell: '-25,19' }, 2: { x: -193860, y: 161347, z: 1172, cell: '-24,19' }, 3: { x: -193420, y: 158615, z: 998, cell: '-24,19' } };
const MARKS = [12280, 12281], SIDES = [0, Math.PI];
export const START = {
  // co_9 10: ColonyConstans (Bloodmoon.esm) keeps Constans disabled below it (s1142, OT3-1459).
  a: { journal: { co_5: 100, co_9: 10, co_13: 70 }, globals: { colonyside: 1, colonystate: 30 } },
  b: { journal: { co_5: 100, co_9: 10, co_13a: 60 }, globals: { colonyside: 2, colonystate: 30 } },
};
const S = (who, journal = {}, extra = {}) => ({ journal: { ...START[who].journal, ...journal }, globals: START[who].globals, ...extra });
const A = (j, e) => S('a', j, e), B = (j, e) => S('b', j, e);
export const LINES = [
  { who: 'a', npc: FALCO, cell: '-25,19', topic: 'estate', info: '6724115091262823093', state: A(), sets: { co_estate: 10 } },
  { who: 'b', npc: CONSTANS, cell: SHRINE, topic: 'estate', info: '82322042238015790', state: B(), sets: { co_estate: 10 } },
  { who: 'a,b', npc: ALDAM, cell: MINE, topic: 'greeting', info: '27102120372667311758', state: A({ co_estate: 10 }) },
  { who: 'a,b', npc: ALDAM, cell: MINE, topic: 'estate', info: '27814216492362129784', state: A({ co_estate: 10 }), sets: { co_estate: 20 } },
  { who: 'a,b', npc: ALDAM, cell: MINE, topic: 'greeting', info: '26205267003006131429', state: A({ co_estate: 20 }) },
  { who: 'a,b', npc: ALDAM, cell: MINE, topic: 'estate', info: '2757826167703110895', state: A({ co_estate: 20 }) },
  { who: 'a,b', npc: ALDAM, cell: MINE, choice: 1, info: '1292215343616224410', state: A({ co_estate: 20 }, { choice: 1 }), sets: { co_estate: 30 } },
  // At the torch: the greeting asks, the menu is the torch's own, the answer sets the estate.
  { who: 'a,b', npc: ALDAM, cell: '-25,19', topic: 'greeting', info: '25366298761596226296', state: A({ co_estate: 30 }, { locals: { torch: 1 } }) },
  { who: 'a', npc: ALDAM, cell: '-25,19', topic: 'estate', info: '126178887700118452', state: A({ co_estate: 30 }, { locals: { torch: 1 } }) },
  { who: 'a', npc: ALDAM, cell: '-25,19', choice: 3, info: '1997585231311824321', state: A({ co_estate: 30 }, { locals: { torch: 1 }, choice: 3 }), sets: { co_estate: 40 } },
  { who: 'b', npc: ALDAM, cell: '-24,19', topic: 'estate', info: '3003640543052531090', state: B({ co_estate: 30 }, { locals: { torch: 2 } }) },
  { who: 'b', npc: ALDAM, cell: '-24,19', choice: 6, info: '277406052254937627', state: B({ co_estate: 30 }, { locals: { torch: 2 }, choice: 6 }) },
  { who: 'b', npc: ALDAM, cell: '-24,19', topic: 'estate', info: '1760295272254718286', state: B({ co_estate: 30 }, { locals: { torch: 3 } }) },
  { who: 'b', npc: ALDAM, cell: '-24,19', choice: 7, info: '586020751162134323', state: B({ co_estate: 30 }, { locals: { torch: 3 }, choice: 7 }), sets: { co_estate: 40 } },
];
/** The pinned INFO of the LINES entry `who` clicked on `npc`'s `key` (topic or choice), the nth time. */
const L = (who, npc, key, nth = 0) => {
  const hits = LINES.filter((l) => l.who.split(',').includes(who) && l.npc === npc && (l.topic === key || l.choice === key));
  assert.ok(hits[nth], `s1460: no LINES entry for ${who} ${npc} ${key} #${nth}`);
  return hits[nth].info;
};

// The statics' scripts (script-classes.json attachedTo), and the rule each one applies per ColonyState.
export const GROUPS = {
  f1d: ['colonyfactor1_d'], f1mid: ['colonyfactor1_mid'], f1final: ['colonyfactor1_final'],
  f2d: ['colonyfactor2_d'], f2mid: ['colonyfactor2_mid'], f2final: ['colonyfactor2_final'],
  f3d: ['colonyfactor3_d'], f3mid: ['colonyfactor3_mid'], f3final: ['colonyfactor3_final'],
};
/** The layout after ColonyState took the values `states` in turn (true shown, false hidden): the scripts
 *  of Bloodmoon.esm, as server/test/bloodmoon-lines.test.ts matches them. The base content has every ref enabled. */
export function layoutAfter(states) {
  const v = Object.fromEntries(Object.keys(GROUPS).map((g) => [g, true]));
  for (const s of states) {
    if (s === 31 || s === 34) v.f1d = false;
    if (s < 31) v.f1mid = false; else if (s === 31) v.f1mid = true; else if (s >= 32) v.f1mid = false;
    if (s < 34) v.f1final = false; else if (s === 34) v.f1final = true; else v.f1final = false;
    if (s === 32 || s === 35) v.f2d = false;
    if (s < 32) v.f2mid = false; else if (s === 32) v.f2mid = true; else if (s >= 33) v.f2mid = false;
    if (s < 35) v.f2final = false; else if (s === 35) v.f2final = true; else v.f2final = false;
    if (s >= 33) v.f3d = false; else if (s === 36) v.f3d = false;
    if (s < 33) v.f3mid = false; else if (s === 33) v.f3mid = true; else if (s >= 34) v.f3mid = false;
    if (s < 36) v.f3final = false; else if (s === 36) v.f3final = true;
  }
  return v;
}
export const PATH = { a: [30, 31, 34], b: [30, 33, 36] };

const keysOf = () => Object.fromEntries(Object.entries(GROUPS).map(([g, scripts]) => [g, CELLS.flatMap((cell) => refsRunning(cell, scripts).map((k) => ({ cell, k })))]));
async function layoutOf(ctx, token, label, groups) {
  const off = Object.fromEntries(await Promise.all(CELLS.map(async (cell) => [cell, await factSet(ctx, token, label, cell, 'disabled')])));
  const out = {};
  for (const [g, refs] of Object.entries(groups)) {
    const n = refs.filter((r) => off[r.cell].has(r.k)).length;
    out[g] = n === 0 ? 'shown' : n === refs.length ? 'hidden' : `mixed ${n}/${refs.length}`;
  }
  return out;
}
async function layoutUntil(ctx, token, label, groups, want, what, ms = 120_000) {
  let got = null;
  const ok = () => Object.entries(want).every(([g, w]) => groups[g].length === 0 || got[g] === (w ? 'shown' : 'hidden'));
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(2_000)) { got = await layoutOf(ctx, token, label, groups); if (ok()) return got; }
  assert.fail(`${what}: the server's facts give ${label} ${JSON.stringify(got)}, want ${JSON.stringify(want)} (true shown, false hidden)`);
}
const aldam = async (c) => (await probeAll(c))[ALDAM] ?? null;
/** Waits for Aldam to stand within 600 u of the player on the player's screen (he follows). */
export async function aldamNear(ctx, c, what) {
  await c.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(ALDAM)}];var p=JSON.parse(window.omw.state.pose||"null");return !!r&&!!p&&Math.hypot(r.x-p.x,r.y-p.y)<600;})()`,
    180_000, `${c.name}: Aldam never reached ${what} (he follows the player: Aldam on the screen ${JSON.stringify(await aldam(c))}, pose ${await c.eval('window.omw.state.pose||""')})`);
}
/** Holds `c` beside Aldam until his follow is known where he walks: the client reports it once a second (companion.lua
 *  POLL), the server logs it, and the peer hangs him on the player's body, which alone carries him along on a scripted
 *  move. A player moved off within that second would leave him in the mine. Said, not failed: aldamNear() judges it. */
export async function followKnown(ctx, c) {
  const claim = await waitSrv(ctx, 'actor.follow_claim', (ev) => ev.findLast((e) => e.from === c.name && e.follow !== null && e.follow !== undefined), 30_000, "Aldam's follow").catch(() => null);
  if (!claim) { ctx.log(`  (${c.name}: the server logged no actor.follow_claim for Aldam in 30 s; leading him off anyway)`); return; }
  const aimed = () => peerLines(ctx).some((l) => l.toLowerCase().includes(`follow claim: ${ALDAM} -> player ${claim.follow} target=yes`));
  for (const until = Date.now() + 20_000; Date.now() < until && !aimed(); await ctx.sleep(500));
  if (!aimed()) ctx.log(`  (${c.name}: the peer never said Aldam follows player ${claim.follow} (claim ${JSON.stringify(claim)}))`);
  await ctx.sleep(3_000);
}
const at = (t, dx = 0) => ({ x: t.x + dx, y: t.y, z: t.z });

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: no phase tables (the scanner needs retail data)'); return; }
  if (!ctx.startSimPeer('-25,19')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const groups = keysOf();
  for (const [g, refs] of Object.entries(groups)) ctx.log(`  layout group ${g}: ${refs.length} refs in the colony's exteriors`);
  assert.ok(groups.f1mid.length > 0 && groups.f3mid.length > 0, 'the phase tables list no ColonyFactor mid-stage refs in -25,19 / -24,19');
  let [a, b] = await pairIn(ctx, SHRINE, 'fe', MARKS);
  const token = await ownerToken(ctx);
  [maxHp[a.name], maxHp[b.name]] = await Promise.all([toughen(ctx, a, 8), toughen(ctx, b, 8)]);
  const stops = [keepFull(ctx, a), keepFull(ctx, b)];
  try {
    // --- 0. The colony line's end, as seams (s1220 plays its choices, s1142 the Falco/Carnius fork).
    for (const [c, who] of [[a, 'a'], [b, 'b']]) {
      await seamStage(ctx, c, 'tr_dbattack', 50, "the Dark Brotherhood's first ambush, past (Tribunal's sleep attack)");
      for (const [q, n] of Object.entries(START[who].journal)) await seamStage(ctx, c, q, n, 'the colony line to its end (s1220, s1142, s1341)');
      for (const [g, v] of Object.entries(START[who].globals)) await seamGlobal(ctx, c, g, v, 'the colony line and ColonyTimer (not running for a seamed character)');
    }

    // --- 1. The estate, from each side's own NPC.
    await goOut(ctx, a, CONSTANS, at(AT_FALCO), CELLS[0]);
    await talkLines(ctx, a, FALCO, { side: SIDES[0], steps: [{ topic: 'estate', info: L('a', FALCO, 'estate') }] });
    await stageIs(a, 'co_estate', 10, "Falco's estate line");
    await talkLines(ctx, b, CONSTANS, { side: SIDES[1], steps: [{ topic: 'estate', info: L('b', CONSTANS, 'estate') }] });
    await stageIs(b, 'co_estate', 10, "Constans' estate line");
    ctx.log('ok 1: A took the estate from Falco, B from Constans (CO_Estate 10 each)');

    // --- 2. Aldam in the mine: his talk (20), then "follow me" (30), one player at a time.
    const asked = async (c, who, side, to) => {
      await goInto(ctx, c, to === 'a' ? FALCO : CONSTANS, MINE, AT_ALDAM);
      await talkLines(ctx, c, ALDAM, { greeting: L(who, ALDAM, 'greeting', 0), side, steps: [{ topic: 'estate', info: L(who, ALDAM, 'estate', 0) }] });
      await stageIs(c, 'co_estate', 20, "Aldam's explanation");
      await talkLines(ctx, c, ALDAM, { greeting: L(who, ALDAM, 'greeting', 1), side, steps: [{ topic: 'estate', info: L(who, ALDAM, 'estate', 1) }, { choice: 1, info: L(who, ALDAM, 1) }] });
      await stageIs(c, 'co_estate', 30, "Aldam follows (AiFollow)");
      await followKnown(ctx, c);
    };
    await asked(a, 'a', SIDES[0], 'a');
    // --- 3a. A at torch 1: yes.
    await goOut(ctx, a, ALDAM, at(TORCH[1]), TORCH[1].cell);
    await aldamNear(ctx, a, 'torch 1');
    await ctx.sleep(3_000);
    await talkLines(ctx, a, ALDAM, { greeting: L('a', ALDAM, 'greeting', 2), side: SIDES[0], steps: [{ topic: 'estate', info: L('a', ALDAM, 'estate', 2) }, { choice: 3, info: L('a', ALDAM, 3) }] });
    await stageIs(a, 'co_estate', 40, 'A chose site 1');
    assert.equal(await stage0(b, 'co_estate'), 10, "A's choice moved B's journal");
    ctx.log('ok 3a: A led Aldam to torch 1 and said yes (CO_Estate 40, factorestate 1)');
    // --- 2b/3b. B: torch 2 no, torch 3 yes.
    await asked(b, 'b', SIDES[1], 'b');
    await goOut(ctx, b, ALDAM, at(TORCH[2]), TORCH[2].cell);
    await aldamNear(ctx, b, 'torch 2');
    await ctx.sleep(3_000);
    await talkLines(ctx, b, ALDAM, { side: SIDES[1], steps: [{ topic: 'estate', info: L('b', ALDAM, 'estate', 2) }, { choice: 6, info: L('b', ALDAM, 6) }] });
    assert.equal(await stage0(b, 'co_estate'), 30, 'B\'s "no" at torch 2 moved the quest');
    await goOut(ctx, b, ALDAM, at(TORCH[3]), TORCH[3].cell);
    await aldamNear(ctx, b, 'torch 3');
    await ctx.sleep(3_000);
    await talkLines(ctx, b, ALDAM, { greeting: L('b', ALDAM, 'greeting', 2), side: SIDES[1], steps: [{ topic: 'estate', info: L('b', ALDAM, 'estate', 3) }, { choice: 7, info: L('b', ALDAM, 7) }] });
    await stageIs(b, 'co_estate', 40, 'B chose site 3');
    assert.equal(await stage0(a, 'co_estate'), 40, "B's choice moved A's journal");
    ctx.log("ok 3b: B said no at torch 2 and yes at torch 3 (CO_Estate 40, factorestate 3); A's still 40");

    // --- 4. Out of Raven Rock, days pass: A 31, B 33, then 34 and 36.
    for (const [c, dx] of [[a, 0], [b, 160]]) await goInto(ctx, c, ALDAM, SHRINE, at(AT_CONSTANS, dx));
    const reach = async (want, what) => {
      for (let n = 0; n < 8; n++) {
        const now = [await gOf(a, 'ColonyState'), await gOf(b, 'ColonyState')];
        if (now[0] >= want[0] && now[1] >= want[1]) return now;
        await Promise.all([sleepDay(ctx, a), sleepDay(ctx, b)]);
      }
      assert.fail(`${what}: ColonyState reads ${await gOf(a, 'ColonyState')} / ${await gOf(b, 'ColonyState')} after 8 days, want ${want} (ColonyEstateTimer)`);
    };
    await reach([31, 33], 'two days after the order');
    assert.deepEqual([await gOf(a, 'ColonyState'), await gOf(b, 'ColonyState')], [31, 33], "the estate states are not the sites' (A 31 for site 1, B 33 for site 3)");
    ctx.log('ok 4a: A ColonyState 31, B 33: a different estate site each');
    await reach([34, 36], 'three days more');
    await stageIs(a, 'co_estate', 50, "the estate's end (ColonyEstateTimer)");
    await stageIs(b, 'co_estate', 50, "the estate's end (ColonyEstateTimer)");
    assert.deepEqual([await gOf(a, 'ColonyState'), await gOf(b, 'ColonyState')], [34, 36], 'the final states are not the sites\' (A 34, B 36)');
    ctx.log('ok 4b: A ColonyState 34, B 36; CO_Estate 50 for both');

    // --- 5. Both in the colony: one cell, two estates.
    for (const [c, dx] of [[a, 0], [b, 160]]) await goOut(ctx, c, CONSTANS, at(AT_FALCO, dx), CELLS[0]);
    await ctx.sleep(10_000);
    const fa = await layoutUntil(ctx, token, 'fe-a', groups, layoutAfter(PATH.a), "A's colony with the first site's estate");
    const fb = await layoutUntil(ctx, token, 'fe-b', groups, layoutAfter(PATH.b), "B's colony with the third site's estate");
    ctx.log(`ok 5: one Raven Rock, two estates: A ${JSON.stringify(fa)}; B ${JSON.stringify(fb)}`);
    noDeath(ctx, a.name, 'in the colony');
    noDeath(ctx, b.name, 'in the colony');

    // --- 6. Records and relogs.
    const rec = async (m, st) => { const d = await storedUntil(ctx, m, (x) => storedGlobal(x, 'ColonyState') === st); return [storedStage(d, 'co_estate'), storedGlobal(d, 'ColonyState')]; };
    assert.deepEqual(await rec(MARKS[0], 34), [50, 34], "the server's record of A is not the first site's");
    assert.deepEqual(await rec(MARKS[1], 36), [50, 36], "the server's record of B is not the third site's");
    a = await relogFresh(ctx, a, 'fe-a', { ...BOOT, startCell: CELLS[0] });
    b = await relogFresh(ctx, b, 'fe-b', { ...BOOT, startCell: CELLS[0] });
    await globalIs(a, 'ColonyState', 34, 'after the relog');
    await globalIs(b, 'ColonyState', 36, 'after the relog');
    await ctx.sleep(10_000);
    assert.deepEqual(await layoutOf(ctx, token, 'fe-a', groups), fa, "A's colony layout changed across the relog");
    assert.deepEqual(await layoutOf(ctx, token, 'fe-b', groups), fb, "B's colony layout changed across the relog");
  } finally { for (const s of stops) await s(); }
  noLuaErrors(a, b);
  ctx.log("PASS: Aldam's three torches, two answers: each Factor's estate rose on its own site in the same Raven Rock, across relogs");
}
