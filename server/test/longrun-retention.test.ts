// OT3-1063 finding 670: retention that ran only at boot. A world stays up for weeks between deploys
// (13 days on 2026-12-22), and every row older than its limit stayed until the next restart. These run
// the real stores through more days than they keep, with the process never restarted.
import { tmpDir } from './tmpdirs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PlayerStore } from '../src/persist/playerstore';
import { Moderation, type ReportDoc } from '../src/core/moderation';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 11, 1);

test('character snapshots stay seven days deep while the world stays up', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: T0 });
  const dir = tmpDir('longrun-snap-');
  const store = new PlayerStore(dir);
  const db = new DatabaseSync(join(dir, 'players.db'), { readOnly: true });
  const count = (): number => (db.prepare('SELECT COUNT(*) AS n FROM snapshots').get() as { n: number }).n;
  const oldest = (): number => (db.prepare('SELECT MIN(ts) AS t FROM snapshots').get() as { t: number }).t;
  const chars = ['ann#1', 'bob#1', 'cat#1'];
  const perDay: number[] = [];
  for (let h = 1; h <= 20 * 24; h++) {
    t.mock.timers.tick(HOUR);
    for (const c of chars) store.update(c, (d) => { d.inventory = [{ id: 'gold_001', n: h }]; });
    await store.flushAll();
    if (h % 24 === 0) perDay.push(count());
  }
  // One an hour each: 7 days of them, and at most the hour the next prune is due in.
  const keep = chars.length * (7 * 24 + 2);
  assert.ok(perDay[6]! > chars.length * 24 * 6, `a week is kept (${perDay[6]})`);
  assert.ok(Math.max(...perDay) <= keep, `rows per day ${perDay.join(' ')}: above ${keep}`);
  assert.ok(Date.now() - oldest() <= 7 * DAY + 2 * HOUR, `the oldest is ${((Date.now() - oldest()) / DAY).toFixed(1)} days old`);
  // What a restore can still ask for is untouched.
  assert.ok(store.restoreTo('bob#1', Date.now() - 6 * DAY) !== undefined, 'six days back still restores');
  db.close();
  await store.close();
});

test('chat lines and reports leave after retentionDays while the world stays up', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: T0 });
  const dir = tmpDir('longrun-chat-');
  const mod = new Moderation(dir, { chatLog: true, retentionDays: 3, contextLines: 5 });
  await mod.flush();
  const db = new DatabaseSync(join(dir, 'moderation.db'), { readOnly: true });
  const oldest = (table: string): number => (db.prepare(`SELECT MIN(tsMs) AS t FROM ${table}`).get() as { t: number }).t;
  for (let h = 1; h <= 10 * 24; h++) {
    t.mock.timers.tick(HOUR);
    if (h % 6 !== 0) continue;
    const ts = new Date().toISOString();
    mod.chat.record({ ts, playerId: 1, account: 'a', name: 'Ann', channel: 'global', text: `line ${h}` });
    await mod.reports.write({ ts, reporter: { name: 'Ann' }, reason: `r${h}` } as unknown as ReportDoc);
    await mod.flush();
  }
  // Whole UTC days for chat (its policy), the instant for reports; an hour or so for the next prune.
  assert.ok(Date.now() - oldest('chat_lines') <= 4 * DAY + 7 * HOUR, `oldest line ${((Date.now() - oldest('chat_lines')) / DAY).toFixed(1)} days`);
  assert.ok(Date.now() - oldest('reports') <= 3 * DAY + 7 * HOUR, `oldest report ${((Date.now() - oldest('reports')) / DAY).toFixed(1)} days`);
  assert.ok(Date.now() - oldest('chat_lines') >= 3 * DAY, 'what is inside the limit is kept');
  db.close();
});
