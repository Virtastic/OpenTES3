// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s910 (OT3-763): THE MULTIPLAYER KEYS ARE TOLD AFTER THE ONE-TIME TOUR. "How do I bring up chat
// and social menu? Is it described anywhere?" Before this, only the unlock tour (seen once per
// character) named Enter and O.
//   1. An established character (multiplayer unlocked) opens Social > Controls (the header
//      button, a real click): the Controls window lists the multiplayer keys (Enter, Tab, /r,
//      /stuck, O, Y/N, Activate, G/H, T, Esc). Screenshot.
//   2. Closing it shows the corner reminder (Controls resets it): "Enter chat · O social", bottom
//      left, never in the top-right corner (the connection indicator's alone). Screenshot.
//   3. O (a real key) opens Social, O closes it: the reminder now names only Enter; Enter opens
//      chat, Escape closes it: the reminder is gone.
//   4. Controls > "Show the tour again" replays the unlock tour.
// Screenshots: wasm-build/harness-out/s910/. RETAIL DATA. WRITTEN WITHOUT A HARNESS RUN (needs an
// engine image baked from a tree with the OT3-763 page).
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, RETAIL, ROOT, STEP } from './_phase.mjs';

export const bootTimeoutMs = 420_000;
const SHOTS = join(ROOT, 'wasm-build', 'harness-out', 's910');
const O = { key: 'o', code: 'KeyO', keyCode: 79, text: 'o' };
const ENTER = { key: 'Enter', code: 'Enter', keyCode: 13 };
const ESC = { key: 'Escape', code: 'Escape', keyCode: 27 };
const shown = (id) => `(function(){var e=document.getElementById(${JSON.stringify(id)});return !!e&&e.classList.contains('show');})()`;
const hintOn = `(function(){var e=document.getElementById('omw-keyhint');return !!e&&e.classList.contains('on');})()`;
const hintText = `String((document.getElementById('omw-keyhint')||{}).textContent||'')`;
const hintRect = `(function(){var r=document.getElementById('omw-keyhint').getBoundingClientRect();return JSON.stringify({l:r.left,t:r.top,r:r.right,b:r.bottom,w:innerWidth,h:innerHeight});})()`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  mkdirSync(SHOTS, { recursive: true });
  const shot = async (c, name) => { const p = join(SHOTS, name); try { await c.screenshot(p); ctx.log(`screenshot ${p}`); } catch (e) { ctx.log(`screenshot ${name} failed: ${e.message}`); } };
  const a = await ctx.launchClient('keys-a', '', BOOT);
  await a.dismissTour(15_000);
  await a.waitFor('window.omw.state.state === "Joined"', STEP, 'A joined');

  // 1. Social > Controls.
  await a.key(O);
  await a.waitFor(shown('omw-social'), 10_000, 'O opened Social');
  await a.click('#omw-social-keys');
  await a.waitFor(shown('omw-keys'), 10_000, 'the Controls button opened the Controls window');
  const rows = Number(await a.eval(`document.querySelectorAll('#omw-keys-list dt').length`));
  assert.equal(rows, 10, `the Controls window lists ${rows} keys, expected 10`);
  const list = String(await a.eval(`document.getElementById('omw-keys-list').textContent`));
  for (const k of ['Enter', 'Tab', '/r', '/stuck', 'O', 'Y', 'N', 'G', 'H', 'Esc']) assert.ok(list.includes(k), `Controls does not name ${k}`);
  assert.match(String(await a.eval(`document.getElementById('omw-keys-title').textContent`)), /Controls/);
  await shot(a, '01-controls.png');
  await a.key(ESC);
  await a.waitFor(`!(${shown('omw-keys')})`, 10_000, 'Escape closed the Controls window');
  assert.ok(await a.eval(shown('omw-social')), 'Escape on Controls closed Social as well');
  await a.key(ESC);
  await a.waitFor(`!(${shown('omw-social')})`, 10_000, 'Escape closed Social');
  ctx.log('ok: Social > Controls lists the multiplayer keys');

  // 2. The reminder, bottom left.
  await a.waitFor(hintOn, 10_000, 'the key reminder is on after Controls reset it');
  const t1 = String(await a.eval(hintText));
  assert.ok(t1.includes('Enter') && t1.includes('O'), `the reminder reads "${t1}"`);
  const r = JSON.parse(String(await a.eval(hintRect)));
  assert.ok(r.l < r.w / 2 && r.t > r.h / 2, `the reminder is not bottom left: ${JSON.stringify(r)}`);
  await shot(a, '02-key-hint.png');

  // 3. Each key once, and it fades.
  await a.key(O);
  await a.waitFor(shown('omw-social'), 10_000, 'O opened Social');
  await a.key(O);
  await a.waitFor(`!(${shown('omw-social')})`, 10_000, 'O closed Social');
  await a.waitFor(`${hintOn} && ${hintText}.indexOf('social') < 0 && ${hintText}.indexOf('Enter') >= 0`, 10_000, 'the reminder names only Enter after O was used');
  await a.key(ENTER);
  await a.waitFor(`document.getElementById('omw-chat').classList.contains('active')`, 10_000, 'Enter opened chat');
  await a.key(ESC);
  await a.waitFor(`!document.getElementById('omw-chat').classList.contains('active')`, 10_000, 'Escape closed chat');
  await a.waitFor(`!(${hintOn})`, 10_000, 'the reminder faded once both keys were used');
  ctx.log('ok: the reminder fades once Enter and O have been used');

  // 4. The tour on replay.
  await a.key(O);
  await a.waitFor(shown('omw-social'), 10_000, 'O opened Social');
  await a.click('#omw-social-keys');
  await a.waitFor(shown('omw-keys'), 10_000, 'Controls again');
  await a.click('#omw-keys-tour');
  await a.waitFor(shown('omw-tour'), 10_000, '"Show the tour again" replayed the tour');
  await shot(a, '03-tour-replay.png');
  await a.dismissTour(5_000);
  assert.deepEqual(a.luaErrors(), [], 'no Lua error along the way');
  ctx.log('PASS: Controls lists the multiplayer keys, the corner reminder shows and fades, the tour replays');
}
