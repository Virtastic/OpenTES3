// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1166: THE AHEMMUSA OUTCASTS (MV_OutcastAshlanders: Athanden Girith's stolen guar hides) FOR TWO
// PLAYERS. Ticket OT3-1030 (the full-game map: "the Ahemmusa ... side lines for two players"). Every
// line of this quest reads GetDeadCount of the two outcasts: Athanden opens the quest only while
// BOTH are alive (DX = 0) and pays by how many of them are dead. The hides are ordinary loot (ten of
// them, on Emul-ran alone: not a quest item under quest-items.mjs's three-copy rule), so whether a
// second character can do this quest at all depends on the dead count being that character's own
// and on finding its own outcasts and its own hides after another character took them.
// The ids, read from Morrowind.esm (pinned by server/test/s1166plan.test.ts):
//   take:  Athanden Girith (exterior 10,15): his greeting with both outcasts alive and journal < 10
//          = INFO 2879528494175015355: 10; "robbed me" (<= 25) = 48797672435519363: 20 and the menu;
//          choice 1 = 20763273143961623: 30.
//   work:  Emul-ran and Kashtes Ilabael (exterior 11,15), killed with blows through the peer
//          (hitn:); the ten ingred_guar_hide_girith taken from Emul-ran's body (loot:).
//   hand:  "girith's guar hides" with ten hides and both dead = 31430220782394327972: 100, the hides
//          taken. (Berwen's 110 in Tel Mora and Addammus's 60 are not played.)
// Steps:
//   1. both are placed beside Athanden (snapto: SEAM). A takes the quest (30); B waits beside him.
//   2. A is placed at the outcasts' camp (SEAM), kills both, takes the hides; B, beside Athanden
//      in the next cell (its engine has that cell loaded and may see the deaths), does not move.
//   3. A hands in: 100.
//   4. B takes the quest: Athanden's opening line wants both outcasts alive FOR B (FINDING when B
//      is refused: A's kills counted in B's GetDeadCount; then 10 by the quest: hook, SEAM). B is
//      placed at the camp: both outcasts must stand for B (FINDING otherwise), B kills them and must
//      find its own ten hides on Emul-ran (FINDING otherwise; give: SEAM), and hands in: 100.
//   5. both relog with fresh browsers: 100 for each, engine and stored record.
// THE HOOKS: snapto: (the walks), hitn:, toughen, loot: (the body's take), give:/quest: only after a
// FINDING, bot: (dialogue).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the outcasts fight back but a toughened character
// outlasts them; loot: takes the whole stack of hides; a far snapto from Seyda Neen reaches 10,15.
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, killUntil, standingExpr } from './_phase.mjs';
import { STEP, countOf, give, hasExpr, toughen } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { MARK, MARKS, converse, findings, reaches, relogBoth, sameAs, seam, snapshotOf, stageNow, stageWithin, stored, storedStage } from './_trib.mjs';
import { talkTo, goodbye } from './_dialogue.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;
export const QUEST = 'mv_outcastashlanders';
export const ATHANDEN = 'athanden girith';
export const OUTCASTS = ['emul-ran', 'kashtes ilabael'];
export const HIDES = 'ingred_guar_hide_girith';
export const N_HIDES = 10;
export const INFO = { greet: '2879528494175015355', robbed: '48797672435519363', accept: '20763273143961623', paid: '31430220782394327972' };
export const SPOTS = {
  trader: { x: 83789 + 160, y: 126777, z: 914 + 20, cell: '10,15' }, // Athanden Girith
  camp: { x: 97574 + 220, y: 126281, z: 93 + 20, cell: '11,15' },    // between Emul-ran and Kashtes
};
const WATCH = { quests: [QUEST], globals: [], actors: [] };

async function walkTo(ctx, c, key, why) {
  const s = SPOTS[key];
  seam(ctx, c, `${why} is not played: snapto ${s.x},${s.y},${s.z} (${s.cell})`);
  await snapTo(ctx, c, s, { cell: s.cell, what: key, timeoutMs: 120_000 });
}

/** The take: the greeting (10) then "robbed me", choice 1 (30). FINDING when the greeting writes no
 *  10 for `c` (its dead count of the outcasts is not 0), then 10 by the hook. */
async function take(ctx, c, f, side, after) {
  await c.waitFor(standingExpr(ATHANDEN), 180_000, `${c.name} sees ${ATHANDEN}`);
  const r = await talkTo(ctx, c, ATHANDEN, { side });
  ctx.log(`  (${c.name}: Athanden's greeting answered ${r.info})`);
  await goodbye(c).catch(() => {});
  if (!(await stageWithin(c, QUEST, 10, 10_000))) {
    f.add(`${ATHANDEN}'s opening line (INFO ${INFO.greet}, both outcasts alive) did not open ${QUEST} for ${c.name}${after ? ` after ${after}` : ''} (greeting ${r.info}, journal ${await stageNow(c, QUEST)}): the outcasts' GetDeadCount is not ${c.name}'s own`);
    seam(ctx, c, `${QUEST} 10 by the quest: hook so the rest can still be judged`);
    await c.cmd(`quest:${QUEST}:10`);
    await reaches(c, QUEST, 10, 'the quest: hook');
  }
  await converse(ctx, c, ATHANDEN, [{ topic: 'robbed me', expectInfo: INFO.robbed }, { choice: 1, expectInfo: INFO.accept }], { side });
  await reaches(c, QUEST, 30, `"robbed me", choice 1 (INFO ${INFO.accept})`);
}

