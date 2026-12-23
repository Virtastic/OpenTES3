// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1675: after the second loss within two minutes Chromium gives the page neither WebGPU nor WebGL 2 for a while. Since
// finding 1346 that was taken for a browser without WebGL 2: the panel said so, and the change to WebGL2 was forgotten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { indexUrl } from './rendererboot';
import { walk } from './gpulostwalk';

const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };

test('one loss: WebGPU again within seconds, whatever the browser', opts, async () => {
  for (const o of [{}, { chromium: false }, { webgl: false }, { webgl: false, chromium: false }]) {
    const w = walk(o); await w.start(); await w.pass(200);
    w.lose();
    assert.match(w.panel().detail, /Reloading…$/);
    const s = await w.until('webgpu', 30);
    assert.ok(s > 0 && s <= 5, `${JSON.stringify(o)}: ${s} s`);
  }
});

test('Chromium holds both back after a second loss: the panel says what is true, and the game goes on with WebGL2', opts, async () => {
  const w = walk(); await w.start(); await w.pass(20);
  w.lose(); assert.ok(await w.until('webgpu', 30) > 0); await w.pass(20);
  w.lose(); await w.pass(15);
  assert.equal(w.sees(), 'panel');
  assert.doesNotMatch(w.panel().title + w.panel().detail, /WebGPU stopped|not available|turned off|allow WebGL/);
  assert.match(w.panel().detail, /starts again by itself.*F5/);
  w.press(); await w.pass(5); // no button of a page ends the hold (measured)
  assert.equal(w.sees(), 'panel');
  assert.ok(await w.until('webgl2', 130) > 0, 'WebGL2, not a third time WebGPU: ' + w.sees());
  assert.equal(w.logs.filter((l) => /boot to=webgpu/.test(l)).length, 2);
});

test('no WebGL 2 at all: WebGPU comes back by itself after every loss, and a card that goes on dying ends on a panel', opts, async () => {
  for (const chromium of [true, false]) {
    const w = walk({ webgl: false, chromium }); await w.start(); await w.pass(20);
    for (let i = 1; i <= 4; i++) {
      w.lose();
      assert.ok(await w.until('webgpu', 130) > 0, `chromium=${chromium} loss ${i}: ${JSON.stringify(w.panel())}`);
      await w.pass(20);
    }
    w.lose(); await w.pass(300);
    assert.equal(w.sees(), 'panel');
    assert.match(w.panel().detail, /lost 5 times.*press Reload/);
    assert.ok(!w.logs.some((l) => /on webgl2$|step to=webgl2/.test(l)), 'the log does not speak of WebGL2');
  }
});

test('a browser that never gives the card back: the panel stops promising it', opts, async () => {
  const w = walk(); await w.start(); await w.pass(200);
  w.lose('x', 3600); await w.pass(330);
  assert.equal(w.sees(), 'panel');
  assert.doesNotMatch(w.panel().detail, /by itself/);
  assert.match(w.panel().detail, /Close the browser, open it again/);
});

test('no network when the card is lost (a laptop that wakes): the reload waits for it', opts, async () => {
  const w = walk(); await w.start(); await w.pass(200);
  w.network(false); w.lose(); await w.pass(60);
  assert.deepEqual([w.sees(), w.loads()], ['panel', 1]);
  w.network(true);
  assert.ok(await w.until('webgpu', 10) > 0);
});

test('WebGPU switched off on the server and no WebGL 2 here: one panel, not a page that reloads itself three times', opts, async () => {
  for (const setting of ['', 'webgpu']) {
    const w = walk({ webgl: false, policy: { webgpu: 'off', webgpuFor: [] }, ls: new Map(setting ? [['opentes3.renderer', setting]] : []) });
    await w.start(); await w.pass(60);
    assert.deepEqual([w.sees(), w.loads()], ['panel', 1], setting);
    assert.match(w.panel().title, /turned off/);
  }
});
