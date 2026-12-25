// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2114: Ctrl (Cmd on a Mac) with plus, minus and 0 changes the browser's text size, the only text size the game has
// (its windows follow it, finding 1517). SDL prevents the default of every key with Ctrl, and of a key with Cmd while no
// text field is open (SDL_emscriptenevents.c, Emscripten_HandleKey), so the browser never acted. The page's own guards run
// here in their order in the page, with SDL behind them; every other key must meet what it met before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const PAGE = join(process.cwd(), '..', 'play', 'index.html');
const skip = existsSync(PAGE) ? false : 'play/ is not in this build context';
type Ev = Record<string, any>;

// `without`: the page as it was, with the finding's block left out.
function rig({ captured = false, hold = false, without = false } = {}) {
  const html = readFileSync(PAGE, 'utf8');
  const cut = (a: string, b: string): string => {
    const i = html.indexOf(a), j = html.indexOf(b, i);
    assert.ok(i > 0 && j > i, `${a} .. ${b} is in the page`);
    return html.slice(i, j);
  };
  const src = ['function isEditable(el){', '/*BOXKEYS*/'], guard = ["window.addEventListener('keydown', function(e){\n     var mod", "canvas.addEventListener('blur'"];
  const code = cut(src[0]!, src[1]!) + cut(guard[0]!, guard[1]!) + cut('/*GAMEPASTE*/', '/*END GAMEPASTE*/') + (without ? '' : cut('/*TEXTSIZE*/', '/*END TEXTSIZE*/'));
  const cap: Record<string, ((e: Ev) => void)[]> = {}, game: string[] = [];
  const canvas = { id: 'canvas', focus() {} };
  const document: Ev = { pointerLockElement: captured ? canvas : null, activeElement: canvas, addEventListener() {} };
  const fire = (e: Ev): Ev => {
    let stop = false;
    e.stopImmediatePropagation = e.stopPropagation = () => { stop = true; };
    e.preventDefault = () => { e.defaultPrevented = true; };
    for (const f of cap[e.type] ?? []) { f(e); if (stop) break; }
    if (!stop) { if (e.type === 'keydown') game.push(e.code); e.preventDefault(); }
    return e;
  };
  const window: Ev = { __omwUiHold: hold, addEventListener: (t: string, f: (e: Ev) => void) => { (cap[t] ??= []).push(f); }, dispatchEvent: (e: Ev) => { e.target = canvas; fire(e); return true; } };
  class KeyboardEvent { constructor(public type: string, init: Ev) { Object.assign(this, init); } }
  vm.runInNewContext(code, { window, document, canvas, KeyboardEvent, Module: {}, Date, Object, append() {} });
  /** What a press does: 'browser' (its default is left alone) and what the game was given. */
  return (key: string, code_: string, keyCode: number, mods: Ev = {}): { browser: boolean; game: string[] } => {
    game.length = 0;
    const e = fire({ type: 'keydown', key, code: code_, keyCode, target: canvas, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });
    return { browser: !e.defaultPrevented, game: game.slice() };
  };
}

const CTRL = { ctrlKey: true }, CMD = { metaKey: true };
// key, code, keyCode: US, the number pad, Firefox's own codes, a German keyboard's plus and minus
const SIZE: [string, string, number][] = [['+', 'Equal', 187], ['=', 'Equal', 187], ['-', 'Minus', 189], ['0', 'Digit0', 48],
  ['+', 'NumpadAdd', 107], ['-', 'NumpadSubtract', 109], ['0', 'Numpad0', 96], ['=', 'Equal', 61], ['-', 'Minus', 173], ['+', 'BracketRight', 171], ['-', 'Slash', 189]];

test('with a window open the text size keys are the browser\'s, not the game\'s', { skip }, () => {
  for (const hold of [false, true]) for (const mod of [CTRL, CMD]) for (const k of SIZE)
    assert.deepEqual(rig({ hold })(...k, mod), { browser: true, game: [] }, `${JSON.stringify(mod)} ${k.join(' ')}`);
});

test('in play Ctrl with these keys is the game\'s: it sneaks, and they cycle spells and use a quick key', { skip }, () => {
  for (const k of SIZE) assert.deepEqual(rig({ captured: true })(...k, CTRL), { browser: false, game: [k[1]] }, k.join(' '));
});

test('those three really are the game\'s default keys, or the browser could have them in play too', { skip }, (t) => {
  const f = join(process.cwd(), '..', 'openmw', 'apps', 'openmw', 'mwinput', 'bindingsmanager.cpp');
  if (!existsSync(f)) return t.skip('no engine source here');
  const cpp = readFileSync(f, 'utf8');
  for (const [a, k] of [['A_CycleSpellLeft', 'MINUS'], ['A_CycleSpellRight', 'EQUALS'], ['A_QuickKey10', '0'], ['A_Sneak', 'LCTRL']])
    assert.match(cpp, new RegExp(`defaultKeyBindings\\[${a}\\] = SDL_SCANCODE_${k};`));
});

test('in play Cmd with these keys is the browser\'s: no action needs Cmd', { skip }, () => {
  for (const k of SIZE) assert.deepEqual(rig({ captured: true })(...k, CMD), { browser: true, game: [] }, k.join(' '));
});

test('every other key meets the guards it met before', { skip }, () => {
  const other: [string, string, number][] = [['-', 'Minus', 189], ['=', 'Equal', 187], ['0', 'Digit0', 48], ['w', 'KeyW', 87], ['Tab', 'Tab', 9], ['F5', 'F5', 116], ['s', 'KeyS', 83],
    ['r', 'KeyR', 82], ['v', 'KeyV', 86], ['c', 'KeyC', 67], ['1', 'Digit1', 49], ['9', 'Digit9', 57], ['Escape', 'Escape', 27], ['Control', 'ControlLeft', 17], ['Meta', 'MetaLeft', 91]];
  for (const o of [{}, { captured: true }, { hold: true }]) for (const mods of [{}, CTRL, CMD, { ctrlKey: true, altKey: true }, { shiftKey: true }]) for (const k of other) {
    if (('ctrlKey' in mods || 'metaKey' in mods) && !('altKey' in mods) && /^[-=0]$/.test(k[0])) continue; // the finding's own
    assert.deepEqual(rig(o)(...k, mods), rig({ ...o, without: true })(...k, mods), `${JSON.stringify([o, mods])} ${k[0]}`);
  }
});
