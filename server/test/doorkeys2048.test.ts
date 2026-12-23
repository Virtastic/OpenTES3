// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2048: the pages before the world by keyboard and by ear. Tab left an open box for the page behind it, the characters'
// page began with the keyboard nowhere, and what the sign-in page said was not read out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const file = new URL('../../play/launcher.html', import.meta.url);
const opts = existsSync(file) ? {} : { skip: 'play/ is not part of the server image' };
const html = (): string => readFileSync(file, 'utf8');

test('2048: Tab stays in the open box, both ways round', opts, () => {
  const code = /\/\*BOXKEYS\*\/([\s\S]*?)\/\*END BOXKEYS\*\//.exec(html())?.[1];
  assert.ok(code, 'the page keeps Tab');
  let key: (e: unknown) => void = () => {}, open = true;
  const doc: Record<string, unknown> = { activeElement: null, addEventListener: (_t: string, f: typeof key) => { key = f; } };
  const el = (name: string, more: object = {}) => ({ name, disabled: false, getClientRects: () => [1], focus() { doc.activeElement = this; }, ...more });
  const [a, gone, grey, b, behind] = [el('a'), el('gone', { getClientRects: () => [] }), el('grey', { disabled: true }), el('b'), el('behind')];
  doc.querySelector = () => (open ? { querySelectorAll: () => [a, gone, grey, b] } : null);
  new Function('document', code)(doc);
  const tab = (at: unknown, shiftKey = false, k = 'Tab'): string => {
    doc.activeElement = at; let kept = false; key({ key: k, shiftKey, preventDefault: () => { kept = true; } });
    return kept ? (doc.activeElement as { name: string }).name : 'the browser\'s next';
  };
  assert.equal(tab(b), 'a'); assert.equal(tab(a, true), 'b'); assert.equal(tab(behind), 'a'); assert.equal(tab(behind, true), 'b');
  assert.equal(tab(a), 'the browser\'s next'); assert.equal(tab(b, true), 'the browser\'s next'); assert.equal(tab(b, false, 'Enter'), 'the browser\'s next');
  open = false; assert.equal(tab(behind), 'the browser\'s next', 'no box is open');
});

test('2048: the characters\' page starts on the selected row, and a row says who it is', opts, () => {
  const h = html();
  assert.match(h, /if \(first && \(!document\.activeElement \|\| document\.activeElement === document\.body\)\) first\.focus\(/);
  assert.match(h, /t\.setAttribute\('aria-label', c\.name \+/);
  assert.match(h, /id="cd-note" role="status"/, 'what became of Delete is read out');
  assert.match(h, /const opener = document\.activeElement;/, 'and "no" goes back to where the player was');
  assert.doesNotMatch(h, /id="sv-file"[^>]*\bhidden\b/, 'Import a save can be reached with Tab');
});

test('2048: what the sign-in page says is read out, a refusal at once', () => {
  assert.match(readFileSync(new URL('../web/play.js', import.meta.url), 'utf8'), /el\.setAttribute\('role', kind === 'err' \? 'alert' : 'status'\)/);
});
