// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-293 part 3: the single-player mod manager's decisions (play/mods.html, the DOM-free
// <script id="mods-logic"> block) with the real shared module: per-plugin master reports,
// "Fix order" through modlib's fixDocOrder, the conflict view, and the groundcover
// classification shown with its source. Plus the page's wiring, pinned statically.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import * as modlib from '../src/modlib/index';

const PAGE = join(import.meta.dirname, '..', '..', 'play', 'mods.html');
const html = existsSync(PAGE) ? readFileSync(PAGE, 'utf8') : '';
const opts = html ? {} : { skip: 'play/ is not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const J = (x: unknown): Any => JSON.parse(JSON.stringify(x));

function load(): Any {
  const m = /<script id="mods-logic">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(m, 'the mods-logic block');
  const window: Record<string, unknown> = {};
  vm.runInNewContext(m[1]!, { window });
  return window.OmwModsUi;
}
const mod = (slug: string, plugins: Any[], extra: Any = {}): Any => ({ slug, name: slug, enabled: true, archives: [], files: 0, bytes: 0,
  plugins: plugins.map((p) => (typeof p === 'string' ? { file: p, enabled: true } : { enabled: true, ...p })), ...extra });

test('masters: modlib.checkDoc keyed by mod; "Fix order" is modlib.fixDocOrder with a plain message', opts, () => {
  const U = load();
  const doc = { version: 2, entries: [], mods: [
    mod('patch', [{ file: 'Patch.esp', masters: ['Base.esm', 'Morrowind.esm'] }], { origin: 'player', name: 'Patch' }),
    mod('base', [{ file: 'Base.esm', masters: ['Morrowind.esm'] }], { origin: 'player', name: 'Base' }),
    mod('needy', [{ file: 'Needy.esp', masters: ['Bloodmoon.esm'] }], { origin: 'player', name: 'Needy' }),
  ] };
  const c = U.checks(modlib, doc, 'mw');
  assert.deepEqual(J(c.report.byMod), { 'player:patch': { 'Patch.esp': { missing: [], misordered: ['Base.esm'] } },
    'player:needy': { 'Needy.esp': { missing: ['Bloodmoon.esm'], misordered: [] } } });
  assert.equal(U.checks(modlib, doc, 'goty').report.byMod['player:needy'], undefined, 'with the expansions it is fine');
  const fixed = U.fixOrder(modlib, { ...doc, mods: doc.mods.slice(0, 2) }, 'mw');
  assert.equal(fixed.ok, true);
  assert.deepEqual(J(fixed.doc.mods.map((m: Any) => m.slug)), ['base', 'patch']);
  assert.match(fixed.message, /^Order fixed: moved /);
  const miss = U.fixOrder(modlib, doc, 'mw');
  assert.equal(miss.reason, 'missing-master', 'no order fixes a missing master');
  assert.match(miss.message, /Needy\.esp needs Bloodmoon\.esm/);
  // Mods with no plugins (texture packs) need nothing, so they never wait: modlib takes the
  // earliest mod whose masters are placed, and only the dependent mod moves down.
  const tex = U.fixOrder(modlib, { ...doc, mods: [mod('tex', []), doc.mods[0], mod('tex2', []), doc.mods[1]] }, 'mw');
  assert.deepEqual(J(tex.doc.mods.map((m: Any) => m.slug)), ['tex', 'tex2', 'base', 'patch']);
  // Plugins inside one mod are reordered too.
  const inner = U.fixOrder(modlib, { ...doc, mods: [mod('one', [{ file: 'P.esp', masters: ['M.esm'] }, { file: 'M.esm' }], { origin: 'player', name: 'One' })] }, 'mw');
  assert.deepEqual(J(inner.doc.mods[0].plugins.map((p: Any) => p.file)), ['M.esm', 'P.esp']);
  assert.match(inner.message, /P\.esp \(in One\)|M\.esm \(in One\)/);
});

test('"Fix order" that would need a mod split around another names both mods in plain words', opts, () => {
  const U = load();
  const doc = { version: 2, entries: [], mods: [
    mod('a', [{ file: 'A1.esm' }, { file: 'A2.esp', masters: ['B1.esm'] }], { origin: 'player', name: 'Alpha Pack' }),
    mod('b', [{ file: 'B1.esm', masters: ['A1.esm'] }], { origin: 'player', name: 'Beta Lands' }),
  ] };
  const r = U.fixOrder(modlib, doc, 'mw');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'split');
  assert.deepEqual(J(r.mods).sort(), ['Alpha Pack', 'Beta Lands']);
  assert.match(r.message, /Alpha Pack/);
  assert.match(r.message, /Beta Lands/);
  assert.match(r.message, /A2\.esp, which needs B1\.esm from Beta Lands/);
  assert.doesNotMatch(r.message, /player:/, 'people see names, not keys');
});

