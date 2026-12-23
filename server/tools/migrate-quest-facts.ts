// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-276 (P14): MOVE QUEST EFFECTS ALREADY IN THE SHARED WORLD INTO CHARACTERS' FACTS.
//
// Worlds that ran before the per-character world (OT3-263..275) hold quest-caused changes to
// phase-relevant refs in the SHARED cell docs (world.db): an NPC one character's quest disabled
// or killed is gone for everyone. This offline tool, run while the server is STOPPED:
//   1. finds, for every phase-relevant ref (phase-refs.json) of every cell doc, the shared state a
//      quest could have caused and the new code now captures as a fact instead;
//   2. attributes each change to the characters whose journal reached a stage listing that
//      effect (phase-ref-effects.json, story-kills.json);
//   3. writes those facts (players.db) and restores the base ref in the shared doc (world.db).
//
// WHAT IS MIGRATED (capture.ts takes these from scripts as facts):
//   enabled[ref] false / true   -> disabled / enabled   (ObjectEnabled, a script toggle)
//   deleted[] tombstone         -> disabled             (SetDelete is captured as disabled)
//   actorDeaths[ref]            -> dead                 (ScriptEffect kill, story kill stages)
//   moved[ref]                  -> moved{cell: this cell} (ScriptEffect move / positioncell)
//   locks[ref] level / null     -> lock{level | 0}      (ScriptEffect lock / unlock)
// WHAT STAYS SHARED (never touched): containers (inventories already have per-character views,
// OT3-82; invDelta facts are not presented yet, P10; restoring `origin` would wipe deposits),
// doors, placed, memberVars, follows, taken, and every ref phase-refs.json does not list.
// A change with NO candidate quest effect in the tables (a combat death, a lockpick, a hand drag
// of a phase-relevant ref) is not a quest effect: the new code keeps those shared too, so it is
// reported as `shared` and left alone whatever --unattributable says (only an override moves it).
//
// ATTRIBUTION: a character is attributed when, for some quest listing the effect's op on the
// ref's record id, the highest stage their journal has reached among that quest's listings of
// the op AND its opposite (enable/disable, lock/unlock, kill/resurrect) is a listing of the op;
// or (deaths) a story-kills.json stage of the actor is reached; or an `unattributed` listing's
// `when` has a positive condition (quest ge/gt/eq > 0, or a global) and every condition holds
// for the character (journal / PlayerDoc.globals). Anything else is UNATTRIBUTABLE.
//
// WRITE ORDER: two databases cannot commit together, so the tool is idempotent and resumable.
// Phase 1 commits every fact (players.db, one transaction); phase 2 then restores the shared
// refs (world.db, one transaction). A crash before phase 1 commits leaves the old world; between
// the phases leaves the facts AND the shared change (a character with the fact sees the same
// thing either way; nobody loses the NPC from both); a re-run finds the facts already present
// (noop) and finishes phase 2. A re-run on a migrated world finds nothing to do.
//
// SAFETY: both databases are opened with locking_mode=EXCLUSIVE and busy_timeout=0, so a live
// server (or gateway, or another world) holding either file open makes the tool refuse, and the
// lock is held for the whole run so nothing can open them meanwhile. Default is a dry run.
// --apply requires --backup-dir: it takes a VACUUM INTO backup of both files, verifies it
// (integrity_check), and runs the RESTORE DRILL ITSELF as its first step (copies the backup into a
// scratch dir, opens it, compares every row with the originals); it refuses to migrate unless the
// drill passed. --restore-drill does backup + drill alone.
//
// Usage (from server/, server stopped):
//   node --import tsx tools/migrate-quest-facts.ts --data <worldDataDir> [--shared <sharedDir>]
//        --tables <phaseTablesDir> [--json] [--unattributable keep|restore] [--overrides f.json]
//        [--content-list builtin.omwscripts,Morrowind.esm,...]  (only for a world.db with no stamped list)
//        [--restore-drill --backup-dir <dir>] [--apply --backup-dir <dir>]
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setFact, type Fact, type FactStore } from '../src/phase/facts';
import { readFullDoc, writeFullDoc, type PlayerDoc } from '../src/persist/playerstore';
import type { CellDoc } from '../src/persist/cellstore';
import { rekeyPhaseTable } from '../src/core/content-table';
import { sameContentList } from '../src/proto/ref';
import { envValue } from '../src/envnames';
import { logToStderr } from '../src/log';

