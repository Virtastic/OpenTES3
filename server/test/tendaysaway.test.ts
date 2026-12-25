// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: BACK AFTER TEN DAYS, IN THE MIDDLE OF AN ESCORT. Rina walks a quest NPC, with something of hers in his pack and something
// put down where she stood, and stops for the night. Her friends play on (the leader sees the same quest to its end, or never meets him), the server is
// started again for a new release, ten days go by. She is still in the party, and everything is where she left it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', NEXT = '0,1', FAR = '6,6', ref = contentRef(50), DAYS = 10 * 86_400_000;
const REFS = { [CELL]: { 'c:50:0': { id: 'lost pilgrim', stages: ['ms_pilgrim:10'], ops: ['disable'] } } };
const SWEEPS = 2600;
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live');
const sees = (w: GroupWorld, f: Friend, cell: string) => live(w, cell).find((v) => v.phase === w.server.world.avatarPhaseKey(f.me, cell));
const fact = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X];
const packs = (w: GroupWorld): GroupWorld => {
  w.peer.ws.on('message', () => {
    for (const e of w.peer.inbox.events.filter((x) => x.name === 'ContainerSeedAsk')) w.peer.sendEvent('ContainerOpen', { ...(e.value as object), contents: [], gold: 0 } as never);
    w.peer.inbox.events = w.peer.inbox.events.filter((e) => e.name !== 'ContainerSeedAsk');
  });
  return w;
};
let op = 0;
async function opens(f: Friend, cell: string): Promise<Record<string, number> | undefined> {
  f.c.inbox.events.length = 0;
  f.c.sendEvent('ContainerOpen', { cellKey: cell, ref, contents: [], gold: 0 });
  const st = await f.c.waitEvent('ContainerState', undefined, 2000).catch(() => undefined);
  return st && Object.fromEntries((st.value as { items: { id: string; n: number }[] }).items.map((i) => [i.id, i.n]));
}
/** The peer holds the cell somebody walks into, and says so of the copy that follows them. */
async function go(w: GroupWorld, from: string, to: string, f: Friend): Promise<void> {
  await w.walk(f, to);
  const [x, y] = to.split(',').map(Number) as [number, number];
  w.peer.sendCellChange(to, x * 8192 + 4096, y * 8192 + 4096, 0);
  const epoch = w.server.world['authority'].currentEpoch(from);
  for (const v of live(w, from).filter((c) => c.follow === f.id)) {
    w.peer.sendEvent('ActorCellChange', { cellKey: from, epoch, ref, vphase: v.phase, toCellKey: to, x: x * 8192 + 4096, y: y * 8192 + 100, z: 0, rotZ: 0 });
  }
  await until(() => w.server.world.holderOf(to) !== undefined, `the peer holds ${to}`);
  await settle(SWEEPS);
}

for (const [what, after] of [
  ['the leader never met him', async () => {}],
  ['the leader has seen the same quest to its end meanwhile', async (w: GroupWorld, a: Friend) => { w.server.phaseFacts.set(a.charId, CELL, X, { t: 'disabled' }); }],
  ['he died in the leader\'s story meanwhile', async (w: GroupWorld, a: Friend) => { w.server.phaseFacts.set(a.charId, CELL, X, { t: 'dead' }); }],
] as [string, (w: GroupWorld, a: Friend) => Promise<void>][]) {
  test(`back after ten days in the middle of an escort: ${what}`, async (t) => {
    const one = packs(await groupWorld(t, {}, REFS));
    const a = await one.join('Avis'), b = await one.join('Rina'), c = await one.join('Newt');
    for (const f of [a, c]) await one.walk(f, FAR);
    one.party(a, b, c);
    await settle(300);
    b.c.sendEvent('JournalEntry', { questId: 'ms_pilgrim', index: 5 });
    assert.equal(one.server.world.onEscortOrder?.(b.me, CELL, CELL, X), 'forked');
    await settle(300);
    await go(one, CELL, NEXT, b);
    one.server.playerStore.update(b.charId, (d) => { d.inventory = [{ id: 'ring_b', n: 1 }]; });
    await opens(b, NEXT);
    b.c.sendEvent('ContainerOpRequest', { cellKey: NEXT, ref, opId: ++op, op: 'put', itemId: 'ring_b', n: 1 });
    assert.equal(((await b.c.waitEvent('ContainerOpResult')).value as Body)['ok'], true);
    b.c.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: 'misc_com_bottle_01', cellKey: NEXT, x: 4100, y: 12300, z: 0, rotZ: 0, count: 1 });
    await b.c.waitEvent('ObjectSpawnAck');
    await settle(300);
    b.c.close();
    await until(() => !one.server.roster.inWorld().some((p) => p.charId === b.charId), 'Rina is gone');
    await settle(SWEEPS);
    await after(one, a);
    await settle(300);
    const theirs = JSON.stringify(fact(one, a));
    for (const f of [a, c]) f.c.close();
    await settle(300);
    await one.stop();
    one.peer.close();

    const now = Date.now;
    Date.now = () => now() + DAYS;
    t.after(() => { Date.now = now; });
    const two = packs(await groupWorld(t, {}, REFS, {}, one.dataDir));
    const a2 = await two.join('Avis', true), c2 = await two.join('Newt', true), b2 = await two.join('Rina', true);
    const party = two.server.social['d'].store.partyOf(b2.me.accountKey);
    assert.deepEqual([a2, c2].map((f) => two.server.social['d'].store.partyOf(f.me.accountKey)?.id), [party?.id, party?.id], 'one party still');
    assert.equal(party?.leader, a2.me.accountKey);
    await two.walk(a2, NEXT);
    b2.c.inbox.events.length = 0;
    await go(two, CELL, NEXT, b2);
    await settle(SWEEPS);
    const things = eventsOf(b2.c, 'WorldCellState').filter((s) => s['cellKey'] === NEXT).at(-1);
    assert.match(JSON.stringify(things?.['placed'] ?? things), /misc_com_bottle_01/, 'what she put down lies there');
    if (what.includes('never')) {
      await until(() => live(two, NEXT).some((v) => v.follow === b2.id), 'he follows her again', 9000);
      assert.ok(sees(two, a2, NEXT), 'and the leader sees him');
    } else {
      assert.equal(JSON.stringify(fact(two, a2)), theirs, "the leader's own story is untouched");
      await two.walk(a2, FAR);
      await until(() => live(two, NEXT).some((v) => v.follow === b2.id), 'he follows her again once the leader has gone', 9000);
    }
    assert.ok(sees(two, b2, NEXT), 'Rina sees him');
    assert.deepEqual(await opens(b2, NEXT), { ring_b: 1 }, 'with what she gave him');
    two.server.social.partyLeave(b2.me.accountKey);
    await settle(SWEEPS);
    assert.equal(sees(two, b2, NEXT)?.follow, b2.id, 'and he is hers when they part');
    await two.walk(a2, FAR);
    await until(() => JSON.stringify(fact(two, a2)) === theirs, "nothing of it is the leader's", 12_000);
    assert.equal(fact(two, c2), undefined);
  });
}
