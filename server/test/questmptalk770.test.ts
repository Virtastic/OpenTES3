// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 770: THE NPC THEY HAD TALKED TO STOOD STILL FOR MINUTES. The sim peer holds an NPC in its place while
// somebody talks to it. When the talk itself moved the player's quest on, the NPC's body was filed under a
// new key (findings 342, 682, 765), and the end of the talk let go of the old one, which was nobody any more.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, evs, questWorld, settle, type Body } from './questmpworld';

type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;
const NPC = 80, OTHER = 81;

/** The bodies the peer holds still, the way variants.lua keeps them: a rehome renames the body. */
const parked = (w: World): string[] => {
  const held = new Set<string>();
  for (const e of w.peer.inbox.events) {
    const v = e.value as Body, name = `${v['phase']}`;
    if (e.name === 'VariantRehome' && v['ref'] === K(NPC) && held.delete(name)) held.add(`${v['toPhase']}`);
    if (e.name !== 'ActorAI' || v['hold'] === undefined || JSON.stringify(v['ref']) !== JSON.stringify(R(NPC))) continue;
    if (v['hold'] === true) held.add(`${v['vphase']}`); else held.delete(`${v['vphase']}`);
  }
  return [...held];
};
const talk = async (p: Who, want: boolean): Promise<void> => { p.c.sendEvent('DialogueLock', { ref: R(NPC), cellKey: CELL, want }); await settle(150); };

for (const [what, before] of [
  ['set down by their quest', async (w: World, p: Who) => { p.c.sendEvent('ActorAI', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, position: { x: 4300, y: 4300, z: 10, rotZ: 0 } }); p.c.sendEvent('ScriptEffect', { ref: R(NPC), cellKey: CELL, kind: 'move', args: { x: 4300, y: 4300, z: 10, rotZ: 0 }, script: '@dialogue:npc80' }); }],
  ['who walks with them', async (_w: World, p: Who) => { await talk(p, true); p.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(NPC), follow: p.id }); await settle(150); await talk(p, false); }],
] as const) {
  test(`an NPC ${what} is let go when the talk that moved the quest on is over`, async (t) => {
    const w = await questWorld(t, { [NPC]: 'npc80', [OTHER]: 'npc81' }, { tables: { 'actor-homes.json': { [CELL]: { [`c:${NPC}:0`]: 1, [`c:${OTHER}:0`]: 1 } } } });
    const bo = await w.join('Bo');
    await before(w, bo);
    await settle(300);
    await w.reread();
    const old = w.server.world.playerPhaseKey?.(bo.charId, CELL);
    await talk(bo, true);
    assert.deepEqual(parked(w), [old], 'held while they talk');
    bo.c.sendEvent('ObjectEnabled', { ref: R(OTHER), cellKey: CELL, enabled: false, script: '@dialogue:npc80' }); // the line's result
    await settle(300);
    const now = w.server.world.playerPhaseKey?.(bo.charId, CELL);
    assert.notEqual(now, old, 'their world has moved on');
    assert.deepEqual(parked(w), [now], 'still held, the same body');
    await talk(bo, false);
    assert.deepEqual(parked(w), [], 'and let go at the end');
  });
}
