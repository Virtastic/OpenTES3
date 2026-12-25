// OT3-1707 (finding 252): a failed world_global / kill write (SQLITE_BUSY past the timeout, a full
// disk) is retried by the next sweep. It was logged and forgotten, so the netId ceiling on disk
// could stay behind the ids already handed out (a crash then reissues them).
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CellStore } from '../src/persist/cellstore';
import { tmpDataDir } from './helpers';

test('a failed world_global and kill write is retried by the next sweep', async () => {
  const dir = tmpDataDir();
  const cs = new CellStore(dir);
  await cs.ready();
  cs.allocNetId();
  await cs.flushAll();
  const raw = new DatabaseSync(join(dir, 'world', 'world.db'));
  const ceiling = () => (JSON.parse((raw.prepare('SELECT doc FROM world_global').get() as { doc: string }).doc) as { nextNetIdCeiling: number }).nextNetIdCeiling;
  raw.exec(`CREATE TRIGGER fail_g BEFORE UPDATE ON world_global BEGIN SELECT RAISE(ABORT, 'database or disk is full'); END;
            CREATE TRIGGER fail_k BEFORE INSERT ON kill BEGIN SELECT RAISE(ABORT, 'database or disk is full'); END;`);
  let last = 0;
  for (let i = 0; i < 300; i++) last = cs.allocNetId();
  cs.bumpKill('rat');
  await cs.flushAll(); // still failing
  raw.exec('DROP TRIGGER fail_g; DROP TRIGGER fail_k;');
  await cs.flushAll(); // the disk has room again: the sweep must land what failed
  assert.ok(ceiling() > last, `ceiling on disk ${ceiling()} must lead the last id handed out ${last}`);
  assert.equal((raw.prepare('SELECT n FROM kill WHERE ref_id = ?').get('rat') as { n: number } | undefined)?.n, 1);
  raw.close();
  await cs.close();
});
