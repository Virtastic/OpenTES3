// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1220: RAVEN ROCK, THE TWO EXCLUSIVE CHOICES AND THE BUILDING EACH ONE PUTS UP. Ticket OT3-1030
// (multiplayer end to end, Bloodmoon: the East Empire Company's Raven Rock line past CO_1, and the
// colony's growth as a per-character world change). s987 plays the join and CO_1; s462 proves
// two colony stages side by side with the stage SET by hook. Here the stage comes from the dialogue.
//
// Bloodmoon.esm (every INFO below is pinned by server/test/bloodmoon-lines.test.ts, LINES):
//   CO_Choice "Making a Choice": with CO_3 >= 70 Falco Galenus greets with the crossroads (INFO
//     122688643221828220); "aiding me" tells his reason (14474317972410625803: CO_Choice 22) and
//     then asks (13804127071074624920: Choice 1 yes / 2 no). Yes: 1307668252958912919, CO_Choice 40,
//     ColonySide 1. Carnius Magius (Fort Frostmoth) answers "aiding me" at >= 20 with his offer
//     (1198821995279888290: 25), then asks (3673208881304510560: Choice 3 / 4); 3 is
//     21654105471991116184: CO_Choice 50, ColonySide 2. The sides are exclusive for the rest of the
//     line: every later assignment comes from the chosen one, and ColonySide filters it.
//   CO_4 "Setting up Shop": the smith or the trader. Falco's side: Falco "decision"
//     (496318281606632531: 20), the menu (2370917710697717552), Smith (2454423943185026638), "Yes,
//     I'm sure" (1803322310157231343: CO_4 30, ColonyService 1); Carnius is told (96263195263629694:
//     300 gold, 50, StartScript ColonyServTimer). Carnius's side: "decision" (720711278267008473: 20),
//     the menu (16742146962583030910), Trader (889721290232449743: CO_4 70, ColonyService 2,
//     StartScript ColonyServTimer). ColonyServTimer (a client-class global script) waits a day and
//     raises ColonyService 1 -> 3 or 2 -> 4 (the construction site), a day more and writes CO_4 80 or
//     90. Carnius's greeting to Falco's man at 80 (26627217472575114922) and his "assignment" to his
//     own at 90 (30476321962405714204) finish it: ColonyService 5 (the smithy) or 6 (the trader).
//   The buildings (-25,19): the statics run ColonyServSmith (shown at 5), ColonyServTrader (at 6),
//     ColonyServSmithConst (shown at 3, hidden < 3 and >= 5), ColonyServTraderConst (at 4), and
//     ColonyServSmithDisable / ColonyServTraderDisable clear the trees and rocks of the site at 3/5
//     or 4/6. ColonyService and ColonySide are written only by dialogue and client-class scripts,
//     so they are story globals (the character's own, colonystate851.test.ts's rule).
//
// What it proves (A and B, EEC members, at CO_3 70 and ColonyState 5: SEAMS for CO_1-CO_3):
//   1. Both hear Falco's crossroads and his reason by real clicks (CO_Choice 22 each). A says yes
//      (40, ColonySide 1); B says no (Falco's "no" line), still 22, ColonySide 0.
//   2. In the shrine B takes Carnius's offer (25, then 50, ColonySide 2); A, who sided with Falco,
//      asks the same topic of the same NPC and gets Carnius's "disappointed" line. Each one's
//      ColonySide and CO_Choice are its own in the engine and on the server's record.
//   3. CO_4: B chooses the TRADER with Carnius (70, ColonyService 2); A chooses the SMITH with
//      Falco (30, ColonyService 1) and tells Carnius (50, +300 gold). Neither moved the other.
//   4. Both stand in Raven Rock and sleep a day: A's ColonyService 3, B's 4. The server holds A's
//      construction site of the smithy shown and the trader's hidden, B's the other way round.
//      A second day: CO_4 80 for A, 90 for B.
//   5. The reports: Carnius's greeting gives A ColonyService 5 (100); his "assignment" gives B 6
//      (110), and B's next "assignment" is Carnius's CO_5 opening (981527630664322376) while A's
//      Falco "assignment" is Falco's CO_5 lead (216841255949681935): the line forks by side.
//   6. Back in Raven Rock together: A's world has the smithy (its refs not hidden, the trader's
//      hidden); B's has the trader (the reverse); both construction sites are gone for both; the
//      cleared trees are each one's own (A: the smithy site's, B: the trader site's).
//   7. The stored records hold each one's CO_Choice, CO_4, ColonySide and ColonyService; both relog
//      and keep them; the facts of 6 are unchanged after the relogs.
// THE HOOKS, plainly: faction: only if the real join is refused (s987's fallback, WARN); quest: and
// gvar: for the SEAMS; mwscript: PositionCell/Position between the shrine and the colony (scriptMove);
// sleep: for the days (s724). Everything else is the dialogue window's own clicks.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - Player->Position -197322 160200 900 lands beside Falco in -25,19, and PositionCell 3504 4500
//     16407 beside Carnius in the shrine;
//   - ColonyServTimer, started by the dialogue result, runs on the speaker's client and sees Day move
//     on a 24 h sleep: (restSky "personal", as WereCheckScript does in s724);
//   - the colony statics' local scripts run on each client while it stands in -25,19, so their
//     Disable/Enable are captured as that character's facts (s462).
// SKIPS without Bloodmoon.esm or the phase tables. RETAIL DATA + managed peer + TEST_HOOKS.
// Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, ownerToken, realTables } from './_phase.mjs';
import { STEP, countOf, factionOf, relogFresh } from './_journey.mjs';
import { goodbye, stageOf } from './_dialogue.mjs';
import { converse } from './_contract.mjs';
import {
  factSet, gOf, globalIs, goInto, goOut, noLuaErrors, pairIn, refsRunning, seamGlobal, seamStage, skipWithoutBloodmoon,
  stageIs, storedGlobal, storedOf, storedStage, storedUntil, tablesEnv, talkLines,
} from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = 'restSky = "personal"';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

