// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-305: REHEARSAL OF THE v2 TEST SERVER'S DATA UPGRADE, on a data dir an OLDER build of this
// branch wrote (test/upgradefixture.ts runs that build's own code). SYNTHETIC DATA ONLY.
//
//   A  backup (tools/backup-sqlite.mjs, as deploy-compose.sh runs it cold) and open the backup
//   B  boot the CURRENT server: sqlite migrations + the keyspace stamp pass; (i) same content list,
//      (ii) on a copy, a list with a file inserted before Morrowind.esm; boot warning; timing
//   C  repair-fact-keys: dry run report == the planted bad keys, then --apply --backup-dir
//   D  migrate-quest-facts: dry run, then --apply; who got which fact, what stayed shared
//   E  boot again: two characters see their own cell
//   F  restore A's backup (rollback), and can the OLD build open the data the new one upgraded?
//
// Timing: UPGRADE_REHEARSAL_N=3000 node --import tsx --test test/upgraderehearsal.test.ts
// (default 300 bulk characters). Results are logged as `rehearsal.*` lines on stdout.
import { tmpDir } from './tmpdirs';
import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { startServer } from '../src/server';
import { recentLogs } from '../src/log';
import { readFullDoc, type PlayerDoc } from '../src/persist/playerstore';
import { readFullCellDoc, type CellDoc } from '../src/persist/cellstore';

import { RecordStore } from '../src/persist/recordstore';
import { NOT_FOR_THE_PAGE } from '../src/net/connection';
import { validateRecord } from '../src/core/recordschema';
import { TestClient } from './helpers';
import {
  generateOldDataDir, runOld, writeTables, OLD_COMMIT, OLDEST_COMMIT, SETUP_WEEK_COMMIT, WORLD_ID, PEER_PASS, PASSWORD,
  L0, L1, SN, MH, SO, XC, FIXTURE_TAKEN, type OldDataDir,
  LIVE_COMMITS, BEFORE_CHRISTMAS, LIVE_ACCOUNTS, CHRISTMAS_PLAYERS, CHRISTMAS_CELLS, CHRISTMAS_FACTS,
  NEW_SINCE_LIVE_PLAYERS, NEW_SINCE_LIVE_CELLS, NEW_PARTS, MADE, liveSpec, runLive,
} from './upgradefixture';

// The fixture is written by OLD builds taken from git history (`git archive <commit>`). The image build runs this suite on a copy
// of server/ with no repository: everything here is skipped there, and says so. SO BEFORE A RELEASE IT IS RUN ONCE IN A CHECKOUT.
const NOT_HERE = [OLD_COMMIT, OLDEST_COMMIT, SETUP_WEEK_COMMIT, BEFORE_CHRISTMAS, ...LIVE_COMMITS]
  .filter((c) => spawnSync('git', ['rev-parse', '--verify', '--quiet', `${c}^{commit}`], { cwd: import.meta.dirname }).status !== 0);
const NO_HISTORY = NOT_HERE.length > 0 ? `needs the git history, and it is not here: ${NOT_HERE.join(', ')}` : undefined;
const test = ((name: string, a: never, b: never) => (NO_HISTORY ? nodeTest(name, { skip: NO_HISTORY }, () => {}) : nodeTest(name, a, b))) as typeof nodeTest;

const N = Number(process.env.UPGRADE_REHEARSAL_N ?? 300);
const SERVER_DIR = join(import.meta.dirname, '..');
const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const note = (event: string, fields: Record<string, unknown>): void => { console.log(JSON.stringify({ event: `rehearsal.${event}`, ...fields })); };

// ------------------------------------------------------------------------------------------
// Dumps: logical (every row of every table) for databases, sha256 for every other file.

function dumpDb(path: string): Record<string, string[]> {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const out: Record<string, string[]> = {};
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as { name: string }[]) {
      out[name] = (db.prepare(`SELECT * FROM "${name}"`).all() as Record<string, unknown>[]).map((r) => JSON.stringify(r)).sort();
    }
    return out;
  } finally { db.close(); }
}
const isDb = (f: string): boolean => /\.(db|sqlite)$/.test(f);
function walk(dir: string, root = dir): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'gamedata' && e.name !== 'backups') out.push(...walk(p, root)); }
    else if (!/-(wal|shm|journal)$/.test(e.name) && e.name !== 'backup-status.json') out.push(relative(root, p));
  }
  return out.sort();
}
function dumpDir(root: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of walk(root)) out[f] = isDb(f) ? dumpDb(join(root, f)) : sha(fs.readFileSync(join(root, f)));
  return out;
}
function players(root: string, table = 'players'): Map<string, PlayerDoc> {
  const db = new DatabaseSync(join(root, 'players.db'), { readOnly: true });
  try {
    const rows = db.prepare(`SELECT key, doc FROM ${table}`).all() as { key: string; doc: string }[];
    // OT3-278 (a6678e21): the current build keeps a character's facts in player_facts rows, not in
    // the doc JSON. Read the doc as the game sees it (PlayerStore.loadFacts): the rows folded back
    // in, an inline copy (old build, a tool's write) taken as is, an empty `facts: {}` as none.
    const full = (r: { key: string; doc: string }): PlayerDoc => {
      const d = table === 'players' ? readFullDoc(db, r.key, r.doc) : JSON.parse(r.doc) as PlayerDoc;
      if (d.facts && Object.keys(d.facts).length === 0) delete d.facts;
      return d;
    };
    return new Map(rows.map((r) => [r.key, full(r)]));
  } finally { db.close(); }
}
function cells(root: string): Map<string, CellDoc> {
  const db = new DatabaseSync(join(root, 'worlds', WORLD_ID, 'world', 'world.db'), { readOnly: true });
  try {
    // OT3-508: the current build keeps the per-character pickups (`taken`) in taken rows, not in
    // the doc JSON. Read the doc as the game sees it: the rows folded back in.
    return new Map((db.prepare('SELECT cellKey, doc FROM cells').all() as { cellKey: string; doc: string }[]).map((r) => [r.cellKey, readFullCellDoc(db, r.cellKey, r.doc)]));
  } finally { db.close(); }
}
const withoutKeyspace = (d: PlayerDoc): PlayerDoc => { const { keyspace: _k, ...rest } = d; return rest; };
function copyDir(src: string): string {
  const dst = join(tmpDir('omw-rehearsal-copy-'), 'data');
  fs.cpSync(src, dst, { recursive: true, preserveTimestamps: true });
  return dst;
}

// ------------------------------------------------------------------------------------------
// The current server, booted as the image does (gateway layout, phase tables via OMW_PHASE_TABLES).

const TABLES = writeTables(join(tmpDir('omw-rehearsal-tables-'), 'phase-tables'), true);
const manifestOf = (list: string[]) => list.map((name, idx) => ({ name, idx, size: 1000 + idx }));

async function boot(root: string, list: string[]) {
  process.env.OMW_PHASE_TABLES = TABLES;
  const t0 = performance.now();
  const server = await startServer({
    requireGameData: false, dataDir: join(root, 'worlds', WORLD_ID), sharedDir: root, worldId: WORLD_ID, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, simPeer: { enabled: false }, limits: { loginPerMinPerIp: 100000, maxConnsPerIp: 1000 } },
  });
  const t1 = performance.now();
  let peer: TestClient | undefined;
  let t2: number;
  try { // a boot that fails half way must not leave the server open (the file would never end)
    peer = await TestClient.connect(server.port);
    peer.system = true;
    peer.hello(manifestOf(list));
    await peer.waitJson('SessionHelloOk', 120_000);
    t2 = performance.now();
    // The old build registered the peer's account: it logs in from now on.
    peer.sendJson({ t: 'SessionLoginRequest', account: 'simpeer-world', password: PEER_PASS, serverPassword: PEER_PASS });
    await peer.waitJson('SessionWelcome');
    peer.sendJson({ t: 'SessionReady' });
  } catch (err) { peer?.close(); await server.close(); throw err; }
  const close = async () => { peer!.close(); await server.close(); };
  return { server, peer, close, ms: { start: Math.round(t1 - t0), hello: Math.round(t2 - t1) } };
}

async function viewCell(port: number, account: string, characterId: string | undefined, cellKey: string, list = L0) {
  const c = await TestClient.connect(port);
  c.hello(manifestOf(list));
  await c.waitJson('SessionHelloOk');
  c.login(account, PASSWORD, characterId ? { characterId } : {});
  await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  c.sendCellChange(cellKey, 0, 0, 0);
  const body = (await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === cellKey)).value as
    { disabled: string[]; enabled: string[]; deaths: string[]; deleted: string[]; moved: Record<string, unknown>; locks: Record<string, unknown> };
  c.close();
  return body;
}

