// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1839 (OT3-3016): the loading screen waits until the character stands where they left, 20 s at most. A connection lost in that
// time puts "Reconnecting" on the same screen, and the old wait took it down when its time was over, with the keys still held.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const file = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(file) ? {} : { skip: 'play/ is not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

/** The page's loading screen over a character who is placed at `placed` ms. */
function screen(placed: number) {
  let now = 0;
  const src = /window\.__omwLoading = (\(function\(\)\{[\s\S]*?\n \}\)\(\));/.exec(readFileSync(file, 'utf8'))![1]!;
  const later: { at: number; f: () => void }[] = [], asked: number[] = [];
  const node = () => ({ textContent: '', style: { display: '', setProperty() {} }, classList: { add() {}, remove() {}, contains: () => false } });
  const els: Record<string, Any> = {};
  for (const id of ['loading', 'ld-title', 'ld-status', 'ld-fill', 'ld-detail']) els[id] = node();
  const window: Any = { omw: { state: {} }, __omwBoot: {}, __omwAwaitRestore: () => { asked.push(now); return now < placed; } };
  const ld = new Function('window', 'document', 'append', 'setInterval', 'setTimeout', 'Date', `function omwWaits() {} return ${src};`)(
    window, { getElementById: (id: string) => els[id] }, () => {}, () => 0,
    (f: () => void, ms: number) => { later.push({ at: now + ms, f }); return 0; }, { now: () => now });
  const pass = (ms: number) => { for (const end = now + ms; now < end;) { now += 10; for (const l of later.filter((x) => x.at <= now)) { later.splice(later.indexOf(l), 1); l.f(); } } };
  return { ld, pass, asked, label: () => els['ld-status'].textContent as string };
}

test('1839: "Reconnecting" stays up until the connection is back, whatever waited before it', opts, () => {
  const s = screen(20_000);
  s.ld.done(); s.pass(5_000);
  s.ld.show('Reconnecting', 'Putting you back in the world…'); s.pass(40_000);
  assert.deepEqual([s.ld.up(), s.label()], [true, 'Reconnecting']);
  s.ld.hide();
  assert.equal(s.ld.up(), false, 'and goes when its owner says so');
});

test('1839: back before the character is placed: the screen stays until they are, and goes then', opts, () => {
  const s = screen(12_000);
  s.ld.done(); s.pass(5_000);
  s.ld.show('Reconnecting', ''); s.pass(2_000); s.ld.hide();
  s.pass(4_000);
  assert.equal(s.ld.up(), true, 'not over the wrong place');
  s.pass(1_500);
  assert.equal(s.ld.up(), false);
});

test('1839: the page goes on asking whether the character is placed: the answer lifts the pause', opts, () => {
  const s = screen(12_000);
  s.ld.done(); s.pass(5_000);
  s.ld.show('Reconnecting', ''); s.pass(10_000);
  assert.ok(s.asked.at(-1)! >= 12_000, `last asked at ${s.asked.at(-1)} ms`);
});

test('1839: a start where nothing goes wrong is as before', opts, () => {
  const s = screen(3_000);
  s.ld.done(); s.pass(2_900);
  assert.equal(s.ld.up(), true);
  s.pass(400);
  assert.equal(s.ld.up(), false);
});
