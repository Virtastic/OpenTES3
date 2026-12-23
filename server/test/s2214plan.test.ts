// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2214 presses the page's own windows by keyboard in the running game: one verdict line per finding, and every element and text it
// asks the page for is one the page has (a renamed id would read as a fault of the game after six minutes of GPU time).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCEN_DIR } from './esmfacts';

const NAME = 's2214-page-windows-by-keyboard.mjs', FILE = join(SCEN_DIR, NAME), PLAY = join(SCEN_DIR, '..', '..', 'play');
const skip = !existsSync(FILE) || !existsSync(join(PLAY, 'index.html'));

test('s2214: its findings, its screen and its row', { skip }, async () => {
  const m = await import(FILE), src = readFileSync(FILE, 'utf8');
  assert.deepEqual(Object.keys(m.CLAIMS), ['1940', '1941', '1942', '1943']);
  assert.deepEqual(m.SCREEN, { width: 911, height: 422, dpr: 1.5 }); // 1366x768 at 150 %, less the browser's bars
  for (const n of Object.keys(m.CLAIMS)) assert.match(src, new RegExp(`v\\.beat\\(\\[${n}\\]`), `${n} is judged`);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2214 | ${NAME} |`));
});

test('s2214: the page has every element and text it asks for', { skip }, () => {
  const src = readFileSync(FILE, 'utf8'), page = readFileSync(join(PLAY, 'index.html'), 'utf8');
  const ids = new Set([...src.matchAll(/#((?:omw|mp)-[a-z-]+)|(?:getElementById\('|has\('|\.id === ')((?:omw|mp)-[a-z-]+)/g)].map((x) => x[1] ?? x[2]!));
  assert.ok(ids.size >= 9, [...ids].join(' '));
  for (const id of ids) assert.ok(page.includes(`id="${id}"`) || page.includes(`.id = '${id}'`), `#${id} is not in the page`);
  const l10n = readFileSync(join(PLAY, 'l10n.js'), 'utf8');
  for (const [, key] of src.matchAll(/OMW_L10N\.t\('([^']+)'\)/g)) assert.ok(l10n.includes(`"${key}"`), key);
  assert.match(page, /\['settings',pageT\('page\.social\.settings'\)/, 'the section it opens by keyboard');
  assert.match(page, /setAttribute\('data-t', t\[0\]\)/);
});
