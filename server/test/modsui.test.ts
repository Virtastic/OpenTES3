// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-293 part 3: the single-player mod manager's decisions (play/mods.html, the DOM-free
// <script id="mods-logic"> block) with the real shared module: per-plugin master reports,
// "Fix order" mapped from modlib's plugin order onto the mod list, the conflict view, and the
// groundcover classification shown with its source. Plus the page's wiring, pinned statically.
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

test('masters: a missing one names the plugin it blocks; a misordered one is offered "Fix order"', opts, () => {
  const U = load();
  const doc = { version: 2, entries: [], mods: [
    mod('patch', [{ file: 'Patch.esp', masters: ['Base.esm', 'Morrowind.esm'] }]),
    mod('base', [{ file: 'Base.esm', masters: ['Morrowind.esm'] }]),
    mod('needy', [{ file: 'Needy.esp', masters: ['Bloodmoon.esm'] }]),
  ] };
  const c = U.checks(modlib, doc, 'mw');
  assert.deepEqual(J(c.byPlugin), { 'patch.esp': { missing: [], misordered: ['Base.esm'] }, 'needy.esp': { missing: ['Bloodmoon.esm'], misordered: [] } });
  assert.equal(U.checks(modlib, doc, 'goty').byPlugin['needy.esp'], undefined, 'with the expansions it is fine');
  const fixed = U.fixModOrder(modlib, { ...doc, mods: doc.mods.slice(0, 2) }, 'mw');
  assert.equal(fixed.ok, true);
  assert.deepEqual(J(fixed.doc.mods.map((m: Any) => m.slug)), ['base', 'patch']);
  assert.equal(U.fixModOrder(modlib, doc, 'mw').reason, 'missing-master', 'no order fixes a missing master');
  // Mods with no plugins (texture packs) keep their place.
  const tex = U.fixModOrder(modlib, { ...doc, mods: [mod('tex', []), doc.mods[0], mod('tex2', []), doc.mods[1]] }, 'mw');
  assert.deepEqual(J(tex.doc.mods.map((m: Any) => m.slug)), ['tex', 'base', 'tex2', 'patch']);
});

test('conflicts: which mod wins each contested path, from modlib.fileWinners over enabled mods', opts, () => {
  const U = load();
  const f = (...p: string[]) => p.map((x) => ({ p: x, s: 1 }));
  const c = U.conflicts(modlib, [
    mod('a', [], { name: 'A', fileList: f('Textures/Rock.dds', 'Meshes/x.nif') }),
    mod('b', [], { name: 'B', fileList: f('textures/rock.dds') }),
    mod('c', [], { name: 'C', enabled: false, fileList: f('meshes/x.nif') }),
  ]);
  assert.deepEqual(J(c), [{ path: 'textures/rock.dds', winner: 'B', losers: ['A'] }]);
});

test('groundcover: shown with where the answer came from, the switch beats the name', opts, () => {
  const U = load();
  assert.deepEqual(J(U.groundcoverState(modlib, { file: 'Vurt Grass.esp' })), { on: true, why: 'name' });
  assert.deepEqual(J(U.groundcoverState(modlib, { file: 'Lawn.esp' })), { on: false, why: 'none' });
  assert.deepEqual(J(U.groundcoverState(modlib, { file: 'Grassy Hills.esp', groundcover: false })), { on: false, why: 'set' });
  assert.deepEqual(J(U.groundcoverState(modlib, { file: 'Lawn.esp', groundcover: true })), { on: true, why: 'set' });
});

test('the page: keyboard reorder with announcements, labelled controls, no new look', opts, () => {
  assert.match(html, /aria-live="assertive"/);
  assert.match(html, /'Move ' \+ m\.name \+ ' up'/);
  assert.match(html, /'Move ' \+ m\.name \+ ' down'/);
  assert.match(html, /moved to position ' \+ \(to \+ 1\)/);
  assert.match(html, /draggable: !vanilla/);
  assert.match(html, /<label for="pf-sel">/);
  assert.match(html, /:focus-visible\{outline:2px solid var\(--gold\)/);
  assert.match(html, /@media \(max-width:520px\)/);
  // The front page's tokens, verbatim.
  const L = join(import.meta.dirname, '..', '..', 'play', 'launcher.html');
  if (existsSync(L)) {
    const root = (s: string) => /:root\{([\s\S]*?)\}/.exec(s)![1]!.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, '');
    assert.equal(root(html), root(readFileSync(L, 'utf8')));
    assert.match(readFileSync(L, 'utf8'), /<a id="sp-mods" class="btn btn-ghost" href="mods\.html">Mods<\/a>/);
  }
  // 7z is named as not supported, with the reason.
  assert.match(html, /\.7z or \.rar must be unpacked first/);
  assert.match(html, /Remove all single-player mods and free/);
});
