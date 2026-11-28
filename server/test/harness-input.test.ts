// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-326: the CDP calls the harness sends for a real IME composition (wasm-build/harness-input.mjs,
// sent by mp-harness.mjs handle.imeCompose, driven by s991). Pins the message shapes Chrome takes
// (Input.dispatchKeyEvent with keyCode 229, Input.imeSetComposition, Input.insertText) without a
// browser; what Chrome does with them was measured on Chromium 157 (the module's header).
import test from 'node:test';
import assert from 'node:assert/strict';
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
  assert.match(h, /import \{ imeStep \} from '\.\/harness-input\.mjs';/);
  assert.match(h, /handle\.imeCompose = async \(steps, gapMs = 60\) => \{\n\s+for \(const step of steps\) \{\n\s+for \(const \{ method, params \} of imeStep\(step\)\) await bsend\(method, params, sessionId\);/);
});
