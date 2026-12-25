// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2112: the desk's Logs page read the front door's log, in which nobody plays. It reads the world's now, and a search
// through all that is kept runs in the world's own process, so it must leave the game its turns.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { enableFileLog, logWindow } from '../src/log';
import { tmpDataDir } from './helpers';

test('finding 2112: a search through 200,000 lines finds the old ones, keeps to its limit and lets everything else run', async (t) => {
  const dir = tmpDataDir(t);
  mkdirSync(join(dir, 'logs'), { recursive: true });
  const at = Date.parse('2026-12-25T18:00:00Z');
  for (let f = 5; f >= 0; f--) { // server.log.5 is the oldest
    const n = Math.ceil(200_000 / 6), rows: string[] = [];
    for (let i = 0; i < n; i++) {
      const k = (5 - f) * n + i;
      rows.push(JSON.stringify({ ts: new Date(at + k * 100).toISOString(), level: 'info', event: k % 1000 === 7 ? 'player.join_world' : 'sim.cell',
        name: k % 1000 === 7 ? `Hazel ${k}` : 'nobody', cellKey: '-2,-9', filler: 'x'.repeat(120) }));
    }
    writeFileSync(join(dir, 'logs', f === 0 ? 'server.log' : `server.log.${f}`), rows.join('\n') + '\n');
  }
  enableFileLog(dir);
  let turns = 0, on = true;
  const spin = () => { turns++; if (on) setImmediate(spin); };
  setImmediate(spin);
  const all = await logWindow({ text: 'hazel' });
  const during = turns;
  const some = await logWindow({ text: 'hazel', limit: 50 });
  const lots = await logWindow({ filter: 'sim.', limit: 1000 });
  on = false;
  const no = (e: unknown) => Number((e as { name: string }).name.split(' ')[1]);
  assert.equal(all.length, 200, 'every one, the oldest file included');
  assert.ok(all.every((e, i) => i === 0 || no(e) > no(all[i - 1])), 'oldest first');
  assert.deepEqual([no(some[0]), no(some[49])], [150_007, 199_007], 'the newest fifty');
  assert.equal(lots.length, 1000);
  assert.ok(during >= 20, `the rest of the process had ${during} turns during the search`);
});

test('finding 2112: Logs and Metrics ask the world, for owners, and Enter searches everything', () => {
  const app = readFileSync(join(process.cwd(), 'web', 'app.js'), 'utf8');
  srcMatch(app, /let logFrom = 'world';/);
  srcMatch(app, /const fromApi = \(path\) => \(logFrom === 'world' && can\('owner'\) \? worldApi : api\)\(path\);/);
  srcMatch(app, /await fromApi\('\/metrics'\)/);
  srcMatch(app, /await fromApi\(`\/logs\?limit=500[^\n]*&text=/);
});