function tool(name: 'repair-fact-keys' | 'migrate-quest-facts', args: string[]): { status: number | null; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', `tools/${name}.ts`, ...args], { cwd: SERVER_DIR, encoding: 'utf8', timeout: 300_000 });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}
function backup(root: string, out: string): { status: number | null; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, ['tools/backup-sqlite.mjs', '--data', root, '--out', out, '--keep', '1000'], { cwd: SERVER_DIR, encoding: 'utf8' });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

// ------------------------------------------------------------------------------------------

let fx: OldDataDir;
let pristine: Record<string, unknown>;
let archive: string;
const C = (ref: string): string => fx.chars[ref] ?? ref;
const bulkKeys = (pred: (i: number) => boolean): string[] => Array.from({ length: N }, (_, i) => i).filter(pred).map((i) => `bulk-${String(i).padStart(5, '0')}`);

test('fixture: an old build writes the data dir', { timeout: 600_000 }, () => {
  const t0 = performance.now();
  fx = generateOldDataDir(OLD_COMMIT, N);
  note('fixture', { commit: OLD_COMMIT, root: fx.root, characters: players(fx.root).size, ms: Math.round(performance.now() - t0) });
  const p = players(fx.root);
  // The default old build stamps no keyspace; a later one (OT3_OLD_COMMIT) stamps the list it ran with.
  for (const d of p.values()) if (d.keyspace !== undefined || OLD_COMMIT === '250907dd') assert.deepEqual(d.keyspace, OLD_COMMIT === '250907dd' ? undefined : L0);
  // The old build's own `/quest set ... effects` wrote the scanner's keys: the bug being repaired.
  assert.deepEqual(Object.keys(p.get(C('bram'))!.facts![SN]!).sort(), ['c:100:0', 'c:101:0', 'c:103:0']);
  assert.deepEqual(Object.keys(p.get(C('bram'))!.facts![MH]!), ['c:200:1']);
  assert.equal(p.get(C('dmitri'))!.appearance?.name, 'Дмитрий Ñandu');
  assert.ok(players(fx.root, 'snapshots').size > 0, 'snapshots exist');
  pristine = dumpDir(fx.root);
});

test('A: backup with tools/backup-sqlite.mjs (cold), the archive opens and holds every row', { timeout: 120_000 }, () => {
  const out = join(tmpDir('omw-rehearsal-bk-'), 'backups');
  const r = backup(fx.root, out);
  assert.equal(r.status, 0, r.stderr);
  archive = join(out, fs.readdirSync(out).find((f) => f.endsWith('.tar.gz'))!);
  const x = join(tmpDir('omw-rehearsal-untar-'), 'data');
  fs.mkdirSync(x);
  assert.equal(spawnSync('tar', ['xzf', archive, '-C', x]).status, 0);
  sameBig(dumpDir(x), pristine, 'the backup holds the data dir, every row of every db (social.sqlite included)');
  note('A.backup', { archive, bytes: fs.statSync(archive).size, line: r.stdout.trim() });
});

/** Equality for whole data dirs and doc sets. On a mismatch, `assert.deepEqual` builds a Myers
 *  diff of both sides' inspect text in typed arrays outside the V8 heap. Over 309 player docs
 *  that grew without bound (~850 MB/s) until the kernel OOM-killed the box on 2026-11-15. This
 *  compares canonical JSON and, on a mismatch, reports only the first differing path. */
function sameBig(actual: unknown, expected: unknown, msg: string): void {
  const norm = (v: unknown): unknown => v instanceof Map ? Object.fromEntries([...v].map(([k, x]) => [k, norm(x)]))
    : Array.isArray(v) ? v.map(norm)
    : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, norm((v as Record<string, unknown>)[k])]))
    : v;
  const a = norm(actual), e = norm(expected);
  if (JSON.stringify(a) === JSON.stringify(e)) return;
  const first = (x: unknown, y: unknown, path: string): string => {
    if (x && y && typeof x === 'object' && typeof y === 'object') {
      const keys = [...new Set([...Object.keys(x as object), ...Object.keys(y as object)])];
      for (const k of keys) {
        const xv = (x as Record<string, unknown>)[k], yv = (y as Record<string, unknown>)[k];
        if (JSON.stringify(xv) !== JSON.stringify(yv)) return first(xv, yv, `${path}/${k}`);
      }
    }
    const cut = (v: unknown): string => { const t = JSON.stringify(v) ?? String(v); return t.length > 300 ? `${t.slice(0, 300)}…` : t; };
    return `${path || '/'}: actual ${cut(x)} expected ${cut(y)}`;
  };
  assert.fail(`${msg}: first difference at ${first(a, e, '')}`);
}

let before: Map<string, PlayerDoc>;
test('B(i): first boot of the current build on the old data, same content list', { timeout: 600_000 }, async () => {
  before = players(fx.root);
  const snapsBefore = players(fx.root, 'snapshots');
  const cellsBefore = cells(fx.root);
  const b = await boot(fx.root, L0);
  const warn = recentLogs(2000, 'players.facts_in_scanner_keyspace').at(-1);
  note('B.boot', { list: 'same', characters: before.size, ...b.ms });
  // The repair tools refuse while the server holds players.db.
  const live = tool('repair-fact-keys', ['--data', join(fx.root, 'worlds', WORLD_ID), '--shared', fx.root, '--tables', TABLES]);
  await b.close();
  assert.equal(live.status, 3, `the tool must refuse a live store: ${live.stderr}`);

  const after = players(fx.root);
  assert.equal(after.size, before.size);
  for (const [k, d] of before) {
    assert.deepEqual(after.get(k)!.keyspace, L0, `${k} stamped`);
    sameBig(withoutKeyspace(after.get(k)!), withoutKeyspace(d), `${k}: nothing but the stamp changed`);
  }
  const snaps = players(fx.root, 'snapshots');
  for (const [k, d] of snapsBefore) assert.deepEqual(withoutKeyspace(snaps.get(k)!), withoutKeyspace(d), `snapshot ${k}`);
  sameBig(cells(fx.root), cellsBefore, 'cell docs untouched (same list)');
  // OT3-508: migration 004-taken moved the old build's inline pickups into rows, the doc lost the key.
  assert.deepEqual(cellsBefore.get(SN)!.taken, FIXTURE_TAKEN, 'the old build wrote its pickups inline');
  const wdb = new DatabaseSync(join(fx.root, 'worlds', WORLD_ID, 'world', 'world.db'), { readOnly: true });
  try {
    const raw = JSON.parse((wdb.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(SN) as { doc: string }).doc) as CellDoc;
    assert.equal('taken' in raw, false, 'the stored doc no longer carries taken');
    const rows = wdb.prepare('SELECT refKey, charId FROM taken WHERE cellKey = ? ORDER BY rowid').all(SN) as { refKey: string; charId: string }[];
    assert.deepEqual(rows.map((r) => `${r.refKey} ${r.charId}`), Object.entries(FIXTURE_TAKEN).flatMap(([k, ids]) => ids.map((id) => `${k} ${id}`)));
  } finally { wdb.close(); }
  // index 0 (builtin.omwscripts) and past-the-end keys are provably scanner/stale; Tribunal index 1 is not counted.
  const bulkScanner = bulkKeys((i) => i % 10 === 0).length;
  assert.ok(warn, 'players.facts_in_scanner_keyspace fired');
  assert.equal(warn!['chars'], 3 + bulkScanner);
  assert.equal(warn!['facts'], 3 + 1 + 1 + bulkScanner);
  const past = recentLogs(2000, 'players.facts_past_content_list').at(-1);
  assert.equal(past?.['facts'], 1, 'eli\'s key of a plugin no longer in the list, reported apart');
});

