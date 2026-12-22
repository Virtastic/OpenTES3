// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 766: A SECOND NPC TOLD TO FOLLOW TOOK THE FIRST ONE AWAY. The first one's body on the sim
// peer is filed under a key made of all the player's quest facts; the second walk changes it. The body must be
// filed anew before the peer reads the cell, or it is taken down and another one put in its place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, questWorld, settle, type Body } from './questmpworld';

test('who walks with a player stays the same body when a second one joins, waits or goes', async (t) => {
  const w = await questWorld(t, { 80: 'npc80', 81: 'npc81' }, { tables: { 'actor-homes.json': { [CELL]: { [K(80)]: 1, [K(81)]: 1 } } } });
  const bo = await w.join('Bo');
  const tell = async (i: number, follow: boolean): Promise<void> => {
    bo.c.sendEvent('DialogueLock', { ref: R(i), cellKey: CELL, want: true });
    await settle(80);
    bo.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(i), ...(follow ? { follow: bo.id } : {}) });
    await settle(80);
    bo.c.sendEvent('DialogueLock', { ref: R(i), cellKey: CELL, want: false });
    await settle(120);
  };
  await tell(80, true);
  await w.reread();
  // Follows the first one's body the way the peer does (variants.lua): rehome moves it, a cell state
  // without its row takes it down.
  let read = w.peer.inbox.events.length;
  let phase = w.server.world.playerPhaseKey?.(bo.charId, CELL);
  assert.ok(((w.peerState()!['variants'] as Body[] | undefined) ?? []).some((v) => v['ref'] === K(80) && v['phase'] === phase), 'the first one walks with them');
  for (const [i, follow, what] of [[81, true, 'a second one follows'], [81, false, 'the second one waits']] as const) {
    await tell(i, follow);
    await w.reread();
    for (const e of w.peer.inbox.events.slice(read)) {
      const v = e.value as Body;
      if (e.name === 'VariantRehome' && v['ref'] === K(80) && v['phase'] === phase) phase = String(v['toPhase']);
      if (e.name !== 'WorldCellState' || v['cellKey'] !== CELL) continue;
      const row = ((v['variants'] as Body[] | undefined) ?? []).find((x) => x['ref'] === K(80) && x['phase'] === phase);
      assert.equal(row?.['follow'], bo.id, `${what}: the first one's body stays and follows`);
    }
    read = w.peer.inbox.events.length;
    assert.equal(phase, w.server.world.playerPhaseKey?.(bo.charId, CELL), `${what}: in the player's own world`);
  }
});
