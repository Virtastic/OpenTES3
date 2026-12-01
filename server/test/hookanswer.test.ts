// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-885: s722 asked B's engine activate:bk_bmtrial_unique, slept 3 s and looked for the miss.
// Since OT3-878 the hook says the miss only after its own 3 s retry, so on fb598a53 the look came
// a moment early (console empty) and blamed rignoteScript's per-character hide, which had held.
// wasm-build/mp-scenarios/_hookanswer.mjs waits for the command's own answer instead.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(process.cwd(), '..');
const LIB = join(ROOT, 'wasm-build', 'mp-scenarios', '_hookanswer.mjs');
const skip = existsSync(LIB) ? false : 'wasm-build/ is not in this build context';

type Answer = { ran: string | null; missed: boolean };
interface Lib {
  HOOK_ANSWER_MS: number;
  activateAnswerIn: (lines: string[], rec: string) => Answer | null;
  activateAnswer: (ctx: { sleep: (ms: number) => Promise<void> }, c: FakeClient, rec: string, ms?: number) => Promise<Answer>;
}
const load = async () => await import(pathToFileURL(LIB).href) as Lib;

interface FakeClient { name: string; logMatches: (re: RegExp) => string[]; cmd: (s: string) => Promise<void> }
const MISS = '[19:03:16.390 I] Global[scripts/mp/global.lua]:\t[mp] mpTestActivate: no ref of bk_bmtrial_unique';
const HIT = '[19:03:16.390 I] Global[scripts/mp/global.lua]:\t[mp] mpTestActivate: bk_bmtrial_unique id=0x3002d1b';

/** A client whose hook answers `answer` after `afterSleeps` of the waiter's sleeps (the 3 s retry). */
function fake(answer: string | null, afterSleeps: number, earlier: string[] = []) {
  const logs = [...earlier];
  let sent = false, sleeps = 0;
  const c: FakeClient = {
    name: 'tw-b',
    logMatches: (re) => logs.filter((l) => re.test(l)),
    cmd: async (s) => { assert.equal(s, 'activate:bk_bmtrial_unique'); sent = true; },
  };
  const ctx = {
    sleep: async (_ms: number) => {
      assert.ok(sent, 'the waiter slept before sending the command');
      sleeps++;
      if (answer && sleeps === afterSleeps) logs.push(answer);
      await new Promise((r) => setTimeout(r, 1));
    },
  };
  return { c, ctx, sleeps: () => sleeps };
}

test('OT3-885: a miss said after the hook\'s 3 s retry is still read as the miss (fb598a53 s722)', { skip }, async () => {
  const { activateAnswer } = await load();
  const f = fake(MISS, 13); // 13 x 250 ms: past the old fixed 3 s sleep
  const got = await activateAnswer(f.ctx, f.c, 'bk_bmtrial_unique');
  assert.deepEqual(got, { ran: null, missed: true });
  assert.equal(f.sleeps(), 13);
});

test('OT3-885: an enabled letter found is reported with its line, not as a miss', { skip }, async () => {
  const { activateAnswer } = await load();
  const f = fake(HIT, 2);
  const got = await activateAnswer(f.ctx, f.c, 'bk_bmtrial_unique');
  assert.equal(got.missed, false);
  assert.equal(got.ran, HIT);
});

test('OT3-885: an answer to an earlier activate: of the same record does not count', { skip }, async () => {
  const { activateAnswer } = await load();
  const f = fake(HIT, 4, [MISS]); // the earlier command missed; this one finds the letter
  const got = await activateAnswer(f.ctx, f.c, 'bk_bmtrial_unique');
  assert.equal(got.missed, false, 'the stale miss of an earlier command was taken as this answer');
});

test('OT3-885: no answer at all fails loudly instead of passing as a miss', { skip }, async () => {
  const { activateAnswer } = await load();
  const f = fake(null, 0);
  await assert.rejects(activateAnswer(f.ctx, f.c, 'bk_bmtrial_unique', 50), /drew no answer from the hook/);
});

test('OT3-885: the record id must match whole (no other record\'s answer)', { skip }, async () => {
  const { activateAnswerIn } = await load();
  assert.equal(activateAnswerIn(['[mp] mpTestActivate: no ref of bk_bmtrial_unique_2'], 'bk_bmtrial_unique'), null);
  assert.equal(activateAnswerIn(['[mp] mpTestActivate: bk_bmtrial_unique_2 id=0x1'], 'bk_bmtrial_unique'), null);
});

const GLOBAL = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'global.lua');
test('OT3-885: the wait outlasts the activate: hook\'s retry window in global.lua', { skip: skip || (existsSync(GLOBAL) ? false : 'openmw/ is not in this build context') }, async () => {
  const { HOOK_ANSWER_MS } = await load();
  const src = readFileSync(GLOBAL, 'utf8');
  const at = src.indexOf('mpTestActivate = function');
  assert.ok(at >= 0, 'mpTestActivate is gone from global.lua');
  const m = /end,\s*(\d+(?:\.\d+)?)\)/.exec(src.slice(at, at + 1500));
  assert.ok(m, 'mpTestActivate no longer goes through retry.again(fn, seconds)');
  const seconds = Number(m[1]);
  assert.ok(HOOK_ANSWER_MS >= seconds * 1000 * 3, `HOOK_ANSWER_MS ${HOOK_ANSWER_MS} leaves too little over the hook's ${seconds} s retry`);
});
