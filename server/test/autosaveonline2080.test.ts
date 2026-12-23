// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2080: "Autosave when resting" could be switched on online, was remembered, and every Rest then said that saving
// is disabled in multiplayer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pageFn } from './pagecut';

const ROOT = join(import.meta.dirname, '..', '..');
const file = join(ROOT, 'play', 'index.html');
const wait = join(ROOT, 'openmw', 'apps', 'openmw', 'mwgui', 'waitdialog.cpp');
const page = { skip: existsSync(file) ? false : 'play/ is not part of the server image' };
const eng = { skip: existsSync(wait) ? false : 'openmw/ is not part of the server image' };
const html = page.skip ? '' : readFileSync(file, 'utf8');

test('finding 2080: the wait dialog asks for no autosave online', eng, () => {
  const src = readFileSync(wait, 'utf8');
  const at = src.indexOf('void WaitDialog::startWaiting('), body = src.slice(at, src.indexOf('quickSave("Autosave")', at));
  assert.match(body, /if \(Settings::saves\(\)\.mAutosave && !MWMP::isClient\(\)\)\s*MWBase::[^;]*$/);
});

test('finding 2080: an online start drops the saved choice and nothing else', page, () => {
  const src = pageFn(html, 'omwNoAutosave');
  assert.ok(src, 'omwNoAutosave is defined');
  const f = new Function(src + '; return omwNoAutosave;')() as (t: string) => string;
  assert.equal(f('[Saves]\nautosave = true\nmax quicksaves = 3\n[Mod]\nautosave = true\n'), '[Saves]\nmax quicksaves = 3\n[Mod]\nautosave = true\n');
  assert.equal(f('[Camera]\nfield of view = 70\n'), '[Camera]\nfield of view = 70\n');
});

test('finding 2080: online only; single player keeps the choice', page, () => {
  const at = html.indexOf('function __mountUserStore(){'), use = html.indexOf('omwNoAutosave(tS)', at);
  assert.ok(use > at, 'used where the store is mounted');
  assert.match(html.slice(html.lastIndexOf('try {', use), use), /if \(ENV\.OPENMW_MP_URL && /);
});
