// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2408 (OT3-3547) without a browser: what the page's tap sees and does, when a try hit the moment, what is wrong with a number, and that nothing else in the game touches the four numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, code, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { srcMatch } from './srcassert';

interface Try { cut: number; said: number; told: number | null; path: string; holds: boolean }
interface Tap { mute: boolean; out: { name: string; lost: boolean }[]; sync: { has: string[] }[]; cutOn: string | null; say: string | null; said: number | null }
interface Scen { BEAT: string; STORY: string; HELD: string; FRESH: string; LOOK_MS: number; MID_MS: number;
  storyTap(w: object, names: string[]): number; judgeTry(t: Try): string; wrongWith(name: string, s: { want: number; record?: number; later?: number }): string | null }
const file = scenarioFile('s2408'), gone = skipWithout(file);
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2408: the parts, and the second between two looks', { skip: gone }, async () => {
  await checkParts('s2408');
  const m = await load(), lua = join(ROOT, 'openmw/files/data/scripts/mp/shared.lua');
  assert.ok(m.MID_MS > m.LOOK_MS && m.MID_MS < 2 * m.LOOK_MS);
  if (existsSync(lua)) srcMatch(readFileSync(lua, 'utf8'), new RegExp(`diffs = \\{ ${m.LOOK_MS / 1000}, `));
});

test('s2408: when a try hit the moment', { skip: gone }, async () => {
  const { judgeTry: j } = await load(), at: Try = { cut: 1_000, said: 1_600, told: 2_010, path: 'resume', holds: true };
  assert.equal(j(at), 'kept');
  assert.equal(j({ ...at, told: null }), 'lost', 'the build without the mend');
  for (const miss of [{ told: 3_010 }, { cut: NaN }, { said: NaN, told: null }, { path: 'token', told: null }, { holds: false, told: null }]) assert.ok(!['kept', 'lost'].includes(j({ ...at, ...miss })), JSON.stringify(miss));
});

test('s2408: what is wrong with a number', { skip: gone }, async () => {
  const { wrongWith: w } = await load();
  assert.equal(w('x', { want: 6, record: 6, later: 6 }), null);
  assert.match(w('x', { want: 6, record: 5, later: 5 })!, /^x moved to 6: the server has 5; after the next dropped line the game has 5$/);
  assert.match(w('x', { want: 6 })!, /the server has nothing/);
});

test('s2408: the tap: the line is cut as the number goes out, the command comes three frames after the values, a dead line swallows', { skip: gone }, async () => {
  const { storyTap, BEAT, STORY, FRESH } = await load();
  const frame = (name: string, body: string) => { const b = Buffer.concat([Buffer.from([2, 0, 0, 0, 0, 0, name.length]), Buffer.from(name + body)]); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };
  const sent: unknown[] = [], cmds: string[] = [], frames: (() => void)[] = [];
  class Socket { hear: ((e: { data: unknown }) => void)[] = []; send(d: unknown) { sent.push(d); } addEventListener(_: string, f: (e: { data: unknown }) => void) { this.hear.push(f); } }
  const w = { WebSocket: Socket, WeakSet, performance: { now: () => 7 }, requestAnimationFrame: (f: () => void) => { frames.push(f); }, omw: { send: (t: string) => { cmds.push(t); } } } as { __s2408?: Tap } & Record<string, unknown>;
  storyTap(w, [BEAT, STORY, FRESH]); storyTap(w, [BEAT, STORY, FRESH]); // twice: once is kept
  const T = w.__s2408!, s = new Socket();
  T.cutOn = BEAT; T.say = 'gvar:x:2';
  s.send('hello');
  s.send(frame('GlobalVarUpdate', `..${STORY}..`));
  assert.deepEqual([T.out.map((o) => o.name), cmds, s.hear.length], [[STORY], [], 1]);
  s.send(frame('GlobalVarUpdate', `..${BEAT}..`));
  assert.deepEqual([cmds, T.cutOn, sent.length], [['netdrop'], null, 3]);
  s.hear[0]!({ data: 'text' });
  s.hear[0]!({ data: frame('JournalSync', STORY) });
  assert.equal(T.sync.length, 0);
  s.hear[0]!({ data: frame('GlobalVarSync', `..${STORY}..`) });
  assert.deepEqual([T.sync[0]!.has, T.say], [[STORY], null]);
  for (let i = 0; i < 3; i++) { assert.deepEqual([cmds.length, T.said], [1, null]); frames.shift()!(); }
  assert.deepEqual([cmds, T.said], [['netdrop', 'gvar:x:2'], 7]);
  T.mute = true;
  s.send(frame('GlobalVarUpdate', `..${FRESH}..`));
  assert.deepEqual([sent.length, T.out.at(-1)], [3, { at: 7, name: FRESH, lost: true }]);
});

test('s2408: retail: the numbers are there, and no script writes or reads them', { skip: gone || (MW && existsSync(join(MW, 'Tribunal.esm')) ? false : 'no retail Tribunal.esm') }, async () => {
  const m = await load(), { db, files } = await retail(), names = [m.BEAT, m.STORY, m.HELD, m.FRESH];
  const { readRecords, sub, zstr } = await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<{ type: string }>; sub: (r: unknown, n: string) => Buffer | undefined; zstr: (b?: Buffer) => string };
  const there = new Set<string>();
  for (const f of files) for (const r of readRecords(f)) if (r.type === 'GLOB') there.add(zstr(sub(r, 'NAME')).toLowerCase());
  assert.equal(new Set(names).size, 4);
  for (const n of names) {
    assert.ok(there.has(n), n);
    assert.deepEqual([...db.scripts].filter(([, t]) => new RegExp(`\\b${n}\\b`, 'i').test(code(t))).map(([id]) => id), [], `${n} is no script's`);
  }
});
