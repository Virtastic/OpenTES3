// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-305: A DATA DIR AS AN OLDER BUILD OF THIS BRANCH WROTE IT. A test helper, not a test, never shipped.
//
// The old build's own code writes it: `git archive <commit>` of server/src (+ its test helpers) is
// extracted into a temp dir, linked to the current node_modules, and test/fixtures/oldbuild.mjs runs
// there (see that file). Nothing is hand-shaped except the inputs a real world would have produced
// by play: journals, shared cell changes, facts from kill credit. SYNTHETIC DATA ONLY.
//
// Layout = the gateway's: <root>/{accounts,players,...}.db shared, <root>/worlds/<worldId>/world/world.db.
import { tmpDir } from './tmpdirs';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Fact } from '../src/phase/facts';
import type { PlayerDoc } from '../src/persist/playerstore';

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
  w('phase-cells.json', {}); w('phase-stages.json', {});
  // The hunter of NEW_SINCE_LIVE_CELLS is a counted one: else the visit of the untouched world takes him away as his owner leaves, and the other does not.
  w('script-classes.json', { rh_hunt: { run: 'client', attachedTo: ['rh_assassin'], analysis: { onDeath: true, globalsRead: ['rh_left'], globalsWritten: ['rh_left'] } } });
  w('story-kills.json', {});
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
  const dir = tmpDir(`omw-oldtree-${commit}-`);
  // What the newer builds' sources and helpers also import (an older commit does not have them).
  const extra = ['server/test/tmpdirs.ts', 'server/tools/tables-schema.json']
    .filter((f) => spawnSync('git', ['-C', REPO, 'cat-file', '-e', `${commit}:${f}`]).status === 0).join(' ');
  const tar = spawnSync('sh', ['-c', `git -C "${REPO}" archive ${commit} server/src server/test/helpers.ts ${extra} server/config.default.toml server/package.json | tar -x -C "${dir}"`], { encoding: 'utf8' });
  if (tar.status !== 0) throw new Error(`git archive ${commit} failed: ${tar.stderr}`);
  symlinkSync(realpathSync(join(SERVER, 'node_modules')), join(dir, 'server', 'node_modules'));
  cpSync(join(HERE, 'fixtures', 'oldbuild.mjs'), join(dir, 'server', 'test', '__oldbuild.mjs'));
  mkdirSync(join(dir, 'server', 'test', 'fixtures'), { recursive: true });
  cpSync(join(HERE, 'fixtures', 'livebuild.mjs'), join(dir, 'server', 'test', 'fixtures', 'livebuild.mjs'));
  treeCache.set(commit, join(dir, 'server'));
  return join(dir, 'server');
}

