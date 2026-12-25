// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1331: play/index.html asked the browser for its controllers twenty times a second, for everybody. Its own loop is
// cut out and run: without a controller it asks once a second, with one it hears every press it heard before.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const page = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(page) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(page) ? readFileSync(page, 'utf8') : '';

/** The page's loop with a message box up: how often it asks, and what A does. */
function loop() {
  const from = html.indexOf('/*PADBOX*/'), to = html.indexOf('  // Space presses a button when it comes up', from);
  assert.ok(from > 0 && to > from);
  const s = { asked: 0, clicks: 0, pads: [null, null] as Array<{ buttons: Array<{ pressed: boolean }> } | null>, connected: () => {}, turn: () => {} };
  const button = { tagName: 'BUTTON', click: () => { s.clicks++; } };
  const box = { id: 'mp-error-modal', contains: (x: unknown) => x === button };
  new Function('navigator', 'window', 'document', 'setInterval', 'visibleDialog', 'closeTop', 'cmd', 'uiRefs', html.slice(from, to))(
    { getGamepads: () => { s.asked++; return s.pads; } },
    { addEventListener: (name: string, f: () => void) => { if (name === 'gamepadconnected') s.connected = f; } },
    { hasFocus: () => true, activeElement: button }, (f: () => void, ms: number) => { assert.equal(ms, 50); s.turn = f; }, () => box, () => null, () => {}, 0);
  return { s, turns: (n: number) => { for (; n > 0; n--) s.turn(); } };
}
const pad = (a: boolean) => ({ buttons: [{ pressed: a }, { pressed: false }] });

test('finding 1331: nobody has a controller: the page asks once a second, not twenty times', opts, () => {
  const { s, turns } = loop();
  turns(200); // ten seconds
  assert.ok(s.asked >= 10 && s.asked <= 11, `${s.asked} times`);
});

test('finding 1331: the first button of a controller counts, and every one after it; unplugged, the page is quiet again', opts, () => {
  const { s, turns } = loop();
  turns(27);
  s.pads = [null, pad(true)]; s.connected(); // the browser shows a controller at its first button
  turns(1); assert.equal(s.clicks, 1, 'the press that brought it');
  s.pads = [null, pad(false)]; turns(1);
  const was = s.asked;
  for (let i = 0; i < 5; i++) { s.pads = [null, pad(true)]; turns(1); s.pads = [null, pad(false)]; turns(1); }
  assert.equal(s.clicks, 6, 'presses of 50 ms'); assert.equal(s.asked - was, 10);
  s.pads = [null, null]; turns(1);
  const gone = s.asked; turns(200); assert.ok(s.asked - gone <= 11, `${s.asked - gone} times`);
  s.pads = [pad(false), null]; turns(20); // a browser that does not say it: found within the second
  s.pads = [pad(true), null]; turns(1); assert.equal(s.clicks, 7);
});
