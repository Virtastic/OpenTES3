// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1398: what a run prints when a client's view is not a number (wasm-build/mp-scenarios/_viewwatch.mjs):
// the lines before the first bad one, and the camera until the page fell silent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const MOD = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios', '_viewwatch.mjs');
const opts = { skip: existsSync(MOD) ? false : 'no wasm-build/ beside server/' };
type Client = { name: string; eval: () => Promise<string>; logTail: (n: number) => string };
type Mod = { watchViews: (c: Client[], ctx: { sleep: (ms: number) => Promise<void>; log: (l: string) => void }, ms?: number) => { stop: () => Promise<void> };
  thin: (r: number[], n: number, every: number) => number[] };
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

test('finding 1398: a flood is told from the line before it, a sound view in one line', opts, async () => {
  const { watchViews } = await import(MOD) as Mod;
  const said: string[] = [];
  const flood = [...Array.from({ length: 200 }, (_, i) => `line ${i}`), 'CullVisitor::apply(Geode&) detected NaN,', ...Array.from({ length: 5000 }, (_, i) => `nan ${i}`)];
  const client = (name: string, lines: string[]): Client => ({ name, eval: async () => '{"pose":"p"}', logTail: (n) => lines.slice(-n).join('\n') });
  const w = watchViews([client('ill', flood), client('well', ['a', 'b'])], { sleep, log: (l) => said.push(l) }, 5);
  await sleep(40);
  await w.stop();
  const all = said.join('\n');
  assert.match(all, /line 199\n>>> THE FIRST BAD LINE\nCullVisitor/);
  assert.ok(!all.includes('line 129\n') && all.includes('line 130\n') && !all.includes('nan 100\n'), 'not the whole run');
  assert.match(all, /ill NOT A NUMBER[^]*\{"pose":"p"\}/);
  assert.match(all, /view of well: every value a number/);
});

test('finding 1398: the last samples are all told, the older ones thinned', opts, async () => {
  const { thin } = await import(MOD) as Mod;
  assert.deepEqual(thin([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 3, 5), [0, 5, 7, 8, 9]);
});