export const SHRINE = 'Fort Frostmoth, Imperial Cult Shrine', COLONY = '-25,19';
const CARNIUS = 'carnius magius', FALCO = 'falco galenus', EEC = 'east empire company';
const AT_CARNIUS = { x: 3504, y: 4500, z: 16407 }, AT_FALCO = { x: -197322, y: 160200, z: 900 };
const SIDES = [0, Math.PI];
const MARKS = [12200, 12201];
/** The state both stand at when the scenario starts (SEAMS), as the plan test reads it. */
export const START = { journal: { co_1: 50, co_2: 90, co_3: 70 }, globals: { colonystate: 5 }, factions: { [EEC]: 0 } };

// Every line the scenario clicks, in order, with the character state it is clicked in (the plan test
// replays each against the ESMs: the INFO exists, the speaker may say it, and it is the first match).
const S = (journal = {}, globals = {}, extra = {}) => ({ journal: { ...START.journal, ...journal }, globals: { ...START.globals, ...globals }, factions: START.factions, ...extra });
export const LINES = [
  // 1. Falco, both.
  { who: 'a,b', npc: FALCO, cell: COLONY, topic: 'greeting', info: '122688643221828220', state: S() },
  { who: 'a,b', npc: FALCO, cell: COLONY, topic: 'crossroads', info: '12678216553270314585', state: S() },
  { who: 'a,b', npc: FALCO, cell: COLONY, topic: 'aiding me', info: '14474317972410625803', state: S(), sets: { co_choice: 22 } },
  { who: 'a,b', npc: FALCO, cell: COLONY, topic: 'aiding me', info: '13804127071074624920', state: S({ co_choice: 22 }) },
  { who: 'a', npc: FALCO, cell: COLONY, choice: 1, info: '1307668252958912919', state: S({ co_choice: 22 }, {}, { choice: 1 }), sets: { co_choice: 40, colonyside: 1 } },
  { who: 'b', npc: FALCO, cell: COLONY, choice: 2, info: '250902982322346677', state: S({ co_choice: 22 }, {}, { choice: 2 }) },
  // 2. Carnius: B joins him, A is turned away.
  { who: 'b', npc: CARNIUS, cell: SHRINE, topic: 'greeting', info: '31518116191877621451', state: S({ co_choice: 22 }) },
  { who: 'b', npc: CARNIUS, cell: SHRINE, topic: 'aiding me', info: '1198821995279888290', state: S({ co_choice: 22 }), sets: { co_choice: 25 } },
  { who: 'b', npc: CARNIUS, cell: SHRINE, topic: 'aiding me', info: '3673208881304510560', state: S({ co_choice: 25 }) },
  { who: 'b', npc: CARNIUS, cell: SHRINE, choice: 3, info: '21654105471991116184', state: S({ co_choice: 25 }, {}, { choice: 3 }), sets: { co_choice: 50, colonyside: 2 } },
  { who: 'a', npc: CARNIUS, cell: SHRINE, topic: 'greeting', info: '16591690744239055', state: S({ co_choice: 40 }, { colonyside: 1 }) },
  { who: 'a', npc: CARNIUS, cell: SHRINE, topic: 'aiding me', info: '1543619101927727209', state: S({ co_choice: 40 }, { colonyside: 1 }) },
  // 3. CO_4: B the trader with Carnius; A the smith with Falco, then Carnius told.
  { who: 'b', npc: CARNIUS, cell: SHRINE, topic: 'assignment', info: '2280633922956519189', state: S({ co_choice: 50 }, { colonyside: 2 }) },
  { who: 'b', npc: CARNIUS, cell: SHRINE, topic: 'decision', info: '720711278267008473', state: S({ co_choice: 50 }, { colonyside: 2 }), sets: { co_4: 20 } },
  { who: 'b', npc: CARNIUS, cell: SHRINE, topic: 'decision', info: '16742146962583030910', state: S({ co_choice: 50, co_4: 20 }, { colonyside: 2 }) },
  { who: 'b', npc: CARNIUS, cell: SHRINE, choice: 5, info: '889721290232449743', state: S({ co_choice: 50, co_4: 20 }, { colonyside: 2 }, { choice: 5 }), sets: { co_4: 70, colonyservice: 2 } },
  { who: 'a', npc: FALCO, cell: COLONY, topic: 'assignment', info: '25628939440029878', state: S({ co_choice: 40 }, { colonyside: 1 }) },
  { who: 'a', npc: FALCO, cell: COLONY, topic: 'decision', info: '496318281606632531', state: S({ co_choice: 40 }, { colonyside: 1 }), sets: { co_4: 20 } },
  { who: 'a', npc: FALCO, cell: COLONY, topic: 'decision', info: '2370917710697717552', state: S({ co_choice: 40, co_4: 20 }, { colonyside: 1 }) },
  { who: 'a', npc: FALCO, cell: COLONY, choice: 1, info: '2454423943185026638', state: S({ co_choice: 40, co_4: 20 }, { colonyside: 1 }, { choice: 1 }) },
  { who: 'a', npc: FALCO, cell: COLONY, choice: 4, info: '1803322310157231343', state: S({ co_choice: 40, co_4: 20 }, { colonyside: 1 }, { choice: 4 }), sets: { co_4: 30, colonyservice: 1 } },
  { who: 'a', npc: CARNIUS, cell: SHRINE, topic: 'greeting', info: '97251368983329196', state: S({ co_choice: 40, co_4: 30 }, { colonyside: 1, colonyservice: 1 }) },
  { who: 'a', npc: CARNIUS, cell: SHRINE, topic: 'decision', info: '96263195263629694', state: S({ co_choice: 40, co_4: 30 }, { colonyside: 1, colonyservice: 1 }), sets: { co_4: 50 } },
  // 5. The reports and the fork into CO_5.
  { who: 'a', npc: CARNIUS, cell: SHRINE, topic: 'greeting', info: '26627217472575114922', state: S({ co_choice: 40, co_4: 80 }, { colonyside: 1, colonyservice: 3 }), sets: { co_4: 100, colonyservice: 5 } },
  { who: 'b', npc: CARNIUS, cell: SHRINE, topic: 'greeting', info: '1191715434222227750', state: S({ co_choice: 50, co_4: 90 }, { colonyside: 2, colonyservice: 4 }) },
  { who: 'b', npc: CARNIUS, cell: SHRINE, topic: 'assignment', info: '30476321962405714204', state: S({ co_choice: 50, co_4: 90 }, { colonyside: 2, colonyservice: 4 }), sets: { co_4: 110, colonyservice: 6 } },
  { who: 'b', npc: CARNIUS, cell: SHRINE, topic: 'assignment', info: '981527630664322376', state: S({ co_choice: 50, co_4: 110 }, { colonyside: 2, colonyservice: 6 }), sets: { co_5: 10 } },
  { who: 'a', npc: FALCO, cell: COLONY, topic: 'assignment', info: '216841255949681935', state: S({ co_choice: 40, co_4: 100 }, { colonyside: 1, colonyservice: 5 }) },
];
const line = (who, npc, topicOrChoice, nth = 0) => {
  const hits = LINES.filter((l) => l.who.split(',').includes(who) && l.npc === npc && (l.topic === topicOrChoice || l.choice === topicOrChoice));
  assert.ok(hits[nth], `s1220: no LINES entry for ${who} ${npc} ${topicOrChoice} #${nth}`);
  return hits[nth].info;
};
const T = (who, npc, topic, nth = 0) => ({ topic, info: line(who, npc, topic, nth) });
const C = (who, npc, n, nth = 0) => ({ choice: n, info: line(who, npc, n, nth) });

