// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-293 part 2: single player's own save store (play/spsaves.js) -- its paths per source,
// the one-time move out of the shared /userdata database, import validation and the export zip
// -- and the page-level rule that an online boot never mounts, lists or writes it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';
import vm from 'node:vm';

const PLAY = join(import.meta.dirname, '..', '..', 'play');
const SRC = join(PLAY, 'spsaves.js');
const opts = existsSync(SRC) ? {} : { skip: 'play/ is not part of the server image' };

interface SaveInfo { ok: boolean; why?: string; masters?: string[]; player?: string; level?: number; depends?: string[] }
interface Paths { root: string; db: string; configOpenmw: string; saves: string; dataLocal: string; dataHome: string }
interface Plan { copies: { from: string; to: string; source: string }[]; deletes: string[]; dirs: { demo: string[]; mw: string[] } }
export interface SpSaves {
  SOURCES: string[]; ONLINE: Paths;
  sourceOf(search: string): string;
  spPaths(s: string): Paths;
  rewriteCfg(lines: string[], s: string): string[];
  parseSave(b: Uint8Array): SaveInfo;
  sourceOfSave(i: SaveInfo): string;
  importTarget(source: string, info: SaveInfo, fileName: string, keys: string[]): string;
  planMigration(legacy: { key: string; isDir: boolean; source?: string }[], existing: { demo?: string[]; mw?: string[] }): Plan;
  planSeed(source: string, legacyKeys: string[], targetKeys: string[]): { from: string; to: string }[];
  zipStore(files: { name: string; data: Uint8Array; time?: number }[]): Uint8Array;
  crc32(b: Uint8Array): number;
}

export function loadSpSaves(): SpSaves {
  const g0: Record<string, unknown> = { TextEncoder, TextDecoder, Uint8Array, DataView, ArrayBuffer, Set, Map, Date, Promise };
  const g = g0; g.globalThis = g;
  vm.runInNewContext(readFileSync(SRC, 'utf8'), g);
  return realm(g.OmwSpSaves as SpSaves);
}

// --- a synthetic OpenMW save: TES3{FORM,HEDR,MAST,DATA...} SAVE{PLNA,PLLE,PLCE,DEPE...} ---
const enc = new TextEncoder();
function sub(tag: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + data.length);
  out.set(enc.encode(tag), 0);
  new DataView(out.buffer).setUint32(4, data.length, true);
  out.set(data, 8);
  return out;
}
const z = (s: string) => enc.encode(s + '\0');
const u32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };
function rec(tag: string, parts: Uint8Array[]): Uint8Array {
  const body = cat(parts);
  const out = new Uint8Array(16 + body.length);
  out.set(enc.encode(tag), 0);
  new DataView(out.buffer).setUint32(4, body.length, true);
  out.set(body, 16);
  return out;
}
function cat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
// Results cross a VM realm: plain them, so deepEqual compares values, not prototypes.
const plain = (x: unknown): unknown => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
function realm<T extends object>(o: T): T {
  return new Proxy(o, { get(t, k) {
    const v = (t as Record<string | symbol, unknown>)[k];
    if (typeof v !== 'function') return Array.isArray(v) || (v && typeof v === 'object') ? plain(v) : v;
    return (...a: unknown[]) => {
      const r = (v as (...x: unknown[]) => unknown).apply(t, a);
      return r !== null && typeof r === 'object' && !ArrayBuffer.isView(r) ? plain(r) : r;
    };
  } });
}
export function fakeSave(o: { masters: string[]; player?: string; level?: number; form?: boolean }): Uint8Array {
  const head: Uint8Array[] = [];
  if (o.form !== false) head.push(sub('FORM', u32(30)));
  head.push(sub('HEDR', new Uint8Array(300)));
  for (const m of o.masters) head.push(sub('MAST', z(m)), sub('DATA', new Uint8Array(8)));
  const save = [sub('PLNA', z(o.player ?? 'Nerevar')), sub('PLLE', u32(o.level ?? 3)), sub('PLCE', z('Seyda Neen')),
    sub('TIME', new Uint8Array(4)), sub('DESC', z('d')), ...o.masters.map((m) => sub('DEPE', z(m))), sub('SCRN', new Uint8Array(16))];
  return cat([rec('TES3', head), rec('SAVE', save), rec('GAME', [sub('GMDT', new Uint8Array(8))])]);
}

