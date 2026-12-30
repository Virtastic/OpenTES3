// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2270: THE LEADER'S STORY PUTS AWAY WHOM THE FRIEND IS WALKING BEHIND (Uryn Maren: CO_6 70 for Ana, CO_6a 40 for Bo).
// The party sees Ana's world, so the simulator is given no copy of him and drops Bo's order for the next leg (s2065 on 65b8c54f). Bo's
// script waits for "arrived". It may not wait for good: ten minutes after the order at the latest it goes on, and once the two are
// apart the next leg has a copy that walks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WALK_QUIET_MS } from '../src/phase/fork';
import { WalkQueue } from '../src/core/walkqueue';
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

// `reread`: who stands there for whom goes by what the simulator was last told of the cell; here it is told when it asks (questmpworld.ts).
// OT3-3369, the rest: he stands there for everybody from the start (Rigmor, whom Korst's line puts away), so once the leader's story has him
// gone, the friend's order was refused before anybody had written down that a script waits: for good, also after the two had parted.
for (const how of ['the party parts, both stay', 'the leader leaves the place', 'the leader stays beside them'] as const) {
  test(`finding 2270: ... whom everybody finds there from the start; ${how}`, async (t) => {
    const was = [WalkQueue.MAX_WAIT_MS, WalkQueue.SKIP_WAIT_MS] as const;
    t.after(() => { [WalkQueue.MAX_WAIT_MS, WalkQueue.SKIP_WAIT_MS] = was; });
    const stays = how.endsWith('beside them');
    if (stays) [WalkQueue.MAX_WAIT_MS, WalkQueue.SKIP_WAIT_MS] = [1500, 300];
    const w = await questWorld(t, { [URYN]: 'rigmor halfhand' }, { config: { sharing: { scriptClasses: true }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } } });
    w.server.world.acceptScriptOrders = true;
    const a = await w.join('Ana'), b = await w.join('Bo');
    await w.party(a, b);
    const orders = () => evs(w.peer, 'ScriptOrder').filter((o) => o['kind'] === 'ai');
    const rows = () => ((w.peerState()?.['variants'] as Body[] | undefined) ?? []).filter((v) => v['ref'] === K(URYN)).map((v) => v['phase']);
    const order = (leg: number) => b.c.sendEvent('ScriptEffect', { kind: 'ai', cellKey: CELL, ref: R(URYN), script: 'rigmorscript',
      args: { package: 'travel', x: 1000 + leg * 300, y: 2000 + leg * 100, z: 100, order: true } as never });
    const told = () => evs(b.c, 'ActorAI').filter((e) => e['done'] === true).length;
    a.c.sendEvent('ObjectEnabled', { cellKey: CELL, ref: R(URYN), enabled: false, script: 'rigmorscript' });
    await settle(200); await w.reread();
    const mate = w.server.roster.get(b.id)!;
    assert.equal(w.server.world.refPresentFor(mate, CELL, K(URYN)), false, 'Bo sees Ana\'s world, and there he is gone');
    order(0);
    await b.c.waitUntil(() => w.server.world.walkQueue.size === 1, 'the walk waits', 4000);
    assert.equal(orders().length, 0, 'nobody is sent');
    if (stays) {
      await b.c.waitUntil(() => told() === 1, 'Bo\'s script goes on', 8000);
      order(1);
      await b.c.waitUntil(() => told() === 2, 'and on, after a moment only', 8000);
    }
    if (how.startsWith('the leader leaves')) a.c.sendCellChange('30,30', 246_000, 246_000, 0);
    else w.server.social.partyLeave(mate.accountKey);
    // The one who was told already as well: the newest walk is still made, for a script that asks where he stands.
    await w.peer.waitUntil(() => orders().length === 1 && rows().includes(orders()[0]!['vphase']), 'apart from Ana he walks, a copy of Bo\'s', 10_000);
    assert.equal((orders()[0]!['args'] as Body)['x'], stays ? 1300 : 1000);
    assert.equal(w.server.world.walkQueue.size, 0);
  });
}

test('finding 2270: ... dead or put away in the friend\'s own story too: their walk is refused as before, and nothing waits', async (t) => {
  const w = await questWorld(t, { [URYN]: 'rigmor halfhand' }, { config: { sharing: { scriptClasses: true }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } } });
  w.server.world.acceptScriptOrders = true;
  const a = await w.join('Ana'), b = await w.join('Bo');
  await w.party(a, b);
  for (const p of [a, b]) p.c.sendEvent('ObjectEnabled', { cellKey: CELL, ref: R(URYN), enabled: false, script: 'rigmorscript' });
  await settle(200); await w.reread();
  b.c.sendEvent('ScriptEffect', { kind: 'ai', cellKey: CELL, ref: R(URYN), script: 'rigmorscript', args: { package: 'travel', x: 1000, y: 2000, z: 100, order: true } as never });
  await settle(500);
  assert.equal(w.server.world.walkQueue.size, 0);
  assert.equal(evs(w.peer, 'ScriptOrder').length, 0);
});

