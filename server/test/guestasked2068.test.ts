// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2068: a quest NPC follows Avis; a friend who stands by speaks to him as well and has the quest and the order from
// him too. They stop for the evening before anybody has crossed a cell border. The next day the friend is alone: he follows them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';
import { TestClient } from './helpers';

const X = 'c:50:1', Q = 'pilgrimage', FAR = '20,20';
const REFS = { [CELL]: { 'c:50:0': { id: 'lost pilgrim', stages: [`${Q}:10`, `${Q}:70`] } } };
const live = (w: GroupWorld) => w.server.world.variants.inCell(CELL).filter((v) => v.refKey === X && v.state === 'live');
const online = (w: GroupWorld, f: Friend) => w.server.roster.inWorld().some((p) => p.charId === f.charId);
const begins = async (w: GroupWorld, f: Friend) => {
  f.c.sendEvent('JournalEntry', { questId: Q, index: 10 });
  await until(() => w.server.playerStore.getCached(f.charId)?.journal?.[Q] === 10, 'the quest begins');
  return w.server.world.onEscortOrder?.(f.me, CELL, CELL, X);
};

for (const how of ['both stop for the evening', 'the friend leaves the party and goes', 'the leader leaves the party and goes'] as const) {
  test(`finding 2068: a friend who came along speaks to him too; ${how}: he follows the friend when they are back beside him`, async (t) => {
    const w = await groupWorld(t, {}, REFS);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    w.party(a, b);
    await settle(600);
    assert.equal(await begins(w, a), 'forked');
    await settle(3_000);
    assert.equal(live(w).length, 1);
    assert.equal(await begins(w, b), 'already', 'the one walk');
    await settle(3_000);
    if (how === 'both stop for the evening') {
      for (const f of [a, b]) f.c.close();
      await until(() => !online(w, a) && !online(w, b) && live(w).length === 0, 'everybody is gone', 60_000);
      await settle(3_000);
      const c = await TestClient.connect(w.server.port);
      t.after(() => c.close());
      await c.joinExisting(b.name);
      c.sendCellChange(CELL, 4096, 4096, 0);
      await until(() => online(w, b), 'the friend is back');
      b.me = w.server.roster.inWorld().find((p) => p.charId === b.charId)!; b.id = b.me.id;
    } else {
      const goes = how.startsWith('the friend') ? b : a;
      w.server.social.partyLeave(goes.me.accountKey);
      await w.walk(goes, FAR);
      // Parted 8 s after they were first seen away, looked at every 2 s: about 9 s or about 11 s after they went. Back before that they are still in the walk (finding 1186), so wait for the parting, not the clock.
      if (goes === b) { await until(() => w.server.playerStore.getCached(b.charId)?.facts?.[CELL]?.[X] === undefined, 'the walk is no longer theirs', 30_000); await w.walk(b, CELL); }
      else await settle(500);
    }
    await until(() => live(w).some((v) => v.follow === b.id && v.phase === w.server.world.avatarPhaseKey(b.me, CELL)), 'he follows the friend', 60_000);
  });
}
