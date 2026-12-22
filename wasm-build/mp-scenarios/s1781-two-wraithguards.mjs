// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1781: A FRIEND'S WRAITHGUARD DOES NOT UNDO MINE (finding 533). Both players stand in Arrille's
// Tradehouse, so nothing else can hurt them.
//   1. A puts on Wraithguard and B sees A wearing it.
//   2. B gets Sunder, Keening and Wraithguard in that order (the order s446 used when it failed),
//      puts on Wraithguard and draws Sunder. For 10 s B loses no health. Before the fix A's
//      Wraithguard, on B's engine, set wraithguardEquipped to 0 before Sunder's script read it,
//      and Sunder took 50-125 health a second.
//   3. The control: B takes Wraithguard off. Sunder now hurts B (or kills them), as in the retail
//      game, so step 2 was not just a script that never ran.
// Each equip: also grants one more copy, so B holds two Sunders; items with a script never stack
// and the hook wears the first.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: B's puppet of A is dressed 5 s after A dresses; the
// loss of step 3 reaches B's bars (or the death) within 20 s.
// RETAIL DATA + managed peer + an engine baked with TEST_HOOKS=1. Client C++: needs an engine
// rebake. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, barsOf, hasExpr } from './_journey.mjs';
import { closeWindows } from './_dayone.mjs';
import { GUARD, PREP_CELL } from './_heart.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

const worn = (id) => `(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(id)}) >= 0`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const boot = { ...BOOT, startCell: PREP_CELL };
  const a = await ctx.launchClient('wg-a', '', boot);
  const b = await ctx.launchClient('wg-b', '', boot);
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await closeWindows(ctx, c).catch(() => {});
  }

  // --- 1. A wears Wraithguard, on B's screen too.
  await a.cmd('equip:wraithguard:6');
  await a.waitFor(worn('wraithguard'), 15_000, 'A: Wraithguard worn');
  await a.waitFor(hasExpr('globalVars', GUARD, 1), STEP, `A: ${GUARD} is 1`);
  await ctx.sleep(5_000);

  // --- 2. B, beside A, with Wraithguard and Sunder.
  await b.cmd('give:sunder');
  await b.cmd('give:keening');
  await b.cmd('equip:wraithguard:6');
  await b.waitFor(worn('wraithguard'), 15_000, 'B: Wraithguard worn');
  await b.waitFor(hasExpr('globalVars', GUARD, 1), STEP, `B: ${GUARD} is 1`);
  await ctx.sleep(1_000);
  const before = await barsOf(b);
  assert.ok(before && before.c > 0, `B has no health bar before Sunder (${JSON.stringify(before)})`);
  await b.cmd('equip:sunder:16');
  await b.waitFor(worn('sunder'), 15_000, 'B: Sunder in hand');
  let low = before.c;
  for (let i = 0; i < 20; i++) {
    await ctx.sleep(500);
    low = Math.min(low, (await barsOf(b))?.c ?? low);
  }
  assert.ok(low >= before.c - 1,
    `B wears Wraithguard and Sunder still took ${Math.round(before.c - low)} of ${Math.round(before.c)} health beside A, who wears one too (finding 533)`);
  ctx.log(`ok: 10 s with Sunder and Wraithguard beside a friend with Wraithguard: B's health ${Math.round(low)} of ${Math.round(before.c)}`);

  // --- 3. The control: without Wraithguard Sunder hurts.
  await b.cmd('unequip:6');
  await b.waitFor(`!(${worn('wraithguard')})`, 15_000, 'B: Wraithguard off');
  let hurt = false;
  for (let i = 0; i < 40 && !hurt; i++) {
    await ctx.sleep(500);
    const now = await barsOf(b);
    hurt = (now !== null && now.c < before.c - 20) || ctx.serverLogTail(1e9).includes('"event":"player.death"');
  }
  assert.ok(hurt, "Sunder without Wraithguard did not hurt B in 20 s: ouch_sunder never ran, so step 2 proves nothing");
  ctx.log('PASS: a friend\'s Wraithguard does not undo mine, and Sunder still hurts who wears none');
}
