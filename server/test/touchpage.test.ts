// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-296: the on-screen touch controls in play/index.html. Markup, CSS and JS each sit in ONE
// delimited block; the pure math is extracted and executed; whole-page scope resolution is
// pagescope.test.ts's job, the Lua half is wasm-build/lua-tests (touch.lua).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

function block(kind: string): string {
  const re = new RegExp(`OT3-296 TOUCH ${kind}: BEGIN([\\s\\S]*?)OT3-296 TOUCH ${kind}: END`, 'g');
  const all = [...html.matchAll(re)];
  assert.equal(all.length, 1, `exactly one ${kind} block`);
  return all[0]![1]!;
}

type Stick = { f: number; s: number; run: boolean };
function math() {
  const m = /\/\*TOUCHMATH\*\/([\s\S]*?)\/\*END TOUCHMATH\*\//.exec(html);
  assert.ok(m, 'math block present');
  return new Function(`${m[1]}; return { tcStick, tcStickCmd, tcPref, tcMode, tcLookFlush, TC_KEYS, tcMsgBoxView };`)() as {
    tcStick(dx: number, dy: number, r: number): Stick;
    tcStickCmd(st: Stick): string;
    tcPref(stored: string | null, coarse: boolean): string;
    tcMode(o: Record<string, unknown>): string;
    tcLookFlush(acc: { x: number; y: number }): string;
    TC_KEYS: Record<string, { key: string; code: string; keyCode: number }>;
    tcMsgBoxView(o: Record<string, unknown>): { text: string; buttons: { label: string; cmd: string }[] } | null;
  };
}

