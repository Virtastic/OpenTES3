// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2270: THE LEADER'S STORY PUTS AWAY WHOM THE FRIEND IS WALKING BEHIND (Uryn Maren: CO_6 70 for Ana, CO_6a 40 for Bo).
// The party sees Ana's world, so the simulator is given no copy of him and drops Bo's order for the next leg (s2065 on 65b8c54f). Bo's
// script waits for "arrived". It may not wait for good: ten minutes after the order at the latest it goes on, and once the two are
// apart the next leg has a copy that walks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WALK_QUIET_MS } from '../src/phase/fork';
import { questWorld, CELL, R, K, evs, settle, type Body } from './questmpworld';

const URYN = 200;
for (const how of ['the party parts, both stay', 'the leader leaves the mine', 'the leader stays beside them'] as const) {
  test(`finding 2270: the leader's story took him away in the middle of a friend's walk; ${how}`, async (t) => {
    const w = await questWorld(t, { [URYN]: 'uryn maren' }, { config: { sharing: { scriptClasses: true }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } } });
    w.server.world.acceptScriptOrders = true;
    const a = await w.join('Ana'), b = await w.join('Bo');
    await w.party(a, b);
    let on = 0;
    (w.server.forks as unknown as { now(): number }).now = () => Date.now() + on;
    const orders = () => evs(w.peer, 'ScriptOrder').filter((o) => o['kind'] === 'ai');
    const rows = () => ((w.peerState()?.['variants'] as Body[] | undefined) ?? []).filter((v) => v['ref'] === K(URYN)).map((v) => v['phase']);
    const order = (leg: number) => b.c.sendEvent('ScriptEffect', { kind: 'ai', cellKey: CELL, ref: R(URYN), script: 'colonyuryn',
      args: { package: 'travel', x: 1000 + leg * 300, y: 2000 + leg * 100, z: 100, order: true } as never });
    const told = () => evs(b.c, 'ActorAI').filter((e) => e['done'] === true).length;
    // Before the errand he is there for nobody; the quests of the two brought him in.
    w.peer.sendEvent('ObjectEnabled', { cellKey: CELL, ref: R(URYN), enabled: false, script: 'startup' });
    await settle(300);
    for (const p of [a, b]) p.c.sendEvent('ObjectEnabled', { cellKey: CELL, ref: R(URYN), enabled: true, script: 'colonyuryn' });
    await settle(400);
    order(0);
    await w.peer.waitUntil(() => orders().length === 1 && rows().length === 1, 'he stands and is sent off', 4000);
    a.c.sendEvent('ObjectEnabled', { cellKey: CELL, ref: R(URYN), enabled: false, script: 'colonyuryn' });
    await b.c.waitUntil(() => told() === 1, 'his copy is gone and Bo\'s script goes on', 8000);
    order(1);
    await w.peer.waitUntil(() => orders().length === 2, 'the next leg', 4000);
    await settle(400);
    assert.deepEqual(rows(), [], 'in Ana\'s world he is not there: the simulator has nobody to send');
    if (how.startsWith('the party')) w.server.social.partyLeave(w.server.roster.get(b.id)!.accountKey);
    if (how.startsWith('the leader leaves')) a.c.sendCellChange('30,30', 246_000, 246_000, 0);
    await settle(5000);
    on = WALK_QUIET_MS + 1000;
    await b.c.waitUntil(() => told() === 2, 'Bo\'s script is not left waiting for good', 8000);
    if (how.endsWith('beside them')) return;
    order(2);
    await w.peer.waitUntil(() => orders().length === 3 && rows().includes(orders()[2]!['vphase']), 'apart from Ana the next leg walks', 4000);
  });
}
