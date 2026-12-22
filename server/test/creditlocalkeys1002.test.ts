// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1002: A STAGE'S LOCAL WAS NEVER CREDITED IN A REAL WORLD. phase-quests.json names it with its object
// (`state@c:14127:1`, finding 395), the 1 being Tribunal's place among the files the scanner read. A world's content
// list starts with builtin.omwscripts, so the client's write names c:14127:2. Every other table is re-keyed when the
// world's list is adopted; this one was not, and no such credit ever matched: s1941 on 2e333f58, a friend credited
// TR_SothaSil 50 whose own Sotha_Alma kept hiding Almalexia, 1100 times in 70 s. The tests of 394 to 396, 786 and 787
// all used the scanner's own index. Retail part skips without the masters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { ContentTable } from '../src/core/content-table';

const SCAN = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'], WORLD = ['builtin.omwscripts', ...SCAN];

async function loaded(quests: object, effects: object = {}): Promise<ContentTable> {
  const dir = mkdtempSync(join(tmpdir(), 'ot3-1002-'));
  try {
    for (const [f, v] of [['phase-load-order.json', SCAN], ['phase-ref-effects.json', effects], ['phase-quests.json', quests]] as const) writeFileSync(join(dir, f), JSON.stringify(v));
    return await ContentTable.load(dir, dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('1002: a credited local names its object as the world does, whichever list the world has', async () => {
  const t = await loaded({ tr_sothasil: { stages: [50], creditLocals: { 50: ['state@c:14127:1', 'givenreward'] } }, bm_smugglers: { stages: [93], creditLocals: { 93: ['fightmod@c:18044:2'] } } });
  const at = (k: string): string[] | undefined => t.effectTables?.stageLocals?.get(k);
  assert.deepEqual(at('tr_sothasil:50'), ['state@c:14127:1', 'givenreward'], 'as scanned until a list is adopted');
  t.adoptContentList(WORLD);
  assert.deepEqual(at('tr_sothasil:50'), ['state@c:14127:2', 'givenreward'], 'a name without an object stays');
  assert.deepEqual(at('bm_smugglers:93'), ['fightmod@c:18044:3']);
  t.adoptContentList(['builtin.omwscripts', 'x.omwscripts', ...SCAN]);
  assert.deepEqual(at('tr_sothasil:50'), ['state@c:14127:3', 'givenreward'], 'a longer list: from the scan again, never shifted twice');
  t.adoptContentList(['builtin.omwscripts', 'Morrowind.esm', 'Tribunal.esm']);
  assert.equal(at('bm_smugglers:93'), undefined, 'a file this world does not have');
  assert.deepEqual(at('tr_sothasil:50'), ['state@c:14127:2', 'givenreward']);
});

test('1002: on the retail data every credited local names an object of the world, and no table of the quests keeps a scanner\'s key',
  { skip: MW === undefined || !existsSync(join(MW, 'Bloodmoon.esm')) }, async () => {
    // @ts-ignore -- a plain .mjs tool, no types
    const { defaultContentList } = await import('../tools/content-args.mjs') as { defaultContentList(d: string): string[] };
    // @ts-ignore -- a plain .mjs tool, no types
    const sq = await import('../tools/scan-quests.mjs') as { scan(l: string[]): { quests: object; refEffects?: object } };
    const scanned = sq.scan(defaultContentList(MW!));
    const t = await loaded(scanned.quests, scanned.refEffects ?? {});
    const before = [...t.effectTables!.stageLocals!.values()].flat().filter((n) => n.includes('@')).length;
    assert.ok(before >= 10, `the scan names ${before} objects`);
    t.adoptContentList(WORLD);
    const rows = [...t.effectTables!.stageLocals!.values()].flat().filter((n) => n.includes('@'));
    assert.equal(rows.length, before, 'none is lost');
    for (const n of rows) assert.match(n, /^[a-z0-9_]+@c:\d+:[1-3]$/, n);
    assert.ok(t.effectTables!.stageLocals!.get('da_boethiah:70')?.includes('state@c:320831:1'), 'finding 786: Boethiah\'s shrine');
    // Whatever is added to these tables next: a key with the index 0 is the scanner's (0 is builtin.omwscripts here).
    const stale: string[] = [];
    const look = (v: unknown, path: string): void => {
      if (stale.length > 5) return;
      if (typeof v === 'string') { if (/\bc:\d+:0\b/.test(v)) stale.push(`${path}: ${v.slice(0, 80)}`); }
      else if (v instanceof Map) for (const [k, x] of v) { look(k, path); look(x, `${path}.${String(k)}`); }
      else if (v instanceof Set || Array.isArray(v)) for (const x of v) look(x, path);
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { look(k, path); look(x, `${path}.${k}`); }
    };
    look(t.effectTables, 'effectTables');
    assert.deepEqual(stale, []);
  });
