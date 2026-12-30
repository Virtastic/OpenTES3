// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3866 (finding 3865): two friends of one party go through a door at the same moment, each with somebody who follows them. The
// simulator sends the two followers after them one by one, and by then neither player stands in the room any more. The first
// crossing changes the name of the world they shared there, and the second follower's own player was never told that he came.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, contentRef, eventsOf, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', Y = 'c:51:1', STREET = '6,7';
const REFS = { [CELL]: { 'c:50:0': { id: 'lost pilgrim' }, 'c:51:0': { id: 'hired sword' } } };
const live = (w: GroupWorld, ref: string, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === ref && v.state === 'live');
const came = (f: Friend, index: number) => eventsOf(f.c, 'ActorCellChange')
  .filter((e) => e['toCellKey'] === STREET && (e['ref'] as { __refnum?: { index: number } } | undefined)?.__refnum?.index === index).length;

for (const apart of [false, true]) {
  test(`finding 3865: ${apart ? 'one friend still in the room as the first follower goes' : 'both friends through the door before their followers'}: each is told of the own one`, async (t) => {
    const w = await groupWorld(t, {}, REFS);
    const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
    w.party(a, b);
    await settle(300);
    assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
    assert.equal(w.server.world.onEscortOrder?.(b.me, CELL, CELL, Y), 'forked');
    await settle(2500);
    assert.deepEqual([live(w, X, CELL).length, live(w, Y, CELL).length], [1, 1]);
    const cross = async (ref: string, index: number, f: Friend) => {
      w.peer.sendEvent('ActorCellChange', { cellKey: CELL, epoch: w.epoch, ref: contentRef(index), vphase: live(w, ref, CELL)[0]!.phase,
        toCellKey: STREET, x: f === a ? 53000 : 53100, y: 61000, z: 0, rotZ: 0 });
      await settle(100);
    };
    await w.walk(a, STREET);
    if (!apart) await w.walk(b, STREET);
    await cross(X, 50, a);
    if (apart) await w.walk(b, STREET);
    await cross(Y, 51, b);
    await settle(400);
    assert.deepEqual([live(w, X, STREET).length, live(w, Y, STREET).length], [1, 1], 'both came through the door');
    assert.equal(came(a, 50), 1, 'Avis is told of the pilgrim');
    assert.equal(came(b, 51), 1, 'Brannoc is told of the sword');
    assert.equal(came(a, 51), 1, 'and Avis beside him too');
    assert.equal(came(c, 50) + came(c, 51), 0, 'a stranger in the room hears of neither');
  });
}
