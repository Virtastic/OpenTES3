// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1752: THE SECOND BROTHER WAITS OVER A LOGOUT (MT_WritNavil, OT3-1867, finding 481). The writ wants both Ienith
// brothers dead. Navil stands in Dren's villa; Ranes is placed nowhere: Navil's script places him once (PlaceAtPC, when
// Navil is hit or dies) and never again. As a private spawn he was removed at his owner's logout, and the writ (and
// TG_KillIenith 100, the Thieves' contract on the same two) could never be finished. The character's record now keeps
// his spot until they have killed him (server/test/owedspawn.test.ts proves the server's part).
// The ids, read from Morrowind.esm (pinned by server/test/scenarios1906.test.ts):
//   take:    Dunsalipal Dun-Ahhe, "Sadrith Mora, Morag Tong Guild", "ienith" = INFO 21638272831356111495
//            (MT_WritBrilnosu 100 and MT_WritBemis 100): MT_WritNavil 10, writ_navil.
//   kills:   navil ienith (one ref, "Dren Plantation, Dren's Villa", AI Fight 100: a shared fight), bill_mt_writnavil:
//            75 (seen) or 85 (unseen) while Ranes lives; ranes ienith (no ref), bill_mt_writnavil2: then 80 or 90.
//   hand-in: "ienith" at 80 = INFO 1618631649565922998, at 90 = INFO 589526253142388710: 100, 2000 gold.
// What it proves:
//   1. A and B both hold the writ and stand in the villa. A kills Navil: A reads 75 or 85, B (who never struck) stays
//      at 10. Ranes stands for A and is not on B's screen.
//   2. A logs out and in with a fresh browser: Ranes stands there again, once.
//   3. A kills Ranes: 80 or 90. The hand-in pays: 100. B still reads 10, live and in the server's record.
//   4. A leaves the villa and comes back: Ranes does not come a second time.
// SEAMS (logged): the guild by faction:, the two earlier writs by quest:, the trips by PositionCell, the kills by hitn:
// through the holder, toughen. B's own kill is not played: Navil, a shared body, stands again after 2 game hours.
// NEEDS: retail Morrowind.esm, the managed peer, TEST_HOOKS=1, a server with OT3-1867. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, SCRIPT_CLASSES_RULES, killUntil, scriptClassesEnv, standingExpr } from './_phase.mjs';
import { countOf, factionOf, relogFresh, toughen } from './_journey.mjs';
import { MARKS, converse, findings, jump, pair, reaches, seam, stageByHook, stageNow, stored, storedStage } from './_trib.mjs';
import { view, viewUntil } from './_guildline.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

export const HALL = 'Sadrith Mora, Morag Tong Guild', GIVER = 'dunsalipal dun-ahhe', QUEST = 'mt_writnavil', TOPIC = 'ienith', WRIT = 'writ_navil';
export const VILLA = "Dren Plantation, Dren's Villa", NAVIL = 'navil ienith', RANES = 'ranes ienith', SPOT = { x: 3700, y: 3420, z: 15460 };
export const BEFORE = ['mt_writbrilnosu', 'mt_writbemis'];
export const INFO = { take: '21638272831356111495', 80: '1618631649565922998', 90: '589526253142388710' };
const DOOR = { [HALL]: 'in_t_s_plain_door', [VILLA]: 'in_hlaalu_loaddoor_01' }; // content refs the script line runs on

