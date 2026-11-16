// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-305: A DATA DIR AS AN OLDER BUILD OF THIS BRANCH WROTE IT. A test helper, not a test, never shipped.
//
// The old build's own code writes it: `git archive <commit>` of server/src (+ its test helpers) is
// extracted into a temp dir, linked to the current node_modules, and test/fixtures/oldbuild.mjs runs
// there (see that file). Nothing is hand-shaped except the inputs a real world would have produced
// by play: journals, shared cell changes, facts from kill credit. SYNTHETIC DATA ONLY.
//
// Layout = the gateway's: <root>/{accounts,players,...}.db shared, <root>/worlds/<worldId>/world/world.db.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Fact } from '../src/phase/facts';

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER = resolve(HERE, '..');
const REPO = resolve(SERVER, '..');

/** The newest build before the phase tables were re-keyed (a1d0e331): /quest set effects writes scanner keys. */
export const OLD_COMMIT = process.env.OT3_OLD_COMMIT ?? '250907dd';
/** The oldest build of the window (v2 fresh-data-dir baseline): no facts at all, older schemas. */
export const OLDEST_COMMIT = '5b4ae1cf';
/** The week the v2 test server was set up (2026-11-08/09): snapshots and kill table, no facts yet. */
export const SETUP_WEEK_COMMIT = '0583a85f';
/** Builds before per-character facts (OT3-263, 2026-11-11): their docs never held any. */
export const NO_FACT_COMMITS = new Set([OLDEST_COMMIT, SETUP_WEEK_COMMIT]);

export const WORLD_ID = 'w1';
export const PEER_PASS = 'rehearsal-peer';
export const PASSWORD = 'hunter22';
/** The content list as the engine numbers it (builtin.omwscripts = 0). */
export const L0 = ['builtin.omwscripts', 'Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm', 'mp.omwscripts'];
/** The same with a file inserted before Morrowind.esm (an engine/mod .omwscripts). */
export const L1 = ['builtin.omwscripts', 'extra.omwscripts', 'Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm', 'mp.omwscripts'];
export const SCAN_ORDER = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'];

export const SN = '-2,-9';                      // exterior with Morrowind.esm phase refs
export const MH = 'Mournhold, Great Bazaar';    // Tribunal phase ref
export const SO = 'Solstheim, Thirsk';          // Bloodmoon phase ref
export const XC = 'Balmora, Guild of Mages';    // no phase refs at all
export const EMPTY_CELL = 'Pelagiad, Halfway Tavern';
/** OT3-508: pickups the old build holds inline in SN's doc (refKey -> charIds, in the order taken). */
export const FIXTURE_TAKEN: Record<string, string[]> = { 'c:105:1': ['taker-one', 'taker-two'], 'c:106:2': ['taker-one'] };

/** Scanner-keyed phase-refs.json (Morrowind.esm = 0, Tribunal.esm = 1, Bloodmoon.esm = 2). */
export const RAW_REFS: Record<string, Record<string, { id: string; ops: string[]; stages: string[] }>> = {
  [SN]: {
    'c:100:0': { id: 'rh_fargoth', ops: ['kill'], stages: ['rh_qa:10'] },
    'c:101:0': { id: 'rh_guard', ops: ['disable'], stages: ['rh_qa:20'] },
    'c:102:0': { id: 'rh_door', ops: ['unlock'], stages: ['rh_qb:10'] },
    'c:103:0': { id: 'rh_barrel', ops: ['disable'], stages: ['rh_qa:20'] },
    'c:104:0': { id: 'rh_crate', ops: ['disable'], stages: [] },
    'c:500:1': { id: 'rh_trib2', ops: ['enable'], stages: ['rh_qt:20'] }, // a Tribunal ref placed in a Vvardenfell cell
  },
  [MH]: { 'c:200:1': { id: 'rh_trib', ops: ['disable'], stages: ['rh_qt:10'] } },
  [SO]: { 'c:300:2': { id: 'rh_bm', ops: ['kill'], stages: ['rh_qbm:50'] } },
};
export const EFFECTS = {
  stages: {
    'rh_qa:10': [{ op: 'kill', target: 'rh_fargoth' }],
    'rh_qa:20': [{ op: 'disable', target: 'rh_guard' }, { op: 'disable', target: 'rh_barrel' }],
    'rh_qb:10': [{ op: 'unlock', target: 'rh_door' }],
    'rh_qt:10': [{ op: 'disable', target: 'rh_trib' }],
    'rh_qt:20': [{ op: 'enable', target: 'rh_trib2' }],
    'rh_qbm:50': [{ op: 'kill', target: 'rh_bm' }],
  },
  unattributed: [{ op: 'disable', target: 'rh_crate', source: 'rh_cratescript', when: [{ global: 'rh_flag', cmp: 'eq', value: 1 }] }],
};

