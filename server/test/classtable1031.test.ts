// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 1031 to 1033: what the script classes cost the server for each player. 1031: the class table (30 KB)
// was built and encoded anew at every join. 1032: every value a page files of a script counted all the character has filed.
// 1033: a timer in a script had the whole character written to disk every 1.5 s.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Quests } from '../src/core/quests';
import type { ScriptClassLists } from '../src/core/content-table';
import { eventPayload, fanoutStats } from '../src/proto/fanout';
import type { JsLike } from '../src/proto/lser';
import type { Player } from '../src/core/players';

type Ctx = ConstructorParameters<typeof Quests>[0];
const joiner = (out: Buffer[]): Player => ({ peer: { sendEvent: (name: string, body: JsLike) => out.push(Buffer.from(eventPayload(name, body))) } }) as unknown as Player;

test('1031: 256 joins encode the class table and the list of far writes once', () => {
  const lists = (n: number): ScriptClassLists => ({ world: Array.from({ length: n }, (_, i) => `w${i}`), client: Array.from({ length: 900 }, (_, i) => `c${i}`), both: ['main'], worldOnActivate: ['w1'] });
  let table = lists(100);
  const rows = [{ from: 'script:a', cellKey: '1,1', refKey: 'c:1:1', vars: ['x', 'y'] }];
  const ctx = { scriptClasses: () => table, memberWriteList: () => rows } as unknown as Ctx;
  const q = new Quests(ctx);
  const first: Buffer[] = [], rest: Buffer[] = [];
  q.sendScriptClasses(joiner(first)); q.sendMemberWrites(joiner(first));
  const e = fanoutStats.encoded;
  for (let i = 0; i < 255; i++) { q.sendScriptClasses(joiner(rest)); q.sendMemberWrites(joiner(rest)); }
  assert.equal(fanoutStats.encoded - e, 0, 'nothing is encoded again');
  assert.equal(rest.length, 255 * first.length);
  assert.ok(rest.every((b, i) => b.equals(first[i % first.length]!)), 'everybody gets the same bytes');
  // Another table (a reload) is not the old one.
  table = lists(3);
  const next: Buffer[] = [], fresh: Buffer[] = [];
  q.sendScriptClasses(joiner(next));
  new Quests(ctx).sendScriptClasses(joiner(fresh));
  assert.ok(!next[0]!.equals(first[0]!), 'the new table');
  assert.deepEqual(next.map((b) => b.length), fresh.map((b) => b.length));
});

test('1570 and 1031: a player and the sim peer never get each other\'s class table, whoever joins first, and each is still made once', () => {
  for (const first of ['peer', 'player'] as const) {
    const table: ScriptClassLists = { world: ['w'], client: ['bmstartupscript', 'c'], both: ['main'] };
    const q = new Quests({ scriptClasses: () => table } as unknown as Ctx);
    const join = (system: boolean): ScriptClassLists => {
      const got: ScriptClassLists[] = [];
      q.sendScriptClasses({ system, peer: { sendEvent: (_n: string, body: ScriptClassLists) => got.push(body) } } as unknown as Player);
      assert.equal(got.length, 1);
      return got[0]!;
    };
    const order = first === 'peer' ? [true, false, true, false] : [false, true, false, true];
    const seen = order.map(join);
    order.forEach((system, i) => {
      assert.deepEqual([seen[i]!.world, seen[i]!.client], system ? [['w', 'bmstartupscript'], ['c']] : [['w'], ['bmstartupscript', 'c']], `${first} first, join ${i + 1}: ${system ? 'the sim peer' : 'a player'}`);
    });
    assert.ok(seen[0] === seen[2] && seen[1] === seen[3], 'made once each');
  }
});

test('1032: a value that changes counts nothing, one that does not change writes nothing, and the cap still holds', () => {
  const doc: { memberVars: Record<string, Record<string, Record<string, number>>> } = { memberVars: {} };
  let counted = 0, writes = 0;
  const far = Object.fromEntries(Array.from({ length: 3999 }, (_, i) => [`v${i}`, 1]));
  doc.memberVars['9,9'] = { 'c:9:1': new Proxy(far, { ownKeys: (t) => { counted++; return Reflect.ownKeys(t); } }) };
  const q = new Quests({ players: { getCached: () => doc, update: (_k: string, fn: (d: unknown) => void) => { writes++; fn(doc); } } } as unknown as Ctx) as unknown as {
    storeCharMemberVar(c: string, cell: string, ref: { kind: 'ref'; key: string }, name: string, value: number, by: string): void };
  const put = (name: string, value: number): void => q.storeCharMemberVar('ch', '1,1', { kind: 'ref', key: 'c:1:1' }, name, value, 'x');
  put('timer', 0);
  assert.equal(counted, 1, 'a new name is counted against the cap');
  for (let i = 1; i <= 50; i++) put('timer', i);
  assert.equal(doc.memberVars['1,1']!['c:1:1']!['timer'], 50);
  assert.equal(counted, 1, 'a value that changes is not');
  assert.equal(writes, 51);
  put('timer', 50);
  assert.equal(writes, 51, 'the same value again does not make the character be saved');
  put('other', 1);
  assert.equal(doc.memberVars['1,1']!['c:1:1']!['other'], undefined, 'number 4,001 is refused');
});

test('1033: a timer may wait for its write, a quest state that moves on may not, and a rest ends it', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const flushes: string[] = [];
  const doc = {};
  const q = new Quests({ players: { getCached: () => doc, update: (_k: string, fn: (d: unknown) => void, flush: string) => { flushes.push(flush); fn(doc); } } } as unknown as Ctx) as unknown as {
    storeCharMemberVar(c: string, cell: string, ref: { kind: 'ref'; key: string }, name: string, value: number, by: string): void };
  const put = (name: string, value: number): void => q.storeCharMemberVar('ch', '1,1', { kind: 'ref', key: 'c:1:1' }, name, value, 'x');
  for (let i = 1; i <= 60; i++) { put('timer', i); t.mock.timers.tick(1000); }
  assert.deepEqual([flushes.filter((f) => f === 'soon').length, flushes.filter((f) => f === 'debounced').length], [5, 55]);
  flushes.length = 0;
  for (let i = 1; i <= 5; i++) { put('state', i * 10); t.mock.timers.tick(1000); }
  assert.deepEqual(flushes, Array(5).fill('soon'), 'five steps of a quest in five seconds, each written soon');
  t.mock.timers.tick(5000);
  flushes.length = 0;
  put('timer', 100);
  assert.deepEqual(flushes, ['soon'], 'after a rest it is news again');
});