/** One fact per ref comes out of a shared doc: the highest (finding 760 stacks later ones over it). */
const RANK: Record<Fact['t'], number> = { dead: 5, disabled: 4, enabled: 4, moved: 3, lock: 2, invDelta: 2, forked: 1 };

export type ChangeKind = 'disabled' | 'enabled' | 'deleted' | 'dead' | 'moved' | 'lock';
type Cond = { quest?: string; global?: string; cmp?: string; value?: number };
interface Eff { op?: string; target?: string; source?: string; when?: Cond[] }
interface Listing { op: string; quest?: string; index?: number; when?: Cond[]; source?: string; story?: true }

export interface MigrateOptions {
  data: string;
  shared?: string;
  tables: string;
  apply?: boolean;
  restoreDrill?: boolean;
  backupDir?: string;
  unattributable?: 'keep' | 'restore';
  /** JSON file: { "<cellKey>|<refKey>": "keep" | "restore" | { "chars": [charId, ...] } } */
  overrides?: string;
  /** The world's content list (names in contentFile order), for a world.db that never stamped
   *  one (world_global.content). Otherwise the stamped list is used. */
  contentList?: string[];
  /** Tests only: throw after the facts commit, before the shared restore. */
  crashAfterFacts?: boolean;
}

export interface Attribution { charId: string; name?: string; via: string; result?: 'write' | 'noop' | 'kept-existing' | 'cap' }
export interface Change {
  cellKey: string; refKey: string; id: string; kind: ChangeKind; shared: unknown; fact: Fact;
  candidates: string[]; attributed: Attribution[];
  outcome: 'migrate' | 'unattributable-keep' | 'unattributable-restore' | 'shared' | 'cap-blocked' | 'override-keep';
  reason?: string; restored?: boolean;
}
export interface Report {
  mode: 'dry-run' | 'apply' | 'restore-drill';
  playersDb: string; worldDb: string; characters: number; cellDocs: number; phaseRefs: number;
  /** The content list the tables' keys were re-keyed into (the cell docs' key space). */
  contentList: string[];
  changes: Change[];
  /** OT3-305: characters whose doc is stamped with ANOTHER content list (PlayerDoc.keyspace): their
   *  keys are not in the cell docs' space, so --apply refuses until the server has loaded them. */
  skippedStamped: string[];
  atDefault: { cellKey: string; refKey: string; id: string }[];
  capHits: { charId: string; name?: string; cellKey: string; refKey: string }[];
  totals: Record<string, number>;
  backup?: { dir: string; players: string; world: string; restore: string };
  drill?: { ok: boolean; rows: number; mismatches: string[] };
  applied?: { factsWritten: number; charactersWritten: number; refsRestored: number };
}

export class LiveStoreError extends Error {}

// ---------------------------------------------------------------------------------------------
// Opening: exclusive, or refuse.

export function openExclusive(path: string, what: string): DatabaseSync {
  if (!existsSync(path)) throw new Error(`${what} not found at ${path}`);
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA busy_timeout = 0');
    db.exec('PRAGMA locking_mode = EXCLUSIVE');
    db.exec('BEGIN EXCLUSIVE');
    db.prepare('SELECT count(*) FROM sqlite_master').get();
    db.exec('COMMIT'); // EXCLUSIVE locking mode keeps the lock until close
  } catch (err) {
    try { db.close(); } catch { /* ignore */ }
    if (/locked|busy/i.test(String(err))) {
      throw new LiveStoreError(`${what} (${path}) is open in another process: a running server, gateway or world. `
        + 'Stop every process using this data dir, then run again.');
    }
    throw err;
  }
  return db;
}

// ---------------------------------------------------------------------------------------------
// Tables.

interface Tables {
  refs: Map<string, Map<string, string>>; // lc cellKey -> refKey -> lc record id
  byTarget: Map<string, Listing[]>;
  count: number;
}

