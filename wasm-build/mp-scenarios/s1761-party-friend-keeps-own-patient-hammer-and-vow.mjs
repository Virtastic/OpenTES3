// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1761: WHAT PARTY CREDIT MUST LEAVE TO THE FRIEND, for a party of two in the Temple's and the Imperial Cult's lines
// (findings 501, 504, 505). The ids, read from Morrowind.esm (pinned by server/test/s1761plan.test.ts):
//   1. THE PATIENT (505). Tharer Rotheloth (Molag Mar, Temple) sends both to Lette: TT_CuringTouch 10. A goes to Tel Mora
//      alone and kills Lette, comes back and says so: 200, the failure. B, awake beside A, stays at 10, and in B's
//      world Lette stands in Tel Mora, still to be cured.
//   2. THE HAMMER (504). Both are at IC29_Crusher 1 with Skull-Crusher in the pack. A greets Lalatia Varian (Ebonheart,
//      Imperial Chapels): 50 and foe-grinder. B stays at 1 with no hammer, greets her: 50 and a foe-grinder of B's own.
//   3. THE VOW (501). Both hear Endryn Llethan (Vivec, High Fane) out: TT_SanctusShrine 10. A takes the vow of silence: 20.
//      B stays at 10 and can go on talking. Credited 20, B's next greeting by anybody would have written 70, the broken
//      vow. B then takes the vow by B's own answer.
//   4. Fresh logins: every stage as it was. (Nobody is spoken to after the vows.)
// EACH REFUSAL IS READ FROM THE SERVER'S LOG (quest.party_credit_choice / _pick / _journey): it is written only for a member
// near enough and at the keyboard, so B was in line for the credit and it was the rule that kept B back.
// SEAMS (logged): Temple and Imperial Cult rank 1 (faction:), IC29_Crusher 1 (quest:), Skull-Crusher (give:), Blunt Weapon
// 10, the trips (mwscript: Position), A's bounty for Lette (bounty:0), topics taught when the greeting links none.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: A, toughened, survives Tel Mora's guards for the seconds the kill takes; Tharer
// still talks to Lette's killer once the bounty is gone; the three landings stand on the floor.
// RETAIL DATA + the scanner's tables of OT3-2074 (peer rebuild) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, killUntil, partyUp, realTables, srvEvents, standingExpr } from './_phase.mjs';
import { countOf, countUntil, toughen } from './_journey.mjs';
import { MARKS, pair, reaches, relogBoth, seam, stageByHook, stageNow, stored, storedStage } from './_trib.mjs';
import { converse, handOver, scriptMove, seamRank, setStat } from './_contract.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

export const NPC = { tharer: 'tharer rotheloth', lette: 'lette', lalatia: 'lalatia varian', endryn: 'endryn llethan' };
export const Q = { patient: 'tt_curingtouch', hammer: 'ic29_crusher', vow: 'tt_sanctusshrine' };
export const INFO = { sent: '7104251811572923309', died: '1751848963251127466', grinder: '620624443268656991', heard: '370914584915329295', vow: '3189322204757623647', broken: '20481194642735427051' };
export const CRUSHER = 'warhammer_crusher_unique', GRINDER = 'foe-grinder';
// `via`: a ref placed once in the cell, for the mwscript: hook that leaves it. `by`: who must stand within reach of the spot.
export const SPOTS = {
  temple: { cell: 'Molag Mar, Temple', via: 'saras orelu', by: 'tharer rotheloth', at: [438, -78, 4], re: /^molag mar, temple$/i },
  telMora: { cell: '13,14', via: 'nina', by: 'lette', at: [109961, 121930, 90], re: /^13,14$/ },
  chapels: { cell: 'Ebonheart, Imperial Chapels', via: 'lalatia varian', by: 'lalatia varian', at: [109, -376, 32], re: /^ebonheart, imperial chapels$/i },
  fane: { cell: 'Vivec, High Fane', via: 'tholer saryoni', by: 'endryn llethan', at: [-1150, -234, -553], re: /^vivec, high fane$/i }, // s1161's landing
};