test('finding 2270: ... in the line he takes no place from the others, and his walk is forgotten after an hour', () => {
  let at = 0, away = true;
  const said: string[] = [], out: string[] = [];
  const p = (charId: string) => ({ charId, name: charId }) as never;
  const ref = (key: string) => ({ kind: 'ref', key }) as never;
  const q = new WalkQueue({ online: (c) => p(c), sees: () => true, copy: () => 'copy', away: (_p, key) => key === 'gone' && away, waiting: () => {},
    arrived: (c) => { said.push(c); }, unwalked: (c) => { said.push(`${c}: off the record`); } }, () => at);
  q.add(p('bo'), ref('gone'), CELL, () => { out.push('bo'); });
  q.add(p('cy'), ref('here'), CELL, () => { out.push('cy'); });
  q.sweep();
  assert.deepEqual([out, said, q.size], [['cy'], [], 1]);
  at = WalkQueue.MAX_WAIT_MS;
  q.sweep(); q.sweep();
  assert.deepEqual([said, q.size], [['bo', 'bo: off the record'], 1], 'told once, and still in the line');
  at = WalkQueue.KEEP_AWAY_MS;
  q.sweep();
  assert.equal(q.size, 0);
  q.add(p('bo'), ref('gone'), CELL, () => { out.push('bo'); });
  away = false;
  q.sweep();
  assert.deepEqual([out, said], [['cy', 'bo'], ['bo', 'bo: off the record']]);
});

test('finding 2270: ... somebody away does not lose his walk because the cell has no copy left for the others', () => {
  let at = 0;
  const p = (charId: string) => ({ charId, name: charId }) as never, ref = (key: string) => ({ kind: 'ref', key }) as never;
  const q = new WalkQueue({ online: (c) => p(c), sees: () => true, copy: () => 'full', away: (_p, key) => key === 'gone', waiting: () => {}, arrived: () => {} }, () => at);
  q.add(p('cy'), ref('here'), CELL, () => {});
  q.add(p('bo'), ref('gone'), CELL, () => {});
  q.sweep();
  at = WalkQueue.MAX_WAIT_MS;
  q.sweep();
  assert.equal(q.size, 1, 'one is over, the other is kept for the parting');
  assert.deepEqual([q.waits('bo', 'gone'), q.holds('bo', 'gone')], [false, true], 'and his script has been told');
});

// The second reader's two points on caa82363f.
for (const [what, back] of [['a login gives the walk again if the server has forgotten it', false], ['when they part he is sent, and it is on record', true]] as const) {
  test(`finding 2270: ... told without a step, the walk is on no record: ${what}`, async (t) => {
    const was = [WalkQueue.MAX_WAIT_MS, WalkQueue.SKIP_WAIT_MS] as const;
    t.after(() => { [WalkQueue.MAX_WAIT_MS, WalkQueue.SKIP_WAIT_MS] = was; });
    [WalkQueue.MAX_WAIT_MS, WalkQueue.SKIP_WAIT_MS] = [2500, 300];
    const w = await questWorld(t, { [URYN]: 'rigmor halfhand' }, { config: { sharing: { scriptClasses: true }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } } });
    w.server.world.acceptScriptOrders = true;
    const a = await w.join('Ana'), b = await w.join('Bo');
    await w.party(a, b);
    a.c.sendEvent('ObjectEnabled', { cellKey: CELL, ref: R(URYN), enabled: false, script: 'rigmorscript' });
    await settle(200); await w.reread();
    const record = () => w.server.playerStore.getCached(b.charId)?.walkOrders?.[K(URYN)];
    b.c.sendEvent('ScriptEffect', { kind: 'ai', cellKey: CELL, ref: R(URYN), script: 'rigmorscript', args: { package: 'travel', x: 1000, y: 2000, z: 100, order: true } as never });
    await b.c.waitUntil(() => record() !== undefined, 'on record while it waits: a restart gives it again', 2000);
    assert.notEqual(record()?.done, true);
    await b.c.waitUntil(() => evs(b.c, 'ActorAI').some((e) => e['done'] === true), 'the script goes on', 8000);
    await settle(1500);
    assert.equal(record(), undefined, 'nobody has walked: stuckrepair.ts (finding 2464) leaves alone whoever has a walk on record');
    if (!back) return;
    w.server.social.partyLeave(w.server.roster.get(b.id)!.accountKey);
    await w.peer.waitUntil(() => evs(w.peer, 'ScriptOrder').some((e) => e['kind'] === 'ai'), 'he is sent', 10_000);
    await b.c.waitUntil(() => record() !== undefined, 'on record again', 4000);
  });
}

