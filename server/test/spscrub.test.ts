// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-322 (M4): a single-player boot of play/index.html leaves no online credential where a Lua
// mod can read it (mp.getResumeToken reads sessionStorage 'omwmp:resume'; the page's own name for it
// is 'opentes3:resume' since OT3-713, play/storagealias.js keeps the two one key).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

class Store {
  m = new Map<string, string>();
  constructor(init: Record<string, string>) { for (const [k, v] of Object.entries(init)) this.m.set(k, v); }
  get length() { return this.m.size; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

test('the scrub removes the resume token and the boot fragment, keeps settings and the launcher sign-in', opts, () => {
  const m = /OT3-322 \(M4\) SCRUB: BEGIN([\s\S]*?)OT3-322 \(M4\) SCRUB: END/.exec(html);
  assert.ok(m, 'one delimited scrub block');
  const win: { __omwScrubOnline?: (a: Store, b: Store) => string[] } = {};
  vm.runInNewContext(m![1]!, { window: win });
  const ss = new Store({ 'opentes3:resume': 'tok', 'opentes3:bootfrag': 'mplocker=L&mpchar=c', 'opentes3:chatlog': '[]', 'opentes3-mp-session': '{"lockerToken":"L"}', 'opentes3:switchAt': '1' });
  const ls = new Store({ 'opentes3:resume': 'old', opentes3_ss: '1', 'opentes3:returning': '1' });
  const gone = win.__omwScrubOnline!(ss, ls);
  assert.deepEqual([...gone].sort(), ['opentes3:bootfrag', 'opentes3:chatlog', 'opentes3:resume', 'opentes3:resume', 'opentes3:switchAt']);
  assert.deepEqual([...ss.m.keys()], ['opentes3-mp-session']);
  assert.deepEqual([...ls.m.keys()].sort(), ['opentes3:returning', 'opentes3_ss']);
});

// OT3-713: a browser that last played before the rename (or the engine, which writes the resume
// token as 'omwmp:resume') holds the OLD keys; they are scrubbed just the same.
test('OT3-713: the scrub removes the old omwmp: spelling too', opts, () => {
  const m = /OT3-322 \(M4\) SCRUB: BEGIN([\s\S]*?)OT3-322 \(M4\) SCRUB: END/.exec(html);
  const win: { __omwScrubOnline?: (a: Store, b: Store) => string[] } = {};
  vm.runInNewContext(m![1]!, { window: win });
  const ss = new Store({ 'omwmp:resume': 'tok', 'opentes3:resume': 'tok', 'omwmp:bootfrag': 'mplocker=L', 'omw-mp-session': '{"lockerToken":"L"}' });
  const ls = new Store({ 'omwmp:resume': 'old', omw_ss: '1', 'omwmp:returning': '1' });
  const gone = win.__omwScrubOnline!(ss, ls);
  assert.deepEqual([...gone].sort(), ['omwmp:bootfrag', 'omwmp:resume', 'omwmp:resume', 'opentes3:resume']);
  assert.deepEqual([...ss.m.keys()], ['omw-mp-session'], 'the launcher sign-in stays, in either spelling');
  assert.deepEqual([...ls.m.keys()].sort(), ['omw_ss', 'omwmp:returning']);
});

test('the scrub runs in preRun on every boot without ?mp=, before the online ENV is built; Exit drops the token', opts, () => {
  const call = html.indexOf("if (!bootParam('mp')) window.__omwScrubOnline(window.sessionStorage, window.localStorage)");
  const mp = html.indexOf("var mpRaw = bootParam('mp');");
  const pre = html.indexOf('preRun: [function(){');
  assert.ok(call > pre && call < mp, 'in preRun, before the multiplayer block');
  const exit = /window\.__omwExitToLauncher = function\(dest\)\{([\s\S]*?)var go = /.exec(html)![1]!;
  srcMatch(exit, /sessionStorage\.removeItem\('opentes3:resume'\)/);
  // The online-only ENV credentials are set inside the ?mp= branch alone.
  for (const k of ['OPENMW_MP_PASS', 'OPENMW_MP_TICKET', 'OPENMW_MP_URL']) {
    const at = html.indexOf(`ENV.${k} =`);
    assert.ok(at > mp, `${k} is set only after the ?mp= check`);
  }
});
