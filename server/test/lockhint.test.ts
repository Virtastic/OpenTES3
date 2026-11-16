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

// OT3-594: the OT3-326 Escape forwarder pressed Escape for every lock the ENGINE gave back (SDL
// exits the lock through document.exitPointerLock when its mode changes; a loading screen never
// reaches the uiMode mirror), and the engine, back in play, opened the main menu (s172).
type F = { wasLocked: boolean; locked: boolean; uiRefs: number; focused: boolean; fatal: boolean; canSend: boolean;
  now: number; escSeenAt: number; uiReleasedAt: number; scriptExitAt: number; uiMode: string };
function fwd(): (s: F) => boolean {
  const m = /\/\*ESCFWD\*\/([\s\S]*?)\/\*END ESCFWD\*\//.exec(html);
  assert.ok(m, 'block present');
  return new Function(`${m[1]}; return omwEscForward;`)() as (s: F) => boolean;
}
const NOW = 100_000;
const f0: F = { wasLocked: true, locked: false, uiRefs: 0, focused: true, fatal: false, canSend: true,
  now: NOW, escSeenAt: 0, uiReleasedAt: 0, scriptExitAt: 0, uiMode: 'none' };

test('esc forward: only a release no script asked for presses Escape for the game', opts, () => {
  const f = fwd();
  assert.equal(f(f0), true, 'the browser took the Esc to release the lock: forwarded');
  assert.equal(f({ ...f0, scriptExitAt: NOW - 50 }), false, 'the engine released it (SDL exitPointerLock): not the player');
  assert.equal(f({ ...f0, scriptExitAt: NOW - 900 }), false, 'still inside the second after an exit call');
  assert.equal(f({ ...f0, scriptExitAt: NOW - 5000 }), true, 'an old exit call does not mask a later Esc');
  assert.equal(f({ ...f0, locked: true }), false, 'locked again');
  assert.equal(f({ ...f0, wasLocked: false }), false, 'never locked');
  assert.equal(f({ ...f0, escSeenAt: NOW - 100 }), false, 'the Esc reached the page itself');
  assert.equal(f({ ...f0, uiReleasedAt: NOW - 1000 }), false, 'a page overlay just closed');
  assert.equal(f({ ...f0, uiRefs: 1 }), false, 'a page overlay is up');
  assert.equal(f({ ...f0, uiMode: 'Loading' }), false, 'an engine mode is mirrored');
  assert.equal(f({ ...f0, focused: false }), false, 'alt-tabbed away');
  assert.equal(f({ ...f0, fatal: true }), false, 'behind a fatal');
  assert.equal(f({ ...f0, canSend: false }), false, 'no key sender');
});

test('esc forward: every exitPointerLock is stamped, and both checks use the predicate', opts, () => {
  assert.match(html, /document\.exitPointerLock = function\(\)\{ scriptExitAt = Date\.now\(\);/);
  const i = html.indexOf('/*END ESCFWD*/');
  const tail = html.slice(i, i + 3000);
  assert.match(tail, /if \(wasLocked && escForwardNow\(locked\)\)/, 'the change event asks the predicate');
  assert.match(tail, /if \(!escForwardNow\(!!document\.pointerLockElement\)\) return;/, 'and the 250 ms re-check asks it again');
});
