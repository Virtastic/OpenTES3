// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1884: INGMAR'S DUEL IN VALBRANDR BARROW, WITH A RELOAD AND A FRIEND WHO WALKS IN (OT3-2283; OT3-1063 findings 633, 639).
// s1882 stops where he starts to follow. The draugr's script writes BM_Ingmar 40 (the quest is lost) whenever it loses health
// and Ingmar's sword did not do it, on every engine that sees it: so a blow of his must reach the watcher with his sword's name
// (633), and so must the wounds an engine has not seen being made: after a reload, or for a friend who walks in (639).
//   1. A takes the quest by real clicks (10, 30). Ingmar and A stand in the barrow; the draugr comes. A strikes nothing.
//   2. Once the draugr is wounded A's page closes and joins again: BM_Ingmar still 30.
//   3. B (A's party, on the same stage) walks in while the draugr is wounded: B's BM_Ingmar still 30.
//   4. Ingmar kills it: 50 for A and for B, 40 never. His greeting (60), then at home the belt (100), for each.
//   5. Both relog; players.db agrees.
// SEAMS (logged): PositionCell for A, B and Ingmar (the walk is not played), B's first stages (quest:), Ingmar's health
// (SetHealth 600, ordered of the simulator: _orders.mjs. s1884 asks what the script hears, not whether he wins: finding 633 leaves that to a played run), toughen.
// The draugr's own health is never touched: raising it would hide what step 2 looks for.
// NOT JUDGED is logged, and is no finding, when the duel is over before step 2 or 3 could be asked (200 health, blows of 1 to 20).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: with nobody in the barrow during A's reload the duel stands still or goes on, but the
// draugr outlives it; Ingmar takes the fight up again when A is back.
// Pinned to the retail masters by server/test/s1883plan.test.ts. RETAIL DATA (with Bloodmoon) + managed peer + TEST_HOOKS.
// Unrun at commit time.
import assert from 'node:assert/strict';
import { converse } from './_contract.mjs';
import { go } from './_daedric.mjs';
import { countOf, relogFresh, toughen } from './_journey.mjs';
import { SCRIPT_CLASSES_RULES, STEP, deadOrGoneExpr, partyUp, rowOf, standingExpr, waitClasses } from './_phase.mjs';
import { ORDER_SCRIPT, strengthen } from './_orders.mjs';
import { SOL_ANCH, solSkip, tablesEnv } from './_solsplay.mjs';
import { MARKS, findings, pair, reaches, relogBoth, runLine, seam, stageByHook, stageNow, stageWithin, stored, storedHas, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = SCRIPT_CLASSES_RULES; // as production runs: the draugr's script on each player's engine (finding 633)
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;
export const START = "Skaal Village, Shaman's Hut", Q = 'bm_ingmar', TOPIC = 'valbrandr draugr', INGMAR = 'ingmar', DRAUGR = 'draugr_valbrandr';
export const BARROW = 'Solstheim, Valbrandr Barrow', HOME = "Skaal Village, Ingmar's House", CAMP = '-20,20', BELT = "belt of orc's strength";
export const ANCHORS = { ...SOL_ANCH, [BARROW.toLowerCase()]: 'in_bm_tomb_entrance_02', [HOME.toLowerCase()]: 'in_s_longhouse_med' };
export const AT = { camp: { x: -159583, y: 167754, z: 952 }, entry: { x: 4226, y: 4218, z: 16054 }, home: { x: 44, y: -443, z: -171 } };
export const INFO = { offer: '627514773120215849', help: '28754201552050312126', won: '1122911765647629599', belt: '1981943751990824988' };
const FULL = 200;

export default async function run(ctx) {
  if (solSkip('-20,20')(ctx)) return;
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'duel', START);
  for (const c of [a, b]) await waitClasses(c);
  const judged = [];
  const never40 = async (c, when) => { const s = await stageNow(c, Q); if (s === 40 || s === 45) f.add(`${c.name}'s ${Q} reads ${s} ${when}: the draugr's old wounds counted as ${c.name}'s own blow (finding 639)`); return s; };
  const hp = async (c) => { const r = await rowOf(c, DRAUGR); return r && r.dead !== true ? Number(r.hp) : null; };
  const wounded = (h) => h !== null && h > 0 && h < FULL;
  await Promise.all([toughen(ctx, a, 6), toughen(ctx, b, 6)]);
  await stageByHook(ctx, b, Q, 30, 's1882 plays the offer; here B is on the same stage as A');
  await partyUp(ctx, a, [[b, 'duel-b']]);

  // --- 1. The offer, and into the barrow.
  await go(ctx, a, ANCHORS, CAMP, AT.camp, 'the walk to Ingmar');
  await a.waitFor(standingExpr(INGMAR), 60_000, 'A sees Ingmar');
  await converse(ctx, a, INGMAR, [{ topic: TOPIC, expectInfo: INFO.offer }, { choice: 2, expectInfo: INFO.help }]);
  await reaches(a, Q, 30, `the help promised (INFO ${INFO.help})`);
  await go(ctx, a, ANCHORS, BARROW, AT.entry, 'the walk to the barrow');
  const via = ANCHORS[BARROW.toLowerCase()];
  seam(ctx, a, `${INGMAR} put beside A in the barrow`);
  await runLine(ctx, a, via, `"${INGMAR}"->PositionCell ${AT.entry.x} ${AT.entry.y - 120} ${AT.entry.z} 180 "${BARROW}"`);
  await a.waitFor(standingExpr(INGMAR), 60_000, 'Ingmar stands in the barrow');
  await strengthen(ctx, a, ORDER_SCRIPT, INGMAR, 600);
  for (const until = Date.now() + 180_000; Date.now() < until && !wounded(await hp(a)) && !(await a.eval(deadOrGoneExpr(DRAUGR)));) await ctx.sleep(500);
  ctx.log(`the draugr at ${await hp(a)} of ${FULL}`);
  if ((await never40(a, "after Ingmar's first blow")) !== 30 && (await hp(a)) !== null) f.add(`A's ${Q} reads ${await stageNow(a, Q)} during the duel (finding 633)`);

  // --- 2. A's page is reloaded.
  if (wounded(await hp(a))) {
    a = await relogFresh(ctx, a, 'duel-a', boot);
    await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(BARROW.toLowerCase())}`, 180_000, 'A is back in the barrow');
    await ctx.sleep(6_000);
    if (wounded(await hp(a))) judged.push('the reload');
    await never40(a, 'after the reload');
  }
  // --- 3. B walks in.
  const mid = await hp(a);
  if (wounded(mid)) {
    await go(ctx, b, ANCHORS, BARROW, AT.entry, `the walk to the barrow, the draugr at ${mid}`);
    await ctx.sleep(4_000);
    if (wounded(await hp(b))) judged.push('the friend who walks in');
    await never40(b, 'after walking in');
  } else await go(ctx, b, ANCHORS, BARROW, AT.entry, 'the duel is over; B comes for the talk');
  if (judged.length < 2) ctx.log(`NOT JUDGED: ${['the reload', 'the friend who walks in'].filter((x) => !judged.includes(x)).join(' and ')} (the draugr was dead first)`);

  // --- 4. The end of the duel.
  await a.waitFor(deadOrGoneExpr(DRAUGR), 300_000, `Ingmar never killed the draugr (at ${await hp(a)}; Ingmar ${JSON.stringify(await rowOf(a, INGMAR))})`);
  const won = [];
  for (const c of [a, b]) {
    if (await stageWithin(c, Q, 50, STEP)) won.push(c);
    else { await never40(c, 'at the end'); f.add(`${c.name}'s ${Q} reads ${await stageNow(c, Q)} after Ingmar's kill, not 50`); }
  }
  for (const c of won) {
    await converse(ctx, c, INGMAR, [{ greets: INFO.won }], { side: c === a ? 0 : Math.PI });
    await reaches(c, Q, 60, `Ingmar's thanks (INFO ${INFO.won})`);
  }
  for (const c of won) await go(ctx, c, ANCHORS, HOME, AT.home, 'the walk home');
  for (const c of won) {
    await c.waitFor(standingExpr(INGMAR), 60_000, `${c.name} finds Ingmar at home (IngmarTeleport)`);
    await converse(ctx, c, INGMAR, [{ greets: INFO.belt }], { side: c === a ? 0 : Math.PI });
    await reaches(c, Q, 100, `the belt (INFO ${INFO.belt})`);
    if ((await countOf(c, BELT)) !== 1) f.add(`${c.name} holds ${await countOf(c, BELT)} ${BELT} after the thanks (one expected)`);
  }

  // --- 5. relog.
  await ctx.sleep(6_000);
  const last = [await stageNow(a, Q), await stageNow(b, Q)];
  [a, b] = await relogBoth(ctx, a, b, 'duel', boot);
  for (const [c, m, s] of [[a, MARKS.a, last[0]], [b, MARKS.b, last[1]]]) {
    const d = await stored(ctx, m);
    assert.equal(await stageNow(c, Q), s, `${c.name}'s ${Q} after the relog`);
    assert.equal(storedStage(d, Q), s, `${c.name}'s stored ${Q}`);
    if (s === 100 && !storedHas(d, BELT)) f.add(`${c.name}'s stored record holds no ${BELT}`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check("s1884 Ingmar's duel");
  ctx.log(`PASS: Ingmar killed the draugr with his own sword, nobody was told of interfering, both have the belt; judged besides: ${judged.join(', ') || 'nothing'}`);
}