const member = async (c) => { const f = await factionOf(c, 'morag tong'); return f !== undefined && f !== null && String(f) !== ''; };
async function stageAmong(ctx, c, want, what, ms = 40_000) {
  for (const until = Date.now() + ms; Date.now() < until && !want.includes(await stageNow(c, QUEST));) await ctx.sleep(1_000);
  const st = await stageNow(c, QUEST);
  assert.ok(want.includes(st), `${c.name}: ${what}: ${QUEST} reads ${st}, not ${want.join(' or ')}`);
  return st;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'ienith', HALL);

  // --- 1. both take the writ; A kills Navil.
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    await c.waitFor(standingExpr(GIVER), 180_000, `${c.name} sees ${GIVER} in "${HALL}"`);
    seam(ctx, c, 'a Morag Tong member by the faction: hook (s485 plays the real join)');
    await c.cmd('faction:morag tong:1');
    for (const until = Date.now() + 30_000; Date.now() < until && !(await member(c));) await ctx.sleep(500);
    assert.ok(await member(c), `${c.name} is not a Morag Tong member after the faction: hook`);
    for (const q of BEFORE) await stageByHook(ctx, c, q, 100, 'the writs before this one are not played');
    await converse(ctx, c, GIVER, [{ topic: TOPIC, expectInfo: INFO.take }], { side });
    await reaches(c, QUEST, 10, `the writ (INFO ${INFO.take})`);
    assert.ok((await countOf(c, WRIT)) >= 1, `${c.name} holds no ${WRIT}`);
    await toughen(ctx, c, 6); // Navil and Ranes (Fight 100, levels 18 and 15) are at them from the moment they stand there
  }
  for (const c of [a, b]) {
    await jump(ctx, c, DOOR[HALL], VILLA, SPOT, 'the walk to the plantation is not played');
    await c.waitFor(standingExpr(NAVIL), 120_000, `${c.name} sees ${NAVIL}`);
  }
  const k1 = await killUntil(ctx, a, NAVIL, { dmg: 400, every: 1_500, budgetMs: 180_000 });
  assert.ok(k1.n >= 0, `A never killed ${NAVIL} (${k1.how}${k1.why ? `: ${k1.why}` : ''})`);
  const one = await stageAmong(ctx, a, [75, 85], `one brother dead`);
  assert.equal(await viewUntil(ctx, a, RANES, 'standing', 40_000), 'standing', `${RANES} does not stand for A after ${NAVIL} was hit`);
  if ((await stageNow(b, QUEST)) !== 10) f.add(`B, who never struck, reads ${QUEST} ${await stageNow(b, QUEST)} after A's kill of ${NAVIL}`);
  if ((await view(b, RANES)) !== 'absent') f.add(`B sees A's ${RANES} (${await view(b, RANES)}): the scripted spawn is not private`);
  ctx.log(`ok: A reads ${one}; ${RANES} stands for A only`);

  // --- 2. the logout between the two.
  await ctx.sleep(4_000);
  a = await relogFresh(ctx, a, 'ienith-a', boot);
  if (String(await a.eval('window.omw.state.cell||""')).toLowerCase() !== VILLA.toLowerCase()) await jump(ctx, a, DOOR[HALL], VILLA, SPOT, 'back to the villa after the login');
  assert.equal(await viewUntil(ctx, a, RANES, 'standing', 90_000), 'standing', `${RANES} is gone after A's logout: the writ can never be finished (finding 481)`);
  ctx.log(`ok: ${RANES} waits for A after the logout`);

  // --- 3. the second kill and the pay.
  const k2 = await killUntil(ctx, a, RANES, { dmg: 400, every: 1_500, budgetMs: 180_000 });
  assert.ok(k2.n >= 0, `A never killed ${RANES} (${k2.how}${k2.why ? `: ${k2.why}` : ''})`);
  const both = await stageAmong(ctx, a, [80, 90], 'both brothers dead');
  await a.cmd('bounty:0');
  await jump(ctx, a, DOOR[VILLA], HALL, { x: -60, y: 100, z: 140 }, 'the walk back is not played');
  await a.waitFor(standingExpr(GIVER), 120_000, `A sees ${GIVER}`);
  await converse(ctx, a, GIVER, [{ topic: TOPIC, expectInfo: INFO[both] }], { side: 0 });
  await reaches(a, QUEST, 100, `the hand-in at ${both}`);
  if ((await stageNow(b, QUEST)) !== 10) f.add(`B reads ${QUEST} ${await stageNow(b, QUEST)} after A finished the writ`);

  // --- 4. he does not come a second time.
  await jump(ctx, a, DOOR[HALL], VILLA, SPOT, 'back once more');
  await ctx.sleep(30_000);
  if ((await view(a, RANES)) === 'standing') f.add(`${RANES} stands again for A, who has killed him`);
  const [da, db] = [await stored(ctx, MARKS.a), await stored(ctx, MARKS.b)];
  if (storedStage(da, QUEST) !== 100) f.add(`the server's record of A holds ${QUEST} at ${storedStage(da, QUEST)}, not 100`);
  if (storedStage(db, QUEST) !== 10) f.add(`the server's record of B holds ${QUEST} at ${storedStage(db, QUEST)}, not 10`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the second brother over a logout');
  ctx.log(`PASS: ${RANES} waited over A's logout, the writ was finished and paid, and B's writ never moved`);
}
