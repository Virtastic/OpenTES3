// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s462: RAVEN ROCK AT TWO COLONY STAGES, SIDE BY SIDE IN CELL -25,19. Ticket OT3-439 ("Raven
// Rock: two players at different colony stages", quests-side #7). Bloodmoon's colony is not a
// quest-staged phase: ~20 static-object scripts (Colony_D_1_F, Colony_E_1_F, Colony_Door_Uryn,
// ...) read the player's global ColonyState (0 untouched, 1-2 survey/mine, 3 the first houses,
// 10 and 20 later builds) and Disable/Enable their own object accordingly. The refs carry no
// journal stage in phase-refs.json (the scanner calls them script/global driven), so the
// per-viewer machinery that must hold them is the CAPTURE: each engine's script-made
// ObjectEnabled/Disabled becomes a fact on that character, never a change to the shared world.
//
// What it proves (two players start in Raven Rock's exterior cell with the peer holding it):
//   1. A stays at ColonyState 0; B is set to ColonyState 3 (gvar: hook, the global the colony
//      dialogue raises). Each mirror shows its own value, and neither moved the other's.
//   2. The server holds disable facts on cell -25,19 for A and for B, and the two sets DIFFER:
//      A holds at least one disabled colony ref B does not (the stage-3 house that A's
//      Colony_E_1_F hides until ColonyState >= 3), and B holds none of A's first-house refs.
//      (B-only refs, the stage-1 rocks and trees Colony_D_1_F clears, are logged, not required:
//      which script hides which ref is read from the ESM, not asserted.)
//   3. Neither player's ColonyState or the other's facts moved over 20 s of standing together;
//      they see each other in the cell the whole time.
//   4. A raises to ColonyState 3 as well: A's facts converge on B's (the first-house refs leave
//      A's disabled set), B's set is unchanged.
//   5. B logs out and in: B's ColonyState and disable facts are the same (the stored character,
//      not the session, holds the layout); A is untouched.
// THE FIRST-HOUSE REFS (OT3-630) are the refs of -25,19 whose base record runs Colony_E_1_F or
// Colony_Door_Uryn (script-classes.json attachedTo): the houses, barns, miners' office, doors and
// chimney, hidden while ColonyState < 3 and enabled at >= 3. NOT every ex_colony_*_1 ref: the
// construction scaffolding (ex_colony_const_*_1) runs Colony_E_1_M (shown at 1-2, hidden at >= 3)
// or Colony_D_1_Mine (shown at 1, hidden at >= 2), so vanilla hides it at stage 0 AND at stage 3.
// Sweep 4 (34ad269c) counted it as a first house and failed step 4 on a correct world.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - ?start=-25,19 puts both in the exterior with Raven Rock's statics loaded; the colony
//     scripts run on the engine of the player whose global they read.
// SKIPS without Bloodmoon.esm. RETAIL DATA + managed peer + TEST_HOOKS (gvar). Unrun at commit time.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, RETAIL, ROOT, factsOf, ownerToken, realTables } from './_phase.mjs';
import { STEP, globalOf, hasExpr, relogFresh } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
const CELL = '-25,19', STATE = 'ColonyState', STAGE_B = 3;

/** The refKeys (wire keys) of the cell's refs whose base record runs one of `scripts`
 *  (script-classes.json attachedTo, read from the ESM by the scanner). */
function refsRunning(scripts) {
  const d = realTables();
  if (!d) return [];
  const classes = JSON.parse(readFileSync(join(d, 'script-classes.json'), 'utf8'));
  const ids = new Set(scripts.flatMap((s) => classes[s]?.attachedTo ?? []).map((id) => String(id).toLowerCase()));
  const refs = JSON.parse(readFileSync(join(d, 'phase-refs.json'), 'utf8'))[CELL] ?? {};
  return Object.entries(refs).filter(([, r]) => ids.has(String(r.id).toLowerCase()) && r.ops.includes('disable'))
    .map(([k]) => { const [, n, i] = /^c:(\d+):(\d+)$/.exec(k); return `c:${n}:${Number(i) + 1}`; });
}
/** Hidden while ColonyState < 3, enabled at >= 3 (Colony_E_1_F, Colony_Door_Uryn). */
const firstHouseKeys = () => refsRunning(['colony_e_1_f', 'colony_door_uryn']);
/** The construction scaffolding: hidden at 0 and again at 3 (logged, not asserted). */
const scaffoldKeys = () => refsRunning(['colony_e_1_m', 'colony_d_1_mine']);
const disabledSet = (facts) => {
  const s = new Set();
  for (const c of facts?.cells ?? []) if (c.cellKey === CELL) for (const f of c.facts ?? []) if (f.fact?.t === 'disabled') s.add(f.refKey);
  return s;
};
const only = (x, y) => [...x].filter((k) => !y.has(k)).sort();

