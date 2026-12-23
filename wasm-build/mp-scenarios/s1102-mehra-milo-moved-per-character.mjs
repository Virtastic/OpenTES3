// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1102: MEHRA MILO, TWO PLAYERS, TWO ERRANDS: THE MAIN QUEST MOVES A SHARED NPC FOR ONE OF THEM.
// Ticket OT3-1030 (the main quest end to end for two players). Two beats of the main quest stand
// on one NPC of the Library of Vivec: Caius's informant Mehra Milo (A1_10_MehraMilo, Act 1) and
// the imprisoned Mehra Milo of Kagrenac's tools (A2_4_MiloGone, Act 2). Caius's Act 2 "orders"
// line itself moves her: `"Mehra Milo"->PositionCell -680, -363, 88, 270, "Ministry of Truth,
// Holding Cells"`. In one shared world that line, run for A, must not take her from B, who still
// needs her in the library (OT3-271: a quest's PositionCell is an at-rest `moved` fact of the
// character who ran it; relocate.ts stands her in the destination for that character, everyone
// else keeps her at home). The s710 matrix plays each beat on its own fresh character, so no run
// ever had the two beats side by side; s492 left A2_4 for another scenario.
// The ids, read from Morrowind.esm (pinned by server/test/mqplans.test.ts):
//   0. Both start in "Vivec, Library of Vivec" at A1_V_VivecInformants 1 (SEAM: quest:; s1101
//      plays Caius's assignment) and in the Blades (SEAM: faction:; Caius's PCRaiseRank below
//      raises the speaker's faction). Each is marked for players.db (_contract MARK).
//   1. A1_10 FOR EACH, A FIRST (B beside A, then B): Mehra's greeting (A1_V >= 1) =
//      252108991767214832 (AiTravel -6 1734 -114, A1_10 10, Goodbye: she walks to the back of the
//      library; her MehraMiloScript sets her local travelDone when she arrives, Y > 1730); her
//      next greeting (travelDone = 1) = 21168250872981731791 (20, addtopic "Progress of Truth").
//      When the greeting still reads travelDone 0 (4429145741529722521) after she arrived, the
//      local is set with mvar: (SEAM, s710's), and she is greeted again. Then "progress of truth"
//      = 674262862325718452 (30), "watched by ordinators" = 186031325674083625 (40), "nerevarine
//      cult" = 5662240352721728034 (50). B, after A: her travelDone is the shared NPC's, already
//      1, so B's first greeting may be the 20 line; either is accepted and logged.
//   2. CAIUS MOVES MEHRA FOR A. A at A2_3_CorprusCure 50 (SEAM: quest:; s492 plays the cure) is
//      placed in Caius's house (SEAM: PositionCell) and asks "orders" (A2_3 >= 50) =
//      256041812384511341: A2_4_MiloGone 1, PCRaiseRank, bk_notetoamaya enabled, Mehra
//      ModDisposition 20 and PositionCell into the Holding Cells. A's Blades rank is B's + 1.
//      - B, who stayed in the library, still sees Mehra standing there and is greeted by her
//        with a line that is NOT one of her A2_4 lines (B has no A2_4); B's A2_4 stays unset.
//      - A, placed back in the library, does not see her standing there (her home is hidden
//        for A: the `moved` fact).
//   3. THE HOLDING CELLS. A is placed in "Ministry of Truth, Holding Cells" (SEAM: the Ministry,
//      Alvela Saram's key, A2_4 10/15 are not played: the 20 line filters only on A2_4 >= 1 and
//      the scroll) and sees Mehra there; holds sc_divineintervention (SEAM: give:); "divine
//      intervention scrolls" (scroll >= 1, A2_4 >= 1) = 1345913876324724030 (Choice "Continue"
//      1), choice 1 = 133612291843529903: A2_4 20, the scroll taken, StartScript MoveMehra.
//      B, placed in the Holding Cells too, does not see her standing there.
//      VERDICT 1990 (OT3-3143): A stands beside her and speaks to her the moment she is on the screen, while B is still beside her
//      in the library: nothing A says about her is refused as "streamed in another cell". Old build: refused until the next sample
//      from the cells, about a second. That is a matter of luck: a pass on one run is weaker than a fail. NOT JUDGED when A came later than 2.5 s.
//   4. THE SERVER'S RECORDS: A has A1_10 50 and A2_4 20, B has A1_10 50 and no A2_4; A's stored
//      Blades rank is B's + 1.
//   5. FRESH LOGINS: A comes back with A2_4 20, B with no A2_4; B, placed back in the library,
//      still sees Mehra standing there.
// A product answer that is wrong but lets the rest of the run say something is collected as a
// FINDING and the run fails at the end with all of them (_trib.mjs's pattern).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Vivec, Library of Vivec" is a valid ?start= cell and
// the managed peer holds it; Mehra's AiTravel (inside the cell) moves the shared original and
// her script's travelDone reaches the greeting filter of each client (else the mvar: seam);
// a dialogue result's NPC PositionCell is captured as the speaker's moved fact (capture.ts) when
// the line runs far from the NPC's home cell; the probe lists a hidden home ref as disabled or not
// at all. The Holamayan move (MoveMehra on A's next cell change) and A2_4 22-50 are not played.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, mvar:, quest:, faction:, topic:,
// give:). Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, srvEvents } from './_phase.mjs';
import { STEP, countOf, hasExpr, relogFresh } from './_journey.mjs';
import { bot, goodbye, stageExpr, stageOf } from './_dialogue.mjs';
import { verdicts } from './_verdicts.mjs';
import { MARK, converse, handOver } from './_contract.mjs';
import { CAIUS, CAIUS_HOUSE, greet, goTo, rankGap, room, besideNpc, sees, seesExpr, seam, stageByHook, storedOf, storedStage } from './_mq.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

