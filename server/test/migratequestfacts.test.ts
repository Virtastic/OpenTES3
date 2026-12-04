// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-276 (P14): the offline migration that moves quest effects out of the shared cell docs into
// the characters' facts (tools/migrate-quest-facts.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { migrate, formatReport, LiveStoreError, type Change } from '../tools/migrate-quest-facts';
import { MAX_FACTS_PER_CELL, type CellFacts } from '../src/phase/facts';
import { repairFactKeys } from '../tools/repair-fact-keys';
import { cellStateBody } from '../src/core/worldstate';
import type { CellDoc } from '../src/persist/cellstore';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const CELL = '0,0';

function tablesDir(): string {
  const dir = join(tmpDataDir(), 'tables');
  mkdirSync(dir, { recursive: true });
  const refs: Record<string, Record<string, unknown>> = {
    [CELL]: {
      'c:10:0': { id: 'npc_a', ops: ['disable'], stages: ['q1:10'] },
      'c:11:0': { id: 'npc_b', ops: ['kill'], stages: ['q2:20'] },
      'c:12:0': { id: 'chest_a', ops: ['lock', 'unlock'], stages: ['q3:10'] },
      'c:13:0': { id: 'crate_a', ops: ['move'], stages: ['q3:20'] },
      'c:14:0': { id: 'npc_c', ops: ['enable', 'disable'], stages: ['q4:10', 'q4:50'] },
      'c:15:0': { id: 'npc_d', ops: ['disable'], stages: [] },
      'c:16:0': { id: 'npc_e', ops: ['delete'], stages: ['q5:10'] },
      'c:17:0': { id: 'story_x', ops: ['disable'], stages: [] },
      'c:18:0': { id: 'npc_f', ops: ['disable'], stages: ['q6:10'] },
      'c:19:0': { id: 'npc_g', ops: ['disable'], stages: [] },
    },
  };
  const effects = {
    stages: {
      'q1:10': [{ op: 'disable', target: 'npc_a', source: 'script:a' }],
      'q2:20': [{ op: 'kill', target: 'npc_b', source: 'script:b' }],
      'q3:10': [{ op: 'unlock', target: 'chest_a' }],
      'q3:20': [{ op: 'move', target: 'crate_a' }],
      'q4:10': [{ op: 'enable', target: 'npc_c' }],
      'q4:50': [{ op: 'disable', target: 'npc_c' }],
      'q5:10': [{ op: 'delete', target: 'npc_e' }],
      'q6:10': [{ op: 'disable', target: 'npc_f' }],
    },
    unattributed: [
      { op: 'disable', target: 'npc_d', source: 'script:d', when: [{ quest: 'q9', cmp: 'lt', value: 10 }] },
      { op: 'disable', target: 'npc_g', source: 'script:g', when: [{ global: 'g_done', cmp: 'eq', value: 1 }] },
    ],
  };
  const kills = { story_x: [{ quest: 'q7', index: 100, source: 'info:x' }] };
  writeFileSync(join(dir, 'phase-refs.json'), JSON.stringify(refs));
  writeFileSync(join(dir, 'phase-ref-effects.json'), JSON.stringify(effects));
  writeFileSync(join(dir, 'story-kills.json'), JSON.stringify(kills));
  return dir;
}
const TABLES = tablesDir();
// OT3-265: the tables above are keyed as the scanner writes them (Test.esm = file 0); the cell
// docs and facts below as the engine does (builtin.omwscripts = 0, Test.esm = 1), the list
// world.db stamps. A fixture keying both the same way hid that the tool matched nothing.
const WORLD_LIST = ['builtin.omwscripts', 'Test.esm'];

