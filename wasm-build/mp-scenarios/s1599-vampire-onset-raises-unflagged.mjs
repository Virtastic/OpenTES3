// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1599: BECOMING A VAMPIRE RAISES STATS BY 20-30, AND NOTHING IS FLAGGED. OT3-1063 finding 191
// (OT3-1681; docs/sp-with-friends/191-vampire-onset-stat-raise.md). The clan onset script
// (Vampire_Aundae_PC, Morrowind.esm) adds the abilities "Vampire Attributes" (Fortify Strength,
// Willpower, Speed) and "Vampire Skills"; an ability's Fortify is BASE in OpenMW, so the client
// declares raises past the 15-point signal. Before the fix each was `state.implausible_gain
// stat_raise` (plus attr_no_level): eleven anomalies per honest new vampire.
//
// What it proves, one player, sim peer in Arrille's Tradehouse (indoors: no sun damage):
//   ONSET: mwscript:arrille:StartScript Vampire_Aundae_PC (what three days of Porphyric
//     Hemophilia end in; the script's own AddSpell lines run on A's client).
//   VERDICT: A's base Strength rises by more than 15 (the ability landed), and the server logs
//     no state.implausible_gain stat_raise / attr_no_level for A after the onset.
// THE HOOKS: mwscript: (the onset script, a seam for the disease's three days), attrof:.
// RETAIL DATA + the managed sim peer, TEST_HOOKS engine. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, BOOT, srvEvents } from './_phase.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;
export const START = "Seyda Neen, Arrille's Tradehouse";
export const NPC = 'arrille';
export const ONSET = 'vampire_aundae_pc';
export const SIGNAL = 15; // STAT_IMPLAUSIBLE_STEP
export const KINDS = ['stat_raise', 'attr_no_level'];

/** The implausible_gain lines naming `name` with a stat kind. */
export function statFlags(events, name) {
  return events.filter((e) => e.player === name && KINDS.includes(e.kind));
}
/** Verdict on the base Strength: null when the onset raised it past the signal. */
export function onsetLanded(before, after) {
  if (!Number.isFinite(before) || !Number.isFinite(after)) return `no Strength (before ${before}, after ${after})`;
  return after - before > SIGNAL ? null : `Strength ${before} -> ${after}: the onset's ability did not land`;
}

async function attrOf(c, id) {
  await c.eval("if (window.omw.state) window.omw.state.attrOf = ''; 1");
  await c.cmd(`attrof:${id}`);
  await c.waitFor('/^-?[0-9.]+\\//.test(String(window.omw.state.attrOf||""))', 10_000, `${c.name}: attrof ${id}`);
  return Number(String(await c.eval('window.omw.state.attrOf')).split('/')[0]);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(START)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('vamponset', '', { ...BOOT, startCell: START });
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, 'A is settled');
  await a.dismissTour(3_000).catch(() => {});
  await ctx.sleep(3_000);
  const before = await attrOf(a, 'strength');
  const flags0 = statFlags(srvEvents(ctx, 'state.implausible_gain', 1e9), a.name).length;

  await a.cmd(`mwscript:${NPC}:StartScript Vampire_Aundae_PC`);
  const until = Date.now() + 20_000;
  let after = before;
  while (Date.now() < until && after - before <= SIGNAL) { await ctx.sleep(1_000); after = await attrOf(a, 'strength'); }
  assert.equal(onsetLanded(before, after), null, onsetLanded(before, after) ?? '');
  await ctx.sleep(15_000); // past ABILITY_RAISE_MS (10 s): anything still held would be noted now
  await a.cmd('attrof:luck'); // one more state event to judge the held raises on
  await ctx.sleep(3_000);
  const flags = statFlags(srvEvents(ctx, 'state.implausible_gain', 1e9), a.name).slice(flags0);
  assert.equal(flags.length, 0, `the vampire onset was flagged (finding 191): ${JSON.stringify(flags)}`);
  assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  ctx.log(`PASS: the onset raised Strength ${before} -> ${after}, no stat_raise`);
}
