// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2792: with the chat or Social open F5 and Ctrl+R reloaded the page (the browser asks "Leave site?"), and a swipe on a
// touchpad was "Back". Runs the page's own keydown guard.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { srcMatch } from './srcassert';

const pageUrl = new URL('../../play/index.html', import.meta.url);
const html = existsSync(pageUrl) ? readFileSync(pageUrl, 'utf8') : '';
const page = html ? {} : { skip: 'play/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
function press(e: any, o: { chat?: boolean; running?: number }) {
  const from = html.indexOf("   window.addEventListener('keydown', function(e){\n     var mod = e.ctrlKey || e.metaKey;"), end = '   }, {capture:true});\n';
  assert.ok(from > 0, 'the guard is in the page');
  let guard: (e: any) => void = () => {}, focused = 0;
  const Module = { __omwRunning: o.running ?? 1 }, canvas = { focus: () => focused++ };
  const window = { __omwUiHold: !!o.chat, Module, addEventListener: (_t: string, f: (e: any) => void) => { guard = f; } };
  new Function('window', 'Module', 'canvas', 'document', 'isEditable', 'append', html.slice(from, html.indexOf(end, from) + end.length))(
    window, Module, canvas, { activeElement: null }, (t: any) => t === 'input', () => {});
  let held = false;
  guard({ ctrlKey: false, metaKey: false, altKey: false, target: o.chat ? 'input' : canvas, preventDefault: () => { held = true; }, ...e });
  return { held, focused };
}

test('2792: a running game is not reloaded from the keyboard, with the chat open or without', page, () => {
  for (const chat of [false, true])
    for (const e of [{ key: 'F5' }, { key: 'r', ctrlKey: true }, { key: 'R', ctrlKey: true }, { key: 'r', metaKey: true }])
      assert.equal(press(e, { chat }).held, true, `${JSON.stringify(e)} chat=${chat}`);
});

test('2792: nothing else is taken from who is typing, and the focus stays in the chat', page, () => {
  for (const e of [{ key: 'r' }, { key: 'Tab' }, { key: 'a', ctrlKey: true }, { key: 'v', ctrlKey: true }, { key: 'Backspace' }])
    assert.deepEqual(press(e, { chat: true }), { held: false, focused: 0 }, JSON.stringify(e));
});

test('2792: a text field before the game runs can be reloaded', page, () => {
  assert.equal(press({ key: 'F5' }, { chat: true, running: 0 }).held, false);
});

test('2792: a swipe is not "Back"', page, () => srcMatch(html, /\n html,body\{[^}]*overscroll-behavior:none/));
