// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Masters: is every enabled plugin's master going to be loaded, and loaded EARLIER? A missing
// master aborts OpenMW at startup; a master loaded later is silently worse (the engine searches
// only earlier files and re-points the references at the plugin itself).

import type { ModDoc } from './model';

export interface MissingMaster { mod: string; plugin: string; master: string }

/**
 * Plugins (in enabled mods, switched on) whose masters are not in `baseContent` or among the
 * enabled mod plugins. Order is NOT considered here: this is the dashboard's save-time check.
 */
export function missingMasters(doc: ModDoc, baseContent: string[]): MissingMaster[] {
  const available = new Set(baseContent.map((f) => f.toLowerCase()));
  for (const m of doc.mods) {
    if (!m.enabled) continue;
    for (const p of m.plugins) if (p.enabled) available.add(p.file.toLowerCase());
  }
  const out: MissingMaster[] = [];
  for (const m of doc.mods) {
    if (!m.enabled) continue;
    for (const p of m.plugins) {
      if (!p.enabled) continue;
      for (const need of p.masters ?? []) {
        if (!available.has(need.toLowerCase())) out.push({ mod: m.slug, plugin: p.file, master: need });
      }
    }
  }
  return out;
}

/** One entry of a flat load order for checkMasters/fixOrder. `enabled` defaults to true. */
export interface OrderedPlugin { file: string; masters?: string[]; enabled?: boolean }

export interface MastersReport {
  ok: boolean;
  /** A declared master that is neither in the base content nor an enabled plugin of the list
   *  (absent, switched off, or an expansion the player does not own). */
  missing: { plugin: string; master: string }[];
  /** A declared master that IS loaded, but after the plugin that needs it. */
  misordered: { plugin: string; master: string }[];
}

const on = (p: OrderedPlugin): boolean => p.enabled !== false;

/**
 * Check a flat load order. `base` = what loads before every listed plugin (Morrowind.esm and
 * whichever expansions are owned and on). Case-insensitive throughout.
 */
export function checkMasters(order: OrderedPlugin[], base: string[]): MastersReport {
  const baseSet = new Set(base.map((f) => f.toLowerCase()));
  const pos = new Map<string, number>();
  order.forEach((p, i) => { if (on(p) && !pos.has(p.file.toLowerCase())) pos.set(p.file.toLowerCase(), i); });
  const missing: MastersReport['missing'] = [];
  const misordered: MastersReport['misordered'] = [];
  order.forEach((p, i) => {
    if (!on(p)) return;
    for (const m of p.masters ?? []) {
      const k = m.toLowerCase();
      if (baseSet.has(k)) continue;
      const at = pos.get(k);
      if (at === undefined) missing.push({ plugin: p.file, master: m });
      else if (at > i) misordered.push({ plugin: p.file, master: m });
    }
  });
  return { ok: missing.length === 0 && misordered.length === 0, missing, misordered };
}

export type FixOrderResult =
  | { ok: true; order: string[]; moved: string[] }
  | { ok: false; reason: 'missing-master'; missing: { plugin: string; master: string }[] }
  | { ok: false; reason: 'cycle'; cycle: string[] };

/**
 * A load order in which every enabled plugin follows its masters, changing as little as
 * possible: a stable topological sort that always takes the EARLIEST remaining file whose
 * listed masters are placed, so a valid order comes back unchanged and a dependent that was
 * too early slides down to just after its last master. Disabled files keep their relative
 * place and impose nothing. Fails, saying why, on a missing master (no order can fix that) or
 * a cycle (names the files in it). `moved` = files whose index changed.
 */
export function fixOrder(order: OrderedPlugin[], base: string[]): FixOrderResult {
  const report = checkMasters(order, base);
  if (report.missing.length) return { ok: false, reason: 'missing-master', missing: report.missing };
  const baseSet = new Set(base.map((f) => f.toLowerCase()));
  const listed = new Set(order.filter(on).map((p) => p.file.toLowerCase()));
  const needs = (p: OrderedPlugin): string[] => (on(p)
    ? (p.masters ?? []).map((m) => m.toLowerCase()).filter((m) => !baseSet.has(m) && listed.has(m) && m !== p.file.toLowerCase())
    : []);
  const remaining = order.map((p, i) => ({ p, i, need: needs(p) }));
  const placed = new Set<string>();
  const out: OrderedPlugin[] = [];
  while (remaining.length) {
    const k = remaining.findIndex((r) => r.need.every((m) => placed.has(m)));
    if (k < 0) return { ok: false, reason: 'cycle', cycle: findCycle(remaining.map((r) => r.p), needs) };
    const r = remaining.splice(k, 1)[0]!;
    out.push(r.p);
    if (on(r.p)) placed.add(r.p.file.toLowerCase());
  }
  const moved = out.filter((p, i) => order[i] !== p).map((p) => p.file);
  return { ok: true, order: out.map((p) => p.file), moved };
}

function findCycle(nodes: OrderedPlugin[], needs: (p: OrderedPlugin) => string[]): string[] {
  const by = new Map(nodes.map((p) => [p.file.toLowerCase(), p]));
  const state = new Map<string, 1 | 2>();
  const stack: string[] = [];
  const visit = (k: string): string[] | null => {
    state.set(k, 1);
    stack.push(k);
    for (const m of needs(by.get(k)!)) {
      if (!by.has(m)) continue;
      if (state.get(m) === 1) return stack.slice(stack.indexOf(m)).map((x) => by.get(x)!.file);
      if (!state.has(m)) { const c = visit(m); if (c) return c; }
    }
    stack.pop();
    state.set(k, 2);
    return null;
  };
  for (const k of by.keys()) if (!state.has(k)) { const c = visit(k); if (c) return c; }
  return nodes.map((p) => p.file);
}
