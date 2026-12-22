// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-929: a confirmation (play/index.html askConfirm, #omw-ask) answers to Esc and Enter even
// over Social. It listened on document; the page's key handler on window (capture) runs first, and
// with Social open its Escape branch closed Social under the dialog and Enter opened chat. Every
// askConfirm is opened from Social (Accept this trade?, Report, Send this letter?, Disband, Play in
// X's story). Executes the ASKKEY block; the wiring is asserted on the source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
type K = { key?: string; isComposing?: boolean; keyCode?: number };
function askKey(): (e: K | null) => string | null {
  const m = /\/\*ASKKEY\*\/([\s\S]*?)\/\*END ASKKEY\*\//.exec(html);
  assert.ok(m, 'ASKKEY block present');
  return new Function(`${m[1]}; return omwAskKey;`)() as (e: K | null) => string | null;
}

test('Esc cancels, Enter confirms, an IME composition and other keys do not answer', opts, () => {
  const k = askKey();
  assert.equal(k({ key: 'Escape' }), 'no');
  assert.equal(k({ key: 'Enter' }), 'yes');
  assert.equal(k({ key: 'Enter', isComposing: true }), null, 'Enter committing an IME candidate');
  assert.equal(k({ key: 'Process', keyCode: 229 }), null);
  for (const key of ['o', 'O', 'Tab', 'y', ' ', 'g']) assert.equal(k({ key }), null, key);
  assert.equal(k(null), null);
});

// The page's main keydown handler: from its registration to the next listener.
function mainHandler(): string {
  const at = html.indexOf("  window.addEventListener('keydown', function(e){\n    // OT3-929");
  assert.ok(at > 0, 'the main key handler starts with the confirmation branch');
  return html.slice(at, html.indexOf('}, true);', at));
}

test('the page key handler gives the confirmation every key before Escape routing, chat or Social', opts, () => {
  const h = mainHandler();
  const ask = h.indexOf('if (window.__omwAsk){');
  assert.ok(ask >= 0, 'it asks whether a confirmation is up');
  for (const later of ["if (e.key === 'Escape'){", 'omwKeyRoute(e,', 'omwComposing(e)']) {
    assert.ok(h.indexOf(later) > ask, `${later} comes after the confirmation branch`);
  }
  const branch = h.slice(ask, h.indexOf('return;', ask));
  srcMatch(branch, /window\.__omwAsk\(e\)/);
  srcMatch(branch, /trapTab\(e, askDlg\)/, 'Tab stays inside the dialog');
  srcMatch(branch, /e\.stopImmediatePropagation\(\)/, 'no key reaches Social, chat or the engine (SDL listens on window)');
});

test('askConfirm hands its key handler to the page while it is up, answers once, and no longer listens on document', opts, () => {
  const at = html.indexOf('  function askConfirm(');
  const body = html.slice(at, html.indexOf('\n  function showNotice(', at));
  assert.ok(body.includes('window.__omwAsk = key;'), 'set on open');
  assert.ok(body.includes('if (window.__omwAsk === key) window.__omwAsk = null;'), 'cleared on answer');
  assert.ok(body.includes('var a = omwAskKey(e);'), 'the key handler uses the block');
  assert.ok(body.includes('if (settled) return;'), 'a second answer is ignored (uiHold is released once)');
  assert.ok(!body.includes("document.addEventListener('keydown', key, true)"), 'the document listener is gone');
  assert.ok(!body.includes('field.onkeydown'), 'the field has no second Enter/Esc path');
});
