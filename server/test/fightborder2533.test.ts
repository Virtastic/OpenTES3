// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3543 (finding 2533): a private fight at an outdoor cell border. The copy that steps over it stays filed under the
// cell the fight began in; what a page says of it in the cell it sees it in is about that copy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';
import { TestClient } from './helpers';
import { hashPeerToken } from '../src/peers/remotepeer';
import { isPeerTriageLine } from '../src/core/triage';
import { helpFor } from '../src/net/admin/help';
import { withPeerVariants, type Variant } from '../src/phase/variants';

const NEXT = '1,0', X = 'c:50:1';
const EAST = 'east-peer-token-0123456789';
const ON = { rules: { fightsOverBorders: true } };
/** What the simulator was last told of this player's body: its key, and those of the cells beside it. */
const lastTag = (w: GroupWorld, f: Friend, peer: TestClient = w.peer): unknown[] => {
  const e = peer.inbox.events.filter((x) => (x.name === 'AvatarPhase' || x.name === 'PlayerCellChange') && (x.value as Body)['id'] === f.id).pop()?.value as Body | undefined;
  return [e?.['phase'], e?.['beside']];
};
const hit = (index: number, cellKey: string) => ({ target: { ref: contentRef(index), cellKey }, damage: { health: 5 }, strength: 1, sourceType: 'melee', successful: true });

test('a blow on the copy seen over the border reaches the copy, a stranger\'s does not', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), d = await w.join('Dralas');
  await settle();
  w.blow(a, 50);
  await settle(300);
  const f = w.server.forks.all()[0]!;
  w.peer.inbox.events.length = 0;
  a.c.sendEvent('CombatHit', hit(50, NEXT));
  d.c.sendEvent('CombatHit', hit(50, NEXT));
  await settle(300);
  const hits = eventsOf(w.peer, 'CombatHit').map((h) => [h['attackerId'], h['vphase'], (h['target'] as Body)['cellKey']]);
  assert.deepEqual(hits.filter((h) => h[0] === a.id), [[a.id, f.phase, CELL]], 'Avis strikes their own opponent');
  assert.equal(hits.some((h) => h[0] === d.id && h[1] !== undefined), false, 'Dralas has no fight here');
});

test('the body that fell over the border is searched where it lies, by its killer only', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), d = await w.join('Dralas');
  await settle();
  w.blow(a, 50);
  await settle(300);
  const f = w.server.forks.all()[0]!;
  w.peer.inbox.events.length = 0;
  w.copyDies(f.phase, 50, a);
  await w.peer.waitEvent('ContainerSeedAsk');
  w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, vphase: f.phase, contents: [{ id: 'iron dagger', n: 1 }] });
  await settle(400);
  assert.deepEqual(w.server.world.viewerFacts?.(a.charId, CELL)?.[X], { t: 'dead' }, 'the kill counts');
  for (const [who, found] of [[a, ['iron dagger']], [d, []]] as const) {
    who.c.inbox.events.length = 0;
    who.c.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: NEXT, contents: [] });
    await settle(300);
    const items = ((eventsOf(who.c, 'ContainerState').pop()?.['items'] ?? []) as { id: string }[]).map((i) => i.id);
    assert.deepEqual(items, found, who.name);
  }
});

test('the simulator is told which copies are filed where they go: an escort is, a fight is not', () => {
  const v = (refKey: string, more: Partial<Variant>): Variant => ({ refKey, phase: 'K', state: 'live', ...more }) as Variant;
  const body: Record<string, unknown> = { cellKey: CELL, enabled: [], disabled: [], deaths: [] };
  withPeerVariants(body, [v('c:1:1', { combat: 3 }), v('c:2:1', { kind: 'escort' }), v('c:3:1', { kind: 'rest' })], ['K']);
  assert.deepEqual((body['variants'] as { ref: string; roams?: true }[]).map((r) => [r.ref, r.roams]), [['c:1:1', undefined], ['c:2:1', true], ['c:3:1', true]]);
});

test('[rules] fightsOverBorders: a step over the border and the body still has the key of its fight; a stranger beside them has none', async (t) => {
  const w = await groupWorld(t, ON);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), d = await w.join('Dralas');
  w.party(a, b);
  await settle();
  w.blow(a, 50);
  await settle(300);
  const f = w.server.forks.all()[0]!;
  assert.deepEqual(lastTag(w, a), [f.phase, undefined], 'in the cell of the fight: its own key, nothing beside');
  for (const p of [a, b, d]) await w.walk(p, NEXT);
  await settle(300);
  for (const p of [a, b]) assert.deepEqual(lastTag(w, p), ['base', [f.phase]], `${p.name} goes on with the fight`);
  assert.deepEqual(lastTag(w, d), ['base', undefined], 'Dralas meets nobody of it');
  await w.walk(a, CELL);
  await settle(300);
  assert.deepEqual(lastTag(w, a), [f.phase, undefined], 'and back');
});

test('[rules] fightsOverBorders: a fight that begins across the border: the body beside it is told at once', async (t) => {
  const w = await groupWorld(t, ON);
  const a = await w.join('Avis'), d = await w.join('Dralas');
  await w.walk(a, NEXT);
  await w.walk(d, NEXT);
  await settle(300);
  w.blow(a, 50);
  await settle(300);
  const f = w.server.forks.all()[0]!;
  assert.deepEqual(lastTag(w, a), ['base', [f.phase]]);
  assert.deepEqual(lastTag(w, d), ['base', undefined]);
});

test('[rules] fightsOverBorders, two simulators: a party begins and ends, and the one next door hears it too', async (t) => {
  const w = await groupWorld(t, { ...ON, simPeer: { warmSpare: false, regions: [{ id: 'world', rects: [[-100, -100, 0, 100]] }, { id: 'east', rects: [[1, -100, 100, 100]] }],
    remotePeers: [{ key: 'east', account: 'peer-east', tokenSha256: hashPeerToken(EAST) }] } });
  const east = await TestClient.simPeer(w.server.port, EAST, 'peer-east');
  t.after(() => east.close());
  east.sendCellChange(NEXT, 12_288, 4096, 0);
  await east.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === NEXT);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  await settle();
  w.blow(a, 50);
  await settle(300);
  w.copyDies(w.server.forks.all()[0]!.phase, 50, a); // Avis's story alone now differs in the first cell
  await settle(400);
  for (const p of [a, b]) await w.walk(p, NEXT);
  await settle(300);
  const both = (): string => JSON.stringify([east, w.peer].map((p) => lastTag(w, b, p)[1] ?? null));
  assert.equal(both(), '[null,null]', 'Brannoc has nothing of it');
  w.party(a, b);
  const key = w.server.world.playerPhaseKey?.(a.charId, CELL);
  assert.ok(key, 'Avis has a key there');
  await until(() => both() === JSON.stringify([[key], [key]]), 'both simulators have Avis\'s key on Brannoc\'s body');
  w.server.social.partyLeave(b.me.accountKey);
  await until(() => both() === '[null,null]', 'neither has it any more');
});

test('without the switch the simulator is told what it was told before', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis');
  await settle();
  w.blow(a, 50);
  await settle(300);
  await w.walk(a, NEXT);
  await settle(300);
  assert.equal(w.peer.inbox.events.some((e) => (e.value as Body | undefined)?.['beside'] !== undefined), false);
  assert.match(helpFor('rules', 'fightsOverBorders')?.text ?? '', /Off \(default\)/);
});

test('how many phase marks the simulator uses is a line for a run, not for a real server\'s log', () => {
  assert.equal(isPeerTriageLine('[mp] phase marks in use: 12 of 256'), true);
});