const lineTo = (s) => (/^-?\d+,-?\d+$/.test(s.cell) ? `Player->Position ${s.at.join(' ')} 0` : `Player->PositionCell ${s.at.join(' ')} 0 "${s.cell}"`);
async function go(ctx, c, from, to) {
  seam(ctx, c, `the trip from ${from.cell} to ${to.cell} is not played`);
  await scriptMove(ctx, c, from.via, lineTo(to), to.re, `placed in ${to.cell}`);
}
/** Credit goes to a member at the keyboard only: B takes a step each way just before A speaks. */
async function awake(ctx, c) {
  for (const y of [1, -1]) { await c.cmd(`walk:0,${y},300`); await ctx.sleep(700); }
}
/** The server refused `b` this stage by the rule that logs `event`, and B's journal did not move. */
async function keptBack(ctx, b, event, quest, stage, still, why) {
  await ctx.sleep(4_000);
  assert.equal(await stageNow(b, quest), still, `B was moved to ${quest} ${await stageNow(b, quest)} by A's ${stage}: ${why}`);
  const seen = srvEvents(ctx, event).filter((e) => String(e.questId).toLowerCase() === quest && Number(e.index) === stage);
  assert.ok(seen.length > 0, `no ${event} for ${quest} ${stage}: B was not in line for the credit (too far, idle, not in the party), so this run proves nothing`);
  ctx.log(`ok: A's ${quest} ${stage} left B at ${still} (${event})`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('13,14')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let { a, b, boot } = await pair(ctx, 'pf', SPOTS.temple.cell);
  const both = [[a, 0], [b, Math.PI]];

  // --- 1. the patient.
  for (const [c, side] of both) {
    await c.waitFor(standingExpr(NPC.tharer), 180_000, `${c.name} sees ${NPC.tharer}`);
    await seamRank(ctx, c, 'temple', 1, 's484 plays the real join');
    await converse(ctx, c, NPC.tharer, [{ topic: 'lette', expectInfo: INFO.sent }], { side });
    await reaches(c, Q.patient, 10, 'Tharer sends them to Lette');
  }
  await partyUp(ctx, a, [[b, 'pf-b']]);
  await go(ctx, a, SPOTS.temple, SPOTS.telMora);
  await a.waitFor(standingExpr(NPC.lette), 120_000, `A sees ${NPC.lette}`);
  await toughen(ctx, a, 3);
  const k = await killUntil(ctx, a, NPC.lette, { dmg: 120, every: 1_500, budgetMs: 180_000 });
  assert.ok(k.n >= 0, `A never killed ${NPC.lette} (${k.how}${k.why ? `: ${k.why}` : ''})`);
  seam(ctx, a, "the bounty for Lette's death cleared (bounty:0)");
  await a.cmd('bounty:0');
  await go(ctx, a, SPOTS.telMora, SPOTS.temple);
  await a.waitFor(standingExpr(NPC.tharer), 120_000, `A sees ${NPC.tharer} again`);
  await ctx.sleep(4_000);
  await awake(ctx, b);
  await converse(ctx, a, NPC.tharer, [{ topic: 'lette', expectInfo: INFO.died }], { side: 0 });
  await reaches(a, Q.patient, 200, "A reports Lette's death");
  await keptBack(ctx, b, 'quest.party_credit_choice', Q.patient, 200, 10, 'finding 505, the failure is A\'s');
  await go(ctx, b, SPOTS.temple, SPOTS.telMora);
  await b.waitFor(standingExpr(NPC.lette), 120_000, `B sees ${NPC.lette} alive: she died in A's world only`);
  ctx.log("ok: Lette stands in B's world, still to be cured");

  // --- 2. the hammer.
  await go(ctx, a, SPOTS.temple, SPOTS.chapels);
  await go(ctx, b, SPOTS.telMora, SPOTS.chapels);
  for (const [c] of both) {
    await c.waitFor(standingExpr(NPC.lalatia), 120_000, `${c.name} sees ${NPC.lalatia}`);
    await seamRank(ctx, c, 'imperial cult', 1, 's483 plays the real join');
    await setStat(ctx, c, 'skill', 'bluntweapon', 10, 'the hand-in greeting splits on Blunt Weapon 40');
    await stageByHook(ctx, c, Q.hammer, 1, "s1140 plays Lalatia's offer");
    await handOver(ctx, c, CRUSHER, 1, "Skull-Crusher from Hilbongard's forge in Anudnabia");
  }
  await awake(ctx, b);
  await converse(ctx, a, NPC.lalatia, [{ greets: INFO.grinder }], { side: 0 });
  await reaches(a, Q.hammer, 50, "A's hand-in");
  assert.equal(await countUntil(ctx, a, GRINDER, (n) => n >= 1), 1, `A holds no ${GRINDER}`);
  await keptBack(ctx, b, 'quest.party_credit_pick', Q.hammer, 50, 1, 'finding 504, and B has no hammer');
  assert.equal(await countOf(b, GRINDER), 0, `B holds a ${GRINDER} before B's own hand-in`);
  await converse(ctx, b, NPC.lalatia, [{ greets: INFO.grinder }], { side: Math.PI });
  await reaches(b, Q.hammer, 50, "B's own hand-in");
  assert.equal(await countUntil(ctx, b, GRINDER, (n) => n >= 1), 1, `B's own hand-in gave no ${GRINDER}`);
  assert.equal(await countOf(a, GRINDER), 1, "B's hand-in changed A's hammers");
  ctx.log('ok: each handed in Skull-Crusher and holds a hammer of their own');

  // --- 3. the vow. After it, A speaks to nobody: any greeting would break it, as in the original.
  for (const [c, side] of both) {
    await go(ctx, c, SPOTS.chapels, SPOTS.fane);
    await c.waitFor(standingExpr(NPC.endryn), 120_000, `${c.name} sees ${NPC.endryn}`);
    await converse(ctx, c, NPC.endryn, [{ topic: 'sanctus shrine', expectInfo: INFO.heard }, { choice: 2 }], { side });
    await reaches(c, Q.vow, 10, 'Endryn explains the vow');
  }
  await awake(ctx, b);
  await converse(ctx, a, NPC.endryn, [{ topic: 'sanctus shrine', expectInfo: INFO.heard }, { choice: 1, expectInfo: INFO.vow }], { side: 0 });
  await reaches(a, Q.vow, 20, 'A takes the vow');
  await keptBack(ctx, b, 'quest.party_credit_journey', Q.vow, 20, 10, 'finding 501, B vowed nothing');
  await converse(ctx, b, NPC.endryn, [{ topic: 'sanctus shrine', expectInfo: INFO.heard }, { choice: 1, expectInfo: INFO.vow }], { side: Math.PI });
  await reaches(b, Q.vow, 20, "B's own vow (70 here is the vow broken by the greeting: finding 501)");
  assert.equal(await stageNow(a, Q.vow), 20, "B's words broke A's vow");
  ctx.log('ok: B went on talking after A\'s vow and then took it by an answer of B\'s own');

  // --- 4. fresh logins, the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'pf', boot);
  const want = { a: { [Q.patient]: 200, [Q.hammer]: 50, [Q.vow]: 20 }, b: { [Q.patient]: 10, [Q.hammer]: 50, [Q.vow]: 20 } };
  for (const [who, c] of [['a', a], ['b', b]]) {
    const doc = await stored(ctx, MARKS[who]);
    for (const [q, i] of Object.entries(want[who])) {
      assert.equal(await stageNow(c, q), i, `${who} came back with ${q} at ${await stageNow(c, q)}`);
      assert.equal(storedStage(doc, q), i, `the server's record of ${who} holds ${q} at ${storedStage(doc, q)}`);
    }
    assert.equal(await countUntil(ctx, c, GRINDER, (n) => n >= 1), 1, `${who} came back without the hammer`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log("PASS: a friend beside A was not given A's failure, was not carried past a reward of their own, and was not put under a vow they never took; relog kept it all");
}
