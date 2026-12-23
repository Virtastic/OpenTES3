// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2374: THE PRICE TAKEN OFF YOUR HEAD IS PART OF THE REWARD. Habasi, Aengoth, Big Helende, Ahnassi and Larrius Varro
// pay with it. A friend credited the stage got the gold, the items and the standing, and stayed wanted. The retail tables, the
// server's own credit code, and the real server with its pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW } from './sideplan';
import { storySkip } from './storyreplay';
import { creditServer } from './creditserver';
import { buildEffectTables } from '../src/phase/effectcheck';
import { groupWorld, settle, until, eventsOf, contentRef } from './partygroup';

const TABLES = {
  'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
  'phase-quests.json': { tg_x: { name: 'x', kind: 'faction', stages: [10, 50, 100], finishing: [100], standing: { 100: { pardon: true } } } },
};

/* eslint-disable @typescript-eslint/no-explicit-any */
test('finding 2374: the retail stages that clear the hearer clear a credited friend as well', { skip: storySkip() }, async () => {
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as any;
  const { scan } = await import('../tools/scan-quests.mjs' as string) as any;
  const got = scan(defaultContentList(MW!)), tables = buildEffectTables(got.refEffects as never, got.quests as never);
  const pardons = [...tables.stageStanding!].filter(([, s]) => s.pardon === true).map(([k]) => k).sort();
  assert.deepEqual(pardons, ['romance_ahnassi:45', 'tg_balmoradefenses:100', 'tg_dartsjudgement:100', 'tg_dartsjudgement:105', 'tg_ebonystaff:100', 'tg_ebonystaff:105',
    'town_balmora:30', 'town_balmora:35'], 'the five, and nobody else');
  // From the stage before it, side by side. Where the friend's own answer decides (a choice), they hear the line themselves.
  const credited: string[] = [];
  for (const key of pardons) {
    const [q, to] = [key.split(':')[0]!, Number(key.split(':')[1])];
    const from = Math.max(...(tables.questStages.get(q) ?? []).filter((i) => i < to && !pardons.includes(`${q}:${i}`)));
    const s = creditServer(['writer', 'friend'], tables);
    s.setJournal('writer', q, from); s.setJournal('friend', q, from);
    s.crime('friend', 540);
    const stage = s.write('writer', q, to).friend!.stage;
    if (stage === to) credited.push(key);
    const bounty = (): number | undefined => (s.docOf('friend') as { bounty?: number }).bounty;
    assert.equal(bounty(), stage === to ? 0 : 540, `${key}: at ${stage}`);
    // The day after: a new crime. The same step said again, or taken again from further back, pays nothing off.
    s.crime('friend', 40);
    const later = bounty();
    s.write('writer', q, to);
    s.setJournal('friend', q, from);
    s.write('writer', q, to);
    if (stage === to) assert.equal(bounty(), 40, `${key}: once`); else assert.equal(bounty(), later);
  }
  assert.deepEqual(credited, ['romance_ahnassi:45', 'tg_balmoradefenses:100', 'town_balmora:30', 'town_balmora:35'], 'credited; Aengoth and Big Helende ask each for themselves');
});

for (const hands of ['the leader', 'the friend']) test(`finding 2374: on the real server, ${hands} hands it in: the other one and the guards hear of it, the next crime counts from nothing, a stranger stays wanted`, async (t) => {
  const w = await groupWorld(t, {}, undefined, TABLES);
  const lead = await w.join('Avis'), friend = await w.join('Brannoc'), s = await w.join('Stranger');
  w.party(lead, friend);
  const [a, b] = hands === 'the leader' ? [lead, friend] : [friend, lead]; // a hands it in, b stands beside
  const bounty = (f: typeof s): number => w.server.playerStore.getCached(f.charId)?.bounty ?? 0;
  for (const f of [a, b]) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})['tg_x'] = 50; }, 'soon');
  for (const f of [a, b, s]) w.peer.sendEvent('PlayerCrime', { id: f.id, bounty: 540, kind: 'assault' });
  await until(() => [a, b, s].every((f) => bounty(f) === 540), 'all three are wanted');
  // The one beside them stands before a guard at that moment.
  w.peer.sendEvent('PlayerArrest', { id: b.id, guard: contentRef(300) });
  await b.c.waitEvent('PlayerArrest');
  for (const f of [a, b, s]) w.awake(f);
  a.c.sendEvent('JournalEntry', { questId: 'tg_x', index: 100 });
  await until(() => w.server.playerStore.getCached(b.charId)?.journal?.['tg_x'] === 100, 'credited');
  await settle(200);
  assert.deepEqual([a, b, s].map(bounty), [540, 0, 540], 'cleared; the writer\'s own page says it for the writer');
  assert.deepEqual(eventsOf(b.c, 'CrimeUpdate').map((e) => e['bounty']), [0], 'their page is told');
  assert.equal(eventsOf(w.peer, 'CrimeCleared').filter((e) => e['byId'] === b.id).length, 1, 'and the guards let go');
  assert.equal(eventsOf(w.peer, 'CrimeUpdate').filter((e) => e['byId'] === b.id).at(-1)!['bounty'], 0);
  // A fine or a choice of jail that crossed the pardon on the line.
  assert.ok(b.me.sentenceAt !== undefined, 'the walk to the prison is explained');
  b.c.sendEvent('CrimeUpdate', { bounty: 0, base: 540, kind: 'fine', oseq: 1 });
  await settle(200);
  assert.deepEqual([bounty(b), eventsOf(b.c, 'CrimeUpdate').length], [0, 1], 'nothing owed, nothing handed back');
  w.peer.sendEvent('PlayerArrest', { id: b.id, guard: contentRef(301) });
  await settle(300);
  assert.equal(eventsOf(b.c, 'PlayerArrest').length, 0, 'and no second guard stops them'); // the first was taken out by waitEvent
  // A theft their page reported before it heard: only what is new counts.
  b.c.sendEvent('CrimeUpdate', { bounty: 575, base: 540, kind: 'theft', oseq: 2 });
  await until(() => bounty(b) === 35, 'the new theft alone');
  // It stays: the step said again, the party left, a new login.
  a.c.sendEvent('JournalEntry', { questId: 'tg_x', index: 100 });
  w.server.social.partyLeave(b.me.accountKey);
  await settle(300);
  b.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.id === b.id), 'gone', 60_000);
  const again = await w.join(b.name, true);
  await settle(500);
  assert.equal(bounty(again), 35, 'the bounty of the day after is theirs');
});

