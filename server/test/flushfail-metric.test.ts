// OT3-1714 (finding 254): a write that fails on a full disk (SQLITE_FULL) counts in
// omwmp_persist_flush_failed_total, the documented "characters are not being saved" alert.
// The players sweep, a cell write and the world's global/kill writes caught their failure
// inside the store, so the counter stayed at 0 while nothing was saved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PlayerStore } from '../src/persist/playerstore';
import { CellStore } from '../src/persist/cellstore';
import { metrics } from '../src/metrics';
import { tmpDataDir } from './helpers';

const FULL = "SELECT RAISE(ABORT, 'database or disk is full')";
const failed = (store: string) => metrics.persistFlushFailed.get({ store }) ?? 0;

test('a players sweep that cannot write counts as a failed flush', async () => {
  const dir = tmpDataDir();
  const players = new PlayerStore(dir);
  players.update('c1', (d) => { d.inventory = [{ id: 'gold_001', n: 1 }]; }, 'now');
  await players.flushAll();
  const raw = new DatabaseSync(join(dir, 'players.db'));
  raw.exec(`CREATE TRIGGER full_u BEFORE UPDATE ON players BEGIN ${FULL}; END; CREATE TRIGGER full_i BEFORE INSERT ON players BEGIN ${FULL}; END;`);
  const before = failed('players');
  players.update('c1', (d) => { d.inventory = [{ id: 'gold_001', n: 2 }]; }, 'sweep');
  await players.flushAll();
  assert.ok(failed('players') > before, 'players flush failure counted');
  raw.exec('DROP TRIGGER full_u; DROP TRIGGER full_i;');
  raw.close();
  await players.close();
});

test('a cell sweep and a global write that cannot write count as failed flushes', async () => {
  const dir = tmpDataDir();
  const cs = new CellStore(dir);
  await cs.ready();
  cs.allocNetId();
  await cs.flushAll();
  const raw = new DatabaseSync(join(dir, 'world', 'world.db'));
  raw.exec(`CREATE TRIGGER g BEFORE UPDATE ON world_global BEGIN ${FULL}; END; CREATE TRIGGER k BEFORE INSERT ON kill BEGIN ${FULL}; END;
            CREATE TRIGGER c BEFORE INSERT ON cells BEGIN ${FULL}; END;`);
  const before = failed('cells');
  cs.bumpKill('rat');
  for (let i = 0; i < 200; i++) cs.allocNetId();
  await cs.get('Balmora, 0, 0');
  cs.markDirty('Balmora, 0, 0');
  await cs.flushAll();
  assert.ok(failed('cells') >= before + 3, `cell, kill and global failures counted (${failed('cells') - before})`);
  raw.exec('DROP TRIGGER g; DROP TRIGGER k; DROP TRIGGER c;');
  raw.close();
  await cs.close();
});
