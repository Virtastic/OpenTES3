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

test('finding 1398: in the page the first bad line is told with its stack, once for each, and the flood is cut off', opts, async () => {
  const { tapConsole, named } = await import(MOD) as unknown as { tapConsole: (w: object, c: object) => string; named: (t: string, n?: Map<number, string>) => string };
  const out: string[] = [], con = { log: (l: string) => out.push(l), warn: (l: string) => out.push(l) };
  const win = { omw: { state: { pose: '{"x":1}' } } };
  assert.equal(tapConsole(win, con), 'tapped');
  assert.equal(tapConsole(win, con), 'already', 'a second tap would tell everything twice');
  con.log('[1:00 W] matrix={ before anything is wrong');
  const object = (): void => { for (const l of ['[1:00 W] CullVisitor::apply(Geode&) detected NaN,', '[1:00 W]     depth=-nan, center=(1 2 3),', '[1:00 W] -nan nan', '[1:00 W] }']) con.log(l); };
  for (let i = 0; i < 1000; i++) object();
  win.omw.state.pose = '{"x":2}';
  object();
  con.warn('[1:01 I] an ordinary line');
  const told = out.filter((l) => l.includes('[viewwatch]'));
  assert.ok(told.length <= 3 && /stack 1 .*pose \{"x":1\}/.test(told[0]!), String(told.length));
  assert.ok(told.some((l) => l.includes('{"x":2}')), 'and the pose when it changes');
  assert.ok(out.length < 320, `the flood is cut off (${out.length})`);
  assert.equal(out.at(-1), '[1:01 I] an ordinary line');
  assert.equal(out[0], '[1:00 W] matrix={ before anything is wrong');
  const names = new Map([[7, 'osgUtil::CullVisitor::apply(osg::Camera&)']]);
  assert.equal(named('    at http://127.0.0.1:8910/openmw.wasm:wasm-function[7]:0x16', names), '    at osgUtil::CullVisitor::apply(osg::Camera&) [7]');
  assert.equal(named('    at openmw.wasm.x (http://h/openmw.wasm:wasm-function[9]:0x16)'), '    at openmw.wasm.x (http://h/openmw.wasm:wasm-function[9]:0x16)');
});