test('each single-player source has its own database and paths; online keeps /userdata', opts, () => {
  const S = loadSpSaves();
  assert.deepEqual(S.SOURCES, ['demo', 'mw']);
  const demo = S.spPaths('demo'), mw = S.spPaths('mw');
  assert.equal(demo.db, '/omwsp/demo');
  assert.equal(mw.db, '/omwsp/mw');
  assert.equal(mw.saves, '/omwsp/mw/saves');
  assert.equal(mw.configOpenmw, '/omwsp/mw/config/openmw');
  assert.notEqual(demo.db, mw.db, 'a demo save must never be offered to the retail game');
  for (const p of [demo, mw]) assert.ok(!p.root.startsWith('/userdata'), 'not nested in the online database');
  assert.equal(S.ONLINE.db, '/userdata');
  assert.equal(S.ONLINE.configOpenmw, '/userdata/config/openmw');
  assert.throws(() => S.spPaths('online'));
  assert.equal(S.sourceOf('?nomw'), 'demo');
  assert.equal(S.sourceOf('?src=local'), 'mw');
  assert.equal(S.sourceOf('?src=hosted'), 'mw', 'own folder and hosted copy are the same game: shared saves');
});

test('the single-player cfg points user-data, data-local and config at its subtree only', opts, () => {
  const S = loadSpSaves();
  const baked = ['data=/gamedata', 'data-local=/userdata/data', 'user-data=/userdata', 'config="/userdata/config/openmw"', 'content=Land.esp'];
  assert.deepEqual(S.rewriteCfg(baked, 'demo'), ['data=/gamedata', 'data-local=/omwsp/demo/data', 'user-data=/omwsp/demo',
    'config="/omwsp/demo/config/openmw"', 'content=Land.esp']);
  assert.deepEqual(S.rewriteCfg(['config="/somewhere/else"'], 'mw'), ['config="/somewhere/else"']);
});

test('save header: an OpenMW save is read; a Morrowind .ess, garbage and a cut file are refused', opts, () => {
  const S = loadSpSaves();
  const info = S.parseSave(fakeSave({ masters: ['Morrowind.esm', 'Tribunal.esm'], player: 'Dagoth', level: 12 }));
  assert.equal(info.ok, true);
  assert.equal(info.player, 'Dagoth');
  assert.equal(info.level, 12);
  assert.deepEqual(info.masters, ['Morrowind.esm', 'Tribunal.esm']);
  assert.equal(S.sourceOfSave(info), 'mw');
  assert.equal(S.sourceOfSave(S.parseSave(fakeSave({ masters: ['openmw-template.omwgame', 'Land.esp'] }))), 'demo');
  assert.match(S.parseSave(fakeSave({ masters: ['Morrowind.esm'], form: false })).why!, /\.ess/);
  assert.equal(S.parseSave(enc.encode('PK\u0003\u0004 not a save at all, just bytes...')).ok, false);
  assert.equal(S.parseSave(new Uint8Array(0)).ok, false);
  const full = fakeSave({ masters: ['Morrowind.esm'] });
  assert.equal(S.parseSave(full.subarray(0, 200)).ok, false, 'cut inside the header');
  const noSave = cat([rec('TES3', [sub('FORM', u32(30)), sub('HEDR', new Uint8Array(300))]), rec('CELL', [sub('NAME', z('x'))])]);
  assert.match(S.parseSave(noSave).why!, /SAVE/);
});