// OT3-265: phase-refs.json keys a ref "c:<refnum>:<i>" with i the SCANNER's file index
// (Morrowind.esm = 0); the cell docs key it by the world's content list (builtin.omwscripts = 0,
// Morrowind.esm = 1). Looked up raw, no table ref ever matched a cell doc key and the tool found
// nothing to migrate. The server re-keys at boot (ContentTable.adoptContentList); this tool runs
// with no server, so it re-keys the same way, by the list stamped in world.db.
function loadTables(dir: string, world: readonly string[]): Tables {
  const read = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as unknown;
  const order = existsSync(join(dir, 'phase-load-order.json')) ? read('phase-load-order.json') : undefined;
  const scanOrder = Array.isArray(order) && order.every((n) => typeof n === 'string') ? order as string[] : undefined;
  const pr = rekeyPhaseTable(read('phase-refs.json') as Record<string, Record<string, { id?: string }>>, scanOrder, world);
  const eff = read('phase-ref-effects.json') as { stages?: Record<string, Eff[]>; unattributed?: Eff[] };
  const sk = existsSync(join(dir, 'story-kills.json'))
    ? read('story-kills.json') as Record<string, { quest: string; index: number; source?: string }[]> : {};
  const refs = new Map<string, Map<string, string>>();
  let count = 0;
  for (const [cell, rows] of Object.entries(pr)) {
    const m = new Map<string, string>();
    for (const [r, row] of Object.entries(rows)) if (typeof row?.id === 'string') { m.set(r, row.id.toLowerCase()); count++; }
    refs.set(cell.toLowerCase(), m);
  }
  const byTarget = new Map<string, Listing[]>();
  const add = (target: string, l: Listing) => {
    const k = target.toLowerCase();
    let a = byTarget.get(k);
    if (!a) byTarget.set(k, (a = []));
    a.push(l);
  };
  for (const [key, list] of Object.entries(eff.stages ?? {})) {
    const at = key.lastIndexOf(':');
    const quest = key.slice(0, at).toLowerCase();
    const index = Number(key.slice(at + 1));
    if (at <= 0 || !Number.isFinite(index)) continue;
    for (const e of list ?? []) {
      if (typeof e?.op === 'string' && typeof e.target === 'string') add(e.target, { op: e.op.toLowerCase(), quest, index, source: e.source });
    }
  }
  for (const e of eff.unattributed ?? []) {
    if (typeof e?.op === 'string' && typeof e.target === 'string') add(e.target, { op: e.op.toLowerCase(), when: e.when, source: e.source });
  }
  for (const [actor, ks] of Object.entries(sk)) {
    for (const k of ks ?? []) if (typeof k.quest === 'string') add(actor, { op: 'kill', quest: k.quest.toLowerCase(), index: k.index, source: k.source, story: true });
  }
  return { refs, byTarget, count };
}

const OPS: Record<ChangeKind, { ops: string[]; opp: string[] }> = {
  disabled: { ops: ['disable'], opp: ['enable'] },
  enabled: { ops: ['enable'], opp: ['disable'] },
  deleted: { ops: ['delete', 'disable'], opp: ['enable'] },
  dead: { ops: ['kill'], opp: ['resurrect'] },
  moved: { ops: ['move'], opp: [] },
  lock: { ops: ['lock'], opp: ['unlock'] }, // swapped for an unlock below
};

function opsOf(kind: ChangeKind, shared: unknown): { ops: string[]; opp: string[] } {
  if (kind === 'lock' && shared === null) return { ops: ['unlock'], opp: ['lock'] };
  return OPS[kind];
}

const cmpHolds = (have: number, cmp: string | undefined, v: number): boolean => {
  switch (cmp) {
    case 'ge': return have >= v; case 'gt': return have > v; case 'eq': return have === v;
    case 'le': return have <= v; case 'lt': return have < v; case 'ne': return have !== v;
    default: return false;
  }
};

