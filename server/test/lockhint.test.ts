// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-159: the first Esc in play goes to the browser (it releases the pointer lock). The page
// says so and leaves the next Esc to the engine (the game menu). Executes omwLockHint.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

type S = { everLocked?: boolean; locked?: boolean; uiHold?: boolean; focused?: boolean; fatal?: boolean; uiMode?: string };
function hint(): (s: S) => boolean {
  const m = /\/\*LOCKHINT\*\/([\s\S]*?)\/\*END LOCKHINT\*\//.exec(html);
  assert.ok(m, 'block present');
  return new Function(`${m[1]}; return omwLockHint;`)() as (s: S) => boolean;
}
const base: S = { everLocked: true, locked: false, uiHold: false, focused: true, fatal: false, uiMode: 'none' };

test('lock hint: shown when the mouse is released in the world, nowhere else', opts, () => {
  const h = hint();
  assert.equal(h(base), true, 'Esc released the lock in the world');
  assert.equal(h({ ...base, locked: true }), false, 'still captured');
  assert.equal(h({ ...base, everLocked: false }), false, 'never captured yet (menus, first click)');
  assert.equal(h({ ...base, uiMode: 'Inventory' }), false, 'an engine window freed the cursor on purpose');
  assert.equal(h({ ...base, uiMode: 'MainMenu' }), false, 'the game menu is already open');
  assert.equal(h({ ...base, uiMode: '' }), false, 'no mirror (nothing known): say nothing');
  assert.equal(h({ ...base, uiHold: true }), false, 'chat / Social has the cursor');
  assert.equal(h({ ...base, focused: false }), false, 'alt-tabbed away');
  assert.equal(h({ ...base, fatal: true }), false, 'behind a fatal');
});

test('lock hint: announced, says what to do, and Esc is left to the engine', opts, () => {
  assert.match(html, /hint\.setAttribute\('role', 'status'\)/);
  assert.match(html, /Click the game to continue, or press Esc for the menu\./);
  assert.match(html, /kb\.lock\(\['Escape'\]\)/, 'keyboard lock in fullscreen, progressive');
  // The world key handler acts on Esc only for a page overlay, and returns otherwise.
  const m = /if \(e\.key === 'Escape'\)\{\n([\s\S]*?)\n\s*return;\n\s*\}/.exec(html);
  assert.ok(m, 'Esc branch found');
  for (const line of m[1]!.split('\n')) assert.match(line, /tourEl|chatOpen|socialOpen/, 'only for a page overlay: ' + line.trim());
});
