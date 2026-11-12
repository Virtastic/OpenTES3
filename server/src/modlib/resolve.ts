// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// A mod list -> what it adds to openmw.cfg. The one implementation behind the sim peer's cfg,
// the browser manifest (mwdata-mods.json) and the browser's own single-player mod manager.

import { isGroundcover, OFFICIAL_MASTERS, pluginRank } from './kinds';
import { modKey, MODS_SUBDIR, shadowedStock, type InstalledMod, type ModDoc, type Warn } from './model';

// KNOWN SURPRISING BEHAVIOURS (kept on purpose; both consumers rely on them, so do not "fix"
// them without changing both and the characterisation test):
//  - The same plugin filename in two enabled mods: the LATER copy's content= line is dropped
//    (the first copy loads), yet the later mod's data= still comes later, so for loose-file
//    lookups (and for the plugin file itself, which the VFS resolves by name) the later copy
//    wins. Reported in contentCollisions; never resolved automatically.
//  - BSA name collisions: two mods shipping the same archive name get ONE fallback-archive=
//    line (the first owner's); the VFS then serves whichever copy the last data= dir holds.
//    Reported in bsaCollisions.
//  - Conflict reports (pairConflicts / fileWinners) cover MODS only: a mod overriding a file of
//    the base game or of a BSA is not reported.
//  - A mod enabled with every plugin off still contributes its data= line (and its archives).
//  - By default .esm/.omwgame of every mod load before every other plugin of every mod
//    (honourPluginOrder turns that off); within each tier the doc order is kept.
//  - Groundcover plugins skip the masters pass entirely (never dropped for a missing master).

/** What the enabled mods add to the engine's configuration. */
export interface ModStack {
  /** Relative to the game data dir, in `data=` order. Later wins a loose-file conflict. */
  dataDirs: string[];
  /** Plugin filenames in load order: every mod's masters, then every mod's plugins. */
  content: string[];
  /** Grass plugins, in mod order: `groundcover=` lines, never `content=`. */
  groundcover: string[];
  /** Bare archive filenames, in mod order. */
  archives: string[];
  /** Same bare name shipped by more than one mod: OpenMW can only address one of them.
   *  Owners are modKey()s: the slug, or `origin:slug` for a mod carrying an origin. */
  bsaCollisions: { name: string; owners: string[] }[];
  /** Same plugin filename from more than one mod. */
  contentCollisions: { file: string; owners: string[] }[];
  /** Stock files replaced by an approved community copy. `origin` only when the mod has one. */
  swaps: { file: string; slug: string; name: string; origin?: string }[];
  /** Mods left out WHOLE because they ship a stock-named file without an approved swap. */
  refused: { slug: string; name: string; files: string[]; origin?: string }[];
}

export interface ResolveOpts {
  /** `[content] allowStockSwap`. Off (the default): a mod shadowing a stock file is refused. */
  allowStockSwap?: boolean;
  /** Off (the default, the server's order): every mod's .esm/.omwgame first, then every other
   *  plugin. On: plugins load in doc order (mods in list order, each mod's `plugins` array in
   *  its own order), and only the masters pass below moves a plugin after its masters. */
  honourPluginOrder?: boolean;
  /** The data= dir (relative to the game data dir) for a mod. Default: `mods/<slug>`, or
   *  `mods/<origin>/<slug>` for a mod carrying an origin (so an operator and a player mod with
   *  the same slug never share a directory). */
  modDir?: (m: InstalledMod) => string;
}

/** The default data= dir of a mod (see ResolveOpts.modDir). */
export const defaultModDir = (m: { slug: string; origin?: string }): string =>
  (m.origin ? `${MODS_SUBDIR}/${m.origin}/${m.slug}` : `${MODS_SUBDIR}/${m.slug}`);

export interface MasterOrder {
  order: string[];
  /** The files of a master cycle when one was found, as spelt in `files`; the order then still
   *  contains every file, with the cycle broken at its earliest member (as orderByMasters). */
  cycle?: string[];
}