/** The stage key that attributes `kind` on `id` to a character, or undefined. */
export function attributeVia(listings: Listing[], kind: ChangeKind, shared: unknown,
  journal: Record<string, number> | undefined, globals: Record<string, number> | undefined): string | undefined {
  const { ops, opp } = opsOf(kind, shared);
  const j = new Map(Object.entries(journal ?? {}).map(([q, i]) => [q.toLowerCase(), i]));
  const g = new Map(Object.entries(globals ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  // Staged: per quest, the highest reached listing of the op or its opposite decides.
  const perQuest = new Map<string, Listing[]>();
  for (const l of listings) {
    if (l.quest === undefined || l.index === undefined || !(ops.includes(l.op) || opp.includes(l.op))) continue;
    let a = perQuest.get(l.quest);
    if (!a) perQuest.set(l.quest, (a = []));
    a.push(l);
  }
  for (const [q, ls] of perQuest) {
    const have = j.get(q);
    if (have === undefined) continue;
    const reached = ls.filter((l) => l.index! <= have);
    if (reached.length === 0) continue;
    const top = Math.max(...reached.map((l) => l.index!));
    const hit = reached.find((l) => l.index === top && ops.includes(l.op));
    if (hit) return `${hit.story ? 'story-kill ' : ''}${q}:${top}`;
  }
  // Gated by conditions the scanner could not pin to a stage.
  for (const l of listings) {
    if (l.quest !== undefined || !ops.includes(l.op) || !l.when?.length) continue;
    const positive = l.when.some((c) => c.global !== undefined
      || (c.quest !== undefined && (c.cmp === 'ge' || c.cmp === 'gt' || c.cmp === 'eq') && (c.value ?? 0) > 0));
    if (!positive) continue;
    const all = l.when.every((c) => {
      if (typeof c.value !== 'number') return false;
      if (c.global !== undefined) return cmpHolds(g.get(c.global.toLowerCase()) ?? 0, c.cmp, c.value);
      if (c.quest !== undefined) return cmpHolds(j.get(c.quest.toLowerCase()) ?? 0, c.cmp, c.value);
      return false;
    });
    if (all) return `when ${l.when.map((c) => `${c.quest ?? c.global} ${c.cmp} ${c.value}`).join(' & ')}`;
  }
  return undefined;
}

function describe(l: Listing): string {
  if (l.quest !== undefined) return `${l.story ? 'story-kill ' : ''}${l.op} @ ${l.quest}:${l.index}`;
  return `${l.op} unattributed${l.when?.length ? ` (when ${l.when.map((c) => `${c.quest ?? c.global} ${c.cmp} ${c.value}`).join(' & ')})` : ''}`
    + (l.source ? ` [${l.source}]` : '');
}

// ---------------------------------------------------------------------------------------------
// Backup and restore drill.

function dumpRows(db: DatabaseSync, table: string): string[] {
  const has = db.prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name=?`).get(table);
  if (!has) return [];
  return (db.prepare(`SELECT * FROM "${table}"`).all() as Record<string, unknown>[]).map((r) => JSON.stringify(r)).sort();
}
const PLAYER_TABLES = ['players', 'erased', 'snapshots', 'player_facts', 'player_rev', 'schema_migrations'];
const WORLD_TABLES = ['cells', 'taken', 'world_global', 'kill', 'schema_migrations'];

function backupTo(players: DatabaseSync, world: DatabaseSync, backupDir: string): NonNullable<Report['backup']> {
  const dir = join(resolve(backupDir), `migrate-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(join(dir, 'world'), { recursive: true });
  const p = join(dir, 'players.db');
  const w = join(dir, 'world', 'world.db');
  players.prepare('VACUUM INTO ?').run(p);
  world.prepare('VACUUM INTO ?').run(w);
  for (const f of [p, w]) {
    const snap = new DatabaseSync(f, { readOnly: true });
    const ok = Object.values(snap.prepare('PRAGMA integrity_check').get() as Record<string, unknown>)[0];
    snap.close();
    if (ok !== 'ok') throw new Error(`backup ${f} failed integrity_check: ${String(ok)}`);
  }
  return { dir, players: p, world: w, restore: '' };
}

/** Restores the backup into a scratch dir and compares every row with the live originals. */
function drill(players: DatabaseSync, world: DatabaseSync, b: NonNullable<Report['backup']>): NonNullable<Report['drill']> {
  const scratch = `${b.dir}.drill`;
  rmSync(scratch, { recursive: true, force: true });
  mkdirSync(join(scratch, 'world'), { recursive: true });
  const mismatches: string[] = [];
  let rows = 0;
  try {
    copyFileSync(b.players, join(scratch, 'players.db'));
    copyFileSync(b.world, join(scratch, 'world', 'world.db'));
    const pairs: [DatabaseSync, string, string[]][] = [
      [players, join(scratch, 'players.db'), PLAYER_TABLES], [world, join(scratch, 'world', 'world.db'), WORLD_TABLES],
    ];
    for (const [live, path, tables] of pairs) {
      const r = new DatabaseSync(path, { readOnly: true });
      try {
        for (const t of tables) {
          const a = dumpRows(live, t);
          const c = dumpRows(r, t);
          rows += c.length;
          if (a.length !== c.length || a.some((x, i) => x !== c[i])) mismatches.push(`${path}: table ${t} differs (${a.length} live rows, ${c.length} restored)`);
        }
      } finally { r.close(); }
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  const res = { ok: mismatches.length === 0, rows, mismatches };
  writeFileSync(join(b.dir, 'drill.json'), JSON.stringify({ at: new Date().toISOString(), ...res }, null, 2) + '\n');
  return res;
}

// ---------------------------------------------------------------------------------------------
// The migration.

export function migrate(o: MigrateOptions): Report {
  const shared = o.shared ?? o.data;
  const playersPath = join(shared, 'players.db');
  const worldPath = join(o.data, 'world', 'world.db');
  if ((o.apply || o.restoreDrill) && !o.backupDir) throw new Error('--apply and --restore-drill require --backup-dir <dir>');
  const overrides = o.overrides
    ? JSON.parse(readFileSync(o.overrides, 'utf8')) as Record<string, 'keep' | 'restore' | { chars: string[] }> : {};
  const players = openExclusive(playersPath, 'players.db');
  let world: DatabaseSync;
  try { world = openExclusive(worldPath, 'world.db'); } catch (e) { players.close(); throw e; }
  try {
    const contentList = stampedContentList(world) ?? o.contentList;
    if (!contentList?.length) {
      throw new Error('world.db has no content list stamped (world_global.content) and none was given (--content-list): '
        + 'the phase tables\' keys cannot be mapped into the cell docs\' key space');
    }
    const tables = loadTables(o.tables, contentList);
    return run(o, tables, contentList, overrides, players, world, playersPath, worldPath, shared);
  } finally {
    world.close();
    players.close();
  }
}

/** The content list the world's cell docs were written under (CellStore.setContentList), if stamped. */
export function stampedContentList(world: DatabaseSync): string[] | undefined {
  const has = world.prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='world_global'`).get();
  if (!has) return undefined;
  const row = world.prepare('SELECT doc FROM world_global WHERE id = 1').get() as { doc: string } | undefined;
  if (!row) return undefined;
  const c = (JSON.parse(row.doc) as { content?: unknown }).content;
  return Array.isArray(c) && c.length > 0 ? c.map(String) : undefined;
}

function run(o: MigrateOptions, tables: Tables, contentList: string[], overrides: Record<string, 'keep' | 'restore' | { chars: string[] }>,
  players: DatabaseSync, world: DatabaseSync, playersPath: string, worldPath: string, sharedDir: string): Report {
  const report: Report = {
    mode: o.apply ? 'apply' : o.restoreDrill ? 'restore-drill' : 'dry-run',
    playersDb: playersPath, worldDb: worldPath, characters: 0, cellDocs: 0, phaseRefs: tables.count, contentList,
    changes: [], skippedStamped: [], atDefault: [], capHits: [], totals: {},
  };

  if (o.apply || o.restoreDrill) {
    report.backup = backupTo(players, world, o.backupDir!);
    report.backup.restore = `stop the server; cp ${report.backup.players} ${playersPath}; `
      + `cp ${report.backup.world} ${worldPath}; rm -f ${playersPath}-wal ${playersPath}-shm ${worldPath}-wal ${worldPath}-shm`;
    report.drill = drill(players, world, report.backup);
    if (!report.drill.ok) throw new Error(`restore drill FAILED, nothing migrated: ${report.drill.mismatches.join('; ')}`);
    if (o.restoreDrill) return report;
  }

  // Characters (erased tombstones excluded).
  const erased = new Set((players.prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='erased'`).get()
    ? players.prepare('SELECT key FROM erased').all() as { key: string }[] : []).map((r) => r.key));
  const docs = new Map<string, PlayerDoc>();
  for (const r of players.prepare('SELECT key, doc FROM players').all() as { key: string; doc: string }[]) {
    if (erased.has(r.key)) continue;
    const doc = readFullDoc(players, r.key, r.doc); // OT3-278: facts live in player_facts
    // OT3-305: a doc stamped under another list holds keys of THAT list; a fact written here in the
    // world's space would be remapped again when the server loads it (PlayerStore.moveDocTo), and
    // leaving the doc out would restore the shared change from under a character who did the
    // quest. Neither is safe: report it, and refuse --apply (below) until the server has loaded it.
    if (doc.keyspace && !sameContentList(doc.keyspace, contentList)) { report.skippedStamped.push(r.key); continue; }
    docs.set(r.key, doc);
  }
  report.characters = docs.size;
  if (o.apply && report.skippedStamped.length) {
    throw new Error(`${report.skippedStamped.length} character doc(s) are stamped with another content list than world.db's `
      + `(${report.skippedStamped.slice(0, 5).join(', ')}${report.skippedStamped.length > 5 ? ', ...' : ''}): boot the server on this `
      + 'world once (it brings every doc into the world\'s list), stop it, then run again. Nothing was migrated.');
  }
  const names = accountNames(join(sharedDir, 'accounts.db'));
  const nameOf = (c: string) => docs.get(c)?.appearance?.name ?? names.get(c);
  const dirtyChars = new Set<string>();
  const store: FactStore = {
    getCached: (k) => docs.get(k),
    update: (k, fn) => { const d = docs.get(k); if (d) { fn(d); dirtyChars.add(k); } },
  };

  // Cells.
  const cells = (world.prepare('SELECT cellKey, doc FROM cells').all() as { cellKey: string; doc: string }[])
    .map((r) => ({ cellKey: r.cellKey, doc: JSON.parse(r.doc) as CellDoc, dirty: false }));
  report.cellDocs = cells.length;
  let factsWritten = 0;

  for (const cell of cells) {
    const refs = tables.refs.get(cell.cellKey.toLowerCase());
    if (!refs) continue;
    const d = cell.doc;
    for (const [refKey, id] of refs) {
      const found: { kind: ChangeKind; shared: unknown; fact: Fact }[] = [];
      const deathRow = d.actorDeaths?.[refKey];
      if (deathRow !== undefined) found.push({ kind: 'dead', shared: deathRow, fact: { t: 'dead' } });
      if (d.enabled?.[refKey] === false) found.push({ kind: 'disabled', shared: false, fact: { t: 'disabled' } });
      if (d.enabled?.[refKey] === true) found.push({ kind: 'enabled', shared: true, fact: { t: 'enabled' } });
      if ((d.deleted ?? []).includes(refKey)) found.push({ kind: 'deleted', shared: 'tombstone', fact: { t: 'disabled' } });
      const mv = d.moved?.[refKey];
      if (mv) found.push({ kind: 'moved', shared: mv, fact: { t: 'moved', cell: cell.cellKey, pos: [mv.x, mv.y, mv.z], rot: [0, 0, mv.rotZ ?? 0] } });
      if (d.locks && refKey in d.locks) {
        const lv = d.locks[refKey];
        found.push({ kind: 'lock', shared: lv, fact: { t: 'lock', level: lv === null || lv === undefined ? 0 : Math.max(1, Math.min(1000, Math.round(Math.abs(lv)))) } });
      }
      if (found.length === 0) { report.atDefault.push({ cellKey: cell.cellKey, refKey, id }); continue; }
      const listings = tables.byTarget.get(id) ?? [];
      const ov = overrides[`${cell.cellKey}|${refKey}`] ?? overrides[`${cell.cellKey.toLowerCase()}|${refKey}`];

      // Highest rank first: a ref holds one fact, the highest (RANK).
      found.sort((a, b) => RANK[b.fact.t] - RANK[a.fact.t]);
      for (const f of found) {
        const { ops } = opsOf(f.kind, f.shared);
        const cands = listings.filter((l) => ops.includes(l.op));
        const ch: Change = {
          cellKey: cell.cellKey, refKey, id, kind: f.kind, shared: f.shared, fact: f.fact,
          candidates: cands.map(describe), attributed: [], outcome: 'migrate',
        };
        if (typeof ov === 'object' && ov && Array.isArray(ov.chars)) {
          for (const c of ov.chars) if (docs.has(c)) ch.attributed.push({ charId: c, name: nameOf(c), via: 'override' });
        } else if (cands.length) {
          for (const [charId, doc] of docs) {
            const via = attributeVia(listings, f.kind, f.shared, doc.journal, doc.globals);
            if (via) ch.attributed.push({ charId, name: nameOf(charId), via });
          }
        }
        if (ch.attributed.length === 0) {
          if (ov === 'restore') { ch.outcome = 'unattributable-restore'; ch.reason = 'override: restore'; }
          else if (ov === 'keep') { ch.outcome = 'override-keep'; ch.reason = 'override: keep'; }
          else if (cands.length === 0) {
            ch.outcome = 'shared';
            ch.reason = `no quest effect (${ops.join('/')}) on ${id} in the tables: not quest-caused, stays shared`;
          } else {
            ch.outcome = o.unattributable === 'restore' ? 'unattributable-restore' : 'unattributable-keep';
            ch.reason = cands.some((l) => l.quest !== undefined)
              ? 'no character has reached a stage listing it'
              : 'listed only as unattributed (gated by globals/conditions no character doc proves)';
          }
        } else if (ov === 'keep') {
          ch.outcome = 'override-keep'; ch.reason = 'override: keep';
        } else {
          for (const a of ch.attributed) {
            const cur = docs.get(a.charId)?.facts?.[cell.cellKey]?.[refKey];
            if (cur && (cur.t === f.fact.t ? true : RANK[f.fact.t] <= RANK[cur.t])) {
              a.result = cur.t === f.fact.t && JSON.stringify(cur) === JSON.stringify(f.fact) ? 'noop' : 'kept-existing';
              continue;
            }
            if (setFact(store, a.charId, cell.cellKey, refKey, f.fact)) { a.result = 'write'; factsWritten++; }
            else { a.result = 'cap'; report.capHits.push({ charId: a.charId, name: a.name, cellKey: cell.cellKey, refKey }); }
          }
          if (ch.attributed.some((a) => a.result === 'cap')) {
            ch.outcome = 'cap-blocked';
            ch.reason = 'a fact cap refused at least one attributed character: the shared change is kept so they do not lose it';
          }
        }
        if (ch.outcome === 'migrate' || ch.outcome === 'unattributable-restore') {
          restoreBase(d, f.kind, refKey);
          cell.dirty = true;
          ch.restored = true;
        }
        report.changes.push(ch);
      }
    }
  }

  for (const c of report.changes) report.totals[c.outcome] = (report.totals[c.outcome] ?? 0) + 1;
  report.totals['changes'] = report.changes.length;
  report.totals['atDefault'] = report.atDefault.length;
  report.totals['capHits'] = report.capHits.length;

  if (!o.apply) return report;

  // Phase 1: facts. Phase 2: the shared restore. See the header for why this order.
  writeTx(players, () => { for (const k of dirtyChars) writeFullDoc(players, k, docs.get(k)!); }); // the server splits it again
  if (o.crashAfterFacts) throw new Error('crashAfterFacts (test hook)');
  const updCell = world.prepare('UPDATE cells SET doc = ? WHERE cellKey = ?');
  writeTx(world, () => { for (const c of cells) if (c.dirty) updCell.run(JSON.stringify(c.doc), c.cellKey); });
  const restored = report.changes.filter((c) => c.restored).length;
  report.applied = { factsWritten, charactersWritten: dirtyChars.size, refsRestored: restored };
  return report;
}

/** Character display names from accounts.db (read-only; a doc before chargen has no appearance). */
function accountNames(path: string): Map<string, string> {
  const out = new Map<string, string>();
  if (!existsSync(path)) return out;
  try {
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      for (const r of db.prepare('SELECT doc FROM accounts').all() as { doc: string }[]) {
        for (const c of (JSON.parse(r.doc) as { characters?: { id?: string; name?: string }[] }).characters ?? []) {
          if (typeof c.id === 'string' && typeof c.name === 'string') out.set(c.id, c.name);
        }
      }
    } finally { db.close(); }
  } catch { /* names are cosmetic in the report */ }
  return out;
}

