// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// The shared mod module (src/modlib/, OT3-293), tested once, directly. The server wrappers keep
// their own tests (mods, mod-conflicts, mod-archive ...); the browser imports the same code.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  baseLoadOrder, cfgLines, checkMasters, classifyFile, emptyDoc, fileWinners, findDataFolders,
  fixOrder, isGroundcover, isValidSlug, joinPath, listTree, normalisePath, pairConflicts, fileSet,
  parseMasters, parseModDoc, readPluginMasters, resolveMods, slugify, tes3BodySize,
  type InstalledMod, type ModFs,
} from '../src/modlib';
import { buildPeerCfg, detectGameData } from '../src/core/gamedata';

const mod = (over: Partial<InstalledMod> & { slug: string }): InstalledMod => ({
  name: over.slug, archive: `${over.slug}.zip`, source: '', installedAt: '', enabled: true,
  plugins: [], archives: [], files: 1, bytes: 1, ...over,
});

// --- synthetic TES3 bytes (same shape mod-conflicts.test.ts builds) -------------------------
const enc = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));
const u32 = (n: number): Uint8Array => new Uint8Array(new Uint32Array([n]).buffer);
const cat = (...a: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of a) { out.set(x, o); o += x.length; }
  return out;
};
function tes3(masters: string[]): Uint8Array {
  const subs = [cat(enc('HEDR'), u32(300), new Uint8Array(300))];
  for (const m of masters) {
    const name = enc(`${m}\0`);
    subs.push(cat(enc('MAST'), u32(name.length), name), cat(enc('DATA'), u32(8), new Uint8Array(8)));
  }
  const body = cat(...subs);
  return cat(enc('TES3'), u32(body.length), u32(0), u32(0), body);
}

// --- kinds / slugs / paths ------------------------------------------------------------------

test('plugin kinds by extension', () => {
  assert.deepEqual(['a.ESM', 'b.esp', 'c.omwaddon', 'd.omwgame', 'e.omwscripts', 'f.BSA', 'g.ba2', 'h.nif', 'esm']
    .map(classifyFile), ['master', 'plugin', 'plugin', 'master', 'scripts', 'archive', 'archive', null, null]);
  assert.equal(isGroundcover({ file: 'Rem_AC_Grass.esp' }), true);
  assert.equal(isGroundcover({ file: 'Flora.esp', groundcover: true }), true);
  assert.equal(isGroundcover({ file: 'Flora.esp' }), false);
});

test('slugs', () => {
  assert.equal(slugify('Better Bodies 2.2.zip'), 'better-bodies-2-2');
  assert.equal(slugify('mods', () => 36), 'mod-10');
  assert.equal(slugify('!!!', () => 35), 'mod-z');
  assert.equal(isValidSlug('a-b-1'), true);
  assert.equal(isValidSlug('A'), false);
  assert.equal(isValidSlug('x'.repeat(65)), false);
});

test('path helpers', () => {
  assert.equal(normalisePath('a\\b//./c/'), 'a/b/c');
  assert.equal(joinPath('/gd/', 'mods/x'), '/gd/mods/x');
  assert.equal(joinPath('', 'a', '', 'b'), 'a/b');
});

// --- model ----------------------------------------------------------------------------------

test('parseModDoc keeps only the model, and only version 2', () => {
  const warned: string[] = [];
  assert.deepEqual(parseModDoc({ version: 1, mods: [] }, (e) => warned.push(e)), emptyDoc());
  assert.deepEqual(warned, ['admin.modlist_unknown_version']);
  assert.deepEqual(parseModDoc(null), emptyDoc());
  const d = parseModDoc({ version: 2, entries: [{ file: 'Tribunal.esm', enabled: false }, { nope: 1 }],
    mods: [{ slug: 'Bad Slug' }, { slug: 'ok', plugins: [{ file: 'A.esp', masters: ['Morrowind.esm'], groundcover: 'yes' }],
      replaces: ['Morrowind.esm', 'Other.esp'] }] });
  assert.deepEqual(d.entries, [{ file: 'Tribunal.esm', enabled: false }]);
  assert.equal(d.mods.length, 1);
  assert.deepEqual(d.mods[0]!.plugins, [{ file: 'A.esp', enabled: true, masters: ['Morrowind.esm'] }]);
  assert.deepEqual(d.mods[0]!.replaces, ['Morrowind.esm']);
  assert.equal(d.mods[0]!.name, 'ok');
});

// --- resolve + cfg lines --------------------------------------------------------------------