test('import never overwrites: a name already taken is renamed, and the folder is the player', opts, () => {
  const S = loadSpSaves();
  const info = S.parseSave(fakeSave({ masters: ['Morrowind.esm'], player: 'Nerevar' }));
  const keys = ['/omwsp/mw/saves/Nerevar/1.omwsave', '/omwsp/mw/saves/Nerevar/1 (2).omwsave'];
  assert.equal(S.importTarget('mw', info, '2.omwsave', keys), '/omwsp/mw/saves/Nerevar/2.omwsave');
  assert.equal(S.importTarget('mw', info, '1.omwsave', keys), '/omwsp/mw/saves/Nerevar/1 (3).omwsave');
  assert.equal(S.importTarget('mw', info, '1.OMWSAVE', keys), '/omwsp/mw/saves/Nerevar/1 (3).omwsave', 'case-folded');
  const odd = S.parseSave(fakeSave({ masters: ['Morrowind.esm'], player: '../../x' }));
  assert.ok(S.importTarget('mw', odd, '../evil.omwsave', []).startsWith('/omwsp/mw/saves/'), 'no path escapes');
  assert.doesNotMatch(S.importTarget('mw', odd, '../evil.omwsave', []), /\.\.\//);
});

test('migration: legacy saves are split by game, collisions renamed, nothing else touched', opts, () => {
  const S = loadSpSaves();
  const legacy = [
    { key: '/userdata/saves', isDir: true },
    { key: '/userdata/saves/Nerevar', isDir: true },
    { key: '/userdata/saves/Nerevar/1.omwsave', isDir: false, source: 'mw' },
    { key: '/userdata/saves/Demo Guy/1.omwsave', isDir: false, source: 'demo' },
    { key: '/userdata/data-home/openmw/saves/Old/q.omwsave', isDir: false },          // unreadable -> mw
    { key: '/userdata/config/openmw/settings.cfg', isDir: false },                     // online's: never
    { key: '/userdata/config/openmw/global_storage.bin', isDir: false },
  ];
  const plan = S.planMigration(legacy, { mw: ['/omwsp/mw/saves/Nerevar/1.omwsave'] });
  assert.deepEqual(plan.copies, [
    { from: '/userdata/saves/Nerevar/1.omwsave', to: '/omwsp/mw/saves/Nerevar/1 (2).omwsave', source: 'mw' },
    { from: '/userdata/saves/Demo Guy/1.omwsave', to: '/omwsp/demo/saves/Demo Guy/1.omwsave', source: 'demo' },
    { from: '/userdata/data-home/openmw/saves/Old/q.omwsave', to: '/omwsp/mw/saves/Old/q.omwsave', source: 'mw' },
  ]);
  assert.deepEqual(plan.deletes, plan.copies.map((c) => c.from), 'only what was copied is deleted');
  assert.ok(!plan.deletes.some((k) => k.includes('/config/')), 'settings and Lua storage stay where online keeps them');
  assert.deepEqual(plan.dirs.demo, ['/omwsp/demo/saves', '/omwsp/demo/saves/Demo Guy']);
  assert.deepEqual(plan.dirs.mw, ['/omwsp/mw/saves', '/omwsp/mw/saves/Nerevar', '/omwsp/mw/saves/Old']);
  assert.deepEqual(S.planMigration([], {}).copies, [], 'nothing to move: an empty plan');
});

test('seeding copies key bindings and settings once, never over an existing file', opts, () => {
  const S = loadSpSaves();
  const legacyKeys = ['/userdata/config/openmw/settings.cfg', '/userdata/config/openmw/input_v3.xml', '/userdata/config/openmw/player_storage.bin'];
  assert.deepEqual(S.planSeed('demo', legacyKeys, []), [
    { from: '/userdata/config/openmw/settings.cfg', to: '/omwsp/demo/config/openmw/settings.cfg' },
    { from: '/userdata/config/openmw/input_v3.xml', to: '/omwsp/demo/config/openmw/input_v3.xml' },
  ]);
  assert.deepEqual(S.planSeed('mw', legacyKeys, ['/omwsp/mw/config/openmw/settings.cfg']).map((c) => c.to),
    ['/omwsp/mw/config/openmw/input_v3.xml']);
});

test('download-all zip is a valid store-only archive (CRC, sizes, UTF-8 names)', opts, () => {
  const S = loadSpSaves();
  const a = fakeSave({ masters: ['Morrowind.esm'] }), b = enc.encode('second');
  const zip = S.zipStore([{ name: 'mw/Nerevar/1.omwsave', data: a, time: Date.UTC(2026, 0, 2) }, { name: 'demo/Ü/2.omwsave', data: b }]);
  assert.equal(S.crc32(a), crc32(a));
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const eocd = zip.length - 22;
  assert.equal(dv.getUint32(eocd, true), 0x06054b50);
  assert.equal(dv.getUint16(eocd + 10, true), 2);
  let off = dv.getUint32(eocd + 16, true);
  const names: string[] = [];
  for (let i = 0; i < 2; i++) {
    assert.equal(dv.getUint32(off, true), 0x02014b50);
    const n = dv.getUint16(off + 28, true), lho = dv.getUint32(off + 42, true), size = dv.getUint32(off + 20, true);
    names.push(new TextDecoder().decode(zip.subarray(off + 46, off + 46 + n)));
    const ln = dv.getUint16(lho + 26, true);
    const data = zip.subarray(lho + 30 + ln, lho + 30 + ln + size);
    assert.equal(crc32(data), dv.getUint32(off + 16, true));
    off += 46 + n;
  }
  assert.deepEqual(names, ['mw/Nerevar/1.omwsave', 'demo/Ü/2.omwsave']);
  assert.ok(inflateRawSync !== undefined); // (store-only: nothing to inflate)
});

// ---- page level: online never mounts, lists or writes the single-player subtree ----------
const PAGE = join(PLAY, 'index.html');
const page = existsSync(PAGE) ? readFileSync(PAGE, 'utf8') : '';

test('index.html: only a boot without multiplayer picks the single-player store', { skip: page ? false : 'no play/' }, () => {
  const m = /\/\/ ---- OT3-293 SP STORAGE \(begin\) ----([\s\S]*?)\/\/ ---- OT3-293 SP STORAGE \(end\) ----/.exec(page);
  assert.ok(m, 'the delimited SP storage region');
  const region = m[1]!;
  assert.match(region, /var __userRoot = '\/userdata';/, 'online default is the path online always used');
  assert.match(region, /if \(!window\.__omwMPEnabled && window\.OmwSpSaves\)/, 'single player only');
  assert.match(region, /\} else __mountUserStore\(\);/, 'online mounts straight away, untouched');
  // No literal single-player path anywhere in the page: only OmwSpSaves names it, and only
  // behind the gate above.
  assert.doesNotMatch(page, /\/omwsp\b/);
  assert.doesNotMatch(page.replace(m[0], ''), /OmwSpSaves\.(migrate|seed|listSaves|importSave|readSave)/,
    'no other code path touches the single-player store');
  // The single-player cfg rewrite is never defined online, and every call site checks for it.
  const calls = page.match(/window\.__omwSpFinishCfg\(/g) ?? [];
  const guarded = page.match(/if \(window\.__omwSpFinishCfg\) cfg = window\.__omwSpFinishCfg\(/g) ?? [];
  assert.equal(guarded.length, 2, 'the retail rewrites (own folder, hosted/online)');
  assert.equal(calls.length, guarded.length + 1, '+ the demo rewrite inside the single-player block');
  assert.match(page, /if \(window\.__omwSpSource\) \{\s*\/\/[^\n]*\n[^\n]*\n\s*window\.__omwSpFinishCfg = /);
  // Online's own config marker line is still the one it always wrote.
  assert.match(page, /'config="\/userdata\/config\/openmw"',/);
});

test('index.html: the mount uses one root for everything it creates', { skip: page ? false : 'no play/' }, () => {
  const start = page.indexOf('function __mountUserStore(){');
  const end = page.indexOf('// ---- OT3-293 SP STORAGE: end of __mountUserStore ----');
  assert.ok(start > 0 && end > start);
  const body = page.slice(start, end);
  assert.match(body, /FS\.mount\(IDBFS, \{\}, __userRoot\)/);
  // The one '/userdata' left is the log line the harness greps for.
  assert.deepEqual(body.match(/'\/userdata[^']*'/g), null);
});

test('launcher.html: the saves panel reads storage directly and uploads nothing', () => {
  const L = join(PLAY, 'launcher.html');
  if (!existsSync(L)) return;
  const html = readFileSync(L, 'utf8');
  assert.match(html, /<script src="spsaves\.js"><\/script>/);
  const block = /SINGLE-PLAYER SAVES ON THE FRONT PAGE[\s\S]*?<\/script>/.exec(html)![0];
  assert.doesNotMatch(block, /fetch\(|XMLHttpRequest|sendBeacon/);
  assert.doesNotMatch(readFileSync(SRC, 'utf8'), /fetch\(|XMLHttpRequest|sendBeacon/);
});

// ---- import while that game runs in another tab: refused, by a Web Lock (OT3-293) ---------
// The game tab holds 'omw-sp-running-<source>' from before it mounts the store; an import into
// that game takes the same lock with ifAvailable and refuses when it cannot (the running tab
// would erase the imported file on its next save). A fake navigator.locks stands in.
function fakeLocks() {
  const held = new Set<string>();
  return {
    held,
    request(name: string, a: unknown, b?: unknown): Promise<unknown> {
      const o = (typeof a === 'function' ? {} : a) as { ifAvailable?: boolean };
      const cb = (typeof a === 'function' ? a : b) as (l: unknown) => unknown;
      if (held.has(name)) {
        if (o.ifAvailable) return Promise.resolve(cb(null));
        return new Promise(() => {}); // queued (never granted in these tests)
      }
      held.add(name);
      return Promise.resolve(cb({ name })).finally(() => held.delete(name));
    },
  };
}
function loadRaw(): Record<string, (...a: unknown[]) => unknown> {
  const g: Record<string, unknown> = { TextEncoder, TextDecoder, Uint8Array, DataView, ArrayBuffer, Set, Map, Date, Promise };
  g.globalThis = g;
  vm.runInNewContext(readFileSync(SRC, 'utf8'), g);
  return g.OmwSpSaves as Record<string, (...a: unknown[]) => unknown>;
}

test('import decision: allowed without Web Locks or with the lock free, refused (saying why) while the game runs', opts, () => {
  const S = loadSpSaves() as unknown as { importDecision(s: boolean, l: unknown, src: string): { ok: boolean; why?: string; running?: boolean }; runningLock(s: string): string };
  assert.equal(S.importDecision(false, null, 'mw').ok, true, 'no Web Locks: nothing to check');
  assert.equal(S.importDecision(true, { name: 'x' }, 'mw').ok, true);
  const no = S.importDecision(true, null, 'demo');
  assert.equal(no.ok, false);
  assert.equal(no.running, true);
  assert.match(no.why!, /Free demo is running in another tab/);
  assert.match(no.why!, /erase the imported one/);
  assert.notEqual(S.runningLock('demo'), S.runningLock('mw'), 'one lock per game: the demo running never blocks a retail import');
});

test('import while that game holds the running lock writes nothing; the game tab holds it until it closes', opts, async () => {
  const S = loadRaw();
  const locks = fakeLocks();
  // The game tab: granted, and still held afterwards.
  assert.equal(await S.holdRunning!('mw', locks), true);
  assert.ok(locks.held.has('omw-sp-running-mw'));
  // No indexedDB in this VM: a write attempt would throw, so a clean refusal proves none happened.
  const r = await S.importSave!(fakeSave({ masters: ['Morrowind.esm'] }), 'a.omwsave', locks) as { ok: boolean; running?: boolean };
  assert.equal(r.ok, false);
  assert.equal(r.running, true);
  // A demo save is a different game: its lock is free, so the import goes ahead (to the write).
  await assert.rejects(() => S.importSave!(fakeSave({ masters: ['openmw-template.omwgame', 'Land.esp', 'ExampleSuite.omwaddon'] }), 'b.omwsave', locks) as Promise<unknown>,
    'proceeds to the IndexedDB write (absent here)');
  assert.equal(await S.holdRunning!('mw', null as unknown as undefined), false, 'no Web Locks in this VM: the game boots anyway');
});

test('delete and mod removal wait for no game running: refused while its tab holds the lock, nothing written', opts, async () => {
  const S = loadRaw();
  const locks = fakeLocks();
  assert.equal(await S.holdRunning!('mw', locks), true);
  // No indexedDB in this VM: a refusal that resolves cleanly proves no write was attempted.
  const r = await S.deleteSave!('mw', '/omwsp/mw/saves/x/a.omwsave', locks) as { ok: boolean; running?: boolean; why?: string };
  assert.equal(r.ok, false);
  assert.equal(r.running, true);
  assert.match(r.why!, /running in another tab/);
  // The other game's lock is free: the delete proceeds to the (absent) IndexedDB.
  await assert.rejects(() => S.deleteSave!('demo', '/omwsp/demo/saves/x/b.omwsave', locks) as Promise<unknown>);
  // Mod removal checks every game: one running is enough to refuse, and fn never runs.
  let ran = 0;
  const m = await S.whenNotRunning!(['demo', 'mw'], () => { ran++; return 'done'; }, locks) as { ok: boolean; source?: string };
  assert.equal(ran, 0);
  assert.equal(m.source, 'mw');
  assert.ok(!locks.held.has('omw-sp-running-demo'), 'the locks taken on the way are released');
  const free = fakeLocks();
  assert.equal(await S.whenNotRunning!(['demo', 'mw'], () => { ran++; return 'done'; }, free), 'done');
  assert.equal(ran, 1);
});

test('mods.html: removing a mod or all mods goes through the running guard', { skip: existsSync(join(PLAY, 'mods.html')) ? false : 'no play/' }, () => {
  const html = readFileSync(join(PLAY, 'mods.html'), 'utf8');
  assert.match(html, /whenNotRunning\(S\.SOURCES, \(\) => M\.removeMod\(/);
  assert.match(html, /whenNotRunning\(S\.SOURCES, \(\) => M\.removeAll\(\)\)/);
  assert.doesNotMatch(html.replace(/=> M\.remove(Mod|All)\(/g, ''), /M\.remove(Mod|All)\(/, 'no unguarded removal');
});

// ---- "Download save" from the running game (OT3-293) ---------------------------------------
// A fake Emscripten FS: { path: { dir } | { bytes, mtime } }.
function fakeFs(tree: Record<string, { bytes?: Uint8Array; mtime?: number }>) {
  const isDirPath = (p: string) => Object.keys(tree).some((k) => k.startsWith(p + '/'));
  return {
    analyzePath: (p: string) => ({ exists: p in tree || isDirPath(p) }),
    readdir: (p: string) => ['.', '..', ...new Set(Object.keys(tree).filter((k) => k.startsWith(p + '/')).map((k) => k.slice(p.length + 1).split('/')[0]!))],
    stat: (p: string) => {
      if (p in tree) return { mode: 0o100666, mtime: new Date(tree[p]!.mtime ?? 0) };
      if (isDirPath(p)) return { mode: 0o40777, mtime: new Date(0) };
      throw new Error('ENOENT ' + p);
    },
    isDir: (m: number) => (m & 0o170000) === 0o40000,
    readFile: (p: string) => tree[p]!.bytes!,
  };
}

test('download save: the newest .omwsave in the running FS, across characters; none -> null; junk refused', opts, () => {
  const S = loadRaw() as unknown as { exportFromFs(fs: unknown, root: string): null | { ok: boolean; name?: string; key?: string; bytes?: Uint8Array; why?: string; info?: { player: string } } };
  const root = '/omwsp/demo';
  assert.equal(S.exportFromFs(fakeFs({}), root), null, 'no saves folder');
  const a = fakeSave({ masters: ['template.omwgame'], player: 'Ann' });
  const b = fakeSave({ masters: ['template.omwgame'], player: 'Bob' });
  const fs = fakeFs({
    [root + '/saves/Ann/1.omwsave']: { bytes: a, mtime: 1000 },
    [root + '/saves/Bob/Quicksave.omwsave']: { bytes: b, mtime: 5000 },
    [root + '/saves/Bob/notes.txt']: { bytes: new Uint8Array(3), mtime: 9000 },
  });
  const r = S.exportFromFs(fs, root)!;
  assert.equal(r.ok, true);
  assert.equal(r.name, 'Quicksave.omwsave');
  assert.equal(r.key, root + '/saves/Bob/Quicksave.omwsave');
  assert.equal(r.info!.player, 'Bob');
  assert.equal(r.bytes!.length, b.length);
  const bad = S.exportFromFs(fakeFs({ [root + '/saves/X/x.omwsave']: { bytes: new Uint8Array(64), mtime: 1 } }), root)!;
  assert.equal(bad.ok, false);
  assert.match(bad.why!, /not an OpenMW save/);
});

test('index.html: "Download save" is single player only, a real button, synced first, reads the running FS', { skip: page ? false : 'no play/' }, () => {
  const m = /\/\/ ---- OT3-293 SP DOWNLOAD SAVE \(begin\) ----([\s\S]*?)\/\/ ---- OT3-293 SP DOWNLOAD SAVE \(end\) ----/.exec(page);
  assert.ok(m, 'the delimited download-save region');
  const r = m[1]!;
  assert.match(r, /if \(!window\.__omwSpSource \|\| window\.__omwMPEnabled\) return;/, 'refuses online');
  assert.match(r, /if \(window\.__omwSpSource\) \(function spSaveButton\(\)/, 'the button exists only in single player');
  assert.match(r, /if \(window\.__omwSpSource\) window\.__omwSpDownloadSave = /);
  assert.match(r, /createElement\('button'\)/, 'keyboard reachable: a real button');
  assert.match(r, /b\.type = 'button'/);
  assert.match(r, /setAttribute\('aria-label'/);
  assert.ok(r.indexOf('__omwSync()') < r.indexOf('exportFromFs('), 'sync before reading');
  assert.match(r, /exportFromFs\(FS, __userRoot\)/, 'the single-player root, never /userdata');
  assert.doesNotMatch(r, /fetch\(|XMLHttpRequest|sendBeacon|WebSocket|omw\.send/, 'nothing leaves the browser');
  // The whole region sits inside the single-player storage region (gated on no multiplayer).
  const sp = /\/\/ ---- OT3-293 SP STORAGE \(begin\) ----[\s\S]*?\/\/ ---- OT3-293 SP STORAGE \(end\) ----/.exec(page)![0];
  assert.ok(sp.includes(m[0]));
});

// OT3-605: in play the game wants the mouse, and SDL takes the pointer lock from the first
// input event it handles. A press on the button handed the release to the locked canvas, so no
// click reached the button (s300 on 34ad269c, twice). The press itself downloads, and the
// button keeps the press from the game; a keyboard click still works, and is not run twice.
test('index.html: "Download save" acts on the mouse press and keeps it from the game (OT3-605)', { skip: page ? false : 'no play/' }, () => {
  const r = /\/\/ ---- OT3-293 SP DOWNLOAD SAVE \(begin\) ----([\s\S]*?)\/\/ ---- OT3-293 SP DOWNLOAD SAVE \(end\) ----/.exec(page)![1]!;
  const down = /b\.addEventListener\('pointerdown', function\(e\)\{([\s\S]*?)\n {9}\}\);/.exec(r);
  assert.ok(down, 'a pointerdown handler on the button');
  const d = down[1]!;
  assert.ok(d.indexOf('e.stopPropagation()') >= 0 && d.indexOf('e.stopPropagation()') < d.indexOf('__spDownloadSave()'), 'the press never reaches SDL');
  assert.match(d, /if \(e\.button !== 0\) return;/, 'primary button only');
  assert.match(d, /e\.preventDefault\(\);/, 'no compatibility mousedown/mouseup for SDL to see');
  for (const ev of ['mousedown', 'mouseup', 'pointerup']) assert.match(r, new RegExp(`b\\.addEventListener\\('${ev}', stopForGame\\)`), ev + ' stopped at the button');
  // The handlers, run against a fake button and clock.
  const handlers: Record<string, (e: any) => void> = {};
  let n = 0, now = 1_000_000;
  const b = { addEventListener: (t: string, f: (e: any) => void) => { handlers[t] = f; } };
  const body = /var pressedAt = 0;[\s\S]*?b\.addEventListener\('click'[\s\S]*?\n {9}\}\);/.exec(r)![0];
  new Function('b', '__spDownloadSave', 'Date', body)(b, () => { n++; }, { now: () => now });
  const ev = (button = 0) => { const e = { button, stopped: false, prevented: false, stopPropagation() { e.stopped = true; }, preventDefault() { e.prevented = true; } }; return e; };
  const pd = ev(); handlers.pointerdown!(pd);
  assert.equal(n, 1, 'the press downloads');
  assert.ok(pd.stopped && pd.prevented);
  for (const t of ['mousedown', 'mouseup', 'pointerup']) { const e = ev(); handlers[t]!(e); assert.ok(e.stopped, t); }
  now += 50; handlers.click!(ev()); assert.equal(n, 1, 'the press\'s own click is not a second download');
  handlers.pointerdown!(ev(2)); assert.equal(n, 1, 'a right press does nothing');
  now += 5_000; handlers.click!(ev()); assert.equal(n, 2, 'Enter/Space on the focused button downloads');
});

test('launcher.html: each save has a Delete that confirms, goes through the guarded deleteSave and shows its refusal', () => {
  const L = join(PLAY, 'launcher.html');
  if (!existsSync(L)) return;
  const block = /SINGLE-PLAYER SAVES ON THE FRONT PAGE[\s\S]*?<\/script>/.exec(readFileSync(L, 'utf8'))![0];
  const del = /rm\.onclick = async \(\) => \{([\s\S]*?)\n {9}\};/.exec(block);
  assert.ok(del, 'a Delete handler per save');
  const h = del[1]!;
  assert.ok(h.indexOf('confirm(') >= 0 && h.indexOf('confirm(') < h.indexOf('S.deleteSave('), 'confirm before deleting');
  assert.match(h, /if \(!confirm\([^\n]*\)\) return;/, 'cancel deletes nothing');
  assert.match(h, /S\.deleteSave\(v\.source, v\.key\)/);
  assert.match(h, /if \(!r \|\| !r\.ok\) \{ say\(\(r && r\.why\)/, 'the running-game refusal is shown, and nothing re-renders as if deleted');
  assert.match(block, /rm\.type = 'button'/);
  assert.match(block, /rm\.setAttribute\('aria-label', 'Delete '/);
  assert.doesNotMatch(block, /indexedDB|objectStore/, 'no direct IndexedDB delete in the page: only the guarded deleteSave');
});

test('delete refusal while the game runs is the message the launcher shows', opts, async () => {
  const S = loadRaw();
  const locks = fakeLocks();
  await S.holdRunning!('demo', locks);
  const r = await S.deleteSave!('demo', '/omwsp/demo/saves/x/a.omwsave', locks) as { ok: boolean; why: string };
  assert.equal(r.ok, false);
  assert.match(r.why, /^Free demo is running in another tab\. Close that tab first/);
});