const MEHRA = 'mehra milo';
const A1V = 'a1_v_vivecinformants', A110 = 'a1_10_mehramilo', A23 = 'a2_3_corpruscure', A24 = 'a2_4_milogone';
const SCROLL = 'sc_divineintervention';
const LIBRARY = besideNpc('Vivec, Library of Vivec', [-3, 489, -95]); // Mehra's placed spot
// The Prison Keep door's landing in the Holding Cells, near where Caius's line stands her (-680,-363,88).
const HOLDING = room('Ministry of Truth, Holding Cells', { x: -1157, y: -606, z: 182 });
const HOLDING_DOOR = 'ex_velothicave_door_03'; // the Holding Cells' own door: a ref to run a line on there
/** Beside the spot where Caius's line stands her. */
export const BESIDE = { x: -740, y: -363, z: 98 };
const MARKS = [1120, 1121];

/** Every INFO the run clicks or accepts (server/test/mqplans.test.ts checks each on the masters). */
export const INFO = {
  sendsAway: '252108991767214832',
  arrived: '21168250872981731791',
  notArrived: '4429145741529722521',
  truth: '674262862325718452',
  watched: '186031325674083625',
  cult: '5662240352721728034',
  orders: '256041812384511341',
  scrolls: '1345913876324724030',
  scrollsYes: '133612291843529903',
};
/** Mehra's greetings that filter on A2_4 (B, without A2_4, must get none of them). */
export const A24_GREETINGS = ['572813906165156914', '8690844136322669', '2029252322575725511', '19657206192968328008', '22473318671543024450'];

const viewOf = async (c, rec) => {
  const probe = JSON.parse(String(await c.eval('window.omw.state.actorProbe||"{}"')) || '{}');
  const off = JSON.parse(String(await c.eval('window.omw.state.actorProbeOff||"{}"')) || '{}');
  return probe[rec] ? (probe[rec].dead ? 'dead' : 'standing') : (off[rec] ? 'disabled' : 'absent');
};
/** `rec` is not standing on c's screen for `ms` straight (the probe settles after a cell change). */
async function notStanding(ctx, c, rec, ms = 15_000) {
  const until = Date.now() + ms;
  let seen = null;
  while (Date.now() < until) {
    const v = await viewOf(c, rec);
    if (v === 'standing') seen = v;
    await ctx.sleep(1_000);
  }
  return seen === null ? await viewOf(c, rec) : 'standing';
}

