// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2266 (core/lostwalks.ts, [persist] lostWalks): somebody was sent off on a dead line and the page was closed. As shipped the server only
// says so; with "apply" the script's number goes one step back, and it gives that leg's order again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../src/config';
import { SENT_OFF, lostWalks, lostWalksAtLogin } from '../src/core/lostwalks';
import type { PlayerDoc } from '../src/persist/playerstore';
// @ts-expect-error plain JS tool, no types
import * as esm from '../tools/esm-reader.mjs';
import { tmpDataDir } from './helpers';

const { readRecords, sub, zstr } = esm as { readRecords(f: string): Iterable<{ type: string }>; sub(r: unknown, n: string): Buffer | undefined; zstr(b?: Buffer): string };
const MW = process.env.OMW_MWDATA;
const REF = 'c:11404:2', HOME = 'raven rock, mine';

for (const w of SENT_OFF) test(`finding 2266: ${w.npc}: a number that waits for a walk nobody has on record goes one step back, and nothing else changes`, () => {
  const refsOf = (id: string) => (id === w.npc ? [{ cellKey: HOME, refKey: REF }, { cellKey: '1,1', refKey: REF, home: HOME }] : []);
  const fix = (doc: PlayerDoc): [number, PlayerDoc] => { const d = structuredClone(doc); return [lostWalks(refsOf, d).length, d]; };
  for (const quest of w.quests) {
    const at = (n: number, more: object = {}): PlayerDoc => ({ journal: { [quest]: w.stage }, memberVars: { [HOME]: { [REF]: { [w.local]: n, nolore: 0 } } }, ...more }) as PlayerDoc;
    const fine = (why: string, doc: PlayerDoc) => { assert.deepEqual(fix(doc), [0, doc], why); };
    for (const n of w.waits) {
      const [f, d] = fix(at(n));
      assert.deepEqual([f, d], [1, at(n - 1)], `${n}`);
      fine('repaired already', d);
    }
    const n = w.waits[0]!, follows = (x: number, y: number): object => ({ escortWaits: { [REF]: { home: HOME, escortTo: { x, y, z: 0 } } } });
    fine('the walk is on record (finding 1476)', at(n, { walkOrders: { [REF]: { cell: HOME, args: { package: 'travel', x: 1, y: 2, z: 3 } } } }));
    fine('an earlier leg that arrived: the login says so once more', at(w.waits[1]!, { walkOrders: { [REF]: { cell: HOME, args: { package: 'travel', x: 1, y: 2, z: 3 }, done: true } } }));
    fine('a following is on record (finding 414)', at(n, { escortWaits: { [REF]: { home: HOME } } }));
    fine('another stage', at(n, { journal: { [quest]: w.stage + 10 } }));
    fine('dead for them', at(n, { facts: { [HOME]: { [REF]: { t: 'dead' } } } }));
    fine('killed', at(n, { kills: { [w.npc]: 1 } }));
    fine('nothing is known of the script', at(n, { memberVars: {} }));
    if (!w.ends) continue;
    const [one, two] = w.waits.map((k) => w.ends![k]!);
    fine('led to the first halt, and on the way there', at(w.waits[0]!, follows(...one!)));
    fine('led to the second, and on the way there', at(w.waits[1]!, follows(...two!)));
    const lost = at(w.waits[1]!, follows(...one!));
    assert.deepEqual(fix(lost), [1, at(w.waits[1]! - 1, follows(...one!))], 'the second leg was lost: what is on record is the first');
  }
});

test('finding 2266: as shipped nothing is written; "apply" writes, and the old number is in the log either way', (t) => {
  assert.equal(loadConfig(tmpDataDir(t)).persist.lostWalks, 'report');
  const doc = { journal: { CO_6a: 40 }, memberVars: { [HOME]: { [REF]: { UrynMove: 3 } } } } as PlayerDoc;
  const run = (mode: 'off' | 'report' | 'apply') => {
    const d = structuredClone(doc), logged: [string, unknown][] = [];
    lostWalksAtLogin(mode, (id) => (id === 'uryn maren' ? [{ cellKey: HOME, refKey: REF }] : []), 'c1', d, (fn) => fn(d), (ev, f) => logged.push([ev, f]));
    return { now: d.memberVars![HOME]![REF], logged };
  };
  const walks = [{ npc: 'uryn maren', cellKey: HOME, refKey: REF, local: 'urynmove', was: 3, now: 2 }];
  assert.deepEqual(run('off'), { now: { UrynMove: 3 }, logged: [] });
  assert.deepEqual(run('report'), { now: { UrynMove: 3 }, logged: [['players.lost_walks', { charId: 'c1', applied: false, walks }]] });
  assert.deepEqual(run('apply'), { now: { UrynMove: 2 }, logged: [['players.lost_walks', { charId: 'c1', applied: true, walks }]] });
});

test('finding 2266: the numbers and the halts are the game\'s own: every order, every wait, and none is missing', { skip: !MW || !existsSync(join(MW, 'Bloodmoon.esm')) }, () => {
  const scripts = new Map<string, string>();
  for (const r of readRecords(join(MW!, 'Bloodmoon.esm'))) if (r.type === 'SCPT') scripts.set(zstr(sub(r, 'SCHD')!.subarray(0, 32)).toLowerCase(), zstr(sub(r, 'SCTX')).toLowerCase());
  SENT_OFF.forEach((w, i) => {
    const script = scripts.get(['colonyuryn', 'colonyaldam', 'colonyhroldar_b'][i]!)!;
    const sent = [...script.matchAll(new RegExp(`(aitravel|aiescort player \\d+)[\\s,]+(-?[\\d.]+)[\\s,]+(-?[\\d.]+)[^\\n]*\\s+set ${w.local} to (\\d+)`, 'g'))];
    assert.deepEqual([...new Set(sent.map((m) => Number(m[4])))].sort((a, b) => a - b), [...w.waits], `${w.npc}: the orders`);
    if (w.ends) assert.deepEqual(Object.fromEntries(sent.map((m) => [m[4], [Number(m[2]), Number(m[3])]])), w.ends, `${w.npc}: where to`);
    const asks = [...script.matchAll(new RegExp(`${w.local} == (\\d+) \\)\\s*if \\( getaipackagedone == 1`, 'g'))].map((m) => Number(m[1]));
    assert.deepEqual([...new Set(asks)].sort((a, b) => a - b), [...w.waits], `${w.npc}: the waits`);
  });
});