/**
 * A PLUGIN AFTER EVERY MASTER IT DECLARES (among `files`), and the cycle if there is one.
 * Stable: files with no unmet master keep their order. On a cycle the earliest stuck file is
 * placed anyway and the rest continue; `cycle` names the files of (one) cycle.
 */
export function orderByMastersReport(files: string[], declared: Map<string, string[]>): MasterOrder {
  const out: string[] = [];
  const placed = new Set<string>();
  const remaining = [...files];
  const listed = new Set(files.map((x) => x.toLowerCase()));
  let cycle: string[] | undefined;
  const need = (f: string): string[] => (declared.get(f.toLowerCase()) ?? []).filter((m) => listed.has(m));
  while (remaining.length > 0) {
    const i = remaining.findIndex((f) => need(f).every((m) => placed.has(m)));
    if (i < 0 && !cycle) cycle = findNameCycle(remaining, need);
    const f = remaining.splice(i < 0 ? 0 : i, 1)[0]!;
    out.push(f);
    placed.add(f.toLowerCase());
  }
  return cycle ? { order: out, cycle } : { order: out };
}

/** orderByMastersReport without the report (the original signature; same order). */
export function orderByMasters(files: string[], declared: Map<string, string[]>): string[] {
  return orderByMastersReport(files, declared).order;
}

function findNameCycle(files: string[], need: (f: string) => string[]): string[] {
  const by = new Map(files.map((f) => [f.toLowerCase(), f]));
  const state = new Map<string, 1 | 2>();
  const stack: string[] = [];
  const visit = (k: string): string[] | null => {
    state.set(k, 1);
    stack.push(k);
    for (const m of need(by.get(k)!)) {
      if (!by.has(m)) continue;
      if (state.get(m) === 1) return stack.slice(stack.indexOf(m)).map((x) => by.get(x)!);
      if (!state.has(m)) { const c = visit(m); if (c) return c; }
    }
    stack.pop();
    state.set(k, 2);
    return null;
  };
  for (const k of by.keys()) if (!state.has(k)) { const c = visit(k); if (c) return c; }
  return files;
}

/**
 * Turn the doc into the lines a config needs. A mod enabled with every plugin switched off
 * STILL contributes its `data=` line. Plugins whose master is not loaded are dropped,
 * cascading. Loaded = enabled doc.entries + official masters not switched off + the mod
 * plugins themselves.
 */
