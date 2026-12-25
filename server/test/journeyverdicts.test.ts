// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The journeys' verdict lines (wasm-build/mp-scenarios/_verdicts.mjs): one failed check hides no other.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'wasm-build', 'mp-scenarios', '_verdicts.mjs');
const skip = existsSync(FILE) ? {} : { skip: 'wasm-build/ is not here' };
type V = {
  fail(n: number, m: string): void; ok(n: number, m?: string): void; skip(n: number, m: string): void;
  beat(n: number[], what: string, fn: () => unknown, o?: { ms?: number }): Promise<boolean>;
  need(what: string, fn: () => unknown): Promise<unknown>; play(fn: () => Promise<void>): Promise<void>;
};
async function make(claims: Record<number, string>) {
  const { verdicts } = await import(FILE) as { verdicts: (c: { log: (s: string) => void }, k: Record<number, string>) => V };
  const log: string[] = [];
  return { v: verdicts({ log: (s) => { log.push(s); } }, claims), said: () => log.filter((l) => l.startsWith('VERDICT ')) };
}

test('a failed check is one FAIL line and the journey goes on to judge the rest', skip, async () => {
  const { v, said } = await make({ 1: 'one', 2: 'two', 3: 'three' });
  await assert.rejects(v.play(async () => {
    assert.equal(await v.beat([1], 'first', () => { throw new Error('shut\nmore'); }), false);
    assert.equal(await v.beat([2, 3], 'second', () => {}), true);
  }), /VERDICT 1 FAIL: first: shut/);
  assert.deepEqual(said(), ['VERDICT 1 FAIL: first: shut', 'VERDICT 2 PASS: two', 'VERDICT 3 PASS: three']);
});

test('one failed check outweighs the good ones of the same finding', skip, async () => {
  const { v, said } = await make({ 1: 'one' });
  await assert.rejects(v.play(async () => { v.ok(1); v.fail(1, 'later'); v.ok(1); }));
  assert.deepEqual(said(), ['VERDICT 1 FAIL: later']);
});

test('what the journey never reached is NOT JUDGED, and that is no pass', skip, async () => {
  const { v, said } = await make({ 1: 'one', 2: 'two', 3: 'three' });
  await assert.rejects(v.play(async () => {
    v.ok(1);
    v.skip(2, 'he was dead first');
    await v.need('the door', () => { throw new Error('locked'); });
  }), /the journey ended early: the door: locked/);
  assert.deepEqual(said(), ['VERDICT 1 PASS SO FAR, the journey ended early (the door: locked): one', 'VERDICT 2 NOT JUDGED: he was dead first', 'VERDICT 3 NOT JUDGED: the journey ended first (the door: locked)']);
});

test('a need() the scenario catches itself does not cut the journey short', skip, async () => {
  const { v, said } = await make({ 1: 'one', 2: 'two' });
  await assert.rejects(v.play(async () => {
    await v.need('the first part', () => { throw new Error('no'); }).catch((e) => v.skip(1, String(e.message)));
    v.ok(2);
  }));
  assert.deepEqual(said(), ['VERDICT 1 NOT JUDGED: no', 'VERDICT 2 PASS: two']);
});

test('a check that hangs is given up; all good is a pass; an unknown number is a mistake', skip, async () => {
  const a = await make({ 1: 'one' });
  await assert.rejects(a.v.play(async () => { await a.v.beat([1], 'slow', () => new Promise(() => {}), { ms: 20 }); }), /not done in 0 s/);
  const b = await make({ 1: 'one' });
  await b.v.play(async () => { await b.v.beat([1], 'x', () => {}); });
  assert.deepEqual(b.said(), ['VERDICT 1 PASS: one']);
  const c = await make({ 1: 'one' });
  await assert.rejects(c.v.play(async () => { c.v.ok(9); }), /finding 9 is not in this journey/);
});
