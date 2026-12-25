// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1851: KEYS AND MOUSE THAT CROSS A BORDER, IN A REAL CHROME (findings 600, 602 and 604).
//
// The unit tests run the page's blocks and the engine's rules on models of the browser and of SDL. Here one
// player does it with trusted input:
//   1. HELD KEY (600). W down in play, the chat opened with Enter while it is down, W let go inside the chat
//      field, the chat closed: the character stands. W itself is shown to walk first.
//   2. SIDE BUTTON (602). The mouse's Back button in play: the page is still the same one.
//   3. ESC (604). The mouse turns the view a long way under the pointer lock, then Esc with the hand still
//      moving: the view is where the lock left it when the menu is up, and after it closes.
//
// NOT PROVEN HERE: Firefox and Safari, a physical mouse, and that a side button can be bound in Options
// (the binding window is on the canvas).
import assert from 'node:assert/strict';
import { focus, poseOf } from './_realfight.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;

const STEP = 30_000;
const W = { type: 'keyDown', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 };
const ENTER = { key: 'Enter', code: 'Enter', keyCode: 13 };
const ESC = { key: 'Escape', code: 'Escape', keyCode: 27, text: '' };
const PLAY = `String(window.omw.state.uiMode||'none') === 'none'`;
const CHAT = `document.getElementById('omw-chat').classList.contains('active') && document.activeElement === document.getElementById('omw-tx')`;
const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
const arc = (a, b) => Math.abs(((b - a) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);

export default async function run(ctx) {
  const a = await ctx.launchClient('Avon', '', { retail: true, joinTimeoutMs: 420_000 });
  await a.waitFor(`(function(){ var l = document.getElementById('loading'); return !l || l.style.display === 'none' || l.classList.contains('hide'); })()`, 120_000, 'the boot loading screen cleared');
  await a.waitFor(`window.omw.state.chargenDone === '1'`, 120_000, 'the character exists');
  await a.waitFor(`document.getElementById('omw-chat').style.display !== 'none'`, STEP, 'the hotkeys are live');
  for (let i = 0; i < 2; i++) { await ctx.sleep(1500); await a.dismissTour(3000).catch(() => {}); }
  if (!(await a.eval('document.hasFocus()'))) await a.cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await ctx.sleep(900);

  // 1. the held key
  await focus(a);
  await a.waitFor(PLAY, STEP, 'in play');
  let p0 = await poseOf(a);
  await a.cdp('Input.dispatchKeyEvent', W);
  await ctx.sleep(1500);
  const walked = flat(p0, await poseOf(a));
  assert.ok(walked > 20, `the control: W held walks (moved ${walked.toFixed(1)})`);
  await a.key(ENTER);
  await a.waitFor(CHAT, STEP, 'the chat opened with W down');
  await a.cdp('Input.dispatchKeyEvent', { ...W, type: 'keyUp' });
  await ctx.sleep(300);
  await a.key(ESC);
  await a.waitFor(`!(${CHAT}) && ${PLAY}`, STEP, 'the chat closed');
  await ctx.sleep(1500); // the last of the walk
  p0 = await poseOf(a);
  await ctx.sleep(2500);
  const drift = flat(p0, await poseOf(a));
  assert.ok(drift < 5, `W was let go in the chat, and the character walks on: ${drift.toFixed(1)} units in 2.5 s`);
  ctx.log(`ok: W walked ${walked.toFixed(0)}; let go inside the chat, the character stands (moved ${drift.toFixed(1)})`);

  // 2. the side button
  await a.eval('window.__s1851 = 1');
  const at = { x: 400, y: 300, button: 'back', clickCount: 1 };
  await a.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...at, buttons: 8 });
  await a.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at, buttons: 0 });
  await ctx.sleep(1500);
  assert.equal(await a.eval('window.__s1851'), 1, 'the Back button left the page in the middle of play');
  assert.equal(await a.eval('typeof Module._omw_mouse_button'), 'function', 'the engine takes the side buttons');
  ctx.log('ok: the mouse\'s Back button stays in the game');

  // 3. Esc with the hand moving
  await focus(a);
  await a.waitFor('!!document.pointerLockElement', 10_000, 'the game holds the pointer lock');
  await ctx.sleep(1500); // ESCFWD ignores a release within 1 s of a script's own
  const y0 = (await poseOf(a)).yaw;
  for (let i = 0; i < 40; i++) { await a.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 300 + (i % 2) * 200 + i * 5, y: 300, buttons: 0 }); await ctx.sleep(15); }
  await ctx.sleep(1000);
  const y1 = (await poseOf(a)).yaw;
  assert.ok(arc(y0, y1) > 0.02, `the control: the captured mouse turns the view (${arc(y0, y1).toFixed(3)} rad)`);
  await a.key(ESC);
  for (let i = 0; i < 12; i++) { await a.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 200 + i * 3, y: 250, buttons: 0 }); await ctx.sleep(10); }
  await a.waitFor(`String(window.omw.state.uiMode) === 'MainMenu'`, STEP, 'Esc opened the menu');
  await a.key(ESC);
  await a.waitFor(PLAY, STEP, 'Esc closed the menu');
  await ctx.sleep(1000);
  const y2 = (await poseOf(a)).yaw;
  assert.ok(arc(y1, y2) < 0.02, `Esc turned the view by ${arc(y1, y2).toFixed(3)} rad`);
  ctx.log(`ok: the mouse turned the view by ${arc(y0, y1).toFixed(2)} rad, Esc by ${arc(y1, y2).toFixed(3)}`);
}
