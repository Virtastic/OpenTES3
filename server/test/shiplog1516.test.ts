// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1516 (OT3-2761): the page's own log shipper (play/index.html __omwShipLog), executed. What a page
// says last (a lost graphics card, a refused pipeline) must reach the server although it reloads 1.5 s later.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
const opts = html ? {} : { skip: 'play/ is not part of the server image' };
const LOST = '[gpu] device lost (WebGPU context lost) reason=1';

function page() {
  const a = html.indexOf(' window.__omwShipLog = (function(){'), b = html.indexOf(' // WHICH REQUEST FAILED.', a);
  assert.ok(a > 0 && b > a);
  const posts: { lines: string[]; bytes: number; answer: (ok: boolean) => Promise<void> }[] = [];
  let tick = () => {}, hide = () => {};
  const window: Record<string, unknown> = { addEventListener: (t: string, f: (e: unknown) => void) => { if (t === 'pagehide') hide = () => f({ type: t }); } };
  new Function('window', 'location', 'fetch', 'setInterval', html.slice(a, b))(window, { search: '' },
    (_u: string, o: { body: string }) => new Promise<void>((res, rej) => posts.push({ lines: JSON.parse(o.body).lines, bytes: Buffer.byteLength(o.body),
      answer: async (ok) => { if (ok) res(); else rej(new TypeError('Failed to fetch')); await new Promise((r) => setImmediate(r)); } })),
    (f: () => void) => { tick = f; });
  return { say: window.__omwShipLog as (t: string, c?: string) => void, posts, tick: () => tick(), hide: () => hide() };
}

test('the page goes away while a batch is on its way: the last lines go too', opts, async () => {
  const p = page();
  p.say('[boot] a'); p.tick();
  p.say(LOST, 'err'); p.tick();
  assert.equal(p.posts.length, 1, 'one at a time while the page lives');
  p.hide();
  assert.deepEqual(p.posts.map((x) => x.lines), [['[boot] a'], [LOST]]);
});

test('no batch is larger than browser and server take, and the last lines have the room when the page goes', opts, async () => {
  const p = page();
  for (let i = 0; i < 100; i++) p.say(`[gpu] error ${i} ` + 'x'.repeat(5000), 'err');
  p.tick(); p.say(LOST, 'err'); p.hide();
  assert.equal(p.posts.length, 2);
  assert.ok(p.posts[0]!.bytes + p.posts[1]!.bytes < 64 * 1024, `${p.posts[0]!.bytes} + ${p.posts[1]!.bytes}`);
  assert.ok(p.posts[0]!.lines[0]!.startsWith('[gpu] error 0 '));
  assert.equal(p.posts[1]!.lines.at(-1), LOST);
});

test('a batch that never got out is sent again, in order, and the queue stays bounded', opts, async () => {
  const p = page();
  p.say('[gpu] one'); p.tick(); p.say('[gpu] two');
  await p.posts[0]!.answer(false); p.tick();
  assert.deepEqual(p.posts[1]!.lines, ['[gpu] one', '[gpu] two']);
  await p.posts[1]!.answer(true); p.tick();
  assert.equal(p.posts.length, 2, 'and never again once it arrived');
  for (let i = 0; i < 400; i++) p.say('[gpu] n' + i);
  p.tick(); for (let i = 0; i < 400; i++) p.say('[gpu] m' + i);
  await p.posts[2]!.answer(false); p.tick();
  assert.match(p.posts[3]!.lines[0]!, /^\[clientlog\] 400 line\(s\) dropped/);
});