function writeTx(db: DatabaseSync, fn: () => void): void {
  db.exec('BEGIN IMMEDIATE');
  try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
}

function restoreBase(d: CellDoc, kind: ChangeKind, refKey: string): void {
  switch (kind) {
    case 'disabled': case 'enabled': if (d.enabled) delete d.enabled[refKey]; break;
    case 'dead': if (d.actorDeaths) delete d.actorDeaths[refKey]; break;
    case 'deleted': d.deleted = d.deleted.filter((k) => k !== refKey); break;
    case 'moved': delete d.moved[refKey]; break;
    case 'lock': delete d.locks[refKey]; break;
  }
}

// ---------------------------------------------------------------------------------------------
// Text report and CLI.

export function formatReport(r: Report): string {
  const out: string[] = [];
  out.push(`OT3-276 quest-fact migration: ${r.mode}${r.mode === 'dry-run' ? ' (nothing written)' : ''}`);
  out.push(`players.db ${r.playersDb} (${r.characters} characters); world.db ${r.worldDb} (${r.cellDocs} cell docs); ${r.phaseRefs} phase-relevant refs in the tables (keyed into ${r.contentList.join(',')})`);
  if (r.backup) out.push(`backup: ${r.backup.dir}\n  restore: ${r.backup.restore}`);
  if (r.drill) out.push(`restore drill: ${r.drill.ok ? 'OK' : 'FAILED'} (${r.drill.rows} rows compared)${r.drill.mismatches.map((m) => `\n  ${m}`).join('')}`);
  if (r.mode === 'restore-drill') return out.join('\n');
  let lastCell = '';
  for (const c of [...r.changes].sort((a, b) => a.cellKey.localeCompare(b.cellKey) || a.refKey.localeCompare(b.refKey))) {
    if (c.cellKey !== lastCell) { out.push(`\n[${c.cellKey}]`); lastCell = c.cellKey; }
    out.push(`  ${c.refKey} ${c.id}: ${c.kind} ${JSON.stringify(c.shared)} -> fact ${JSON.stringify(c.fact)}  => ${c.outcome}${c.restored ? (r.mode === 'apply' ? ' (base restored)' : ' (base would be restored)') : ''}`);
    out.push(`    candidates: ${c.candidates.length ? c.candidates.join('; ') : 'none'}`);
    if (c.attributed.length) {
      out.push(`    attributed: ${c.attributed.map((a) => `${a.charId}${a.name ? ` "${a.name}"` : ''} via ${a.via}${a.result ? ` [${a.result}]` : ''}`).join(', ')}`);
    }
    if (c.reason) out.push(`    why: ${c.reason}`);
  }
  if (r.capHits.length) {
    out.push('\nfact caps hit (shared change kept for these refs):');
    for (const h of r.capHits) out.push(`  ${h.charId}${h.name ? ` "${h.name}"` : ''}: ${h.cellKey} ${h.refKey}`);
  }
  if (r.skippedStamped.length) {
    out.push(`\nNOT READ (stamped with another content list; --apply refuses until the server has loaded them): ${r.skippedStamped.join(', ')}`);
  }
  out.push(`\nphase-relevant refs in cell docs already at the content default (nothing to do): ${r.atDefault.length}`);
  out.push(`totals: ${Object.entries(r.totals).map(([k, v]) => `${k}=${v}`).join(' ')}`);
  if (r.applied) out.push(`applied: ${r.applied.factsWritten} facts on ${r.applied.charactersWritten} characters, ${r.applied.refsRestored} shared changes restored`);
  if (r.changes.length === 0) out.push('nothing to do.');
  return out.join('\n');
}

