// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2175 judges findings 1441, 1442, 1443 and 1505 from what it saw: a good run passes and each fault fails by name; the places are the retail ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { MW, SCEN_DIR, morrowind } from './esmfacts';

const NAME = 's2175-a-dead-line-a-door-a-border-and-a-yes.mjs', FILE = join(SCEN_DIR, NAME);
const opts = { skip: !existsSync(FILE) };
type At = { x: number; y: number; z: number };
interface Plan { stayed: (seen: object[], want: RegExp) => void; lies: (s: object) => void; came: (s: object) => void; moved: (s: object) => void; SHUT: string; timeoutMs: number; SOUTH: string; OVER: At; HOUSE: string }
const plan = async () => await import(FILE) as Plan;

test('s2175: passes on a good run, fails on each fault', opts, async () => {
  const p = await plan(), there = { cell: '13,8', d: 3 }, him = { claimed: true, row: { dead: false }, d: 200 };
  p.stayed([there, there], /^13,8$/);
  assert.throws(() => p.stayed([], /^13,8$/), /nothing was seen/);
  assert.throws(() => p.stayed([there, { cell: '13,9', d: 2700 }], /^13,8$/), /1 s after the line came back A is in "13,9"/, 'finding 1441');
  assert.throws(() => p.stayed([{ cell: '13,8', d: 900 }], /^13,8$/), /900 u from there/);
  p.lies({ named: true, pack: 0 });
  assert.throws(() => p.lies({ named: false, pack: 1 }), /does not know the dagger/, 'finding 1443');
  assert.throws(() => p.lies({ named: true, pack: 1 }), /back in the pack/);
  p.came(him);
  assert.throws(() => p.came({ ...him, claimed: false, row: null }), /never heard/, 'finding 1442');
  assert.throws(() => p.came({ ...him, row: null }), /never came over/);
  assert.throws(() => p.came({ ...him, d: 4000 }), /4000 u from A/);
  p.moved({ dials: 2, page: 20, record: 20 });
  assert.throws(() => p.moved({ dials: 2, page: 10, record: 10 }), /the journal is at 10/, 'finding 1505');
  assert.throws(() => p.moved({ dials: 2, page: 20, record: 10 }), /the server's record is at 10/, 'finding 1505, the other half');
  assert.throws(() => p.moved({ dials: 0, page: 20, record: 20 }), /nothing was tested/);
  assert.ok(p.timeoutMs <= 14 * 60_000);
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2175-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2175 | ${NAME} |`), 'a row in JOURNEY.md');
});

test('s2175 on the retail master', { skip: opts.skip || !MW }, async () => {
  const p = await plan(), f = await morrowind();
  assert.equal(`${Math.floor(p.OVER.x / 8192)},${Math.floor(p.OVER.y / 8192)}`, p.SOUTH);
  assert.ok(p.OVER.y < 73728 - 400, 'far enough over the edge for him to stand behind A in the same cell');
  assert.ok(f.refs.some((r) => r.id === 'arrille'), 'the line of the way out runs on him');
});

test('s2175: while the line is shut every dial goes nowhere and is counted, and the page\'s own way is back afterwards', opts, async () => {
  const p = await plan(), went: unknown[][] = [];
  class Socket { constructor(...a: unknown[]) { went.push(a); } }
  const box: Record<string, any> = { WebSocket: Socket, Proxy, Reflect };
  box.window = box;
  vm.runInNewContext(p.SHUT, box); vm.runInNewContext(p.SHUT, box); // twice: once is kept
  const dial = () => vm.runInNewContext("new WebSocket('ws://game/w/x', ['p'])", box);
  assert.ok(dial() instanceof Socket);
  box.__s2175d.shut = true; dial(); dial(); box.__s2175d.shut = false; dial();
  assert.deepEqual(went.map((a) => a[0]), ['ws://game/w/x', 'ws://127.0.0.1:65534/', 'ws://127.0.0.1:65534/', 'ws://game/w/x']);
  assert.equal(box.__s2175d.dials, 2);
});

test('s2175: the new beat is the last one, and its two stages belong to a quest that Botrir\'s talk does not touch', opts, () => {
  const s = readFileSync(FILE, 'utf8'), run = s.slice(s.indexOf('export default async function run'));
  assert.ok(run.lastIndexOf('v.beat([1442]') < run.indexOf("cmd(`quest:${QUEST}:${EARLIER}`"), 'after everything that was judged before');
  assert.ok(run.indexOf("a.cmd('netdrop');", run.indexOf('a.eval(SHUT)')) < run.indexOf('cmd(`quest:${QUEST}:${LATER}`'), 'the later stage is written after the line has gone');
});