test('B(ii): on a copy, a content list with a file inserted before Morrowind.esm', { timeout: 600_000 }, async () => {
  const copy = copyDir(fx.root);
  const pre = players(copy);
  const preCells = cells(copy);
  const b = await boot(copy, L1);
  note('B.boot', { list: 'inserted', characters: pre.size, ...b.ms });
  await b.close();
  const post = players(copy);
  const shift = (k: string): string | null => {
    const m = /^c:(-?\d+):(-?\d+)$/.exec(k);
    if (!m) return k;
    const f = Number(m[2]);
    if (f >= L0.length) return null;                         // a file the list does not name: dropped
    return `c:${m[1]}:${L1.findIndex((n) => n.toLowerCase() === L0[f]!.toLowerCase())}`;
  };
  for (const [k, d] of pre) {
    const n = post.get(k)!;
    assert.deepEqual(n.keyspace, L1);
    for (const [cell, refs] of Object.entries(d.facts ?? {})) {
      const want = Object.keys(refs).map(shift).filter((x): x is string => x !== null).sort();
      assert.deepEqual(Object.keys(n.facts?.[cell] ?? {}).sort(), want, `${k} ${cell}`);
    }
    assert.deepEqual(n.talkedTo, d.talkedTo?.map(shift).filter((x) => x !== null));
    assert.deepEqual(Object.keys(n.dispositions ?? {}).sort(), Object.keys(d.dispositions ?? {}).map(shift).filter((x) => x !== null).sort());
  }
  assert.deepEqual(Object.keys(post.get(C('eli'))!.facts![XC] ?? {}), [], 'the past-the-end key is dropped by the remap');
  assert.deepEqual(Object.keys(cells(copy).get(SN)!.actorDeaths!).sort(), Object.keys(preCells.get(SN)!.actorDeaths!).map(shift).sort());
  // OT3-508: the pickup rows are re-keyed with the doc.
  assert.deepEqual(Object.keys(cells(copy).get(SN)!.taken!).sort(), Object.keys(preCells.get(SN)!.taken!).map(shift).filter((x) => x !== null).sort());
  // THE HAZARD the runbook orders around: bram's scanner-space Tribunal key c:200:1 was moved as
  // if it were Morrowind.esm (c:200:2); it is now neither the right key (c:200:3) nor repairable.
  assert.deepEqual(Object.keys(post.get(C('bram'))!.facts![MH]!), ['c:200:2']);
  // (on a copy of the copy: CellStore.close() flushes but leaves its handle open in this process)
  const again = copyDir(copy);
  const r = tool('repair-fact-keys', ['--data', join(again, 'worlds', WORLD_ID), '--shared', again, '--tables', TABLES, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rep = JSON.parse(r.stdout) as { findings: { charId: string; cellKey: string; refKey: string; outcome: string; to?: string }[] };
  assert.equal(rep.findings.some((f) => f.cellKey === MH), false, 'past repair after a list change: the tool cannot see it');
  // Index 0 keys survive a list change as index 0 and are still repaired, to the new index.
  assert.ok(rep.findings.some((f) => f.charId === C('bram') && f.refKey === 'c:100:0' && f.outcome === 'rewrite' && f.to === 'c:100:2'));
});

// The image runs the tools as esbuild bundles (dist/tools/*.mjs, no tsx, no src/): bundled the
// way esbuild.mjs does, they must report exactly what the checkout's tools/*.ts report.
test('the image\'s bundled tools (dist/tools/*.mjs) report what tools/*.ts report', { timeout: 300_000 }, async () => {
  const { build } = await import('esbuild');
  const out = join(tmpDir('omw-rehearsal-dist-'), 'dist', 'tools');
  for (const t of ['migrate-quest-facts', 'repair-fact-keys']) {
    await build({ entryPoints: [join(SERVER_DIR, 'tools', `${t}.ts`)], outfile: join(out, `${t}.mjs`), bundle: true, platform: 'node', target: 'node22', format: 'esm',
      external: ['@node-rs/argon2', 'bufferutil', 'utf-8-validate'], logLevel: 'silent',
      banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } });
  }
  const cp = copyDir(fx.root);
  const args = ['--data', join(cp, 'worlds', WORLD_ID), '--shared', cp, '--tables', TABLES, '--json'];
  for (const t of ['repair-fact-keys', 'migrate-quest-facts'] as const) {
    const bundled = spawnSync(process.execPath, [join(out, `${t}.mjs`), ...args], { encoding: 'utf8', cwd: tmpdir() });
    assert.equal(bundled.status, 0, `${t}: ${bundled.stderr}`);
    const viaTsx = tool(t, args);
    assert.equal(bundled.stdout, viaTsx.stdout, `${t}: same report`);
  }
});

test('C: repair-fact-keys dry run reports exactly the planted keys; --apply rewrites them', { timeout: 300_000 }, () => {
  const args = ['--data', join(fx.root, 'worlds', WORLD_ID), '--shared', fx.root, '--tables', TABLES];
  const dry = tool('repair-fact-keys', [...args, '--json']);
  assert.equal(dry.status, 0, dry.stderr);
  const rep = JSON.parse(dry.stdout) as { findings: { charId: string; cellKey: string; refKey: string; outcome: string; to?: string }[]; contentList: string[] };
  assert.deepEqual(rep.contentList, L0);
  const got = rep.findings.map((f) => `${f.outcome} ${f.charId} ${f.cellKey} ${f.refKey}${f.to ? ` -> ${f.to}` : ''}`).sort();
  const want = [
    `rewrite ${C('bram')} ${SN} c:100:0 -> c:100:1`, `rewrite ${C('bram')} ${SN} c:101:0 -> c:101:1`, `rewrite ${C('bram')} ${SN} c:103:0 -> c:103:1`,
    `ambiguous ${C('bram')} ${MH} c:200:1 -> c:200:2`,                       // scanner Tribunal key: looks like Morrowind.esm
    `duplicate ${C('eli')} ${SN} c:100:0 -> c:100:1`,                        // kill credit already wrote the same fact
    `conflict ${C('gus')} ${SN} c:101:0 -> c:101:1`,                         // a different fact there: a human decides
    `ambiguous ${C('eli')} ${SN} c:500:1 -> c:500:2`,                        // a VALID Morrowind.esm fact; never rewritten
    `unresolved ${C('eli')} ${XC} c:77:9`,                                   // a file no longer in the list
    ...bulkKeys((i) => i % 10 === 0).map((k) => `rewrite ${k} ${SN} c:100:0 -> c:100:1`),
  ].sort();
  assert.deepEqual(got, want);
  const text = tool('repair-fact-keys', args);
  srcMatch(text.stdout, /dry run: nothing written/);
  const mid = players(fx.root);
  sameBig([...mid.values()].map(withoutKeyspace), [...before.values()], 'the dry run wrote nothing');

  const bdir = tmpDir('omw-rehearsal-repairbk-');
  const t0 = performance.now();
  const ap = tool('repair-fact-keys', [...args, '--apply', '--backup-dir', bdir]);
  note('C.apply', { ms: Math.round(performance.now() - t0), out: ap.stdout.split('\n').slice(-4) });
  assert.equal(ap.status, 0, ap.stderr);
  const after = players(fx.root);
  assert.deepEqual(Object.keys(after.get(C('bram'))!.facts![SN]!).sort(), ['c:100:1', 'c:101:1', 'c:103:1']);
  assert.deepEqual(Object.keys(after.get(C('bram'))!.facts![MH]!), ['c:200:1'], 'ambiguous: left as it was');
  assert.deepEqual(Object.keys(after.get(C('eli'))!.facts![SN]!).sort(), ['c:100:1', 'c:500:1'], 'eli: the duplicate dropped, the ambiguous key kept');
  assert.deepEqual(after.get(C('eli'))!.facts![XC], before.get(C('eli'))!.facts![XC], 'the unresolved key kept');
  for (const [k, d] of before) {
    if (k === C('bram') || k === C('eli') || /^bulk-/.test(k)) continue;
    sameBig(withoutKeyspace(after.get(k)!), d, `${k} untouched`);
  }
  const again = tool('repair-fact-keys', [...args, '--json']);
  assert.equal((JSON.parse(again.stdout) as { findings: { outcome: string }[] }).findings.filter((f) => f.outcome === 'rewrite' || f.outcome === 'duplicate').length, 0, 'a re-run finds nothing to rewrite');
});

test('D: migrate-quest-facts dry run, then --apply: quest changes become the right characters\' facts', { timeout: 300_000 }, () => {
  const args = ['--data', join(fx.root, 'worlds', WORLD_ID), '--shared', fx.root, '--tables', TABLES];
  const pre = players(fx.root), preCells = cells(fx.root);
  const dry = tool('migrate-quest-facts', [...args, '--json']);
  assert.equal(dry.status, 0, dry.stderr);
  type Ch = { cellKey: string; refKey: string; kind: string; outcome: string; attributed: { charId: string; via: string; result?: string }[] };
  const rep = JSON.parse(dry.stdout) as { changes: Ch[]; totals: Record<string, number> };
  const row = (cell: string, ref: string, kind: string) => rep.changes.find((c) => c.cellKey === cell && c.refKey === ref && c.kind === kind);
  const who = (c: Ch | undefined) => (c?.attributed ?? []).map((a) => a.charId).sort();
  const reachedA = (n: number) => [C('ava'), C('bram'), ...(n <= 10 ? [C('dmitri'), C('eli')] : []), ...bulkKeys((i) => (i % 3 === 2) || (n <= 10 && i % 3 === 1))].sort();
  assert.equal(row(SN, 'c:100:1', 'dead')?.outcome, 'migrate');
  assert.deepEqual(who(row(SN, 'c:100:1', 'dead')), reachedA(10), 'kill @ rh_qa:10: everyone whose journal reached it (mid-quest dmitri too)');
  assert.deepEqual(who(row(SN, 'c:101:1', 'disabled')), reachedA(20), 'disable @ rh_qa:20: not the characters still at 10');
  assert.equal(row(SN, 'c:102:1', 'lock')?.outcome, 'unattributable-keep', 'nobody reached rh_qb:10');
  assert.equal(row(SN, 'c:103:1', 'moved')?.outcome, 'shared', 'no quest moves the barrel');
  assert.deepEqual(who(row(SN, 'c:104:1', 'deleted')), [C('ava')], 'global-gated (rh_flag eq 1)');
  assert.deepEqual(who(row(MH, 'c:200:2', 'disabled')), [C('ava'), C('bram')].sort());
  assert.equal(row(SO, 'c:300:3', 'dead')?.outcome, 'cap-blocked', 'faye is at the per-cell fact cap');
  assert.equal(rep.changes.some((c) => /^c:9\d\d:/.test(c.refKey) || c.cellKey === XC), false, 'refs no table lists are never reported');
  // After the repair, bram's and the bulk characters' kill facts are already there: noop, not a duplicate.
  assert.equal(row(SN, 'c:100:1', 'dead')!.attributed.find((a) => a.charId === C('bram'))?.result, 'noop');
  sameBig(players(fx.root), pre, 'dry run wrote nothing');

  const bdir = tmpDir('omw-rehearsal-migratebk-');
  const t0 = performance.now();
  const ap = tool('migrate-quest-facts', [...args, '--apply', '--backup-dir', bdir]);
  note('D.apply', { ms: Math.round(performance.now() - t0), out: ap.stdout.split('\n').filter((l) => /^(applied|totals|restore drill)/.test(l)) });
  assert.equal(ap.status, 0, ap.stderr);
  const post = players(fx.root), postCells = cells(fx.root);
  const fact = (k: string, cell: string, ref: string) => post.get(k)?.facts?.[cell]?.[ref]?.t;
  assert.equal(fact(C('ava'), SN, 'c:100:1'), 'dead');
  assert.equal(fact(C('ava'), SN, 'c:101:1'), 'disabled');
  assert.equal(fact(C('ava'), SN, 'c:104:1'), 'disabled');
  assert.equal(fact(C('ava'), MH, 'c:200:2'), 'disabled');
  assert.equal(fact(C('dmitri'), SN, 'c:100:1'), 'dead');
  assert.equal(fact(C('dmitri'), SN, 'c:101:1'), undefined);
  for (const k of [C('cleo'), C('gus'), C('ava#2'), 'empty-doc']) assert.deepEqual(post.get(k), pre.get(k), `${k} untouched`);
  assert.equal(fact(C('gus'), SN, 'c:101:1'), 'enabled', 'a character who did not reach the stage keeps their own fact');
  assert.equal(Object.keys(post.get(C('faye'))!.facts![SO]!).length, 256, 'the capped cell is not overfilled');
  const sn = postCells.get(SN)!, snPre = preCells.get(SN)!;
  assert.equal(sn.actorDeaths?.['c:100:1'], undefined, 'base restored');
  assert.equal(sn.enabled?.['c:101:1'], undefined);
  assert.deepEqual(sn.deleted, ['c:904:1']);
  assert.equal(sn.locks['c:102:1'], null, 'unattributable: kept');
  assert.deepEqual(sn.moved, snPre.moved, 'moves stay shared');
  for (const k of ['c:900:1']) assert.deepEqual(sn.actorDeaths?.[k], snPre.actorDeaths?.[k]);
  assert.equal(sn.enabled?.['c:901:1'], false);
  assert.equal(sn.locks['c:903:1'], 50);
  assert.deepEqual(sn.containers, snPre.containers);
  assert.deepEqual(postCells.get(SO), preCells.get(SO), 'cap-blocked: shared kept');
  assert.deepEqual(postCells.get(XC), preCells.get(XC));
  const again = tool('migrate-quest-facts', [...args, '--json']);
  const r2 = JSON.parse(again.stdout) as { changes: Ch[] };
  assert.equal(r2.changes.filter((c) => c.outcome === 'migrate').length, 0, 'a re-run migrates nothing');
});

test('E: boot again; two characters see their own Seyda Neen', { timeout: 300_000 }, async () => {
  const since = new Date().toISOString();
  const b = await boot(fx.root, L0);
  note('E.boot', { ...b.ms });
  // Every assertion inside the try: one that threw before it left the booted server (its HTTP
  // listener, stores and timers) open, and the file then ended 'Promise resolution is still pending'.
  try {
    const left = recentLogs(2000, 'players.facts_in_scanner_keyspace').filter((e) => e.ts >= since);
    assert.deepEqual(left.map((e) => [e['chars'], e['facts']]), [[1, 1]], 'after the repair only the conflict (gus) keeps the warning');
    const ava = await viewCell(b.server.port, 'ava', C('ava'), SN);
    const cleo = await viewCell(b.server.port, 'cleo', undefined, SN);
    for (const k of ['c:100:1', 'c:101:1', 'c:104:1']) {
      assert.ok(ava.disabled.includes(k), `ava: ${k} gone (her fact)`);
      assert.ok(!cleo.disabled.includes(k) && !cleo.deaths.includes(k) && !cleo.deleted.includes(k), `cleo: ${k} back (base)`);
    }
    for (const body of [ava, cleo]) {
      assert.ok(body.deaths.includes('c:900:1'), 'a shared death stays shared');
      assert.ok(body.disabled.includes('c:901:1'));
      assert.ok(body.deleted.includes('c:904:1'));
      assert.ok('c:103:1' in body.moved && 'c:902:1' in body.moved);
    }
  } finally { await b.close(); }
});

let finalPlayers: Map<string, PlayerDoc>;
let finalCells: Map<string, CellDoc>;
test('F: rollback: restore the step-A backup; and the old build on the upgraded dir', { timeout: 600_000 }, () => {
  finalPlayers = players(fx.root);
  finalCells = cells(fx.root);
  // The old build on the dir the new one booted, repaired and migrated (read-compat of keyspace & co).
  const spec = { ...fx.spec, readKeys: [C('ava'), C('bram')], readCells: [SN], loginAs: [{ account: 'ava', password: PASSWORD }, { account: 'cleo', password: PASSWORD }] };
  const old = runOld(OLD_COMMIT, 'read', spec) as { ok: boolean; errors: string[]; playerCount: number; login: Record<string, { ok: boolean; position: unknown }>; players: Record<string, PlayerDoc>; cells: Record<string, CellDoc> };
  note('F.oldOnUpgraded', { ok: old.ok, players: old.playerCount, login: old.login, errors: old.errors });
  assert.equal(old.ok, true, old.errors.join('\n'));
  assert.equal(old.playerCount, before.size);
  assert.deepEqual(old.players[C('ava')]!.keyspace, L0, 'the old build carries the stamp through untouched (it does not know it)');
  assert.deepEqual(Object.fromEntries(Object.entries(old.login).map(([k, v]) => [k, v.ok])), { ava: true, cleo: true });
  assert.deepEqual((old as unknown as { kills: unknown }).kills, { rh_mudcrab: 3, rh_cliffracer: 7 }, 'kill tally intact for this build');
  // ONE-WAY (OT3-508, like 002-kill-table): migration 004-taken moved the pickups into rows the old
  // build does not read. A code-only rollback re-offers every pickup; restore the backup instead.
  assert.equal(old.cells[SN]!.taken, undefined, 'a code-only rollback does not see the pickups');

  // Restore = untar the archive over an emptied data dir (README "Backups").
  fs.rmSync(fx.root, { recursive: true, force: true });
  fs.mkdirSync(fx.root);
  assert.equal(spawnSync('tar', ['xzf', archive, '-C', fx.root]).status, 0);
  const restored = dumpDir(fx.root);
  sameBig(restored, pristine, 'logically identical to the data dir before the upgrade');
  const back = runOld(OLD_COMMIT, 'read', { ...spec }) as { ok: boolean; errors: string[] };
  assert.equal(back.ok, true, back.errors.join('\n'));
});

// The order that has no window at all: both tools on the OLD build's data, before the new build
// ever boots (the tools need only world.db's stamped list; unstamped docs are read as in it). A
// first boot whose peer brings a changed list can then no longer move a scanner key past repair.
test('alternative order: repair + migrate before the first boot ends in the same data', { timeout: 600_000 }, async () => {
  const dir = join(tmpDir('omw-rehearsal-alt-'), 'data');
  fs.mkdirSync(dir);
  assert.equal(spawnSync('tar', ['xzf', archive, '-C', dir]).status, 0);
  const args = ['--data', join(dir, 'worlds', WORLD_ID), '--shared', dir, '--tables', TABLES];
  const bk = tmpDir('omw-rehearsal-altbk-');
  for (const t of ['repair-fact-keys', 'migrate-quest-facts'] as const) {
    const r = tool(t, [...args, '--apply', '--backup-dir', bk]);
    assert.equal(r.status, 0, `${t}: ${r.stderr}`);
  }
  const b = await boot(dir, L0);
  await b.close();
  const altP = players(dir);
  assert.equal(altP.size, finalPlayers.size);
  // (positions: E's logins stamped a fresh `at` on the main path; huntsSeen: set by a login, finding 2125; the days away: finding 748; where the clock
  // of a character with Corprus stood: finding 2678, written at each login. When it worsens next, `corprus`, stays in the comparison: it is not due for weeks)
  const facty = (d: PlayerDoc) => { const { positions: _p, huntsSeen: _h, clockSeenH: _c, awayHours: _a, corprusSeenH: _s, exited: _x, ...r } = withoutKeyspace(d); return r; };
  for (const [k, d] of finalPlayers) assert.deepEqual(facty(altP.get(k)!), facty(d), `${k}`);
  sameBig(cells(dir), finalCells, 'cell docs');
});

for (const commit of [OLDEST_COMMIT, SETUP_WEEK_COMMIT]) test(`a build before facts (${commit}) upgrades, both tools run, and it reads its data back`, { timeout: 600_000 }, async () => {
  const old = generateOldDataDir(commit, 50);
  const readSpec = { ...old.spec, loginAs: [{ account: 'ava', password: PASSWORD }, { account: 'dmitri', password: PASSWORD }] };
  // What the old build itself serves on its own data, to compare the rollback against.
  const readPre = runOld(commit, 'read', readSpec) as { ok: boolean; errors: string[]; login: unknown; kills: Record<string, number> };
  assert.equal(readPre.ok, true, readPre.errors.join('\n'));
  const pre = players(old.root), preCells = cells(old.root);
  const migBefore = dumpDir(old.root);
  const b = await boot(old.root, L0);
  note('oldest.boot', { commit, characters: pre.size, ...b.ms });
  await b.close();
  const post = players(old.root);
  // Migration 003 (one world, one position) re-keys positions under one world id; the place is kept.
  const noPos = (d: PlayerDoc) => { const { positions: _p, ...r } = withoutKeyspace(d); return r; };
  for (const [k, d] of pre) {
    assert.deepEqual(noPos(post.get(k)!), noPos(d), `${k}`);
    const was = Object.values(d.positions ?? {})[0], now = Object.values(post.get(k)!.positions ?? {})[0];
    assert.deepEqual(now && { ...now, at: undefined }, was && { ...was, at: undefined }, `${k}: position kept`);
  }
  sameBig(cells(old.root), preCells, 'cell docs');
  const after = dumpDir(old.root);
  const newTables: string[] = [];
  for (const [f, v] of Object.entries(after)) {
    if (typeof v !== 'object') continue;
    const was = (migBefore[f] ?? {}) as Record<string, string[]>;
    for (const t of Object.keys(v as Record<string, string[]>)) if (!(t in was)) newTables.push(`${f}:${t}`);
  }
  note('oldest.newTables', { newTables });
  const read = runOld(commit, 'read', readSpec) as { ok: boolean; errors: string[]; login: unknown; kills: Record<string, number> };
  note('oldest.oldOnUpgraded', { ok: read.ok, before: readPre.login, after: read.login, killsBefore: readPre.kills, killsAfter: read.kills, errors: read.errors });
  assert.equal(read.ok, true, read.errors.join('\n'));
  assert.deepEqual(read.login, readPre.login, 'the old build serves the upgraded characters as it served its own');
  // ONE-WAY: migration 002-kill-table (3b9b4399) moved the shared kill tally into its own table and
  // the new build no longer writes world_global.kills, so a build from before it, put back on the
  // upgraded data WITHOUT restoring the backup, reads every tally as 0.
  assert.deepEqual(readPre.kills, { rh_mudcrab: 3, rh_cliffracer: 7 });
  if (commit === OLDEST_COMMIT) assert.deepEqual(read.kills, { rh_mudcrab: 0, rh_cliffracer: 0 }, 'code-only rollback to a pre-10-28 build loses the kill tally');
  else assert.deepEqual(read.kills, readPre.kills);
  // No facts: the repair has nothing to do; the migration still moves the quest changes.
  const cp = copyDir(old.root); // (this process still holds the booted server's handles)
  const args = ['--data', join(cp, 'worlds', WORLD_ID), '--shared', cp, '--tables', TABLES, '--json'];
  const rr = tool('repair-fact-keys', args);
  assert.equal(rr.status, 0, rr.stderr);
  const rep = JSON.parse(rr.stdout) as { findings: unknown[] };
  assert.deepEqual(rep.findings, []);
  const mig = JSON.parse(tool('migrate-quest-facts', args).stdout) as { changes: { cellKey: string; refKey: string; outcome: string; attributed: { charId: string }[] }[] };
  const kill = mig.changes.find((c) => c.cellKey === SN && c.refKey === 'c:100:1')!;
  assert.equal(kill.outcome, 'migrate');
  assert.ok(kill.attributed.some((a) => a.charId === old.chars['ava']) && kill.attributed.some((a) => a.charId === old.chars['dmitri']));
});

// ------------------------------------------------------------------------------------------
// OT3-2120: THE BUILD THAT IS LIVE, AND THIS ONE. The live build itself writes the data (people play on it over the wire, see
// fixtures/livebuild.mjs), then: this build opens it, everybody is told exactly what the live build
// would tell them, a second start changes nothing, parked sessions come back, and the live build put
// back on the data this one has written (a deploy's rollback is images only) still opens it and loses
// nothing this build finds again. For every build of LIVE_COMMITS.

interface Seen { charId: string; record: Record<string, unknown> | null; cell: Record<string, unknown>; told: Record<string, unknown> }
interface Look { startMs: number; helloMs: number; seen: Record<string, Seen> }
let live: { root: string; tables: string; chars: Record<string, string>; tokens: Record<string, string> };
const liveChar = (a: string): string => live.chars[a]!;
const liveSpecOn = (root: string): Record<string, unknown> => liveSpec(root, live.tables);
const placedIn = (root: string, cell = SN): CellDoc['placed'] => cells(root).get(cell)!.placed;
/** Sent on a server tick, so whether one falls inside the short visit is chance. */
const ON_A_TICK = ['PlayerTitles', 'FactionChannels', 'PlayerBusyMarks', 'WorldTime'];
/** Finding 2672: the release no longer sends the page what it does not read of its record; the live build does. */
const asThePageReads = (r: Seen['record']): Seen['record'] => r && Object.fromEntries(Object.entries(r).filter(([k]) => !(NOT_FOR_THE_PAGE as readonly string[]).includes(k)));
const settledView = (s: Seen): Seen => ({ ...s, record: asThePageReads(noCorprusClock(noFights(s.record))), told: Object.fromEntries(Object.entries(s.told)
  .filter(([k, v]) => !ON_A_TICK.includes(k) && !(k === 'ObjectRelocate' && saysAgain(s.record, v as Record<string, unknown>)) && !(k === 'ObjectEnabled' && JSON.stringify(v).includes('"index":9401'))) ) }); // 9401: noFights
type Facts = NonNullable<PlayerDoc['facts']>;
/** The first pass after a start takes the mark of a walk that is over off an NPC, on both builds. The live build then
 *  sends the order to stand where the record they logged in with has it already; the release does not (finding 760). */
function saysAgain(r: Seen['record'], v: Record<string, unknown>): boolean {
  const f = ((r?.['facts'] ?? {}) as Facts)[v['from'] as string]?.[v['refKey'] as string];
  return f?.t === 'moved' && f.cell === v['cellKey'] && [f.pos[0], f.pos[1], f.pos[2], f.rot[2]].every((n, i) => n === v[['x', 'y', 'z', 'rotZ'][i]!]);
}
/** The record without those marks: whether the pass has been there is the visit's pace, not the build. */
const walksOver = (r: Record<string, unknown>): Record<string, unknown> => (r['facts'] === undefined ? r : { ...r, facts: Object.fromEntries(Object.entries(r['facts'] as Facts)
  .map(([c, refs]) => [c, Object.fromEntries(Object.entries(refs).map(([k, f]) => { if (f.t !== 'moved') return [k, f]; const { id: _i, ...rest } = f; return [k, rest]; }))])) });
/** Finding 2678: only this build says how far the character's Corprus has counted. */
function noCorprusClock(r: Seen['record']): Seen['record'] {
  if (!r) return r;
  const { corprusSeenH: _c, ...rest } = r as Record<string, unknown>;
  return rest as Seen['record'];
}
/** A private fight ends with its server, on both builds: a sweep on a timer clears its mark and
 *  tells the player that the original stands there again, inside a short visit or after it. */
function noFights(r: Seen['record']): Seen['record'] {
  if (!r) return r;
  const facts = Object.fromEntries(Object.entries((r['facts'] ?? {}) as NonNullable<PlayerDoc['facts']>)
    .map(([c, refs]) => [c, Object.fromEntries(Object.entries(refs).filter(([, f]) => f.t !== 'forked'))] as const).filter(([, refs]) => Object.keys(refs).length > 0));
  const { facts: _f, ...rest } = r;
  return Object.keys(facts).length > 0 ? { ...rest, facts } : rest;
}
/** The files a graceful stop writes for the next start to read once (and what counts starts). */
const HANDOVER = /(resume-tickets|departures|refusals|downed|dropped-talks|waiting-steps|inside-before)\.json$/;
/** The data dir without those files, the sim peer's own login, and the world clock, which runs
 *  while a server is up: that is compared by itself. */
function lasting(root: string): { rows: Record<string, unknown>; clock: { gameHour: number; day: number; month: number; year: number } } {
  const rows = Object.fromEntries(Object.entries(dumpDir(root)).filter(([f]) => !HANDOVER.test(f)).map(([f, v]) =>
    [f, typeof v === 'object' && v ? Object.fromEntries(Object.entries(v as Record<string, string[]>).map(([t, r]) => [t, r.filter((x) => !x.includes('simpeer-world'))])) : v]));
  const world = rows[join('worlds', WORLD_ID, 'world', 'world.db')] as Record<string, unknown>;
  const g = JSON.parse((JSON.parse((world['world_global'] as string[])[0]!) as { doc: string }).doc) as { m7: { time?: Record<string, number> } };
  const clock = g.m7.time as { gameHour: number; day: number; month: number; year: number };
  delete g.m7.time;
  world['world_global'] = g;
  return { rows, clock };
}
function sameButTheClock(root: string, was: ReturnType<typeof lasting>, msg: string): ReturnType<typeof lasting> {
  const now = lasting(root);
  sameBig(now.rows, was.rows, msg);
  assert.deepEqual([now.clock.day, now.clock.month, now.clock.year], [was.clock.day, was.clock.month, was.clock.year], 'the date');
  const on = now.clock.gameHour - was.clock.gameHour;
  assert.ok(on >= 0 && on < 0.2, `the clock goes on from where it stood (moved ${on} h)`);
  return now;
}

interface Played { chars: Record<string, string>; tokens: Record<string, string>; refused: unknown[]; events: Record<string, { ok?: boolean } | null> }
/** A fresh world, played on by `commit`'s own code. */
function playOn(commit: string): { world: typeof live; played: Played } {
  const base = tmpDir('omw-live-');
  const root = join(base, 'data'), tables = writeTables(join(base, 'phase-tables'), true);
  const played = runLive<Played>(commit, 'play', liveSpec(root, tables));
  return { world: { root, tables, chars: played.chars, tokens: played.tokens }, played };
}
/** sameBig for many: every place that differs in one run, not only the first. */
class Differences {
  private readonly found: string[] = [];
  same(actual: unknown, expected: unknown, msg: string): void { try { sameBig(actual, expected, msg); } catch (e) { this.found.push(String((e as Error).message).slice(0, 400)); } }
  none(msg: string): void { assert.ok(this.found.length === 0, `${msg}:\n${this.found.join('\n')}`); }
}
/** What the stored documents consist of: a type, and where it is written (`file:Name`: under another name; what it extends). */
const STORED: Record<string, string[]> = {
  PlayerDoc: ['persist/playerstore.ts'], PlacedObject: ['persist/cellstore.ts'], CellDoc: ['persist/cellstore.ts'],
  FollowerPack: ['phase/followerpack.ts'], StolenLot: ['phase/followerpack.ts'], EscortWait: ['phase/escort.ts', 'phase/walkend.ts:StoredEnd'], EscortGuest: ['phase/escort.ts'],
  SavedTake: ['persist/playerstore.ts'], OpenMenu: ['persist/playerstore.ts'], OwedSpawn: ['persist/playerstore.ts'], ItemStateDoc: ['persist/playerstore.ts'],
  WalkOrder: ['core/walkorders.ts'], RespawnDue: ['phase/respawndead.ts', 'phase/respawndead.ts:DeadAt'], StandingGift: ['core/standinggifts.ts'], LawTalk: ['core/lawtalk.ts'],
  CalledOut: ['core/calledout.ts'], DeathScene: ['core/deathscene.ts'], StolenEntry: ['core/stolen.ts'], MadeOrder: ['core/scriptmade.ts'], Fact: ['phase/facts.ts'],
};
type Parts = Map<string, Set<string>>;
/** Every part of the type `name`, at any depth: `gains.srv` -> what it is declared as (up to a brace: what stands in it has rows of its own). */
function partsOf(src: string, name: string): Parts {
  const out: Parts = new Map(), at = src.search(new RegExp(`^(?:export )?(?:interface|type) ${name}\\b`, 'm'));
  if (at < 0) return out;
  const isType = /^(?:export )?type /.test(src.slice(at)), s = src.slice(at, at + 60_000).replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ''), into: string[] = [];
  let last = '';
  const re = /(\w+)\??:([^{};]*)|[{};]/g;
  re.lastIndex = s.indexOf(name) + name.length;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m[1]) {
      last = m[1];
      const path = [...into, last].filter(Boolean).join('.');
      (out.get(path) ?? out.set(path, new Set()).get(path)!).add(m[2]!.replace(/\s+/g, ' ').trim());
    } else if (m[0] === '{') { into.push(last); last = ''; } else if (m[0] === '}') {
      last = into.pop() ?? '';
      if (!isType && into.length === 0) return out;
    } else { if (isType && into.length === 0) return out; last = ''; }
  }
  return out;
}
/** `commit`: a live build; undefined: this tree. */
function storedParts(commit: string | undefined, name: string): Parts {
  const all: Parts = new Map();
  for (const where of STORED[name]!) {
    const [file, as] = where.split(':') as [string, string | undefined];
    const r = commit === undefined ? undefined : spawnSync('git', ['show', `${commit}:server/src/${file}`], { cwd: SERVER_DIR, encoding: 'utf8' });
    const src = r ? (r.status === 0 ? r.stdout : '') : fs.readFileSync(join(SERVER_DIR, 'src', file), 'utf8');
    for (const [k, v] of partsOf(src, as ?? name)) all.set(k, new Set([...(all.get(k) ?? []), ...v]));
  }
  return all;
}
/** Declared in other words, with the same in it. */
const SAME_BUT_NAMED: Record<string, string> = { 'CellDoc follows.escort': 'EscortOrder' }; // an x, y, z and duration on both: a Follow's end has another place (finding 1064)
/** Without the moment of a visit (positions.at, a corpse's own clock). */
// (corprusSeenH: the world's clock at the last look, another at every visit)
const timeless = <T>(v: T): T => JSON.parse(JSON.stringify(v).replace(/"corprusSeenH":-?[\d.e+-]+/g, '"corprusSeenH":"then"').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'then').replace(/\b1[789]\d{11}\b/g, '0')) as T;
/** What this build may tell somebody at a login that the live one does not: the event, and why. */
const NEWS: Record<string, string> = { TalkNotCounted: 'OT3-3428: a refused talk does not count as the first one, said again to a page that lost its line' };
/** What a server that was killed held beside the packs: two gems picked up, a glove it gave, five coins paid; and cleo paid her last. */
const held = (cleosGold: number) => ({ plantGains: { ava: [['rh_gem', 2]] }, plantOwed: { ava: [{ id: 'rh_glove', n: 1, behind: 1 }] }, plantCoins: { ava: -5, cleo: -cleosGold } });
const packOf = (s: Seen): Record<string, number> => Object.fromEntries(((s.record?.['inventory'] ?? []) as { id: string; n: number }[]).map((i) => [i.id, i.n]));

