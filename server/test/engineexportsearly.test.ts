// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 455: Module._x exists as soon as the wasm is instantiated, which on a first visit is
// minutes before initRuntime: the run dependencies hold the engine until the game data is in. Any call
// in that window runs on an allocator that was never set up: it spins there and then (the 5 s memory
// sample), or returns and leaves the allocator broken, and initRuntime spins (a paste, a settings save
// behind a boot fatal). Either way the tab is frozen for good. EVERY page call into the engine must therefore be behind Module.__omwRuntimeUp, or sit where
// only onRuntimeInitialized can reach it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const playUrl = new URL('../../play/', import.meta.url);
const opts = existsSync(new URL('index.html', playUrl)) ? {} : { skip: 'play/ is not part of the server image' };
// Comments blanked, not removed: offsets and line numbers stay the page's own.
const code = (name: string) => readFileSync(new URL(name, playUrl), 'utf8')
  .replace(/(^|[^:'"\\])\/\/[^\n]*/gm, (m, lead: string) => lead + ' '.repeat(m.length - lead.length));

const CALL = /\b(?:Module|mod|M)\.(_[A-Za-z]\w*)(?:\.(?:apply|call))?\s*\(|\bModule\.(ccall|cwrap|callMain|stringToNewUTF8)\s*\(|\bModule\[\s*['"](_\w+)['"]\s*\]\s*\(/g;
// Emscripten's own JS (MainLoop bookkeeping), not a wasm export: nothing to initialise.
const JS_ONLY = new Set(['_emscripten_pause_main_loop']);
// Reached only from onRuntimeInitialized: the export -> the function that holds the call.
const RUNTIME_ONLY: Record<string, string> = {
  _omw_webgpu_start: 'omwRendererEngineReady',
  _omw_gl_fastleaf_start: 'omwRendererEngineReady',
  _omw_debug_hide_actors: 'omwNoActors',
};

function runtimeBody(page: string): [number, number] {
  const from = page.indexOf('onRuntimeInitialized: function(){');
  assert.ok(from > 0, 'the page has an onRuntimeInitialized');
  const to = page.indexOf('\n   },\n', from);
  assert.ok(to > from, 'its end is found');
  return [from, to];
}

test('page: every call into the engine waits for the runtime (finding 455)', opts, () => {
  const page = code('index.html');
  const [from, to] = runtimeBody(page);
  const early: string[] = [];
  let seen = 0;
  for (const m of page.matchAll(CALL)) {
    const name = m[1] ?? m[2] ?? m[3]!;
    if (JS_ONLY.has(name)) continue;
    seen++;
    if (m.index > from && m.index < to) continue; // inside onRuntimeInitialized
    if (RUNTIME_ONLY[name]) continue;             // checked below
    const line = page.slice(0, m.index).split('\n').length;
    // The guard is in the same statement block: this line or the 24 above it.
    const near = page.split('\n').slice(Math.max(0, line - 25), line).join('\n');
    if (!/__omwRuntimeUp/.test(near)) early.push(`index.html:${line} ${name}`);
  }
  assert.ok(seen >= 8, `the scan still finds the page's calls (${seen})`);
  assert.deepEqual(early, [], 'calls that can run before the runtime is up');
});

test('page: the ungated callers are reached from onRuntimeInitialized only', opts, () => {
  const page = code('index.html');
  const [from, to] = runtimeBody(page);
  for (const fn of new Set(Object.values(RUNTIME_ONLY))) {
    const calls = [...page.matchAll(new RegExp(`(function )?\\b${fn}\\(`, 'g'))].filter((m) => !m[1]);
    assert.ok(calls.length > 0, `${fn} is called`);
    for (const c of calls) assert.ok(c.index > from && c.index < to, `${fn} is called outside onRuntimeInitialized`);
  }
});

test('page: no other page script calls into the engine', opts, () => {
  for (const f of readdirSync(playUrl).filter((n) => /\.(js|html)$/.test(n) && n !== 'index.html' && n !== 'openmw.js')) {
    assert.deepEqual([...code(f).matchAll(CALL)].map((m) => m[0]), [], f);
  }
});
