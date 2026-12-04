// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-713 (rename phase 2): window.opentes3 is the page<->game bridge under the project's name.
// window.omw stays exactly as it was: the engine's EM_ASM writes w.omw.state, and every harness
// scenario reads window.omw. The new name is an accessor onto the same object, never a copy.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const PAGE = join(import.meta.dirname, '..', '..', 'play', 'index.html');
const skip = existsSync(PAGE) ? false : 'play/ is not in this copy of server/ (the peer image test stage)';

/** Runs the page's first inline script (the bridge) in a window-like context. */
function boot(): Record<string, any> {
  const html = readFileSync(PAGE, 'utf8');
  const m = /<script>([\s\S]*?)<\/script>/.exec(html)!;
  srcMatch(m[1]!, /^\s*\/\/ THE PAGE<->GAME BRIDGE/, 'the first inline script is the bridge');
  const ctx: Record<string, any> = { setTimeout, clearTimeout, Promise };
  ctx.window = ctx;
  vm.runInNewContext(m[1]!, ctx);
  return ctx;
}

test('window.omw is unchanged and window.opentes3 is the same object', { skip }, () => {
  const w = boot();
  for (const k of ['state', 'queue', 'send', 'emit', 'on', 'pending']) assert.ok(k in w.omw, `window.omw.${k}`);
  assert.equal(w.opentes3, w.omw);
  assert.equal(w.omw.state.state, 'boot');
});

test('state, commands and events cross between the two names', { skip }, async () => {
  const w = boot();
  // What the engine does (luabindings.cpp mp.set / mp.pollCommands / mp.emit), on the OLD name.
  w.omw.state.cell = 'Seyda Neen';
  assert.equal(w.opentes3.state.cell, 'Seyda Neen');
  const reply = w.opentes3.send('ping', 1000);
  assert.equal(w.omw.queue.length, 1, 'a command sent on the new name is in the queue the engine drains');
  const heard: unknown[] = [];
  w.opentes3.on('hello', (p: unknown) => heard.push(p));
  w.omw.emit('hello', { n: 1 });
  w.omw.emit('ack', { id: w.omw.queue[0].id, ok: true, detail: 'pong' });
  assert.deepEqual(JSON.parse(JSON.stringify(heard)), [{ n: 1 }]);
  assert.equal((await reply).detail, 'pong');
});

test('a replaced window.omw is what window.opentes3 shows (an accessor, not a copy)', { skip }, () => {
  const w = boot();
  const other = { state: { state: 'x' } };
  w.omw = other;
  assert.equal(w.opentes3, other);
  const third = { state: {} };
  w.opentes3 = third;
  assert.equal(w.omw, third);
});
