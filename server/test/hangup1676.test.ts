// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1676: a panel that waits for the player (the card lost again and again, no network, a crashed engine) stopped the engine
// and kept the socket. The browser answers the server's pings by itself, so the character stood in the world with nobody there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { html, indexUrl } from './rendererboot';
import { walk } from './gpulostwalk';

const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };

test('a lost card: the character leaves the world at once, and is back with the game', opts, async () => {
  const w = walk(); await w.start(); await w.pass(200);
  assert.ok(w.inWorld());
  w.lose();
  assert.deepEqual(w.closed, ['4001 graphics card lost'], 'once, for the device and the hidden context');
  assert.ok(await w.until('webgpu', 30) > 0);
  assert.ok(w.inWorld());
});

test('the panel that waits for the player: nobody stands in the world behind it', opts, async () => {
  const w = walk({ chromium: false }); await w.start(); await w.pass(20);
  for (let i = 0; i < 4; i++) { w.lose(); assert.notEqual(await w.until(i ? 'webgl2' : 'webgpu', 60), -1); await w.pass(20); }
  w.lose(); await w.pass(3600);
  assert.equal(w.sees(), 'panel');
  assert.equal(w.inWorld(), false);
});

test('an engine that crashed or ran out of memory hangs up too, before its panel', opts, () => {
  const near = (from: string, to: string) => { const i = html.indexOf(from), j = html.indexOf(to, i); assert.ok(i > 0 && j > i, from); return html.slice(i, j); };
  assert.match(near('onAbort: function(w){', 'fatalOverlay('), /omwHangUp\('engine aborted'\)/);
  assert.match(near('if (!window.__omwPumpTrap){', "fatalOverlay('The game engine crashed'"), /omwHangUp\('engine crashed'\)/);
});

test('the socket the engine opens is the one that is closed', opts, () => {
  const from = html.indexOf('window.WebSocket = function(url, protocols){'), body = html.slice(from, html.indexOf('window.WebSocket.prototype', from));
  const hang = /\/\*HANGUP\*\/([\s\S]*?)\/\*END HANGUP\*\//.exec(html)?.[1] ?? '';
  const calls: unknown[] = [];
  class Native { readyState = 1; onclose: unknown = () => {}; constructor(public url: string) {} addEventListener() {} close(...a: unknown[]) { calls.push([this.url, ...a, this.onclose]); this.readyState = 2; } }
  const w: { WebSocket?: new (u: string) => Native } = {};
  const up = new Function('window', 'NativeWS', 'actorTap', 'wsRx', `var lastSeq = 0;\n${body}\n${hang}\nreturn omwHangUp;`)(w, Native, {}, {}) as (why: string) => void;
  up('nothing open');
  new w.WebSocket!('wss://x/w/1'); new w.WebSocket!('wss://x/w/2');
  up('engine crashed'); up('again');
  assert.deepEqual(calls, [['wss://x/w/2', 4001, 'engine crashed', null]], 'the engine is not called back');
});
