// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-293 part 2: single player's own mods (play/spmods.js) with the REAL shared module
// (src/modlib): the zip reader on archives built here, the data-folder pick on realistic trees,
// the boot cfg for every plugin kind, groundcover and the operator's optional mods, safe mode,
// profiles, the save/profile mapping, and that nothing in the mod flow sends anything anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateRawSync, crc32 } from 'node:zlib';
import vm from 'node:vm';
import * as modlib from '../src/modlib/index';
import { pageFn } from './pagecut';

const PLAY = join(import.meta.dirname, '..', '..', 'play');
const SRC = join(PLAY, 'spmods.js');
const opts = existsSync(SRC) ? {} : { skip: 'play/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
function load(storage: Record<string, string> = {}): Any {
  const g: Record<string, unknown> = {
    Blob, TextDecoder, TextEncoder, DecompressionStream, Uint8Array, Map, Set, Promise, Date, JSON, Math, DOMException,
    localStorage: { getItem: (k: string) => (k in storage ? storage[k] : null), setItem: (k: string, v: string) => { storage[k] = v; }, removeItem: (k: string) => { delete storage[k]; } },
  };
  g.globalThis = g;
  vm.runInNewContext(readFileSync(SRC, 'utf8'), g);
  return g.OmwSpMods;
}
const J = (x: unknown): Any => JSON.parse(JSON.stringify(x));

// ---- a zip written here, byte by byte -----------------------------------------------------
interface ZEnt { name: string; data?: Uint8Array; method?: 0 | 8 | 12; flags?: number; dir?: boolean }
function makeZip(ents: ZEnt[], o: { zip64Locator?: boolean } = {}): Uint8Array {
  const enc = new TextEncoder(), parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let off = 0;
  for (const e of ents) {
    const name = enc.encode(e.name), raw = e.data ?? new Uint8Array(0), method = e.dir ? 0 : (e.method ?? 8);
    const body = method === 8 ? new Uint8Array(deflateRawSync(raw)) : raw;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE((e.flags ?? 0) | 0x800, 6); lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc32(raw), 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE((e.flags ?? 0) | 0x800, 8); ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc32(raw), 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    parts.push(lh, name, body); central.push(ch, name);
    off += 30 + name.length + body.length;
  }
  const cdSize = central.reduce((n, p) => n + p.length, 0);
  const tail: Uint8Array[] = [];
  if (o.zip64Locator) { const l = Buffer.alloc(20); l.writeUInt32LE(0x07064b50, 0); tail.push(l); }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(ents.length, 8); end.writeUInt16LE(ents.length, 10);
  end.writeUInt32LE(cdSize, 12); end.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...parts, ...central, ...tail, end]));
}
async function readStream(s: ReadableStream<Uint8Array>): Promise<string> {
  return new TextDecoder().decode(new Uint8Array(await new Response(s).arrayBuffer()));
}

test('zip: stored and deflated entries read back exactly; folders and names as written', opts, async () => {
  const M = load();
  const big = 'x'.repeat(50_000) + 'end';
  const z = new Blob([makeZip([
    { name: 'TestMod/', dir: true },
    { name: 'TestMod/testmod.omwscripts', data: new TextEncoder().encode('GLOBAL: scripts/t.lua\n'), method: 0 },
    { name: 'TestMod/scripts/t.lua', data: new TextEncoder().encode(big) },
    { name: 'TestMod/Textures/Ü.dds', data: new Uint8Array([1, 2, 3]) },
  ])]);
  const r = await M.zipEntries(z);
  assert.equal(r.ok, true, r.why);
  assert.deepEqual(J(r.entries.map((e: Any) => [e.path, e.isDir, e.size])), [
    ['TestMod', true, 0], ['TestMod/testmod.omwscripts', false, 22], ['TestMod/scripts/t.lua', false, big.length], ['TestMod/Textures/Ü.dds', false, 3]]);
  assert.equal(await readStream(await M.zipStream(z, r.entries[1])), 'GLOBAL: scripts/t.lua\n');
  assert.equal(await readStream(await M.zipStream(z, r.entries[2])), big);
});

test('zip: ZIP64, encryption, other compression, path escapes and non-zips are refused', opts, async () => {
  const M = load();
  const one = { name: 'a.esp', data: new Uint8Array([1]) };
  srcMatch((await M.zipEntries(new Blob([makeZip([one], { zip64Locator: true })]))).why, /ZIP64/);
  srcMatch((await M.zipEntries(new Blob([makeZip([{ ...one, flags: 1 }])]))).why, /encrypted/);
  srcMatch((await M.zipEntries(new Blob([makeZip([{ ...one, method: 12 }])]))).why, /compression/);
  srcMatch((await M.zipEntries(new Blob([makeZip([{ name: '../evil.esp', data: new Uint8Array([1]) }])]))).why, /outside/);
  srcMatch((await M.zipEntries(new Blob([makeZip([{ name: '/abs.esp', data: new Uint8Array([1]) }])]))).why, /outside/);
  srcMatch((await M.zipEntries(new Blob([new Uint8Array([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, ...new Array(40).fill(0)])]))).why, /not a zip/);
  assert.equal(M.safeRel('a\\b\\c.dds'), 'a/b/c.dds');
  assert.equal(M.safeRel('a/../b'), null);
});

