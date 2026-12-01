// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-632: THE PAGE FOLLOWS A LAYER REDIRECT. net.lua publishes layerRedirect ("stamp|wsUrl") and
// play/index.html's watchLayerRedirect reboots the page into that layer. Its origin gate compared
// host:port exactly, so in the harness (page on one loopback port, gateway on another) every
// layer move was refused: the server had already handed s540's B to the leader's layer, and the
// page sat on "Reconnecting" until Lua's 15 s deadline failed it. The gate is now the boot's
// ?mp= rule: this origin, or on loopback only the same hostname on another port. The watcher is
// run here as shipped (cut out of the page), against a fake window.

import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const indexPath = join(import.meta.dirname, '..', '..', 'play', 'index.html');
const opts = existsSync(indexPath) ? {} : { skip: 'play/index.html is not part of the server image' };

/** Run the page's watcher once with `layerRedirect` published on a page at `pageUrl`. */
function follow(pageUrl: string, target: string, history: number[] = []): { rebooted: string[]; log: string[] } {
  const html = readFileSync(indexPath, 'utf8');
  const from = html.indexOf('(function watchLayerRedirect(){');
  const to = html.indexOf('})();', from);
  assert.ok(from > 0 && to > from, 'watchLayerRedirect is in the page');
  const rebooted: string[] = [];
  const log: string[] = [];
  const ticks: (() => void)[] = [];
  const store = new Map<string, string>([['opentes3-layer-redirects', JSON.stringify(history)]]);
  const window = { omw: { state: { layerRedirect: `${Date.now()}|${target}` } } };
  vm.runInNewContext(html.slice(from, to + 5), {
    window, URL, JSON, Date, String, Promise,
    location: new URL(pageUrl),
    console: { warn: (m: string) => void log.push(m) },
    sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
    setInterval: (fn: () => void) => void ticks.push(fn),
    mpLog: (m: string) => void log.push(m),
    rebootIntoWorld: (u: string) => { rebooted.push(u); return Promise.resolve(); },
  });
  assert.equal(ticks.length, 1, 'one poll');
  ticks[0]!();
  ticks[0]!(); // the same ask twice is one move
  return { rebooted, log };
}

test('a layer redirect on the page\'s own origin reboots into that layer, once', opts, () => {
  const r = follow('https://play.example/index.html', 'wss://play.example/w/vvardenfell-l1');
  assert.deepEqual(r.rebooted, ['wss://play.example/w/vvardenfell-l1']);
});

test('harness: the gateway on another loopback port is followed (the boot\'s ?mp= rule)', opts, () => {
  const r = follow('http://127.0.0.1:8910/index.html?mpauto=1', 'ws://127.0.0.1:19260/w/vvardenfell');
  assert.deepEqual(r.rebooted, ['ws://127.0.0.1:19260/w/vvardenfell'], `refused: ${r.log.join(' | ')}`);
});

test('another host, another port off loopback, a non-world path or scheme is refused and said', opts, () => {
  for (const [page, target] of [
    ['https://play.example/index.html', 'wss://evil.example/w/vvardenfell'],
    ['https://play.example/index.html', 'wss://play.example:8443/w/vvardenfell'],
    ['http://127.0.0.1:8910/index.html', 'ws://localhost:19260/w/vvardenfell'],
    ['https://play.example/index.html', 'wss://play.example/admin'],
    ['https://play.example/index.html', 'https://play.example/w/vvardenfell'],
  ] as const) {
    const r = follow(page, target);
    assert.deepEqual(r.rebooted, [], `${target} from ${page} must not be followed`);
    assert.ok(r.log.some((m) => m.includes('refused')), `the refusal of ${target} is logged`);
  }
});

test('three moves in two minutes: the fourth is suppressed, not followed', opts, () => {
  const now = Date.now();
  const r = follow('https://play.example/index.html', 'wss://play.example/w/vvardenfell-l1', [now - 3000, now - 2000, now - 1000]);
  assert.deepEqual(r.rebooted, []);
});