async function raid(ctx, c, f, after) {
  await walkTo(ctx, c, 'camp', "the walk to the outcasts' camp");
  await toughen(ctx, c, 3);
  for (const o of OUTCASTS) {
    const up = await c.waitFor(standingExpr(o), 60_000, o).then(() => true, () => false);
    if (!up) { f.add(`${o} is not standing on ${c.name}'s screen${after ? ` after ${after}` : ''}`); continue; }
    const k = await killUntil(ctx, c, o, { dmg: 60, every: 1_500, budgetMs: 180_000 });
    if (k.n < 0) f.add(`${c.name} never killed ${o} (${k.how}${k.why ? `: ${k.why}` : ''})`);
    else ctx.log(`ok: ${c.name} killed ${o} (${k.n} blows, ${k.how})`);
  }
  for (let i = 0; i < 3 && (await countOf(c, HIDES)) < N_HIDES; i++) {
    await c.eval('window.omw.state.lootTest = ""; 1');
    await c.cmd(`loot:${OUTCASTS[0]}:${HIDES}`);
    await c.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, 'the loot: hook never answered').catch(() => {});
    ctx.log(`  (${c.name}: loot: ${OUTCASTS[0]} answered "${await c.eval('String(window.omw.state.lootTest||"")')}")`);
    await ctx.sleep(2_000);
  }
  const held = await countOf(c, HIDES);
  if (held < N_HIDES) {
    f.add(`${c.name} found ${held} of the ${N_HIDES} hides on ${OUTCASTS[0]}'s body${after ? ` after ${after} took theirs` : ''}`);
    seam(ctx, c, `${N_HIDES - held} ${HIDES} given with give: so the hand-in can still be judged`);
    await give(ctx, c, HIDES, N_HIDES - held);
  }
  await walkTo(ctx, c, 'trader', 'the walk back to Athanden');
}

async function handIn(ctx, c, side) {
  await c.waitFor(standingExpr(ATHANDEN), 120_000, `${c.name} sees ${ATHANDEN} again`);
  await converse(ctx, c, ATHANDEN, [{ topic: "girith's guar hides", expectInfo: INFO.paid }], { side });
  await reaches(c, QUEST, 100, `the hand-in (INFO ${INFO.paid})`);
  await ctx.sleep(2_000);
  assert.equal(await countOf(c, HIDES), 0, `${c.name}: Athanden did not take the hides`);
  ctx.log(`ok: ${c.name} handed in the hides (100)`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('10,15')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  const boot = BOOT;
  let a = await ctx.launchClient('oa-a', '', boot);
  let b = await ctx.launchClient('oa-b', '', boot);
  for (const [c, m] of [[a, MARKS.a], [b, MARKS.b]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${c.name} is settled`);
    await c.cmd(`gvar:${MARK}:${m}`);
    await c.waitFor(hasExpr('globalVars', MARK, m), STEP, `${c.name}: marker global set`);
    assert.equal(await stageNow(c, QUEST), null, `${c.name} already has ${QUEST}`);
    await walkTo(ctx, c, 'trader', 'the journey to Athanden Girith');
  }

  // --- 1.-3. A's whole quest; B beside Athanden.
  const b0 = await snapshotOf(b, WATCH);
  await take(ctx, a, f, 0, null);
  await raid(ctx, a, f, null);
  await handIn(ctx, a, 0);
  await ctx.sleep(4_000);
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', 'A took back the hides from the outcasts'));
  if ((await countOf(b, HIDES)) !== 0) f.add(`B holds ${HIDES} after A's quest`);

  // --- 4. B's own.
  await take(ctx, b, f, Math.PI, "A killed both outcasts");
  await raid(ctx, b, f, 'A');
  await handIn(ctx, b, Math.PI);
  if ((await stageNow(a, QUEST)) !== 100) f.add(`B's quest moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);

  // --- 5. fresh logins, the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'oa', boot);
  const [da, db] = [await stored(ctx, MARKS.a), await stored(ctx, MARKS.b)];
  for (const [c, d] of [[a, da], [b, db]]) {
    assert.equal(await stageNow(c, QUEST), 100, `${c.name} came back with ${QUEST} at ${await stageNow(c, QUEST)}`);
    assert.equal(storedStage(d, QUEST), 100, `the server's record of ${c.name} holds ${QUEST} at ${storedStage(d, QUEST)}`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the Ahemmusa outcasts for two players');
  ctx.log("PASS: two players each recovered Athanden Girith's hides from their own outcasts: the dead counts, the bodies and the hides were each one's own; the records and a relog kept both");
}
