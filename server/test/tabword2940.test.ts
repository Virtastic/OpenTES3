// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2940: the server holds back every movement for a hidden tab. A player who died in the background and came back during the
// wait was never told "shown" (the engine's __omwRunning is 0 while one is dead): from then on everybody near stood still on their
// page, and what struck them stood somewhere else. Runs the page's own block.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const PAGE = join(process.cwd(), '..', 'play', 'index.html');
const skip = existsSync(PAGE) ? false : 'play/ is not in this build context';

function page(mp = true) {
  const html = readFileSync(PAGE, 'utf8');
  // The block's own marks; without them, what stood there before (so the test shows the fault on the old page).
  let a = html.indexOf('/*TABWORD*/'), b = html.indexOf('/*END TABWORD*/');
  if (a < 0) { a = html.indexOf("document.addEventListener('visibilitychange', function(){\n   if (document.visibilityState === 'hidden' && window.__omwSync)"); b = html.indexOf("window.addEventListener('pagehide'", a); }
  assert.ok(a > 0 && b > a, 'the page never tells the server of a hidden tab');
  const said: string[] = [], edges: Array<() => void> = [], steps: Array<() => void> = [];
  const Module: Record<string, unknown> = {};
  const document = { hidden: false, get visibilityState() { return this.hidden ? 'hidden' : 'visible'; }, addEventListener: (_: string, f: () => void) => { edges.push(f); } };
  const window = { Module, __omwMPEnabled: mp, omw: { send: (s: string) => { said.push(s); } } };
  vm.runInNewContext(html.slice(a, b), { window, Module, document, setInterval: (f: () => void) => { steps.push(f); } });
  return { said, Module, step: () => { for (const f of steps) f(); }, hide: (on: boolean) => { document.hidden = on; for (const f of edges) f(); } };
}

test('finding 2940: who dies in a hidden tab and comes back during the wait is told to be back', { skip }, () => {
  const p = page();
  p.Module.__omwRunning = 1;
  p.hide(true);
  p.Module.__omwRunning = 0; // dead
  p.hide(false);
  assert.deepEqual(p.said, ['vis:hidden', 'vis:shown']);
  p.hide(true); // away again while dead, and up again meanwhile
  p.Module.__omwRunning = 1;
  p.hide(false);
  assert.deepEqual(p.said, ['vis:hidden', 'vis:shown', 'vis:hidden', 'vis:shown']);
});

test('finding 2940: a tab hidden before the engine drew is told once it has, and each word is said once', { skip }, () => {
  const p = page();
  p.hide(true);
  assert.deepEqual(p.said, [], 'no engine is there to hear it');
  p.Module.__omwRunning = 0;
  p.step(); p.step();
  assert.deepEqual(p.said, ['vis:hidden']);
  p.hide(false); p.step();
  assert.deepEqual(p.said, ['vis:hidden', 'vis:shown']);
});

test('finding 2940: nothing is said in single player, nor to an engine that was stopped', { skip }, () => {
  const alone = page(false);
  alone.Module.__omwRunning = 1;
  alone.hide(true); alone.step();
  assert.deepEqual(alone.said, []);
  const p = page();
  p.Module.__omwRunning = false;
  p.hide(true); p.step();
  assert.deepEqual(p.said, []);
});
