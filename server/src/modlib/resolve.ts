// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// A mod list -> what it adds to openmw.cfg. The one implementation behind the sim peer's cfg,
// the browser manifest (mwdata-mods.json) and the browser's own single-player mod manager.

import { isGroundcover, OFFICIAL_MASTERS, pluginRank } from './kinds';
import { MODS_SUBDIR, shadowedStock, type ModDoc, type Warn } from './model';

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
  /** Same bare name shipped by more than one mod: OpenMW can only address one of them. */
  bsaCollisions: { name: string; owners: string[] }[];
  /** Same plugin filename from more than one mod. */
  contentCollisions: { file: string; owners: string[] }[];
  /** Stock files replaced by an approved community copy. */
  swaps: { file: string; slug: string; name: string }[];
  /** Mods left out WHOLE because they ship a stock-named file without an approved swap. */
  refused: { slug: string; name: string; files: string[] }[];
}

export interface ResolveOpts {
  /** `[content] allowStockSwap`. Off (the default): a mod shadowing a stock file is refused. */
  allowStockSwap?: boolean;
}

/**
 * A PLUGIN AFTER EVERY MASTER IT DECLARES (among `files`). Stable: files with no unmet master
 * keep their order; a cycle or an absent master gives up on order and keeps every file.
 */
export function orderByMasters(files: string[], declared: Map<string, string[]>): string[] {
  const out: string[] = [];
  const placed = new Set<string>();
  const remaining = [...files];
  let guard = remaining.length + 1;
  while (remaining.length > 0 && guard-- > 0) {
    const i = remaining.findIndex((f) => (declared.get(f.toLowerCase()) ?? [])
      .every((m) => placed.has(m) || !files.some((x) => x.toLowerCase() === m)));
    const pick = i < 0 ? 0 : i;
    const f = remaining.splice(pick, 1)[0]!;
    out.push(f);
    placed.add(f.toLowerCase());
  }
  return [...out, ...remaining];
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

  for (const m of doc.mods) {
    if (!m.enabled) continue;
    // A stock-named file is a swap, and a swap is opt-in twice. Anything else is refused whole.
    const shadows = shadowedStock(m);
    if (shadows.length) {
      const said = new Set((m.replaces ?? []).map((f) => f.toLowerCase()));
      if (!opts.allowStockSwap || !shadows.every((f) => said.has(f.toLowerCase()))) {
        warn?.('mods.shadows_stock', { slug: m.slug, files: shadows.join(',') });
        refused.push({ slug: m.slug, name: m.name, files: shadows });
        continue;
      }
      for (const f of shadows) swaps.push({ file: f, slug: m.slug, name: m.name });
    }
    const isSwapped = (f: string): boolean => shadows.some((x) => x.toLowerCase() === f.toLowerCase());
    dataDirs.push(`${MODS_SUBDIR}/${m.slug}`);
    for (const a of m.archives) {
      if (isSwapped(a)) continue;
      const key = a.toLowerCase();
      const owners = bsaSeen.get(key) ?? [];
      owners.push(m.slug);
      bsaSeen.set(key, owners);
      if (owners.length === 1) archives.push(a);
    }
    for (const p of m.plugins) {
      if (!p.enabled || isSwapped(p.file)) continue;
      const key = p.file.toLowerCase();
      const owners = contentSeen.get(key) ?? [];
      owners.push(m.slug);
      contentSeen.set(key, owners);
      if (owners.length > 1) continue;
      // Groundcover skips the master-order/missing-master pass.
      if (isGroundcover(p)) { groundcover.push(p.file); continue; }
      (pluginRank(p.file) === 0 ? masters : plugins).push(p.file);
      if (Array.isArray(p.masters)) declaredMasters.set(key, p.masters.map((x) => x.toLowerCase()));
    }
  }

  const off = new Set(doc.entries.filter((e) => !e.enabled).map((e) => e.file.toLowerCase()));
  const have = new Set([
    ...OFFICIAL_MASTERS.filter((x) => !off.has(x)),
    ...doc.entries.filter((e) => e.enabled).map((e) => e.file.toLowerCase()),
  ]);
  let content = orderByMasters([...masters, ...plugins], declaredMasters);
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
