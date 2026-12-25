// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 706: ONE THROW IN THE TWO-SECOND BEAT ENDED THE WORLD FOR EVERYONE. A throw out of a timer is an
// uncaughtException, and main.ts exits on it; what it tripped over is still there after the restart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('finding 706: a pass that throws is said once, and every other pass of the beat still runs', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: 'peer-706' }, limits: { harness: true } } });
  t.after(async () => { await server.close(); });
  const uncaught: string[] = [];
  const onUncaught = (e: Error) => { uncaught.push(String(e)); };
  process.on('uncaughtException', onUncaught);
  t.after(() => { process.off('uncaughtException', onUncaught); });
  const w = server.world as unknown as { sweepVariants(): void; sweepPrivateSpawns(): number };
  let threw = 0, after = 0;
  w.sweepVariants = () => { threw++; throw new Error('a row nobody expected'); };
  w.sweepPrivateSpawns = () => { after++; return 0; };
  const lines: string[] = [];
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((s: string | Uint8Array, ...rest: unknown[]) => { lines.push(String(s)); return (write as (...a: unknown[]) => boolean)(s, ...rest); }) as typeof process.stdout.write;
  t.after(() => { process.stdout.write = write; });
  await settle(4600);
  assert.ok(threw >= 2, `the beat goes on (${threw})`);
  assert.equal(after, threw, 'the pass after it runs each time');
  assert.deepEqual(uncaught, [], 'nothing reaches the process');
  const told = lines.filter((l) => l.includes('server.beat_failed'));
  assert.equal(told.length, 1, 'said once, not every two seconds');
  assert.match(told[0]!, /"step":"variants"/);
});

test('finding 568: a step of a leave that throws neither ends the world nor leaves the character standing in it', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: 'peer-568' }, limits: { harness: true } } });
  t.after(async () => { await server.close(); });
  const uncaught: string[] = [];
  const onUncaught = (e: Error) => { uncaught.push(String(e)); };
  process.on('uncaughtException', onUncaught);
  t.after(() => { process.off('uncaughtException', onUncaught); });
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Leaver');
  c.sendCellChange('0,0', 100, 100, 0);
  await c.waitUntil(() => server.roster.inWorld().some((p) => p.cellKey === '0,0'), 'arrived');
  const trip = (): never => { throw new Error('a row nobody expected'); };
  const w = server.world as unknown as Record<string, unknown>;
  w['settleDroppedBarter'] = trip; w['onCellVacated'] = trip;
  c.close();
  await settle(1500);
  assert.deepEqual(uncaught, []);
  assert.equal(server.roster.inWorld().length, 0, 'nobody is left standing there');
});
