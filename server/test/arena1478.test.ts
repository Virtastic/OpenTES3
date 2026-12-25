// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 1478 and 1378, found by the second reader: WHOEVER A QUEST BROUGHT IN IS DEAD AT HOME. The duellists of Vivec's
// arena come from other houses, and their death is filed where they live (server.ts relocatedDeath). The kept fight asked for it in
// the pit only: with one of them dead the order went out again on the next visit, and a beaten opponent was stood up a second time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as PIT } from './partygroup';

const FAR = '6,6', PASS = 2300, Q = 'hr_cowarddisgrace', RING = 'vivecarenascript';
const ID: Record<number, string> = { 50: 'rothis nethan', 51: 'brethas deras' }, HOME: Record<number, string> = { 50: 'vivec, the flowers of gold', 51: 'vivec, elven nations cornerclub' };
const live = (i: number) => `c:${i}:1`;

for (const [what, target, loser] of [['a duel of two others, the one struck at falls', ID[51]!, 51], ['a duel of two others, the one who strikes falls', ID[51]!, 50],
  ['the player\'s own duel', 'player', 50]] as const) {
  test(`findings 1478 and 1378: ${what}: nothing begins again`, async (t) => {
    const refs: Record<string, Record<string, { id: string; stages: string[]; ops: string[]; home?: string }>> = { [PIT]: {} };
    for (const i of [50, 51]) {
      refs[HOME[i]!] = { [`c:${i}:0`]: { id: ID[i]!, stages: [`${Q}:50`], ops: ['move', 'startcombat'] } };
      refs[PIT]![`c:${i}:0`] = { id: ID[i]!, stages: [`${Q}:50`], ops: ['move'], home: HOME[i]! };
    }
    const w = await groupWorld(t, { sharing: { scriptClasses: true } }, refs, {
      'actor-homes.json': Object.fromEntries([50, 51].map((i) => [HOME[i], { [`c:${i}:0`]: 1 }])),
      'script-classes.json': { [RING]: { run: 'client', why: ['reads-player'], attachedTo: ['common_ring_01_arena'], analysis: { journalRead: [Q], refWrites: ['startcombat'], fights: Object.values(ID) } } },
    });
    w.server.world.peerHolds = () => true;
    const a = await w.join('Avis');
    for (const i of [50, 51]) w.server.phaseFacts.set(a.charId, HOME[i]!, live(i), { t: 'moved', cell: PIT, pos: [100, 100 + i, 0], rot: [0, 0, 0] } as never);
    await until(() => w.server.world.variants.inCell(PIT).length === 2, 'both are in the pit');
    await settle(500);
    const orders = () => eventsOf(w.peer, 'ScriptOrder').filter((e) => e['kind'] === 'combat').length;
    const doc = () => w.server.playerStore.getCached(a.charId);
    a.c.sendEvent('ScriptEffect', { ref: contentRef(50), cellKey: PIT, kind: 'combat', args: { on: true, target, order: true }, script: RING } as never);
    await until(() => orders() === 1, 'the duel');
    await until(() => doc()?.calledOut !== undefined, 'it is kept');
    const v = w.server.world.variants.inCell(PIT).find((x) => x.refKey === live(loser))!;
    w.peer.sendEvent('ActorDeath', { ref: contentRef(loser), cellKey: PIT, epoch: w.epoch, deathNo: 1, vphase: v.phase, killedRecordId: ID[loser]! } as never);
    await until(() => doc()?.facts?.[HOME[loser]!]?.[live(loser)]?.t === 'dead', 'dead for them, where they live');
    await settle(PASS * 2);
    await w.walk(a, FAR);
    await settle(PASS);
    await w.walk(a, PIT);
    await settle(PASS * 3);
    assert.equal(orders(), 1, 'said again with one of them dead');
    assert.equal(doc()?.calledOut, undefined, 'and nothing of it is kept');
  });
}