const L = (paths: string[]) => paths.map((p) => ({ path: p, size: 10, isDir: p.endsWith('/') ? true : false }))
  .map((e) => ({ ...e, path: e.path.replace(/\/$/, '') }));

test('mod root: the data folder is found by modlib on the shapes archives come in', opts, () => {
  const M = load();
  const deep = M.pickRoot(modlib, L(['MyMod/', 'MyMod/Data Files/', 'MyMod/Data Files/Foo.esp', 'MyMod/Data Files/Meshes/a.nif', 'MyMod/readme.txt']));
  assert.equal(deep.root, 'MyMod/Data Files');
  assert.deepEqual(J(deep.files.map((f: Any) => f.rel)), ['Foo.esp', 'Meshes/a.nif']);
  const flat = M.pickRoot(modlib, L(['Foo.esp', 'Textures/x.dds', 'fomod/info.xml']));
  assert.equal(flat.root, '');
  assert.deepEqual(J(flat.files.map((f: Any) => f.rel)), ['Foo.esp', 'Textures/x.dds'], 'fomod is never data');
  const two = M.pickRoot(modlib, L(['00 Core/Core.esp', '00 Core/Meshes/m.nif', '01 Options/Opt.esp']));
  assert.equal(two.root, '00 Core');
  assert.equal(two.candidates.length, 2, 'the other folder is reported, not silently dropped');
  const lua = M.pickRoot(modlib, L(['TestMod/testmod.omwscripts', 'TestMod/scripts/t/g.lua']));
  assert.equal(lua.root, 'TestMod');
  assert.equal(M.pickRoot(modlib, L(['readme.txt', 'pics/a.png'])).ok, false);
});

function installed(slug: string, plugins: Array<string | { file: string; masters?: string[]; groundcover?: boolean }>, archives: string[] = [], enabled = true): Any {
  return { slug, name: slug.toUpperCase(), archive: '', source: '', installedAt: '', enabled, archives, files: 1, bytes: 1,
    plugins: plugins.map((p) => (typeof p === 'string' ? { file: p, enabled: true } : { enabled: true, ...p })) };
}

test('boot cfg: every plugin kind, groundcover, archives and masters, through modlib', opts, () => {
  const M = load();
  const lines = ['data=./resources/vfs-mw', 'data=/gamedata', 'data-local=/userdata/data', 'content=openmw-template.omwgame', 'content=Land.esp', 'fallback=X,1'];
  const r = M.buildCfg(modlib, lines, {
    base: { dataDir: '/gamedata', content: ['openmw-template.omwgame', 'Land.esp'], archives: [] }, pack: null,
    playerRoot: '/omwspmods',
    playerMods: [
      installed('kinds', ['Kinds.esp', 'Master.esm', 'Game.omwgame', 'Add.omwaddon', 'Lua.omwscripts'], ['Kinds.bsa']),
      installed('grass', ['Vurt Grass.esp', { file: 'Lawn.esp', groundcover: false }]),
      installed('needy', [{ file: 'Needy.esp', masters: ['Absent.esm'] }, { file: 'Ok.esp', masters: ['Master.esm'] }]),
      installed('off', ['Off.esp'], [], false),
    ],
  });
  assert.deepEqual(J(r.lines), [
    'data=./resources/vfs-mw', 'data=/gamedata', 'data-local=/userdata/data', 'fallback=X,1',
    'data=/omwspmods/kinds', 'data=/omwspmods/grass', 'data=/omwspmods/needy',
    'content=openmw-template.omwgame', 'content=Land.esp',
    // The mod's own plugin order (honourPluginOrder): nothing here declares a master.
    'content=Kinds.esp', 'content=Master.esm', 'content=Game.omwgame', 'content=Add.omwaddon', 'content=Lua.omwscripts',
    'content=Lawn.esp', 'content=Ok.esp',
    'groundcover=Vurt Grass.esp',
    'fallback-archive=Kinds.bsa',
  ]);
  // The groundcover override, now modlib's own tri-state: "Lawn" is not grass by name; a
  // "grass" file switched off as groundcover loads as content=.
  const over = M.buildCfg(modlib, lines, { base: { dataDir: '/gamedata', content: [], archives: [] }, pack: null, playerRoot: '/r',
    playerMods: [installed('g', [{ file: 'Not Grass.esp', groundcover: false }, 'Real Grass.esp'])] });
  assert.ok(over.lines.includes('content=Not Grass.esp'));
  assert.ok(over.lines.includes('groundcover=Real Grass.esp'));
  // Needy.esp's master is not there: that plugin alone is left out.
  assert.ok(!r.lines.includes('content=Needy.esp'));
});