for (const [nth, LIVE] of LIVE_COMMITS.entries()) {
  test(`live build ${LIVE}: people play on it, and it writes the data dir`, { timeout: 300_000 }, () => {
    live = undefined!; // the tests after this one never go on with another build's world
    const { world, played } = playOn(LIVE), { root } = world;
    assert.deepEqual(played.refused, [], 'the live server took everything they did');
    for (const e of ['take', 'loot', 'mail']) assert.equal(played.events[e]?.ok, true, e);
    // The world is worth rehearsing on: each kind of state is there.
    const ava = players(root).get(world.chars['ava']!)! as unknown as Record<string, unknown>;
    for (const k of ['appearance', 'position', 'stats', 'spells', 'inventory', 'itemStates', 'equipment', 'quickKeys', 'mapNotes', 'mark', 'talkedTo', 'usedBooks', 'powers', 'corprus',
      'selection', 'actives', 'journal', 'journalLog', 'topicLog', 'topics', 'globals', 'scripts', 'scriptVars', 'factions', 'factionReactions', 'memberVars', 'kills', 'timeOffsetHours', 'dispositions',
      'questLoot', 'questLootOwed', 'creditedItems', 'claims', 'explored', 'shrines', 'settlement', 'lastDoor', 'weatherOverrides', 'lootWindows', 'facts']) assert.ok(ava[k] !== undefined, `ava has ${k}`);
    const cleo = players(root).get(world.chars['cleo']!)!;
    assert.equal(cleo.bounty, 40);
    assert.equal(cleo.stolen?.length, 1);
    const sn = cells(root).get(SN)! as unknown as Record<string, unknown>;
    for (const k of ['placed', 'deleted', 'moved', 'locks', 'traps', 'doors', 'containers', 'actorDeaths', 'enabled', 'follows', 'taken', 'unlocked', 'disarmed', 'awayActors', 'forkCorpses']) assert.ok(sn[k] !== undefined, `the cell has ${k}`);
    assert.equal(Object.keys(placedIn(root)).length, 3);
    const social = dumpDb(join(root, 'social.sqlite'));
    for (const t of ['party', 'friend', 'mute', 'block']) assert.equal(social[t]!.length, 1, t);
    assert.equal(social['party_member']!.length, 2);
    assert.equal(dumpDb(join(root, 'players.db'))['mail']!.length, 1);
    assert.ok(fs.existsSync(join(root, 'worlds', WORLD_ID, 'resume-tickets.json')), 'the graceful stop parked the sessions');
    // And what the Christmas release keeps beside that, through the live build's own stores.
    runLive(LIVE, 'plant', { ...liveSpec(root, world.tables), chars: world.chars, kills: [], plantCells: CHRISTMAS_CELLS,
      plantPlayers: { ...CHRISTMAS_PLAYERS, ava: { ...CHRISTMAS_PLAYERS.ava, facts: CHRISTMAS_FACTS } } });
    const rich = players(root).get(world.chars['ava']!)! as unknown as Record<string, unknown>;
    for (const k of Object.keys(CHRISTMAS_PLAYERS.ava)) assert.ok(rich[k] !== undefined, `ava has ${k}`);
    live = world;
  });

  test(`live build ${LIVE} -> this one: the first start loses nothing, takes no time, and a second start changes nothing`, { timeout: 300_000 }, async () => {
    const root = copyDir(live.root);
    const was = lasting(root);
    const b = await boot(root, L0);
    await b.close();
    note('live.boot', { live: LIVE, ...b.ms });
    // The image's health check allows 10 s before the first failure counts, then three misses 30 s apart.
    assert.ok(b.ms.start + b.ms.hello < 10_000, `the first start took ${b.ms.start + b.ms.hello} ms`);
    // A migration may add a table: it starts empty, and is noted as applied. Nothing else may be new.
    const now = lasting(root).rows;
    for (const [f, tables] of Object.entries(was.rows)) {
      if (typeof tables !== 'object' || !tables) continue;
      const t = tables as Record<string, unknown>, after = now[f] as Record<string, unknown>;
      for (const name of Object.keys(after)) if (!(name in t)) { assert.deepEqual(after[name], [], `${f}: the new table ${name} starts empty`); t[name] = []; }
      if (t['schema_migrations']) {
        const done = after['schema_migrations'] as string[];
        assert.ok((t['schema_migrations'] as string[]).every((r) => done.includes(r)), `${f}: a migration already applied stays applied`);
        t['schema_migrations'] = done;
      }
    }
    const first = sameButTheClock(root, was, 'the first start changed or lost a stored row');
    const again = await boot(root, L0);
    await again.close();
    sameButTheClock(root, first, 'a second start changed something');
  });

  test(`live build ${LIVE} -> this one: everybody is told exactly what the live build tells them`, { timeout: 300_000 }, () => {
    const old = runLive<Look>(LIVE, 'look', liveSpecOn(copyDir(live.root)));
    const now = runLive<Look>('current', 'look', liveSpecOn(copyDir(live.root)));
    // Finding 752: they come in one after the other, so nobody's friend is there. It is said so, however long a login takes.
    const slow = runLive<Look>('current', 'look', { ...liveSpecOn(copyDir(live.root)), slowMs: 1_100 });
    type Row = { name: string; online: boolean; playerId?: number; cellKey?: string };
    const rows = (s: Seen, e: 'FriendList' | 'PartyState'): Row[] => ((s.told[e] as Record<string, unknown> | undefined)?.[e === 'FriendList' ? 'friends' : 'members'] ?? []) as Row[];
    const there = (s: Seen) => [...rows(s, 'FriendList'), ...rows(s, 'PartyState')].filter((r) => r.online).map((r) => r.name);
    assert.deepEqual(['ava', 'bram'].map((a) => [rows(now.seen[a]!, 'FriendList').length, rows(now.seen[a]!, 'PartyState').length]), [[1, 2], [1, 2]], 'a friend and a party to say it of');
    const differ = new Differences();
    for (const a of LIVE_ACCOUNTS) {
      const me = rows(now.seen[a]!, 'PartyState').length > 0 ? 1 : 0;
      for (const s of [now.seen[a]!, slow.seen[a]!]) assert.equal(there(s).length, me, `${a} is told who is here: ${there(s).join()}`);
      for (const e of ['FriendList', 'PartyState'] as const) differ.same(slow.seen[a]!.told[e], now.seen[a]!.told[e], `${a}: a slow login is told another ${e}`);
      assert.ok(old.seen[a]!.record, `${a} has a record`);
      const [is, was] = [settledView(now.seen[a]!), settledView(old.seen[a]!)];
      // Finding 2597: whoever has no story global is told so. The build before said nothing. Whoever has one is compared as ever.
      const globals = is.told['GlobalVarSync'] as { globals?: Record<string, unknown> } | undefined;
      if (globals && was.told['GlobalVarSync'] === undefined) {
        differ.same(Object.keys(globals.globals ?? {}).length, 0, `${a}: story globals the build before did not tell`);
        delete is.told['GlobalVarSync'];
      }
      differ.same(is.record, was.record, `${a}: the record`);
      differ.same(is.cell, was.cell, `${a}: the cell`);
      for (const e of new Set([...Object.keys(is.told), ...Object.keys(was.told)])) if (!(NEWS[e] && was.told[e] === undefined)) differ.same(is.told[e], was.told[e], `${a}: told another ${e}`);
    }
    differ.none('this build tells somebody something else');
    assert.ok(JSON.stringify(now.seen['ava']!.told['TalkNotCounted']).includes('"index":9405'), 'and the one piece of news is said, of whom it is about');
    // Not an empty comparison: the parts that would hurt.
    const ava = now.seen['ava']!, bram = now.seen['bram']!, cleo = now.seen['cleo']!;
    assert.equal(typeof ava.record?.['corprusSeenH'], 'number', 'finding 2678: the clock the comparison leaves out is stored');
    assert.deepEqual((ava.told['JournalSync'] as { quests: unknown }).quests, { rh_qa: 20, rh_qt: 10 });
    assert.ok((ava.cell['deaths'] as string[]).includes('c:9301:1'), 'a shared corpse still lies there');
    assert.equal((ava.cell['doors'] as Record<string, boolean>)['c:9101:1'], true);
    assert.equal((bram.told['MailBox'] as { mails: { items: unknown[] }[] }).mails[0]!.items.length, 2, 'the letter still holds both things');
    assert.equal((bram.told['PartyState'] as { members: unknown[] }).members.length, 2);
    assert.equal((cleo.told['FriendList'] as { muted: unknown[] }).muted.length, 1);
    assert.equal(cleo.record!['bounty'], 40);
  });

  // This build against itself, so on the first world only.
  if (nth === 0) test(`live build ${LIVE} -> this one: script classes switched on, and off again: everybody is told the same, and nothing stored differs`, { timeout: 300_000 }, () => {
    const tables = writeTables(join(tmpDir('omw-classes-'), 'phase-tables'), true);
    fs.writeFileSync(join(tables, 'script-classes.json'), JSON.stringify({ sleepers: { run: 'client' }, rh_timer: { run: 'client' }, rh_script: { run: 'client' }, rh_world: { run: 'world' } }));
    const visit = (root: string, scriptClasses: boolean) => {
      const seen = runLive<Look>('current', 'look', { ...liveSpecOn(root), tables, sharing: { scriptClasses } }).seen;
      return { seen, rows: timeless([...players(root), ...cells(root)]) };
    };
    const [kept, turned] = [copyDir(live.root), copyDir(live.root)];
    const news = new Set<string>();
    for (const [i, on] of [true, false].entries()) {
      const off = visit(kept, false), now = visit(turned, on);
      for (const a of LIVE_ACCOUNTS) {
        const [was, is] = [timeless(settledView(off.seen[a]!)), timeless(settledView(now.seen[a]!))];
        for (const k of new Set([...Object.keys(was.told), ...Object.keys(is.told)])) {
          if (JSON.stringify(was.told[k]) === JSON.stringify(is.told[k])) continue;
          if (on) { news.add(k); continue; }
          sameBig(is.told[k], was.told[k], `${a}: switched off again, told another ${k}`);
        }
        sameBig(is.record, was.record, `${a}: visit ${i + 1}, the record`);
        sameBig(is.cell, was.cell, `${a}: visit ${i + 1}, the cell`);
      }
      sameBig(now.rows, off.rows, `visit ${i + 1}: what is stored`);
    }
    note('classes.news', { told: [...news].sort() });
    assert.deepEqual([...news].filter((k) => !/^(ScriptClasses|OwnLocalScripts|OwnScripts|ContentTables?)$/.test(k)), [], 'on, only the table of the classes is news');
  });

  test(`live build ${LIVE} -> this one: the sessions parked by the stop come back as the same characters`, { timeout: 120_000 }, () => {
    const r = runLive<{ resumed: Record<string, unknown> }>('current', 'resume', { ...liveSpecOn(copyDir(live.root)), tokens: live.tokens });
    assert.deepEqual(r.resumed, live.chars);
  });

  test(`this build -> ${LIVE}: every stored part it does not know is on the list, and none it knows became another`, () => {
    // The next test is only as good as the list: a part the live build lacks and nobody laid down there.
    const unlisted: string[] = [], other: string[] = [];
    for (const name of Object.keys(STORED)) {
      const then = storedParts(LIVE, name), now = storedParts(undefined, name);
      assert.ok(then.size > 1 && now.size > 1, `${name}: read ${then.size} and ${now.size} parts`);
      const fresh = [...now.keys()].filter((k) => !then.has(k) && !Object.keys(NEW_PARTS[name] ?? {}).some((x) => k === x || k.startsWith(`${x}.`)));
      unlisted.push(...fresh.map((k) => `${name} ${k}`));
      // Nor may a part it knows be something else, or gone: it reads the new one as the old (finding 917: a list of ids became
      // counts under the same name, and every such shop would have thrown).
      for (const [k, types] of then) if (!now.has(k)) other.push(`${name} ${k}: gone`);
      else if ([...types].some((x) => !now.get(k)!.has(x)) && !now.get(k)!.has(SAME_BUT_NAMED[`${name} ${k}`] ?? '-')) other.push(`${name} ${k}: ${[...types].join(' | ')} -> ${[...now.get(k)!].join(' | ')}`);
    }
    assert.deepEqual(unlisted, [], 'add it to NEW_PARTS and NEW_SINCE_LIVE_* (upgradefixture.ts) and see what a rollback does with it');
    assert.deepEqual(other, [], 'what does the live build do with it?');
  });

  test(`this build -> ${LIVE} -> this build (images-only rollback, and forward again): everybody gets in and nothing is lost`, { timeout: 300_000 }, async () => {
    // This build starts, people log in and out, and it is killed: every part the live build does not know is there.
    const root = copyDir(live.root), sn = () => cells(root).get(SN)!, doc = (a: string, at = root) => players(at).get(liveChar(a))! as unknown as Record<string, unknown>;
    const stored = (a: string, k: 'inventory' | 'gives', id: string, at = root): number | undefined => (doc(a, at)[k] as { id: string; n: number }[] | undefined)?.filter((i) => i.id === id).reduce<number | undefined>((n, i) => (n ?? 0) + i.n, undefined);
    const goldOf = (a: string): number => stored(a, 'inventory', 'gold_001')!;
    runLive('current', 'look', liveSpecOn(root));
    runLive('current', 'plant', { ...liveSpecOn(root), chars: live.chars, kills: [], plantPlayers: NEW_SINCE_LIVE_PLAYERS, plantCells: NEW_SINCE_LIVE_CELLS, ...held(goldOf('cleo')) });
    const store = new RecordStore(root), made: Record<string, string> = {}; // finding 1921
    await store.ready();
    for (const [k, [kind, data]] of Object.entries(MADE)) {
      assert.equal(validateRecord(kind, data as never), undefined, `${k}: this build makes it`);
      made[k] = (await store.create(kind, data as never, 'ava')).recordNetId;
    }
    await store.close();
    const ava = () => doc('ava');
    const written = structuredClone(ava()), writtenBram = structuredClone(doc('bram')), writtenCell = structuredClone(sn());
    for (const k of Object.keys(NEW_SINCE_LIVE_PLAYERS.ava)) assert.ok(written[k] !== undefined, `this build wrote ${k}`);
    assert.deepEqual(written['gains'], [{ id: 'rh_gem', n: 2 }, { id: 'gold_001', n: -5, srv: true }], 'the last pickups and the price lie beside the pack');
    assert.deepEqual(written['owed'], [{ id: 'rh_glove', n: 1, behind: 1 }], '...and what it gave and no declaration has shown (finding 1161)');
    assert.deepEqual([writtenCell.homes, writtenCell.homesBy], [{ 'n:5003': liveChar('ava') }, { 'n:5003': liveChar('bram') }]);

    // The live build again. Beside it a world this build never touched, and as many visits: what the live build itself says then.
    const alone = copyDir(live.root);
    runLive(LIVE, 'look', liveSpecOn(alone));
    const want = runLive<Look>(LIVE, 'look', liveSpecOn(alone)), back = runLive<Look>(LIVE, 'look', liveSpecOn(root));
    const known = (s: Seen): Record<string, unknown> => { // without what is new, the clock-stamped position, and the pack (below)
      const r = walksOver(noFights(s.record)!);
      for (const k of [...Object.keys(NEW_SINCE_LIVE_PLAYERS.ava), 'openTakes', 'positions', 'inventory', 'gains', 'owed', 'gives', 'invSrv']) delete r[k];
      return r;
    };
    const differ = new Differences();
    for (const a of LIVE_ACCOUNTS) {
      differ.same(known(back.seen[a]!), known(want.seen[a]!), `${a}: the record`);
      differ.same(back.seen[a]!.cell, want.seen[a]!.cell, `${a}: the cell`);
      for (const e of ['JournalSync', 'GlobalVarSync', 'GlobalScriptsSync', 'SelfTalkedTo', 'MailBox', 'WeatherOverrides', 'FriendList', 'PartyState']) differ.same(back.seen[a]!.told[e], want.seen[a]!.told[e], `${a}: told another ${e}`);
      if (a === 'bram') differ.same(packOf(back.seen[a]!), packOf(want.seen[a]!), `${a}: the pack`);
    }
    // The cells as they are stored, but for what is new.
    const cellsOf = (at: string): unknown => timeless([...cells(at)].filter(([k]) => k !== '').map(([k, d]) => { // '': below
      const { fought: _f, homes: _h, homesBy: _b, soldLeft: _s, ...c } = structuredClone(d);
      delete c.follows?.['c:9402:1']?.followTo;
      const o = c.placed['n:5001']?.owner;
      if (o) { delete o.tag; delete o.k; delete o.reading; }
      return [k, c];
    }).sort((x, y) => (String(x[0]) < String(y[0]) ? -1 : 1)));
    differ.same(cellsOf(root), cellsOf(alone), 'the stored cells');
    // The live build undoes dmitri's open pickup in a room without a name: an empty record, and nothing in it (docs/OPS-RECOVERY.md section 9).
    for (const [part, v] of Object.entries(cells(root).get('') ?? {})) differ.same(Object.keys(v ?? {}).length, 0, `the room without a name: ${part}`);
    differ.none(`somebody comes back to something else on ${LIVE}`);
    // What this build held when it was killed is in the pack, once: the gems, the glove, and the coins paid.
    const pack = { ...packOf(want.seen['ava']!), rh_gem: 2, rh_glove: 1, gold_001: packOf(want.seen['ava']!)['gold_001']! - 5 };
    assert.deepEqual(packOf(back.seen['ava']!), pack, 'the pack on the live build');
    assert.equal(stored('ava', 'gives', 'rh_glove'), stored('ava', 'gives', 'rh_glove', alone)! + 1, 'the glove is on the list of what it gave, once'); // counted again from there when a page tells its pack
    // Somebody who paid their last coins: an entry of none, not a debt. The first change in their pack puts it right.
    assert.deepEqual(packOf(back.seen['cleo']!), { ...packOf(want.seen['cleo']!), gold_001: 0 }, 'cleo has none left');
    // A dropped pile picked up as the server died (finding 1500): this build puts it into the pack at the next start; that one may not. Never twice.
    note('rollback.dropped', { live: LIVE, back: stored('dmitri', 'inventory', 'rh_dropped') ?? 0, open: doc('dmitri')['openTakes'] ?? null });
    assert.ok((stored('dmitri', 'inventory', 'rh_dropped') ?? 0) <= 1);
    const recordsTold = (l: Look): string[] => Object.keys(made).filter((k) => JSON.stringify(l.seen['ava']!.told['RecordsSync'] ?? null).includes(`"${made[k]}"`));
    assert.deepEqual(recordsTold(back), Object.keys(MADE), 'what was made is known there');
    // Everything new is carried through untouched, so this build finds it again.
    for (const k of Object.keys(NEW_SINCE_LIVE_PLAYERS.ava)) assert.deepEqual(ava()[k], written[k], `${k} survives the live build`);
    // NOT proof that a pack kept under a body (`was`, finding 2559) is safe there. A visit does not write a companion's pack; the first one written for this
    // character takes the row away, and `was` with it (that build's phase/followerpack.ts seed): docs/OPS-RECOVERY.md section 9, tools/before-rollback.mjs.
    assert.deepEqual(doc('bram')['followerPacks'], writtenBram['followerPacks'], 'a visit alone leaves the packs');
    const kept = sn();
    for (const k of ['fought', 'homes', 'homesBy', 'soldLeft', 'follows'] as const) assert.deepEqual(kept[k], writtenCell[k], `${k} survives the live build`);
    const theirs = { ...writtenCell.placed['n:5001']!.owner! };
    if (storedParts(LIVE, 'PlacedObject').has('owner.reading')) delete theirs.reading; // that build judges it itself (finding 1555): nothing was owed
    assert.deepEqual(kept.placed['n:5001']!.owner, theirs, 'whose spawn it is');
    assert.deepEqual(kept.placed['n:5003'], writtenCell.placed['n:5003']);

    // Forward again: nothing is counted twice, and whose the thing in the home is, is still known.
    const again = runLive<Look>('current', 'look', liveSpecOn(root));
    assert.deepEqual(packOf(again.seen['ava']!), pack, 'the pack, once more');
    assert.deepEqual([ava()['gains'], ava()['owed'], doc('cleo')['gains']], [undefined, undefined, undefined]);
    assert.equal(stored('ava', 'gives', 'rh_glove'), stored('ava', 'gives', 'rh_glove', alone)! + 1, 'the glove, still once');
    assert.ok(!(stored('cleo', 'inventory', 'gold_001')! > 0), 'cleo still has none');
    assert.ok((stored('dmitri', 'inventory', 'rh_dropped') ?? 0) <= 1);
    assert.deepEqual(recordsTold(again), Object.keys(MADE));
    assert.deepEqual([sn().homes, sn().homesBy], [writtenCell.homes, writtenCell.homesBy], 'whose the things in a home are');
    assert.deepEqual((doc('bram')['followerPacks'] as Record<string, unknown>)['c:9427:1'], (writtenBram['followerPacks'] as Record<string, unknown>)['c:9427:1'], 'and the pack under the body');
  });

  test(`this build -> ${LIVE}: who was playing when it was stopped for the way back comes back as the same character`, { timeout: 300_000 }, () => {
    const { world } = playOn('current');
    const r = runLive<{ resumed: Record<string, unknown> }>(LIVE, 'resume', { ...liveSpec(world.root, world.tables), tokens: world.tokens });
    assert.deepEqual(r.resumed, world.chars);
  });
}