/** The colony refs each ColonyServ* script holds (script-classes.json attachedTo; phase-refs.json). */
export const BUILDINGS = {
  smith: ['colonyservsmith'], trader: ['colonyservtrader'], smithSite: ['colonyservsmithconst'], traderSite: ['colonyservtraderconst'],
  smithTrees: ['colonyservsmithdisable'], traderTrees: ['colonyservtraderdisable'],
};
/** The layout a character's colony has after its ColonyService took the values `services` in turn:
 *  each BUILDINGS group -> true shown / false hidden. The scripts, as Bloodmoon.esm has them:
 *  ColonyServSmith hides < 5 and shows at 5; ColonyServTrader hides < 6, shows at 6;
 *  ColonyServSmithConst hides < 3, shows at 3, hides >= 5; ColonyServTraderConst hides < 4, shows
 *  at 4, hides >= 6; ColonyServSmithDisable hides at 3 or 5, ColonyServTraderDisable at 4 or 6
 *  (never shown again). The base content has every one of these refs enabled. */
export function layoutAfter(services) {
  const v = { smith: true, trader: true, smithSite: true, traderSite: true, smithTrees: true, traderTrees: true };
  for (const s of services) {
    if (s < 5) v.smith = false; else if (s === 5) v.smith = true;
    if (s < 6) v.trader = false; else if (s === 6) v.trader = true;
    if (s < 3) v.smithSite = false; else if (s === 3) v.smithSite = true; else if (s >= 5) v.smithSite = false;
    if (s < 4) v.traderSite = false; else if (s === 4) v.traderSite = true; else if (s >= 6) v.traderSite = false;
    if (s === 3 || s === 5) v.smithTrees = false;
    if (s === 4 || s === 6) v.traderTrees = false;
  }
  return v;
}
/** The ColonyService values each one passes through (A: Falco's smith; B: Carnius's trader). */
export const PATH = { a: [0, 1, 3, 5], b: [0, 2, 4, 6] };

