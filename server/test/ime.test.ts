// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-159: chat with an input method (Japanese, Chinese, Korean, compose keys). The Enter that
// commits a candidate must not send, the Esc that cancels one must not close the chat, and the
// engine is still kept off the keys. Executes the composing predicate and the chat key logic.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
const ime = () => {
  const m = /\/\*IME\*\/([\s\S]*?)\/\*END IME\*\//.exec(html);
  assert.ok(m, 'block present');
  return m[1]!;
};

test('composing: isComposing or keyCode 229, nothing else', opts, () => {
  const c = new Function(`${ime()}; return omwComposing;`)() as (e: unknown) => boolean;
  assert.equal(c({ key: 'Enter', isComposing: true }), true);
  assert.equal(c({ key: 'Process', keyCode: 229 }), true, 'older Chromium');
  assert.equal(c({ key: 'Enter', keyCode: 13, isComposing: false }), false);
  assert.equal(c(null), false);
});

test('chat field: Enter during composition does not send, Esc does not close; plain Enter sends', opts, () => {
  const m = /(function chatKey\(e\)\{[\s\S]*?\n  \})\n/.exec(html);
  assert.ok(m, 'chatKey found');
  const calls: string[] = [];
  const chatKey = new Function('sendChat', 'closeChat', 'chans', 'renderChans',
    `${ime()}; var chChan = 'say'; ${m[1]}; return chatKey;`)(
    () => calls.push('send'), () => calls.push('close'), () => ['say'], () => {}) as (e: unknown) => void;
  const ev = (o: object) => ({ preventDefault() {}, ...o });
  chatKey(ev({ key: 'Enter', isComposing: true }));
  chatKey(ev({ key: 'Escape', keyCode: 229 }));
  assert.deepEqual(calls, [], 'composition keys are the IME\'s');
  chatKey(ev({ key: 'Enter', keyCode: 13 }));
  assert.deepEqual(calls, ['send']);
});

test('the window shield checks composition first and still keeps the engine out', opts, () => {
  // OT3-929: only an open confirmation comes first; it takes every key itself (composition
  // included: omwAskKey answers nothing mid-composition) and lets none reach the engine.
  const h = html.indexOf("window.addEventListener('keydown', function(e){\n    // OT3-929");
  assert.ok(h > 0, 'the overlay key handler');
  const i = html.indexOf('    if (omwComposing(e)){', h);
  assert.ok(i > 0 && !html.slice(h, i).replace(/if \(window\.__omwAsk\)\{[\s\S]*?return;\n    \}\n/, '').includes('if ('),
    'composition is the first thing the overlay key handler looks at, after an open confirmation');
  const body = html.slice(i, i + 400);
  srcMatch(body, /if \(\(chatOpen \|\| socialOpen\) && typing\(e\)\) e\.stopImmediatePropagation\(\);\n\s*return;/);
  srcNoMatch(html, /addEventListener\('composition(start|update|end)'[^)]*stop(Immediate)?Propagation/, 'composition events are never intercepted');
  srcMatch(html, /function omwAskKey\(e\)\{\n\s*if \(!e \|\| e\.isComposing \|\| e\.keyCode === 229\) return null;/, 'the confirm dialog too (OT3-929)');
});
