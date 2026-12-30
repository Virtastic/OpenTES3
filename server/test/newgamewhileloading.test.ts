// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3525: a page still loading while the site is updated: its engine files are gone, and the box said to check the
// connection. The box's own code (play/index.html) runs here against a stub page and a stub site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const path = join(import.meta.dirname, '..', '..', 'play', 'index.html');
const html = existsSync(path) ? readFileSync(path, 'utf8') : '';
const opts = html === '' ? { skip: 'play/index.html is not part of the server image' } : {};
const OLD = 'aaaaaaaaaaaa', NEW = 'bbbbbbbbbbbb';
const served = (ver: string) => ({ status: 200, text: async () => `<script>var __ENGINE_VER = "${ver}";</script>` });
const down = { status: 502, text: async () => 'bad gateway' };

/** One page load of OLD; `answers` are the site's, one for each question, the last one again and again. */
function page(answers: unknown[], tab: Map<string, string>, o: { running?: boolean; ver?: string; module?: Record<string, unknown>; boot?: Record<string, number> } = {}) {
  const from = html.indexOf(' function fatalOverlay('), to = html.indexOf(' // OT3-159 PRE-FLIGHT.', from);
  assert.ok(from > 0 && to > from, 'the box is found');
  const kill = html.indexOf(' function killEngine(){'), killEnd = html.indexOf(' // Finding 1676:', kill);
  assert.ok(kill > 0 && killEnd > kill, 'what stops the engine is found');
  const did = { boxes: 0, reloads: 0, asked: 0, stops: 0 };
  let timers: (() => void)[] = [];
  const el = (): Record<string, unknown> => ({ style: {}, setAttribute() {}, addEventListener() {}, focus() {}, querySelector: () => null, appendChild() {} });
  const window: Record<string, unknown> = { Module: o.module ?? (o.running ? { __omwRunning: 1 } : {}), __omwBoot: o.boot ?? {}, stop() { did.stops++; } };
  const fatalOverlay = new Function('window', 'Module', 'document', 'sessionStorage', 'location', 'append', 'setTimeout', 'fetch', '__ENGINE_VER',
    html.slice(kill, killEnd) + html.slice(from, to) + '\nreturn fatalOverlay;')(window, window.Module,
    { getElementById: () => null, createElement: el, body: { appendChild: () => { did.boxes++; } } },
    { getItem: (k: string) => tab.get(k) ?? null, setItem: (k: string, v: string) => { tab.set(k, v); } },
    { pathname: '/', search: '?x=1', reload: () => { did.reloads++; } }, () => {}, (f: () => void) => { timers.push(f); },
    async () => { const a = answers[Math.min(did.asked++, answers.length - 1)]; if (a instanceof Error) throw a; return a; }, o.ver ?? OLD) as (t: string, d: string, r?: boolean, o?: object) => void;
  const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
  return { did, window, fatal: async (x?: object) => { fatalOverlay('Could not download the game', '...', true, x); await settle(); },
    tick: async () => { const t = timers; timers = []; for (const f of t) f(); await settle(); return t.length; } };
}

test('the files of the old version are gone and a new one is served: the page loads again, once', opts, async () => {
  const tab = new Map<string, string>(), p = page([served(NEW)], tab);
  await p.fatal();
  assert.deepEqual([p.did.boxes, p.did.reloads], [1, 1]);
  const again = page([served(NEW)], tab); // the reload brought the old page all the same (a cache)
  await again.fatal();
  assert.deepEqual([again.did.boxes, again.did.reloads], [1, 0], 'no loop: the box stays');
});

test('nobody answers during the stop: it asks again until the new version is there, and not for ever', opts, async () => {
  const p = page([down, down, served(NEW)], new Map());
  await p.fatal();
  assert.equal(p.did.reloads, 0);
  await p.tick(); await p.tick();
  assert.deepEqual([p.did.asked, p.did.reloads], [3, 1]);
  const q = page([down], new Map());
  await q.fatal();
  let n = 0; while (n < 100 && await q.tick()) n++;
  assert.deepEqual([q.did.asked, q.did.reloads], [36, 0]);
});

test('the box stays when the version is the same, the line is dead, or the box leads elsewhere', opts, async () => {
  for (const [why, a] of [['same', served(OLD)], ['no version', { status: 404, text: async () => '' }], ['offline', new TypeError('Failed to fetch')]] as const) {
    const p = page([a], new Map());
    await p.fatal();
    assert.deepEqual([p.did.asked, p.did.reloads, await p.tick()], [1, 0, 0], why);
  }
  const link = page([served(NEW)], new Map());
  await link.fatal({ actionLabel: 'Sign in', actionHref: '/play' });
  assert.equal(link.did.asked, 0, 'a box with its own way on');
  const dev = page([served(NEW)], new Map(), { ver: '__ENGINE_VERSION__' });
  await dev.fatal();
  assert.equal(dev.did.asked, 0, 'a page without a version');
  const game = page([served(NEW)], new Map(), { running: true });
  await game.fatal();
  assert.deepEqual([game.did.boxes, game.did.asked, game.did.reloads], [1, 0, 0], 'never after a first frame: its save is on the way to the store');
});

// OT3-3526: killEngine() makes __omwRunning false before the box asks it, so the box cancelled every request under a running game, too.
test('the box stops the downloads of a start, and nothing under a game that ran', opts, async () => {
  const at = async (module: Record<string, unknown>, boot: Record<string, number> = {}, boxes = 1) => {
    const p = page([served(OLD)], new Map(), { module, boot });
    for (let i = 0; i < boxes; i++) await p.fatal();
    assert.equal(p.window.__omwStopped, true, 'a failed request behind the box is nobody\'s news');
    return p.did.stops;
  };
  assert.equal(await at({}), 1, 'still loading');
  assert.equal(await at({}, { scriptStart: 1 }, 2), 2, 'a second box while loading: what began after the first is stopped, too');
  assert.equal(await at({ __omwRunning: false }), 1, 'a page being left before the first picture');
  assert.equal(await at({ __omwRunning: 1 }, { firstFrame: 9 }), 0, 'in the game');
  assert.equal(await at({ __omwRunning: 0 }, { firstFrame: 9 }), 0, 'at the title');
  assert.equal(await at({ __omwRunning: 0 }), 0, 'in the very first frame');
  assert.equal(await at({ __omwRunning: 1 }, { firstFrame: 9 }, 2), 0, 'the second box after a game');
});
