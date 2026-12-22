// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1341: RAVEN ROCK'S ATTACK ON FALCO, BOTH SIDES, WITH A FRIEND (OT3-1063, finding 061). The
// proof scenario of the class table ON (DECISIONS-V2 2026-12-01, delegated): it sets
// `[sharing] scriptClasses = true` itself (SCRIPT_CLASSES_RULES), as production will.
//
// Bloodmoon.esm (every INFO below is pinned by server/test/bloodmoon-lines.test.ts, s1341):
//   - Carnius Magius (Fort Frostmoth, Imperial Cult Shrine), ColonySide 2: "assassinated" INFO
//     1083543102621012365 (CO_12a 5), then "Baslod" INFO 223453039296044114 (CO_12a 10,
//     StartScript ColonyAssassin).
//   - Falco Galenus (-25,19), ColonySide 1: "assassinated" INFO 224655295311224994 (CO_12 10,
//     StartScript ColonyAssassin); with CO_12 100, INFO 226023593226057884 (110, the reward).
//   - ColonyAssassin, a GLOBAL script the scanner classes `run: client` (reads-player, story-global,
//     dialogue-started): with the table on it runs on the talker's client only, where Falco, Baslod,
//     the guards and the two Imperials are AI-off puppets of the sim peer's. Its NPC lines go to the
//     peer as ORDERS (mwmp ordersPuppet, server core/scriptorders.ts, scriptorders.lua):
//       CO_12a: the player on the tower rug (ac_furn_rug_colony2) with steel longbow_carnius drawn:
//         20, "Baslod"->Enable (the character's fact), "Baslod"->StartCombat "Falco Galenus";
//         Falco's GetTarget "Baslod" (the holder's target, OT3-356) gives 30; then the guards
//         StartCombat "Baslod" and, once Baslod is dead and Afer Flaccus is back at his post, 100
//         (or 150 if the player comes within 512 of Falco, or 40 if the player kills him).
//       CO_12: 10 s after 10, Baslod with the same fight (20 by GetTarget, or by the 3 s timer
//         when nobody attacked: so 20 alone proves nothing), the guards on Baslod, then Capiton
//         Popillius and Cimber Valerius Enable and StartCombat "Falco Galenus"; 100 needs both dead.
// With the table OFF (finding 061) the script ran on the talker's puppets and none of the fights
// happened: CO_12a stalled at 20, CO_12's Imperials stood still.
//
// What it proves (A on Carnius's side, B on Falco's: SEAMS for CO_1-CO_11 and the side):
//   0. A and B in the shrine, the class table applied, both EEC members (faction: hook).
//   1. CO_12a, A: Carnius's two lines by real clicks (5, then 10). A is moved onto the tower rug of
//      -25,19 (mwscript: Player->Position, SEAM for the climb), given and equips the bow (equip:, SEAM: it
//      lies on the rug's table), draws it (stance:weapon): 20. The peer logs A's order
//      '[mp] script order combat on baslod ... (colonyassassin)', and A's journal reaches 30
//      (Falco's target is Baslod on the HOLDER): the attack happened. Then the script runs out by
//      itself: 100 (or 150 / 40, logged which). B, in the colony beside Falco the whole time, keeps
//      its CO_12a and CO_12 unset.
//   2. CO_12, B: Falco's "assassinated" by real clicks (10). The peer logs B's orders on Baslod and
//      then on Capiton Popillius and Cimber Valerius (combat on Falco): the Imperials attack. B kills
//      both (hitn:, SEAM for the swings: s164 plays a real melee kill): 100; Falco's reward: 110.
//      A's journal keeps its own CO_12a stage and no CO_12.
//   3. No order the server called forged or dropped for colonyassassin, no Lua error, no fatal modal;
//      both relog and keep their stages.
// THE HOOKS: faction:, quest:, gvar: (SEAMS), mwscript: Position (the moves), equip:, stance:, hitn:.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - Player->Position onto the rug (-201762 160794 1640) stands A on it (GetStandingPC);
//   - Baslod's Enable reaches the peer as A's fact and its copy takes the fight order (the order's
//     ref is a phase ref: core/scriptorders.ts sends it to the reporter's copy, OT3-271);
//   - Falco, fought by Baslod, targets him within 60 s on the peer (vanilla: at once);
//   - StopCombat orders end only the fight with the reporter's avatar (scriptorders.lua): Falco may
//     go on fighting Baslod after 30. The script does not need him to stop (the guards kill Baslod);
//     the run log says what Falco did.
// SKIPS without Bloodmoon.esm or the phase tables. RETAIL DATA + managed peer + TEST_HOOKS.
// Written in pass 26, not run.
import assert from 'node:assert/strict';
import { BOOT, SCRIPT_CLASSES_RULES, peerLines, realTables, waitClasses } from './_phase.mjs';
import { relogFresh, srvMatching, toughen } from './_journey.mjs';
import { stageOf } from './_dialogue.mjs';
import { goInto, goOut, noLuaErrors, pairIn, seamGlobal, seamStage, skipWithoutBloodmoon, stageIs, tablesEnv, talkLines } from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = SCRIPT_CLASSES_RULES + '\n[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

