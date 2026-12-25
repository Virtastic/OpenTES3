// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 607: the screen stays on while the game runs, as it does for a desktop game (SDL_VideoInit calls
// SDL_DisableScreenSaver; its emscripten backend has no such call). Runs the page's own block.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const PAGE = join(process.cwd(), '..', 'play', 'index.html');
const skip = existsSync(PAGE) ? false : 'play/ is not in this build context';

test('the screen is kept on while the game runs in a tab that shows', { skip }, async () => {
  const html = readFileSync(PAGE, 'utf8');
  const a = html.indexOf('/*WAKELOCK*/'), b = html.indexOf('/*END WAKELOCK*/');
  assert.ok(a > 0 && b > a, 'the page never asks the browser to keep the screen on');
  let refuse = false, asked = 0, held = 0, step = (): void => {};
  let gone = (): void => {}; // the browser takes a lock back by itself when the tab hides
  const navigator = { wakeLock: { request: async (type: string) => {
    assert.equal(type, 'screen'); asked++;
    if (refuse) throw new Error('NotAllowedError');
    held++;
    return { addEventListener: (_: string, f: () => void) => { gone = () => { held--; f(); }; }, release: async () => { gone(); } };
  } } };
  const Module: Record<string, unknown> = {}, document = { hidden: false };
  const boot = (nav: object): void => { vm.runInNewContext(html.slice(a, b), { window: { Module }, Module, document, navigator: nav, setInterval: (f: () => void) => { step = f; } }); };
  const tick = async (n = 1): Promise<void> => { for (let i = 0; i < n; i++) { step(); await new Promise((r) => { setImmediate(r); }); } };
  boot({}); // a browser without the API
  boot(navigator);
  await tick(3); assert.equal(asked, 0, 'not on the start page');
  Module.__omwRunning = true;
  await tick(5); assert.equal(held, 1); assert.equal(asked, 1, 'one lock, not one a tick');
  document.hidden = true; gone();
  await tick(3); assert.equal(asked, 1, 'a hidden tab does not ask');
  document.hidden = false;
  await tick(); assert.equal(held, 1, 'taken again when the tab shows');
  Module.__omwRunning = false;
  await tick(); assert.equal(held, 0, 'and given back when the game ends');
  Module.__omwRunning = true; refuse = true; asked = 0;
  await tick(60); assert.ok(asked > 1 && asked <= 10, `a refusal (low battery) is asked again now and then: ${asked} in 60 ticks`);
});