export function runOld(commit: string, cmd: 'gen' | 'read', spec: Record<string, unknown>): Record<string, unknown> {
  const tree = oldTree(commit);
  const work = tmpDir('omw-oldrun-');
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
  const base = tmpDir('omw-upgrade-');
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

// ------------------------------------------------------------------------------------------
// OT3-2120: THE BUILD THAT IS LIVE (play.opentes3.com), and a world people played on it. The driver
// (fixtures/livebuild.mjs) runs under either build, so what a character is told on coming back can be
// compared between them.

/** What may lie on the live server when January comes: the Christmas release, or the newest update on it (it holds the one before).
 *  OT3_LIVE_COMMIT names others, with commas between. */
export const LIVE_COMMITS = (process.env.OT3_LIVE_COMMIT ?? '40fbfa0f6,927852c2e').split(',').map((c) => c.trim()).filter(Boolean);
export const LIVE_COMMIT = LIVE_COMMITS[0]!;
/** What was live before Christmas (hotfix 13). Only tools/after-rollback.mjs is still tried on it: it gives back what its limits took. */
export const BEFORE_CHRISTMAS = '8093645c';
export const LIVE_ACCOUNTS = ['ava', 'bram', 'cleo', 'dmitri'] as const;

const gold = (n: number) => [{ id: 'gold_001', n }];
/** State that takes hours of play, in the shape 8093645c's own types give it (persist/playerstore.ts
 *  PlayerDoc, persist/cellstore.ts CellDoc). `@ava` is ava's character id. */
export const LIVE_PLANT_PLAYERS: Record<string, Record<string, unknown>> = {
  ava: {
    facts: { [SN]: {
      [K(100, 1)]: { t: 'dead' }, [K(101, 1)]: { t: 'disabled' }, [K(9401, 1)]: { t: 'forked', id: 'f-ava-1' },
      [K(9402, 1)]: { t: 'moved', cell: XC, pos: [1, 2, 3], rot: [0, 0, 1], id: 'e-ava-1' },
      [K(9403, 1)]: { t: 'moved', cell: XC, pos: [4, 5, 6], rot: [0, 0, 1] },
      [K(9404, 1)]: { t: 'lock', level: 0, items: { 'p_restore_health_s': 1 } }, [K(9405, 1)]: { t: 'invDelta', items: { 'iron dagger': -1 } },
    } },
    kills: { rh_mudcrab: 2, rh_fargoth: 1 }, timeOffsetHours: 31.5,
    dispositions: { [K(9001, 1)]: { cellKey: SN, d: 65, m: 12 } }, corprus: { w: 3, next: 900 },
    questLoot: [`${SN}|${K(9300, 1)}|rh_quest_item`], questLootOwed: [{ cell: SN, ref: K(9300, 1), items: ['rh_quest_item2'], due: 4_000_000_000_000 }],
    creditedItems: ['info:123|rh_ring'], claims: ['daily:2026-12-20'], explored: ['-2,-9', '-2,-8'],
    shrines: [{ cellKey: XC, x: 1, y: 2, z: 3, ex: 4, ey: 5 }], settlement: { name: 'Balmora', cellKey: '-3,-2', x: 1, y: 2, z: 3 },
    lastDoor: { cellKey: SN, x: 7, y: 8, z: 9 }, weatherOverrides: { modRegions: { 'red mountain region': [0, 0, 0, 0, 0, 0, 100, 0, 0, 0] } },
    lootWindows: { rh_sword: { until: 4_000_000_000_000, party: ['@bram'] } },
  },
  bram: { facts: { [SN]: { [K(9401, 1)]: { t: 'forked', id: 'f-ava-1' } } } },
  dmitri: { stats: { reputation: 4 }, factions: { 'mages guild': { rank: 2, reputation: 25 } }, factionsUnverified: { 'mages guild': 1 }, bounty: 15 },
};
export const LIVE_PLANT_CELLS: { cellKey: string; doc: Record<string, unknown> }[] = [
  { cellKey: SN, doc: {
    placed: {
      'n:5001': { netId: 5001, recordId: 'rh_assassin', cellKey: SN, x: 1, y: 2, z: 3, rotZ: 0, count: 1, byId: 1, actor: true, owner: { charId: '@ava', at: 4_000_000_000_000 } },
      'n:5002': { netId: 5002, recordId: 'iron dagger', cellKey: SN, x: 4, y: 5, z: 6, rotZ: 0, count: 1, byId: 2, byAccount: 'bram', state: { condition: 12 } },
    },
    traps: { [K(9106, 1)]: true }, deleted: [K(9107, 1)],
    taken: { [K(9108, 1)]: ['@ava', '@cleo'] }, unlocked: { [K(9102, 1)]: ['@ava'] }, disarmed: { [K(9109, 1)]: ['@bram'] },
    follows: { [K(9402, 1)]: { charId: '@ava' } },
    awayActors: { [K(9406, 1)]: { cell: XC, x: 1, y: 2, z: 3, rotZ: 0 } },
    actorDeaths: { [K(9407, 1)]: { deathNo: 1, atH: '#now', reset: true }, [K(9408, 1)]: { deathNo: 2, atH: '#now', openWorld: true, paced: true } },
    forkCorpses: { [K(100, 1)]: { items: gold(7), stateSeq: 2, origin: gold(7), chars: ['@ava'], at: 4_000_000_000_000,
      views: { '@ava': { items: gold(3), stateSeq: 3 } } } },
    containers: {
      [K(9201, 1)]: { items: [{ id: 'p_restore_health_s', n: 4 }], stateSeq: 9, origin: [{ id: 'p_restore_health_s', n: 5 }], gold: 120, goldOrigin: 500, goldRestockAt: 1000,
        purses: { '@ava': { gold: 40, restockAt: 1000 } }, restock: [{ id: 'p_restore_health_s', n: 5 }], soldSeen: ['iron boots'], fixedOutAt: { 'iron dagger': 700 },
        levStock: [{ l: 'random_potion', n: 2, got: [{ id: 'p_restore_health_s', n: 1 }] }] },
      [K(9202, 1)]: { items: [{ id: 'flora_kreshweed', n: 1 }], stateSeq: 4, origin: [{ id: 'flora_kreshweed', n: 1 }], organic: true,
        views: { '@bram': { items: [], stateSeq: 5, atH: 800, roll: [{ id: 'flora_kreshweed', n: 1 }] } } },
      [K(9203, 1)]: { items: [], stateSeq: 1, stash: true, views: { '@cleo': { items: [{ id: 'iron_longsword', n: 1, st: [{ n: 1, condition: 77 }] }], stateSeq: 6 } } },
    },
  } },
  { cellKey: XC, doc: { visitors: { [K(9406, 1)]: { from: SN, x: 1, y: 2, z: 3, rotZ: 0 } }, actorOverrides: { actors: [{ ref: ref0(9500), x: 1, y: 2, z: 3, rotZ: 0, hp: 20 }] } } },
];
function ref0(index: number): { index: number; contentFile: number } { return { index, contentFile: 1 }; }

/** State of the Christmas release that 8093645c did not have yet: laid over what was played, through the live build's own stores. */
export const CHRISTMAS_PLAYERS = {
  ava: {
    scriptTargets: { rh_timer: 'rh_fargoth' }, itemVars: { rh_ring: { state: 2 } },
    openMenus: { rh_fargoth: { topic: 'little secret', info: '123', quest: 'rh_qa', stage: 20, item: 'rh_gem', left: 0 } }, mapShown: ['rh shrine'],
    escortWaits: { [K(9402, 1)]: { home: SN, at: { cell: XC, x: 1, y: 2, z: 3, rotZ: 0 }, walk: 'abcdefabcdef' } }, // walk: finding 1929
    escortGuests: { [K(9403, 1)]: { home: SN, joined: true } },
    walkOrders: { [K(9404, 1)]: { cell: SN, args: { package: 'travel', x: 1, y: 2, z: 3 }, script: 'rh_walk', at: { x: 4, y: 5, z: 6, rotZ: 0 } } }, // finding 1476: a rollback only leaves the walk unfinished
    followerPacks: { [K(9402, 1)]: { home: SN, items: [{ id: 'iron dagger', n: 1 }], stateSeq: 3, origin: [] } },
    respawnDue: { [K(100, 1)]: { cell: SN, atH: 4_000_000 } }, owedSpawns: { rh_boss: { cellKey: SN, x: 1, y: 2, z: 3 } }, calms: { rh_guard: 0 },
    creditedItems: ['script:rh_stone|global:rh_stones'],
    wornRolls: [{ s: 12, e: 0, m: 20 }], // finding 916
    wornNth: [{ s: 16, k: 2 }], // finding 1523: a rollback only forgets which of two
    openTakes: [{ c: SN, r: K(9410, 1), id: 'rh_pearl', n: 1, b: 0 }], // finding 915: only a killed server leaves one
    calledOut: { [K(100, 1)]: { cell: EMPTY_CELL, script: 'rh_fight', stages: { rh_qa: 0 } } }, // finding 1378: a rollback only leaves the opponent calm
    given: ['rh_mule'], // finding 1431
    unheard: { [K(9405, 1)]: 'rh_qa' }, // finding 2272: a rollback only takes a refused talk for the first one, as the live build always did
    madeOf: { [K(100, 1)]: [{ kind: 'stat', args: { stat: 'strength', op: 'mod', value: -40 }, script: 'rh_fight' }] }, // finding 2260: a rollback only leaves the opponent as strong as his record
    deathScenes: [{ cell: SN, ref: K(9403, 1), rec: 'rh_writ', at: { x: 1, y: 2 }, had: { rh_qa: 10 } }, { cell: SN, ref: K(9404, 1), rec: 'rh_writ2', done: true }], // finding 1430
    movies: { 'mw_end.bik': { at: 0, n: 3 } }, // finding 1306
    gives: [{ k: 'rh_g1', id: 'rh_glove', n: 1 }], raises: [{ k: 'rh_r1', add: { reputation: 5 } }], spellsGone: ['rh_ataxia'], standings: [{ k: 'rh_s1', at: 1, factionId: 'rh_guild', rank: 2, add: { k: 'rh_s1', q: 'rh_q', i: 10, rank: 1, reputation: 5 } }], // finding 1381: counted in the pack and the numbers already
    huntsSeen: true, // finding 2125
    stoodUp: { [K(9405, 1)]: [{ id: 'iron dagger', n: 1 }] }, // finding 2212: a rollback only leaves his own things on his next body too
    lawTalk: { key: K(100, 1), at: 1, left: true }, // finding 1440: a rollback only refuses the fine, as before
  },
  bram: { stats: { attributes: { strength: 125 }, skills: { sneak: 120 } } }, // vampire, Bittercup (finding 360)
} satisfies Record<string, Partial<PlayerDoc>>;
/** Parts of a fact that came with it: who a script killed lies there (findings 1490, 1491), what an effect left under another
 *  (760), a move within the cell (763), an actor lent by a friend's world (762). */
export const CHRISTMAS_FACTS = { [SN]: {
  [K(9420, 1)]: { t: 'dead', lies: { cell: EMPTY_CELL, pos: [1, 2, 3], rot: [0, 0, 1], items: { rh_gem: 1, rh_ring: -1 } } },
  [K(9421, 1)]: { t: 'dead', lies: {} },
  [K(9422, 1)]: { t: 'disabled', under: { t: 'enabled' } },
  [K(9423, 1)]: { t: 'moved', cell: SN, pos: [4, 5, 6], rot: [0, 0, 2], here: true },
  [K(9424, 1)]: { t: 'enabled', lent: true },
  [K(9425, 1)]: { t: 'dead' }, [K(9426, 1)]: { t: 'dead' },
} } satisfies PlayerDoc['facts'];
/** Finding 1840: a killer's body with what there is one of, ten days old. */
function oldBody(): Record<string, unknown> {
  return { items: [{ id: 'rh_only', n: 1 }], stateSeq: 2, origin: [{ id: 'rh_only', n: 1 }], chars: ['@ava'], at: Date.now() - 10 * 24 * 3600_000 };
}
export const CHRISTMAS_CELLS: { cellKey: string; doc: Record<string, unknown> }[] = [
  { cellKey: SN, doc: {
    placed: { 'n:5003': { netId: 5003, recordId: 'iron boots', cellKey: SN, x: 1, y: 2, z: 3, rotZ: 0, count: 1, byId: 2, byAccount: 'cleo', stolen: { from: '@cleo', marks: [{ item: 'iron boots', owner: 'arrille', count: 1 }] } } },
    stuckArrows: { [K(9407, 1)]: { '@bram': { 'iron arrow': 2 } } },
    leftOn: { [K(9407, 1)]: { '@ava': [{ id: 'rh_heavy', n: 2 }] }, [K(9409, 1)]: { '@ava': [{ id: 'rh_glove', n: 1 }] } }, // finding 1721: a rollback only does not show what they had put on the body
    forkCorpses: { [K(100, 1)]: { gifts: { '@ava': ['rh_gift'] } }, [K(9425, 1)]: oldBody(), [K(9426, 1)]: oldBody() }, // finding 1840
    actorDeaths: { [K(9407, 1)]: { paid: { '@ava': ['rh_quest_item'] }, gifts: { '@ava': { rh_dust: 1 } } } }, // findings 1841, 1621: a rollback only leaves the gift waiting
    farBodies: { [K(9408, 1)]: { '@ava': { from: EMPTY_CELL, x: 1, y: 2, z: 3, rotZ: 0, at: 1 } } }, // finding 1143: a rollback only stops showing the body
    drawnOff: { [K(9425, 1)]: 1 }, // finding 1472: a rollback only leaves them where a fight drew them
  } },
];

/** What this build writes and the Christmas release (40fbfa0f6) has never heard of, and what a rollback does with it (docs/OPS-RECOVERY.md section 9). By type and
 *  by place in it; a part of a new part goes with it. A part added later belongs here and, laid down, below (upgraderehearsal.test.ts finds what is missing). */
export const NEW_PARTS: Record<string, Record<string, string>> = {
  PlayerDoc: {
    spawnAsks: 'finding 2528: the hunter comes when this build is back',
    lastTalk: 'OT3-3517: forgotten meanwhile',
    undoneTakes: 'finding 1559: only forgotten meanwhile',
    clockSeenH: 'finding 748: the days away count again', awayHours: 'the same',
    corprusSeenH: 'finding 2678: kept, not read: Corprus worsens for the days away there, as it did before. Back on this build the next worsening may come up to a day late, once',
    exited: 'finding 2780: kept, and no login takes it off there: back on this build after a crash there, whoever was inside has no place kept once, as nobody had before',
    barClaims: 'finding 2601: kept, not read: a potion drunk on a dead line is lost there, as before; pages of this build number their changes on from it',
    carried: 'finding 2685: kept, not read: the money of the errand stays with them there',
    fell: 'findings 2695, 2696: kept, not read: whoever lost the bride stays without her there, unless her two hours ran already: those end there as well. Forward again an old word may stand beside a newer death, if she stood up there: "other" is written then, so she rises once more, whoever killed her; "own" never stood up',
    handing: 'finding 2514: kept, not read: a page that lost its line in the second it handed something over may still use it there, as before',
    'deathScenes.again': 'finding 2595: not laid down: a death opened again is played there as any other, and its row loses the word: with unreadDeaths = "apply" it may be shown once more',
    'settlement.inside': 'finding 2804: kept until the next town door; the dead stand up outside, as before', 'settlement.before': 'finding 2805: the same, in the room they died in',
    wolfEnded: 'finding 2501: nobody takes it off meanwhile, so a later night as a wolf may end early once',
    'gains.srv': 'OT3-2586: the page is not told again', 'owed.behind': 'finding 915: an open pickup may count as missing',
    'deathWait.untold': 'finding 2600: not laid down: only beside a body at 0 health, and any stored death ends in waiting and standing up again there',
  },
  PlacedObject: {
    'owner.tag': 'OT3-3423: who of a party that has parted sees it', 'owner.k': 'finding 2528: goes with spawnAsks',
    'owner.reading': 'finding 1555: a hunter that fell as the server stopped; the updates know it',
  },
  CellDoc: {
    fought: 'OT3-3268: a bystander may be greeted for a fight they only watched',
    soldLeft: 'finding 2622: kept, not read: what was sold to a trader who died waits until this build is back',
    'actorDeaths.kept': 'finding 2620: not laid down: only beside a summoned body that outlived its simulator',
    homes: 'finding 2363: everybody sees the thing, as before', homesBy: 'the same',
    'follows.followTo': 'finding 1064: the walk has no end',
  },
  FollowerPack: {
    laid: 'finding 2558: a friend\'s thing on a dead companion lies on two bodies and can be taken from both', laidWith: 'the same', id: 'the same',
    at: 'finding 2932: kept, not read: a companion whose emptied body has been cleared away may stand up again there, as before',
    was: 'finding 2559: LOST FOR GOOD once a companion\'s pack of that character is written there: tools/before-rollback.mjs',
  },
  SavedTake: { st: 'OT3-3793: a pickup the killed server had not booked yet comes into the pack without its wear, charge or soul, as every one does there' },
  RespawnDue: { need: 'finding 2742: not laid down: Krish stands up there also when he is not needed any more' },
  DeathScene: { again: 'finding 2595: as in PlayerDoc' },
  EscortWait: { followTo: 'finding 1064: the walk has no end' },
};
export const NEW_SINCE_LIVE_PLAYERS = {
  ava: {
    spawnAsks: [{ k: 'a.1', rec: 'rh_hunter', cellKey: SN, x: 1, y: 2, z: 3, n: 1 }], lastTalk: { ref: K(100, 1), at: 1 },
    undoneTakes: [{ c: SN, r: K(9410, 1), id: 'rh_pearl', n: 1, b: 0 }], clockSeenH: 4_000_000, awayHours: 48, corprusSeenH: 40, exited: true, wolfEnded: true, fell: { 'falura llervu': 'own', 'nartise arobar': 'other' },
    handing: [{ at: Date.now(), items: [{ id: 'rh_pearl', n: 1 }] }],
    settlement: { before: { cellKey: 'RH Town, Hall', x: 1, y: 2, z: 3 } }, carried: { rh_dues: { n: 100, back: true } }, barClaims: { heard: 7, life: 1 },
    followerPacks: { [K(9402, 1)]: { laid: { '@bram': { 'iron dagger': 1 } }, id: 'rhpack1' } },
    escortWaits: { [K(9402, 1)]: { followTo: { x: 1, y: 2, z: 3, duration: 0, follow: true } } },
  },
  bram: { followerPacks: { [K(9427, 1)]: { home: SN, dead: SN, at: Date.now(), items: [], stateSeq: 2, origin: [], laidWith: '@ava', id: 'rhpack2',
    was: { home: SN, items: [{ id: 'rh_keepsake', n: 1 }], stateSeq: 1, origin: [] } } } },
  dmitri: { openTakes: [{ c: '', r: '', id: 'rh_dropped', n: 1, b: 0, st: { condition: 5, charge: 3, soul: 'rat' } }] }, // finding 1500: a dropped pile. The live build saves only what lies there from the start, so it reads this as that
} satisfies Record<string, Record<string, unknown>>;
export const NEW_SINCE_LIVE_CELLS: { cellKey: string; doc: Record<string, unknown> }[] = [
  { cellKey: SN, doc: {
    fought: { [K(9406, 1)]: [{ v: 'rh_v', k: 'rh_k', by: { '@ava': Date.now() } }] },
    soldLeft: { [K(9429, 1)]: { items: [{ id: 'rh_sold', n: 2 }], own: { rh_sold: 1 } } },
    homes: { 'n:5003': '@ava' }, homesBy: { 'n:5003': '@bram' },
    follows: { [K(9402, 1)]: { followTo: { x: 1, y: 2, z: 3, duration: 0, follow: true } } },
    // Whole: this build may have taken the hunter away meanwhile, and half a row is nothing any build writes.
    placed: { 'n:5001': { netId: 5001, recordId: 'rh_assassin', cellKey: SN, x: 1, y: 2, z: 3, rotZ: 0, count: 1, byId: 1, actor: true, owner: { charId: '@ava', at: 4_000_000_000_000, tag: 'rh_tag', k: 'a.1', reading: { g: 'rh_left', n: 0 } } } },
  } },
];

/** What a player can make since Christmas and could not before (findings 907, 1120), and one that always went. */
export const MADE = {
  long: ['potion', { name: 'Long', weight: 1, value: 100, effects: [{ id: 'levitate', range: 0, area: 0, magnitudeMin: 20, magnitudeMax: 20, duration: 4000 }] }],
  soul: ['enchantment', { type: 1, cost: 10, charge: 1000, isAutocalc: false, effects: [{ id: 'firedamage', range: 1, area: 0, magnitudeMin: 5, magnitudeMax: 10, duration: 1 }] }],
  plain: ['potion', { name: 'Plain', weight: 1, value: 10, effects: [{ id: 'levitate', range: 0, area: 0, magnitudeMin: 5, magnitudeMax: 5, duration: 30 }] }],
} as const;

export interface LiveSpec extends Record<string, unknown> { root: string; tables: string }
export function liveSpec(root: string, tables: string): LiveSpec {
  return {
    root, tables, worldId: WORLD_ID, peerPassword: PEER_PASS, password: PASSWORD, list: L0, accounts: [...LIVE_ACCOUNTS],
    names: { ava: 'Ava Rel', bram: 'Bram Oth', cleo: 'Cleo Ven', dmitri: 'Dmitri Sal' },
    cells: { outdoors: SN, indoors: EMPTY_CELL },
    gamedata: ['Morrowind.esm', 'Morrowind.bsa', 'Tribunal.esm', 'Tribunal.bsa', 'Bloodmoon.esm', 'Bloodmoon.bsa'],
    kills: [['rh_mudcrab', 3]], plantPlayers: LIVE_PLANT_PLAYERS, plantCells: LIVE_PLANT_CELLS,
  };
}

/** The driver under the build `commit` ('current' = this tree). */
export function runLive<T = Record<string, unknown>>(commit: string, cmd: 'play' | 'look' | 'resume' | 'plant', spec: Record<string, unknown>): T & { ok: boolean; error?: string } {
  const tree = commit === 'current' ? SERVER : oldTree(commit);
  const work = tmpDir('omw-liverun-');
  const specPath = join(work, 'spec.json'), outPath = join(work, 'out.json');
  writeFileSync(specPath, JSON.stringify(spec));
  const r = spawnSync(process.execPath, ['--import', 'tsx', 'test/fixtures/livebuild.mjs', cmd, specPath, outPath],
    { cwd: tree, encoding: 'utf8', timeout: 300_000, env: { ...process.env, OMW_LOG_LEVEL: 'warn' } });
  if (r.status !== 0 || !existsSync(outPath)) throw new Error(`${commit} ${cmd} failed (${r.status}):\n${r.stderr.slice(-4000)}\n${r.stdout.slice(-3000)}`);
  const out = JSON.parse(readFileSync(outPath, 'utf8')) as T & { ok: boolean; error?: string };
  if (!out.ok) throw new Error(`${commit} ${cmd}: ${out.error}\n${r.stdout.slice(-3000)}`);
  return out;
}