async function joinEEC(ctx, c, side) {
  await converse(ctx, c, CARNIUS, [{ topic: 'join the east empire company' }, { choice: 1 }], { side, keepOpen: true })
    .catch((e) => ctx.log(`  (${c.name}: the join conversation stopped: ${e.message})`));
  const member = async () => { const f = await factionOf(c, EEC); return f !== undefined && f !== null && String(f) !== ''; };
  for (const until = Date.now() + 10_000; Date.now() < until && !(await member());) await ctx.sleep(500);
  await goodbye(c).catch(() => {});
  if (await member()) return true;
  ctx.log(`WARN: ${c.name}: the real join did not make ${c.name} a member (the rank-0 requirements?); faction: hook, as s987`);
  await c.cmd(`faction:${EEC}:1`);
  for (const until = Date.now() + STEP; Date.now() < until && !(await member());) await ctx.sleep(500);
  assert.ok(await member(), `${c.name} is not a member of the East Empire Company even after the faction: hook`);
  return false;
}
const toColony = (ctx, c, dx = 0) => goOut(ctx, c, CARNIUS, { ...AT_FALCO, x: AT_FALCO.x + dx }, COLONY);
const toShrine = (ctx, c, dx = 0) => goInto(ctx, c, FALCO, SHRINE, { ...AT_CARNIUS, x: AT_CARNIUS.x + dx });

