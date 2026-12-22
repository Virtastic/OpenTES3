// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 601: Ctrl+V (Cmd+V on a Mac) in the game's own text fields (a character's, a potion's or a
// spell's name, a save, the search box) puts in what the player copied elsewhere. The browser hands
// that text over in a 'paste' event, and only when nobody prevented the key's default action; SDL's
// emscripten backend prevents it for every Ctrl+key (SDL_emscriptenevents.c, Emscripten_HandleKey).
// The page's own block runs here with SDL, the browser's rule (measured in Chrome 159 and Firefox 162:
// the paste event follows the keydown, and never comes after a prevented one) and MyGUI's edit box.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const PAGE = join(process.cwd(), '..', 'play', 'index.html');
const skip = existsSync(PAGE) ? false : 'play/ is not in this build context';

type Ev = Record<string, any>;
type L = (e: Ev) => void;

function rig(osText: string) {
  const html = readFileSync(PAGE, 'utf8');
  const a = html.indexOf('/*GAMEPASTE*/'), b = html.indexOf('/*END GAMEPASTE*/');
  assert.ok(a > 0 && b > a, 'the page has its paste block');
  const cap: Record<string, L[]> = {}, doc: Record<string, L[]> = {};
  const game = { clipboard: '', held: new Set<string>(), field: '', keys: [] as string[] };
  const sdl = (e: Ev): void => {
    if (e.type === 'keyup') { game.held.delete(e.code); return; }
    game.held.add(e.code); game.keys.push(e.code);
    if (e.ctrlKey) e.preventDefault();
    // MyGUI's edit box: V with a Control key down pastes the engine's clipboard.
    if (e.keyCode === 86 && [...game.held].some((c) => c.startsWith('Control'))) game.field += game.clipboard;
  };
  const dispatch = (e: Ev): Ev => {
    let stop = false;
    e.stopPropagation = e.stopImmediatePropagation = () => { stop = true; };
    e.preventDefault = () => { e.defaultPrevented = true; };
    for (const f of cap[e.type] ?? []) { f(e); if (stop) break; }
    if (!stop && e.type.startsWith('key')) sdl(e);
    return e;
  };
  class KeyboardEvent { constructor(public type: string, init: Ev) { Object.assign(this, init); } }
  const canvas = { id: 'canvas' }, document: Ev = { pointerLockElement: null, addEventListener: (t: string, f: L) => { (doc[t] ??= []).push(f); } };
  const window: Ev = { addEventListener: (t: string, f: L) => { (cap[t] ??= []).push(f); }, dispatchEvent: (e: Ev) => { e.target = canvas; dispatch(e); return true; } };
  const Module = { __omwRuntimeUp: true, ccall: (n: string, _r: null, _t: string[], v: string[]) => { assert.equal(n, 'omw_set_clipboard'); game.clipboard = v[0]!; } };
  window.Module = Module;
  vm.runInNewContext(html.slice(a, b), { window, document, canvas, KeyboardEvent, Module, Date, Object, append: () => {},
    isEditable: (t: Ev | null) => t?.tagName === 'INPUT' });
  const paste = (target: Ev) => { for (const f of doc.paste ?? []) f({ type: 'paste', target, clipboardData: { getData: () => osText } }); };
  const press = (code: string, keyCode: number, mods: Ev = {}, target: Ev = canvas): void => {
    const e = dispatch({ type: 'keydown', code, keyCode, key: code.slice(-1).toLowerCase(), target, ctrlKey: false, metaKey: false, altKey: false, ...mods });
    if (keyCode === 86 && (mods.ctrlKey || mods.metaKey) && !e.defaultPrevented) paste(target);
  };
  const release = (code: string, mods: Ev = {}): void => { dispatch({ type: 'keyup', code, target: canvas, ...mods }); };
  return { game, document, canvas, window, press, release };
}

test('Ctrl+V in a name field puts in the text copied elsewhere, on the first press', { skip }, () => {
  const r = rig('Zenithar');
  r.press('ControlLeft', 17, { ctrlKey: true }); r.press('KeyV', 86, { ctrlKey: true });
  r.release('KeyV', { ctrlKey: true }); r.release('ControlLeft');
  assert.equal(r.game.field, 'Zenithar');
  assert.deepEqual([...r.game.held], [], 'and no key is left held');
});

test('Cmd+V, Cmd+C, Cmd+X and Cmd+A work in the game\'s fields on a Mac', { skip }, () => {
  const r = rig('Zenithar');
  r.press('MetaLeft', 91, { metaKey: true }); r.press('KeyV', 86, { metaKey: true }); // macOS sends no keyup for V
  assert.equal(r.game.field, 'Zenithar');
  r.game.keys.length = 0;
  for (const [code, kc] of [['KeyC', 67], ['KeyX', 88], ['KeyA', 65]] as const) {
    r.press(code, kc, { metaKey: true });
    assert.deepEqual(r.game.keys.splice(0), ['ControlLeft', code], `${code} reaches the edit box as Ctrl+${code.slice(-1)}`);
  }
  r.release('MetaLeft');
  assert.deepEqual([...r.game.held], [], 'and no key is left held');
});

test('in play (the mouse captured) the keys are the game\'s, untouched', { skip }, () => {
  const r = rig('Zenithar');
  r.document.pointerLockElement = r.canvas;
  r.press('ControlLeft', 17, { ctrlKey: true }); r.press('KeyV', 86, { ctrlKey: true });
  assert.deepEqual(r.game.keys, ['ControlLeft', 'KeyV'], 'sneaking and an action bound to V');
});

test('a paste into the page\'s own fields does not press V in the game', { skip }, () => {
  const r = rig('Zenithar');
  r.window.__omwUiHold = true;
  r.press('KeyV', 86, { ctrlKey: true }, { tagName: 'INPUT' });
  assert.equal(r.game.field, '');
});
