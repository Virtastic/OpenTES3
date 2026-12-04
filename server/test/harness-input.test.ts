// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-326 / OT3-321: the CDP calls the harness sends for a real IME composition and for a tablet's
// fingers (wasm-build/harness-input.mjs, sent by mp-harness.mjs handle.imeCompose / opts.tablet /
// handle.touchDown..., driven by s991). Pins the message shapes Chrome takes (Input.dispatchKeyEvent
// with keyCode 229, Input.imeSetComposition, Input.insertText, Emulation.setDeviceMetricsOverride /
// setTouchEmulationEnabled / setEmitTouchEventsForMouse, Input.dispatchTouchEvent) without a
// browser; what Chrome does with them was measured on Chromium 157 (the module's comments).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..', '..');
const MOD = join(ROOT, 'wasm-build', 'harness-input.mjs');
const HARNESS = join(ROOT, 'wasm-build', 'mp-harness.mjs');
const opts = existsSync(MOD) && existsSync(HARNESS) ? {} : { skip: 'wasm-build/ is not part of the server image' };

type Call = { method: string; params: Record<string, unknown> };
type Key = { key: string; code: string; keyCode: number };
interface Mod {
  IME_KEYCODE: number;
  IME_KEYS: Record<'space' | 'enter' | 'escape' | 'digit1', Key>;
  letterKey(ch: string): Key;
  imeStep(step: Record<string, unknown>): Call[];
  imeTyping(letters: string, preedits: string[]): Record<string, unknown>[];
  TABLET: { width: number; height: number; dpr: number; maxTouchPoints: number };
  tabletEmulation(o?: Record<string, unknown>): Call[];
  touchTracker(o?: { radius?: number }): {
    down(id: number, x: number, y: number): Call; move(id: number, x: number, y: number): Call;
    up(id: number): Call; upAll(): Call; active(): number[];
  };
}
const load = async (): Promise<Mod> => await import(pathToFileURL(MOD).href) as Mod;

test('imeStep: an update is keydown 229 (Process, the physical code), the composition, keyup with the real key', opts, async () => {
  const m = await load();
  const calls = m.imeStep({ ...m.letterKey('w'), text: 'わ' });
  assert.deepEqual(calls, [
    { method: 'Input.dispatchKeyEvent', params: { type: 'keyDown', key: 'Process', code: 'KeyW', windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 } },
    { method: 'Input.imeSetComposition', params: { text: 'わ', selectionStart: 1, selectionEnd: 1 } },
    { method: 'Input.dispatchKeyEvent', params: { type: 'keyUp', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 } },
  ]);
  assert.equal(m.IME_KEYCODE, 229);
  // No `text` on the keydown: CDP would type it as a character and the IME would not be composing.
  assert.equal('text' in calls[0]!.params, false);
});

