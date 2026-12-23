// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-159: the first Esc in play goes to the browser (it releases the pointer lock). The page
// says so and leaves the next Esc to the engine (the game menu). Executes omwLockHint.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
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
  srcMatch(html, /hint\.setAttribute\('role', 'status'\)/);
  srcMatch(html, /Click the game to continue, or press Esc for the menu\./);
  srcMatch(html, /kb\.lock\(\['Escape'\]\)/, 'keyboard lock in fullscreen, progressive');
  // The world key handler acts on Esc only for a page overlay, and returns otherwise.
  srcMatch(html, /if \(e\.key === 'Escape'\)\{\n\s*if \(closeTop\(\)\)\{ e\.preventDefault\(\); e\.stopPropagation\(\); \}\n\s*return;\n\s*\}/, 'Esc branch found');
  const m = /function closeTop\(\)\{\n([\s\S]*?)\n\s*return escTop;\n\s*\}/.exec(html);
  assert.ok(m, 'what it closes');
  // OT3-775: the overlay is picked by omwEscTop (the one opened last); each branch names one.
  for (const line of m[1]!.split('\n')) srcMatch(line, /tourEl|chatOpen|socialOpen|escTop === '(tour|chat|social)'/, 'only for a page overlay: ' + line.trim());
  srcMatch(html, /function omwEscTop\(stack, open\)\{[\s\S]*?return null;\n\s*\}/, 'no overlay open: Esc is not handled');
});

// OT3-594: the OT3-326 Escape forwarder pressed Escape for every lock the ENGINE gave back (SDL
// exits the lock through document.exitPointerLock when its mode changes; a loading screen never
// reaches the uiMode mirror), and the engine, back in play, opened the main menu (s172).
type F = { wasLocked: boolean; locked: boolean; uiRefs: number; focused: boolean; fatal: boolean; canSend: boolean;
  now: number; escSeenAt: number; uiReleasedAt: number; scriptExitAt: number; exitAsked?: boolean; uiMode: string };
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
  srcMatch(html, /document\.exitPointerLock = function\(\)\{ scriptExitAt = Date\.now\(\); if \(document\.pointerLockElement\) exitPending = true;/);
  const i = html.indexOf('/*END ESCFWD*/');
  const tail = html.slice(i, i + 3000);
  srcMatch(tail, /if \(wasLocked && escForwardNow\(locked, asked\)\)/, 'the change event asks the predicate');
  srcMatch(tail, /if \(!escForwardNow\(!!document\.pointerLockElement, asked\)\) return;/, 'and the 250 ms re-check asks it again');
});

// OT3-687: a loading screen gives the lock back at its start, but the main thread is busy with the
// cell load, so the release's event arrives seconds later, past the 1 s window, and the Escape
// opened the main menu on the dock right after the prison ship's hatch (s590).
test('esc forward: a release a script asked for while locked is never forwarded, however late its event', opts, () => {
  const f = fwd();
  assert.equal(f({ ...f0, scriptExitAt: NOW - 8000, exitAsked: true }), false, 'the loading screen\'s exit, event 8 s late');
  assert.equal(f({ ...f0, scriptExitAt: NOW - 8000, exitAsked: false }), true, 'the player\'s Esc after an old exit call');
});

test('esc forward: the pending exit is spent by the change event before the overlay re-exits', opts, () => {
  // Drive the page's own handler with a fake document: lock, a script exit, a late unlock.
  const i = html.indexOf('/*ESCFWD*/');
  const j = html.indexOf('// THE click fix.', i);
  assert.ok(i > 0 && j > i, 'block and its handler present');
  const src = html.slice(i, j);
  let handler: (() => void) | null = null;
  const sent: string[] = [];
  const timers: Array<() => void> = [];
  const doc: any = {
    pointerLockElement: null as unknown,
    exitPointerLock() { doc.pointerLockElement = null; },
    hasFocus: () => true,
    getElementById: () => null,
    addEventListener: (ev: string, fn: () => void) => { if (ev === 'pointerlockchange') handler = fn; },
  };
  const win: any = { addEventListener() {}, __omwSendKey: (t: string, k: string) => sent.push(t + ':' + k), omw: { state: { uiMode: 'none' } } };
  let clock = 1_000_000;
  const DateF = { now: () => clock };
  new Function('document', 'window', 'Date', 'setTimeout', `var uiRefs = 0;\n${src}`)(doc, win, DateF, (fn: () => void) => { timers.push(fn); });
  assert.ok(handler, 'handler registered');
  const change = () => { handler!(); };
  doc.pointerLockElement = {}; change();                   // locked
  doc.exitPointerLock();                                    // the loading screen's SDL exit (lock gone at once)
  clock += 8000; change();                                  // its event, 8 s later
  while (timers.length) timers.shift()!();
  assert.deepEqual(sent, [], 'no Escape for the engine\'s own release');
  doc.pointerLockElement = {}; change();                   // the player clicks back in
  doc.pointerLockElement = null; clock += 5000; change();  // and presses Esc (the browser's release: no call)
  while (timers.length) timers.shift()!();
  assert.deepEqual(sent, ['keydown:Escape', 'keyup:Escape'], 'the player\'s own Esc still reaches the game');
});
