// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1735: Firefox on a Mac reports Ctrl + left click as button 2 with buttons 1 (widget/cocoa/nsCocoaWindow.mm,
// mouseDown and mouseUp; the pref dom.event.treat_ctrl_click_as_right_click.disabled is on in Nightly only). Ctrl is
// sneak, so a blow from hiding opened the inventory. The page's own block, with SDL's button state behind it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const PAGE = join(process.cwd(), '..', 'play', 'index.html');
const skip = existsSync(PAGE) ? false : 'play/ is not in this build context';
type Ev = Record<string, any>;

function rig() {
  const html = readFileSync(PAGE, 'utf8');
  const a = html.indexOf('/*CTRLCLICK*/'), b = html.indexOf('/*END CTRLCLICK*/');
  const cap: Record<string, Array<(e: Ev) => void>> = {};
  const held = new Set<number>(), seen: string[] = [];
  const dispatch = (e: Ev): void => {
    let stop = false;
    e.stopImmediatePropagation = () => { stop = true; };
    e.preventDefault = () => {};
    for (const f of cap[e.type] ?? []) { f(e); if (stop) return; }
    if (e.type === 'mousedown') held.add(e.button); else if (e.type === 'mouseup') held.delete(e.button);
    seen.push(`${e.type}:${e.button}`);
  };
  class MouseEvent { constructor(public type: string, init: Ev) { Object.assign(this, init); } }
  const canvas: Ev = { dispatchEvent: (e: Ev) => { e.target = canvas; dispatch(e); return true; } };
  const window: Ev = { addEventListener: (t: string, f: (e: Ev) => void) => { (cap[t] ??= []).push(f); } };
  if (a > 0 && b > a) vm.runInNewContext(html.slice(a, b), { window, canvas, MouseEvent });
  const fire = (type: string, button: number, buttons: number, ctrlKey: boolean) => dispatch({ type, button, buttons, ctrlKey, target: canvas });
  return { held, seen, fire };
}

test('Ctrl + click in Firefox on a Mac is the left button for the game', { skip }, () => {
  const r = rig();
  r.fire('mousedown', 2, 1, true);
  assert.deepEqual([...r.held], [0], 'sneaking, the press is the attack, not the inventory');
  r.fire('mouseup', 2, 0, true);
  assert.deepEqual([...r.held], []);
  assert.deepEqual(r.seen, ['mousedown:0', 'mouseup:0']);
});

test('Ctrl pressed or let go in the middle of the blow lets go of the same button', { skip }, () => {
  const r = rig();
  r.fire('mousedown', 0, 1, false); r.fire('mouseup', 2, 0, true);
  assert.deepEqual([...r.held], [], 'the weapon does not stay drawn back');
  r.fire('mousedown', 2, 1, true); r.fire('mouseup', 0, 0, false);
  assert.deepEqual([...r.held], []);
});

test('a real right click stays one, with Ctrl and with the left button held too', { skip }, () => {
  const r = rig();
  r.fire('mousedown', 2, 2, true); r.fire('mouseup', 2, 0, true);
  r.fire('mousedown', 0, 1, true); r.fire('mousedown', 2, 3, true); r.fire('mouseup', 2, 1, true);
  assert.deepEqual([...r.held], [0]);
  assert.deepEqual(r.seen, ['mousedown:2', 'mouseup:2', 'mousedown:0', 'mousedown:2', 'mouseup:2']);
});
