// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-379: ECONOMY OBSERVABILITY. How much gold exists, who holds it, how full the merchants'
// purses are, and whether gold leaves the world as fast as it enters.
//
// core/economy.ts counts gold as it MOVES (omwmp_gold_in/out_total by source). Nothing said how
// much there IS: a dupe that rode on a plausible source, or one done before the counters
// existed, was invisible. This is the stock side:
//
//   money supply      the gold in every saved character's inventory, summed
//   wealth spread     gold per character at p50 / p90 / p99 / max
//   merchant purses   per scope (shared = the container's one purse; character = each
//                     character's own view, [economy] merchantPurse): how many, how many are
//                     empty, their gold now and what it would be untouched (origin)
//   sink/source       gold out / gold in over the last hour, trades between players left out
//                     (they move gold, they do not make or destroy it)
//
// A SLICED JOB. Every character and every cell doc is read, but never in one go: tick() does
// ONE slice (SLICE_ROWS rows of one table) and returns, the server calls it every TICK_MS, and
// a finished pass waits PASS_EVERY_MS before the next. The numbers on /metrics are always those
// of the last COMPLETE pass, so a half-read world is never shown.
//
// WHAT IT READS. The saved rows (players.db, world.db), through its own read-only connections:
// the stores cache only who is online. So a figure is as old as the last flush of the doc
// (seconds for inventories, up to the 45 s sweep) plus the age of the pass
// (omwmp_econ_scan_age_seconds). Characters that are never saved (bots, the sim peer) are not
// in it. Gold lying in containers, stashes and on the ground is NOT counted: supply here means
// "in a character's pack".
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { log } from '../log';
import { metrics } from '../metrics';
import { GOLD_ID, goldFlowTotals } from './economy';

export const TICK_MS = 2_000;
export const SLICE_ROWS = 25;
export const PASS_EVERY_MS = 300_000;
export const FIRST_PASS_AFTER_MS = 30_000;
export const RATIO_WINDOW_MS = 3_600_000;
const SAMPLE_EVERY_MS = 60_000;
export const QUANTILES = [0.5, 0.9, 0.99, 1] as const;

export interface MerchantRow {
  /** The shared purse (undefined = untouched, i.e. `origin`). */
  gold?: number;
  origin: number;
  /** Each character's own purse of this merchant. */
  views: number[];
}

export interface EconSource {
  /** Up to `limit` saved characters after `afterKey`, in key order, with the gold they hold. */
  characters(afterKey: string, limit: number): { key: string; gold: number }[];
  /** The merchants of up to `limit` saved cells after `afterKey`, in key order. `lastKey`
   *  undefined = no cell left. */
  merchants(afterKey: string, limit: number): { lastKey?: string; rows: MerchantRow[] };
  close?(): void;
}

export interface PurseStats { purses: number; empty: number; gold: number; origin: number }

export interface EconSnapshot {
  at: number;
  characters: number;
  supply: number;
  /** quantile ("0.5", "0.9", "0.99", "1") -> gold per character. */
  quantiles: Record<string, number>;
  /** The richest characters, most gold first. */
  top: { key: string; gold: number }[];
  shared: PurseStats;
  character: PurseStats;
  /** The whole pass, and its slowest slice (each slice is one synchronous call). */
  ms: number;
  maxSliceMs: number;
}

