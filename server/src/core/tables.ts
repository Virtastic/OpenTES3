// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278 (tables): WHICH table set the server runs on, and whether it fits the world.
//
// A table set (tools/build-tables.sh) is the phase tables + content-table.json + tables-stamp.json,
// all built from ONE ordered content list. The stamp says which list (names, sizes, sha256),
// which generator schema, which code page and which tool build. A deploy on tables built for
// another load order, another edition or an older generator used to run silently: the
// per-character world went off or mis-keyed and nothing said so. Here:
//   - the schema must be in [serverMin, serverMax] (tools/tables-schema.json, next to the
//     generators' own constant);
//   - the stamp's plugin list must equal the world's (same files, same order), and where the
//     server knows a file's size (its own copy) the size must match;
//   - a mismatch logs content_table.stamp_mismatch at error, and with
//     [phases] requireMatchingTables (default: on, off under harness auth) players are refused
//     with a message until the tables are regenerated for the current load order.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import schema from '../../tools/tables-schema.json';
import type { GameData } from './gamedata';
import type { ModStack } from './mods';
import { envValue } from '../envnames';

export const STAMP_FILE = 'tables-stamp.json';
/** The generator schema this server's loader accepts (tools/tables-schema.json). */
export const TABLES_SCHEMA_MIN: number = schema.serverMin;
export const TABLES_SCHEMA_MAX: number = schema.serverMax;
/** What tools/build-tables.sh stamps today (same file). */
export const TABLES_SCHEMA_GENERATOR: number = schema.generator;

export interface TablesStamp {
  schema: number;
  tool: string;
  builtAt: string;
  encoding: string;
  content: { name: string; size: number; sha256: string }[];
  tables?: Record<string, string>;
}

/** The stamp of the set in `dir`; undefined = none (an unstamped, pre-OT3-278 set), or why it is unreadable. */
export function readStamp(dir: string): { stamp?: TablesStamp; error?: string } {
  const p = join(dir, STAMP_FILE);
  if (!existsSync(p)) return {};
  try {
    const j = JSON.parse(readFileSync(p, 'utf8')) as Partial<TablesStamp>;
    if (typeof j.schema !== 'number' || !Array.isArray(j.content)) return { error: 'tables-stamp.json has no schema or content list' };
    return {
      stamp: {
        schema: j.schema, tool: String(j.tool ?? 'unknown'), builtAt: String(j.builtAt ?? ''), encoding: String(j.encoding ?? 'win1252'),
        content: j.content.filter((c) => typeof c?.name === 'string').map((c) => ({ name: c.name, size: Number(c.size), sha256: String(c.sha256 ?? '') })),
        ...(j.tables && typeof j.tables === 'object' ? { tables: j.tables } : {}),
      },
    };
  } catch (err) {
    return { error: `tables-stamp.json unreadable: ${String(err)}` };
  }
}

export type StampProblem =
  | { kind: 'schema_old' | 'schema_new'; schema: number; accepts: [number, number] }
  | { kind: 'only_in_tables'; files: string[] }
  | { kind: 'only_in_world'; files: string[] }
  | { kind: 'order'; tables: string[]; world: string[] }
  | { kind: 'size'; file: string; tables: number; world: number }
  | { kind: 'encoding'; tables: string; world: string };

const PLUGIN = /\.(esm|esp|omwaddon|omwgame)$/i;
/** The TES3 plugins of a content list, lowercased, in order (.omwscripts hold no records). */
export const pluginsOf = (names: readonly string[]): string[] => names.filter((n) => PLUGIN.test(n)).map((n) => n.toLowerCase());

/** The schema check alone (boot, before any world list is known). */
export function checkSchema(stamp: TablesStamp): StampProblem[] {
  if (stamp.schema < TABLES_SCHEMA_MIN) return [{ kind: 'schema_old', schema: stamp.schema, accepts: [TABLES_SCHEMA_MIN, TABLES_SCHEMA_MAX] }];
  if (stamp.schema > TABLES_SCHEMA_MAX) return [{ kind: 'schema_new', schema: stamp.schema, accepts: [TABLES_SCHEMA_MIN, TABLES_SCHEMA_MAX] }];
  return [];
}

/** Everything that makes this table set wrong for a world running `world` (content names in
 *  contentFile order). `sizes`: lowercased name -> size of the server's own copy, where known. */
