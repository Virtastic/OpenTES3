// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 600: a key or mouse button held in the game must be let go in the game, whatever took the
// focus meanwhile. SDL only learns of a release from the DOM event, so a release the page keeps to
// itself (typing in chat, a press over Social) or never gets (the button let go in another window)
// leaves the character walking or the weapon drawn back. The page's own listeners run here against a
// small model of DOM dispatch (window capture, then the target, then window bubble) with SDL's
// emscripten listeners at the end of it (SDL_emscriptenevents.c: keys on window, mouseup on document).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const PAGE = join(process.cwd(), '..', 'play', 'index.html');
const skip = existsSync(PAGE) ? false : 'play/ is not in this build context';

type Ev = Record<string, unknown> & { type: string; target: unknown };
type L = (e: Ev) => void;

function rig() {
  const html = readFileSync(PAGE, 'utf8');
  const a = html.indexOf('/*HELDINPUT*/'), b = html.indexOf('/*END HELDINPUT*/');
  assert.ok(a > 0 && b > a, 'the page has its held-input block');
  const cap: Record<string, L[]> = {};
  const sdl = { keys: new Set<string>(), buttons: new Set<number>(), text: 0 };
  const canvas = { id: 'canvas', closest: () => null }, field = { id: 'omw-tx', tagName: 'INPUT', closest: (s: string) => (s.includes('#omw-chat') ? field : null) };
  const panel = { id: 'omw-social', closest: (s: string) => (s.includes('#omw-social') ? panel : null) };
  const dispatch = (e: Ev): void => {
    let stop = false, now = false;
    e.stopPropagation = () => { stop = true; };
    e.stopImmediatePropagation = () => { stop = now = true; };
    e.preventDefault = () => { e.defaultPrevented = true; };
    for (const f of cap[e.type] ?? []) { f(e); if (now) break; }
    if (stop) return;
    if (e.type === 'keydown') sdl.keys.add(String(e.code));
    if (e.type === 'keyup') sdl.keys.delete(String(e.code));
    if (e.type === 'keypress') sdl.text++;
    if (e.type === 'mousedown' && e.target === canvas) sdl.buttons.add(Number(e.button));
    if (e.type === 'mouseup') sdl.buttons.delete(Number(e.button));
  };
  class MouseEvent { constructor(public type: string, init: Record<string, unknown>) { Object.assign(this, init); } }
  const document = { dispatchEvent: (e: Ev) => { e.target = document; dispatch(e); return true; } };
  const ctx: Record<string, unknown> = {
    canvasEl: canvas, document, MouseEvent, uiRefs: 0, chatOpen: false, socialOpen: false,
    OVERLAYS: '#omw-social, #omw-chat', omwChatClosePress: () => false,
    typing: (e: Ev) => (e.target as { tagName?: string }).tagName === 'INPUT',
  };
  ctx.window = { addEventListener: (t: string, f: L) => { (cap[t] ??= []).push(f); } };
  vm.runInNewContext(html.slice(a, b), ctx);
  return { ctx, sdl, canvas, field, panel, fire: (type: string, target: unknown, x: Record<string, unknown> = {}) => dispatch({ type, target, ...x }) };
}

test('W held into the chat and let go while typing stops the walk', { skip }, () => {
  const r = rig();
  r.fire('keydown', r.canvas, { code: 'KeyW' });
  Object.assign(r.ctx, { chatOpen: true, uiRefs: 1 });
  r.fire('keypress', r.field, { code: 'KeyH' });
  r.fire('keyup', r.field, { code: 'KeyW' });
  assert.deepEqual([...r.sdl.keys], [], 'the game still holds W: the character walks off when the chat closes');
  assert.equal(r.sdl.text, 0, 'and what is typed stays out of the game');
});

test('a mouse button held into Social and let go over it is released in the game', { skip }, () => {
  const r = rig();
  r.fire('mousedown', r.canvas, { button: 0 });
  Object.assign(r.ctx, { socialOpen: true, uiRefs: 1 });
  r.fire('mouseup', r.panel, { button: 0 });
  assert.deepEqual([...r.sdl.buttons], [], 'the game still holds the attack button');
  // A click made on the panel itself stays the panel's: SDL sees neither half.
  let seen = 0; const was = r.sdl.buttons.delete.bind(r.sdl.buttons);
  r.sdl.buttons.delete = (n: number) => { seen++; return was(n); };
  r.fire('mousedown', r.panel, { button: 0 }); r.fire('mouseup', r.panel, { button: 0 });
  assert.equal(seen, 0);
});

test('a mouse button let go in another window (Alt+Tab) is released in the game', { skip }, () => {
  const r = rig();
  r.fire('mousedown', r.canvas, { button: 0 }); r.fire('mousedown', r.canvas, { button: 2 });
  r.fire('mouseup', r.canvas, { button: 2 });
  r.fire('blur', r.ctx.window);
  assert.deepEqual([...r.sdl.buttons], [], 'SDL resets only its keyboard on blur: the attack stays held');
  r.fire('mouseup', r.canvas, { button: 0 });
  assert.deepEqual([...r.sdl.buttons], []);
});
