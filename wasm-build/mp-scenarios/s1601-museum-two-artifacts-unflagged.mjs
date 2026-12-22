// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1601: SELLING TWO ARTIFACTS TO THE MOURNHOLD MUSEUM WITHIN A MINUTE: NO GOLD FLAG, NOTHING HELD.
// OT3-1063 finding 193 (OT3-1686; docs/sp-with-friends/193-museum-artifact-gold.md). Torasa Aram's
// sale results (Tribunal.esm) are `player->RemoveItem "<artifact>" 1` + `player->AddItem "gold_001"
// 30000`. Before the fix each sale was `state.implausible_gain inventory_gold` and the second in
// the minute passed the 40,000 gold bucket: `state.inventory_held` and a tell.
//
// What it proves, one player, sim peer in Mournhold, Museum of Artifacts:
//   SETUP (seam): give: Goldbrand and Chrysamere (the artifacts A would have found).
//   SALES: the two result lines of each sale run on Torasa Aram (mwscript:, the dialogue result's
//     own lines; the server credit only needs the declared fall of a listed item), 20 s apart.
//   VERDICT: A's gold rises by 60,000, A no longer holds either artifact, and the server logs no
//     inventory_gold implausible_gain and no state.inventory_held for A after the setup.
// The dialogue-sales table is a server + peer table (tier2 rebuild with finding 193's tables).
// RETAIL DATA (Tribunal) + the managed sim peer, TEST_HOOKS engine. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, BOOT, srvEvents } from './_phase.mjs';
import { GOLD, countOf, countUntil, give } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;
export const START = 'Mournhold, Museum of Artifacts';
export const CURATOR = 'torasa aram';
export const SALES = [['katana_goldbrand_unique', 30_000], ['claymore_chrysamere_unique', 30_000]];

/** The gold flags naming `name`: inventory_gold gains and held inventory. */
export function goldFlags(gains, held, name) {
  return [...gains.filter((e) => e.player === name && e.kind === 'inventory_gold'), ...held.filter((e) => e.from === name)];
}
export const saleLines = (item, gold) => [`player->RemoveItem "${item}" 1`, `player->AddItem "${GOLD}" ${gold}`];

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(START)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('museum', '', { ...BOOT, startCell: START });
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, 'A is settled');
  await a.dismissTour(3_000).catch(() => {});
  for (const [item] of SALES) await give(ctx, a, item, 1);
  await ctx.sleep(5_000);
  const gold0 = await countOf(a, GOLD);
  const n0 = goldFlags(srvEvents(ctx, 'state.implausible_gain', 1e9), srvEvents(ctx, 'state.inventory_held', 1e9), a.name).length;

  let want = gold0;
  for (const [item, gold] of SALES) {
    for (const line of saleLines(item, gold)) await a.cmd(`mwscript:${CURATOR}:${line}`);
    want += gold;
    const got = await countUntil(ctx, a, GOLD, (x) => x >= want, 20_000);
    assert.equal(got, want, `the sale of ${item} paid ${got - (want - gold)} (want ${gold})`);
    assert.equal(await countOf(a, item), 0, `A still holds ${item} after the sale`);
    ctx.log(`sold ${item} for ${gold}`);
    await ctx.sleep(20_000);
  }
  const flags = goldFlags(srvEvents(ctx, 'state.implausible_gain', 1e9), srvEvents(ctx, 'state.inventory_held', 1e9), a.name).slice(n0);
  assert.equal(flags.length, 0, `the museum sales were flagged or held (finding 193): ${JSON.stringify(flags)}`);
  assert.equal(await countOf(a, GOLD), want, 'the gold stayed (nothing held back)');
  assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  ctx.log(`PASS: two artifacts sold within a minute, ${want - gold0} gold, nothing flagged or held`);
}