export function checkStamp(stamp: TablesStamp, world: readonly string[], opts: { sizes?: ReadonlyMap<string, number>; encoding?: string } = {}): StampProblem[] {
  const out = checkSchema(stamp);
  const t = pluginsOf(stamp.content.map((c) => c.name));
  const w = pluginsOf(world);
  const ts = new Set(t), ws = new Set(w);
  const onlyT = t.filter((n) => !ws.has(n)), onlyW = w.filter((n) => !ts.has(n));
  if (onlyT.length) out.push({ kind: 'only_in_tables', files: onlyT });
  if (onlyW.length) out.push({ kind: 'only_in_world', files: onlyW });
  if (!onlyT.length && !onlyW.length && t.some((n, i) => n !== w[i])) out.push({ kind: 'order', tables: t, world: w });
  for (const c of stamp.content) {
    const have = opts.sizes?.get(c.name.toLowerCase());
    if (have !== undefined && Number.isFinite(c.size) && have !== c.size) out.push({ kind: 'size', file: c.name, tables: c.size, world: have });
  }
  if (opts.encoding && opts.encoding.toLowerCase() !== stamp.encoding.toLowerCase()) out.push({ kind: 'encoding', tables: stamp.encoding, world: opts.encoding });
  return out;
}

/** One line per problem, for the log, the admin API and the operator. */
export function describeProblem(p: StampProblem): string {
  switch (p.kind) {
    case 'schema_old': return `tables schema ${p.schema} is older than this server reads (${p.accepts[0]}..${p.accepts[1]}): regenerate ALL tables (tools/build-tables.sh, or rebuild the peer image with --build-context mwdata)`;
    case 'schema_new': return `tables schema ${p.schema} is newer than this server reads (${p.accepts[0]}..${p.accepts[1]}): deploy the server built with these tables, or regenerate them with this server's tools`;
    case 'only_in_tables': return `the tables were built with ${p.files.join(', ')}, which the world does not load`;
    case 'only_in_world': return `the world loads ${p.files.join(', ')}, which the tables were not built with (their quests run SHARED)`;
    case 'order': return `same plugins, different load order (tables: ${p.tables.join(', ')}; world: ${p.world.join(', ')})`;
    case 'size': return `${p.file} is ${p.world} bytes here, ${p.tables} when the tables were built (another edition or a patched file)`;
    case 'encoding': return `tables decoded as ${p.tables}, the world runs ${p.world}`;
  }
}

/** OT3-278 (tables): where the server reads its table set. OPENTES3_PHASE_TABLES (or the old
 *  OMW_PHASE_TABLES, OT3-713) wins; then a set
 *  the dashboard regenerated for the current load order (<shared>/tables/current, swapped
 *  atomically by tablebuild.ts); then the set baked into the image (./phase-tables). */
export function resolveTablesDir(sharedDir: string, env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): string {
  const set = envValue('PHASE_TABLES', env);
  if (set) return set;
  const regenerated = join(sharedDir, 'tables', 'current');
  if (existsSync(join(regenerated, STAMP_FILE))) return regenerated;
  return join(cwd, 'phase-tables');
}

/** OT3-278 (tables): the TES3 content files the world loads, in load order, with the path of the
 *  server's own copy: the same source as the peer's content= lines (gamedata.ts buildPeerCfg:
 *  detectGameData's contentFiles, then resolveMods' content in its data= dirs). .omwscripts are
 *  left out (no records). This is what tools/build-tables.sh --content-list is fed. */
export function tableContentList(data: GameData, stack?: Pick<ModStack, 'dataDirs' | 'content'>): { name: string; path: string; size?: number }[] {
  if (!data.ok) return [];
  const out: { name: string; path: string; size?: number }[] = [];
  const size = (p: string): number | undefined => { try { return statSync(p).size; } catch { return undefined; } };
  for (const n of data.contentFiles) {
    if (!PLUGIN.test(n)) continue;
    const p = join(data.dir, n);
    out.push({ name: n, path: p, size: size(p) });
  }
  for (const n of stack?.content ?? []) {
    if (!PLUGIN.test(n)) continue;
    // The LAST data= dir holding the file wins, as in the engine.
    let path: string | undefined;
    for (const d of [...(stack?.dataDirs ?? [])].reverse()) {
      const p = join(data.dir, d, n);
      if (existsSync(p)) { path = p; break; }
    }
    path ??= join(data.dir, n);
    out.push({ name: n, path, size: size(path) });
  }
  return out;
}

/** The size map checkStamp wants, from tableContentList. */
export function sizesOf(list: readonly { name: string; size?: number }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of list) if (e.size !== undefined) m.set(e.name.toLowerCase(), e.size);
  return m;
}

