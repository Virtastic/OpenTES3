// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1598: KILLING SJORING HARD-HEART GIVES TWO FIGHTERS GUILD RANKS, AND NOTHING IS FLAGGED.
// OT3-1063 finding 190 (OT3-1680; docs/sp-with-friends/190-guildmaster-kill-rank-flagged.md).
// sjoringScript (Morrowind.esm): OnDeath, GetPCRank "Fighters Guild" >= 7 -> PCRaiseRank twice, no
// dialogue and no journal. Before the fix the +2 FactionUpdate was `quest.faction_implausible`
// (multi_step, no_cause), an account anomaly and a nameplate title capped at the old rank.
//
// What it proves, one player, sim peer in Vivec, Guild of Fighters:
//   SETUP (seam): faction:fighters guild:8 (the hook is 1-based: PC rank 7, the script's filter).
//     The seam itself may be flagged; only lines after it count (the faction log budget is 10 s,
//     so the scenario waits 12 s before the kill).
//   KILL: A kills Sjoring Hard-Heart by A's own blows through the peer (hitn:, killUntil).
//   VERDICT: A's rank (factions mirror) rises by exactly 2, and the server logged no
//     quest.faction_implausible naming A for the Fighters Guild after the seam.
// THE HOOKS: faction: (seam), hitn: (killUntil), toughen (the hall's members may join in).
// RETAIL DATA + the managed sim peer, TEST_HOOKS engine. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, BOOT, killUntil, srvEvents } from './_phase.mjs';
import { factionOf, toughen } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
export const START = 'Vivec, Guild of Fighters';
export const MASTER = 'sjoring hard-heart';
export const SCRIPT = 'sjoringscript';
export const FACTION = 'fighters guild';
export const SEAM_RANK = 8; // the faction: hook's rank, 1-based: PC rank 7
export const LOG_BUDGET_MS = 12_000;

/** The factions mirror holds "<rank>|<reputation>|<expelled>" (quests.lua factionFingerprint). */
const rankOf = (f) => Number(String(f ?? '').split('|')[0] || NaN);
/** Verdict: null when the kill gave exactly two ranks, else why not. */
export function twoRanks(before, after) {
  if (!Number.isFinite(before) || !Number.isFinite(after)) return `no rank (before ${before}, after ${after})`;
  return after - before === 2 ? null : `the kill moved the rank ${before} -> ${after} (want +2)`;
}
/** The faction_implausible lines naming `name` for the Fighters Guild. */
export function factionFlags(events, name) {
  return events.filter((e) => e.player === name && String(e.faction ?? '').toLowerCase() === FACTION);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(START)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('fgkill', '', { ...BOOT, startCell: START });
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, 'A is settled');
  await a.dismissTour(3_000).catch(() => {});
  await toughen(ctx, a, 3);

  await a.cmd(`faction:${FACTION}:${SEAM_RANK}`);
  await a.waitFor(`(function(){var f=JSON.parse(window.omw.state.factions||"{}");for(var k in f)if(k.toLowerCase()==="${FACTION}")return Number(String(f[k]).split("|")[0])===${SEAM_RANK};return false;})()`,
    30_000, 'the seam set the Fighters Guild rank');
  const before = rankOf(await factionOf(a, FACTION));
  await ctx.sleep(LOG_BUDGET_MS);
  const flags0 = factionFlags(srvEvents(ctx, 'quest.faction_implausible', 1e9), a.name).length;
  ctx.log(`A is Fighters Guild rank ${before} (seam lines: ${flags0})`);

  const k = await killUntil(ctx, a, MASTER, { dmg: 60, every: 1_500, budgetMs: 180_000 });
  assert.ok(k.n >= 0 && k.how !== 'striker left', `A did not kill ${MASTER}: ${k.why ?? k.how}`);
  const until = Date.now() + 30_000;
  let after = before;
  while (Date.now() < until && after < before + 2) { await ctx.sleep(1_000); after = rankOf(await factionOf(a, FACTION)); }
  assert.equal(twoRanks(before, after), null, twoRanks(before, after) ?? '');
  await ctx.sleep(3_000);
  const flags = factionFlags(srvEvents(ctx, 'quest.faction_implausible', 1e9), a.name).slice(flags0);
  assert.equal(flags.length, 0, `the guild master's two ranks were flagged (finding 190): ${JSON.stringify(flags)}`);
  assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  ctx.log(`PASS: Sjoring's death raised A ${before} -> ${after}, no faction_implausible`);
}
