// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2911 (OT3-3829): A THEFT IN CHARACTER CREATION IS SETTLED BY THE GUARD'S FIRST WORD. In creation the player's
// own game runs the guards, and the original's greeting for them there takes the goods back and sets the price to 0
// as the window opens. The server knew of no arrest and of no talk, handed the 650 back and noted the player.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

const OFFICE = 'Seyda Neen, Census and Excise Office', DOCK = '-2,-9', TOWN = 'Balmora, Guild of Mages';
const CHEST = { __refnum: { index: 5150, contentFile: 0 } };
const wait = (ms = 200) => new Promise((r) => setTimeout(r, ms));

/** A new character as the page starts one: a slot of its own (provisional), no ChargenComplete yet. */
async function newcomer(t: test.TestContext, cell = OFFICE) {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  c.hello();
  await c.waitJson('SessionHelloOk');
  c.register('Newbie', 'hunter22');
  await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  await c.waitUntil(() => server.roster.humansInWorld().length === 1, 'inside');
  const me = server.roster.humansInWorld()[0]!;
  me.inChargen = true; // as connection.ts marks a slot whose creation has not ended
  c.sendCellChange(cell, 0, 0, 0);
  await c.waitUntil(() => me.cellKey === cell, 'there');
  const noted: string[] = [], ctx = server.quests['ctx'] as { noteAnomaly?: (account: string, kind: string) => void };
  ctx.noteAnomaly = (_account, kind) => { if (kind.startsWith('crime_drop')) noted.push(kind); };
  const notes = (): string[] => [...noted];
  const told = (): number[] => c.inbox.events.filter((e) => e.name === 'CrimeUpdate').map((e) => (e.value as { bounty: number }).bounty);
  const steals = async (n = 650, base = 0): Promise<void> => { c.sendEvent('CrimeUpdate', { bounty: n, base, kind: 'theft' }); await wait(); };
  return { server, dataDir, c, me, notes, told, steals };
}

for (const cell of [OFFICE, DOCK]) test(`finding 2911: caught in creation (${cell}): the goods go back, the price is 0 and nobody is noted, with no talk known`, async (t) => {
  const { dataDir, server, c, me, notes, told, steals } = await newcomer(t, cell);
  await steals();
  assert.equal(me.bounty, 650);
  c.sendEvent('Confiscated', { ref: CHEST, cellKey: 'Seyda Neen, Census and Excise Office', itemId: 'misc_lw_platter', n: 1 });
  c.sendEvent('CrimeUpdate', { bounty: 0, base: 0 });
  await wait();
  assert.equal(me.bounty, 0);
  assert.deepEqual(told(), [], 'the price is not handed back');
  assert.deepEqual(notes(), []);
  // The second theft of the same evening is settled as well.
  await steals(650);
  c.sendEvent('CrimeUpdate', { bounty: 0, base: 0 });
  await wait();
  assert.equal(me.bounty, 0);
  c.sendEvent('ChargenComplete', {});
  await wait();
  await server.flush();
  assert.equal(readPlayerDoc(dataDir, me.charId)?.['bounty'] ?? 0, 0);
});

test('finding 2911: past creation the price stands, in the same room, and the try is noted', async (t) => {
  const { c, me, notes, told, steals } = await newcomer(t);
  await steals();
  c.sendEvent('ChargenComplete', {});
  await wait();
  assert.equal(me.inChargen, false);
  c.sendEvent('CrimeUpdate', { bounty: 0, base: 0 });
  await wait();
  assert.equal(me.bounty, 650);
  assert.deepEqual(told(), [650], 'and the page is told');
  assert.deepEqual(notes(), ['crime_drop']);
});

test('finding 2911: in creation only all of it, only where the opening plays, and only what was earned there', async (t) => {
  const { server, c, me, notes, steals } = await newcomer(t);
  await steals();
  c.sendEvent('CrimeUpdate', { bounty: 100, base: 0 });
  await wait();
  assert.equal(me.bounty, 650, 'a part of it is no guard\'s word');
  me.cellKey = TOWN;
  c.sendEvent('CrimeUpdate', { bounty: 0, base: 0 });
  await wait();
  assert.equal(me.bounty, 650, 'nor is one from another place');
  me.cellKey = OFFICE;
  server.quests.raiseBounty(me, 1000); // a price from elsewhere
  c.sendEvent('CrimeUpdate', { bounty: 0, base: 1650 });
  await wait();
  assert.equal(me.bounty, 1650);
  assert.deepEqual(notes(), ['crime_drop', 'crime_drop', 'crime_drop']);
});