type Doc = Record<string, unknown>;
function makeStores(dir: string, chars: Record<string, Doc>, cells: Record<string, Doc>, stamp = true): void {
  mkdirSync(join(dir, 'world'), { recursive: true });
  const p = new DatabaseSync(join(dir, 'players.db'));
  p.exec('PRAGMA journal_mode=WAL');
  p.exec('CREATE TABLE IF NOT EXISTS players (key TEXT PRIMARY KEY, doc TEXT NOT NULL)');
  p.exec('CREATE TABLE IF NOT EXISTS erased (key TEXT PRIMARY KEY, at INTEGER NOT NULL)');
  for (const [k, d] of Object.entries(chars)) p.prepare('INSERT OR REPLACE INTO players VALUES (?, ?)').run(k, JSON.stringify(d));
  p.close();
  const w = new DatabaseSync(join(dir, 'world', 'world.db'));
  w.exec('PRAGMA journal_mode=WAL');
  w.exec('CREATE TABLE IF NOT EXISTS cells (cellKey TEXT PRIMARY KEY, doc TEXT NOT NULL)');
  w.exec('CREATE TABLE IF NOT EXISTS world_global (id INTEGER PRIMARY KEY CHECK (id = 1), doc TEXT NOT NULL)');
  if (stamp) w.prepare('INSERT OR REPLACE INTO world_global VALUES (1, ?)').run(JSON.stringify({ nextNetIdCeiling: 0, content: WORLD_LIST }));
  for (const [k, d] of Object.entries(cells)) w.prepare('INSERT OR REPLACE INTO cells VALUES (?, ?)').run(k, JSON.stringify(d));
  w.close();
}
function readAll(dir: string): { players: Record<string, Doc>; cells: Record<string, Doc> } {
  const p = new DatabaseSync(join(dir, 'players.db'));
  const players = Object.fromEntries((p.prepare('SELECT key, doc FROM players').all() as { key: string; doc: string }[]).map((r) => [r.key, JSON.parse(r.doc)]));
  p.close();
  const w = new DatabaseSync(join(dir, 'world', 'world.db'));
  const cells = Object.fromEntries((w.prepare('SELECT cellKey, doc FROM cells').all() as { cellKey: string; doc: string }[]).map((r) => [r.cellKey, JSON.parse(r.doc)]));
  w.close();
  return { players, cells };
}
const base = (extra: Doc = {}): Doc => ({ placed: {}, deleted: [], moved: {}, locks: {}, doors: {}, containers: {}, ...extra });
const char = (name: string, journal: Record<string, number> = {}, extra: Doc = {}): Doc => ({ appearance: { name }, journal, ...extra });
const find = (cs: Change[], ref: string, kind?: string) => cs.find((c) => c.refKey === ref && (kind === undefined || c.kind === kind));

/** The full synthetic world: every change kind, attributed to some, not to others. */
function fullWorld(): string {
  const dir = tmpDataDir();
  makeStores(dir, {
    ann: char('Ann', { q1: 10, q2: 20, q3: 20, q4: 50, q5: 10, q7: 100 }),
    bob: char('Bob', { q1: 20 }),
    cat: char('Cat', { q4: 10 }, { globals: { g_done: 1 } }),
  }, {
    [CELL]: base({
      enabled: { 'c:10:1': false, 'c:14:1': false, 'c:15:1': false, 'c:18:1': false, 'c:19:1': false, 'c:99:1': false },
      actorDeaths: { 'c:11:1': { deathNo: 1, atH: 5 }, 'c:17:1': { deathNo: 2, atH: 6, respawns: true, story: true } },
      locks: { 'c:12:1': null, 'c:98:1': 40 },
      moved: { 'c:13:1': { x: 1, y: 2, z: 3, rotZ: 0.5 }, 'c:97:1': { x: 0, y: 0, z: 0, rotZ: 0 } },
      deleted: ['c:16:1', 'c:96:1'],
      containers: { 'c:12:1': { items: [{ id: 'gold_001', n: 3 }], stateSeq: 1 } },
    }),
  });
  return dir;
}

