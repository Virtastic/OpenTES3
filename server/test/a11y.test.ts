// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-145: accessibility of chat, social and the dialogs in play/index.html. Markup invariants
// are asserted on the source; the Tab trap is extracted and EXECUTED against a fake DOM.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

test('the three dialogs are role=dialog, modal and named', opts, () => {
  for (const [id, title] of [['omw-social', 'omw-social-title'], ['omw-ask', 'omw-ask-title'], ['omw-tour', 'omw-tour-title']]) {
    const tag = new RegExp(`<div id="${id}"[^>]*>`).exec(html)?.[0] ?? '';
    srcMatch(tag, /role="dialog"/, id);
    srcMatch(tag, /aria-modal="true"/, id);
    srcMatch(tag, new RegExp(`aria-labelledby="${title}"`), id);
    assert.ok(html.includes(`id="${title}"`), `${title} exists`);
  }
});

test('chat: the feed is a polite live log, stays readable when idle, inputs are labelled', opts, () => {
  srcMatch(html, /id="omw-feed" role="log" aria-live="polite"/);
  srcMatch(html, /#omw-chat \.feed\.idle \.ln\{ opacity:\.5;/);
  srcNoMatch(html, /#omw-chat \.feed\.idle \.ln\{ opacity:0;/);
  srcMatch(html, /id="omw-tx"[^>]*aria-label="Chat message"/);
  srcMatch(html, /id="omw-wto"[^>]*aria-label="Whisper to"/);
  srcMatch(html, /ai\.setAttribute\('aria-label',pageT\('page\.social\.add_ph'\)\)/); // OT3-944: a page.* code
});

test('tabs are buttons with role=tab in a tablist (chat and social)', opts, () => {
  srcMatch(html, /id="omw-chans" role="tablist"/);
  srcMatch(html, /'<button type="button" role="tab" aria-selected=/);
  srcMatch(html, /id="omw-nav" role="tablist"/);
  srcMatch(html, /el\('button','nv'/);
  srcMatch(html, /d\.setAttribute\('role','tab'\); d\.setAttribute\('aria-selected'/);
  srcNoMatch(html, /'<span class="chan'/);
  srcNoMatch(html, /el\('div','nv'/);
});

test('reduced motion is honoured for chat, social and the dialogs, not only loading', opts, () => {
  srcMatch(html, /@media \(prefers-reduced-motion: reduce\)\{\s*#omw-chat \*, #omw-social \*, #omw-ask \*, #omw-tour \*/);
});

test('Tab is trapped in the top-most open dialog', opts, () => {
  const m = /\/\*A11YDIALOG\*\/([\s\S]*?)\/\*END A11YDIALOG\*\//.exec(html);
  assert.ok(m);
  type N = { id: string; disabled?: boolean; offsetParent: object | null; focus(): void; getAttribute(k: string): string | null };
  const mkNode = (id: string): N => ({ id, offsetParent: {}, focus() { active = this; }, getAttribute: () => null });
  let active: N | undefined;
  const a = mkNode('a'), b = mkNode('b'), c = mkNode('c');
  const dialog = (nodes: N[]) => ({ classList: { contains: (k: string) => k === 'show' }, querySelectorAll: () => nodes,
    contains: (n: N | undefined) => n !== undefined && nodes.includes(n) });
  const social = dialog([a, b, c]);
  const fakeDoc = {
    getElementById: (id: string) => (id === 'omw-social' ? social : null),
    get activeElement() { return active; }, body: {}, contains: () => true,
  };
  const { trapTab, visibleDialog } = new Function('document', 'setTimeout', `${m[1]}; return { trapTab, visibleDialog };`)(fakeDoc, () => 0) as {
    trapTab(e: object, d: object): void; visibleDialog(): unknown;
  };
  assert.equal(visibleDialog(), social, 'finds the open dialog');
  const ev = (shiftKey: boolean) => { const e = { shiftKey, prevented: false, preventDefault() { e.prevented = true; } }; return e; };
  active = c; let e = ev(false); trapTab(e, social); assert.ok(e.prevented); assert.equal(active, a, 'Tab from the last wraps to the first');
  active = a; e = ev(true); trapTab(e, social); assert.ok(e.prevented); assert.equal(active, c, 'Shift+Tab from the first wraps to the last');
  active = b; e = ev(false); trapTab(e, social); assert.equal(e.prevented, false, 'the middle is left to the browser');
  active = undefined; e = ev(false); trapTab(e, social); assert.equal(active, a, 'focus outside the dialog is pulled in');
  srcMatch(html, /if \(e\.key === 'Tab'\)\{\s*var dlg = visibleDialog\(\);\s*if \(dlg\)\{ trapTab\(e, dlg\); e\.stopImmediatePropagation\(\)/);
});

test('dialogs take focus on open and give it back on close', opts, () => {
  srcMatch(html, /premintTicket\(\); focusDialog\(sEl\)/);
  srcMatch(html, /uiHold\(false\); releaseDialogFocus\(\); \}/);
  assert.equal((html.match(/focusDialog\(tourEl\)/g) ?? []).length, 2, 'tour and notice');
  srcMatch(html, /bd\.classList\.add\('show'\); focusDialog\(bd\)/);
});
