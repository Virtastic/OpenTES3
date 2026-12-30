// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 1797): TEN FRIENDS, ONE EVENING. The group tests of 680 to 1140 play three; a party holds
// six, so ten friends are two parties side by side. What only shows with that many.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { TestClient } from './helpers';
import { contentRef, eventsOf, groupWorld, GROUP_CELL as CELL, settle, until, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', P = 'c:60:1', FAR = '40,40', INN = 'balmora, council club';
const NAMES = ['Avis', 'Brannoc', 'Cyra', 'Dralas', 'Elone', 'Fathis', 'Galur', 'Hlava', 'Idros', 'Jeanne'];
const REFS = { [CELL]: { 'c:50:0': { id: 'townsman' }, 'c:60:0': { id: 'lost pilgrim' } } };
const GEAR = [{ id: 'ebony_broadsword', n: 1 }, { id: 'gold_001', n: 100 }];
const tag = (w: GroupWorld, f: Friend, cell = CELL) => w.server.world.avatarPhaseKey(f.me, cell);
const copies = (w: GroupWorld, ref: string, cell = CELL) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === ref && v.state === 'live');
const journal = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.journal ?? {};
const gives = (f: Friend) => eventsOf(f.c, 'AdminGive').filter((g) => g['recordId'] === 'gold_001');
const each = <T>(fs: Friend[], of: (f: Friend) => T): Record<string, T> => Object.fromEntries(fs.map((f) => [f.name, of(f)]));
const same = <T>(fs: Friend[], v: T): Record<string, T> => each(fs, () => v);

async function friends(t: TestContext, n: number, config: Record<string, unknown> = {}): Promise<{ w: GroupWorld; f: Friend[] }> {
  const w = await groupWorld(t, { limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 1000 }, ...config }, REFS);
  const f: Friend[] = [];
  for (const name of NAMES.slice(0, n)) f.push(await w.join(name));
  return { w, f };
}

test('finding 1797: a party of six takes a quest: each is paid as a helper for every friend who takes it, the rule of today', async (t) => {
  const { w, f } = await friends(t, 6);
  w.party(f[0]!, ...f.slice(1));
  await settle();
  for (const p of f) p.c.sendEvent('JournalEntry', { questId: 'q_ten', index: 10 });
  await until(() => f.every((p) => journal(w, p)['q_ten'] === 10), 'all have the quest');
  await until(() => f.every((p) => gives(p).length >= 5), 'all are paid');
  await settle(300);
  // Two friends: 40 each. The release's gate plans hold this rule for parties of four (questcredit, s996); see the finding.
  assert.deepEqual(each(f, (p) => gives(p).map((g) => g['count'])), same(f, [40, 40, 40, 40, 40]));
  // The next step is another one.
  f[0]!.c.sendEvent('JournalEntry', { questId: 'q_ten', index: 20 });
  await until(() => f.every((p) => journal(w, p)['q_ten'] === 20), 'the step counts for all six');
});

test('finding 1797: with helperGold = "step" each of the six is paid once', async (t) => {
  const { w, f } = await friends(t, 6, { rules: { helperGold: 'step' } });
  w.party(f[0]!, ...f.slice(1));
  await settle();
  for (const p of f) p.c.sendEvent('JournalEntry', { questId: 'q_ten', index: 10 });
  await until(() => f.every((p) => journal(w, p)['q_ten'] === 10), 'all have the quest');
  await until(() => f.every((p) => gives(p).length >= 1), 'all are paid');
  await settle(500);
  assert.deepEqual(each(f, (p) => gives(p).map((g) => g['count'])), same(f, [40]));
});

test('ten friends, two parties: the fight, the body, a friend who leaves, a leader who drops, the escort, the door', async (t) => {
  const { w, f } = await friends(t, 10);
  const one = f.slice(0, 6), two = f.slice(6);
  w.party(one[0]!, ...one.slice(1));
  assert.equal(w.server.social.partyInvite(one[0]!.me, two[0]!.me.accountKey), 'party_full');
  w.party(two[0]!, ...two.slice(1));
  await settle(400);

  // One of the first party is far away when it starts, one of the second leaves in the middle.
  const far = one[5]!, quits = two[3]!;
  await w.walk(far, FAR);
  await settle(1800);
  for (const p of f) if (p !== far) w.blow(p, 50);
  await until(() => w.server.forks.size === 2, 'a fight for each party');
  await settle(400);
  assert.equal(copies(w, X).length, 2, 'two copies for ten');
  for (const g of [one.slice(0, 5), two]) assert.equal(new Set(g.map((p) => tag(w, p))).size, 1, 'a party in one world');
  w.server.social.partyLeave(quits.me.accountKey);

  // The leader of the six drops out in the middle and comes back.
  const lead = one[0]!;
  lead.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === lead.charId), 'the leader is gone');
  await settle(2300);
  const back = await TestClient.connect(w.server.port);
  t.after(() => back.close());
  await back.joinExisting(lead.name);
  back.sendEvent('ChargenComplete', {});
  back.sendCellChange(CELL, 4096, 4096, 0);
  const me = () => w.server.roster.inWorld().find((p) => p.name === lead.name && p.cellKey === CELL);
  await until(() => me() !== undefined, 'the leader is back');
  Object.assign(lead, { c: back, me: me()!, id: me()!.id });
  w.awake(lead);
  await settle(2300);
  const near = one.slice(0, 5), stay = two.slice(0, 3);
  assert.equal(new Set(near.map((p) => tag(w, p))).size, 1, 'the leader is in the fight again');

  // Both fall. Everybody who was there has a body of their own with everything on it.
  for (const k of w.server.forks.all().filter((x) => x.members.length > 1)) {
    const killer = f.find((p) => p !== quits && k.members.includes(p.charId))!;
    w.copyDies(k.phase, 50, killer);
    await settle(100);
    w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, vphase: k.phase, contents: GEAR });
  }
  await settle(500);
  const fact = (p: Friend) => w.server.playerStore.getCached(p.charId)?.facts?.[CELL]?.[X]?.t;
  assert.deepEqual(each([...near, ...stay], fact), same([...near, ...stay], 'dead'));
  assert.equal(fact(far), undefined, 'he lives for the one who was far away');
  for (const p of [...near, ...stay]) { p.c.inbox.events.length = 0; p.c.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: [] }); }
  await settle(500);
  assert.deepEqual(each([...near, ...stay], (p) => (eventsOf(p.c, 'ContainerState').pop()?.['items'] as { id: string }[] | undefined)?.map((i) => i.id)),
    same([...near, ...stay], GEAR.map((g) => g.id)));

  // One of the six walks a quest NPC with the others behind, and all go through a door.
  assert.equal(w.server.world.onEscortOrder?.(near[1]!.me, CELL, CELL, P), 'forked');
  await settle(400);
  assert.equal(copies(w, P).length, 1);
  const K = copies(w, P)[0]!.phase;
  await Promise.all([...near, ...stay].map((p) => w.walk(p, INN)));
  w.peer.sendEvent('ActorCellChange', { cellKey: CELL, epoch: w.epoch, ref: contentRef(60), vphase: K, toCellKey: INN, x: 10, y: 10, z: 0, rotZ: 0 });
  await until(() => copies(w, P, INN).length === 1, 'he came through the door');
  await settle(2300);
  for (const p of near) assert.equal(tag(w, p, INN), copies(w, P, INN)[0]!.phase, `${p.name} stands with him`);
  for (const p of stay) assert.notEqual(tag(w, p, INN), copies(w, P, INN)[0]!.phase, `${p.name} does not`);
});
