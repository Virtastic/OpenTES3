// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-3495: child process for test/logoffloop3495.test.ts and test/slowcommit3495.test.ts, run under a shim that holds ONE
// write to a named file for a while, as soon as the file OMW_WRITE_ARM exists (writewait.ts builds it).
//   stall <dir>            the log's write is held; the loop goes on and logs; prints how late it ran at worst
//   exit|throw|reject|sigterm <dir>   the process ends that way with a chunk under way and lines waiting
//   commit <dir>           a commit is held; prints the slow-commit lines
//   room <dir>             the same, for one room saved on its own (CellStore.flushKey: a savepoint, no BEGIN)
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { log, enableFileLog } from '../../src/log';

const [mode, dir] = process.argv.slice(2) as [string, string];
const arm = (): void => { if (process.env.OMW_WRITE_ARM) writeFileSync(process.env.OMW_WRITE_ARM, ''); };
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const say = (o: unknown): void => { process.stderr.write(`RESULT ${JSON.stringify(o)}\n`); };

if (mode === 'commit') {
  const { openDb, tx } = await import('../../src/persist/sqlite');
  const { recentLogs } = await import('../../src/log');
  const db = openDb(join(dir, 'things.db'), [{ name: 'one', up: (d) => d.exec('CREATE TABLE t (who TEXT)') }]);
  const put = db.prepare('INSERT INTO t (who) VALUES (?)');
  put.run('warm-up');
  arm();
  tx(db, () => { put.run('Hazel of Balmora'); });
  const kept = (db.prepare('SELECT count(*) AS n FROM t').get() as { n: number }).n;
  say({ kept, lines: recentLogs(50, 'sqlite.slow_commit') });
  db.close();
} else if (mode === 'room') {
  const { CellStore } = await import('../../src/persist/cellstore');
  const { recentLogs } = await import('../../src/log');
  const c = new CellStore(dir);
  await c.ready();
  const doc = await c.get('Seyda Neen');
  c.markDirty('Seyda Neen');
  await c.flushAll(); // the start's own writes are through
  doc.containers['c:100:1'] = { items: [], stateSeq: 1 };
  c.markDirty('Seyda Neen');
  arm();
  await c.flushKey('Seyda Neen');
  say({ lines: recentLogs(50, 'sqlite.slow_commit') });
  await c.close();
} else {
  enableFileLog(dir);
  let i = 0;
  const line = (): void => { log('info', 'test.line', { i: i++ }); };
  line();
  await sleep(300); // the first one is through
  if (mode === 'stall') {
    let worst = 0, last = performance.now();
    const tick = setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last - 20); last = now; }, 20);
    arm();
    const until = performance.now() + 6_500;
    while (performance.now() < until) { line(); await sleep(50); }
    clearInterval(tick);
    say({ worst: Math.round(worst), lines: i });
    process.exit(0);
  }
  // As main.ts does it: a crash is logged and ends in process.exit; SIGTERM too.
  process.on('SIGTERM', () => { line(); process.exit(0); });
  if (mode === 'reject') process.on('unhandledRejection', () => { line(); process.exit(1); });
  arm();
  line();
  // Until that one is under way, and held (the shim takes the arm away).
  for (let k = 0; k < 500 && process.env.OMW_WRITE_ARM && existsSync(process.env.OMW_WRITE_ARM); k++) await sleep(10);
  for (let k = 0; k < 300; k++) line();
  if (mode === 'exit') process.exit(0);
  if (mode === 'throw') setImmediate(() => { throw new Error('test crash'); }); // nobody catches it: Node ends the process itself
  if (mode === 'reject') void Promise.reject(new Error('test crash'));
  if (mode === 'sigterm') process.kill(process.pid, 'SIGTERM');
  await sleep(10_000);
}
