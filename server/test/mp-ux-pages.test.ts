// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// STATIC CHECKS ON THE TWO PAGES for the MP UX rows that live in page JS (#88, #89). The
// pages are not driven headlessly here (pagescope.test.ts proves they resolve); these pin
// the wiring so the fix cannot be edited away in silence.
import { STRINGS } from '../src/l10n';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PLAY = join(import.meta.dirname, '..', '..', 'play');
// The tier2 image carries no play/ (authticket/play-front-door skip the same way).
const pages = existsSync(join(PLAY, 'index.html')) && existsSync(join(PLAY, 'launcher.html'));
const opts = pages ? {} : { skip: 'play/ pages are not part of the server image' };
const index = pages ? readFileSync(join(PLAY, 'index.html'), 'utf8') : '';

test('#88: BAD_CONTENT reloads once automatically, then shows the remedy and a Reload button', opts, () => {
  // OT3-721: the sentences are message codes in the string table (l10n.js).
  assert.ok(index.includes("BAD_CONTENT_REMEDY = T('page.mperr.bad_content_remedy')"), 'no remedy sentence');
  srcMatch(STRINGS.en['page.mperr.bad_content_remedy'] ?? '', /^The world’s mod list changed since this page loaded/);
  // The auto-reload is guarded by sessionStorage and cleared once a join succeeds.
  assert.ok(index.includes("sessionStorage.getItem(BAD_CONTENT_RELOADED) === '1'"), 'no loop guard');
  assert.ok(index.includes("sessionStorage.setItem(BAD_CONTENT_RELOADED, '1')"), 'guard never set');
  assert.ok(index.includes("if (s === 'Joined') { try { sessionStorage.removeItem(BAD_CONTENT_RELOADED); }"), 'guard never cleared');
  // The modal path passes the remedy and asks for the Reload button.
  assert.ok(index.includes("mpErrorModal(T('page.mperr.cant_join'), msg + ' ' + BAD_CONTENT_REMEDY, { reload: true })"));
  assert.ok(index.includes("rl.textContent = T('page.mperr.reload');"), 'no Reload button');
  // The auto-reload path never reaches the modal.
  const auto = index.indexOf("console.log('[mp] BAD_CONTENT — reloading once");
  assert.ok(auto > 0);
  assert.ok(index.slice(auto, auto + 400).includes('location.reload();'));
});