test('imeStep: a candidate highlights its clause; commit is insertText; cancel is an empty composition', opts, async () => {
  const m = await load();
  assert.deepEqual(m.imeStep({ ...m.IME_KEYS.space, text: '渡し', selection: [0, 2] })[1],
    { method: 'Input.imeSetComposition', params: { text: '渡し', selectionStart: 0, selectionEnd: 2 } });
  const commit = m.imeStep({ ...m.IME_KEYS.enter, downKey: 'Enter', commit: '私' });
  assert.deepEqual(commit[0]!.params, { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 },
    'the macOS commit Enter: key Enter, keyCode 229');
  assert.deepEqual(commit[1], { method: 'Input.insertText', params: { text: '私' } });
  assert.deepEqual(commit[2]!.params, { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  assert.deepEqual(m.imeStep({ ...m.IME_KEYS.escape, cancel: true })[1],
    { method: 'Input.imeSetComposition', params: { text: '', selectionStart: 0, selectionEnd: 0 } });
  assert.deepEqual(m.imeStep({ ...m.IME_KEYS.digit1, commit: '中文' }).map((c) => c.method),
    ['Input.dispatchKeyEvent', 'Input.insertText', 'Input.dispatchKeyEvent']);
});

test('imeStep refuses a step that is not one keystroke of one kind', opts, async () => {
  const m = await load();
  const w = m.letterKey('w');
  assert.throws(() => m.imeStep({ ...w }), /exactly one of text \/ commit \/ cancel/);
  assert.throws(() => m.imeStep({ ...w, text: 'w', commit: 'w' }), /exactly one/);
  assert.throws(() => m.imeStep({ ...w, text: '' }), /empty update is a cancel/);
  assert.throws(() => m.imeStep({ ...w, text: 'ab', selection: [1, 3] }), /selection/);
  assert.throws(() => m.imeStep({ ...w, text: 'ab', selection: [2, 1] }), /selection/);
  assert.throws(() => m.imeStep({ key: 'w', keyCode: 87, text: 'w' }), /code/);
  assert.throws(() => m.imeStep({ code: 'KeyW', text: 'w' }), /keyup's key and keyCode/);
});

test('letterKey / imeTyping: one update per letter, with its preedit', opts, async () => {
  const m = await load();
  assert.deepEqual(m.letterKey('o'), { key: 'o', code: 'KeyO', keyCode: 79 });
  assert.throws(() => m.letterKey('W'), /lowercase/);
  assert.throws(() => m.letterKey('ab'), /one lowercase letter/);
  const steps = m.imeTyping('zho', ['z', 'zh', 'zho']);
  assert.deepEqual(steps, [
    { key: 'z', code: 'KeyZ', keyCode: 90, text: 'z' },
    { key: 'h', code: 'KeyH', keyCode: 72, text: 'zh' },
    { key: 'o', code: 'KeyO', keyCode: 79, text: 'zho' },
  ]);
  assert.throws(() => m.imeTyping('zho', ['z']), /one preedit per letter/);
  // Every step builds: the scenario's own sequences are valid CDP.
  for (const s of m.imeTyping('watashi', ['w', 'わ', 'わt', 'わた', 'わたs', 'わたsh', 'わたし'])) assert.equal(m.imeStep(s).length, 3);
});

test('the harness sends each step\'s calls on the client\'s page session', opts, () => {
  const h = readFileSync(HARNESS, 'utf8');
  srcMatch(h, /import \{ imeStep[^}]*\} from '\.\/harness-input\.mjs';/);
  srcMatch(h, /handle\.imeCompose = async \(steps, gapMs = 60\) => \{\n\s+for \(const step of steps\) \{\n\s+for \(const \{ method, params \} of imeStep\(step\)\) await bsend\(method, params, sessionId\);/);
});

test('tabletEmulation: an iPad-class landscape viewport, touch on with no mouse, mouse turned into touches', opts, async () => {
  const m = await load();
  assert.deepEqual(m.TABLET, { width: 1180, height: 820, dpr: 2, maxTouchPoints: 5 });
  assert.deepEqual(m.tabletEmulation(), [
    { method: 'Emulation.setDeviceMetricsOverride', params: { width: 1180, height: 820, deviceScaleFactor: 2, mobile: true,
      screenWidth: 1180, screenHeight: 820, screenOrientation: { type: 'landscapePrimary', angle: 90 } } },
    { method: 'Emulation.setTouchEmulationEnabled', params: { enabled: true, maxTouchPoints: 5 } },
    { method: 'Emulation.setEmitTouchEventsForMouse', params: { enabled: true, configuration: 'mobile' } },
  ]);
  const portrait = m.tabletEmulation({ width: 820, height: 1180 })[0]!.params;
  assert.deepEqual(portrait.screenOrientation, { type: 'portraitPrimary', angle: 0 });
  assert.throws(() => m.tabletEmulation({ width: 0 }), /width/);
  assert.throws(() => m.tabletEmulation({ maxTouchPoints: 1.5 }), /maxTouchPoints/);
  assert.throws(() => m.tabletEmulation({ dpr: 0 }), /dpr/);
});

test('touchTracker: each call lists only the finger that changes; a lift ends that finger; upAll ends every one', opts, async () => {
  const m = await load();
  const f = m.touchTracker();
  const pt = (x: number, y: number, id: number) => ({ x, y, id, radiusX: 12, radiusY: 12, force: 1 });
  const ev = (type: string, touchPoints: unknown[]) => ({ method: 'Input.dispatchTouchEvent', params: { type, touchPoints } });
  assert.deepEqual(f.down(1, 236.4, 508.6), ev('touchStart', [pt(236, 509, 1)]), 'whole pixels');
  assert.deepEqual(f.move(1, 236, 438), ev('touchMove', [pt(236, 438, 1)]));
  // The stick thumb stays down while the look finger lands, drags and lifts: never listed again.
  assert.deepEqual(f.down(2, 731, 328), ev('touchStart', [pt(731, 328, 2)]));
  assert.deepEqual(f.move(2, 971, 328), ev('touchMove', [pt(971, 328, 2)]));
  assert.deepEqual(f.active(), [1, 2]);
  assert.deepEqual(f.up(2), ev('touchEnd', [pt(971, 328, 2)]), 'the lift names the finger, at its last spot');
  assert.deepEqual(f.active(), [1]);
  assert.deepEqual(f.upAll(), ev('touchEnd', []));
  assert.deepEqual(f.active(), []);
  assert.throws(() => f.move(1, 0, 0), /moved while up/);
  assert.throws(() => f.up(1), /lifted while up/);
  f.down(3, 1, 1);
  assert.throws(() => f.down(3, 2, 2), /already down/);
  assert.throws(() => f.move(3, Number.NaN, 2), /no position/);
  assert.deepEqual(m.touchTracker({ radius: 20 }).down(1, 0, 0).params.touchPoints, [{ x: 0, y: 0, id: 1, radiusX: 20, radiusY: 20, force: 1 }]);
});

test('the harness: a tablet is emulated BEFORE the page loads; fingers go through the tracker on the page session', opts, () => {
  const h = readFileSync(HARNESS, 'utf8');
  srcMatch(h, /import \{ imeStep, tabletEmulation, touchTracker \} from '\.\/harness-input\.mjs';/);
  const tab = h.indexOf('for (const { method, params } of tabletEmulation(tab)) await bsend(method, params, sessionId);');
  const nav = h.indexOf("await bsend('Page.navigate', { url }, sessionId);");
  assert.ok(tab > 0 && nav > tab, 'opts.tablet is applied before Page.navigate (index.html decides touch-only at boot)');
  srcMatch(h, /source: `window\.__maxPixels = \$\{Math\.round\(Number\(tab\.maxPixels\)\)\};`/, 'the render cap is the page\'s own knob, set before its first line');
  srcMatch(h, /const fingers = touchTracker\(\);/);
  for (const fn of ['touchDown', 'touchMove', 'touchUp', 'touchUpAll', 'touchPoint', 'tap', 'touchDrag']) srcMatch(h, new RegExp(`handle\\.${fn} = `), fn);
  srcMatch(h, /if \(!r\.hit\) throw new Error\(`\[\$\{name\}\] touch\(\$\{selector\}\): covered by/, 'a covered target is not touched for real');
});