test('boot cfg: operator mods are switches (singlePlayerDefault, the profile, safe mode); online-only dirs are rebuilt', opts, () => {
  const M = load();
  const lines = ['data=/mwdata', 'config="/userdata/config/openmw"', 'fallback-archive=Morrowind.bsa', 'data=/mods', 'fallback-archive=openmw-web-assets.bsa',
    'data=/mwmods/tr', 'data=/mwmods/hd', 'content=Morrowind.esm', 'content=TR.esm', 'fallback=Movies_New_Game,mw_intro.bik'];
  const ops = [
    { slug: 'tr', name: 'Tamriel Rebuilt', root: '/mwmods/tr', plugins: ['TR.esm'], archives: ['TR.bsa'], groundcover: [], masters: {} },
    { slug: 'hd', name: 'HD', root: '/mwmods/hd', plugins: ['HD.esp'], archives: [], groundcover: [], masters: { 'hd.esp': ['TR.esm'] }, singlePlayerDefault: false },
  ];
  const base = { dataDir: '/mwdata', content: ['Morrowind.esm'], archives: ['Morrowind.bsa'] };
  const def = M.buildCfg(modlib, lines, { base, pack: 'openmw-web-assets.bsa', operatorMods: ops, operator: {}, playerMods: [installed('mine', ['Mine.esp'])], playerRoot: '/omwspmods' });
  assert.deepEqual(J(def.lines), ['data=/mwdata', 'config="/userdata/config/openmw"', 'fallback=Movies_New_Game,mw_intro.bik',
    'data=/mods', 'data=/mwmods/tr', 'data=/omwspmods/mine',
    'content=Morrowind.esm', 'content=TR.esm', 'content=Mine.esp',
    'fallback-archive=Morrowind.bsa', 'fallback-archive=openmw-web-assets.bsa', 'fallback-archive=TR.bsa']);
  const flipped = M.buildCfg(modlib, lines, { base, pack: null, operatorMods: ops, operator: { tr: false, hd: true }, playerMods: [], playerRoot: '/omwspmods' });
  assert.ok(!flipped.lines.includes('content=TR.esm'));
  assert.ok(!flipped.lines.includes('content=HD.esp'), 'HD needs TR, which the player switched off');
  assert.ok(flipped.lines.includes('data=/mwmods/hd'));
  const safe = M.buildCfg(modlib, lines, { base, pack: null, operatorMods: ops, operator: { tr: false, hd: true }, playerMods: [installed('mine', ['Mine.esp'])], playerRoot: '/omwspmods', safe: true });
  assert.deepEqual(J(safe.stack.content), ['TR.esm'], 'safe mode: the operator defaults, none of the player\'s mods or overrides');
  assert.equal(M.retailBase(modlib, ['Morrowind.esm', 'Morrowind.bsa', 'Tribunal.esm', 'Tribunal.bsa', 'A.omwaddon', 'B.esp'], []).content.join(','),
    'Morrowind.esm,Tribunal.esm,A.omwaddon,B.esp', 'all plugin kinds in the player\'s own Data Files');
  assert.equal(M.retailBase(modlib, ['Tribunal.esm'], []), null);
});

test('safe mode: offered only after a boot with mods that never reached its first frame', opts, () => {
  const M = load();
  const stack = (c: string[]) => ({ content: c, groundcover: [], archives: [], dataDirs: [] });
  const good = M.bootRecord(stack(['A.esp']), ['Mod A'], 'custom', 'mw');
  const pending = M.bootRecord(stack(['A.esp', 'B.esp']), ['Mod A', 'Mod B'], 'custom', 'mw');
  assert.equal(M.safeModeDecision(null, good).offer, false, 'the last boot reached its first frame');
  assert.equal(M.safeModeDecision({ ...good }, good).offer, false, 'same list as the last good boot: not the mods');
  assert.equal(M.safeModeDecision(M.bootRecord(stack([]), [], 'vanilla', 'mw'), good).offer, false, 'no mods: nothing to turn off');
  const d = M.safeModeDecision({ ...pending, error: 'Fatal error: Failed loading B.esp' }, good);
  assert.equal(d.offer, true);
  assert.deepEqual(J(d.added), ['Mod B']);
  srcMatch(d.error, /B\.esp/);
  assert.deepEqual(J(M.safeModeDecision(pending, null).changed), ['Mod A', 'Mod B'], 'never a good boot: every mod is a suspect');
  assert.notEqual(good.hash, pending.hash);
  assert.equal(M.listHash(['a.esp']), M.listHash(['A.ESP']));
});

test('profiles: Vanilla always exists and loads no player mod; switch, duplicate, delete, reorder', opts, () => {
  const M = load();
  let ps = M.parseProfiles(modlib, null);
  assert.deepEqual(J(ps.profiles.map((p: Any) => p.id)), ['vanilla', 'custom']);
  const inst = [installed('a', ['A.esp']), installed('b', ['B.esp'])];
  ps = { ...ps, profiles: ps.profiles.map((p: Any) => M.reconcile(p, inst, 'custom')) };
  assert.deepEqual(J(M.activeProfile(ps).doc.mods.map((m: Any) => [m.slug, m.enabled])), [['a', true], ['b', true]]);
  assert.deepEqual(J(ps.profiles[0].doc.mods.map((m: Any) => m.enabled)), [false, false], 'Vanilla: no player mods');
  ps = M.duplicateProfile(ps, 'custom', 'Heavy');
  assert.equal(M.activeProfile(ps).name, 'Heavy');
  const heavy = M.activeProfile(ps);
  heavy.doc = M.moveMod(heavy.doc, 1, 0);
  assert.deepEqual(J(heavy.doc.mods.map((m: Any) => m.slug)), ['b', 'a']);
  assert.deepEqual(J(M.activeProfile(M.switchProfile(ps, 'custom')).doc.mods.map((m: Any) => m.slug)), ['a', 'b'], 'profiles are independent');
  assert.equal(M.switchProfile(ps, 'nope').active, ps.active);
  assert.equal(M.deleteProfile(ps, 'vanilla').profiles.length, ps.profiles.length, 'Vanilla cannot be deleted');
  let only = M.deleteProfile(M.deleteProfile(ps, heavy.id), 'custom');
  assert.ok(only.profiles.some((p: Any) => p.id !== 'vanilla'), 'a custom profile always remains');
  // A removed mod drops out; a plugin keeps its switch and groundcover choice across an update.
  const p0 = { ...M.activeProfile(ps), doc: { ...M.activeProfile(ps).doc, mods: [{ ...installed('a', [{ file: 'A.esp', groundcover: false }]), plugins: [{ file: 'A.esp', enabled: false, groundcover: false }] }] } };
  const re = M.reconcile(p0, [installed('a', ['A.esp', 'A2.esp'])], null);
  assert.deepEqual(J(re.doc.mods[0].plugins), [{ file: 'A.esp', enabled: false, groundcover: false }, { file: 'A2.esp', enabled: true }]);
  only = M.parseProfiles(modlib, J(only));
  assert.ok(only.profiles.length >= 2);
});