export const SHRINE = 'Fort Frostmoth, Imperial Cult Shrine', COLONY = '-25,19';
export const CARNIUS = 'carnius magius', FALCO = 'falco galenus', BASLOD = 'baslod';
export const CAPITON = 'capiton popillius', CIMBER = 'cimber valerius';
export const BOW = 'steel longbow_carnius', AFER_GUARD = 'afer flaccus_guard';
const EEC = 'east empire company';
const AT_CARNIUS = { x: 3504, y: 4500, z: 16407 };
/** The rug on the mining office tower (Bloodmoon.esm ref 29434 at -201762 160794 1633). */
export const RUG = { x: -201762, y: 160794, z: 1640 };
/** Where ColonyAssassin stands Falco (its first frame): B waits beside him. */
export const FALCO_POST = { x: -199788, y: 160287, z: 995 };
const MARKS = [13410, 13411];
/** The state each one starts in (SEAMS), as the plan test reads it. */
// ColonyState 20: where ColonyTimer has the colony during CO_12 / CO_12a (13 -> 20 "Colony_update 50",
// 20 -> 21 only after CO_12a 50 or CO_12 110). OT3-1471: the tower rug ColonyAssassin reads is an
// activator whose own script (Colony_E_1_F) disables it below ColonyState 3, so at the default 0 it
// was not in A's world, A never stood on it, and CO_12a stayed at 10.
export const COLONY_STATE = 20;
// OT3-1471 (27d39a14, both tries: CO_12a stuck at 30): ColonyAssassin's 100 needs Baslod dead and
// "Afer Flaccus_guard"->GetAiPackageDone after his AiTravel back to his post, and the guards exist
// only for a player who hired them in CO_11 (aferguard 1, then ColonyGuards at CO_11 >= 60 and
// ColonyState 20 disables Afer and enables Afer Flaccus_guard). A, who hired none, had the guards
// disabled in A's world ("afer flaccus_guard DISABLED via cell state"): no guard order, and the
// script waited on a disabled Afer for ever, as the game does. A starts as a player who hired Afer.
export const GUARDS_HIRED = 70;
export const START = {
  a: { journal: { co_choice: 50, co_11: GUARDS_HIRED }, globals: { colonyside: 2, colonystate: COLONY_STATE, aferguard: 1 }, factions: { [EEC]: 0 } },
  b: { journal: { co_choice: 40 }, globals: { colonyside: 1, colonystate: COLONY_STATE }, factions: { [EEC]: 0 } },
};
const S = (who, journal = {}) => ({ journal: { ...START[who].journal, ...journal }, globals: START[who].globals, factions: START[who].factions });
export const LINES = [
  { who: 'a', npc: CARNIUS, cell: SHRINE, topic: 'assassinated', info: '1083543102621012365', state: S('a'), sets: { co_12a: 5 } },
  { who: 'a', npc: CARNIUS, cell: SHRINE, topic: 'Baslod', info: '223453039296044114', state: S('a', { co_12a: 5 }), sets: { co_12a: 10 } },
  { who: 'b', npc: FALCO, cell: COLONY, topic: 'assassinated', info: '224655295311224994', state: S('b'), sets: { co_12: 10 } },
  { who: 'b', npc: FALCO, cell: COLONY, topic: 'assassinated', info: '226023593226057884', state: S('b', { co_12: 100 }), sets: { co_12: 110 } },
];
const info = (who, npc, nth = 0) => LINES.filter((l) => l.who === who && l.npc === npc)[nth].info;

/** The peer's '[mp] script order combat on <actor> by player N (colonyassassin)' lines since `from`. */
const ordersOn = (ctx, actor, from) => peerLines(ctx).slice(from)
  .filter((l) => new RegExp(`\\[mp\\] script order combat on ${actor} by player \\S+ \\(colonyassassin\\)`, 'i').test(l));
async function orderedUntil(ctx, actor, from, what, ms = 60_000) {
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(1_000)) if (ordersOn(ctx, actor, from).length) return ordersOn(ctx, actor, from)[0];
  const refused = srvMatching(ctx, /world\.script_order_(forged|dropped|refused)|scriptorder\./).slice(-4);
  assert.fail(`${what}: the peer never got a combat order on ${actor} from ColonyAssassin (finding 061); server: ${JSON.stringify(refused).slice(0, 500)}`);
}
const visibleExpr = (rec) => `!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}]`;
const deadExpr = (rec) => `((JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}]||{}).dead === true)`;

