// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Doc-level helpers: the masters check and the order fix expressed over a ModDoc (which orders
// MODS) rather than a flat plugin list, and the merge of the operator's mod list with a
// player's. checkMasters/fixOrder (masters.ts) stay the flat primitives underneath.

import { classifyFile, isGroundcover } from './kinds';
import { checkMasters, fixOrder, type OrderedPlugin } from './masters';
import { modKey, type InstalledMod, type ModDoc, type ModOrigin, type ModPlugin } from './model';

/** A plugin that takes part in the masters check: a content file, not groundcover. */
const counts = (p: ModPlugin): boolean => classifyFile(p.file) !== null && classifyFile(p.file) !== 'archive'
  && !isGroundcover(p);

interface Flat extends OrderedPlugin { mod: string }

/** The doc's flat plugin order AS LISTED: mods in list order, each mod's plugins in array order.
 *  `enabled` = the mod and the plugin are both on. Groundcover and non-content files are left
 *  out. */
export function docPluginOrder(doc: ModDoc): (OrderedPlugin & { mod: string })[] {
  const out: Flat[] = [];
  for (const m of doc.mods) {
    for (const p of m.plugins) {
      if (!counts(p)) continue;
      out.push({ file: p.file, masters: p.masters ?? [], enabled: m.enabled && p.enabled, mod: modKey(m) });
    }
  }
  return out;
}

/** Which mod provides each loaded file (lower-cased): the first enabled copy, as resolveMods. */
function providers(flat: Flat[]): Map<string, string> {
  const by = new Map<string, string>();
  for (const p of flat) if (p.enabled !== false && !by.has(p.file.toLowerCase())) by.set(p.file.toLowerCase(), p.mod);
  return by;
}

export interface DocMastersReport {
  ok: boolean;
  missing: { mod: string; plugin: string; master: string }[];
  /** `masterMod` = the mod whose copy of the master loads (after the plugin). */
  misordered: { mod: string; plugin: string; master: string; masterMod: string }[];
  /** The same, keyed by modKey() then plugin filename (as spelt in the doc). */
  byMod: Record<string, Record<string, { missing: string[]; misordered: string[] }>>;
}

/**
 * checkMasters over a doc, in the order AS LISTED (docPluginOrder). Note resolveMods orders
 * masters first at boot anyway, so `misordered` is a "the list does not show what loads"
 * warning, while `missing` drops the plugin at boot. Mods are named by modKey().
 */
export function checkDoc(doc: ModDoc, base: string[]): DocMastersReport {
  const flat = docPluginOrder(doc);
  const rep = checkMasters(flat, base);
  const prov = providers(flat);
  // checkMasters reports by filename; a filename can occur in two mods, so map back through
  // the first ENABLED entry of that name (the one that loads and is checked).
  const modOf = (file: string): string => prov.get(file.toLowerCase()) ?? flat.find((p) => p.file === file)?.mod ?? '';
  const byMod: DocMastersReport['byMod'] = {};
  const slot = (mod: string, plugin: string): { missing: string[]; misordered: string[] } => {
    const m = (byMod[mod] ??= {});
    return (m[plugin] ??= { missing: [], misordered: [] });
  };
  const missing = rep.missing.map((x) => ({ mod: modOf(x.plugin), ...x }));
  const misordered = rep.misordered.map((x) => ({ mod: modOf(x.plugin), ...x, masterMod: prov.get(x.master.toLowerCase()) ?? '' }));
  for (const x of missing) slot(x.mod, x.plugin).missing.push(x.master);
  for (const x of misordered) slot(x.mod, x.plugin).misordered.push(x.master);
  return { ok: rep.ok, missing, misordered, byMod };
}

export type FixDocResult =
  | { ok: true; doc: ModDoc; movedMods: string[]; movedPlugins: { mod: string; plugin: string }[] }
  | { ok: false; reason: 'missing-master'; missing: { mod: string; plugin: string; master: string }[] }
  | { ok: false; reason: 'cycle'; cycle: string[] }
  /** No order of WHOLE mods works: some mod needs a plugin of another mod that in turn needs a
   *  plugin of the first (directly or around a loop). Fixing it means splitting a mod's plugins
   *  around another mod, which a mod list cannot express; `mods` is the loop, `edges` the
   *  plugin dependencies that make it. Nothing is guessed. */
  | { ok: false; reason: 'split'; mods: string[]; edges: { mod: string; plugin: string; master: string; masterMod: string }[] };

/**
 * A doc in which every enabled plugin follows its masters, moving as little as possible:
 * first each mod's own plugins are reordered within the mod (fixOrder, stable), then whole mods
 * are reordered by a stable topological sort over "mod A needs a plugin of mod B" that always
 * takes the earliest remaining mod, so a valid doc comes back unchanged and a dependent mod
 * slides down to just after the last mod it needs. Disabled mods/plugins impose nothing.
 */