test('saves remember the profile that made them; a mismatch names the missing plugins', opts, () => {
  const M = load();
  const rec = { profile: 'custom', profileName: 'My mods', hash: 'h1', content: ['A.esp', 'B.esp'], at: 1 };
  let r = M.recordSaves({}, ['/s/1.omwsave'], rec);
  assert.deepEqual(J(r.added), ['/s/1.omwsave']);
  r = M.recordSaves(r.map, ['/s/1.omwsave', '/s/2.omwsave'], { ...rec, profile: 'vanilla', content: [] });
  assert.equal(r.map['/s/1.omwsave'].profile, 'custom', 'first seen wins: a later boot never re-labels a save');
  assert.equal(r.map['/s/2.omwsave'].profile, 'vanilla');
  const ps = M.parseProfiles(modlib, null);
  const mm = M.saveMismatch(r.map['/s/1.omwsave'], ['A.esp'], ps);
  assert.deepEqual(J(mm), { missing: ['B.esp'], added: [], reordered: null, profile: 'custom', profileName: 'My mods', canSwitch: true });
  assert.equal(M.mismatchLabel(mm), 'Mods differ: missing');
  assert.equal(M.saveMismatch(r.map['/s/1.omwsave'], ['a.esp', 'b.esp', 'c.esp'], ps), null);
  assert.equal(M.saveMismatch({ profile: null, content: null }, [], ps), null, 'an unknown save is never flagged');
  assert.equal(M.saveMismatch({ ...rec, profile: 'gone' }, [], ps).canSwitch, false);
});

test('OT3-310: a save mismatch is classed reordered / added / missing, with the engine prompt wording', opts, () => {
  const M = load();
  const ps = M.parseProfiles(modlib, null);
  const rec = { profile: 'custom', profileName: 'My mods', content: ['A.esp', 'B.esp'] };
  const ro = M.saveMismatch(rec, ['b.esp', 'A.esp'], ps);
  assert.deepEqual(J(ro.reordered), { at: 1, was: 'A.esp', now: 'b.esp' });
  assert.equal(M.mismatchLabel(ro), 'Mods differ: reordered');
  srcMatch(M.mismatchDetail(ro, 'Now'), /Reordered: position 1 was A\.esp, now b\.esp\./);
  const both = M.saveMismatch(rec, ['B.esp', 'C.esp', 'A.esp'], ps);
  assert.deepEqual(J(both.added), ['C.esp']);
  assert.equal(M.mismatchLabel(both), 'Mods differ: reordered, added');
  assert.equal(M.saveMismatch(rec, ['A.esp', 'C.esp', 'B.esp'], ps), null, 'added alone, order kept: not flagged (as the engine)');
  const miss = M.saveMismatch(rec, ['B.esp', 'C.esp'], ps);
  assert.equal(miss.reordered, null, 'missing takes precedence over order, as in the engine');
  assert.equal(M.mismatchLabel(miss), 'Mods differ: added, missing');
  srcMatch(M.mismatchDetail(miss, 'Now'), /^Made with "My mods"\. Missing from "Now": A\.esp\. Added since: C\.esp\.$/);
  assert.equal(M.mismatchLabel(null), '');
});

test('space: refused with the numbers when it will not fit; the large-set warning names its threshold', opts, () => {
  const M = load();
  assert.equal(M.fits(100 * 2 ** 20, { usage: 0, quota: 10 * 2 ** 30 }).ok, true);
  const no = M.fits(900 * 2 ** 20, { usage: 200 * 2 ** 20, quota: 1024 * 2 ** 20 });
  assert.equal(no.ok, false);
  assert.equal(no.free, 824 * 2 ** 20);
  assert.equal(M.fits(1, null).ok, true, 'no estimate: the copy itself is the check');
  assert.equal(M.sizeWarning([{ enabled: true, bytes: 10 }]), null);
  assert.equal(M.sizeWarning([{ enabled: true, bytes: M.LARGE_BYTES + 1 }]).limit, M.LARGE_BYTES);
  assert.equal(M.sizeWarning([{ enabled: false, bytes: M.LARGE_BYTES + 1 }]), null);
});

