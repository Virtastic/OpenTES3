// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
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
import nodeTest from 'node:test';
import assert from 'node:assert/strict';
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

// The fixture is written by OLD builds taken from git history (`git archive <commit>`). The image
// build runs this suite on a copy of server/ with no repository: skip everything there.
const HAVE_HISTORY = spawnSync('git', ['rev-parse', '--verify', '--quiet', '250907dd^{commit}'], { cwd: import.meta.dirname }).status === 0;
const test = (HAVE_HISTORY ? nodeTest : nodeTest.skip) as typeof nodeTest;
import { TestClient } from './helpers';
import {
  generateOldDataDir, runOld, writeTables, OLD_COMMIT, OLDEST_COMMIT, SETUP_WEEK_COMMIT, WORLD_ID, PEER_PASS, PASSWORD,
  L0, L1, SN, MH, SO, XC, FIXTURE_TAKEN, type OldDataDir,
} from './upgradefixture';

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
  const dst = join(fs.mkdtempSync(join(tmpdir(), 'omw-rehearsal-copy-')), 'data');
  fs.cpSync(src, dst, { recursive: true });
  return dst;
}

// ------------------------------------------------------------------------------------------
// The current server, booted as the image does (gateway layout, phase tables via OMW_PHASE_TABLES).

const TABLES = writeTables(join(fs.mkdtempSync(join(tmpdir(), 'omw-rehearsal-tables-')), 'phase-tables'), true);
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
  for (const d of p.values()) assert.equal(d.keyspace, undefined, 'the old build stamps no keyspace');
  // The old build's own `/quest set ... effects` wrote the scanner's keys: the bug being repaired.
  assert.deepEqual(Object.keys(p.get(C('bram'))!.facts![SN]!).sort(), ['c:100:0', 'c:101:0', 'c:103:0']);
  assert.deepEqual(Object.keys(p.get(C('bram'))!.facts![MH]!), ['c:200:1']);
  assert.equal(p.get(C('dmitri'))!.appearance?.name, 'Дмитрий Ñandu');
  assert.ok(players(fx.root, 'snapshots').size > 0, 'snapshots exist');
  pristine = dumpDir(fx.root);
});

test('A: backup with tools/backup-sqlite.mjs (cold), the archive opens and holds every row', { timeout: 120_000 }, () => {
  const out = join(fs.mkdtempSync(join(tmpdir(), 'omw-rehearsal-bk-')), 'backups');
  const r = backup(fx.root, out);
  assert.equal(r.status, 0, r.stderr);
  archive = join(out, fs.readdirSync(out).find((f) => f.endsWith('.tar.gz'))!);
  const x = join(fs.mkdtempSync(join(tmpdir(), 'omw-rehearsal-untar-')), 'data');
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
    sameBig(withoutKeyspace(after.get(k)!), d, `${k}: nothing but the stamp changed`);
  }
  const snaps = players(fx.root, 'snapshots');
  for (const [k, d] of snapsBefore) assert.deepEqual(withoutKeyspace(snaps.get(k)!), d, `snapshot ${k}`);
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
  const out = join(fs.mkdtempSync(join(tmpdir(), 'omw-rehearsal-dist-')), 'dist', 'tools');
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
  assert.match(text.stdout, /dry run: nothing written/);
  const mid = players(fx.root);
  sameBig([...mid.values()].map(withoutKeyspace), [...before.values()], 'the dry run wrote nothing');

  const bdir = fs.mkdtempSync(join(tmpdir(), 'omw-rehearsal-repairbk-'));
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

  const bdir = fs.mkdtempSync(join(tmpdir(), 'omw-rehearsal-migratebk-'));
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
  const dir = join(fs.mkdtempSync(join(tmpdir(), 'omw-rehearsal-alt-')), 'data');
  fs.mkdirSync(dir);
  assert.equal(spawnSync('tar', ['xzf', archive, '-C', dir]).status, 0);
  const args = ['--data', join(dir, 'worlds', WORLD_ID), '--shared', dir, '--tables', TABLES];
  const bk = fs.mkdtempSync(join(tmpdir(), 'omw-rehearsal-altbk-'));
  for (const t of ['repair-fact-keys', 'migrate-quest-facts'] as const) {
    const r = tool(t, [...args, '--apply', '--backup-dir', bk]);
    assert.equal(r.status, 0, `${t}: ${r.stderr}`);
  }
  const b = await boot(dir, L0);
  await b.close();
  const altP = players(dir);
  assert.equal(altP.size, finalPlayers.size);
  // (positions: E's logins stamped a fresh `at` on the main path)
  const facty = (d: PlayerDoc) => { const { positions: _p, ...r } = withoutKeyspace(d); return r; };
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