test('touch: one markup, one CSS and one JS block; every id the JS reads exists', opts, () => {
  const mk = block('MARKUP'), js = block('JS');
  for (const id of ['omw-touch', 'omw-tc-move', 'omw-tc-look', 'omw-tc-knob', 'omw-touch-offer', 'omw-tc-yes', 'omw-tc-no']) {
    assert.match(mk, new RegExp(`id="${id}"`), `#${id}`);
  }
  for (const m of js.matchAll(/getElementById\('([\w-]+)'\)/g)) assert.match(mk, new RegExp(`id="${m[1]}"`), `#${m[1]} exists`);
  const ops = [...mk.matchAll(/<button type="button" data-tc="(\w+)" aria-label="[^"]+"/g)].map((m) => m[1]).sort();
  assert.deepEqual(ops, ['activate', 'back', 'chat', 'inv', 'journal', 'jump', 'menu', 'sneak', 'social', 'spell', 'use', 'weapon'], 'every control is a named button');
  assert.match(mk, /data-tc="sneak" aria-label="Sneak" aria-pressed="false"/, 'sneak is a toggle button');
  assert.match(mk, /<div id="omw-touch" data-mode="none"/, 'hidden until the JS says otherwise');
  assert.match(html, /tcSettingsRow\(sec\); \/\/ OT3-296/, 'a Settings row');
});

test('touch CSS: off by default, touch-action none, safe areas, 44 px targets', opts, () => {
  const css = block('CSS');
  assert.match(css, /#omw-touch\{ position:fixed; inset:0; z-index:35; display:none; pointer-events:none; touch-action:none;/);
  assert.match(css, /#omw-touch\[data-mode="game"\], #omw-touch\[data-mode="menu"\]\{ display:block; \}/);
  assert.match(css, /#omw-touch\[data-mode="menu"\] \.zone, #omw-touch\[data-mode="menu"\] \.btns\{ display:none; \}/, 'menus: taps reach the engine UI');
  assert.match(css, /#omw-touch\[data-mode="menu"\] \.top button:not\(\[data-tc="back"\]\)\{ display:none; \}/, 'menus: only Back');
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(css, /env\(safe-area-inset-right\)/);
  assert.match(css, /env\(safe-area-inset-top\)/);
  assert.match(css, /min-width:44px; min-height:44px;/);
  assert.match(css, /width:min\(420px, calc\(100vw - 32px\)\)/, 'the offer fits a phone with a 16px gutter');
  assert.ok(Number(/#omw-touch\{[^}]*z-index:(\d+)/.exec(css)![1]) < 44, 'below the revive button (z 44) and the party frame');
});

test('touch math: stick dead zone, clamp, quantise, run threshold', opts, () => {
  const { tcStick, tcStickCmd } = math();
  assert.deepEqual(tcStick(5, 5, 60), { f: 0, s: 0, run: false }, 'dead zone');
  assert.deepEqual(tcStick(0, -60, 60), { f: 1, s: 0, run: true }, 'up is forward, full = run');
  assert.deepEqual(tcStick(0, 600, 60), { f: -1, s: 0, run: true }, 'clamped to the rim');
  assert.deepEqual(tcStick(30, 0, 60), { f: 0, s: 0.5, run: false }, 'half right = walk');
  const st = tcStick(17, -23, 60);
  assert.equal(st.f * 20, Math.round(st.f * 20), 'quantised to 0.05');
  assert.equal(Object.is(tcStick(0, 30, 60).s, -0), false, 'no -0 on the wire');
  assert.equal(tcStickCmd({ f: 1, s: -0.5, run: true }), 'touch:m:1:-0.5:1');
  assert.equal(tcStickCmd({ f: 0, s: 0, run: false }), 'touch:m:0:0:0');
});

test('touch math: setting, offer and visibility', opts, () => {
  const { tcPref, tcMode } = math();
  assert.equal(tcPref(null, false), 'off', 'a desktop never sees it');
  assert.equal(tcPref(null, true), 'offer', 'a coarse pointer is asked once');
  assert.equal(tcPref('off', true), 'off');
  assert.equal(tcPref('on', false), 'on');
  assert.equal(tcPref('junk', false), 'off');
  const base = { on: true, ready: true, uiMode: 'none', uiHold: false, locked: false, mouse: false };
  assert.equal(tcMode(base), 'game');
  assert.equal(tcMode({ ...base, on: false }), 'none');
  assert.equal(tcMode({ ...base, ready: false }), 'none', 'not during character creation');
  assert.equal(tcMode({ ...base, uiMode: 'Interface' }), 'menu', 'a MyGUI window: Back only');
  assert.equal(tcMode({ ...base, uiMode: 'Dialogue' }), 'menu');
  assert.equal(tcMode({ ...base, uiHold: true }), 'none', 'an HTML overlay owns the screen');
  assert.equal(tcMode({ ...base, locked: true }), 'none', 'pointer lock: the mouse is playing');
  assert.equal(tcMode({ ...base, mouse: true }), 'none', 'a mouse in use gets the canvas');
});

test('touch math: look drags flush whole pixels and carry the rest', opts, () => {
  const { tcLookFlush } = math();
  const acc = { x: 10.6, y: -3.4 };
  assert.equal(tcLookFlush(acc), 'touch:l:10:-3');
  assert.ok(Math.abs(acc.x - 0.6) < 1e-9 && Math.abs(acc.y + 0.4) < 1e-9);
  assert.equal(tcLookFlush({ x: 0.2, y: -0.9 }), '', 'nothing whole: nothing sent');
});

test('touch keys: Activate and Menu press the default bindings (bindingsmanager.cpp)', opts, () => {
  const { TC_KEYS } = math();
  assert.deepEqual(TC_KEYS.activate, { key: ' ', code: 'Space', keyCode: 32 });
  assert.deepEqual(TC_KEYS.menu, { key: 'Escape', code: 'Escape', keyCode: 27 });
  const cpp = new URL('../../openmw/apps/openmw/mwinput/bindingsmanager.cpp', import.meta.url);
  if (existsSync(cpp)) {
    const src = readFileSync(cpp, 'utf8');
    assert.match(src, /defaultKeyBindings\[A_Activate\] = SDL_SCANCODE_SPACE;/);
    assert.match(src, /defaultKeyBindings\[A_GameMenu\] = SDL_SCANCODE_ESCAPE;/);
  }
});

test('touch JS: independent pointers, holds release on every path, bridge commands', opts, () => {
  const js = block('JS');
  assert.match(js, /if \(tc\.stick \|\| tc\.mode !== 'game'\) return;/, 'one stick finger');
  assert.match(js, /if \(tc\.look \|\| tc\.mode !== 'game'\) return;/, 'one look finger');
  assert.match(js, /if \(!tc\.stick \|\| e\.pointerId !== tc\.stick\.id\) return;/, 'the stick follows its own finger only');
  assert.match(js, /if \(!tc\.look \|\| e\.pointerId !== tc\.look\.id\) return;/, 'the look follows its own finger only');
  assert.match(js, /if \(tc\.held\[op\] !== undefined\) return; \/\/ a second finger on the same button/);
  assert.match(js, /var up = function\(e\)\{ if \(tc\.held\[op\] === e\.pointerId\) tcUp\(op\); \};/);
  assert.match(js, /b\.addEventListener\('pointerup', up\); b\.addEventListener\('pointercancel', up\);/);
  assert.match(js, /mv\.addEventListener\('pointerup', stickUp\); mv\.addEventListener\('pointercancel', stickUp\);/);
  assert.match(js, /if \(document\.hidden\) tcReleaseAll\(\);/);
  assert.match(js, /window\.addEventListener\('blur', tcReleaseAll\);/);
  assert.match(js, /if \(mode !== tc\.mode\)\{ if \(tc\.mode === 'game'\) tcReleaseAll\(\);/, 'leaving play lets go');
  assert.match(js, /if \(tc\.stick && tc\.last\) cmd\(tc\.last\);/, 'the stick is refreshed (touch.lua lets an unrefreshed one go)');
  assert.match(js, /cmd\('touch:use:1'\)/);
  assert.match(js, /cmd\('touch:use:0'\)/);
  assert.match(js, /cmd\('touch:sneak'\)/);
  assert.match(js, /else cmd\('touch:' \+ op\); \/\/ jump, weapon, spell, inv, journal/);
  // OT3-321: a finger never takes the pointer lock (a tap's compatibility mouseup ran SDL's deferred
  // request, and a granted lock hid every touch control); a mouse still does.
  assert.match(js, /window\.__omwTouchNoLock = function\(\)\{ return !!tc\.lastType && tc\.lastType !== 'mouse'; \};/);
  assert.match(html, /Element\.prototype\.requestPointerLock = function\(opts\)\{\n\s+if \(window\.__omwUiHold\) return Promise\.resolve\(\);\n(\s+\/\/.*\n)+\s+if \(typeof window\.__omwTouchNoLock === 'function' && window\.__omwTouchNoLock\(\)\) return Promise\.resolve\(\);/);
  assert.match(js, /window\.addEventListener\('pointerdown', function\(e\)\{ tc\.lastType = e\.pointerType; \}, true\);/, 'lastType is set at capture, before any mousedown');
  const noLockSrc = /window\.__omwTouchNoLock = (function\(\)\{[^\n]*?\});/.exec(js)![1]!;
  const noLock = (lastType?: string) => new Function('tc', `return (${noLockSrc})();`)({ lastType }) as boolean;
  assert.equal(noLock(undefined), false, 'no pointer used yet (a keyboard player): the lock is the game\'s');
  assert.equal(noLock('mouse'), false, 'a mouse takes the lock');
  assert.equal(noLock('touch'), true, 'a finger does not');
  assert.equal(noLock('pen'), true, 'nor a pen');
  // OT3-321: a tablet has no O key, so Social is a button; it opens the page's panel, never a touch: command.
  assert.match(js, /else if \(op === 'social'\)\{ if \(typeof openSocial === 'function'\) openSocial\(\); \}\n/);
  assert.match(js, /if \(document\.pointerLockElement \|\| \(e\.pointerType === 'mouse' && e\.button !== 0\)\) return;/);
  // OT3-505: with mp.executeAction (the touchActions mirror) Activate and Menu are bridge
  // commands; without it the page still presses the keys.
  assert.match(js, /function tcActions\(\)\{ try \{ return String\(window\.omw\.state\.touchActions \|\| ''\) === '1'; \}/);
  assert.match(js, /if \(tcActions\(\)\)\{ tc\.actHeld = true; cmd\('touch:activate'\); cmd\('revive:press'\); \} else tcKey\('keydown', TC_KEYS\.activate\);/);
  assert.match(js, /if \(tc\.actHeld\)\{ tc\.actHeld = false; cmd\('revive:release:released'\); \} else tcKey\('keyup', TC_KEYS\.activate\);/);
  assert.match(js, /if \(tcActions\(\)\) cmd\('touch:menu'\); else \{ tcKey\('keydown', TC_KEYS\.menu\); tcKey\('keyup', TC_KEYS\.menu\); \}/);
  assert.match(readFileSync(new URL('../../openmw/files/data/scripts/mp/touch.lua', import.meta.url), 'utf8'), /op == 'activate' or op == 'menu'/);
  // every op the page sends is one touch.lua understands
  const lua = readFileSync(new URL('../../openmw/files/data/scripts/mp/touch.lua', import.meta.url), 'utf8');
  for (const op of ['jump', 'weapon', 'spell', 'inv', 'journal']) assert.match(lua, new RegExp(`${op} = '`), `touch.lua maps ${op}`);
  const pl = readFileSync(new URL('../../openmw/files/data/scripts/mp/player.lua', import.meta.url), 'utf8');
  assert.match(pl, /PAGE_COMMANDS = \{[^}]*\btouch = true\b/, 'touch is allowed in a release build');
});

// OT3-995: s991 on 644b6c49 -- the tablet player walked past the CharGenJournalMessage activator by
// the census office ("Press J to use your journal ... Good luck." / "Ok") and the touch layer sat in
// menu mode with only Back, which cannot close a script's message box (InteractiveMessageBox::exit
// is false); its Ok is a MyGUI button on the canvas. The page now draws the box's choices.
test('touch: a script message box gets page answer buttons; Back hides under it (OT3-995)', opts, () => {
  const { tcMsgBoxView } = math();
  const journal = JSON.stringify({ t: 'Press J to use your journal and review what you\'ve been told. ... Good luck.', b: ['Ok'] });
  assert.deepEqual(tcMsgBoxView({ mirror: journal, uiMode: 'MessageBox', actions: true }),
    { text: 'Press J to use your journal and review what you\'ve been told. ... Good luck.', buttons: [{ label: 'Ok', cmd: 'touch:msgbox:0' }] });
  const yn = tcMsgBoxView({ mirror: JSON.stringify({ t: 'Rest here?', b: ['Yes', 'No'] }), uiMode: 'Dialogue', actions: true });
  assert.deepEqual(yn?.buttons, [{ label: 'Yes', cmd: 'touch:msgbox:0' }, { label: 'No', cmd: 'touch:msgbox:1' }], 'each choice, in GetButtonPressed order, over any window');
  assert.equal(tcMsgBoxView({ mirror: '', uiMode: 'Interface', actions: true }), null, 'no box: nothing');
  assert.equal(tcMsgBoxView({ mirror: '', uiMode: 'MessageBox', actions: true }), null, 'the engine says no box (answered, closing): nothing');
  assert.equal(tcMsgBoxView({ mirror: '{bad', uiMode: 'Interface', actions: true }), null, 'junk: nothing');
  assert.equal(tcMsgBoxView({ mirror: JSON.stringify({ t: 'x', b: Array.from({ length: 20 }, (_, i) => 'b' + i) }), uiMode: 'MessageBox', actions: true })?.buttons.length, 12);
  // An engine baked before mp.messageBox: one OK = Activate (Return on the box's default button).
  assert.deepEqual(tcMsgBoxView({ mirror: undefined, uiMode: 'MessageBox', actions: true }), { text: '', buttons: [{ label: 'OK', cmd: 'touch:activate' }] });
  assert.deepEqual(tcMsgBoxView({ mirror: undefined, uiMode: 'MessageBox', actions: false })?.buttons, [{ label: 'OK', cmd: '' }], 'no executeAction either: the Space key');
  assert.equal(tcMsgBoxView({ mirror: undefined, uiMode: 'Dialogue', actions: true }), null);

  const mk = block('MARKUP'), css = block('CSS'), js = block('JS');
  assert.match(mk, /<div class="msgbox" id="omw-tc-msgbox" role="group" aria-label="Answer the message"><\/div>\n<\/div>/, 'inside #omw-touch');
  assert.match(css, /#omw-touch\[data-mode="menu"\]\[data-msgbox="on"\] \.msgbox\{ display:flex; \}/, 'shown in a window while a box is up');
  assert.match(css, /#omw-touch\[data-msgbox="on"\] \.top button\[data-tc="back"\]\{ display:none; \}/, 'Back, which cannot close a box, hides');
  assert.match(css, /#omw-touch \.msgbox button\{ width:auto; min-width:96px; height:auto; min-height:48px;/, 'a finger-sized target');
  assert.match(css, /#omw-touch \.msgbox\{[^}]*pointer-events:none; \}/, 'only the buttons take touches');
  assert.match(js, /tcMsgBoxDraw\(mode === 'menu' \? tcMsgBoxView\(\{ mirror: m\.msgBox, uiMode: m\.uiMode, actions: tcActions\(\) \}\) : null\);/);
  assert.match(js, /if \(c\) cmd\(c\); else \{ tcKey\('keydown', TC_KEYS\.activate\); tcKey\('keyup', TC_KEYS\.activate\); \}/);
  assert.match(js, /if \(!b \|\| tc\.mode !== 'menu' \|\| \(e\.pointerType === 'mouse' && e\.button !== 0\)\) return;/);
  // The Lua half answers what the page sends.
  const lua = readFileSync(new URL('../../openmw/files/data/scripts/mp/touch.lua', import.meta.url), 'utf8');
  assert.match(lua, /elseif op == 'msgbox' then/);
  const pl = readFileSync(new URL('../../openmw/files/data/scripts/mp/player.lua', import.meta.url), 'utf8');
  assert.match(pl, /mp\.set\('msgBox', said\)/, 'player.lua mirrors the box');
  assert.match(pl, /answerMessageBox = mp\.answerMessageBox and function\(i\) return mp\.answerMessageBox\(i\) end or nil,/);
  const cpp = new URL('../../openmw/apps/openmw/mwmp/luabindings.cpp', import.meta.url);
  if (existsSync(cpp)) {
    const src = readFileSync(cpp, 'utf8');
    assert.match(src, /api\["messageBox"\] = /, 'mp.messageBox in every build');
    assert.match(src, /api\["answerMessageBox"\] = /);
    const testHooks = [...src.matchAll(/#ifdef OMW_TEST_HOOKS[\s\S]*?#endif/g)].map((m) => m[0]).join('\n');
    assert.doesNotMatch(testHooks, /api\["(messageBox|answerMessageBox)"\]/, 'not a test hook: a release engine needs it');
  }
});
