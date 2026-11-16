// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-525: what the 2 s pass's PvpPairs push costs with N players over a gate-08 grid (no sockets):
// the full rebuild it was (PvpPairsTable.full, every in-view pair asked) against the kept table
// (PvpPairsTable.sync: only players whose inputs changed, plus 1/30 of the victims reconciled).
// The real pvp builtin, PvpConsent and BusyFlags answer; `--churn` is the share of players whose
// inputs change between two passes (busy windows, levels, unseen cell changes).
//   ../ci/capped.sh 4 -- npx tsx bots/pvppass-bench.ts --players 500 --passes 60 --churn 0.05
import { performance } from 'node:perf_hooks';
import { PvpPairsTable, pvpRule, PVP_POLICY_EVENT } from '../src/core/pvp-pairs';
import { PvpConsent } from '../src/core/pvp-consent';
import { BusyFlags } from '../src/core/busy';
import { cellsVisible } from '../src/core/movement';
import { pvp } from '../src/plugins/builtin/pvp';
import type { Player } from '../src/core/players';
import type { PluginApi } from '../src/plugins/api';
import type { Config } from '../src/config';

function arg(name: string, dflt: number): number {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? Number(process.argv[i + 1]) : dflt;
}
const N = arg('players', 500), PASSES = arg('passes', 60), CHURN = arg('churn', 0.05), COLS = 10, ROWS = 5;
process.env['LOG_LEVEL'] ??= 'error';

let seed = 5;
const rnd = (n: number) => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
const cells: string[] = [];
for (let x = 0; x < COLS; x++) for (let y = 0; y < ROWS; y++) cells.push(`${x},${y}`);
let now = 1_000_000;
const ps: Player[] = [];
const level = new Map<number, number>();
for (let i = 1; i <= N; i++) { ps.push({ id: i, name: `B${i}`, cellKey: cells[i % cells.length], inWorld: true } as unknown as Player); level.set(i, 1 + rnd(20)); }
const byId = (id: number) => ps[id - 1];
const consent = new PvpConsent({ findByName: () => undefined, byId, tell: () => {}, now: () => now });
for (const p of ps) { if (rnd(5)) continue; const at = p.cellKey; p.cellKey = 'Balmora, Temple'; consent.handleEvent(p, 'PvpFlag', new Map([['state', 'on']]) as never); p.cellKey = at; }
const busy = new BusyFlags({ now: () => now, notify: () => {} });
const rules = { pvp: true, duels: true, pvpZone: 'wilderness', safeCells: [] as string[] };
const api = {
  config: { rules } as unknown as Config, log: () => {},
  pvpConsent: (a: number, v: number) => consent.consent(a, v),
  cellOfPlayer: (id: number) => byId(id)?.cellKey,
  levelOfPlayer: (id: number) => level.get(id) ?? 1,
  partyIdOf: () => undefined,
} as unknown as PluginApi;
const rule = pvpRule({
  hit: (a, v) => pvp.onPlayerHit!(api, { id: a, name: `B${a}`, rank: 0 }, v, PVP_POLICY_EVENT) !== false,
  untouchable: () => false,
  shielded: (id) => busy.pvpShielded(id),
  cellOf: (id) => api.cellOfPlayer!(id), levelOf: (id) => api.levelOfPlayer!(id), partyOf: (id) => api.partyIdOf!(id),
  consentKey: (id) => consent.stateKey(id),
  rules: () => [rules.pvp, rules.duels, rules.pvpZone, rules.safeCells],
});
// The server's nearOf: the interest index's 3x3 (here a bucket map, like interest.ts near()).
const bucket = new Map<string, number[]>();
const rebucket = () => { bucket.clear(); for (const p of ps) { let l = bucket.get(p.cellKey!); if (!l) bucket.set(p.cellKey!, (l = [])); l.push(p.id); } };
rebucket();
const near = (id: number): number[] => {
  const ck = byId(id)!.cellKey!, out: number[] = [];
  for (const [k, l] of bucket) if (cellsVisible(k, ck)) out.push(...l);
  return out;
};
const ids = ps.map((p) => p.id);
const churn = () => {
  const k = Math.round(N * CHURN);
  for (let i = 0; i < k; i++) {
    const p = ps[rnd(N)]!;
    const r = rnd(3);
    if (r === 0) busy.set(p, rnd(2) === 0);
    else if (r === 1) level.set(p.id, 1 + rnd(20));
    else p.cellKey = cells[rnd(cells.length)];
  }
  rebucket();
};
const run = (label: string, pass: (t: PvpPairsTable) => void): number => {
  const t = new PvpPairsTable();
  t.full(ids, rule.allow, near, rule.sigOf, rule.global());
  seed = 9; now = 1_000_000;
  let ms = 0, asked = 0;
  for (let i = 0; i < PASSES; i++) {
    churn();
    now += 2_000;
    const a0 = t.asked, t0 = performance.now();
    pass(t);
    ms += performance.now() - t0; asked += t.asked - a0;
  }
  console.log(`${label}: ${(ms / PASSES).toFixed(2)} ms per pass, ${Math.round(asked / PASSES)} plugin calls per pass`);
  return ms / PASSES;
};
const full = run('full rebuild (before)', (t) => t.full(ids, rule.allow, near));
const inc = run(`sync, churn ${CHURN} + 1/30 reconcile (after)`, (t) => t.sync(ids, rule.allow, near, rule.sigOf, rule.global(), 30));
console.log(`players ${N} over ${cells.length} cells: ${full.toFixed(2)} -> ${inc.toFixed(2)} ms per 2 s pass (x${(full / inc).toFixed(1)})`);