/** Finding 1990: A comes to stand beside Mehra in the cells and speaks at once; B is beside her in the library. */
async function atOnce(ctx, a, b) {
  const v = verdicts(ctx, { 1990: 'an NPC a quest has moved for you talks at once, though a stranger stands beside them at home' });
  await v.play(async () => {
    if (await viewOf(b, MEHRA) !== 'standing') return v.skip(1990, 'B does not see her in the library');
    const via = Object.entries(JSON.parse(String(await a.eval('window.omw.state.actorProbe||"{}"')))).find(([k, p]) => !k.includes(':') && p?.dead !== true)?.[0];
    if (!via) return v.skip(1990, 'nobody stands in the library to run the PositionCell on');
    seam(ctx, a, `beside Mehra in the Holding Cells by PositionCell on ${via} (the Ministry of Truth and its guards are not played)`);
    const t0 = Date.now();
    await a.cmd(`mwscript:${via}:Player->PositionCell ${BESIDE.x} ${BESIDE.y} ${BESIDE.z} 90 "${HOLDING.cell}"`);
    let seen = 0;
    for (const until = t0 + 90_000; !seen && Date.now() < until; await ctx.sleep(50)) {
      if (await a.eval(`${HOLDING.re}.test(String(window.omw.state.cell||"")) && ${seesExpr(MEHRA)}`)) seen = Date.now();
    }
    if (!seen) return v.skip(1990, 'A never saw her in the Holding Cells');
    const asked = Date.now() - seen;
    const r = await bot(a, `talk:${MEHRA}`, { timeoutMs: 45_000, allowFail: true });
    const no = srvEvents(ctx, 'quest.ref_not_in_cell').filter((e) => Date.parse(e.ts) >= t0 && e.from === a.name && /streamed in another cell/.test(e.why));
    ctx.log(`A spoke to her ${asked} ms after she was on the screen: ${r.result}; refused by the server: ${no.map((e) => e.name).join(', ') || 'nothing'}`);
    if (no.length) v.fail(1990, `${no.length} of A's messages about her were refused, she is "streamed in another cell": ${[...new Set(no.map((e) => e.name))].join(', ')}`);
    else if (!r.ok) v.skip(1990, `the talk did not open for another reason: ${r.result}`);
    else if (asked > 2_500) v.skip(1990, `A came ${asked} ms after she was there`);
    else v.ok(1990, `asked after ${asked} ms`);
    await goodbye(a).catch(() => {});
  });
}