async function killWithHits(ctx, c, rec) {
  await c.waitFor(visibleExpr(rec), 60_000, `${c.name} sees ${rec} (enabled by ColonyAssassin)`);
  for (const until = Date.now() + 120_000; Date.now() < until; await ctx.sleep(1_500)) {
    if (await c.eval(`(${deadExpr(rec)}) || !(${visibleExpr(rec)})`)) return;
    await c.cmd(`hitn:${rec}:80`);
  }
  assert.fail(`${c.name}: ${rec} still stands after two minutes of blows`);
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: no phase tables (the class table is what this scenario is about)'); return; }
  if (!ctx.startSimPeer(COLONY)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await pairIn(ctx, SHRINE, 'rf', MARKS);
  for (const c of [a, b]) ctx.log(`${c.name}: ${await waitClasses(c)}`);
  const forged0 = srvMatching(ctx, /world\.script_order_forged/).length;

  // --- 0. members, each on its side.
  for (const [c, who] of [[a, 'a'], [b, 'b']]) {
    seam(ctx, c, `faction:${EEC}:1 (the join is s987's)`);
    await c.cmd(`faction:${EEC}:1`);
    for (const [q, n] of Object.entries(START[who].journal)) await seamStage(ctx, c, q, n, 'the side taken at the crossroads (s1220 plays it)');
    await seamGlobal(ctx, c, 'ColonySide', START[who].globals.colonyside, 'the side taken at the crossroads (s1220 plays it)');
    await seamGlobal(ctx, c, 'ColonyState', START[who].globals.colonystate, "the colony built up to CO_12's days (ColonyTimer; s1220 plays its start)");
    if (START[who].globals.aferguard) {
      await seamGlobal(ctx, c, 'aferguard', START[who].globals.aferguard, 'Afer hired as a guard in CO_11 (s1220 does not play CO_11)');
      seam(ctx, c, 'StartScript ColonyGuards by mwscript: (the "hire guards" line that starts it is CO_11\'s)');
      await c.cmd(`mwscript:${CARNIUS}:StartScript ColonyGuards`);
    }
  }
  ctx.log('ok 0: A on Carnius\'s side, B on Falco\'s, both EEC, the class table applied');

  // --- 1. CO_12a: A's assassination order, the rug, the bow.
  await talkLines(ctx, a, CARNIUS, { side: 0, steps: [{ topic: 'assassinated', info: info('a', CARNIUS, 0) }, { topic: 'Baslod', info: info('a', CARNIUS, 1) }] });
  await stageIs(a, 'co_12a', 10, "Carnius's order (StartScript ColonyAssassin)");
  await goOut(ctx, b, CARNIUS, { x: FALCO_POST.x + 150, y: FALCO_POST.y, z: FALCO_POST.z }, COLONY);
  await goOut(ctx, a, CARNIUS, RUG, COLONY);
  await a.waitFor(visibleExpr(AFER_GUARD), 60_000, "A sees Afer Flaccus_guard in the colony (ColonyGuards enabled him in A's world)");
  seam(ctx, a, `${BOW} given and equipped with equip: (it lies on the table beside the rug)`);
  await a.cmd(`equip:${BOW}:16`);
  await a.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(BOW)}) >= 0`, 15_000, 'the bow is in hand');
  const from1 = peerLines(ctx).length;
  await a.cmd('stance:weapon');
  await a.waitFor('window.omw.state.stance === "weapon"', 10_000, 'the bow is drawn');
  await stageIs(a, 'co_12a', 20, 'the bow drawn on the rug (GetStandingPC + GetWeaponDrawn + HasItemEquipped)', 60_000);
  const o1 = await orderedUntil(ctx, BASLOD, from1, "A's ColonyAssassin set Baslod on Falco");
  ctx.log(`ok 1a: 20, and the peer took the order: ${o1.trim().slice(0, 160)}`);
  await stageIs(a, 'co_12a', 30, "Falco fought Baslod on the peer (GetTarget reads the holder's target)", 90_000);
  ctx.log('ok 1b: CO_12a 30: Baslod attacked Falco and ran off (finding 061: stalled at 20 with the table off)');
  const guards = ordersOn(ctx, 'afer flaccus_guard', from1).length + ordersOn(ctx, 'garnas uvalen_guard', from1).length;
  ctx.log(`  (the guards' orders on Baslod so far: ${guards})`);
  let endA;
  for (const until = Date.now() + 180_000; Date.now() < until && endA === undefined; await ctx.sleep(2_000)) {
    const n = await stageOf(a, 'co_12a');
    if ([40, 100, 150].includes(Number(n))) endA = Number(n);
  }
  assert.ok(endA !== undefined, `A's CO_12a never ran out (reads ${await stageOf(a, 'co_12a')}): Baslod never died to the guards, or Afer never got back to his post`);
  ctx.log(`ok 1c: CO_12a ${endA} (${{ 40: 'A killed Falco', 100: 'the guards killed Baslod and went back', 150: 'A was seen' }[endA]})`);
  assert.equal(await stageOf(b, 'co_12a'), undefined, "A's assassination moved B's CO_12a");
  assert.equal(await stageOf(b, 'co_12'), undefined, "A's assassination moved B's CO_12");

  // --- 2. CO_12: B protects Falco.
  await a.cmd('stance:none');
  await goInto(ctx, a, FALCO, SHRINE, AT_CARNIUS);
  const from2 = peerLines(ctx).length;
  await talkLines(ctx, b, FALCO, { side: 0, steps: [{ topic: 'assassinated', info: info('b', FALCO, 0) }] });
  await stageIs(b, 'co_12', 10, "Falco's request (StartScript ColonyAssassin)");
  const o2 = await orderedUntil(ctx, BASLOD, from2, "B's ColonyAssassin set Baslod on Falco (10 s after 10)", 90_000);
  ctx.log(`ok 2a: the peer took B's order: ${o2.trim().slice(0, 160)}`);
  const oc = await orderedUntil(ctx, CAPITON, from2, 'Capiton Popillius set on Falco', 120_000);
  const ov = await orderedUntil(ctx, CIMBER, from2, 'Cimber Valerius set on Falco', 30_000);
  ctx.log(`ok 2b: the Imperials were ordered on Falco: ${oc.trim().slice(0, 120)} | ${ov.trim().slice(0, 120)}`);
  seam(ctx, b, 'the two Imperials killed with hitn: (s164 plays a real melee kill)');
  // OT3-1602 (hbada13b8 webgpu, first try): B's blows fork each Imperial onto B, and the archer's
  // last dire viperarrow (40 + poison) killed a fresh 40-hp B a moment after he fell: B woke in the
  // Fort Frostmoth shrine and waited 60 s for a Falco three cells away. A level-1 character who
  // picks a fight with two Imperial archers can die in vanilla too; B is raised first, as s1310 does.
  await toughen(ctx, b);
  const deaths0 = new Set(srvMatching(ctx, /^player\.death$/));
  await killWithHits(ctx, b, CAPITON);
  await killWithHits(ctx, b, CIMBER);
  const died = srvMatching(ctx, /^player\.death$/).filter((l) => !deaths0.has(l));
  assert.deepEqual(died, [], `a player died in the fight with the Imperials (the wait for Falco would time out in the shrine): ${JSON.stringify(died).slice(0, 300)}`);
  await stageIs(b, 'co_12', 100, 'both attackers dead (GetDeadCount)', 60_000);
  await talkLines(ctx, b, FALCO, { side: 0, steps: [{ topic: 'assassinated', info: info('b', FALCO, 1) }] });
  await stageIs(b, 'co_12', 110, "Falco's thanks");
  assert.equal(await stageOf(a, 'co_12'), undefined, "B's protection moved A's CO_12");
  assert.equal(await stageOf(a, 'co_12a'), endA, "B's protection moved A's CO_12a");
  ctx.log('ok 2c: CO_12 100 by B\'s kills, 110 by Falco\'s thanks; A keeps its own stages');

  // --- 3. Nothing refused, nothing broken, both relog.
  const forged = srvMatching(ctx, /world\.script_order_forged/).slice(forged0).filter((l) => /colonyassassin/i.test(l));
  assert.deepEqual(forged, [], `the server called ColonyAssassin's orders forged: ${JSON.stringify(forged).slice(0, 400)}`);
  for (const c of [a, b]) assert.equal(await c.eval(`!!document.getElementById('mp-error-modal')`), false, `${c.name}: the fatal modal was shown`);
  noLuaErrors(a, b);
  a = await relogFresh(ctx, a, 'rf-a', { ...BOOT, startCell: SHRINE });
  b = await relogFresh(ctx, b, 'rf-b', { ...BOOT, startCell: COLONY });
  await stageIs(a, 'co_12a', endA, 'A after the relog');
  await stageIs(b, 'co_12', 110, 'B after the relog');
  ctx.log(`PASS: with the class table on, ColonyAssassin's fights reached the peer for both sides: A's CO_12a ran to ${endA}, B's CO_12 to 110; neither moved the other`);
}

const seam = (ctx, c, what) => ctx.log(`SEAM (${c.name}): ${what}`);