/** Writes the synthetic tables. `withLoadOrder` = a current scan (phase-load-order.json). */
export function writeTables(dir: string, withLoadOrder = true): string {
  mkdirSync(dir, { recursive: true });
  const w = (f: string, v: unknown) => writeFileSync(join(dir, f), JSON.stringify(v, null, 1));
  w('phase-refs.json', RAW_REFS);
  w('phase-ref-effects.json', EFFECTS);
  w('phase-quests.json', {
    rh_qa: { name: 'Rehearsal A', stages: [10, 20, 100] }, rh_qb: { name: 'Rehearsal B', stages: [10] },
    rh_qt: { name: 'Rehearsal T', stages: [10, 20] }, rh_qbm: { name: 'Rehearsal BM', stages: [50] },
  });
  w('phase-locks.json', { [SN]: { 'c:102:0': { level: 50 } } });
  w('phase-cells.json', {}); w('phase-stages.json', {}); w('script-classes.json', {}); w('story-kills.json', {});
  if (withLoadOrder) w('phase-load-order.json', SCAN_ORDER);
  return dir;
}

const K = (n: number, f: number): string => `c:${n}:${f}`;
const many = (n: number, from: number, fact: Fact = { t: 'disabled' }): Record<string, Fact> =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [K(from + i, 1), fact]));

/** The planted characters (account -> what their doc holds). Expectations live in the test. */
export function fixtureSpec(root: string, tables: string, commit: string, bulk = 0): Record<string, unknown> {
  const capCells: Record<string, Record<string, Fact>> = {};
  for (let c = 0; c < 20; c++) capCells[`Cap Cell ${c}`] = many(200, 1000);
  capCells[SO] = many(256, 5000); // exactly MAX_FACTS_PER_CELL: a migrated fact here is cap-blocked
  return {
    commit, root, worldId: WORLD_ID, tables, peerPassword: PEER_PASS, list: L0,
    gamedata: ['Morrowind.esm', 'Morrowind.bsa', 'Tribunal.esm', 'Tribunal.bsa', 'Bloodmoon.esm', 'Bloodmoon.bsa'],
    accounts: ['ava', 'bram', 'cleo', 'dmitri', 'eli', 'faye', 'gus'].map((a) => ({ account: a, password: PASSWORD, cell: SN })),
    extraChars: [{ account: 'ava', name: 'Ñandu Élan', ref: 'ava#2' }],
    players: [
      // played the quests herself: the shared cell changes below are hers; a global-gated effect too
      { char: 'ava', set: { journal: { rh_qa: 20, rh_qt: 10 }, globals: { rh_flag: 1 } }, name: 'Ava' },
      // staff ran `/quest set bram rh_qa 20 effects` and `rh_qt 10 effects` on the old build
      { char: 'bram', name: 'Bram', questSet: [['rh_qa', 20], ['rh_qt', 10]] },
      { char: 'cleo', name: 'Cleo' }, // fresh: base world after the migration
      // mid-quest, non-ASCII, per-character NPC state keyed by the wire
      { char: 'dmitri', name: 'Дмитрий Ñandu', set: {
        journal: { rh_qa: 10 },
        memberVars: { [SN]: { [K(100, 1)]: { rh_talked: 1 } } },
        dispositions: { [K(100, 1)]: { cellKey: SN, d: 65 }, [K(300, 3)]: { cellKey: SO, d: 40 } },
        talkedTo: [K(100, 1), K(200, 2), 'n:7'],
      } },
      // kill credit (valid wire key) AND a later /quest set (scanner key) on the same ref -> conflict;
      // a valid Morrowind.esm fact whose key is also a scanner Tribunal key -> ambiguous;
      // a key of a plugin no longer in the list (index past the end) -> unresolved
      { char: 'eli', name: 'Eli', set: { journal: { rh_qa: 10 } }, wireFacts: [
        [SN, K(100, 1), { t: 'dead' }], [SN, K(500, 1), { t: 'dead' }], [XC, K(77, 9), { t: 'disabled' }],
      ], questSet: [['rh_qa', 10]] },
      // thousands of facts, one cell at the cap; reached the Bloodmoon kill stage
      { char: 'faye', name: 'Faye', set: { journal: { rh_qbm: 50 }, facts: capCells } },
      // a scanner key AND a DIFFERENT fact under its world key: a real conflict, left for a human
      { char: 'gus', name: 'Gus', wireFacts: [[SN, K(101, 1), { t: 'enabled' }], [SN, K(101, 0), { t: 'disabled' }]] },
      // the other character on ava's account; never played the quests
      { char: 'ava#2', name: 'Ñandu Élan' },
      { char: 'empty-doc', raw: {} }, // a doc with nothing in it
    ],
    bulk: bulk > 0 ? { n: bulk, cell: SN, quest: 'rh_qa', factsEach: 20, scannerEvery: 10, scannerKey: K(100, 0), pad: true } : undefined,
    kills: [['rh_mudcrab', 3], ['rh_cliffracer', 7]], // the M4 shared kill tally
    cells: [
      { cellKey: SN, doc: {
        actorDeaths: { [K(100, 1)]: { deathNo: 1, atH: 10 }, [K(900, 1)]: { deathNo: 1, atH: 12 } },
        enabled: { [K(101, 1)]: false, [K(901, 1)]: false },
        locks: { [K(102, 1)]: null, [K(903, 1)]: 50 },
        moved: { [K(103, 1)]: { x: 1, y: 2, z: 3, rotZ: 0.5 }, [K(902, 1)]: { x: 4, y: 5, z: 6, rotZ: 0 } },
        deleted: [K(104, 1), K(904, 1)],
        containers: { [K(950, 1)]: { items: [{ id: 'gold_001', n: 25 }], stateSeq: 3 } },
        taken: FIXTURE_TAKEN, // OT3-508: per-character pickups, inline in the old build's doc
      } },
      { cellKey: MH, doc: { enabled: { [K(200, 2)]: false } } },
      { cellKey: SO, doc: { actorDeaths: { [K(300, 3)]: { deathNo: 1, atH: 40 } } } },
      { cellKey: XC, doc: { actorDeaths: { [K(910, 1)]: { deathNo: 2, atH: 1 } }, enabled: { [K(911, 1)]: false } } },
      { cellKey: EMPTY_CELL, doc: {} },
    ],
  };
}

