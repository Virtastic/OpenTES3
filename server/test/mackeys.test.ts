// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1736: macOS sends a browser no keyup for a key let go while Cmd is down (Firefox bug 1299553; Chrome the
// same), so the game held it for good. The page's own block, with SDL's key state behind it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const PAGE = join(process.cwd(), '..', 'play', 'index.html');
const skip = existsSync(PAGE) ? false : 'play/ is not in this build context';
type Ev = Record<string, any>;

function rig(platform = 'MacIntel') {
  const html = readFileSync(PAGE, 'utf8');
  const a = html.indexOf('/*MACKEYS*/'), b = html.indexOf('/*END MACKEYS*/');
  const cap: Record<string, Array<(e: Ev) => void>> = {};
  const held = new Set<string>(), pressed: string[] = [];
  const dispatch = (e: Ev): void => {
    let stop = false;
    e.stopImmediatePropagation = () => { stop = true; };
    for (const f of cap[e.type] ?? []) { f(e); if (stop) return; }
    if (e.type === 'keydown') { if (!held.has(e.code)) pressed.push(e.code); held.add(e.code); }
    if (e.type === 'keyup') held.delete(e.code);
  };
  class KeyboardEvent { constructor(public type: string, init: Ev) { Object.assign(this, init); } }
  const canvas = { id: 'canvas' };
  const window: Ev = { addEventListener: (t: string, f: (e: Ev) => void) => { (cap[t] ??= []).push(f); },
    dispatchEvent: (e: Ev) => { e.target = window; dispatch(e); return true; } };
  if (a > 0 && b > a) vm.runInNewContext(html.slice(a, b), { window, KeyboardEvent, Object, navigator: { platform }, isEditable: (t: Ev) => t?.tagName === 'INPUT' });
  const fire = (type: string, code: string, x: Ev = {}) => dispatch({ type, code, isTrusted: true, metaKey: false, target: canvas,
    key: code.startsWith('Meta') ? 'Meta' : code.startsWith('Control') ? 'Control' : code.startsWith('Key') ? code.slice(3).toLowerCase() : code, ...x });
  return { held, pressed, fire, window };
}

test('a key let go while Cmd is down is let go in the game when Cmd comes up', { skip }, () => {
  const r = rig();
  r.fire('keydown', 'KeyW'); r.fire('keydown', 'ControlLeft');
  r.fire('keydown', 'MetaLeft', { metaKey: true }); // W comes up now: macOS says nothing
  r.fire('keyup', 'MetaLeft');
  assert.deepEqual([...r.held], ['ControlLeft'], 'the character stands still, and still sneaks');
  r.fire('keydown', 'KeyW', { repeat: true });
  assert.ok(r.held.has('KeyW'), 'W held all along walks on with its next repeat');
});

test('with the second Cmd key still down, and on other systems, nothing is let go', { skip }, () => {
  const r = rig();
  r.fire('keydown', 'KeyW'); r.fire('keydown', 'MetaLeft'); r.fire('keydown', 'MetaRight');
  r.fire('keyup', 'MetaLeft', { metaKey: true });
  assert.ok(r.held.has('KeyW'));
  const w = rig('Win32');
  w.fire('keydown', 'KeyW'); w.fire('keydown', 'MetaLeft'); w.fire('keyup', 'MetaLeft');
  assert.ok(w.held.has('KeyW'), 'Windows and Linux do send the keyup');
});

test('finding 1737: every press of Caps Lock on a Mac is a whole press for the game, in Chrome and in Firefox', { skip }, () => {
  const chrome = rig();
  for (const t of ['keydown', 'keyup', 'keydown', 'keyup']) chrome.fire(t, 'CapsLock');
  assert.deepEqual(chrome.pressed, Array(4).fill('CapsLock'), 'four presses of the key switch Always Run four times');
  assert.deepEqual([...chrome.held], []);
  const firefox = rig();
  for (let i = 0; i < 4; i++) firefox.fire('keydown', 'CapsLock');
  assert.deepEqual(firefox.pressed, Array(4).fill('CapsLock'));
  assert.deepEqual([...firefox.held], []);
  const pc = rig('Linux x86_64');
  pc.fire('keydown', 'CapsLock'); pc.fire('keyup', 'CapsLock');
  assert.deepEqual(pc.pressed, ['CapsLock'], 'elsewhere it is an ordinary key');
});

test('finding 1737: Caps Lock while typing in chat stays out of the game', { skip }, () => {
  const r = rig();
  r.window.__omwUiHold = true;
  r.fire('keyup', 'CapsLock', { target: { tagName: 'INPUT' } });
  assert.deepEqual(r.pressed, []);
});