test('dry run writes nothing and lists every change with its attribution', () => {
  const dir = fullWorld();
  const before = readAll(dir);
  const r = migrate({ data: dir, tables: TABLES });
  assert.deepEqual(readAll(dir), before, 'nothing written');
  assert.equal(r.mode, 'dry-run');
  const kinds = r.changes.map((c) => `${c.refKey}:${c.kind}`).sort();
  assert.deepEqual(kinds, ['c:10:1:disabled', 'c:11:1:dead', 'c:12:1:lock', 'c:13:1:moved', 'c:14:1:disabled', 'c:15:1:disabled',
    'c:16:1:deleted', 'c:17:1:dead', 'c:18:1:disabled', 'c:19:1:disabled']);
  // One character, two characters, nobody.
  assert.deepEqual(find(r.changes, 'c:11:1')!.attributed.map((a) => a.charId), ['ann']);
  assert.deepEqual(find(r.changes, 'c:10:1')!.attributed.map((a) => a.charId).sort(), ['ann', 'bob']);
  assert.equal(find(r.changes, 'c:18:1')!.outcome, 'unattributable-keep');
  srcMatch(find(r.changes, 'c:18:1')!.reason!, /no character has reached/);
  // Stage order: Cat is at q4:10 (enable), so the disable at q4:50 is Ann's alone.
  assert.deepEqual(find(r.changes, 'c:14:1')!.attributed.map((a) => a.charId), ['ann']);
  // An `lt`-only gate proves nothing; a global gate does (Cat's globals).
  assert.equal(find(r.changes, 'c:15:1')!.outcome, 'unattributable-keep');
  assert.deepEqual(find(r.changes, 'c:19:1')!.attributed.map((a) => [a.charId, a.via]), [['cat', 'when g_done eq 1']]);
  srcMatch(find(r.changes, 'c:17:1')!.attributed[0]!.via, /story-kill q7:100/);
  const text = formatReport(r);
  srcMatch(text, /\[0,0\]/);
  srcMatch(text, /"Ann"/);
  srcMatch(text, /dry-run \(nothing written\)/);
  assert.equal(r.totals['atDefault'], 0);
  // Non-phase refs (c:9x) are not even mentioned.
  assert.ok(!r.changes.some((c) => c.refKey.startsWith('c:9')));
});

test('apply: each change kind becomes the right fact, the base is restored, unattributable and non-phase state stay', () => {
  const dir = fullWorld();
  const backupDir = join(tmpDataDir(), 'bk');
  const r = migrate({ data: dir, tables: TABLES, apply: true, backupDir });
  assert.equal(r.drill?.ok, true);
  const { players, cells } = readAll(dir);
  const af = (players['ann'] as { facts: Record<string, Record<string, unknown>> }).facts[CELL]!;
  assert.deepEqual(af['c:10:1'], { t: 'disabled' });
  assert.deepEqual(af['c:11:1'], { t: 'dead' });
  assert.deepEqual(af['c:12:1'], { t: 'lock', level: 0 });
  assert.deepEqual(af['c:13:1'], { t: 'moved', cell: CELL, pos: [1, 2, 3], rot: [0, 0, 0.5] });
  assert.deepEqual(af['c:14:1'], { t: 'disabled' });
  assert.deepEqual(af['c:16:1'], { t: 'disabled' });
  assert.deepEqual(af['c:17:1'], { t: 'dead' });
  assert.deepEqual((players['bob'] as { facts: Record<string, Record<string, unknown>> }).facts[CELL], { 'c:10:1': { t: 'disabled' } });
  assert.deepEqual((players['cat'] as { facts: Record<string, Record<string, unknown>> }).facts[CELL], { 'c:19:1': { t: 'disabled' } });
  const c = cells[CELL] as Record<string, Record<string, unknown> & unknown[]>;
  assert.deepEqual(c['enabled'], { 'c:15:1': false, 'c:18:1': false, 'c:99:1': false }, 'unattributable and non-phase kept');
  assert.deepEqual(c['actorDeaths'], {});
  assert.deepEqual(c['locks'], { 'c:98:1': 40 });
  assert.deepEqual(c['moved'], { 'c:97:1': { x: 0, y: 0, z: 0, rotZ: 0 } });
  assert.deepEqual(c['deleted'], ['c:96:1']);
  assert.deepEqual(c['containers'], { 'c:12:1': { items: [{ id: 'gold_001', n: 3 }], stateSeq: 1 } }, 'containers stay shared');
  assert.ok(existsSync(r.backup!.players) && existsSync(r.backup!.world));
  assert.ok(existsSync(join(r.backup!.dir, 'drill.json')));

  // Idempotent: a second run has nothing to do (only the kept unattributable rows remain).
  const again = migrate({ data: dir, tables: TABLES });
  assert.equal(again.changes.filter((x) => x.outcome === 'migrate').length, 0);
  assert.deepEqual(again.changes.map((x) => x.outcome).sort(), ['unattributable-keep', 'unattributable-keep']);
  const before = readAll(dir);
  migrate({ data: dir, tables: TABLES, apply: true, backupDir });
  assert.deepEqual(readAll(dir), before, 'a re-apply changes nothing');
});