const treeCache = new Map<string, string>();

/** The old build's server/ tree, extracted once per process. */
export function oldTree(commit: string): string {
  const hit = treeCache.get(commit);
  if (hit) return hit;
  const dir = mkdtempSync(join(tmpdir(), `omw-oldtree-${commit}-`));
  const tar = spawnSync('sh', ['-c', `git -C "${REPO}" archive ${commit} server/src server/test/helpers.ts server/config.default.toml server/package.json | tar -x -C "${dir}"`], { encoding: 'utf8' });
  if (tar.status !== 0) throw new Error(`git archive ${commit} failed: ${tar.stderr}`);
  symlinkSync(realpathSync(join(SERVER, 'node_modules')), join(dir, 'server', 'node_modules'));
  cpSync(join(HERE, 'fixtures', 'oldbuild.mjs'), join(dir, 'server', 'test', '__oldbuild.mjs'));
  treeCache.set(commit, join(dir, 'server'));
  return join(dir, 'server');
}

export function runOld(commit: string, cmd: 'gen' | 'read', spec: Record<string, unknown>): Record<string, unknown> {
  const tree = oldTree(commit);
  const work = mkdtempSync(join(tmpdir(), 'omw-oldrun-'));
  const specPath = join(work, 'spec.json'), outPath = join(work, 'out.json');
  writeFileSync(specPath, JSON.stringify(spec));
  const r = spawnSync(process.execPath, ['--import', 'tsx', 'test/__oldbuild.mjs', cmd, specPath, outPath],
    { cwd: tree, encoding: 'utf8', timeout: 600_000, env: { ...process.env, OMW_LOG_LEVEL: 'warn' } });
  if (r.status !== 0 || !existsSync(outPath)) {
    throw new Error(`old build ${commit} ${cmd} failed (${r.status}):\n${r.stderr.slice(-4000)}\n${r.stdout.slice(-2000)}`);
  }
  return JSON.parse(readFileSync(outPath, 'utf8')) as Record<string, unknown>;
}

export interface OldDataDir { root: string; worldDir: string; tables: string; chars: Record<string, string>; gen: Record<string, unknown>; spec: Record<string, unknown> }

/** A data dir written by build `commit`, with `bulk` extra characters. */
export function generateOldDataDir(commit = OLD_COMMIT, bulk = 0): OldDataDir {
  const base = mkdtempSync(join(tmpdir(), 'omw-upgrade-'));
  const root = join(base, 'data');
  // The old build reads the tables as scanned then (no phase-load-order.json before a1d0e331).
  const tables = writeTables(join(base, 'phase-tables-old'), false);
  const spec = fixtureSpec(root, tables, commit, bulk);
  // The oldest build predates per-character facts (OT3-263): its docs never held any.
  if (NO_FACT_COMMITS.has(commit)) {
    for (const p of spec['players'] as { set?: Record<string, unknown>; wireFacts?: unknown; questSet?: unknown }[]) {
      if (p.set) delete p.set['facts'];
      delete p.wireFacts; delete p.questSet;
    }
    const b = spec['bulk'] as { factsEach: number } | undefined;
    if (b) b.factsEach = 0;
  }
  const gen = runOld(commit, 'gen', spec);
  return { root, worldDir: join(root, 'worlds', WORLD_ID), tables, chars: gen['chars'] as Record<string, string>, gen, spec };
}