export function fixDocOrder(doc: ModDoc, base: string[]): FixDocResult {
  const check = checkDoc(doc, base);
  if (check.missing.length) return { ok: false, reason: 'missing-master', missing: check.missing };

  // 1. Inside each mod.
  const movedPlugins: { mod: string; plugin: string }[] = [];
  const allFiles = docPluginOrder(doc).filter((p) => p.enabled !== false);
  const mods: InstalledMod[] = [];
  for (const m of doc.mods) {
    const key = modKey(m);
    const own = new Set(m.plugins.filter((p) => m.enabled && p.enabled && counts(p)).map((p) => p.file.toLowerCase()));
    const others = allFiles.filter((p) => !own.has(p.file.toLowerCase())).map((p) => p.file);
    const list: OrderedPlugin[] = m.plugins.map((p) => ({ file: p.file, masters: p.masters ?? [], enabled: m.enabled && p.enabled && counts(p) }));
    const r = fixOrder(list, [...base, ...others]);
    if (!r.ok) {
      if (r.reason === 'cycle') return { ok: false, reason: 'cycle', cycle: r.cycle };
      continue; // missing was already ruled out above; keep the mod as it is
    }
    const pool = [...m.plugins];
    const plugins = r.order.map((f) => pool.splice(pool.findIndex((p) => p.file === f), 1)[0]!);
    for (const f of r.moved) movedPlugins.push({ mod: key, plugin: f });
    mods.push(r.moved.length ? { ...m, plugins } : m);
  }

  // 2. Whole mods.
  const flat = docPluginOrder({ ...doc, mods });
  const prov = providers(flat);
  const baseSet = new Set(base.map((f) => f.toLowerCase()));
  const edges: { mod: string; plugin: string; master: string; masterMod: string }[] = [];
  for (const p of flat) {
    if (p.enabled === false) continue;
    for (const need of p.masters ?? []) {
      const k = need.toLowerCase();
      if (baseSet.has(k)) continue;
      const owner = prov.get(k);
      if (owner !== undefined && owner !== p.mod) edges.push({ mod: p.mod, plugin: p.file, master: need, masterMod: owner });
    }
  }
  const needs = new Map<string, Set<string>>();
  for (const e of edges) (needs.get(e.mod) ?? needs.set(e.mod, new Set()).get(e.mod)!).add(e.masterMod);
  const remaining = mods.map((m) => ({ m, key: modKey(m) }));
  const placed = new Set<string>();
  const out: InstalledMod[] = [];
  while (remaining.length) {
    const k = remaining.findIndex((r) => [...(needs.get(r.key) ?? [])].every((x) => placed.has(x)));
    if (k < 0) {
      // A plugin-level cycle cannot be fixed by any order; otherwise it is a split.
      const flatFix = fixOrder(flat, base);
      if (!flatFix.ok && flatFix.reason === 'cycle') return { ok: false, reason: 'cycle', cycle: flatFix.cycle };
      const loop = modCycle(remaining.map((r) => r.key), needs);
      const inLoop = new Set(loop);
      return { ok: false, reason: 'split', mods: loop, edges: edges.filter((e) => inLoop.has(e.mod) && inLoop.has(e.masterMod)) };
    }
    const r = remaining.splice(k, 1)[0]!;
    out.push(r.m);
    placed.add(r.key);
  }
  const movedMods = out.filter((m, i) => modKey(doc.mods[i]!) !== modKey(m)).map(modKey);
  return { ok: true, doc: { ...doc, mods: out }, movedMods, movedPlugins };
}

function modCycle(keys: string[], needs: Map<string, Set<string>>): string[] {
  const live = new Set(keys);
  const state = new Map<string, 1 | 2>();
  const stack: string[] = [];
  const visit = (k: string): string[] | null => {
    state.set(k, 1);
    stack.push(k);
    for (const m of needs.get(k) ?? []) {
      if (!live.has(m)) continue;
      if (state.get(m) === 1) return stack.slice(stack.indexOf(m));
      if (!state.has(m)) { const c = visit(m); if (c) return c; }
    }
    stack.pop();
    state.set(k, 2);
    return null;
  };
  for (const k of keys) if (!state.has(k)) { const c = visit(k); if (c) return c; }
  return keys;
}

export interface MergeOpts {
  /** The player's saved order, as modKey()s (`operator:slug` / `player:slug`). Mods named here
   *  come in this order; operator mods it does not name come first (in the operator's order),
   *  player mods it does not name come last (in the player's order). */
  order?: string[];
  /** Per operator mod (by slug): the player's on/off switch, overriding the operator default. */
  operatorEnabled?: Record<string, boolean>;
}

export interface MergeResult {
  doc: ModDoc;
  /** Entries dropped because the same (origin, slug) appeared again in the same list. */
  duplicates: { origin: ModOrigin; slug: string }[];
}

/**
 * One doc from the operator's defaults and a player's list. Every mod is tagged with its origin
 * (whatever it carried before), so the same slug in both lists is two different mods; within
 * one origin the first entry of a slug wins and later ones are reported. `entries` (the base
 * load order) is the player's when non-empty, else the operator's. Deterministic: the result
 * depends only on the inputs.
 */
export function mergeDocs(operator: ModDoc, player: ModDoc, opts: MergeOpts = {}): MergeResult {
  const duplicates: MergeResult['duplicates'] = [];
  const seen = new Set<string>();
  const tag = (list: InstalledMod[], origin: ModOrigin): InstalledMod[] => {
    const out: InstalledMod[] = [];
    for (const m of list) {
      const t: InstalledMod = { ...m, origin };
      if (origin === 'operator' && typeof opts.operatorEnabled?.[m.slug] === 'boolean') t.enabled = opts.operatorEnabled[m.slug]!;
      const k = modKey(t);
      if (seen.has(k)) { duplicates.push({ origin, slug: m.slug }); continue; }
      seen.add(k);
      out.push(t);
    }
    return out;
  };
  const op = tag(operator.mods, 'operator');
  const pl = tag(player.mods, 'player');
  const rank = new Map<string, number>();
  (opts.order ?? []).forEach((k, i) => { if (!rank.has(k)) rank.set(k, i); });
  const named = [...op, ...pl].filter((m) => rank.has(modKey(m))).sort((a, b) => rank.get(modKey(a))! - rank.get(modKey(b))!);
  const mods = [...op.filter((m) => !rank.has(modKey(m))), ...named, ...pl.filter((m) => !rank.has(modKey(m)))];
  const entries = (player.entries.length ? player.entries : operator.entries).map((e) => ({ ...e }));
  return { doc: { version: 2, entries, mods }, duplicates };
}