test('--unattributable=restore and per-ref overrides', () => {
  const dir = fullWorld();
  migrate({ data: dir, tables: TABLES, apply: true, backupDir: join(tmpDataDir(), 'bk'), unattributable: 'restore' });
  assert.deepEqual((readAll(dir).cells[CELL] as Doc)['enabled'], { 'c:99:1': false });

  const dir2 = fullWorld();
  const ovf = join(tmpDataDir(), 'ov.json');
  writeFileSync(ovf, JSON.stringify({ [`${CELL}|c:18:1`]: { chars: ['bob'] }, [`${CELL}|c:10:1`]: 'keep', [`${CELL}|c:15:1`]: 'restore' }));
  const r = migrate({ data: dir2, tables: TABLES, apply: true, backupDir: join(tmpDataDir(), 'bk'), overrides: ovf });
  assert.equal(find(r.changes, 'c:10:1')!.outcome, 'override-keep');
  const { players, cells } = readAll(dir2);
  assert.deepEqual((players['bob'] as { facts: Record<string, unknown> }).facts[CELL], { 'c:18:1': { t: 'disabled' } });
  assert.deepEqual((cells[CELL] as Doc)['enabled'], { 'c:10:1': false, 'c:99:1': false });
});

test('a fact cap is reported and the shared change kept, never silently trimmed', () => {
  const dir = tmpDataDir();
  const full: Record<string, unknown> = {};
  for (let i = 0; i < MAX_FACTS_PER_CELL; i++) full[`c:${1000 + i}:0`] = { t: 'disabled' };
  makeStores(dir, { ann: char('Ann', { q1: 10 }, { facts: { [CELL]: full } }) }, { [CELL]: base({ enabled: { 'c:10:1': false } }) });
  const r = migrate({ data: dir, tables: TABLES, apply: true, backupDir: join(tmpDataDir(), 'bk') });
  assert.equal(r.capHits.length, 1);
  assert.equal(find(r.changes, 'c:10:1')!.outcome, 'cap-blocked');
  assert.deepEqual((readAll(dir).cells[CELL] as Doc)['enabled'], { 'c:10:1': false });
  srcMatch(formatReport(r), /fact caps hit/);
});

test('refuses while the stores are open in another process (a live server)', async () => {
  const dir = fullWorld();
  const holder = spawn(process.execPath, ['-e', `const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(${JSON.stringify(join(dir, 'world', 'world.db'))});d.prepare('SELECT 1 FROM cells').get();console.log('open');setTimeout(()=>{},10000)`]);
  try {
    await new Promise<void>((res) => holder.stdout.once('data', () => res()));
    assert.throws(() => migrate({ data: dir, tables: TABLES }), (e: unknown) => e instanceof LiveStoreError && /world\.db .* open in another process/.test(String(e)));
  } finally { holder.kill(); }
  await new Promise((r) => holder.once('exit', r));
  assert.doesNotThrow(() => migrate({ data: dir, tables: TABLES }));
});

test('--apply needs --backup-dir; --restore-drill backs up and verifies without migrating', () => {
  const dir = fullWorld();
  assert.throws(() => migrate({ data: dir, tables: TABLES, apply: true }), /backup-dir/);
  const before = readAll(dir);
  const bk = join(tmpDataDir(), 'bk');
  const r = migrate({ data: dir, tables: TABLES, restoreDrill: true, backupDir: bk });
  assert.equal(r.drill!.ok, true);
  assert.ok(r.drill!.rows >= 4);
  srcMatch(r.backup!.restore, /cp .*players\.db/);
  assert.deepEqual(readAll(dir), before);
  assert.deepEqual(readdirSync(bk).filter((f) => f.endsWith('.drill')), [], 'the scratch restore is removed');
  // The backup holds the pre-migration world.
  const w = new DatabaseSync(r.backup!.world, { readOnly: true });
  assert.equal((w.prepare('SELECT count(*) AS n FROM cells').get() as { n: number }).n, 1);
  w.close();
});