test('the mod flow uploads nothing: no fetch, XHR, beacon or socket in its modules and pages', opts, () => {
  for (const f of ['spmods.js', 'spsaves.js', 'mods.html']) {
    const src = readFileSync(join(PLAY, f), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    srcNoMatch(src, /XMLHttpRequest|sendBeacon|new WebSocket|FormData|\bmethod\s*:\s*['"](POST|PUT|PATCH|DELETE)|\bbody\s*:(?!:)/i, `${f} must not send anything`);
    // The only request in the whole mod flow is the manager's GET of the server's own mod list.
    const fetches = src.match(/\bfetch\s*\([^)]*\)/g) ?? [];
    assert.deepEqual(fetches, f === 'mods.html' ? ["fetch('mwdata-mods.json', { cache: 'no-store' })"] : [], `${f}: unexpected request`);
  }
});

test('index.html: the mod store is read only by single player', { skip: existsSync(join(PLAY, 'index.html')) ? false : 'no play/' }, () => {
  const page = readFileSync(join(PLAY, 'index.html'), 'utf8');
  const m = /\/\/ ---- OT3-293 SP MODS \(begin\) ----([\s\S]*?)\/\/ ---- OT3-293 SP MODS \(end\) ----/.exec(page);
  assert.ok(m);
  const outside = page.replace(m[0], '');
  srcNoMatch(outside, /OmwSpMods\.(state|mountMods|loadProfiles|listInstalled|install|addZip)/, 'nothing else opens the mod store');
  srcNoMatch(page, /omw-sp-mods/, 'only spmods.js names the store');
  // __spPrepareMods is only ever called from the single-player branch.
  const calls = page.match(/(?<!function )__spPrepareMods\(\)/g) ?? [];
  assert.equal(calls.length, 1);
  srcMatch(page, /if \(window\.__omwSpSource\) \{[\s\S]{0,400}window\.__omwSpModsReady = __spPrepareMods\(\);/);
  // spsaves's gate is what sets __omwSpSource, and only without multiplayer.
  srcMatch(page, /if \(!window\.__omwMPEnabled && window\.OmwSpSaves\) \{\s*window\.__omwSpSource =/);
  assert.equal((page.match(/window\.__omwSpSource = /g) ?? []).length, 1);
});

test('stored lists from before mod origins (profiles.json version 1) are migrated on load, nothing lost', opts, () => {
  const M = load();
  const v1 = { version: 1, active: 'p1', profiles: [
    { id: 'vanilla', name: 'Vanilla', doc: { version: 2, entries: [], mods: [] }, operator: {} },
    { id: 'p1', name: 'Heavy', operator: { tr: false, 'op-hd': true }, doc: { version: 2, entries: [], mods: [
      { ...installed('b', [{ file: 'B2.esp', enabled: false } as Any, { file: 'B1.esp', groundcover: false }]), enabled: false },
      installed('my-a', ['A.esp']),
    ] } },
  ] };
  const ps = M.parseProfiles(modlib, J(v1));
  assert.equal(ps.version, 2);
  assert.equal(ps.active, 'p1');
  const p1 = M.activeProfile(ps);
  assert.equal(p1.name, 'Heavy');
  assert.deepEqual(J(p1.operator), { tr: false, hd: true }, 'operator switches keyed by the bare slug');
  assert.deepEqual(J(p1.doc.mods.map((m: Any) => [m.slug, m.origin, m.enabled])), [['b', 'player', false], ['my-a', 'player', true]]);
  // Against what is installed: order, switches, per-plugin choices and plugin order survive;
  // a boot-prefixed slug finds its mod.
  const re = M.reconcile(p1, [installed('a', ['A.esp']), installed('b', ['B1.esp', 'B2.esp'])], null);
  assert.deepEqual(J(re.doc.mods.map((m: Any) => [m.slug, m.origin, m.enabled])), [['b', 'player', false], ['a', 'player', true]]);
  assert.deepEqual(J(re.doc.mods[0].plugins), [{ file: 'B2.esp', enabled: false }, { file: 'B1.esp', enabled: true, groundcover: false }]);
  // Already version 2: read as is. Unknown versions start fresh, as before.
  assert.deepEqual(J(M.parseProfiles(modlib, J(ps))), J(ps));
  assert.deepEqual(J(M.parseProfiles(modlib, { version: 9, profiles: [] }).profiles.map((p: Any) => p.id)), ['vanilla', 'custom']);
  // A real 'my-' slug that is installed as such is left alone.
  assert.equal(M.reconcile(p1, [installed('my-a', ['A.esp'])], null).doc.mods[0].slug, 'my-a');
});

test('origins: operator and player mods with the same slug are two mods, each in mods/<origin>/<slug>', opts, () => {
  const M = load();
  const ops = [{ slug: 'x', name: 'Server X', root: '/mwmods/x', plugins: ['OpX.esp', 'Server Grass.esp'], archives: [], groundcover: [], masters: {} }];
  const sd = M.stackDoc(modlib, { operatorMods: ops, operator: {}, playerMods: [installed('x', ['MyX.esp'])], playerRoot: '/omwspmods' });
  assert.deepEqual(J(sd.doc.mods.map((m: Any) => [m.origin, m.slug])), [['operator', 'x'], ['player', 'x']]);
  assert.deepEqual(J(sd.paths), { 'mods/operator/x': '/mwmods/x', 'mods/player/x': '/omwspmods/x' });
  // The server said its "grass" plugin is not grass (not in its groundcover list): explicit false.
  assert.equal(sd.doc.mods[0].plugins[1].groundcover, false);
  const r = M.buildCfg(modlib, ['data=/gamedata'], { base: { dataDir: '/gamedata', content: [], archives: [] }, pack: null,
    operatorMods: ops, operator: {}, playerMods: [installed('x', ['MyX.esp'])], playerRoot: '/omwspmods' });
  assert.deepEqual(J(r.lines), ['data=/gamedata', 'data=/mwmods/x', 'data=/omwspmods/x', 'content=OpX.esp', 'content=Server Grass.esp', 'content=MyX.esp']);
});

test('plugin order inside a mod: kept from the install, moved by the player, honoured at boot', opts, () => {
  const M = load();
  const meta = M.describe(modlib, 's', 'S', '', [{ p: 'Zed.esp', s: 1 }, { p: 'Alpha.esm', s: 1 }, { p: 'Mid.esp', s: 1 }, { p: 'Sub/No.esp', s: 1 }]);
  assert.deepEqual(J(meta.plugins.map((p: Any) => p.file)), ['Zed.esp', 'Alpha.esm', 'Mid.esp'], 'no alphabetical or .esm-first sort');
  assert.equal(meta.origin, 'player');
  let doc = { version: 2, entries: [], mods: [installed('s', ['Zed.esp', 'Mid.esp', { file: 'Dep.esp', masters: ['Late.esp'] }, 'Late.esp'])] };
  doc = M.movePlugin(doc, 0, 1, 0);
  assert.deepEqual(J(doc.mods[0].plugins.map((p: Any) => p.file)), ['Mid.esp', 'Zed.esp', 'Dep.esp', 'Late.esp']);
  assert.equal(M.movePlugin(doc, 0, 9, 0), doc, 'out of range: unchanged');
  const r = M.buildCfg(modlib, ['data=/gamedata'], { base: { dataDir: '/gamedata', content: [], archives: [] }, pack: null, playerMods: doc.mods, playerRoot: '/r' });
  assert.deepEqual(J(r.stack.content), ['Mid.esp', 'Zed.esp', 'Late.esp', 'Dep.esp'], 'the player\'s order, a master still before its dependent');
});

// OT3-1495: a loose plugin whose master is not in the picked folder (live: TR_Mainland.esm
// without Tamriel_Data.esm, a fatal error at every boot) is named before the boot.
test('OT3-1495: looseMasterGaps names the missing master and what depends on the dropped plugin', opts, () => {
  const S = load();
  const names = ['Morrowind.esm', 'Morrowind.bsa', 'Tribunal.esm', 'TR_Mainland.esm', 'TR_Addon.esp', 'Fine.esp'];
  const gaps = S.looseMasterGaps([
    { file: 'TR_Mainland.esm', masters: ['Morrowind.esm', 'Tamriel_Data.esm'] },
    { file: 'TR_Addon.esp', masters: ['Morrowind.esm', 'tr_mainland.esm'] },
    { file: 'Fine.esp', masters: ['Morrowind.esm', 'Tribunal.esm'] },
  ], names);
  assert.deepEqual(JSON.parse(JSON.stringify(gaps)), [
    { file: 'TR_Mainland.esm', missing: ['Tamriel_Data.esm'] },
    { file: 'TR_Addon.esp', missing: ['tr_mainland.esm'] },
  ]);
  assert.equal(S.looseMasterMessage(gaps.slice(0, 1)), 'TR_Mainland.esm needs Tamriel_Data.esm, which is not in this folder.');
  assert.equal(S.looseMasterGaps([{ file: 'Fine.esp', masters: ['Morrowind.esm'] }], names).length, 0);
});

test('OT3-1495: the local folder page checks the masters before it builds the load order', opts, () => {
  const html = readFileSync(join(import.meta.dirname, '..', '..', 'play', 'index.html'), 'utf8');
  const body = html.slice(html.indexOf('async function mountAll(files, skip)'));
  assert.ok(body.indexOf('looseGaps(files)') > 0 && body.indexOf('looseGaps(files)') < body.indexOf('buildLoadOrder(rootFiles)'));
  srcMatch(html, /blob: function\(\)\{ return f\.handle\.getFile\(\); \}/);
});

// OT3-3574: live, 2026-12-25: a folder with Better Heads stopped at the start, because by name the
// Bloodmoon part comes before the master it needs.
test('OT3-3574: a plugin of the folder loads after every master it declares, the rest keeps its place', opts, () => {
  const S = load();
  const byName = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm', 'Better Heads Bloodmoon.esm', 'Better Heads Tribunal.esm',
    'Better Heads.esm', 'Patch.esm', 'a.esp', 'b.esp'];
  const plugins = [
    { file: 'Better Heads Bloodmoon.esm', masters: ['Morrowind.esm', 'Bloodmoon.esm', 'Better Heads.esm'] },
    { file: 'Better Heads Tribunal.esm', masters: ['Morrowind.esm', 'Tribunal.esm', 'better heads.ESM'] },
    { file: 'Better Heads.esm', masters: ['Morrowind.esm'] },
    { file: 'Patch.esm', masters: ['Morrowind.esm'] },
    { file: 'a.esp', masters: ['Morrowind.esm', 'b.esp'] },
    { file: 'b.esp', masters: ['Morrowind.esm'] },
  ];
  const order = [...S.looseOrder(modlib, byName, plugins)];
  assert.deepEqual(order.slice(0, 3), byName.slice(0, 3));
  for (const p of plugins) for (const m of p.masters) {
    const at = order.findIndex((f) => f.toLowerCase() === m.toLowerCase());
    assert.ok(at >= 0 && at < order.indexOf(p.file), `${p.file} after ${m}: ${order.join(', ')}`);
  }
  assert.equal(order.length, byName.length);
  const fine = ['Morrowind.esm', 'x.esm', 'y.esp'];
  assert.deepEqual([...S.looseOrder(modlib, fine, [{ file: 'y.esp', masters: ['x.esm'] }])], fine);
  assert.deepEqual([...S.looseOrder(null, byName, plugins)], byName);
  // The lines the engine gets: __spModCfg throws the page's own list away and builds it from the names again, so
  // the order has to be made there (a first mend sorted the other list, and the game still stopped).
  const html = readFileSync(join(PLAY, 'index.html'), 'utf8');
  const fn = html.slice(html.indexOf('function __spModCfg(lines, o){'));
  srcMatch(fn.slice(0, 1600), /content: S\.looseOrder\(M\.modlib, rb\.content, window\.__mwLoosePlugins\)/);
  srcMatch(html, /window\.__mwLoosePlugins = plugins;/);
  const names = [...byName].reverse().concat('Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa');
  const base = S.retailBase(modlib, names, []);
  const lines = S.buildCfg(modlib, ['content=old.esm'], { base: { dataDir: '/mwdata', content: S.looseOrder(modlib, base.content, plugins), archives: base.archives },
    operatorMods: [], operator: {}, playerMods: [], playerRoot: '/omwspmods' }).lines.filter((l: string) => l.startsWith('content='));
  const pos = (f: string) => lines.findIndex((l: string) => l.toLowerCase() === `content=${f.toLowerCase()}`);
  assert.ok(pos('Better Heads.esm') > 0 && pos('Better Heads.esm') < pos('Better Heads Bloodmoon.esm') && pos('Better Heads.esm') < pos('Better Heads Tribunal.esm'), lines.join(' '));
});

/** The page's own steps from the list by name to the file the engine reads (/openmw.cfg), with a file system that only holds that file. */
async function localCfg(names: string[], plugins: { file: string; masters: string[] }[], o: { noOrder?: boolean; mods?: Any[]; disabled?: string[]; online?: boolean } = {}): Promise<{ content: string[]; ready: string; errs: string[] }> {
  const html = readFileSync(join(PLAY, 'index.html'), 'utf8'), S = { ...load() }, body = html.slice(html.indexOf('async function mountAll(files, skip)'));
  const from = body.indexOf('var lo = buildLoadOrder(rootFiles);'), to = body.indexOf('})();', body.indexOf("removeRunDependency('mw-local');", from)) + 5;
  assert.ok(from > 0 && to > from, 'the steps are where they were');
  if (o.noOrder) delete S.looseOrder; // an old spmods.js out of a cache
  const said: [string, string?][] = [];
  let file = 'data=/gamedata\ncontent=builtin.esm\nfallback=X,1';
  const window: Any = { OmwSpMods: S, __mwLoosePlugins: plugins, __mwRootFiles: new Map(names.map((n) => [n.toLowerCase(), n])), __mwDisabled: o.disabled ?? [], __noMovies: true, __omwSpModsReady: Promise.resolve(),
    __omwMPEnabled: !!o.online, __omwSpSource: o.online ? '' : 'local', __omwSpMods: { modlib, profile: { id: 'p', name: 'P', operator: {} }, playerMods: o.mods ?? [], safe: false } };
  await new Promise<void>((done, fail) => {
    const g: Any = { window, Map, Set, Array, JSON, Promise, setTimeout, location: { search: '' }, rootFiles: window.__mwRootFiles, files: [{ rel: 'Morrowind.esm', blob: async () => null }], omwOwnAlphabet: async () => '', // finding 2824: an English copy
      append: (t: string, c?: string) => { said.push([t, c]); }, mountAssetPack: async () => null, omwLookCfgLines: () => [], omwTextsCfgWritten() {}, __keptMaps() {}, removeRunDependency: () => done(),
      FS: { analyzePath: () => ({ exists: true }), readFile: () => file, writeFile: (_: string, t: string) => { file = t; } } };
    vm.runInNewContext([pageFn(html, 'buildLoadOrder'), pageFn(html, '__spModCfg'),
      'if (window.__omwSpSource) window.__omwSpFinishCfg = function(l, o){ return __spModCfg(l, o || {}); };',
      `var run = async function(){ ${body.slice(from, to)} };`].join('\n'), g);
    g.run().catch(fail);
  });
  return { content: file.split('\n').filter((l) => l.startsWith('content=')).map((l) => l.slice(8)), ready: said.map(([t]) => t).find((t) => t.startsWith('[local] READY')) ?? '',
    errs: said.filter(([, c]) => c === 'err').map(([t]) => t) };
}

test('OT3-3574: the file the engine reads has every plugin of the folder after its masters, and the line in the log says the same', opts, async () => {
  const game = ['Morrowind.esm', 'Morrowind.bsa', 'Tribunal.esm', 'Tribunal.bsa', 'Bloodmoon.esm', 'Bloodmoon.bsa'], official = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'];
  const heads = [{ file: 'Better Heads Bloodmoon.esm', masters: ['Morrowind.esm', 'Bloodmoon.esm', 'Better Heads.esm'] }, { file: 'Better Heads Tribunal.esm', masters: ['Morrowind.esm', 'Tribunal.esm', 'better heads.ESM'] },
    { file: 'Better Heads.esm', masters: ['Morrowind.esm'] }];
  const all = [...game, ...heads.map((p) => p.file)];
  const r = await localCfg(all, heads);
  assert.deepEqual(r.errs, []);
  assert.deepEqual(r.content, [...official, 'Better Heads.esm', 'Better Heads Bloodmoon.esm', 'Better Heads Tribunal.esm']);
  assert.equal(r.ready, `[local] READY -> ${r.content.join(' + ')} (your files)`);

  // An expansion without its .bsa: __spModCfg makes no list then, and the page's own goes to the engine.
  const noBsa = await localCfg(all.filter((n) => n !== 'Tribunal.bsa'), heads);
  assert.deepEqual([noBsa.content, noBsa.ready], [r.content, r.ready]);

  // An .esp that needs another .esp; a folder that is in order already does not move.
  const esp = [{ file: 'a.esp', masters: ['Morrowind.esm', 'b.esp'] }, { file: 'b.esp', masters: ['Morrowind.esm'] }, { file: 'c.esp', masters: ['b.esp'] }, { file: 'x.esm', masters: ['Morrowind.esm'] }];
  assert.deepEqual((await localCfg([...game, 'a.esp', 'b.esp', 'c.esp', 'x.esm'], esp)).content, [...official, 'x.esm', 'b.esp', 'a.esp', 'c.esp']);
  const fine = [{ file: 'x.esm', masters: ['Morrowind.esm'] }, { file: 'y.esm', masters: ['x.esm'] }, { file: 'z.esp', masters: ['y.esm'] }];
  assert.deepEqual((await localCfg([...game, 'z.esp', 'y.esm', 'x.esm'], fine)).content, [...official, 'x.esm', 'y.esm', 'z.esp']);
  assert.deepEqual((await localCfg(game, [])).content, official);

  // An expansion switched off is not brought back by a plugin that names it; a master that is not in the folder (it sits in the player's mods) moves nothing.
  assert.deepEqual((await localCfg(all, heads, { disabled: ['Tribunal.esm'] })).content, ['Morrowind.esm', 'Bloodmoon.esm', 'Better Heads.esm', 'Better Heads Bloodmoon.esm', 'Better Heads Tribunal.esm']);
  assert.deepEqual((await localCfg([...game, 'a.esp', 'b.esp'], [{ file: 'a.esp', masters: ['In My Mods.esm'] }, { file: 'b.esp', masters: [] }])).content, [...official, 'a.esp', 'b.esp']);

  // The player's own mods stay behind the folder, in the order they were given.
  const mod = (slug: string, file: string) => ({ slug, name: slug, archive: '', source: '', installedAt: '', enabled: true, archives: [], files: 1, bytes: 1, plugins: [{ file, enabled: true, masters: ['Morrowind.esm'] }] });
  assert.deepEqual((await localCfg(all, heads, { mods: [mod('second', 'Z Mine.esp'), mod('first', 'A Mine.esp')] })).content, [...r.content, 'Z Mine.esp', 'A Mine.esp']);

  // Online the server's order counts; an old spmods.js out of a cache starts the game as before.
  assert.deepEqual((await localCfg(all, heads, { online: true })).content, [...official, ...heads.map((p) => p.file)]);
  assert.deepEqual((await localCfg(all, heads, { noOrder: true })).content, [...official, ...heads.map((p) => p.file)]);
});

// OT3-1496: live 'Security error when calling GetDirectory' (Firefox's words when a window has no
// site storage): told apart from a real failure, explained on the mods page.
test('OT3-1496: storeBlocked knows a window without site storage', opts, () => {
  const S = load();
  assert.equal(S.storeBlocked({ name: 'SecurityError', message: 'The operation is insecure.' }), true);
  assert.equal(S.storeBlocked(new Error('Security error when calling GetDirectory')), true);
  assert.equal(S.storeBlocked(new Error('NotFoundError')), false);
  assert.equal(S.storeBlocked(null), false);
  srcMatch(S.STORE_BLOCKED_TEXT, /private window/);
  const html = readFileSync(join(PLAY, 'index.html'), 'utf8');
  srcMatch(html, /storeBlocked\(e\)\) append\('\[sp-mods\] this browser window keeps no site files/);
  const mods = readFileSync(join(PLAY, 'mods.html'), 'utf8');
  srcMatch(mods, /if \(M\.storeBlocked\(e\)\) \{ \$\('mm-unsupported'\)\.textContent = M\.STORE_BLOCKED_TEXT/);
});