test('cfg lines: list order, switches, groundcover, kinds, masters before dependents', () => {
  const doc = { version: 2 as const, entries: [], mods: [
    mod({ slug: 'land', plugins: [{ file: 'Land.esm', enabled: true, masters: ['Data.esm'] }, { file: 'Land.omwscripts', enabled: true }] }),
    mod({ slug: 'data', plugins: [{ file: 'Data.esm', enabled: true }], archives: ['Data.bsa'] }),
    mod({ slug: 'tex', plugins: [] }),
    mod({ slug: 'opt', plugins: [{ file: 'Opt.esp', enabled: false }, { file: 'Grass.esp', enabled: true }, { file: 'Add.omwaddon', enabled: true }] }),
    mod({ slug: 'off', enabled: false, plugins: [{ file: 'Off.esp', enabled: true }], archives: ['Off.bsa'] }),
  ] };
  const warned: string[] = [];
  const stack = resolveMods(doc, {}, (e) => warned.push(e));
  assert.deepEqual(warned, []);
  assert.deepEqual(cfgLines(stack, { dataDir: '/gd', baseContent: ['Morrowind.esm'], baseArchives: ['Morrowind.bsa'], trailingContent: ['mp.omwscripts'] }), [
    'data=/gd', 'data=/gd/mods/land', 'data=/gd/mods/data', 'data=/gd/mods/tex', 'data=/gd/mods/opt',
    'content=Morrowind.esm', 'content=Data.esm', 'content=Land.esm', 'content=Land.omwscripts', 'content=Add.omwaddon',
    'content=mp.omwscripts', 'groundcover=Grass.esp', 'fallback-archive=Morrowind.bsa', 'fallback-archive=Data.bsa',
  ]);
});

test('resolve drops a plugin whose master is not loaded (cascading), incl. a switched-off expansion', () => {
  const doc = { version: 2 as const, entries: [{ file: 'Bloodmoon.esm', enabled: false }], mods: [
    mod({ slug: 'a', plugins: [{ file: 'BM.esp', enabled: true, masters: ['Bloodmoon.esm'] },
      { file: 'OnBM.esp', enabled: true, masters: ['BM.esp'] }, { file: 'Trib.esp', enabled: true, masters: ['Tribunal.esm'] }] }),
  ] };
  const warned: unknown[] = [];
  assert.deepEqual(resolveMods(doc, {}, (e, f) => warned.push([e, f])).content, ['Trib.esp']);
  assert.equal(warned.length, 2);
});

test('cfgLines matches the server peer cfg byte for byte', () => {
  const doc = { version: 2 as const, entries: [], mods: [mod({ slug: 'x', plugins: [{ file: 'X.esp', enabled: true }], archives: ['X.bsa'] }),
    mod({ slug: 'g', plugins: [{ file: 'g.esp', enabled: true, groundcover: true }] })] };
  const stack = resolveMods(doc);
  const data = { ok: true, dir: '/gd/', contentFiles: ['Morrowind.esm'], archives: ['Morrowind.bsa'], missing: [], reason: '' };
  const lines = cfgLines(stack, { dataDir: data.dir, baseContent: data.contentFiles, baseArchives: data.archives,
    trailingContent: ['mp.omwscripts'], join });
  const peer = buildPeerCfg(data, '/res', stack).split('\n').filter((l) => l !== '' && !l.startsWith('#') && !l.startsWith('resources='));
  assert.deepEqual(lines, peer);
  // The default joiner agrees with node's for the ordinary case.
  assert.deepEqual(cfgLines(stack, { dataDir: '/gd/', baseContent: [], baseArchives: [] })[1], 'data=/gd/mods/x');
});

// --- base game order ------------------------------------------------------------------------

test('baseLoadOrder agrees with detectGameData', () => {
  const cases: { files: string[]; order?: { file: string; enabled: boolean }[] }[] = [
    { files: ['Morrowind.esm', 'Morrowind.bsa', 'Tribunal.esm', 'Tribunal.bsa', 'Bloodmoon.esm', 'Bloodmoon.bsa', 'z.esp', 'A.esm', 'b.omwscripts', 'Aaa.bsa', 'x.ba2'] },
    { files: ['morrowind.esm', 'Morrowind.bsa', 'Bloodmoon.esm', 'Bloodmoon.bsa', 'z.esp', 'y.esp', 'C.esm'],
      order: [{ file: 'Bloodmoon.esm', enabled: false }, { file: 'z.esp', enabled: true }, { file: 'C.esm', enabled: false }] },
    { files: ['Morrowind.esm', 'Morrowind.bsa', 'Tribunal.esm'] },
    { files: ['Tribunal.esm'] },
  ];
  for (const c of cases) {
    const dir = tmpDir('modlib-base-');
    for (const f of c.files) writeFileSync(join(dir, f), '');
    const want = detectGameData(dir, c.order);
    const got = baseLoadOrder(c.files, c.order);
    assert.equal(got.ok, want.ok);
    if (got.ok) {
      assert.deepEqual(got.contentFiles, want.contentFiles);
      assert.deepEqual(got.archives, want.archives);
    } else {
      assert.deepEqual(got.missing, want.missing);
    }
  }
  assert.deepEqual(baseLoadOrder([]), { ok: false, problem: 'empty', missing: [] });
});

