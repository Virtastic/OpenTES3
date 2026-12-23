// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1586: a party belongs to the account. A friend who starts a new character stays in it, and while they walk
// down from the prison ship the leader stands in Seyda Neen. The opening is theirs alone: in the leader's world its
// ship is gone and its dock guard with it, and without him nobody opens the race window.
import test from 'node:test';
import assert from 'node:assert/strict';
import { eventsOf, GROUP_CELL as CELL, groupWorld, settle, until, type Friend } from './partygroup';
import { TestClient } from './helpers';

const GUARD = 70; // "chargen dock guard", as the leader's own script left him
const disabledFor = (f: Friend): string[] => eventsOf(f.c, 'ObjectEnabled')
  .filter((e) => e.enabled === false).map((e) => String((e.ref as { __refnum: { index: number } }).__refnum.index));

test('1586: the leader\'s world does not take the dock guard from a friend in creation, and is theirs again after it', async (t) => {
  const w = await groupWorld(t, {}, { [CELL]: { [`c:${GUARD}:0`]: { id: 'chargen dock guard' } } });
  const lead = await w.join('Lead'), mate = await w.join('Mate');
  w.server.playerStore.update(lead.charId, (d) => { d.facts = { [CELL]: { [`c:${GUARD}:0`]: { t: 'disabled' } } }; });
  mate.me.inChargen = true; // a new character on the same account
  w.party(lead, mate);
  await settle(2_500); // the 2 s pass that says who follows whom
  assert.deepEqual(disabledFor(mate), [], 'the guard stands for them');
  mate.me.inChargen = false;
  await until(() => disabledFor(mate).length > 0, 'out of the office they are in the leader\'s world');
});

test('1586: nobody follows a leader who is making a new character, and a quest step beside them is not theirs', async (t) => {
  const w = await groupWorld(t, {}, { [CELL]: { [`c:${GUARD}:0`]: { id: 'somebody' } } });
  const lead = await w.join('Lead'), mate = await w.join('Mate');
  lead.me.inChargen = true;
  w.party(lead, mate);
  assert.equal(w.server.quests.creditEligible(mate.me, lead.me), false);
  assert.equal(w.server.quests.creditEligible(lead.me, mate.me), true);
  await settle(2_500);
  assert.equal(eventsOf(mate.c, 'PhaseShift').filter((e) => e.reason === 'joined').length, 0);
});

// The captain's door sets CharGenState to -1 (only with the package for Caius in the pack) and opens in the same
// breath, so the report and the step into the town come in either order.
for (const slot of ['a new slot', 'a slot that was there already'] as const) {
  for (const order of ['report first', 'step first'] as const) {
    test(`1586: out of creation the friend is in the leader's world at once, not before (${slot}, ${order})`, async (t) => {
      const w = await groupWorld(t, {}, { [CELL]: { [`c:${GUARD}:0`]: { id: 'chargen dock guard' } } });
      const lead = await w.join('Lead'), mate = await w.join('Mate');
      w.server.playerStore.update(lead.charId, (d) => { d.facts = { [CELL]: { [`c:${GUARD}:0`]: { t: 'disabled' } } }; });
      const conn = mate.me.peer as unknown as { provisionalCharId?: string; creationInProgress: boolean };
      mate.me.inChargen = true; conn.creationInProgress = true;
      if (slot === 'a new slot') conn.provisionalCharId = mate.charId;
      w.party(lead, mate);
      const joined = (): number => eventsOf(mate.c, 'PhaseShift').filter((e) => e.reason === 'joined').length;
      await settle(2_500);
      assert.equal(joined(), 0, 'not while the papers are unsigned');
      // Just after a 2 s pass, so that the next one cannot be what brings them in.
      const social = w.server.social as unknown as { sweepAwayLeads: () => void };
      const sweep = social.sweepAwayLeads.bind(social);
      await new Promise<void>((r) => { social.sweepAwayLeads = () => { sweep(); r(); }; });
      const at = Date.now();
      const step = async (): Promise<void> => { await w.walk(mate, '0,1'); };
      if (order === 'report first') { mate.c.sendEvent('ChargenComplete', {}); await step(); } else { await step(); mate.c.sendEvent('ChargenComplete', {}); }
      await until(() => joined() > 0, 'in the leader\'s world', 1_000);
      assert.ok(Date.now() - at < 1_500, `took ${Date.now() - at} ms`);
      assert.equal(mate.me.inChargen, false);
      await until(() => disabledFor(mate).length > 0, 'the guard the leader sent away is gone for them too');
    });
  }
}

// Who is past creation and whose slot does not say so: from before the mark existed (the journal has the captain's entry),
// or with nothing to show for it (creation skipped). Neither may be taken for a newcomer: no credit, no shared world.
for (const [who, journal] of [['an old character without the mark', true], ['one with neither mark nor journal, whose page says it at every login', false]] as const) {
  test(`1586: ${who} is credited after a login`, async (t) => {
    const w = await groupWorld(t);
    const lead = await w.join('Lead');
    const login = async (fresh: boolean): Promise<TestClient> => {
      const c = await TestClient.connect(w.server.port);
      t.after(() => c.close());
      if (fresh) await c.joinAsNew('Mate'); else await c.joinExisting('Mate');
      if (!fresh && !journal) c.sendEvent('ChargenComplete', {});
      c.sendCellChange(CELL, 4096, 4096, 0);
      await until(() => w.server.roster.inWorld().some((p) => p.name === 'Mate' && p.cellKey === CELL), 'Mate is there');
      return c;
    };
    const mate = () => w.server.roster.inWorld().find((p) => p.name === 'Mate')!;
    const first = await login(true);
    if (journal) {
      first.sendEvent('JournalEntry', { questId: 'a1_1_findspymaster', index: 1 });
      await until(() => w.server.playerStore.getCached(mate().charId)?.journal?.['a1_1_findspymaster'] === 1, 'the entry');
    }
    first.close();
    await until(() => !w.server.roster.inWorld().some((p) => p.name === 'Mate'), 'gone');
    const c = await login(false);
    await until(() => mate().inChargen !== true, 'not a newcomer');
    w.party(lead, { c, id: mate().id, name: 'Mate', charId: mate().charId, me: mate() });
    mate().lastInputAt = mate().lastActivityAt = Date.now();
    assert.equal(w.server.quests.creditEligible(lead.me, mate()), true);
  });
}