/** The layout the server holds for a character: each BUILDINGS group -> 'shown' | 'hidden' | 'mixed'
 *  (hidden = a `disabled` fact on the ref; the base content has every one of them enabled). */
async function layoutOf(ctx, token, label, groups) {
  const off = await factSet(ctx, token, label, COLONY, 'disabled');
  const out = {};
  for (const [g, keys] of Object.entries(groups)) {
    const n = keys.filter((k) => off.has(k)).length;
    out[g] = n === 0 ? 'shown' : n === keys.length ? 'hidden' : `mixed ${n}/${keys.length}`;
  }
  return out;
}
/** Waits until the character's layout agrees with `want` (true shown, false hidden, null any). */
async function layoutUntil(ctx, token, label, groups, want, what, ms = 90_000) {
  let got = null;
  const ok = () => Object.entries(want).every(([g, w]) => w === null || got[g] === (w ? 'shown' : 'hidden'));
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(2_000)) { got = await layoutOf(ctx, token, label, groups); if (ok()) return got; }
  assert.fail(`${what}: the server's facts give ${label} ${JSON.stringify(got)}, want ${JSON.stringify(want)} (true shown, false hidden)`);
}
async function sleepDay(ctx, c) {
  await c.eval("window.omw.state.slept = ''; 1");
  await c.cmd('sleep:24');
  await c.waitFor('String(window.omw.state.slept||"") !== ""', 90_000, `${c.name}: the engine answered the 24 h sleep`);
  await ctx.sleep(4_000); // ColonyServTimer sees the new Day on a frame
}
async function sides(c) { return { side: await gOf(c, 'ColonySide'), choice: await stageOf(c, 'co_choice'), co4: await stageOf(c, 'co_4'), service: await gOf(c, 'ColonyService') }; }

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: no phase tables (the scanner needs retail data)'); return; }
  if (!ctx.startSimPeer(COLONY)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const groups = Object.fromEntries(Object.entries(BUILDINGS).map(([g, s]) => [g, refsRunning(COLONY, s)]));
  for (const [g, keys] of Object.entries(groups)) assert.ok(keys.length > 0, `the phase tables list no ref of ${COLONY} running ${BUILDINGS[g].join('/')}`);
  let [a, b] = await pairIn(ctx, SHRINE, 'rs', MARKS);
  const token = await ownerToken(ctx);

  // --- 0. members at the crossroads (CO_1-CO_3 are SEAMS: s987 plays CO_1).
  const real = await Promise.all([joinEEC(ctx, a, SIDES[0]), joinEEC(ctx, b, SIDES[1])]);
  ctx.log(`ok: both joined the East Empire Company (${real.map((x) => (x ? 'real dialogue' : 'faction: hook')).join(', ')})`);
  for (const c of [a, b]) {
    // As s724/s728: Tribunal's dbattackScript rolls an ambush on every sleep below its stage 50.
    await seamStage(ctx, c, 'tr_dbattack', 50, "the Dark Brotherhood's first ambush, past (Tribunal's sleep attack)");
    for (const [q, n] of Object.entries(START.journal)) await seamStage(ctx, c, q, n, 'the first three assignments (s987 plays CO_1; CO_2 and CO_3 are not played)');
    await seamGlobal(ctx, c, 'ColonyState', START.globals.colonystate, 'the colony as CO_3\'s hand-in and three days leave it (ColonyTimer is not running for a seamed character)');
  }

  // --- 1. Falco's crossroads; A says yes, B says no.
  await toColony(ctx, a); await toColony(ctx, b, 160);
  const falcoBoth = (c) => [T(c, FALCO, 'crossroads'), T(c, FALCO, 'aiding me', 0), T(c, FALCO, 'aiding me', 1)];
  await Promise.all([
    talkLines(ctx, a, FALCO, { greeting: line('a', FALCO, 'greeting'), side: SIDES[0], steps: [...falcoBoth('a'), C('a', FALCO, 1, 0)] }),
    talkLines(ctx, b, FALCO, { greeting: line('b', FALCO, 'greeting'), side: SIDES[1], steps: [...falcoBoth('b'), C('b', FALCO, 2)] }),
  ]);
  await stageIs(a, 'co_choice', 40, 'A sided with Falco');
  await globalIs(a, 'ColonySide', 1, 'A sided with Falco');
  await stageIs(b, 'co_choice', 22, 'B heard Falco out and said no');
  assert.equal(await gOf(b, 'ColonySide'), 0, `A's choice set B's ColonySide (B said no to Falco)`);
  ctx.log('ok 1: A sided with Falco (40, ColonySide 1); B said no (22, ColonySide 0)');

  // --- 2. Carnius: B takes his offer; A gets his scorn.
  await toShrine(ctx, a); await toShrine(ctx, b, 160);
  await talkLines(ctx, b, CARNIUS, { greeting: line('b', CARNIUS, 'greeting'), side: SIDES[1], steps: [T('b', CARNIUS, 'aiding me', 0), T('b', CARNIUS, 'aiding me', 1), C('b', CARNIUS, 3)] });
  await stageIs(b, 'co_choice', 50, 'B sided with Carnius');
  await globalIs(b, 'ColonySide', 2, 'B sided with Carnius');
  await talkLines(ctx, a, CARNIUS, { greeting: line('a', CARNIUS, 'greeting'), side: SIDES[0], steps: [T('a', CARNIUS, 'aiding me')] });
  assert.deepEqual([await stageOf(a, 'co_choice'), await gOf(a, 'ColonySide')], [40, 1], "B's choice, or Carnius's scorn, moved A's side");
  for (const [m, want] of [[MARKS[0], [40, 1]], [MARKS[1], [50, 2]]]) {
    const d = await storedUntil(ctx, m, (x) => storedStage(x, 'co_choice') === want[0] && storedGlobal(x, 'ColonySide') === want[1]);
    assert.deepEqual([storedStage(d, 'co_choice'), storedGlobal(d, 'ColonySide')], want, `the server's record (mark ${m}) does not hold its own side`);
  }
  ctx.log('ok 2: B sided with Carnius (50, ColonySide 2); A, Falco\'s, got Carnius\'s "disappointed" line; the records agree');

  // --- 3. CO_4: B the trader with Carnius; A the smith with Falco, then Carnius told.
  await talkLines(ctx, b, CARNIUS, { side: SIDES[1], steps: [T('b', CARNIUS, 'assignment', 0), T('b', CARNIUS, 'decision', 0), T('b', CARNIUS, 'decision', 1), C('b', CARNIUS, 5)] });
  await stageIs(b, 'co_4', 70, 'B chose the trader');
  await globalIs(b, 'ColonyService', 2, 'B chose the trader');
  assert.equal(await gOf(a, 'ColonyService'), 0, "B's trader moved A's ColonyService");
  await toColony(ctx, a);
  await talkLines(ctx, a, FALCO, { side: SIDES[0], steps: [T('a', FALCO, 'assignment'), T('a', FALCO, 'decision', 0), T('a', FALCO, 'decision', 1), C('a', FALCO, 1, 1), C('a', FALCO, 4)] });
  await stageIs(a, 'co_4', 30, 'A chose the smith');
  await globalIs(a, 'ColonyService', 1, 'A chose the smith');
  await toShrine(ctx, a);
  const gold0 = await countOf(a, 'gold_001');
  await talkLines(ctx, a, CARNIUS, { greeting: line('a', CARNIUS, 'greeting', 1), side: SIDES[0], steps: [T('a', CARNIUS, 'decision')] });
  await stageIs(a, 'co_4', 50, 'Carnius was told');
  assert.ok((await countOf(a, 'gold_001')) >= gold0 + 300, `Carnius's 300 gold did not reach A (${gold0} -> ${await countOf(a, 'gold_001')})`);
  assert.deepEqual([await stageOf(b, 'co_4'), await gOf(b, 'ColonyService')], [70, 2], "A's smith moved B's CO_4 or ColonyService");
  ctx.log('ok 3: B ordered the trader (70, ColonyService 2), A the smithy (50, ColonyService 1, 300 gold)');

  // --- 4. Two days in the colony: each one's construction site.
  await toColony(ctx, a); await toColony(ctx, b, 160);
  await Promise.all([sleepDay(ctx, a), sleepDay(ctx, b)]);
  await globalIs(a, 'ColonyService', 3, 'a day after the order (ColonyServTimer)', 60_000);
  await globalIs(b, 'ColonyService', 4, 'a day after the order (ColonyServTimer)', 60_000);
  const la = await layoutUntil(ctx, token, 'rs-a', groups, layoutAfter(PATH.a.slice(0, 3)), "A's construction site (ColonyService 3)");
  const lb = await layoutUntil(ctx, token, 'rs-b', groups, layoutAfter(PATH.b.slice(0, 3)), "B's construction site (ColonyService 4)");
  ctx.log(`ok 4a: one cell, two construction sites: A ${JSON.stringify(la)}, B ${JSON.stringify(lb)}`);
  await Promise.all([sleepDay(ctx, a), sleepDay(ctx, b)]);
  await stageIs(a, 'co_4', 80, 'the second day (ColonyServTimer: the smithy nearly done)', 60_000);
  await stageIs(b, 'co_4', 90, 'the second day (ColonyServTimer: the trader nearly done)', 60_000);

  // --- 5. The reports, and the line forks.
  await toShrine(ctx, a); await toShrine(ctx, b, 160);
  await talkLines(ctx, a, CARNIUS, { greeting: line('a', CARNIUS, 'greeting', 2), side: SIDES[0] });
  await stageIs(a, 'co_4', 100, "Carnius's greeting to Falco's man");
  await globalIs(a, 'ColonyService', 5, 'the smithy stands');
  await talkLines(ctx, b, CARNIUS, { greeting: line('b', CARNIUS, 'greeting', 1), side: SIDES[1], steps: [T('b', CARNIUS, 'assignment', 1), T('b', CARNIUS, 'assignment', 2)] });
  await stageIs(b, 'co_4', 110, "Carnius's assignment to his own");
  await globalIs(b, 'ColonyService', 6, 'the trader stands');
  await stageIs(b, 'co_5', 10, "Carnius's next assignment (CO_5)");
  assert.equal(await stageOf(a, 'co_5'), undefined, "B's CO_5 reached A");
  await toColony(ctx, a); await toColony(ctx, b, 160);
  await talkLines(ctx, a, FALCO, { side: SIDES[0], steps: [T('a', FALCO, 'assignment', 1)] });
  ctx.log('ok 5: A reported the smithy (100, ColonyService 5) and got Falco\'s CO_5 lead; B reported the trader (110, 6) and got Carnius\'s CO_5 10');

  // --- 6. One colony, two layouts.
  const fa = await layoutUntil(ctx, token, 'rs-a', groups, layoutAfter(PATH.a), "A's colony with the smithy");
  const fb = await layoutUntil(ctx, token, 'rs-b', groups, layoutAfter(PATH.b), "B's colony with the trader");
  ctx.log(`ok 6: A ${JSON.stringify(fa)}; B ${JSON.stringify(fb)}`);

  // --- 7. The records and the relogs.
  const rec = async (m) => { const d = await storedOf(ctx, m); return [storedStage(d, 'co_choice'), storedStage(d, 'co_4'), storedGlobal(d, 'ColonySide'), storedGlobal(d, 'ColonyService')]; };
  await storedUntil(ctx, MARKS[0], (d) => storedGlobal(d, 'ColonyService') === 5);
  await storedUntil(ctx, MARKS[1], (d) => storedGlobal(d, 'ColonyService') === 6);
  assert.deepEqual(await rec(MARKS[0]), [40, 100, 1, 5], "the server's record of A is not Falco's smithy");
  assert.deepEqual(await rec(MARKS[1]), [50, 110, 2, 6], "the server's record of B is not Carnius's trader");
  a = await relogFresh(ctx, a, 'rs-a', { ...BOOT, startCell: COLONY });
  b = await relogFresh(ctx, b, 'rs-b', { ...BOOT, startCell: COLONY });
  assert.deepEqual(await sides(a), { side: 1, choice: 40, co4: 100, service: 5 }, 'A came back changed');
  assert.deepEqual(await sides(b), { side: 2, choice: 50, co4: 110, service: 6 }, 'B came back changed');
  await ctx.sleep(10_000);
  assert.deepEqual(await layoutOf(ctx, token, 'rs-a', groups), fa, "A's colony layout changed across the relog");
  assert.deepEqual(await layoutOf(ctx, token, 'rs-b', groups), fb, "B's colony layout changed across the relog");
  noLuaErrors(a, b);
  ctx.log('PASS: Falco or Carnius, smith or trader: each character\'s choices built its own Raven Rock, by real dialogue, across relogs');
}
