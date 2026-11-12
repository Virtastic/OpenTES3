// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// The modlib additions for the browser's single-player manager (OT3-293): groundcover override,
// explicit plugin order, doc-level masters check/fix, origins and the doc merge, the reported
// master cycle and the deterministic folder sort. The server defaults are pinned by
// modlib-characterisation.test.ts; here each new option is shown NOT to change them.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  baseLoadOrder, cfgLines, checkDoc, codePointCompare, defaultModDir, fileWinners, findDataFolders,
  fixDocOrder, groundcoverReason, isGroundcover, mergeDocs, modKey, orderByMasters, orderByMastersReport,
  pairConflicts, parseModDoc, resolveMods, type InstalledMod, type ModDoc,
} from '../src/modlib';

const mod = (over: Partial<InstalledMod> & { slug: string }): InstalledMod => ({
  name: over.slug, archive: '', source: '', installedAt: '', enabled: true,
  plugins: [], archives: [], files: 1, bytes: 1, ...over,
});
const doc = (mods: InstalledMod[], entries: ModDoc['entries'] = []): ModDoc => ({ version: 2, entries, mods });
const BASE = ['Morrowind.esm'];

test('groundcover is tri-state: explicit false beats the filename', () => {
  assert.equal(isGroundcover({ file: 'Vurt Grass.esp' }), true);
  assert.equal(isGroundcover({ file: 'Vurt Grass.esp', groundcover: false }), false);
  assert.equal(isGroundcover({ file: 'Flora.esp', groundcover: true }), true);
  assert.equal(isGroundcover({ file: 'Flora.esp' }), false);
  assert.deepEqual(['Grass.esp', 'Flora.esp'].map((f) => groundcoverReason({ file: f })), ['name', 'none']);
  assert.equal(groundcoverReason({ file: 'Grass.esp', groundcover: false }), 'set');
  // parseModDoc keeps the false (it used to drop it, so the override could not survive a reload).
  const d = parseModDoc({ version: 2, mods: [{ slug: 'g', plugins: [{ file: 'Grass.esp', groundcover: false }, { file: 'B.esp' }] }] });
  assert.deepEqual(d.mods[0]!.plugins.map((p) => p.groundcover), [false, undefined]);
  const s = resolveMods(d);
  assert.deepEqual(s.groundcover, []);
  assert.deepEqual(s.content, ['Grass.esp', 'B.esp']);
});

test('honourPluginOrder: off keeps masters first, on keeps doc order but still masters before dependents', () => {
  const d = doc([
    mod({ slug: 'a', plugins: [{ file: 'Z.esp', enabled: true }, { file: 'A.esm', enabled: true }] }),
    mod({ slug: 'b', plugins: [{ file: 'Patch.esp', enabled: true, masters: ['Late.esp'] }, { file: 'Late.esp', enabled: true }] }),
  ]);
  assert.deepEqual(resolveMods(d).content, ['A.esm', 'Z.esp', 'Late.esp', 'Patch.esp']);
  assert.deepEqual(resolveMods(d, { honourPluginOrder: true }).content, ['Z.esp', 'A.esm', 'Late.esp', 'Patch.esp']);
  // baseLoadOrder: the given order is re-tiered by default, kept with honourOrder.
  const names = ['Morrowind.esm', 'Morrowind.bsa', 'x.esp', 'y.esm'];
  const order = [{ file: 'x.esp', enabled: true }, { file: 'y.esm', enabled: true }];
  assert.deepEqual(baseLoadOrder(names, order), { ok: true, contentFiles: ['Morrowind.esm', 'y.esm', 'x.esp'], archives: ['Morrowind.bsa'] });
  assert.deepEqual(baseLoadOrder(names, order, { honourOrder: true }),
    { ok: true, contentFiles: ['Morrowind.esm', 'x.esp', 'y.esm'], archives: ['Morrowind.bsa'] });
});

test('orderByMasters: same order as before, and the report names a cycle', () => {
  const declared = new Map([['a.esp', ['b.esp']], ['b.esp', ['a.esp']], ['c.esp', ['morrowind.esm']]]);
  const files = ['A.esp', 'B.esp', 'C.esp'];
  assert.deepEqual(orderByMasters(files, declared), ['C.esp', 'A.esp', 'B.esp']);
  const r = orderByMastersReport(files, declared);
  assert.deepEqual(r.order, ['C.esp', 'A.esp', 'B.esp']);
  assert.deepEqual(r.cycle, ['A.esp', 'B.esp']);
  assert.deepEqual(orderByMastersReport(['C.esp'], declared), { order: ['C.esp'] });
  const warned: string[] = [];
  resolveMods(doc([mod({ slug: 'x', plugins: [{ file: 'A.esp', enabled: true, masters: ['B.esp'] },
    { file: 'B.esp', enabled: true, masters: ['A.esp'] }] })]), {}, (e) => warned.push(e));
  assert.ok(warned.includes('mods.master_cycle'));
});