test('finding 2270: ... a following that rests beside the leader is over with the walk: no second master when they part', async (t) => {
  const w = await questWorld(t, { [URYN]: 'rigmor halfhand' }, { config: { sharing: { scriptClasses: true }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } } });
  w.server.world.acceptScriptOrders = true;
  const a = await w.join('Ana'), b = await w.join('Bo');
  await w.party(a, b);
  a.c.sendEvent('ObjectEnabled', { cellKey: CELL, ref: R(URYN), enabled: false, script: 'rigmorscript' });
  await settle(200); await w.reread();
  const waits = () => w.server.playerStore.getCached(b.charId)?.escortWaits?.[K(URYN)];
  w.server.playerStore.update(b.charId, (d) => { (d.escortWaits ??= {})[K(URYN)] = { home: CELL, aside: true }; });
  await settle(1500);
  assert.equal(waits()?.aside, true, 'it rests while the two are together');
  b.c.sendEvent('ScriptEffect', { kind: 'ai', cellKey: CELL, ref: R(URYN), script: 'rigmorscript', args: { package: 'travel', x: 1000, y: 2000, z: 100, order: true } as never });
  await b.c.waitUntil(() => waits() === undefined, 'his script sends him on: he follows nobody any more', 4000);
  w.server.social.partyLeave(w.server.roster.get(b.id)!.accountKey);
  const rows = () => ((w.peerState()?.['variants'] as Body[] | undefined) ?? []).filter((v) => v['ref'] === K(URYN));
  await w.peer.waitUntil(() => evs(w.peer, 'ScriptOrder').some((e) => e['kind'] === 'ai') && rows().length === 1, 'one copy, and it is sent', 10_000);
  await settle(2500);
  assert.equal(rows().length, 1);
  assert.equal(rows()[0]!['follow'], undefined);
  assert.equal(waits(), undefined);
});

// The second reader's point on a04439eb8: Rigmor's home is a hut, and he was let go in the cell beside the pen's.
test('finding 2270: ... sent out of the cell where he was let go: he stands in the next one in the friend\'s own story, under his home', async (t) => {
  const HUT = 'his hut', NEXT = '1,0';
  const w = await questWorld(t, { [URYN]: 'rigmor halfhand' }, { tables: { 'phase-refs.json': { [HUT]: { [`c:${URYN}:0`]: { id: 'rigmor halfhand', ops: ['move'] } } }, 'actor-homes.json': { [HUT]: { [`c:${URYN}:0`]: 1 } } },
    config: { sharing: { scriptClasses: true }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } } });
  w.server.world.acceptScriptOrders = true;
  const a = await w.join('Ana'), b = await w.join('Bo');
  await w.party(a, b);
  w.server.phaseFacts.set(a.charId, HUT, K(URYN), { t: 'disabled' });
  w.server.phaseFacts.set(b.charId, HUT, K(URYN), { t: 'moved', cell: CELL, pos: [8000, 2000, 100], rot: [0, 0, 0] });
  await settle(500);
  assert.equal(w.server.world.contentActorCell?.(K(URYN)), HUT, 'the table is read');
  const mate = w.server.roster.get(b.id)!;
  assert.deepEqual(w.server.world.awayWithLeader(mate, CELL, K(URYN)), { cellKey: CELL, home: HUT }, 'gone for the two, there in his own story');
  b.c.sendEvent('ScriptEffect', { kind: 'ai', cellKey: CELL, ref: R(URYN), script: 'rigmorscript', args: { package: 'travel', x: 9000, y: 2000, z: 100, order: true } as never });
  const at = () => w.fact(b, URYN, HUT) as Body | undefined;
  await b.c.waitUntil(() => at()?.['cell'] === NEXT, 'he stands where he was sent', 4000);
  assert.deepEqual([at()!['t'], at()!['pos']], ['moved', [9000, 2000, 100]]);
  assert.equal(w.fact(b, URYN, CELL), undefined, 'and nothing under the cell he was let go in');
  assert.equal((w.fact(a, URYN, HUT) as Body | undefined)?.['t'], 'disabled', "Ana's story is untouched");
});