for (const choice of ['pays', 'chooses jail']) test(`finding 2374: pardoned with the guard's window open, who ${choice} three minutes later is taken at their word, once`, async (t) => {
  const { refusals } = await import('../src/core/refusals');
  const w = await groupWorld(t, { limits: { maxConnsPerIp: 32, loginPerMinPerIp: 240 } }, undefined, TABLES); // not `harness`: the walk is judged as on the live server
  const a = await w.join('Avis'), b = await w.join('Prisoner');
  w.party(a, b);
  for (const f of [a, b]) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})['tg_x'] = 50; }, 'soon');
  w.peer.sendEvent('PlayerCrime', { id: b.id, bounty: 540, kind: 'assault' });
  await until(() => b.me.bounty === 540, 'wanted');
  w.peer.sendEvent('PlayerArrest', { id: b.id, guard: contentRef(300) });
  await b.c.waitEvent('PlayerArrest');
  b.c.sendEvent('UiBusy', { busy: true });
  await settle(100);
  for (const f of [a, b]) w.awake(f);
  a.c.sendEvent('JournalEntry', { questId: 'tg_x', index: 100 });
  await until(() => b.me.bounty === 0, 'pardoned');
  const real = Date.now;
  let ahead = 0;
  Date.now = () => real() + ahead;
  t.after(() => { Date.now = real; });
  for (let i = 0; i < 9; i++) { await settle(60); ahead += 20_000; b.c.sendEvent('UiBusy', { busy: true }); }
  await settle(60);
  const said = eventsOf(b.c, 'CrimeUpdate').length, jumps = (): number => refusals.recent('prisoner').filter((e) => e.check === 'same_cell_jump').length;
  // The page owes nothing, so its fine is no change; an older one says it all the same. Twice, as after a dropped line.
  for (const oseq of [1, 2]) b.c.sendEvent('CrimeUpdate', { bounty: 0, base: 0, kind: 'fine', oseq });
  b.c.sendEvent('UiBusy', { busy: false });
  await settle(200);
  assert.deepEqual([b.me.bounty, eventsOf(b.c, 'CrimeUpdate').length - said], [0, 0], 'taken calmly');
  assert.equal(b.me.arrestBy, undefined, 'the arrest is over with its window');
  const walk = async (x: number, y: number): Promise<void> => { b.c.sendCellChange('0,0', x, y, 0); await settle(300); };
  if (choice === 'chooses jail') {
    b.c.sendEvent('UiBusy', { busy: true }); // the jail screen
    ahead += 2_000;
    await walk(7600, 7600);
    assert.equal(jumps(), 0, 'released at the prison');
    assert.deepEqual([b.me.pose?.x, b.me.pose?.y], [7600, 7600]);
    b.c.sendEvent('WorldTimeRequest', { advanceHours: 24, reason: 'rest', slept: 24 });
    await until(() => w.server.playerStore.getCached(b.charId)?.timeOffsetHours === 24, 'a day served');
    b.c.sendEvent('UiBusy', { busy: false });
    ahead += 60_000;
    await walk(600, 600);
    assert.equal(jumps(), 1, 'and that explains one walk, no more');
  }
  // Free: the next crime is a crime, and its guard an arrest.
  w.peer.sendEvent('PlayerCrime', { id: b.id, bounty: 40, kind: 'assault' });
  await until(() => b.me.bounty === 40, 'wanted again');
  w.peer.sendEvent('PlayerArrest', { id: b.id, guard: contentRef(301) });
  await until(() => eventsOf(b.c, 'PlayerArrest').length === 1, 'arrested again');
});