function cli(argv: string[]): number {
  logToStderr();
  const opt = (k: string) => { const i = argv.indexOf(k); return i === -1 ? undefined : argv[i + 1]; };
  const flag = (k: string) => argv.includes(k);
  const data = opt('--data');
  if (!data || flag('--help')) {
    console.error('usage: node --import tsx tools/migrate-quest-facts.ts --data <dir> [--shared <dir>] --tables <dir> '
      + '[--json] [--unattributable keep|restore] [--overrides <file>] [--content-list <a,b,...>] [--restore-drill|--apply] [--backup-dir <dir>]');
    return 2;
  }
  const un = opt('--unattributable') ?? 'keep';
  if (un !== 'keep' && un !== 'restore') { console.error('--unattributable must be keep or restore'); return 2; }
  try {
    const r = migrate({
      data: resolve(data), ...(opt('--shared') ? { shared: resolve(opt('--shared')!) } : {}),
      tables: resolve(opt('--tables') ?? envValue('PHASE_TABLES') ?? 'phase-tables'),
      apply: flag('--apply'), restoreDrill: flag('--restore-drill'),
      ...(opt('--backup-dir') ? { backupDir: opt('--backup-dir')! } : {}),
      unattributable: un, ...(opt('--content-list') ? { contentList: opt('--content-list')!.split(',') } : {}),
      ...(opt('--overrides') ? { overrides: opt('--overrides')! } : {}),
    });
    console.log(flag('--json') ? JSON.stringify(r, null, 2) : formatReport(r));
    return 0;
  } catch (e) {
    console.error(`migrate-quest-facts: ${e instanceof Error ? e.message : String(e)}`);
    return e instanceof LiveStoreError ? 3 : 1;
  }
}

// OT3-278: also by NAME. Bundled into dist/tools/ (esbuild.mjs), repair-fact-keys carries this
// module inside it and both share the bundle's import.meta.url, so the URL test alone would run
// BOTH tools' cli from either bundle.
export const isMainModule = (url: string, argv1: string | undefined): boolean =>
  url === pathToFileURL(argv1 ?? '').href && /(^|[\\/])migrate-quest-facts\.[cm]?[jt]s$/.test(argv1 ?? '');
if (isMainModule(import.meta.url, process.argv[1])) process.exitCode = cli(process.argv.slice(2));