test('checkDoc: the masters report keyed by mod and plugin', () => {
  const d = doc([
    mod({ slug: 'patch', plugins: [{ file: 'P.esp', enabled: true, masters: ['Morrowind.esm', 'T.esm', 'Gone.esp'] }] }),
    mod({ slug: 'td', plugins: [{ file: 'T.esm', enabled: true, masters: ['Morrowind.esm'] }] }),
  ]);
  const r = checkDoc(d, BASE);
  assert.equal(r.ok, false);
  assert.deepEqual(r.missing, [{ mod: 'patch', plugin: 'P.esp', master: 'Gone.esp' }]);
  assert.deepEqual(r.misordered, [{ mod: 'patch', plugin: 'P.esp', master: 'T.esm', masterMod: 'td' }]);
  assert.deepEqual(r.byMod, { patch: { 'P.esp': { missing: ['Gone.esp'], misordered: ['T.esm'] } } });
  // Groundcover and switched-off plugins are not checked.
  assert.equal(checkDoc(doc([mod({ slug: 'g', plugins: [{ file: 'Grass.esp', enabled: true, masters: ['X.esp'] },
    { file: 'Off.esp', enabled: false, masters: ['X.esp'] }] })]), BASE).ok, true);
});

test('fixDocOrder: moves whole mods minimally, reorders inside a mod, refuses a split', () => {
  const td = mod({ slug: 'td', plugins: [{ file: 'T.esm', enabled: true }] });
  const tr = mod({ slug: 'tr', plugins: [{ file: 'TR.esm', enabled: true, masters: ['T.esm'] }] });
  const other = mod({ slug: 'other', plugins: [{ file: 'O.esp', enabled: true }] });
  const ok = fixDocOrder(doc([td, other, tr]), BASE);
  assert.ok(ok.ok && ok.movedMods.length === 0 && ok.movedPlugins.length === 0);
  const r = fixDocOrder(doc([tr, other, td]), BASE);
  assert.ok(r.ok);
  if (r.ok) {
    assert.deepEqual(r.doc.mods.map((m) => m.slug), ['other', 'td', 'tr']);
    assert.deepEqual(r.movedMods, ['other', 'td', 'tr']);
    assert.equal(checkDoc(r.doc, BASE).ok, true);
  }
  // Inside one mod.
  const inner = fixDocOrder(doc([mod({ slug: 'm', plugins: [{ file: 'B.esp', enabled: true, masters: ['A.esp'] }, { file: 'A.esp', enabled: true }] })]), BASE);
  assert.ok(inner.ok);
  if (inner.ok) {
    assert.deepEqual(inner.doc.mods[0]!.plugins.map((p) => p.file), ['A.esp', 'B.esp']);
    assert.deepEqual(inner.movedPlugins, [{ mod: 'm', plugin: 'A.esp' }, { mod: 'm', plugin: 'B.esp' }]);
  }
  // x needs y's Y1, y's Y2 needs x's X1: valid as plugins, impossible as whole mods.
  const split = fixDocOrder(doc([
    mod({ slug: 'x', plugins: [{ file: 'X1.esp', enabled: true }, { file: 'X2.esp', enabled: true, masters: ['Y1.esp'] }] }),
    mod({ slug: 'y', plugins: [{ file: 'Y1.esp', enabled: true }, { file: 'Y2.esp', enabled: true, masters: ['X1.esp'] }] }),
  ]), BASE);
  assert.equal(split.ok, false);
  if (!split.ok && split.reason === 'split') {
    assert.deepEqual(split.mods, ['x', 'y']);
    assert.deepEqual(split.edges.map((e) => `${e.plugin}<-${e.master}`).sort(), ['X2.esp<-Y1.esp', 'Y2.esp<-X1.esp']);
  } else assert.fail(`expected split, got ${JSON.stringify(split)}`);
  const cyc = fixDocOrder(doc([mod({ slug: 'a', plugins: [{ file: 'A.esp', enabled: true, masters: ['B.esp'] }] }),
    mod({ slug: 'b', plugins: [{ file: 'B.esp', enabled: true, masters: ['A.esp'] }] })]), BASE);
  assert.ok(!cyc.ok && cyc.reason === 'cycle');
  const miss = fixDocOrder(doc([mod({ slug: 'a', plugins: [{ file: 'A.esp', enabled: true, masters: ['Nope.esm'] }] })]), BASE);
  assert.ok(!miss.ok && miss.reason === 'missing-master');
});

