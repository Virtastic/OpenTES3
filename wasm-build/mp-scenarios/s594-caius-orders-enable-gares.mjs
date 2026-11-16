// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s594: CAIUS'S REAL "ORDERS" CLICKS BRING DAGOTH GARES IN, FOR THAT CHARACTER ONLY (the gap
// OT3-623 named: "no scenario yet drives the real Orders click through to Gares standing").
//
// Vanilla Startup runs `"dagoth gares"->Disable`, and since OT3-541 the world runs Startup once
// as the shared base, so he is disabled for everyone. Only Caius's "Orders" INFO brings him in:
//   Journal "A2_2_6thHouse" 5 ; Player->AddItem Gold_001 400 ; "dagoth gares"->enable
// s445 stands in for that INFO with two hooks (quest: 5 and setenabled:). Here the result script
// itself runs, and the character must end up with the `enabled` fact (phase.capture), which the
// peer's overlay then stands up in that character's phase and in nobody else's.
// WHO WRITES THE FACT (OT3-676). Not the client's report: this scenario's first run (bake 9)
// failed here, with no enable note on A's engine. World::enable records a change only, and an
// engine disables the Startup refs only in the session that plays chargen (Main starts Startup at
// CharGenState 1): a ?start= client, like every returning character, holds Gares ENABLED (the
// content default of a cell it has not loaded), so the dialogue's Enable changes nothing and
// sends nothing. The server derives it instead: the tables list the enable in the same result
// as `Journal A2_2_6thHouse 5`, so the accepted stage writes the fact (phase/stageenable.ts,
// phase.capture from=stage). A client that did play chargen this session also reports it
// (from=human): the same fact again.
//
// THE DIALOGUE (Morrowind.esm "Orders" on caius cosades, first match wins):
//   A2_1_MeetSulMatuul >= 60, no choice open  -> "...Do you think you're ready?"
//                                                 Choice "I'm ready for anything." 1 / "...cautious." 2
//   Choice = 1                                 -> "...you're ready..."  Choice "Continue" 3
//   Choice = 3                                 -> the mission: journal 5, 400 gold, the enable.
// (Choice 2 is level-gated; 1 is not.) The stages BEFORE the conversation are written with the
// quest: hook (A1_1_FindSpymaster 14, so Caius greets with "...discuss your orders", which names
// the topic; A2_1_MeetSulMatuul 60, the filter). Everything from the greeting on is a click on
// the dialogue window's own handlers (the quest bot, _dialogue.mjs).
//
//   1. A and B stand in Caius's house. A has the two earlier stages; B has nothing.
//   2. A talks to Caius, asks "orders", answers 1 then 3: A's engine journal reads
//      A2_2_6thHouse 5 and A holds 400 more gold. Nothing sets a stage or enables anything.
//   3. The server captured the enable of Gares' ref in "Ilunibi, Soul's Rattle" for A (from the
//      stage; a client's own report may follow), and A's facts hold `enabled` on it; B's hold
//      nothing there. B's journal has no entry.
//   4. Both are placed at the cave door inside Soul's Rattle (mwscript: PositionCell, the
//      contract scenarios' seam: the walk from Balmora to Gnaar Mok is not played). A sees
//      Dagoth Gares standing, driven by the peer; B, beside A, sees him disabled, still so after
//      B's engine has taken a second and more of the holder's frames.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - "Balmora, Caius Cosades' House" is a valid ?start= cell (s444 walks in instead).
//   - Caius's greeting for A1_1_FindSpymaster >= 14 teaches "orders" (keyword highlighting); if
//     it does not, the topic is taught with the topic: hook and that is LOGGED as a seam.
//   - the choice values are 1/2 then 3, and a level-1 character gets the mission on choice 1.
//   - (disproved by the first run, see OT3-676 above: a ?start= client never runs Startup, so
//     its Enable is no change and reports nothing; the server's stage derivation writes the fact.)
//   - PositionCell to the cave door's arrival point (-3,2982,12504: the Blackened Heart door's
//     destination) is safe for the seconds the check needs; Gares stands 4,200 u away, a
//     levelled ash creature may be nearer. A death is named in the failure, not hidden.
//   - Gares' probe row on A reads puppet=true once the peer streams him in A's phase.
// SERVER CONFIG: the scanner's real tables (phase-refs.json lists the enable under
// a2_2_6thhouse:5); questEffectCheck at its default (observe).
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, acctName, disabledExpr, factsOf, hasFact, ownerToken, realTables, resolveRef, rowOf, srvEvents, waitSrv } from './_phase.mjs';
import { choose, goldOf, goodbye, pickTopic, stageExpr, stageOf, talkTo, teachTopic } from './_dialogue.mjs';
import { STEP, hasExpr } from './_journey.mjs';
import { scriptMove } from './_contract.mjs';
import { raisePool } from './_dayone.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const HOUSE = "Balmora, Caius Cosades' House";
const CAIUS = 'caius cosades';
const CAVE = "Ilunibi, Soul's Rattle";
const CAVE_DOOR = { x: -3, y: 2982, z: 12504 }; // where the door from Ilunibi, Blackened Heart puts a player
const GARES = 'dagoth gares';
const GARES_KEY_FALLBACK = 'c:470765:1'; // Morrowind.esm ref 470765; the wire's content file 1 (_phase.mjs SEYDA note)
const GARES_REF = /^c:470765:\d+$/; // ...whatever index this world's content list gives Morrowind.esm
const QUEST = 'a2_2_6thhouse';
const BEFORE = [['a1_1_findspymaster', 14], ['a2_1_meetsulmatuul', 60]];
const TOPIC = 'orders';
const barsOf = async (c) => String(await c.eval('window.omw.state.selfStats||""'));
const driven = (rec) => `(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}];return !!r&&r.dead!==true&&r.puppet===true;})()`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: HOUSE };
  const a = await ctx.launchClient('co-a', '', boot);
  const b = await ctx.launchClient('co-b', '', boot);
  let garesKey = GARES_KEY_FALLBACK;
  try { garesKey = resolveRef(GARES, CAVE)?.key ?? garesKey; } catch (e) { ctx.log(`  (the tables do not resolve ${GARES}: ${e.message}; using ${garesKey})`); }
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: Caius's house is simulated (the managed peer holds the room)`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(CAIUS)}]`, 120_000, `${c.name} sees Caius in "${await c.eval('String(window.omw.state.cell||"")')}"`);
    assert.equal(await stageOf(c, QUEST), undefined, `${c.name} already has ${QUEST}`);
  }
  const token = await ownerToken(ctx);
  await Promise.all([a, b].map((c) => raisePool(c).catch((e) => ctx.log(`  (${c.name}: health not raised: ${e.message})`))));

  // --- 1. where A's story stands before the conversation (the hook's part; nothing after it).
  for (const [quest, stage] of BEFORE) {
    await a.cmd(`quest:${quest}:${stage}`);
    await a.waitFor(hasExpr('journalEngine', quest, stage), STEP, `A's journal never read ${quest} ${stage} (quest: hook)`);
  }
  const gold0 = await goldOf(a);
  const capturesBefore = srvEvents(ctx, 'phase.capture').length;
  const garesEnables = () => srvEvents(ctx, 'phase.capture').slice(capturesBefore)
    .filter((e) => e.kind === 'enable' && (e.refKey === garesKey || GARES_REF.test(String(e.refKey))) && String(e.cellKey).toLowerCase() === CAVE.toLowerCase());

  // --- 2. the real conversation.
  let hello = await talkTo(ctx, a, CAIUS, { side: 0 });
  await a.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, 'A holds a conversation with Caius');
  if (!hello.topics.includes(TOPIC)) {
    ctx.log(`SEAM (${a.name}): Caius's greeting (INFO ${hello.info}) did not teach "${TOPIC}" (offered ${JSON.stringify(hello.topics)}): taught with topic: and the conversation reopened`);
    await goodbye(a);
    await teachTopic(a, TOPIC);
    hello = await talkTo(ctx, a, CAIUS, { side: 0 });
  }
  assert.ok(hello.topics.includes(TOPIC), `Caius does not offer "${TOPIC}" to a character at ${BEFORE.map((x) => x.join(' ')).join(', ')} (offered: ${JSON.stringify(hello.topics)})`);
  const asked = await pickTopic(a, TOPIC);
  assert.equal(asked.inChoice, true, `asking Caius for orders opened no choice menu (INFO ${asked.info}: not the "are you ready" line)`);
  assert.deepEqual([...asked.choices].sort(), [1, 2], `the "ready?" menu holds other values than 1 and 2 (INFO ${asked.info})`);
  assert.equal(await stageOf(a, QUEST), undefined, 'the question alone wrote the journal');
  const ready = await choose(a, 1);
  assert.equal(ready.inChoice, true, `"I'm ready for anything" opened no Continue (INFO ${ready.info})`);
  assert.deepEqual([...ready.choices], [3], `the Continue menu holds other values than 3 (INFO ${ready.info})`);
  const mission = await choose(a, 3);
  await a.waitFor(stageExpr(QUEST, 5), STEP, `A: the mission INFO (${mission.info}) did not write ${QUEST} 5`);
  await goodbye(a);
  ctx.log(`A took the orders: INFOs ${asked.info} -> ${ready.info} -> ${mission.info}`);
  assert.equal(await goldOf(a), gold0 + 400, 'the 400 gold of the orders did not arrive (or arrived twice)');

  // --- 3. the server's side: one captured enable, A's fact, nothing of B's.
  let cap;
  try {
    cap = await waitSrv(ctx, 'phase.capture', () => garesEnables()[0], STEP, `the server captured the orders' enable of ${GARES} (${garesKey}) in "${CAVE}"`);
  } catch (e) {
    const notes = a.logMatches(/\[mp\] script enable note/).slice(-4).join('\n    ') || 'none (World::enable recorded no change: the local ref was already enabled?)';
    const dropped = a.logMatches(/OUTBOUND DROPPED: ObjectEnabled/).slice(-2).join(' | ') || 'none';
    throw new Error(`${e.message}\n  A's engine on the enable:\n    ${notes}\n  dropped: ${dropped}\n  server reach/refusal: ${srvEvents(ctx, 'object.out_of_reach').slice(-2).map((x) => JSON.stringify(x)).join(' | ') || 'none'}`);
  }
  ctx.log(`captured: ${JSON.stringify(cap)}`);
  assert.ok(cap.from === 'stage' || cap.from === 'human', `the enable came from ${cap.from}, neither the stage nor the player's own engine`);
  assert.equal(cap.result, 'written', `the enable was not written as a fact (result ${cap.result})`);
  const [fa, fb] = [await factsOf(ctx, token, acctName(ctx, 'co-a')), await factsOf(ctx, token, acctName(ctx, 'co-b'))];
  assert.ok(hasFact(fa, cap.cellKey, cap.refKey, 'enabled'), `A holds no enabled fact on ${cap.refKey}: ${JSON.stringify(fa).slice(0, 500)}`);
  assert.ok(!hasFact(fb, cap.cellKey, cap.refKey), `B, who never spoke to Caius, holds a fact on ${cap.refKey}: ${JSON.stringify(fb).slice(0, 500)}`);
  assert.equal(await stageOf(b, QUEST), undefined, "A's orders wrote B's journal");

  // --- 4. in the cave: standing for A, disabled for B.
  const place = `Player->PositionCell ${CAVE_DOOR.x} ${CAVE_DOOR.y} ${CAVE_DOOR.z} 0 ${JSON.stringify(CAVE)}`;
  const inCave = new RegExp(`^${CAVE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  ctx.log(`SEAM: both placed at the cave door with mwscript: (${place}); the road to Gnaar Mok is not walked`);
  for (const c of [a, b]) {
    await scriptMove(ctx, c, CAIUS, place, inCave, `placed inside ${CAVE}`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: ${CAVE} is simulated (the managed peer holds the cave)`);
  }
  try {
    await a.waitFor(driven(GARES), 120_000, `A sees ${GARES} standing in A's phase (the orders' enable)`);
  } catch (e) {
    throw new Error(`${e.message}\n  A's row: ${JSON.stringify(await rowOf(a, GARES))}; disabled list: ${await a.eval('String(window.omw.state.actorProbeOff||"")')}; A's bars ${await barsOf(a)}\n`
      + `  A on the cell state: ${a.logMatches(/dagoth gares/i).slice(-3).join(' | ') || 'nothing'}`);
  }
  // B's engine has the cave's state and has been taking the holder's frames since A saw him.
  const in0 = Number(await b.eval('Number(window.omw.state.actorBatchesIn||0)'));
  await b.waitFor(`Number(window.omw.state.actorBatchesIn||0) >= ${in0 + 30}`, 60_000, `B's engine takes the holder's frames in ${CAVE} (actorBatchesIn past ${in0 + 30})`);
  assert.ok(await b.eval(disabledExpr(GARES)), `A's orders enabled ${GARES} for B too: B's row ${JSON.stringify(await rowOf(b, GARES))}, disabled list ${await b.eval('String(window.omw.state.actorProbeOff||"")')}, B's bars ${await barsOf(b)}`);
  assert.ok(await a.eval(driven(GARES)), `${GARES} left A's screen once B was in the cave: ${JSON.stringify(await rowOf(a, GARES))}`);
  assert.ok(garesEnables().every((e) => e.charId === cap.charId), `the enable was captured for another character than A: ${JSON.stringify(garesEnables())}`);
  assert.ok(garesEnables().length <= 2, `the enable was captured more than twice (the stage, and at most the client's own report): ${JSON.stringify(garesEnables())}`);
  assert.equal(await stageOf(b, QUEST), undefined, "B's journal got the Sixth House quest");
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: Caius's real Orders clicks wrote ${QUEST} 5, paid 400 gold and enabled ${GARES} for A alone; B beside A in the cave sees him disabled`);
}