test('8093645c put back, and this build again: tools/after-rollback.mjs gives back what the old limits took, once, and doubles nothing', { timeout: 300_000 }, async () => {
  live = undefined!;
  live = playOn(BEFORE_CHRISTMAS).world;
  const root = copyDir(live.root), keep = join(root, '..', 'kept'), copy = join(keep, 'players-before-rollback.db');
  runLive('current', 'look', liveSpecOn(root));
  const store = new RecordStore(root), made: Record<string, string> = {};
  await store.ready();
  for (const [k, [kind, data]] of Object.entries(MADE)) made[k] = (await store.create(kind, data as never, 'ava')).recordNetId;
  await store.close();
  const long = 'Τ' + 'here is a door behind the third barrel. '.repeat(8), cutNote = Buffer.from(long).subarray(0, 256).toString('utf8');
  const at = { cell: '#-2,-9', x: -14000.5, y: -71000 };
  const edit = (a: string, fn: (d: PlayerDoc) => void): void => {
    const db = new DatabaseSync(join(root, 'players.db'));
    try {
      const d = JSON.parse((db.prepare('SELECT doc FROM players WHERE key = ?').get(liveChar(a)) as { doc: string }).doc) as PlayerDoc;
      fn(d);
      db.prepare('UPDATE players SET doc = ? WHERE key = ?').run(JSON.stringify(d), liveChar(a));
    } finally { db.close(); }
  };
  // As the release leaves them: made things, high stats, long notes.
  for (const a of LIVE_ACCOUNTS) edit(a, (d) => {
    d.inventory = [...(d.inventory ?? []).filter((i) => !i.id.startsWith('mp_')), { id: made['long']!, n: 3 }, { id: made['plain']!, n: 5 }];
    d.stats!.attributes!['strength'] = 125; d.stats!.skills!['sneak'] = 120;
    d.mapNotes = [{ ...at, note: long }];
    d.corprus = a === 'bram' ? { w: 2, next: 100, k: 4 } : { k: 3 }; // finding 1782: ill a second time, and cured
  });
  const tool = (...args: string[]) => {
    const r = spawnSync(process.execPath, ['--no-warnings', join(SERVER_DIR, 'tools', 'after-rollback.mjs'), ...args], { encoding: 'utf8' });
    return { code: r.status, err: r.stderr, out: (r.stdout ? JSON.parse(r.stdout) : undefined) as { characters: { charId: string; given: Record<string, unknown>[]; left: Record<string, unknown>[] }[]; saved?: string } | undefined };
  };
  const inUse = new DatabaseSync(join(root, 'players.db'));
  inUse.prepare('SELECT count(*) FROM players').get();
  assert.match(tool('--copy', '--data', root, '--out', copy).err, /REFUSED: .* is in use: stop the server first/);
  inUse.close();
  assert.equal(tool('--copy', '--data', root, '--out', copy).code, 0);
  assert.equal(fs.statSync(copy).mode & 0o777, 0o600);
  assert.equal(tool('--copy', '--data', root, '--out', copy).code, 1, 'a copy is never written over');

  // The old build plays. Ava's page says what it could put back. Bram has also drunk, sold and found other things. Cleo stays away.
  const gold = (n: number) => ({ id: 'gold_001', n });
  runLive<Look>(BEFORE_CHRISTMAS, 'look', { ...liveSpecOn(root), then: {
    ava: [['PlayerInventory', { items: [gold(225), { id: 'iron_longsword', n: 1 }, { id: made['plain'], n: 5 }] }],
      ['PlayerAttributes', { strength: 125, intelligence: 45 }], ['PlayerSkills', { longblade: 31, sneak: 120 }], ['PlayerMapNotes', { list: [{ ...at, note: cutNote }] }], ['PlayerCorprus', {}]],
    bram: [['PlayerInventory', { items: [gold(180), { id: made['plain'], n: 2 }, { id: 'iron dagger', n: 1 }] }],
      ['PlayerAttributes', { strength: 90, intelligence: 45 }], ['PlayerMapNotes', { list: [{ ...at, note: 'gone by now' }] }], ['PlayerCorprus', { w: 3, next: 120 }]],
  } });
  const doc = (a: string): PlayerDoc => players(root).get(liveChar(a))!;
  const pack = (a: string): Record<string, number> => Object.fromEntries((doc(a).inventory ?? []).map((i) => [i.id, i.n]));
  assert.equal(pack('ava')[made['long']!], undefined, 'the old build has let it go');
  assert.deepEqual([doc('ava').stats!.attributes!['strength'], doc('ava').stats!.skills!['sneak']], [110, 110]);
  assert.equal(doc('ava').mapNotes![0]!.note, cutNote);
  assert.deepEqual([doc('ava').corprus, doc('bram').corprus], [undefined, { w: 3, next: 120 }]);
  // Dmitri was deleted meanwhile.
  { const db = new DatabaseSync(join(root, 'players.db')); db.prepare('DELETE FROM players WHERE key = ?').run(liveChar('dmitri')); db.close(); }

  const untouched = JSON.stringify([...players(root)]);
  const dry = tool('--before', copy, '--data', root);
  assert.equal(dry.code, 0, dry.err);
  assert.equal(JSON.stringify([...players(root)]), untouched, 'the dry run writes nothing');
  const of = (r: typeof dry, a: string) => r.out!.characters.find((c) => c.charId === liveChar(a));
  assert.deepEqual(of(dry, 'ava'), { charId: liveChar('ava'), left: [],
    given: [{ potion: made['long'], n: 3 }, { stat: 'strength', from: 110, to: 125 }, { stat: 'sneak', from: 110, to: 120 }, { note: at.cell, bytes: Buffer.byteLength(long) }, { corprus: 3 }] });
  assert.deepEqual(of(dry, 'bram')!.given, [{ potion: made['long'], n: 3 }, { corprus: 4 }], 'not the potions they drank');
  assert.deepEqual(of(dry, 'bram')!.left, [{ stat: 'strength', was: 125, now: 90, why: 'changed since' }, { note: at.cell, why: 'written anew since' }]);
  assert.equal(of(dry, 'cleo'), undefined, 'who did not sign in has lost nothing');
  assert.deepEqual(of(dry, 'dmitri'), { charId: liveChar('dmitri'), given: [], left: [{ why: 'the character is gone' }] });
  for (const name of ['Ava', 'Bram', 'Dmitri']) assert.ok(!`${dry.err}${JSON.stringify(dry.out)}`.includes(name), 'no names');

  const before = { ava: pack('ava'), bram: pack('bram') };
  const busy = new DatabaseSync(join(root, 'players.db'));
  busy.prepare('SELECT count(*) FROM players').get();
  assert.match(tool('--before', copy, '--data', root, '--apply', '--backup-dir', keep).err, /in use/);
  busy.close();
  assert.equal(JSON.stringify([...players(root)]), untouched);
  const done = tool('--before', copy, '--data', root, '--apply', '--backup-dir', keep);
  assert.equal(done.code, 0, done.err);
  assert.deepEqual(done.out!.characters, dry.out!.characters, 'it does what the dry run said');
  assert.equal(fs.statSync(done.out!.saved!).mode & 0o777, 0o600);
  for (const a of ['ava', 'bram'] as const) assert.deepEqual(pack(a), { ...before[a], [made['long']!]: 3 }, `${a}: the potions, and the rest of the pack as it is`);
  assert.deepEqual([doc('ava').stats!.attributes!['strength'], doc('ava').stats!.skills!['sneak'], doc('ava').mapNotes![0]!.note], [125, 120, long]);
  assert.equal(doc('bram').stats!.attributes!['strength'], 90);
  assert.deepEqual([doc('ava').corprus, doc('bram').corprus], [{ k: 3 }, { w: 3, next: 120, k: 4 }]);
  assert.equal(players(root).has(liveChar('dmitri')), false);

  // A second time: the marked copy is refused, and even without the mark there is nothing left to give.
  const given = JSON.stringify([...players(root)]);
  assert.match(tool('--before', copy, '--data', root, '--apply', '--backup-dir', keep).err, /REFUSED: .* was given back already/);
  { const db = new DatabaseSync(copy); db.exec('DROP TABLE after_rollback'); db.close(); }
  assert.deepEqual(tool('--before', copy, '--data', root, '--apply', '--backup-dir', keep).out!.characters.filter((c) => c.given.length > 0), []);
  assert.equal(JSON.stringify([...players(root)]), given);

  // And the release shows it to them.
  const again = runLive<Look>('current', 'look', { ...liveSpecOn(root), accounts: ['ava', 'bram'] });
  assert.equal((again.seen['ava']!.record!['inventory'] as { id: string; n: number }[]).find((i) => i.id === made['long'])?.n, 3);
  assert.ok(JSON.stringify(again.seen['ava']!.told['RecordsSync']).includes(made['long']!));
});

