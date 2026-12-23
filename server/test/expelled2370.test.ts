// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2370: THROWN OUT OF THE GUILD, AND THE FRIENDS GO ON WITH ITS ERRANDS. One of three struck a guild brother. The leader
// hands an errand in, both friends' journals say it is done, and the points and the rank went to the one in good standing alone: taken back
// a day later, the other could never have them. The real server, the simulator scripted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, type Friend } from './partygroup';

const GUILD = 'imperial legion';
const TABLES = {
  'story-kills.json': {}, 'story-talk.json': {},
  'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
  'phase-quests.json': { il_job: { name: 'j', kind: 'faction', stages: [10, 50, 100], branches: [100], standing: { 50: { rep: { [GUILD]: 5 } }, 100: { rep: { [GUILD]: 10 }, raise: [GUILD] } } } },
};
type Standing = { rank: number; reputation?: number; expelled?: boolean };

test('2370: what an errand gives with the guild waits for a friend who is thrown out, over their amends and a login', async (t) => {
  const w = await groupWorld(t, {}, undefined, TABLES);
  const a = await w.join('Leader'), b = await w.join('Soldier'), c = await w.join('Outcast');
  w.party(a, b, c);
  const doc = (f: Friend) => w.server.playerStore.getCached(f.charId) as unknown as { factions?: Record<string, Standing>; journal?: Record<string, number> } | undefined;
  const of = (f: Friend): Standing | undefined => doc(f)?.factions?.[GUILD];
  const step = async (n: number, by: Friend[]): Promise<void> => {
    for (const f of [a, b, c]) w.awake(f);
    for (const f of by) f.c.sendEvent('JournalEntry', { questId: 'il_job', index: n });
    await until(() => [a, b, c].every((f) => doc(f)?.journal?.['il_job'] === n), `all three at ${n}`);
  };
  for (const f of [a, b, c]) f.c.sendEvent('FactionUpdate', { factionId: GUILD, rank: 2, reputation: 20, expelled: false });
  await step(10, [a, b, c]);
  c.c.sendEvent('FactionUpdate', { factionId: GUILD, rank: 2, reputation: 20, expelled: true });
  await until(() => of(c)?.expelled === true, 'thrown out');

  await step(50, [a]);
  await step(100, [a]);
  assert.deepEqual(of(b), { rank: 3, reputation: 35, expelled: false }, 'the one in good standing, as ever');
  assert.deepEqual(of(c), { rank: 3, reputation: 35, expelled: true }, 'the one thrown out has it too, and is out');
  await until(() => eventsOf(c.c, 'FactionUpdate').length === 2, 'their page is told');
  assert.deepEqual(eventsOf(c.c, 'FactionUpdate'), [{ factionId: GUILD, rank: 2, reputation: 25 }, { factionId: GUILD, rank: 3, reputation: 35 }],
    'the figures as they are, and nothing about being out: that is the page\'s own to say');

  // The page has them and says what it holds; the amends are made; the next login.
  c.c.sendEvent('FactionUpdate', { factionId: GUILD, rank: 3, reputation: 35, expelled: true });
  c.c.sendEvent('FactionUpdate', { factionId: GUILD, rank: 3, reputation: 35, expelled: false });
  await until(() => of(c)?.expelled === false, 'taken back');
  assert.deepEqual(of(c), of(b), 'no worse off than the friend beside them');
  c.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === c.name), 'gone');
  const back = await w.join(c.name, true);
  await settle(100);
  assert.deepEqual(of(back), { rank: 3, reputation: 35, expelled: false });
});
