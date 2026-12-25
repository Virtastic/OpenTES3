// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (companions): THE END OF AN ESCORT, alone and beside a party leader. The last line is the walker's; a
// friend on the same step is credited (docs/sp-with-friends/party-credit-rules.md), a friend who never took the
// quest and a stranger beside them are not, and neither can take the NPC over or end the walk.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Friend } from './partygroup';

const X = 'c:50:1', SHRINE = '0,1', FAR = '6,6';
const REFS = { [CELL]: { 'c:50:0': { id: 'lost pilgrim', ops: ['aifollow'], stages: ['pilgrimage:10', 'pilgrimage:20'] } } };

for (const party of [false, true]) {
  test(`an escort's end, ${party ? 'beside the party\'s leader' : 'alone'}: who is paid, and whom the NPC listens to`, async (t) => {
    const w = await groupWorld(t, {}, REFS);
    const a = await w.join('Avis'), lead = await w.join('Brannoc'), late = await w.join('Cyra'), stranger = await w.join('Dorn');
    const stage = (f: Friend) => w.server.playerStore.getCached(f.charId)?.journal?.['pilgrimage'];
    const own = (f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X];
    const live = (cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live');
    if (party) w.party(lead, a, late); // Avis walks him; Brannoc leads and is on the quest too, Cyra is not
    for (const f of [a, lead]) f.c.sendEvent('JournalEntry', { questId: 'pilgrimage', index: 10 });
    await until(() => stage(a) === 10 && stage(lead) === 10, 'both took the quest');
    await settle(300);
    assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
    await settle(300);
    const K = live(CELL)[0]!.phase;
    const walkers = party ? [a, lead, late, stranger] : [a, stranger];
    for (const f of walkers) await w.walk(f, SHRINE);
    w.peer.sendEvent('ActorCellChange', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: K, toCellKey: SHRINE, x: 4096, y: 12000, z: 0, rotZ: 0 });
    await until(() => live(SHRINE).length === 1, 'the pilgrim came along');
    await settle(300);
    assert.equal(live(SHRINE)[0]!.follow, a.id);

    // The stranger tells him to follow, then to stop: he is Avis's.
    assert.notEqual(w.server.world.onEscortOrder?.(stranger.me, CELL, SHRINE, X), 'forked');
    assert.notEqual(w.server.world.onEscortOrderEnd?.(stranger.me, X, true), true);
    await settle(300);
    assert.deepEqual(live(SHRINE).map((v) => v.follow), [a.id], 'one pilgrim, and he follows Avis');

    // "Here we are." Avis's journal, and he stays at the shrine.
    for (const f of walkers) w.awake(f);
    a.c.sendEvent('JournalEntry', { questId: 'pilgrimage', index: 20 });
    await until(() => stage(a) === 20, 'Avis is done');
    assert.equal(w.server.world.onEscortOrderEnd?.(a.me, X, true), true, 'his last line leaves him there (AiWander)');
    await until(() => stage(lead) === (party ? 20 : 10), 'the friend on the same step has it too');
    await settle(500);
    assert.equal(stage(late), undefined, 'Cyra never took the quest: still theirs to take');
    assert.equal(stage(stranger), undefined);

    // Everybody goes: he stays for Avis, and stands on his road for those who have yet to walk him.
    for (const f of walkers) await w.walk(f, FAR);
    await until(() => own(late) === undefined, 'Cyra\'s pilgrim is home', 25_000);
    for (const f of party ? [a, lead] : [a]) assert.deepEqual([own(f)?.t, (own(f) as { id?: string }).id], ['moved', undefined], `${f.name}'s stays at the shrine`);
    assert.equal(live(SHRINE).filter((v) => v.follow !== undefined).length + live(FAR).length, 0, 'and he follows nobody any more');
    assert.equal(own(stranger), undefined);
  });
}
