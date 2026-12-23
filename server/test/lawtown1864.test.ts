// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: THE LAW IN A TOWN FULL OF STRANGERS. Twenty characters round two guards, on the real server with the script classes on,
// the simulator scripted. One steals and pays, one is a murderer on purpose who tries to put it on a newcomer. What do the others notice?
// Findings 1863 (a greeting stopped the arrest) and 1864 (a second guard after the fine was paid) are here in passing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL, type Friend } from './partygroup';

const G1 = 300, G2 = 301;

test('twenty strangers and two guards: only who broke the law meets it, and once it is paid nobody comes for more', async (t) => {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } });
  const us: Friend[] = [];
  for (let i = 0; i < 20; i++) us.push(await w.join(`Townsman${String.fromCharCode(65 + i)}`));
  const [thief, killer, newcomer] = us as [Friend, Friend, Friend], honest = us.slice(2);
  const bounty = (f: Friend): number => w.server.playerStore.getCached(f.charId)?.bounty ?? 0;
  const arrests = (f: Friend): number => eventsOf(f.c, 'PlayerArrest').length;
  const fence = async (): Promise<void> => { // the simulator's words so far have been read, and what they caused was sent
    const mark = `fence ${Math.random()}`;
    w.peer.sendEvent('ChatSend', { text: mark, channel: 'global' });
    await newcomer.c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === mark);
    await settle(100);
  };
  const holds = (index: number): unknown[] => eventsOf(w.peer, 'ActorAI').filter((e) => (e['ref'] as ReturnType<typeof contentRef>).__refnum.index === index && e['hold'] === true);

  // A theft; both guards saw it and set out.
  thief.c.sendEvent('CrimeUpdate', { bounty: 100, base: 0, kind: 'theft', oseq: 1 });
  await until(() => bounty(thief) === 100, 'wanted');
  for (const g of [G1, G2]) w.peer.sendEvent('ActorDisposition', { ref: contentRef(g), cellKey: CELL, epoch: w.epoch, ap: { t: 0, ch: thief.id } });
  await fence();
  // Everybody else greets the first one.
  for (const f of honest) f.c.sendEvent('DialogueLock', { ref: contentRef(G1), cellKey: CELL, want: true });
  await until(() => honest.every((f) => eventsOf(f.c, 'DialogueLockResult').length > 0), 'answers');
  assert.ok(honest.every((f) => eventsOf(f.c, 'DialogueLockResult')[0]!['granted'] === true), 'he answers all of them');
  assert.equal(holds(G1).length, 0, 'finding 1863: and walks on');
  for (const f of honest) f.c.sendEvent('DialogueLock', { ref: contentRef(G1), cellKey: CELL, want: false });

  // He arrives. The fine is paid; the second one arrives before the simulator has heard.
  w.peer.sendEvent('PlayerArrest', { id: thief.id, guard: contentRef(G1) });
  await thief.c.waitEvent('PlayerArrest');
  const before = arrests(thief);
  thief.c.sendEvent('CrimeUpdate', { bounty: 0, base: 100, oseq: 2 });
  await until(() => bounty(thief) === 0, 'paid');
  await w.peer.waitEvent('CrimeCleared');
  w.peer.sendEvent('PlayerArrest', { id: thief.id, guard: contentRef(G2) });
  await fence();
  assert.equal(arrests(thief), before, 'finding 1864: nobody is arrested who owes nothing');

  // Murder after murder, and lies about it.
  for (let i = 1; i <= 3; i++) {
    w.peer.sendEvent('PlayerCrime', { id: killer.id, bounty: 1000, kind: 'murder' });
    await until(() => bounty(killer) === 1000 * i, `murder ${i}`);
  }
  killer.c.sendEvent('PlayerCrime', { id: newcomer.id, bounty: 1000, kind: 'murder' });
  killer.c.sendEvent('PlayerArrest', { id: newcomer.id, guard: contentRef(G1) });
  w.peer.inbox.events.length = 0;
  killer.c.sendEvent('ActorAI', { ref: contentRef(G1), cellKey: CELL, epoch: 0, combat: newcomer.id, crime: true, pursue: true });
  await settle(300);
  await fence();
  assert.equal(eventsOf(w.peer, 'ActorAI').filter((e) => e['combat'] !== undefined).length, 0, 'nobody sets a guard on somebody else');
  w.peer.sendEvent('PlayerArrest', { id: killer.id, guard: contentRef(G1) });
  await killer.c.waitEvent('PlayerArrest');

  // The murderer leaves with it and comes back with it, and pays in another town.
  killer.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === killer.name), 'gone');
  const back = await w.join(killer.name, true);
  assert.equal(back.me.bounty, 3000, 'still wanted after a login');
  await w.walk(back, '30,30');
  w.peer.sendEvent('PlayerArrest', { id: back.id, guard: contentRef(400) });
  await back.c.waitEvent('PlayerArrest');
  back.c.sendEvent('CrimeUpdate', { bounty: 0, base: 3000, oseq: 1 });
  await until(() => bounty(back) === 0, 'paid elsewhere');

  // And all the others: nothing.
  for (const f of honest) {
    assert.equal(bounty(f), 0, `${f.name} owes nothing`);
    const law = f.c.inbox.events.map((e) => e.name).filter((n) => n === 'PlayerCrime' || n === 'PlayerArrest' || n === 'CrimeUpdate' || n === 'CrimeCleared');
    assert.deepEqual(law, [], `${f.name} heard of no crime`);
  }
});