test('origins: carried through parse, resolve, conflicts and cfg; untagged output unchanged', () => {
  assert.equal(modKey({ slug: 'tr' }), 'tr');
  assert.equal(modKey({ slug: 'tr', origin: 'player' }), 'player:tr');
  assert.equal(defaultModDir({ slug: 'tr' }), 'mods/tr');
  assert.equal(defaultModDir({ slug: 'tr', origin: 'operator' }), 'mods/operator/tr');
  const parsed = parseModDoc({ version: 2, mods: [{ slug: 'a', origin: 'player' }, { slug: 'b', origin: 'nope' }] });
  assert.deepEqual(parsed.mods.map((m) => m.origin), ['player', undefined]);

  const d = doc([
    mod({ slug: 'tr', origin: 'operator', plugins: [{ file: 'TR.esm', enabled: true }], archives: ['TR.bsa'] }),
    mod({ slug: 'tr', origin: 'player', plugins: [{ file: 'TR.esm', enabled: true }], archives: ['TR.bsa'] }),
    mod({ slug: 'swap', origin: 'player', plugins: [{ file: 'Morrowind.esm', enabled: true }] }),
  ]);
  const s = resolveMods(d);
  assert.deepEqual(s.dataDirs, ['mods/operator/tr', 'mods/player/tr']);
  assert.deepEqual(s.contentCollisions, [{ file: 'tr.esm', owners: ['operator:tr', 'player:tr'] }]);
  assert.deepEqual(s.bsaCollisions, [{ name: 'tr.bsa', owners: ['operator:tr', 'player:tr'] }]);
  assert.deepEqual(s.refused, [{ slug: 'swap', name: 'swap', files: ['Morrowind.esm'], origin: 'player' }]);
  const paths: Record<string, string> = { 'mods/operator/tr': '/mwmods/tr', 'mods/player/tr': '/opfs/tr' };
  assert.deepEqual(cfgLines(s, { dataDir: '/gd', baseContent: [], baseArchives: [], join: (a, x) => paths[x] ?? `${a}/${x}` })
    .filter((l) => l.startsWith('data=')), ['data=/gd', 'data=/mwmods/tr', 'data=/opfs/tr']);
  assert.deepEqual(resolveMods(d, { modDir: (m) => `custom/${m.slug}` }).dataDirs, ['custom/tr', 'custom/tr']);

  const files = (...f: string[]): Set<string> => new Set(f);
  assert.deepEqual(pairConflicts([{ slug: 'tr', origin: 'operator', files: files('a') }, { slug: 'tr', origin: 'player', files: files('a') }]),
    [{ winner: 'player:tr', loser: 'operator:tr', files: 1, sample: ['a'] }]);
  assert.deepEqual(fileWinners([{ slug: 'tr', origin: 'operator', files: ['A'] }, { slug: 'tr', origin: 'player', files: ['a'] }]),
    [{ path: 'a', winner: 'player:tr', losers: ['operator:tr'] }]);
  // Untagged: plain slugs, as before.
  assert.deepEqual(fileWinners([{ slug: 'x', files: ['A'] }, { slug: 'y', files: ['a'] }]), [{ path: 'a', winner: 'y', losers: ['x'] }]);
});

test('mergeDocs: operator first, player order honoured, collisions by (origin, slug)', () => {
  const op = doc([mod({ slug: 'tr' }), mod({ slug: 'grass', enabled: true }), mod({ slug: 'tr' })], [{ file: 'Morrowind.esm', enabled: true }]);
  const pl = doc([mod({ slug: 'tr' }), mod({ slug: 'mine' })]);
  const r = mergeDocs(op, pl, { operatorEnabled: { grass: false } });
  assert.deepEqual(r.doc.mods.map(modKey), ['operator:tr', 'operator:grass', 'player:tr', 'player:mine']);
  assert.deepEqual(r.duplicates, [{ origin: 'operator', slug: 'tr' }]);
  assert.equal(r.doc.mods[1]!.enabled, false);
  assert.deepEqual(r.doc.entries, [{ file: 'Morrowind.esm', enabled: true }]);
  // The player moved their mod above the operator's tr; operator grass is unnamed so stays first.
  const o = mergeDocs(op, pl, { order: ['player:mine', 'operator:tr', 'player:tr'] });
  assert.deepEqual(o.doc.mods.map(modKey), ['operator:grass', 'player:mine', 'operator:tr', 'player:tr']);
  assert.deepEqual(mergeDocs(op, pl, { order: ['player:mine'] }), mergeDocs(op, pl, { order: ['player:mine'] }));
  // Inputs are not mutated.
  assert.equal(op.mods[0]!.origin, undefined);
});

test('findDataFolders: localeCompare by default, code-point order on request', () => {
  const list = [{ path: 'b.esp', size: 1, isDir: false }, { path: 'A.esp', size: 1, isDir: false },
    { path: '_x.esp', size: 1, isDir: false }, { path: '1.esp', size: 1, isDir: false }];
  const det = findDataFolders(list, { deterministic: true })[0]!.plugins;
  assert.deepEqual(det, ['1.esp', '_x.esp', 'A.esp', 'b.esp']);
  assert.deepEqual([...det].sort(codePointCompare), det);
  // The default is the server's historical localeCompare order (whatever the ICU build says).
  assert.deepEqual(findDataFolders(list)[0]!.plugins, list.map((e) => e.path).sort((a, b) => a.localeCompare(b)));
  assert.equal(codePointCompare('a', 'A') > 0, true);
  assert.equal(codePointCompare('a', 'B') < 0, true);
});