// --- masters ----------------------------------------------------------------------------------

test('header parsing on synthetic TES3 bytes', () => {
  assert.deepEqual(parseMasters(tes3(['Morrowind.esm', 'Tamriel_Data.esm'])), ['Morrowind.esm', 'Tamriel_Data.esm']);
  assert.deepEqual(parseMasters(tes3([])), []);
  assert.deepEqual(parseMasters(enc('not a plugin at all')), []);
  assert.deepEqual(parseMasters(tes3(['A.esm']).subarray(0, 10)), []);
  const full = tes3(['A.esm', 'B.esm']);
  assert.deepEqual(parseMasters(full.subarray(0, full.length - 20)), ['A.esm']); // truncated mid-second
  assert.deepEqual(parseMasters(tes3(['Café\u0080.esm'])), ['Café\u0080.esm']); // latin1, not cp1252
  assert.equal(tes3BodySize(enc('TES4xxxxxxxxxxxx')), null);
});

test('checkMasters: missing, switched off, unowned expansion, misordered', () => {
  const r = checkMasters([
    { file: 'Dep.esp', masters: ['Data.esm'] },
    { file: 'Data.esm', masters: ['morrowind.esm'] },
    { file: 'BM.esp', masters: ['Bloodmoon.esm'] },
    { file: 'Needs Off.esp', masters: ['Off.esp'] },
    { file: 'Off.esp', enabled: false },
    { file: 'Ghost.esp', masters: ['Nowhere.esm'], enabled: false },
  ], ['Morrowind.esm', 'Tribunal.esm']);
  assert.deepEqual(r, {
    ok: false,
    missing: [{ plugin: 'BM.esp', master: 'Bloodmoon.esm' }, { plugin: 'Needs Off.esp', master: 'Off.esp' }],
    misordered: [{ plugin: 'Dep.esp', master: 'Data.esm' }],
  });
  assert.equal(checkMasters([{ file: 'A.esm' }, { file: 'B.esp', masters: ['a.ESM'] }], []).ok, true);
});

test('fixOrder: stable, minimal, and says why when it cannot', () => {
  const base = ['Morrowind.esm'];
  // Already valid: unchanged.
  assert.deepEqual(fixOrder([{ file: 'A.esm' }, { file: 'B.esp', masters: ['A.esm'] }], base),
    { ok: true, order: ['A.esm', 'B.esp'], moved: [] });
  // A dependent too early slides to just after its master; the rest keep their places.
  assert.deepEqual(fixOrder([
    { file: 'X.esp' }, { file: 'Land.esm', masters: ['Data.esm', 'Morrowind.esm'] }, { file: 'Y.esp' },
    { file: 'Data.esm' }, { file: 'Off.esp', enabled: false, masters: ['Land.esm'] }, { file: 'Z.esp' },
  ], base), { ok: true, order: ['X.esp', 'Y.esp', 'Data.esm', 'Land.esm', 'Off.esp', 'Z.esp'], moved: ['Y.esp', 'Data.esm', 'Land.esm'] });
  // Missing master (an expansion not owned): no order fixes that.
  assert.deepEqual(fixOrder([{ file: 'BM.esp', masters: ['Bloodmoon.esm'] }], base),
    { ok: false, reason: 'missing-master', missing: [{ plugin: 'BM.esp', master: 'Bloodmoon.esm' }] });
  // Cycle: named.
  const c = fixOrder([{ file: 'Q.esp' }, { file: 'A.esp', masters: ['B.esp'] }, { file: 'B.esp', masters: ['C.esp'] }, { file: 'C.esp', masters: ['a.esp'] }], base);
  assert.equal(c.ok, false);
  assert.ok(!c.ok && c.reason === 'cycle');
  assert.deepEqual(!c.ok && c.reason === 'cycle' ? [...c.cycle].sort() : null, ['A.esp', 'B.esp', 'C.esp']);
  // A self-master is ignored rather than reported as a cycle.
  assert.equal(fixOrder([{ file: 'S.esp', masters: ['S.esp'] }], ['S.esp']).ok, true);
});

// --- conflicts --------------------------------------------------------------------------------

