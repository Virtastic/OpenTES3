// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-275: HOW MANY PHASE KEYS DOES A POPULATION MAKE? A test helper, not a test.
//
// Model (stated, and pessimistic on purpose):
//   - the quest-relevant refs per cell come from the scanner's phase-refs.json (cell -> refKey ->
//     {id, ops, stages}); each (quest, stage) a ref lists is a step that changes it. A ref with
//     no stage (script/global driven: the Raven Rock colony, the strongholds) is stepped by its
//     script's code sites from phase-ref-effects.json `unattributed`, one pseudo-quest per
//     script, sites in order;
//   - every player is at an INDEPENDENT random point of every quest: not started with
//     probability `pNotStarted`, else uniformly at one of the quest's listed stages (real
//     players are correlated -- most do the main quest in order -- so this over-counts);
//   - a ref's fact is decided by the passed stages that list it: an overlay op (disable / kill /
//     delete -> disabled|dead, enable / resurrect -> enabled) if any passed stage carries one
//     (the latest wins), else a non-overlay fact (move -> moved in the same cell, lock / unlock ->
//     lock, additem / removeitem -> invDelta, one distinct value per stage), AI-only ops -> none.
//     Which op belongs to which stage comes from phase-ref-effects.json when it names the ref's
//     record id; otherwise all the ref's ops are taken to apply from its first passed stage;
//   - keys are the real ones (facts.ts peerKeyOf / phaseKeyOf). A player sees only their own
//     cell (interiors, or exteriors spaced out of each other's range).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { peerKeyOf, phaseKeyOf, type CellFacts, type Fact } from '../src/phase/facts';
import { cellsVisible } from '../src/core/movement';

type RefRow = { id?: string; ops?: string[]; stages?: string[] };
export type RefTable = Record<string, Record<string, RefRow>>;
type Effect = { op: string; target?: string; source?: string; site?: string };
type Effects = { stages?: Record<string, Effect[]>; unattributed?: Record<string, Effect> | Effect[] };

const OVERLAY_OPS = new Set(['disable', 'kill', 'delete', 'enable', 'resurrect']);

/** Per cell: per ref, the ordered (stage, ops) steps that change it. */
interface Step { quest: string; idx: number; stage: string; ops: string[] }
export interface SimModel { cells: Map<string, Map<string, Step[]>>; quests: Map<string, string[]> }

export function loadTables(dir: string): { refs: RefTable; effects: Effects } | undefined {
  try {
    return {
      refs: JSON.parse(readFileSync(join(dir, 'phase-refs.json'), 'utf8')) as RefTable,
      effects: JSON.parse(readFileSync(join(dir, 'phase-ref-effects.json'), 'utf8')) as Effects,
    };
  } catch { return undefined; }
}

export function buildModel(refs: RefTable, effects: Effects = {}): SimModel {
  const quests = new Map<string, Set<number>>();
  for (const cell of Object.values(refs)) for (const r of Object.values(cell)) {
    for (const s of r.stages ?? []) {
      const [q, v] = s.split(':');
      if (!quests.has(q!)) quests.set(q!, new Set());
      quests.get(q!)!.add(Number(v));
    }
  }
  const order = new Map<string, string[]>();
  for (const [q, vs] of quests) order.set(q, [...vs].sort((a, b) => a - b).map((v) => `${q}:${v}`));
  // Refs no quest stage names (about half: the Raven Rock colony, the strongholds, ...) are
  // driven by a script's own state (a global). Each script is modelled as one more "quest"
  // whose stages are its code sites (in order) that touch refs: a construction script fires
  // site after site as it progresses.
  const un = Array.isArray(effects.unattributed) ? effects.unattributed : Object.values(effects.unattributed ?? {});
  const byTarget = new Map<string, Effect[]>();
  const sites = new Map<string, Set<string>>();
  for (const e of un) {
    if (!e.target || !e.source || !e.site) continue;
    const t = e.target.toLowerCase();
    if (!byTarget.has(t)) byTarget.set(t, []);
    byTarget.get(t)!.push(e);
    if (!sites.has(e.source)) sites.set(e.source, new Set());
    sites.get(e.source)!.add(e.site);
  }
  for (const [src, ss] of sites) order.set(`g:${src}`, [...ss].sort());
  const cells = new Map<string, Map<string, Step[]>>();
  for (const [cell, rows] of Object.entries(refs)) {
    const m = new Map<string, Step[]>();
    for (const [refKey, r] of Object.entries(rows)) {
      const steps: Step[] = [];
      for (const s of r.stages ?? []) {
        const q = s.split(':')[0]!;
        const byId = (effects.stages?.[s] ?? []).filter((e) => r.id && e.target?.toLowerCase() === r.id.toLowerCase()).map((e) => e.op);
        steps.push({ quest: q, idx: order.get(q)!.indexOf(s), stage: s, ops: byId.length ? byId : (r.ops ?? []) });
      }
      if (!steps.length && r.id) {
        for (const e of byTarget.get(r.id.toLowerCase()) ?? []) {
          const q = `g:${e.source}`;
          steps.push({ quest: q, idx: order.get(q)!.indexOf(e.site!), stage: e.site!, ops: [e.op] });
        }
      }
      if (steps.length) m.set(refKey, steps);
    }
    if (m.size) cells.set(cell, m);
  }
  return { cells, quests: order };
}