test('a crash between the facts and the restore converges on re-run', () => {
  const dir = fullWorld();
  const bk = join(tmpDataDir(), 'bk');
  assert.throws(() => migrate({ data: dir, tables: TABLES, apply: true, backupDir: bk, crashAfterFacts: true }), /crashAfterFacts/);
  const mid = readAll(dir);
  assert.ok((mid.players['ann'] as { facts?: unknown }).facts, 'facts committed');
  assert.deepEqual((mid.cells[CELL] as { enabled: Record<string, boolean> }).enabled['c:10:1'], false, 'shared change still there: nobody lost the NPC from both');
  const r = migrate({ data: dir, tables: TABLES, apply: true, backupDir: bk });
  assert.equal(r.applied!.factsWritten, 0, 'facts already present: noop');
  assert.ok(r.applied!.refsRestored > 0);
  const fresh = fullWorld();
  migrate({ data: fresh, tables: TABLES, apply: true, backupDir: bk });
  assert.deepEqual(readAll(dir), readAll(fresh), 'same end state as an uninterrupted run');
});

test('an existing higher fact is kept; a story death with respawns migrates like any death', () => {
  const dir = tmpDataDir();
  makeStores(dir, { ann: char('Ann', { q7: 100, q1: 10 }, { facts: { [CELL]: { 'c:10:1': { t: 'dead' } } } }) },
    { [CELL]: base({ enabled: { 'c:10:1': false }, actorDeaths: { 'c:17:1': { deathNo: 3, atH: 1, respawns: true, story: true } } }) });
  const r = migrate({ data: dir, tables: TABLES, apply: true, backupDir: join(tmpDataDir(), 'bk') });
  assert.equal(find(r.changes, 'c:10:1')!.attributed[0]!.result, 'kept-existing');
  const { players, cells } = readAll(dir);
  assert.deepEqual((players['ann'] as { facts: Record<string, unknown> }).facts[CELL], { 'c:10:1': { t: 'dead' }, 'c:17:1': { t: 'dead' } });
  assert.deepEqual((cells[CELL] as Doc)['actorDeaths'], {});
  assert.deepEqual((cells[CELL] as Doc)['enabled'], {});
});