nodeTest('after-rollback.mjs: what is left out, and never lowered', async () => {
  // @ts-ignore -- a plain .mjs tool, no types
  const { giveBack } = await import('../tools/after-rollback.mjs');
  const strong = { effects: [{ magnitudeMin: 5, magnitudeMax: 101, duration: 10 }] }, records: Record<string, unknown> = { mp_potion_1: strong, mp_potion_2: strong };
  const potions = (id: string): unknown => records[id];
  const was = { inventory: [{ id: 'mp_potion_1', n: 4 }, { id: 'mp_potion_2', n: 2 }, { id: 'mp_potion_3', n: 1 }], stats: { attributes: { luck: 111, speed: 150 }, skills: { sneak: 110 } }, corprus: { k: 5 } };
  const now = { inventory: [{ id: 'mp_potion_2', n: 1 }], stats: { attributes: { luck: 130, speed: 110 }, skills: { sneak: 90 } }, corprus: { k: 7 } };
  const r = giveBack(was, now, potions);
  assert.deepEqual(r.given, [{ potion: 'mp_potion_1', n: 4 }, { stat: 'speed', from: 110, to: 150 }]);
  assert.deepEqual(r.left, [{ potion: 'mp_potion_2', n: 2, now: 1, why: 'some are there now' }, { potion: 'mp_potion_3', n: 1, why: 'its record is gone' },
    { stat: 'luck', was: 111, now: 130, why: 'changed since' }, { corprus: 5, now: 7, why: 'counted anew since' }]);
  assert.deepEqual(now, { inventory: [{ id: 'mp_potion_2', n: 1 }, { id: 'mp_potion_1', n: 4 }], stats: { attributes: { luck: 130, speed: 150 }, skills: { sneak: 90 } }, corprus: { k: 7 } });
  assert.deepEqual(giveBack(was, now, potions).given, [], 'a second time');
});