/** mulberry32: a seeded PRNG so the numbers a test asserts are reproducible. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One player's progress: quest -> index of the furthest stage reached (-1 = not started). */
/** `correlated`: one scalar per player instead of one per quest/script, the same fraction of
 *  every storyline (a colony's ~20 scripts all follow its quest; an independent draw per
 *  script makes every Raven Rock visitor unique, which no real population does). */
export function randomProgress(model: SimModel, rand: () => number, pNotStarted: number, correlated = false): Map<string, number> {
  const p = new Map<string, number>();
  const started = rand() >= pNotStarted;
  const t = rand();
  for (const [q, stages] of model.quests) {
    if (correlated) p.set(q, started ? Math.min(stages.length - 1, Math.floor(t * stages.length)) : -1);
    else p.set(q, rand() < pNotStarted ? -1 : Math.floor(rand() * stages.length));
  }
  return p;
}

function factFor(cell: string, steps: Step[], progress: Map<string, number>): Fact | undefined {
  const passed = steps.filter((s) => (progress.get(s.quest) ?? -1) >= s.idx).sort((a, b) => a.stage < b.stage ? -1 : a.stage > b.stage ? 1 : 0);
  if (!passed.length) return undefined;
  for (let i = passed.length - 1; i >= 0; i--) {
    const ops = passed[i]!.ops;
    const o = [...ops].reverse().find((x) => OVERLAY_OPS.has(x));
    if (o === 'kill') return { t: 'dead' };
    if (o === 'disable' || o === 'delete') return { t: 'disabled' };
    if (o === 'enable' || o === 'resurrect') return { t: 'enabled' };
  }
  const last = passed[passed.length - 1]!;
  if (last.ops.includes('move')) return { t: 'moved', cell, pos: [last.idx, 0, 0], rot: [0, 0, 0] };
  if (last.ops.includes('lock') || last.ops.includes('unlock')) return { t: 'lock', level: last.ops.includes('lock') ? 50 + last.idx : 0 };
  if (last.ops.includes('additem') || last.ops.includes('removeitem')) return { t: 'invDelta', items: { [last.stage]: 1 } };
  return undefined;
}

export function cellFacts(model: SimModel, cell: string, progress: Map<string, number>): CellFacts | undefined {
  const rows = model.cells.get(cell);
  if (!rows) return undefined;
  let out: CellFacts | undefined;
  for (const [refKey, steps] of rows) {
    const f = factFor(cell, steps, progress);
    if (f) (out ??= {})[refKey] = f;
  }
  return out;
}

/** OT3-209's shape: the `n` exterior cells with the most overlay-relevant refs, pairwise out of
 *  each other's view (so one player never demands two of them). */
export function phasedExteriors(model: SimModel, n: number): string[] {
  const ranked = [...model.cells].filter(([c]) => /^-?\d+,-?\d+$/.test(c))
    .map(([c, rows]) => [c, [...rows.values()].filter((st) => st.some((s) => s.ops.some((o) => OVERLAY_OPS.has(o)))).length] as const)
    .filter(([, k]) => k >= 2)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const out: string[] = [];
  for (const [c] of ranked) {
    if (out.length >= n) break;
    if (out.some((o) => cellsVisible(o, c))) continue;
    out.push(c);
  }
  return out;
}

export interface SimResult {
  players: number;
  cells: number;
  /** Distinct non-base PEER keys: the most in one cell, and summed over the region (one peer). */
  peerMaxPerCell: number;
  peerRegion: number;
  /** The same with VIEWER keys (all facts): what keying the peer by every fact would cost. */
  viewerMaxPerCell: number;
  viewerRegion: number;
  /** Players with a non-base peer key in their cell. */
  phasedPlayers: number;
}

/** `players` players, player i in placement(i); every key they hold for their cell counts. */
export function simulate(model: SimModel, players: number, placement: (i: number, rand: () => number) => string,
  opts: { seed: number; pNotStarted: number; correlated?: boolean }): SimResult {
  const rand = rng(opts.seed);
  const peer = new Map<string, Set<string>>();
  const viewer = new Map<string, Set<string>>();
  let phasedPlayers = 0;
  const used = new Set<string>();
  for (let i = 0; i < players; i++) {
    const cell = placement(i, rand);
    used.add(cell);
    const f = cellFacts(model, cell, randomProgress(model, rand, opts.pNotStarted, opts.correlated));
    const pk = peerKeyOf(f, cell);
    const vk = phaseKeyOf(f);
    if (pk) { phasedPlayers++; if (!peer.has(cell)) peer.set(cell, new Set()); peer.get(cell)!.add(pk); }
    if (vk) { if (!viewer.has(cell)) viewer.set(cell, new Set()); viewer.get(cell)!.add(vk); }
  }
  const max = (m: Map<string, Set<string>>) => Math.max(0, ...[...m.values()].map((s) => s.size));
  const sum = (m: Map<string, Set<string>>) => [...m.values()].reduce((a, s) => a + s.size, 0);
  return { players, cells: used.size, peerMaxPerCell: max(peer), peerRegion: sum(peer), viewerMaxPerCell: max(viewer), viewerRegion: sum(viewer), phasedPlayers };
}
