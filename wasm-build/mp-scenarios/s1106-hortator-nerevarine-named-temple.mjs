// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1106: NIBANI NAMES A HORTATOR AND NEREVARINE, AND THE TEMPLE OPENS ITS DOOR, PER CHARACTER.
// Ticket OT3-1030 (the main quest end to end for two players). Between the votes (s490: one beat
// per chain) and Vivec's Wraithguard (s491, which starts from B8_All_Hortator and
// B8_All_Nerevarine 50 as seams) no scenario played the beat that ADDS the votes up: Nibani's
// lines that read all three Great House hortator stages (B8_All_Hortator) and all four Ashlander
// stages (B8_All_Nerevarine), her "seventh trial" (B8_Nibani_2_Vivec), and the Temple's front door
// (B8_MeetVivec 5 -> 30: Danso Indules, the High Fane's ordinator, Archcanon Tholer Saryoni and
// his keys). Each of those lines reads several journal stages at once, so a stage of A's leaking
// into B's world would make B's line answer; this proves it does not.
// The ids, read from Morrowind.esm (pinned by server/test/mqplans.test.ts):
//   0. Both start in "Urshilaku Camp, Wise Woman's Yurt", marked for players.db. SEAMS (quest:,
//      each logged; s490, s492, s1105 play beats of these chains): A2_6_Incarnate 50 for both;
//      A has B1_UnifyUrshilaku, B2_AhemmusaSafe, B3_ZainabBride, B4_KillWarLovers, B5_RedoranHort,
//      B6_HlaaluHort and B7_TelvanniHort at 50; B has the same but B4 and B7 (one Ashlander tribe
//      and one House short).
//   1. NIBANI, A first, B beside A:
//      A: "telvanni hortator" (B5, B6, B7 >= 50) = 7899193542304016090: B8_All_Hortator 50;
//         "erabenimsun nerevarine" (B1-B4 >= 50) = 2474023659324475839: B8_All_Nerevarine 50;
//         "seventh trial" (both >= 50) = 667913681206439501: B8_Nibani_2_Vivec 1.
//      B's journal is unmoved. Then B asks the same two topics and gets the lines that write
//      nothing: "telvanni hortator" (A2_6 >= 50) = 62887053404229539, "erabenimsun nerevarine"
//      (no filter) = 2885388722368627872. B has no B8 stage.
//   2. THE TEMPLE (Vivec, exterior 4,-13; SEAM: Position, the trip is not played). Both stand by
//      Danso Indules. A: "meet the archcanon" (B8_All_* >= 50) = 10480127003029027954:
//      B8_MeetVivec 5 (and the line's setFight 30 / setDisposition 50 on the ordinator); the
//      High Fane ordinator's "your plan" (B8_MeetVivec = 5) = 2246248841493426053: 20. B's
//      B8_MeetVivec stays unset.
//   3. THE HIGH FANE (SEAM: PositionCell beside Tholer Saryoni). A: "temple's doctrine" =
//      31552175137823012 (Continue 3), choice 3 = 246461430041054536 ("Yes, I will meet with
//      Vivec" 4 / "No" 5), choice 4 = 14850115581371211982: B8_MeetVivec 30 and the keys
//      key_Archcanon_private and Key_Vivec_secret. B, placed beside A, holds neither key.
//   4. THE SERVER'S RECORDS and FRESH LOGINS: A has B8_All_Hortator 50, B8_All_Nerevarine 50,
//      B8_Nibani_2_Vivec 1, B8_MeetVivec 30; B has none of them; each comes back so.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the yurt is a valid ?start= cell (s490/s492 use the
// Ashkhan's); each topic not offered to a character that heard none of the lines that name it is
// taught with topic: (logged); Danso and the ordinator stand near their placed spots on 4,-13;
// the Temple's ordinators are not hostile to a character without the B8 stages.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, quest:, topic:). Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, countOf, hasExpr, relogFresh } from './_journey.mjs';
import { stageExpr, stageOf } from './_dialogue.mjs';
import { MARK, converse, scriptMove } from './_contract.mjs';
import { besideNpc, goTo, journalHeld, journalOf, sees, seam, stageByHook, storedOf, storedStage } from './_mq.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