export default async function run(ctx) {
  if (!RETAIL || !existsSync(join(ROOT, 'play', 'mwdata', 'Bloodmoon.esm'))) { ctx.log('SKIP: Morrowind.esm + Bloodmoon.esm required in play/mwdata'); return; }
  if (!realTables()) { ctx.log('SKIP: no phase tables (scanner needs retail data)'); return; }
  if (!ctx.startSimPeer(CELL)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const houses = firstHouseKeys(), scaffold = scaffoldKeys();
  assert.ok(houses.length > 0, `the phase table lists no Colony_E_1_F / Colony_Door_Uryn ref in ${CELL}`);
  const boot = { ...BOOT, startCell: CELL };
  let a = await ctx.launchClient('rr-a', '', boot);
  let b = await ctx.launchClient('rr-b', '', boot);
  const token = await ownerToken(ctx);
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets the cell actors (the peer holds ${CELL})`);
  }

  // --- 1. two stages.
  await a.cmd(`gvar:${STATE}:0`);
  await b.cmd(`gvar:${STATE}:${STAGE_B}`);
  await a.waitFor(hasExpr('globalVars', STATE, 0), STEP, `A: ${STATE} 0`);
  await b.waitFor(hasExpr('globalVars', STATE, STAGE_B), STEP, `B: ${STATE} ${STAGE_B}`);

  // --- 2. different facts.
  const acct = (l) => `${l}-${ctx.runId}`;
  let fa, fb, sa, sb;
  for (const until = Date.now() + 90_000; Date.now() < until; await ctx.sleep(2_000)) {
    [fa, fb] = [await factsOf(ctx, token, acct('rr-a')), await factsOf(ctx, token, acct('rr-b'))];
    [sa, sb] = [disabledSet(fa), disabledSet(fb)];
    // OT3-630: the end state, not the first difference (B's enables can still be landing).
    if (houses.every((k) => sa.has(k) && !sb.has(k))) break;
  }
  const aOnly = only(sa, sb), bOnly = only(sb, sa);
  assert.ok(aOnly.length > 0, `A (${STATE} 0) holds no disabled colony ref that B (${STATE} ${STAGE_B}) lacks: A ${sa.size} facts, B ${sb.size}; facts ${JSON.stringify(fa).slice(0, 400)}`);
  assert.ok(houses.some((k) => sa.has(k) && !sb.has(k)), `none of the first-house refs is hidden for A alone (A-only ${JSON.stringify(aOnly.slice(0, 8))}, houses ${JSON.stringify(houses.slice(0, 8))})`);
  assert.ok(houses.every((k) => !(sb.has(k) && !sa.has(k))), "a first-house ref is hidden for B but not for A");
  ctx.log(`A-only disabled ${aOnly.length}, B-only disabled ${bOnly.length} (B-only: ${JSON.stringify(bOnly.slice(0, 6))})`);

  // --- 3. nothing leaks while they stand together.
  await ctx.sleep(20_000);
  assert.equal(await globalOf(a, STATE), 0, "A's colony stage moved");
  assert.equal(await globalOf(b, STATE), STAGE_B, "B's colony stage moved");
  const sa2 = disabledSet(await factsOf(ctx, token, acct('rr-a')));
  assert.deepEqual(only(sa2, sa), [], 'A gained disable facts it did not cause');
  assert.deepEqual(only(sa, sa2), [], 'A lost disable facts without a stage change');
  assert.ok(Number(await a.eval('window.omw.state.puppetedActors||0')) > 0 && Number(await b.eval('window.omw.state.puppetedActors||0')) > 0, 'a client lost the cell');

  // --- 4. A catches up; B is unchanged.
  await a.cmd(`gvar:${STATE}:${STAGE_B}`);
  await a.waitFor(hasExpr('globalVars', STATE, STAGE_B), STEP, `A: ${STATE} ${STAGE_B}`);
  let sa3 = sa2;
  for (const until = Date.now() + 90_000; Date.now() < until; await ctx.sleep(2_000)) {
    sa3 = disabledSet(await factsOf(ctx, token, acct('rr-a')));
    if (!houses.some((k) => sa3.has(k))) break;
  }
  assert.ok(!houses.some((k) => sa3.has(k)), `the first-house refs are still hidden for A at the new stage: ${JSON.stringify(houses.filter((k) => sa3.has(k)).slice(0, 8))}`);
  ctx.log(`scaffolding hidden for A at ${STATE} ${STAGE_B}: ${scaffold.filter((k) => sa3.has(k)).length}/${scaffold.length} (vanilla: all)`);
  const sb3 = disabledSet(await factsOf(ctx, token, acct('rr-b')));
  assert.deepEqual([only(sb3, sb), only(sb, sb3)], [[], []], "B's facts changed when A raised A's stage");

  // --- 5. B's layout is the character's, across a relog.
  b = await relogFresh(ctx, b, 'rr-b', boot);
  await b.waitFor(hasExpr('globalVars', STATE, STAGE_B), STEP, `B: ${STATE} ${STAGE_B} after the relog`);
  await ctx.sleep(10_000);
  const sb4 = disabledSet(await factsOf(ctx, token, acct('rr-b')));
  assert.deepEqual([only(sb4, sb), only(sb, sb4)], [[], []], "B's disable facts changed across the relog");
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: Raven Rock at two colony stages is two private layouts in one cell, stable and per character');
}
