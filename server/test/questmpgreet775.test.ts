// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 775: THE BEATEN MAN SPEAKS TO WHO BEAT HIM, ALSO WHEN THE PARTY CHANGES IN THE FIGHT. Dandras, Karrod
// and the like greet once they are beaten, and the greeting writes the quest. A friend who came into the fight without a
// blow of their own is told that it is not theirs, one who has left that this NPC is theirs again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, R, evs, questWorld, settle } from './questmpworld';

type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;
const NPC = 80;
/** What this player's game was last told about the NPC's greeting: undefined = nothing, so it is theirs. */
const mine = (p: Who): unknown => evs(p.c, 'ForcedGreeting').at(-1)?.['mine'];
async function fight(t: test.TestContext, together = false) {
  const w = await questWorld(t, { [NPC]: 'karrod', 81: 'somebody' });
  const a = await w.join('Ada'), b = await w.join('Bo'), c = await w.join('Cy');
  if (together) await w.party(a, b);
  assert.equal(await w.blow(a, NPC), 'forked');
  const vphase = w.server.world.avatarPhaseKey(w.server.roster.get(a.id)!, CELL);
  w.peer.sendEvent('ActorFought', { ref: R(NPC), cellKey: CELL, by: a.id, vphase });
  await a.c.waitUntil(() => mine(a) === true, 'the fighter is told');
  await settle(200);
  return { w, a, b, c };
}
const leave = async (w: World, p: Who): Promise<void> => { w.server.social.partyLeave(w.server.roster.get(p.id)!.accountKey); await settle(400); };

test('finding 775: who joins in the middle of the fight is told that the greeting is not theirs', async (t) => {
  const { w, a, b, c } = await fight(t);
  assert.equal(mine(b), undefined);
  await w.party(a, b);
  await settle(300);
  assert.deepEqual([mine(a), mine(b), mine(c)], [true, false, undefined]);
});

test('finding 775: who watched and left is greeted by their own', async (t) => {
  const { w, b, c } = await fight(t, true);
  assert.equal(mine(b), false);
  await leave(w, b);
  assert.deepEqual([mine(b), mine(c)], [true, undefined]);
});

test('finding 775: the quest moves on in the fight: who comes in after that is told as well', async (t) => {
  const { w, a, b } = await fight(t);
  a.c.sendEvent('ObjectEnabled', { ref: R(81), cellKey: CELL, enabled: false, script: '@dialogue:somebody' });
  await settle(400);
  await w.party(a, b);
  await settle(300);
  assert.equal(mine(b), false);
  assert.equal('vphase' in evs(b.c, 'ForcedGreeting').at(-1)!, false, 'a player\'s game has no copies: it looked for one and did nothing');
});
