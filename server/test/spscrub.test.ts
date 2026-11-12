// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-322 (M4): a single-player boot of play/index.html leaves no online credential where a Lua
// mod can read it (mp.getResumeToken reads sessionStorage 'omwmp:resume').
import test from 'node:test';
import assert from 'node:assert/strict';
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
  const ss = new Store({ 'omwmp:resume': 'tok', 'omwmp:bootfrag': 'mplocker=L&mpchar=c', 'omwmp:chatlog': '[]', 'omw-mp-session': '{"lockerToken":"L"}', 'omwmp:switchAt': '1' });
  const ls = new Store({ 'omwmp:resume': 'old', omw_ss: '1', 'omwmp:returning': '1' });
  const gone = win.__omwScrubOnline!(ss, ls);
  assert.deepEqual([...gone].sort(), ['omwmp:bootfrag', 'omwmp:chatlog', 'omwmp:resume', 'omwmp:resume', 'omwmp:switchAt']);
  assert.deepEqual([...ss.m.keys()], ['omw-mp-session']);
  assert.deepEqual([...ls.m.keys()].sort(), ['omw_ss', 'omwmp:returning']);
});

test('the scrub runs in preRun on every boot without ?mp=, before the online ENV is built; Exit drops the token', opts, () => {
  const call = html.indexOf("if (!bootParam('mp')) window.__omwScrubOnline(window.sessionStorage, window.localStorage)");
  const mp = html.indexOf("var mpRaw = bootParam('mp');");
  const pre = html.indexOf('preRun: [function(){');
  assert.ok(call > pre && call < mp, 'in preRun, before the multiplayer block');
  const exit = /window\.__omwExitToLauncher = function\(dest\)\{([\s\S]*?)var go = /.exec(html)![1]!;
  assert.match(exit, /sessionStorage\.removeItem\('omwmp:resume'\)/);
  // The online-only ENV credentials are set inside the ?mp= branch alone.
  for (const k of ['OPENMW_MP_PASS', 'OPENMW_MP_TICKET', 'OPENMW_MP_URL']) {
    const at = html.indexOf(`ENV.${k} =`);
    assert.ok(at > mp, `${k} is set only after the ?mp= check`);
  }
});
