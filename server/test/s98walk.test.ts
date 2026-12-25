// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2566: s98's walk (S98_WALK) is red when the browser goes silent or draws nothing, and does not pass when nobody walked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const S98 = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios', 's98-joindiag.mjs');
const skip = existsSync(S98) ? false : 'wasm-build/ is not in this build context';
const at = (s: number, frames: number, x: number) => ({ s, frames, x, y: 0 });

test('s98 with a walk: silence, a frozen picture and a character that stands still are each told apart from a walk', { skip }, async () => {
  const { walkProblems } = await import(pathToFileURL(S98).href);
  assert.deepEqual(walkProblems([at(0, 10, 0), at(4, 90, 600), at(8, 170, 600)]), [], 'walked, then stood at a wall');
  assert.deepEqual(walkProblems([at(0, 10, 0), { s: 4, silent: true }]), ['the browser stopped answering 4 s after the key went down']);
  assert.match(walkProblems([at(0, 10, 0), at(4, 90, 600), at(8, 90, 600)])[0], /no new frame between 4 and 8 s/);
  assert.match(walkProblems([at(0, 10, 0), at(4, 90, 3), at(8, 170, 3)])[0], /NOT JUDGED/);
});

// 2026-12-24: the walk key was up at the same moment as the last look of the loop, the look after it saw the same frame, and a clean walk of 2,560 frames was red.
test('s98 with a walk, on a clock of its own: a clean walk passes to its last look, a picture that freezes near the end does not', { skip }, async (t) => {
  const { walk } = await import(pathToFileURL(S98).href);
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const play = async (freezeAt: number) => {
    const start = Date.now(), log: string[] = [];
    const sec = () => (Date.now() - start) / 1000;
    const ctx = { sleep: async (ms: number) => { if (ms !== 20_000) t.mock.timers.setTime(Date.now() + ms); else await new Promise(() => {}); }, log: (l: string) => log.push(l) };
    const c = {
      waitFor: async () => {}, keyHold: async () => {},
      eval: async (js: string) => (js.includes('requestAnimationFrame') ? 1 : JSON.stringify([Math.floor(Math.min(sec(), freezeAt) * 40), { x: sec() * 100, y: 0 }])),
    };
    await walk(ctx, c, 60);
    return log;
  };
  assert.match((await play(1e9)).at(-1)!, /^PASS/);
  await assert.rejects(play(68), /no new frame between 60 and 64 s/, 'frozen just before the key goes up (8 s wait + 60 s)');
  await assert.rejects(play(30), /no new frame/);
});
