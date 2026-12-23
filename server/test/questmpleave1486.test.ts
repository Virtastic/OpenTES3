// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1486: YOUR WORLD CHANGES UNDER YOUR OWN LINE. A friend is back in their own world (the party parted, the leader
// walked off), and in that moment a line of theirs sends somebody away whom the leader's world had hidden already. "Shown again",
// on its way for the change of worlds, reached the page after the line: whoever had just been sent away stood there again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, questWorld, settle, type Body } from './questmpworld';

const N = 81;
test('finding 1486: whom your line sends away as you leave the leader\'s world is gone from your screen', async (t) => {
  const w = await questWorld(t, { [N]: 'npc81' });
  w.server.world.reporterFrameMs = 300; // 10 s: they have stood in the room for longer than that
  const ada = await w.join('Ada'), bo = await w.join('Bo');
  w.server.phaseFacts.set(ada.charId, CELL, K(N), { t: 'disabled' });
  const of = (p: typeof ada) => w.server.roster.get(p.id)!;
  assert.equal(w.server.social.partyInvite(of(ada), of(bo).accountKey), 'ok');
  assert.equal(w.server.social.partyAccept(of(bo), of(ada).accountKey), 'ok');
  await settle(500);
  const from = bo.c.inbox.events.length;
  assert.equal(w.server.social.partyLeave(of(bo).accountKey), 'ok');
  bo.c.sendEvent('ObjectEnabled', { ref: R(N), cellKey: CELL, enabled: false, script: '@dialogue:npc81' });
  await settle(500);
  assert.equal(w.fact(bo, N)?.t, 'disabled', 'the line counts');
  const told = bo.c.inbox.events.slice(from).filter((e) => e.name === 'ObjectEnabled').map((e) => (e.value as Body)['enabled']);
  assert.ok(told.includes(true), `the case is met: the change of worlds showed them (${told.join()})`);
  assert.equal(told.at(-1), false, `the last word is their own line's (${told.join()})`);
});