// The ticket's acceptance line, through the real server: after migration a character who had not
// done the quest sees the NPC again; one who had does not.
test('acceptance: after migration the real server shows the NPC to the one who did not do the quest only', async () => {
  const dir = tmpDataDir();
  type Body = { enabled: string[]; disabled: string[]; deaths: string[] };
  const boot = () => startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1' });
  const cellOf = async (c: TestClient): Promise<Body> => {
    c.sendCellChange(CELL, 0, 0, 0);
    return (await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as Body;
  };
  // The pre-migration server runs in its own process, as in production: a stopped server is an
  // exited process (an in-process PlayerStore keeps players.db open after close()).
  const script = join(tmpDataDir(), 'seed.mts');
  writeFileSync(script, `
    import { startServer } from ${JSON.stringify(join(import.meta.dirname, '../src/server.ts'))};
    import { TestClient } from ${JSON.stringify(join(import.meta.dirname, 'helpers.ts'))};
    const server = await startServer({ requireGameData: false, dataDir: ${JSON.stringify(dir)}, port: 0, host: '127.0.0.1' });
    const ids = {};
    for (const name of ['Doer', 'Other']) {
      const c = await TestClient.connect(server.port);
      await c.joinAsNew(name);
      c.sendCellChange(${JSON.stringify(CELL)}, 0, 0, 0);
      await c.waitEvent('WorldCellState', (v) => v.cellKey === ${JSON.stringify(CELL)});
      ids[name] = server.roster.inWorld().find((p) => p.name === name).charId;
      c.close();
    }
    await server.close();
    process.stderr.write('IDS ' + JSON.stringify(ids) + '\\n');
    process.exit(0);
  `);
  const runNode = (args: string[]) => new Promise<{ code: number | null; out: string; err: string }>((res) => {
    const ch = spawn(process.execPath, ['--import', 'tsx', ...args], { cwd: join(import.meta.dirname, '..') });
    let out = ''; let err = '';
    ch.stdout.on('data', (d) => { out += String(d); });
    ch.stderr.on('data', (d) => { err += String(d); });
    ch.on('exit', (code) => res({ code, out, err }));
  });
  const seeded = await runNode([script]);
  const ids = JSON.parse(/IDS (.*)/.exec(seeded.err)?.[1] ?? 'null') as Record<string, string>;
  assert.ok(ids, `seed failed: ${seeded.err.slice(-2000)}`);

  // The old world: the Doer's quest disabled npc_a and killed npc_b, in the SHARED doc.
  const p = new DatabaseSync(join(dir, 'players.db'));
  const row = p.prepare('SELECT doc FROM players WHERE key = ?').get(ids['Doer']!) as { doc: string };
  const doc = JSON.parse(row.doc);
  doc.journal = { ...(doc.journal ?? {}), q1: 10, q2: 20 };
  p.prepare('UPDATE players SET doc = ? WHERE key = ?').run(JSON.stringify(doc), ids['Doer']!);
  p.close();
  const w = new DatabaseSync(join(dir, 'world', 'world.db'));
  const cr = w.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(CELL) as { doc: string } | undefined;
  const cdoc = cr ? JSON.parse(cr.doc) : base();
  cdoc.enabled = { ...(cdoc.enabled ?? {}), 'c:10:1': false };
  cdoc.actorDeaths = { ...(cdoc.actorDeaths ?? {}), 'c:11:1': { deathNo: 1, atH: 0 } };
  w.prepare('INSERT OR REPLACE INTO cells (cellKey, doc) VALUES (?, ?)').run(CELL, JSON.stringify(cdoc));
  w.close();

  // The CLI, as the runbook runs it.
  const cli = await runNode(['tools/migrate-quest-facts.ts', '--data', dir, '--tables', TABLES, '--apply',
    '--backup-dir', join(tmpDataDir(), 'bk'), '--json', '--content-list', WORLD_LIST.join(',')]);
  assert.equal(cli.code, 0, cli.err);
  const r = JSON.parse(cli.out) as { changes: Change[] };
  assert.deepEqual(r.changes.map((c) => [c.refKey, c.outcome, c.attributed.map((a) => a.charId)]).sort(),
    [['c:10:1', 'migrate', [ids['Doer']]], ['c:11:1', 'migrate', [ids['Doer']]]]);

  const server = await boot();
  try {
    const bodies: Record<string, Body> = {};
    for (const name of ['Doer', 'Other']) {
      const c = await TestClient.connect(server.port);
      await c.joinExisting(name);
      bodies[name] = await cellOf(c);
      c.close();
    }
    const gone = (b: Body, ref: string) => b.disabled.includes(ref) || b.deaths.includes(ref);
    assert.equal(gone(bodies['Other']!, 'c:10:1'), false, 'Other sees npc_a again');
    assert.equal(gone(bodies['Other']!, 'c:11:1'), false, 'Other sees npc_b alive');
    assert.equal(gone(bodies['Doer']!, 'c:10:1'), true, 'the Doer still does not');
    assert.equal(gone(bodies['Doer']!, 'c:11:1'), true, 'npc_b is still dead for the Doer');
  } finally {
    await server.close();
  }
});

test('OT3-265: table keys are re-keyed into the stamped content list; a world.db without one refuses', () => {
  const dir = tmpDataDir();
  // A scanner-space key in a cell doc names builtin.omwscripts' ref 10: not phase-relevant.
  makeStores(dir, { ann: char('Ann', { q1: 10 }) }, { [CELL]: base({ enabled: { 'c:10:0': false, 'c:10:1': false } }) });
  const r = migrate({ data: dir, tables: TABLES });
  assert.deepEqual(r.contentList, WORLD_LIST);
  assert.deepEqual(r.changes.map((c) => c.refKey), ['c:10:1'], 'the wire key matched, the scanner key did not');
  const bare = tmpDataDir();
  makeStores(bare, { ann: char('Ann', { q1: 10 }) }, { [CELL]: base({ enabled: { 'c:10:1': false } }) }, false);
  assert.throws(() => migrate({ data: bare, tables: TABLES }), /no content list stamped/);
  assert.deepEqual(migrate({ data: bare, tables: TABLES, contentList: WORLD_LIST }).changes.map((c) => c.refKey), ['c:10:1']);
  // With phase-load-order.json the map is by name: the scan's file 0 sits at index 2 here.
  const named = join(tmpDataDir(), 'named');
  mkdirSync(named, { recursive: true });
  for (const f of ['phase-refs.json', 'phase-ref-effects.json', 'story-kills.json']) writeFileSync(join(named, f), readFileSync(join(TABLES, f)));
  writeFileSync(join(named, 'phase-load-order.json'), JSON.stringify(['Test.esm']));
  const d3 = tmpDataDir();
  makeStores(d3, { ann: char('Ann', { q1: 10 }) }, { [CELL]: base({ enabled: { 'c:10:2': false } }) }, false);
  assert.deepEqual(migrate({ data: d3, tables: named, contentList: ['builtin.omwscripts', 'x.omwscripts', 'Test.esm'] })
    .changes.map((c) => c.refKey), ['c:10:2']);
});

// OT3-305 (upgrade rehearsal): a doc stamped with ANOTHER content list (a gateway world on a
// different list wrote it last) holds keys of that list. Writing a world-space fact into it would
// be remapped again on load; leaving it out would restore the shared change from under a
// character who did the quest. Reported, and --apply refuses.
test('OT3-305: a character doc stamped with another content list is reported and blocks --apply', () => {
  const dir = tmpDataDir();
  makeStores(dir, {
    ann: char('Ann', { q1: 10 }, { keyspace: WORLD_LIST }),
    eve: char('Eve', { q1: 10 }, { keyspace: ['builtin.omwscripts', 'Extra.esp', 'Test.esm'] }),
  }, { [CELL]: base({ enabled: { 'c:10:1': false } }) });
  const before = readAll(dir);
  const r = migrate({ data: dir, tables: TABLES });
  assert.deepEqual(r.skippedStamped, ['eve']);
  assert.deepEqual(find(r.changes, 'c:10:1')!.attributed.map((a) => a.charId), ['ann']);
  srcMatch(formatReport(r), /NOT READ .*eve/);
  assert.throws(() => migrate({ data: dir, tables: TABLES, apply: true, backupDir: join(dir, 'bk') }), /stamped with another content list/);
  assert.deepEqual(readAll(dir), before, 'nothing migrated');
});

// OT3-276 acceptance point 2, per character, on a pre-phases data dir with characters (the live
// copy the tools were rehearsed on had none). The runbook's order: repair-fact-keys, then
// migrate-quest-facts, each dry, then --apply, then both again. The viewer bodies come from
// worldstate.cellStateBody, the function the server builds each human's WorldCellState with.
test('OT3-276: per character after repair + migrate: the doer keeps the effect, the others see the NPC again, a re-run changes nothing', () => {
  const dir = tmpDataDir();
  const OTHER_CELL = 'Balmora';
  const otherFacts = { [OTHER_CELL]: { 'c:50:1': { t: 'disabled' } }, [CELL]: { 'c:95:1': { t: 'enabled' } } };
  makeStores(dir, {
    // Did both quests. Before a1d0e331 `/quest set` wrote the npc_b kill fact in the scanner's
    // key space (c:11:0): repair-fact-keys must bring it to c:11:1 so the migration meets it.
    doer: char('Doer', { q1: 10, q2: 20 }, { facts: { [CELL]: { 'c:11:0': { t: 'dead' } } } }),
    // Started both quests but never reached the stages that disable / kill; has facts of their own.
    mid: char('Mid', { q1: 5, q2: 10 }, { facts: otherFacts }),
    // Never touched either quest.
    other: char('Other'),
  }, {
    // The old shared world: the Doer's quests disabled npc_a and killed npc_b for EVERYONE; a
    // non-phase ref (c:99:1) is disabled too and is nobody's quest.
    [CELL]: base({ enabled: { 'c:10:1': false, 'c:99:1': false }, actorDeaths: { 'c:11:1': { deathNo: 1, atH: 3 } } }),
  });
  const pristine = readAll(dir);
  const bk = join(tmpDataDir(), 'bk');

  // repair-fact-keys: dry, then apply. Only the Doer's legacy key moves.
  const rDry = repairFactKeys({ data: dir, tables: TABLES });
  assert.deepEqual(rDry.findings.map((f) => `${f.charId} ${f.refKey} ${f.outcome} ${f.to ?? ''}`), ['doer c:11:0 rewrite c:11:1']);
  assert.deepEqual(readAll(dir), pristine, 'repair dry run wrote nothing');
  assert.deepEqual(repairFactKeys({ data: dir, tables: TABLES, apply: true, backupDir: bk }).applied, { keysRewritten: 1, duplicatesDropped: 0, charactersWritten: 1 });

  // migrate-quest-facts: dry, then apply. Both effects are the Doer's alone.
  const mDry = migrate({ data: dir, tables: TABLES });
  const who = (ref: string) => find(mDry.changes, ref)!.attributed.map((a) => a.charId).sort();
  assert.deepEqual(mDry.changes.map((c) => `${c.refKey}:${c.kind}:${c.outcome}`).sort(), ['c:10:1:disabled:migrate', 'c:11:1:dead:migrate']);
  assert.deepEqual(who('c:10:1'), ['doer'], 'Mid (q1:5) and Other did not reach q1:10');
  assert.deepEqual(who('c:11:1'), ['doer'], 'Mid (q2:10) and Other did not reach q2:20');
  assert.equal(find(mDry.changes, 'c:11:1')!.attributed[0]!.result, 'noop', 'the repaired kill fact is already there');
  const m = migrate({ data: dir, tables: TABLES, apply: true, backupDir: bk });
  assert.equal(m.drill?.ok, true);

  const after = readAll(dir);
  type F = Record<string, CellFacts>;
  const factsOf = (k: string) => (after.players[k] as { facts?: F }).facts;
  assert.deepEqual(factsOf('doer')?.[CELL], { 'c:10:1': { t: 'disabled' }, 'c:11:1': { t: 'dead' } }, 'the Doer keeps both effects as facts');
  assert.deepEqual(factsOf('mid'), otherFacts, 'Mid: own facts unchanged, nothing added');
  assert.equal(Object.keys(factsOf('other') ?? {}).length, 0, 'Other: no fact');
  for (const k of ['mid', 'other']) assert.deepEqual(after.players[k], pristine.players[k], `${k}: doc untouched`);
  const cell = after.cells[CELL] as unknown as CellDoc;
  assert.deepEqual(cell.enabled, { 'c:99:1': false }, 'base restored for npc_a; the non-phase change stays shared');
  assert.deepEqual(cell.actorDeaths, {}, 'base restored for npc_b');

  // What each character's client is sent for the cell.
  const view = (k: string) => {
    const b = cellStateBody(CELL, cell, Object.keys(cell.actorDeaths ?? {}), false, k, undefined, factsOf(k)?.[CELL]) as
      { disabled: string[]; deaths: string[]; deleted: string[] };
    return (ref: string) => b.disabled.includes(ref) || b.deaths.includes(ref) || b.deleted.includes(ref);
  };
  const doerGone = view('doer'), midGone = view('mid'), otherGone = view('other');
  for (const ref of ['c:10:1', 'c:11:1']) {
    assert.equal(doerGone(ref), true, `the Doer: ${ref} stays gone`);
    assert.equal(midGone(ref), false, `Mid sees ${ref} again`);
    assert.equal(otherGone(ref), false, `Other sees ${ref} again`);
  }
  for (const g of [doerGone, midGone, otherGone]) assert.equal(g('c:99:1'), true, 'the shared non-phase change is everyone\'s');

  // Both tools again, dry and applied: nothing to do, the stores are unchanged.
  assert.equal(repairFactKeys({ data: dir, tables: TABLES }).findings.length, 0);
  assert.equal(repairFactKeys({ data: dir, tables: TABLES, apply: true, backupDir: bk }).applied, undefined);
  assert.equal(migrate({ data: dir, tables: TABLES }).changes.length, 0);
  migrate({ data: dir, tables: TABLES, apply: true, backupDir: bk });
  assert.deepEqual(readAll(dir), after, 'a second repair + migrate changes nothing');
});