/** Nearest-rank quantile of an ASCENDING list (empty = 0). */
export function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))]!;
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** The saved rows, read through connections of their own (opened on first use, read-only). */
export function sqliteEconSource(playersDb: string, worldDb: string): EconSource {
  const open = new Map<string, DatabaseSync>();
  const db = (path: string): DatabaseSync | undefined => {
    let d = open.get(path);
    if (d) return d;
    if (!existsSync(path)) return undefined;
    d = new DatabaseSync(path, { readOnly: true });
    d.exec('PRAGMA busy_timeout = 2000');
    open.set(path, d);
    return d;
  };
  return {
    characters(afterKey, limit) {
      const d = db(playersDb);
      if (!d) return [];
      const rows = d.prepare(`SELECT p.key AS key, (SELECT COALESCE(SUM(json_extract(j.value, '$.n')), 0)
          FROM json_each(p.doc, '$.inventory') j WHERE lower(json_extract(j.value, '$.id')) = ?) AS gold
        FROM players p WHERE p.key > ? ORDER BY p.key LIMIT ?`).all(GOLD_ID, afterKey, limit) as { key: string; gold: unknown }[];
      return rows.map((r) => ({ key: r.key, gold: Math.max(0, num(r.gold) ?? 0) }));
    },
    merchants(afterKey, limit) {
      const d = db(worldDb);
      if (!d) return { rows: [] };
      const keys = d.prepare('SELECT cellKey FROM cells WHERE cellKey > ? ORDER BY cellKey LIMIT ?').all(afterKey, limit) as { cellKey: string }[];
      const lastKey = keys[keys.length - 1]?.cellKey;
      if (lastKey === undefined) return { rows: [] };
      const found = d.prepare(`SELECT json_extract(j.value, '$.gold') AS gold, json_extract(j.value, '$.goldOrigin') AS origin,
          json_extract(j.value, '$.purses') AS purses
        FROM cells c, json_each(c.doc, '$.containers') j
        WHERE c.cellKey > ? AND c.cellKey <= ? AND (json_type(j.value, '$.goldOrigin') IS NOT NULL OR json_type(j.value, '$.gold') IS NOT NULL)`)
        .all(afterKey, lastKey) as { gold: unknown; origin: unknown; purses: unknown }[];
      const rows: MerchantRow[] = [];
      for (const r of found) {
        const gold = num(r.gold);
        const origin = num(r.origin) ?? gold;
        if (origin === undefined) continue;
        const views: number[] = [];
        if (typeof r.purses === 'string') {
          try {
            for (const v of Object.values(JSON.parse(r.purses) as Record<string, { gold?: unknown }>)) {
              const g = num(v?.gold);
              if (g !== undefined) views.push(g);
            }
          } catch { /* a purse map that is not JSON: no views */ }
        }
        rows.push({ ...(gold !== undefined ? { gold } : {}), origin, views });
      }
      return { lastKey, rows };
    },
    close() {
      for (const d of open.values()) { try { d.close(); } catch { /* already closed */ } }
      open.clear();
    },
  };
}

export interface EconStatsOpts {
  source: EconSource;
  now?: () => number;
  /** Lifetime gold into / out of player inventories, trades left out (economy.ts). */
  flows?: () => { in: number; out: number };
  sliceRows?: number;
  passEveryMs?: number;
  firstPassAfterMs?: number;
  ratioWindowMs?: number;
}

type Step = 'wait' | 'characters' | 'cells';

export class EconStats {
  private step: Step = 'wait';
  private nextPassAt: number;
  private after = '';
  private startedAt = 0;
  private workMs = 0;
  private maxSliceMs = 0;
  private gold: { key: string; gold: number }[] = [];
  private shared: PurseStats = { purses: 0, empty: 0, gold: 0, origin: 0 };
  private character: PurseStats = { purses: 0, empty: 0, gold: 0, origin: 0 };
  private last?: EconSnapshot;
  private samples: { at: number; in: number; out: number }[] = [];
  private readonly sliceRows: number;
  private readonly passEveryMs: number;
  private readonly ratioWindowMs: number;

  constructor(private readonly o: EconStatsOpts) {
    this.sliceRows = Math.max(1, o.sliceRows ?? SLICE_ROWS);
    this.passEveryMs = o.passEveryMs ?? PASS_EVERY_MS;
    this.ratioWindowMs = o.ratioWindowMs ?? RATIO_WINDOW_MS;
    this.nextPassAt = this.now() + (o.firstPassAfterMs ?? FIRST_PASS_AFTER_MS);
  }

  private now(): number { return this.o.now?.() ?? Date.now(); }

  /** The last complete pass (undefined until one finished). */
  snapshot(): EconSnapshot | undefined { return this.last; }

  /** Gold out / gold in over the ratio window (trades left out). undefined: no gold came in
   *  during the window, or there is no earlier sample to compare with yet. */
  sinkSourceRatio(): number | undefined {
    const first = this.samples[0];
    const flows = (this.o.flows ?? goldFlowTotals)();
    if (!first) return undefined;
    const dIn = flows.in - first.in;
    return dIn > 0 ? (flows.out - first.out) / dIn : undefined;
  }

  private sample(now: number): void {
    const lastAt = this.samples[this.samples.length - 1]?.at;
    if (lastAt !== undefined && now - lastAt < SAMPLE_EVERY_MS) return;
    const f = (this.o.flows ?? goldFlowTotals)();
    this.samples.push({ at: now, in: f.in, out: f.out });
    // Keep one sample at or before the window's start, so the ratio always spans the window.
    while (this.samples.length > 1 && this.samples[1]!.at <= now - this.ratioWindowMs) this.samples.shift();
  }