export function resolveMods(doc: ModDoc, opts: ResolveOpts = {}, warn?: Warn): ModStack {
  const dataDirs: string[] = [];
  const declaredMasters = new Map<string, string[]>();
  const masters: string[] = [];
  const plugins: string[] = [];
  const groundcover: string[] = [];
  const archives: string[] = [];
  const bsaSeen = new Map<string, string[]>();
  const contentSeen = new Map<string, string[]>();
  const swaps: ModStack['swaps'] = [];
  const refused: ModStack['refused'] = [];

  const modDir = opts.modDir ?? defaultModDir;
  for (const m of doc.mods) {
    if (!m.enabled) continue;
    const key0 = modKey(m);
    const tag = m.origin ? { origin: m.origin } : {};
    // A stock-named file is a swap, and a swap is opt-in twice. Anything else is refused whole.
    const shadows = shadowedStock(m);
    if (shadows.length) {
      const said = new Set((m.replaces ?? []).map((f) => f.toLowerCase()));
      if (!opts.allowStockSwap || !shadows.every((f) => said.has(f.toLowerCase()))) {
        warn?.('mods.shadows_stock', { slug: m.slug, ...tag, files: shadows.join(',') });
        refused.push({ slug: m.slug, name: m.name, files: shadows, ...tag });
        continue;
      }
      for (const f of shadows) swaps.push({ file: f, slug: m.slug, name: m.name, ...tag });
    }
    const isSwapped = (f: string): boolean => shadows.some((x) => x.toLowerCase() === f.toLowerCase());
    dataDirs.push(modDir(m));
    for (const a of m.archives) {
      if (isSwapped(a)) continue;
      const key = a.toLowerCase();
      const owners = bsaSeen.get(key) ?? [];
      owners.push(key0);
      bsaSeen.set(key, owners);
      if (owners.length === 1) archives.push(a);
    }
    for (const p of m.plugins) {
      if (!p.enabled || isSwapped(p.file)) continue;
      const key = p.file.toLowerCase();
      const owners = contentSeen.get(key) ?? [];
      owners.push(key0);
      contentSeen.set(key, owners);
      if (owners.length > 1) continue;
      // Groundcover skips the master-order/missing-master pass.
      if (isGroundcover(p)) { groundcover.push(p.file); continue; }
      (opts.honourPluginOrder || pluginRank(p.file) !== 0 ? plugins : masters).push(p.file);
      if (Array.isArray(p.masters)) declaredMasters.set(key, p.masters.map((x) => x.toLowerCase()));
    }
  }

  const off = new Set(doc.entries.filter((e) => !e.enabled).map((e) => e.file.toLowerCase()));
  const have = new Set([
    ...OFFICIAL_MASTERS.filter((x) => !off.has(x)),
    ...doc.entries.filter((e) => e.enabled).map((e) => e.file.toLowerCase()),
  ]);
  const ordered = orderByMastersReport([...masters, ...plugins], declaredMasters);
  if (ordered.cycle) warn?.('mods.master_cycle', { files: ordered.cycle.join(',') });
  let content = ordered.order;
  for (const f of content) have.add(f.toLowerCase());
  for (let dropped = true; dropped;) {
    dropped = false;
    content = content.filter((f) => {
      const missing = (declaredMasters.get(f.toLowerCase()) ?? []).find((x) => !have.has(x));
      if (missing === undefined) return true;
      warn?.('mods.missing_master', { plugin: f, master: missing });
      have.delete(f.toLowerCase());
      dropped = true;
      return false;
    });
  }

  return {
    dataDirs,
    content,
    groundcover,
    archives,
    bsaCollisions: [...bsaSeen].filter(([, o]) => o.length > 1).map(([name, owners]) => ({ name, owners })),
    contentCollisions: [...contentSeen].filter(([, o]) => o.length > 1).map(([file, owners]) => ({ file, owners })),
    swaps,
    refused,
  };
}

export interface CfgOpts {
  /** The base game's data dir as the engine sees it (the first `data=`). Mod dirs are joined
   *  onto it with `/`. */
  dataDir: string;
  /** The base game's content= files, already ordered (see baseLoadOrder). */
  baseContent: string[];
  /** The base game's fallback-archive= files, already ordered. */
  baseArchives: string[];
  /** content= lines appended after every mod plugin (the server adds mp.omwscripts). */
  trailingContent?: string[];
  /** Joins a mod dir onto dataDir. Default: `${dataDir}/${dir}` without a doubled slash. The
   *  server passes node's path.join so its cfg stays byte-identical. */
  join?: (a: string, b: string) => string;
}

/**
 * The data= / content= / groundcover= / fallback-archive= lines, in the order the server's peer
 * cfg lays them down: base data, mod data in list order, base content, mod content, trailing
 * content, groundcover, base archives, then mod archives (a later fallback-archive= wins, so a
 * mod's archive beats vanilla).
 */
export function cfgLines(stack: Pick<ModStack, 'dataDirs' | 'content' | 'groundcover' | 'archives'>,
  o: CfgOpts): string[] {
  const join = o.join ?? ((a: string, b: string): string => `${a.replace(/\/+$/, '')}/${b}`);
  return [
    `data=${o.dataDir}`,
    ...stack.dataDirs.map((d) => `data=${join(o.dataDir, d)}`),
    ...o.baseContent.map((c) => `content=${c}`),
    ...stack.content.map((c) => `content=${c}`),
    ...(o.trailingContent ?? []).map((c) => `content=${c}`),
    ...(stack.groundcover ?? []).map((g) => `groundcover=${g}`),
    ...o.baseArchives.map((a) => `fallback-archive=${a}`),
    ...stack.archives.map((a) => `fallback-archive=${a}`),
  ];
}