test('conflict winners: later wins, case-insensitive, three-way', () => {
  const mods = [
    { slug: 'a', files: ['Meshes/X.nif', 'Textures/T.dds', 'only-a.txt'] },
    { slug: 'b', files: ['meshes/x.NIF', 'TEXTURES/t.dds'] },
    { slug: 'c', files: ['MESHES/X.nif', 'readme.txt'] },
  ];
  assert.deepEqual(fileWinners(mods), [
    { path: 'meshes/x.nif', winner: 'c', losers: ['a', 'b'] },
    { path: 'textures/t.dds', winner: 'b', losers: ['a'] },
  ]);
  assert.deepEqual(pairConflicts(mods.map((m) => ({ slug: m.slug, files: fileSet(m.files) }))), [
    { winner: 'b', loser: 'a', files: 2, sample: ['meshes/x.nif', 'textures/t.dds'] },
    { winner: 'c', loser: 'a', files: 1, sample: ['meshes/x.nif'] },
    { winner: 'c', loser: 'b', files: 1, sample: ['meshes/x.nif'] },
  ]);
  assert.deepEqual(pairConflicts([{ slug: 'a', files: new Set() }, { slug: 'b', files: new Set(['x']) }]), []);
});

// --- mod roots ----------------------------------------------------------------------------------

test('mod-root detection on realistic trees', () => {
  const f = (path: string, size = 1) => ({ path, size, isDir: false });
  // Plugin + assets at the root.
  assert.deepEqual(findDataFolders([f('Foo.esp'), f('Meshes/a.nif'), f('Textures/x/b.dds'), f('readme.txt')]).map((c) => c.path), ['']);
  // A wrapper folder with a "Data Files" level.
  assert.deepEqual(findDataFolders([f('MyMod 1.2/Data Files/Foo.esp'), f('MyMod 1.2/Data Files/Textures/t.dds'), f('MyMod 1.2/Readme.txt')])
    .map((c) => [c.path, c.plugins, c.assetDirs]), [['MyMod 1.2/Data Files', ['Foo.esp'], ['Textures']]]);
  // Texture replacer: no plugin, just vanilla dirs.
  assert.deepEqual(findDataFolders([f('textures/tx_a.dds'), f('icons/i.dds')])[0]!.assetDirs, ['icons', 'textures']);
  // BSA-only mod in a folder.
  assert.deepEqual(findDataFolders([f('X/X.bsa'), f('X/X.esp')]).map((c) => [c.path, c.archives]), [['X', ['X.bsa']]]);
  // Several options, plugin-bearing one first; fomod/docs/dotfiles ignored.
  assert.deepEqual(findDataFolders([f('00 Core/A.esp'), f('01 Hi-res/Textures/a.dds', 9), f('01 Hi-res/Textures/b.dds', 9),
    f('fomod/x.esp'), f('.git/y.esp'), f('Docs/Meshes/m.nif')]).map((c) => c.path), ['00 Core', '01 Hi-res']);
  // Nothing recognisable.
  assert.deepEqual(findDataFolders([f('readme.txt')]), []);
});

// --- file access interface ---------------------------------------------------------------------

test('readPluginMasters and listTree over a caller-supplied fs', async () => {
  const files: Record<string, Uint8Array> = {
    'mod/Data Files/A.esp': tes3(['Morrowind.esm']),
    'mod/Data Files/Meshes/m.nif': new Uint8Array(5),
  };
  const reads: [string, number, number][] = [];
  const fs: ModFs = {
    async list(dir) {
      const pre = dir === '' ? '' : `${dir}/`;
      const seen = new Map<string, { name: string; isDir: boolean; size: number }>();
      for (const [p, b] of Object.entries(files)) {
        if (!p.startsWith(pre)) continue;
        const rest = p.slice(pre.length).split('/');
        seen.set(rest[0]!, { name: rest[0]!, isDir: rest.length > 1, size: rest.length > 1 ? 0 : b.length });
      }
      return [...seen.values()];
    },
    async read(path, start = 0, len) {
      const b = files[path];
      if (!b) throw new Error('ENOENT');
      reads.push([path, start, len ?? -1]);
      return b.subarray(start, len === undefined ? undefined : start + len);
    },
  };
  assert.deepEqual(await readPluginMasters(fs, 'mod/Data Files/A.esp'), ['Morrowind.esm']);
  assert.equal(reads.length, 2); // head, then exactly the header body
  assert.deepEqual(await readPluginMasters(fs, 'nope.esp'), []);
  const tree = await listTree(fs, 'mod');
  assert.deepEqual(tree.map((e) => e.path).sort(), ['Data Files', 'Data Files/A.esp', 'Data Files/Meshes', 'Data Files/Meshes/m.nif']);
  assert.deepEqual(findDataFolders(tree).map((c) => c.path), ['Data Files']);
});