const NIBANI = 'nibani maesa', DANSO = 'danso indules', ORDINATOR = 'ordinator_high fane', THOLER = 'tholer saryoni';
const B8H = 'b8_all_hortator', B8N = 'b8_all_nerevarine', B8V = 'b8_nibani_2_vivec', B8M = 'b8_meetvivec';
const CHAINS = { b1: 'b1_unifyurshilaku', b2: 'b2_ahemmusasafe', b3: 'b3_zainabbride', b4: 'b4_killwarlovers', b5: 'b5_redoranhort', b6: 'b6_hlaaluhort', b7: 'b7_telvannihort' };
const SEAMS = { a: ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7'], b: ['b1', 'b2', 'b3', 'b5', 'b6'] };
const KEYS = ['key_archcanon_private', 'key_vivec_secret'];
const YURT = besideNpc("Urshilaku Camp, Wise Woman's Yurt", [92, 242, -155]);
const DANSO_AT = { x: 32874 + 60, y: -99485, z: 1091 + 10 }; // Danso's placed spot on 4,-13
const FANE = besideNpc('Vivec, High Fane', [-1097, 604, -622]); // Tholer's placed spot
const MARKS = [1160, 1161];
const B8_ALL = [B8H, B8N, B8V, B8M];

/** Every INFO the run clicks or expects (server/test/mqplans.test.ts checks each on the masters). */
export const INFO = {
  allHortator: '7899193542304016090',
  allNerevarine: '2474023659324475839',
  seventhTrial: '667913681206439501',
  telvanniNotYet: '62887053404229539',
  erabenimsunNotYet: '2885388722368627872',
  archcanon: '10480127003029027954',
  yourPlan: '2246248841493426053',
  doctrine: '31552175137823012',
  doctrineMeet: '246461430041054536',
  doctrineYes: '14850115581371211982',
};

const reach = async (c, q, n, what) => c.waitFor(stageExpr(q, n), STEP, `${c.name}: ${what} did not write ${q} ${n} (engine journal ${JSON.stringify(await stageOf(c, q))})`);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-4,18')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: YURT.cell };
  let a = await ctx.launchClient('hn-a', '', boot);
  let b = await ctx.launchClient('hn-b', '', boot);

  // --- 0. the yurt, the marks, the chains' stages.
  for (const [c, mark, who] of [[a, MARKS[0], 'a'], [b, MARKS[1], 'b']]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await sees(c, NIBANI, 'in her yurt at the start');
    await c.cmd(`gvar:${MARK}:${mark}`);
    await c.waitFor(hasExpr('globalVars', MARK, mark), STEP, `${c.name}: marker global set`);
    await stageByHook(ctx, c, 'a2_6_incarnate', 50, 'the Cavern of the Incarnate: s492 plays it');
    for (const k of SEAMS[who]) await stageByHook(ctx, c, CHAINS[k], 50, 'a vote or a naming: s490 plays one beat of each chain');
  }

  // --- 1. Nibani adds the votes up, A first.
  const b0 = await journalOf(b, B8_ALL);
  await converse(ctx, a, NIBANI, [{ topic: 'telvanni hortator', expectInfo: INFO.allHortator }]);
  await reach(a, B8H, 50, "Nibani's \"telvanni hortator\"");
  await converse(ctx, a, NIBANI, [{ topic: 'erabenimsun nerevarine', expectInfo: INFO.allNerevarine }]);
  await reach(a, B8N, 50, "Nibani's \"erabenimsun nerevarine\"");
  await converse(ctx, a, NIBANI, [{ topic: 'seventh trial', expectInfo: INFO.seventhTrial }]);
  await reach(a, B8V, 1, "Nibani's \"seventh trial\"");
  await ctx.sleep(4_000);
  await journalHeld(b, b0, "A's naming by Nibani");
  ctx.log('ok 1a: Nibani named A Hortator and Nerevarine (B8_All_* 50, B8_Nibani_2_Vivec 1); B beside A is untouched');
  await converse(ctx, b, NIBANI, [{ topic: 'telvanni hortator', expectInfo: INFO.telvanniNotYet }], { side: Math.PI });
  await converse(ctx, b, NIBANI, [{ topic: 'erabenimsun nerevarine', expectInfo: INFO.erabenimsunNotYet }], { side: Math.PI });
  await ctx.sleep(2_000);
  await journalHeld(b, b0, "B's own questions, one House and one tribe short");
  ctx.log("ok 1b: B, one House and one tribe short, gets Nibani's lines that write nothing");

  // --- 2. the Temple.
  for (const [c, i] of [[a, 0], [b, 1]]) {
    seam(ctx, c, 'onto the Temple canton (4,-13) by Position: the trip to Vivec is not played');
    await scriptMove(ctx, c, NIBANI, `Player->Position ${DANSO_AT.x + 45 * i} ${DANSO_AT.y} ${DANSO_AT.z} 0`, /^4,-13$/, 'placed by Danso Indules on 4,-13');
    await sees(c, DANSO, 'on the Temple canton');
  }
  await converse(ctx, a, DANSO, [{ topic: 'meet the archcanon', expectInfo: INFO.archcanon }]);
  await reach(a, B8M, 5, 'Danso\'s "meet the archcanon"');
  await sees(a, ORDINATOR, 'on the Temple canton');
  await converse(ctx, a, ORDINATOR, [{ topic: 'your plan', expectInfo: INFO.yourPlan }]);
  await reach(a, B8M, 20, 'the ordinator\'s "your plan"');
  await ctx.sleep(3_000);
  await journalHeld(b, b0, "A's talk with Danso and the ordinator");
  ctx.log("ok 2: Danso and the ordinator let A through (B8_MeetVivec 20); B's B8 stages are unset");

  // --- 3. the High Fane.
  for (const [c, i] of [[a, 0], [b, 1]]) {
    await goTo(ctx, c, FANE, 'into the High Fane', { via: DANSO, i });
    await sees(c, THOLER, 'in the High Fane');
  }
  await converse(ctx, a, THOLER, [{ topic: "temple's doctrine", expectInfo: INFO.doctrine }, { choice: 3, expectInfo: INFO.doctrineMeet }, { choice: 4, expectInfo: INFO.doctrineYes }]);
  await reach(a, B8M, 30, "Tholer's \"temple's doctrine\"");
  await ctx.sleep(2_000);
  for (const k of KEYS) {
    assert.ok(await countOf(a, k) >= 1, `A: Tholer's ${k} did not arrive`);
    assert.equal(await countOf(b, k), 0, `B holds ${k} after A's audience`);
  }
  await journalHeld(b, b0, "A's audience with the Archcanon");
  ctx.log("ok 3: the Archcanon gave A his keys (B8_MeetVivec 30); B, beside A, has none and no B8 stage");

  // --- 4. the server's records and fresh logins.
  const want = { a: { [B8H]: 50, [B8N]: 50, [B8V]: 1, [B8M]: 30 }, b: { [B8H]: null, [B8N]: null, [B8V]: null, [B8M]: null } };
  for (const [who, mark] of [['a', MARKS[0]], ['b', MARKS[1]]]) {
    const d = await storedOf(ctx, mark);
    for (const [q, s] of Object.entries(want[who])) assert.equal(storedStage(d, q) ?? null, s, `${who.toUpperCase()}'s stored ${q}`);
  }
  ctx.log('ok 4a: the server\'s records agree');
  a = await relogFresh(ctx, a, 'hn-a', boot);
  b = await relogFresh(ctx, b, 'hn-b', boot);
  for (const [c, who] of [[a, 'a'], [b, 'b']]) await journalHeld(c, want[who], `${c.name} after the relog`);
  ctx.log('ok 4b: each came back with their own B8 stages');

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: Nibani named A alone Hortator and Nerevarine, and the Temple opened its door to A alone (B8_MeetVivec 30, the keys); B, a House and a tribe short, got the lines that write nothing; records and relogs agree');
}