/** A1_10 by Mehra's greetings and topics, to 50. Returns the INFO of the first greeting. */
async function mehraErrand(ctx, c, side) {
  const first = await greet(ctx, c, MEHRA, [INFO.sendsAway, INFO.arrived], { side });
  if (String(first.info) === INFO.sendsAway || (first.responses ?? []).some((x) => String(x.info) === INFO.sendsAway)) {
    await c.waitFor(stageExpr(A110, 10), STEP, `${c.name}: Mehra's first greeting did not write ${A110} 10`);
    // She walks to the back of the library (AiTravel -6 1734): her script's travelDone failsafe is Y > 1730.
    const arrived = `(function(){var p=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(MEHRA)}];return !!p&&p.y>1650;})()`;
    await c.waitFor(arrived, 90_000, `${c.name}: Mehra never walked to the back of the library`).catch((e) => ctx.log(`  (${c.name}: ${e.message.split('\n')[0]}; greeting her where she stands)`));
    await ctx.sleep(2_000);
    let r = await greet(ctx, c, MEHRA, [INFO.arrived, INFO.notArrived], { side });
    if ([String(r.info), ...(r.responses ?? []).map((x) => String(x.info))].includes(INFO.notArrived)) {
      seam(ctx, c, `Mehra's travelDone still reads 0 on this client after her walk: set by mvar:${MEHRA}:traveldone:1`);
      await c.cmd(`mvar:${MEHRA}:traveldone:1`);
      await ctx.sleep(2_000);
      r = await greet(ctx, c, MEHRA, INFO.arrived, { side });
    }
  } else {
    ctx.log(`  (${c.name}: Mehra's first greeting was the travelDone line ${INFO.arrived}: her walk is the shared NPC's, already done; A1_10 10 is skipped for this character, as a second visitor sees it)`);
  }
  await c.waitFor(stageExpr(A110, 20), STEP, `${c.name}: Mehra's greeting did not write ${A110} 20 (engine journal ${JSON.stringify(await stageOf(c, A110))})`);
  await converse(ctx, c, MEHRA, [
    { topic: 'progress of truth', expectInfo: INFO.truth },
    { topic: 'watched by ordinators', expectInfo: INFO.watched },
    { topic: 'nerevarine cult', expectInfo: INFO.cult },
  ], { side });
  await c.waitFor(stageExpr(A110, 50), STEP, `${c.name}: Mehra's topics did not write ${A110} 50 (engine journal ${JSON.stringify(await stageOf(c, A110))})`);
  return String(first.info);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const found = new Set();
  const finding = (what) => { found.add(what); ctx.log(`FINDING: ${what}`); };
  const boot = { ...BOOT, startCell: LIBRARY.cell };
  let a = await ctx.launchClient('mm-a', '', boot);
  let b = await ctx.launchClient('mm-b', '', boot);

  // --- 0. both in the library, at A1_V 1, Blades, marked.
  for (const [c, mark] of [[a, MARKS[0]], [b, MARKS[1]]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await sees(c, MEHRA, 'in the library at the start');
    await c.cmd(`gvar:${MARK}:${mark}`);
    await c.waitFor(hasExpr('globalVars', MARK, mark), STEP, `${c.name}: marker global set`);
    await stageByHook(ctx, c, A1V, 1, "Caius's Vivec assignment: s1101 plays it");
    seam(ctx, c, 'the Blades by faction:blades:1 (s444/s493 play the join)');
    await c.cmd('faction:blades:1');
    await ctx.sleep(2_000);
  }

  // --- 1. A1_10, A first; B beside A is untouched; then B.
  await mehraErrand(ctx, a, 0);
  await ctx.sleep(4_000);
  assert.equal((await stageOf(b, A110)) ?? null, null, `A's errand moved B's ${A110}`);
  ctx.log('ok 1a: A reached A1_10 50 by Mehra\'s own lines; B beside her is untouched');
  const bFirst = await mehraErrand(ctx, b, Math.PI);
  assert.equal(await stageOf(a, A110), 50, "B's errand moved A's A1_10");
  ctx.log(`ok 1b: B reached A1_10 50 too (first greeting ${bFirst})`);

  // --- 2. Caius moves Mehra for A.
  await stageByHook(ctx, a, A23, 50, "the Corprus cure at Tel Fyr: s492 plays it");
  await goTo(ctx, a, CAIUS_HOUSE, 'the trip to Balmora is not played', { via: MEHRA });
  await sees(a, CAIUS, 'in his house');
  await converse(ctx, a, CAIUS, [{ topic: 'orders', expectInfo: INFO.orders }]);
  await a.waitFor(stageExpr(A24, 1), STEP, `A: Caius's "orders" did not write ${A24} 1`);
  await ctx.sleep(4_000);
  await rankGap(ctx, a, b, 'blades', 1, "Caius's Act 2 orders promoted A only");
  assert.equal((await stageOf(b, A24)) ?? null, null, `A's orders gave B ${A24}`);
  const bView = await viewOf(b, MEHRA);
  if (bView !== 'standing') finding(`Caius's line for A took Mehra out of B's library: B's probe reads her ${bView}`);
  else {
    // Which greeting answers is the engine's to pick (31142118883065128312, A1_10 >= 50, in the
    // planner's order); the proof is that none of her A2_4 greetings does.
    const r = await converse(ctx, b, MEHRA, [], { side: Math.PI })
      .catch((e) => { finding(`B could not talk to Mehra in the library after A's orders: ${e.message.split('\n')[0]}`); return null; });
    if (r && A24_GREETINGS.includes(String(r.info))) finding(`B, without A2_4, got Mehra's A2_4 greeting ${r.info}`);
    if (r) ctx.log(`ok 2b: B still sees Mehra in the library and she greets B with ${r.info} (not an A2_4 line)`);
  }
  await goTo(ctx, a, LIBRARY, 'back to the library, to look for her', { via: CAIUS });
  const aView = await notStanding(ctx, a, MEHRA);
  if (aView === 'standing') finding("Mehra still stands in A's library after Caius's line moved her for A (no moved fact?)");
  else ctx.log(`ok 2c: in A's library Mehra is ${aView}: Caius's line moved her for A`);

  // --- 3. the Holding Cells: A meets her there, B does not.
  await atOnce(ctx, a, b).catch((e) => finding(e.message.split('\n').slice(0, 2).join(' ')));
  await goTo(ctx, a, HOLDING, 'the Ministry of Truth and its guards are not played');
  await sees(a, MEHRA, 'in the Holding Cells, where Caius\'s line put her for A', 90_000);
  await handOver(ctx, a, SCROLL, 1, 'a Divine Intervention scroll; buying one is not played');
  await converse(ctx, a, MEHRA, [{ topic: 'divine intervention scrolls', expectInfo: INFO.scrolls }, { choice: 1, expectInfo: INFO.scrollsYes }]);
  await a.waitFor(stageExpr(A24, 20), STEP, `A: Mehra's scroll line did not write ${A24} 20`);
  await ctx.sleep(2_000);
  assert.equal(await countOf(a, SCROLL), 0, 'Mehra did not take A\'s scroll');
  ctx.log('ok 3a: A met Mehra in the Holding Cells and reached A2_4 20');
  await goTo(ctx, b, HOLDING, 'B looks for her in the Holding Cells', { via: MEHRA });
  const bHold = await notStanding(ctx, b, MEHRA);
  if (bHold === 'standing') finding("Mehra stands in B's Holding Cells: A's move reached B's world");
  else ctx.log(`ok 3b: in B's Holding Cells Mehra is ${bHold}`);

  // --- 4. the server's records.
  const [sa, sb] = [await storedOf(ctx, MARKS[0]), await storedOf(ctx, MARKS[1])];
  ctx.log(`stored: A ${A110}=${storedStage(sa, A110)} ${A24}=${storedStage(sa, A24)}; B ${A110}=${storedStage(sb, A110)} ${A24}=${storedStage(sb, A24)}`);
  assert.equal(storedStage(sa, A110), 50, "A's stored A1_10");
  assert.equal(storedStage(sa, A24), 20, "A's stored A2_4");
  assert.equal(storedStage(sb, A110), 50, "B's stored A1_10");
  assert.equal(storedStage(sb, A24) ?? null, null, "B's stored record holds A's A2_4");
  await rankGap(ctx, a, b, 'blades', 1, 'the stored Blades ranks', MARKS);

  // --- 5. fresh logins.
  a = await relogFresh(ctx, a, 'mm-a', boot);
  b = await relogFresh(ctx, b, 'mm-b', boot);
  assert.equal(await stageOf(a, A24), 20, 'A came back without A2_4 20');
  assert.equal((await stageOf(b, A24)) ?? null, null, "B came back with A's A2_4");
  assert.equal(await stageOf(b, A110), 50, 'B came back without A1_10 50');
  await goTo(ctx, b, LIBRARY, 'back to the library after the relog', { via: HOLDING_DOOR });
  await sees(b, MEHRA, "in B's library after the relog", 90_000).catch((e) => finding(`after the relog B does not see Mehra in the library: ${e.message.split('\n')[0]}`));
  ctx.log('ok 5: both came back with their own stage; Mehra is still in B\'s library');

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  assert.equal(found.size, 0, `FINDINGS (${found.size}):\n - ${[...found].join('\n - ')}`);
  ctx.log("PASS: Mehra Milo's two errands for two players: each played A1_10 by her own lines; Caius's Act 2 line moved her into the Holding Cells for A alone (A2_4 20 there), and B kept her in the library, through the records and a relog");
}
