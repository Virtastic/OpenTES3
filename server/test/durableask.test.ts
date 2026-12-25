// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1341: Firefox opens a question at the address bar for navigator.storage.persist(), and gives no page the
// mouse while one is open (measured, Firefox 162). The game asked at every start, so no click captured the mouse until
// the player found and answered it. Chrome and Safari decide without a question.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const PLAY = join(import.meta.dirname, '..', '..', 'play');
const opts = existsSync(join(PLAY, 'spsaves.js')) ? {} : { skip: 'play/ is not part of the server image' };
const FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:162.0) Gecko/20100101 Firefox/162.0';
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36';

function page(userAgent: string, kept = false) {
  let asked = 0;
  const mem = new Map<string, string>();
  const navigator = { userAgent, storage: { persisted: async () => kept, persist: async () => { asked++; return false; }, estimate: async () => ({ quota: 0, usage: 0 }) } };
  const localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } };
  const g: Record<string, any> = { TextEncoder, TextDecoder, navigator, localStorage, append() {} };
  g.window = g; g.globalThis = g;
  vm.runInNewContext(readFileSync(join(PLAY, 'spsaves.js'), 'utf8'), g);
  return { g, S: g.OmwSpSaves, asked: () => asked };
}
const start = () => {
  const html = readFileSync(join(PLAY, 'index.html'), 'utf8');
  const from = html.indexOf('// Ask the browser for durable storage'), to = html.indexOf('navigator.storage.estimate().then', from);
  assert.ok(from > 0 && to > from, 'the start asks for durable storage');
  return html.slice(from, html.lastIndexOf('if (navigator.storage', to)) + '} catch(e){}';
};

for (const [name, ua, want] of [['Firefox', FIREFOX, 0], ['Chrome', CHROME, 1]] as const) {
  test(`1341: ${name}: the start of the game asks for durable storage ${want ? 'as before' : 'not at all: it would hold the mouse back'}`, opts, async () => {
    const p = page(ua);
    vm.runInNewContext(start(), p.g);
    assert.equal(p.asked(), want);
  });
  test(`1341: ${name}: the first save in the game ${want ? 'asks' : 'asks nothing, and the player is still told once to keep a copy'}`, opts, async () => {
    const p = page(ua);
    const r = await p.S.askPersist(undefined, true);
    assert.equal(p.asked(), want);
    assert.equal(r.persisted, false);
    assert.equal(r.warnOnce, true);
    assert.equal((await p.S.askPersist(undefined, true)).warnOnce, false);
  });
}

test('1341: a page without a game asks in Firefox too, and nobody asks for what is granted', opts, async () => {
  const p = page(FIREFOX);
  await p.S.askPersist();
  assert.equal(p.asked(), 1);
  const kept = page(FIREFOX, true);
  assert.equal((await kept.S.askPersist()).persisted, true);
  assert.equal(kept.asked(), 0);
});

test('1341: in Firefox the front page asks before the game starts, and the game starts with or without an answer', opts, async () => {
  const run = async (ua: string, state: string, answer: Promise<boolean>) => {
    const p = page(ua);
    let asked = 0;
    p.g.navigator.permissions = { query: async (d: { name: string }) => { assert.equal(d.name, 'persistent-storage'); return { state }; } };
    p.g.navigator.storage.persist = () => { asked++; return answer; };
    p.g.setTimeout = (f: () => void) => setTimeout(f, 20);
    const w = p.S.askBeforePlay(20_000);
    if (w) await w;
    return { asked, waited: !!w };
  };
  const never = new Promise<boolean>(() => {});
  assert.deepEqual(await run(FIREFOX, 'prompt', Promise.resolve(true)), { asked: 1, waited: true });
  assert.deepEqual(await run(FIREFOX, 'prompt', never), { asked: 1, waited: true }, 'nobody answers: the game starts all the same');
  assert.deepEqual(await run(FIREFOX, 'granted', never), { asked: 0, waited: true }, 'answered for good: not again');
  assert.deepEqual(await run(CHROME, 'prompt', never), { asked: 0, waited: false }, 'Chrome starts at once; the game asks, silently');
});

test('1341: the pages use it: the game page says that it is the game, the front page asks and says where', opts, () => {
  const html = readFileSync(join(PLAY, 'index.html'), 'utf8'), front = readFileSync(join(PLAY, 'launcher.html'), 'utf8');
  assert.equal(html.split('OmwSpSaves.askPersist(').length, html.split('OmwSpSaves.askPersist(null, true)').length);
  assert.match(front, /function bootSingle\([\s\S]{0,900}askBeforePlay\(20000\)/);
  assert.match(front, /id="sp-ask"[^>]*hidden/);
});