test('conflicts: which mod wins each contested path, from modlib.fileWinners over enabled mods, with origins', opts, () => {
  const U = load();
  const f = (...p: string[]) => p.map((x) => ({ p: x, s: 1 }));
  const c = U.conflicts(modlib, [
    mod('a', [], { name: 'A', fileList: f('Textures/Rock.dds', 'Meshes/x.nif') }),
    mod('b', [], { name: 'B', origin: 'player', fileList: f('textures/rock.dds') }),
    mod('c', [], { name: 'C', enabled: false, fileList: f('meshes/x.nif') }),
  ]);
  assert.deepEqual(J(c), [{ path: 'textures/rock.dds', winner: 'B', losers: ['A'] }]);
  // Two mods with the same display name are still two mods (keyed by origin and slug).
  const same = U.conflicts(modlib, [mod('x1', [], { name: 'Same', fileList: f('a.dds') }), mod('x2', [], { name: 'Same', fileList: f('a.dds') })]);
  assert.equal(same.length, 1);
});

test('groundcover: modlib\'s tri-state, shown with why ("set by you" / "because of its name")', opts, () => {
  const U = load();
  assert.deepEqual(J(U.groundcover(modlib, { file: 'Vurt Grass.esp' })), { on: true, why: 'name', text: 'because of its name' });
  assert.deepEqual(J(U.groundcover(modlib, { file: 'Lawn.esp' })), { on: false, why: 'none', text: '' });
  assert.deepEqual(J(U.groundcover(modlib, { file: 'Grassy Hills.esp', groundcover: false })), { on: false, why: 'set', text: 'set by you' });
  assert.deepEqual(J(U.groundcover(modlib, { file: 'Lawn.esp', groundcover: true })), { on: true, why: 'set', text: 'set by you' });
});

test('the page: keyboard reorder with announcements, labelled controls, the shared theme', opts, () => {
  assert.match(html, /aria-live="assertive"/);
  assert.match(html, /'Move ' \+ m\.name \+ ' up'/);
  assert.match(html, /'Move ' \+ m\.name \+ ' down'/);
  assert.match(html, /moved to position ' \+ \(to \+ 1\)/);
  assert.match(html, /draggable: !vanilla/);
  // Plugins inside a mod: Up/Down buttons, labelled and announced like the mods'.
  assert.match(html, /'Move ' \+ p\.file \+ ' up'/);
  assert.match(html, /'Move ' \+ p\.file \+ ' down'/);
  assert.match(html, /M\.movePlugin\(doc, i, j, to\)/);
  assert.match(html, /p\.file \+ ' moved to position ' \+ \(to \+ 1\) \+ ' of ' \+ m\.plugins\.length/);
  assert.match(html, /<label for="pf-sel">/);
  assert.match(html, /@media \(max-width:520px\)/);
  // OT3-692: the shared Morrowind theme (play/ui, OT3-689), not a private copy of the launcher's
  // tokens: it links the stylesheet, opts in with class="mw" (focus-visible comes from the theme),
  // and the list and buttons are the theme's.
  assert.match(html, /<link rel="stylesheet" href="\/ui\/omw-theme\.css">/);
  assert.match(html, /<body class="mw">/);
  assert.doesNotMatch(html, /:root\{/, 'colours come from the theme');
  assert.match(html, /<ol class="mods mw-list mw-well" id="mods"/);
  assert.match(html, /className: 'mw-button sm'/);
  const L = join(import.meta.dirname, '..', '..', 'play', 'launcher.html');
  if (existsSync(L)) assert.match(readFileSync(L, 'utf8'), /<a id="sp-mods" class="[^"]*" href="mods\.html">Mods<\/a>/);
  // 7z is named as not supported, with the reason.
  assert.match(html, /\.7z or \.rar must be unpacked first/);
  assert.match(html, /Remove all single-player mods and free/);
});
