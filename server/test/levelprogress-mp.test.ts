// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-776: SKILL INCREASES ADVANCE LEVEL PROGRESS IN MULTIPLAYER (reported on v1: "levelling Long
// Blade by fighting doesn't advance the level bar in multiplayer, after inviting a friend").
// The client counts each major/minor skill rise into NpcStats' level progress and declares it on
// PlayerLevel (identity.lua); the server stores it as stats.levelProgress (playerstate.ts
// handleLevel) and hands it back only in the SessionWelcome record. This drives a real socket the
// way a client trains Long Blade -- PlayerSkills and PlayerLevel after every rise -- with a
// friend joining the party and a cell change in between, and checks that the stored counters
// only ever move forward, that nothing sent to the trainer mid-session carries skills or level
// counters back (no stale copy can be put over the client's), and that a relog returns the
// latest values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

test('OT3-776: Long Blade rises with a friend in the party and a cell change; level progress is kept and survives a relog', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());

  let a = await TestClient.connect(server.port);
  const { playerId: aId } = await a.joinAsNew('Alice');
  await a.waitEvent('PlayerList');
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  const { playerId: bId } = await b.joinAsNew('Bob');
  await b.waitEvent('PlayerList');
  for (const [c, id] of [[a, aId], [b, bId]] as const) {
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { id: number }).id === id);
  }
  const charId = server.roster.get(aId)!.charId;
  const acctOf = (id: number) => server.roster.get(id)!.accountKey;
  const stored = () => server.playerStore.getCached(charId)?.stats;
  let fence = 0;
  const sync = async () => {
    const text = `lp-fence-${++fence}`;
    a.sendEvent('ChatSend', { text });
    await a.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text);
  };
  // One skill rise as the client declares it: the new skill, then the counters (identity.lua's
  // progression tick sends PlayerSkills before PlayerLevel).
  const rise = (longblade: number, n: number) => {
    a.sendEvent('PlayerSkills', { longblade, destruction: 10 });
    a.sendEvent('PlayerLevel', { level: 1, progress: n, attributeIncreases: { strength: n, willpower: 0 },
      specializationIncreases: { combat: n, magic: 0 } });
  };

  // A created character (only a doc with an appearance gets its record back at the Welcome).
  a.sendEvent('PlayerAppearance', { race: 'redguard', head: 'b_n_redguard_m_head_01', hair: 'b_n_redguard_m_hair_01',
    isMale: true, class: 'warrior', name: 'Alice' });
  rise(30, 0);
  await sync();
  assert.equal(stored()?.levelProgress?.progress, 0);
  const seen: number[] = [];

  rise(31, 1);
  await sync();
  seen.push(stored()?.levelProgress?.progress ?? -1);

  // A friend joins the party (Social, O).
  a.sendEvent('PartyInvite', { acct: acctOf(bId) });
  await a.waitEvent('SocialResult', (v) => (v as { op: string }).op === 'PartyInvite');
  b.sendEvent('PartyAccept', { acct: acctOf(aId) });
  const acc = (await b.waitEvent('SocialResult', (v) => (v as { op: string }).op === 'PartyAccept')).value as { ok: boolean; detail: string };
  assert.equal(acc.ok, true, `Bob joined the party (${acc.detail})`);
  await sync();
  assert.equal(stored()?.levelProgress?.progress, 1, 'the party join leaves the stored progress alone');

  rise(32, 2);
  await sync();
  seen.push(stored()?.levelProgress?.progress ?? -1);

  // Into another cell, the friend following.
  a.sendCellChange('1,0', 8192 + 100, 100, 0);
  await a.waitEvent('PlayerCellChange', (v) => (v as { id: number }).id === aId);
  await sync();
  assert.equal(stored()?.levelProgress?.progress, 2, 'the cell change leaves the stored progress alone');

  rise(33, 3);
  await sync();
  seen.push(stored()?.levelProgress?.progress ?? -1);

  assert.deepEqual(seen, [1, 2, 3], 'every rise moved the stored progress forward, by one');
  assert.deepEqual(stored()?.levelProgress, { progress: 3, attributes: { strength: 3, willpower: 0 }, specializations: { combat: 3, magic: 0 } });
  assert.equal(stored()?.skills?.longblade, 33);
  // Nothing the server sent the trainer mid-session carries skills or level counters: there is
  // no path that could put an older copy over the client's own.
  const carriers = a.inbox.events.filter((e) => /"(levelProgress|skills|attributeIncreases)"/.test(JSON.stringify(e.value ?? null)));
  assert.equal(carriers.length, 0, `no event carried level counters back: ${carriers.map((e) => e.name).join(', ')}`);

  // Relog: the Welcome hands back the latest counters.
  a.close();
  await a.closed;
  a = await TestClient.connect(server.port);
  const w = await a.joinExisting('Alice');
  const rec = w['playerRecord'] as { stats: { skills: Record<string, number>; level: number;
    levelProgress?: { progress: number; attributes?: Record<string, number>; specializations?: Record<string, number> } } };
  assert.equal(rec.stats.skills.longblade, 33, 'Long Blade comes back at 33');
  assert.deepEqual(rec.stats.levelProgress, { progress: 3, attributes: { strength: 3, willpower: 0 }, specializations: { combat: 3, magic: 0 } },
    'the level progress and the skill-up counters come back as last declared');
  a.close();
});
