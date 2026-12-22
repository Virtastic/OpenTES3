// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1600: DRINKING FROM THE BITTERCUP RAISES THE BEST ATTRIBUTE BY 20, AND NOTHING IS FLAGGED.
// OT3-1063 finding 192 (OT3-1682; docs/sp-with-friends/192-bittercup-stat-raise.md). The
// bittercup script (on artifact_bittercup_01, Ald Redaynia, Tower) asks by MessageBox; button 0
// drinks: Player->Mod<best>, 20 and Mod<worst>, -20. The +20 is one step over the 15-point signal:
// before the fix one `state.implausible_gain stat_raise`.
//
// What it proves, one player (toughened in Seyda Neen, then through the tower's door):
//   DRINK: activate:artifact_bittercup_01 (the engine's own activation: the server sees the
//     ObjectActivated of that ref), then bot:msgbox:0 ("Drink from the Bitter Cup").
//   VERDICT: some base attribute rises by exactly 20, and the server logs no
//     state.implausible_gain stat_raise and no state.progress_implausible attr_no_level for A after
//     the drink. A raise with no cause is noted late (held 10 s and judged on the next state event or
//     at logout; the attribute after 30 s), so A waits and logs out before the log is read.
// THE HOOKS: activate:, bot:msgbox:, attrof:. The stat-raise-refs table is a peer table (tier2
// rebuild with finding 192's tables). RETAIL DATA + the managed sim peer, TEST_HOOKS engine.
// Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, BOOT, srvEvents } from './_phase.mjs';
import { bot } from './_dialogue.mjs';
import { toughen } from './_journey.mjs';
import { snapTo, throughDoor } from './_dayone.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;
export const START = 'Ald Redaynia, Tower';
// The step in front of the tower's one outside door (cell -4,21; the ground there is at 2316).
export const DOORSTEP = { x: -30600, y: 179200, z: 2330 };
export const CUP = 'artifact_bittercup_01';
export const RAISE = 20;
export const ATTRS = ['strength', 'intelligence', 'willpower', 'agility', 'speed', 'endurance', 'personality', 'luck'];
export const KINDS = ['stat_raise', 'attr_no_level'];

export function statFlags(events, name) {
  return events.filter((e) => e.player === name && KINDS.includes(e.kind));
}
/** Verdict: null when exactly one attribute rose by RAISE, else why not. */
export function drank(before, after) {
  const up = ATTRS.filter((k) => (after[k] ?? 0) - (before[k] ?? 0) === RAISE);
  return up.length === 1 ? null : `want one attribute +${RAISE}: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`;
}

/** Both signals since `since` (ISO): stat_raise is a state.implausible_gain, attr_no_level a state.progress_implausible. */
const flagsSince = (ctx, name, since) => statFlags([...srvEvents(ctx, 'state.implausible_gain', 1e9), ...srvEvents(ctx, 'state.progress_implausible', 1e9)], name)
  .filter((e) => String(e.ts) >= since);

async function attrOf(c, id) {
  await c.eval("if (window.omw.state) window.omw.state.attrOf = ''; 1");
  await c.cmd(`attrof:${id}`);
  await c.waitFor('/^-?[0-9.]+\\//.test(String(window.omw.state.attrOf||""))', 10_000, `${c.name}: attrof ${id}`);
  return Number(String(await c.eval('window.omw.state.attrOf')).split('/')[0]);
}
async function attrs(c) { const o = {}; for (const k of ATTRS) o[k] = await attrOf(c, k); return o; }

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(START)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('bittercup', '', BOOT);
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, 'A is settled');
  await a.dismissTour(3_000).catch(() => {});
  // A level 20 War-Wizard and a levelled skeleton stand within 400 u of the tower's entrance, two archers at the
  // door outside: 40 health is dead before the cup is asked for. Health only: no attribute is touched.
  await toughen(ctx, a, 4);
  await snapTo(ctx, a, DOORSTEP, { cell: '-4,21', what: 'the door of the tower', timeoutMs: 120_000 });
  await throughDoor(ctx, a, /^ald redaynia, tower$/i, START, 120_000);
  await ctx.sleep(3_000);
  const before = await attrs(a);
  const since = new Date().toISOString();

  await a.cmd(`activate:${CUP}`);
  const until = Date.now() + 15_000;
  let box = null;
  while (Date.now() < until) {
    box = await bot(a, 'msgbox', { allowFail: true, what: 'the Bitter Cup box' });
    if (box?.ok && box.msgbox && (box.msgboxButtons ?? []).length >= 2) break;
    await ctx.sleep(1_000);
  }
  assert.ok(box?.msgbox, `no Bitter Cup box after activate:${CUP}: ${JSON.stringify(box)}`);
  await bot(a, 'msgbox:0', { what: 'Drink from the Bitter Cup' });
  await ctx.sleep(5_000);
  const after = await attrs(a);
  assert.equal(drank(before, after), null, drank(before, after) ?? '');
  await ctx.sleep(33_000); // past ATTR_LEVEL_MS (30 s, swept every 2 s)
  const errs = a.luaErrors();
  a.close(); // the logout judges whatever is still held
  await ctx.sleep(8_000);
  const flags = flagsSince(ctx, a.name, since);
  assert.equal(flags.length, 0, `the Bittercup's +${RAISE} was flagged (finding 192): ${JSON.stringify(flags)}`);
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: the Bittercup raised one attribute by ${RAISE}, no stat_raise`);
}