  /** One slice of work. Returns what it did (tests; the server ignores it). */
  tick(): 'idle' | 'characters' | 'cells' | 'done' | 'failed' {
    const now = this.now();
    this.sample(now);
    if (this.step === 'wait') {
      if (now < this.nextPassAt) return 'idle';
      this.step = 'characters';
      this.after = '';
      this.startedAt = now;
      this.workMs = this.maxSliceMs = 0;
      this.gold = [];
      this.shared = { purses: 0, empty: 0, gold: 0, origin: 0 };
      this.character = { purses: 0, empty: 0, gold: 0, origin: 0 };
    }
    const t0 = performance.now();
    try {
      if (this.step === 'characters') {
        const rows = this.o.source.characters(this.after, this.sliceRows);
        for (const r of rows) this.gold.push(r);
        this.took(t0);
        if (rows.length < this.sliceRows) { this.step = 'cells'; this.after = ''; } else this.after = rows[rows.length - 1]!.key;
        return 'characters';
      }
      const got = this.o.source.merchants(this.after, this.sliceRows);
      for (const m of got.rows) {
        const g = m.gold ?? m.origin;
        this.shared.purses++;
        this.shared.gold += g;
        this.shared.origin += m.origin;
        if (g <= 0 && m.origin > 0) this.shared.empty++;
        for (const v of m.views) {
          this.character.purses++;
          this.character.gold += v;
          this.character.origin += m.origin;
          if (v <= 0 && m.origin > 0) this.character.empty++;
        }
      }
      this.took(t0);
      if (got.lastKey !== undefined) { this.after = got.lastKey; return 'cells'; }
      this.publish(now);
      return 'done';
    } catch (err) {
      // A locked or damaged file must not take the tick loop down; the last good pass stays up.
      log('warn', 'econ.scan_failed', { step: this.step, after: this.after, error: String(err) });
      this.step = 'wait';
      this.nextPassAt = now + this.passEveryMs;
      return 'failed';
    }
  }

  private took(t0: number): void {
    const ms = performance.now() - t0;
    this.workMs += ms;
    if (ms > this.maxSliceMs) this.maxSliceMs = ms;
  }

  private publish(now: number): void {
    const sorted = this.gold.map((g) => g.gold).sort((a, b) => a - b);
    const top = [...this.gold].sort((a, b) => b.gold - a.gold || (a.key < b.key ? -1 : 1)).slice(0, 5);
    const prev = this.last;
    this.last = {
      at: now,
      characters: sorted.length,
      supply: sorted.reduce((a, b) => a + b, 0),
      quantiles: Object.fromEntries(QUANTILES.map((q) => [String(q), quantile(sorted, q)])),
      top,
      shared: this.shared,
      character: this.character,
      ms: Math.round(this.workMs * 10) / 10,
      maxSliceMs: Math.round(this.maxSliceMs * 10) / 10,
    };
    this.gold = [];
    this.step = 'wait';
    this.nextPassAt = now + this.passEveryMs;
    const s = this.last;
    log('info', 'econ.pass', {
      characters: s.characters, supply: s.supply, supplyDelta: prev ? s.supply - prev.supply : null,
      p50: s.quantiles['0.5'], p90: s.quantiles['0.9'], p99: s.quantiles['0.99'], max: s.quantiles['1'],
      top: s.top.filter((t) => t.gold > 0).map((t) => `${t.key}=${t.gold}`).join(' '),
      sharedPurses: s.shared.purses, sharedEmpty: s.shared.empty, sharedGold: s.shared.gold, sharedOrigin: s.shared.origin,
      charPurses: s.character.purses, charEmpty: s.character.empty, charGold: s.character.gold, charOrigin: s.character.origin,
      sinkSource: this.sinkSourceRatio() ?? null, ms: s.ms, maxSliceMs: s.maxSliceMs, tookMs: now - this.startedAt,
    });
  }

  /** Feeds the omwmp_econ_* gauges. Returns the unhooks (a closing server stops contributing). */
  hookMetrics(): (() => void)[] {
    const purse = (scope: 'shared' | 'character') => (s: EconSnapshot) => s[scope];
    return [
      metrics.econGoldSupply.addCollector(() => this.last?.supply ?? 0),
      metrics.econCharacters.addCollector(() => this.last?.characters ?? 0),
      metrics.econScanAge.addCollector(() => (this.last ? Math.round((this.now() - this.last.at) / 1000) : -1)),
      metrics.econSinkSource.addCollector(() => this.sinkSourceRatio() ?? -1),
      metrics.econGoldPerCharacter.addCollector(() => (this.last
        ? Object.entries(this.last.quantiles).map(([q, value]) => ({ labels: { quantile: q }, value })) : [])),
      metrics.econPurseGold.addCollector(() => (this.last ? (['shared', 'character'] as const).flatMap((scope) => {
        const p = purse(scope)(this.last!);
        return [{ labels: { scope, what: 'now' }, value: p.gold }, { labels: { scope, what: 'origin' }, value: p.origin }];
      }) : [])),
      metrics.econPurses.addCollector(() => (this.last ? (['shared', 'character'] as const).flatMap((scope) => {
        const p = purse(scope)(this.last!);
        return [{ labels: { scope, state: 'all' }, value: p.purses }, { labels: { scope, state: 'empty' }, value: p.empty }];
      }) : [])),
    ];
  }

  close(): void {
    this.o.source.close?.();
  }
}
