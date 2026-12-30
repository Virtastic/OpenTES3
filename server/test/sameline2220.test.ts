// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2220: friends hear the same rewarding line in the same moment. Each page plays its own line and has its reward; the step of
// whoever the server heard first is credited to the others as well.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { GOLD, LOOSE, Mover, RING, everywhere, play, start, sum, tables } from './everyplace';
import { settle, until, contentRef, GROUP_CELL, type Friend } from './partygroup';
import { LINE_HOLD_MS, foldOwedGives, giveItem, giveLineItem, settleOwedGives } from '../src/core/owedgives';
import { Quests } from '../src/core/quests';

Quests.MISSED_AFTER_MS = 50; // the first seconds after a join, in which a friend's steps wait
const TOLD = LINE_HOLD_MS + 300;
const B = { pack: [{ id: GOLD, n: 100 }], chest: [] };
async function pair(t: TestContext, pack = B.pack): Promise<{ m: Mover; friend: Friend; step: () => Promise<void> }> {
  const m = await start(t, 'Mover', { warmMoves: true, opFirst: true }, { ...B, pack }), friend = await m.w.join('Friend');
  friend.c.sendEvent('JournalEntry', { questId: 'hort', index: 10 });
  const me = m.w.server.roster.inWorld().find((p) => p.name === 'Mover')!;
  m.w.party(friend, { me } as never);
  await until(() => m.w.server.playerStore.getCached(friend.charId)?.journal?.['hort'] === 10, 'the friend is on the quest');
  await settle(300);
  m.c.sendEvent('DialogueLock', { ref: contentRef(777), cellKey: GROUP_CELL, want: true } as never); // both stand before the one who says it
  await until(() => quests(m).talkingOrJustTalked(me.id), 'the talk');
  return { m, friend, step: async () => {
    friend.c.sendEvent('JournalEntry', { questId: 'hort', index: 50 });
    await until(() => m.rec()?.journal?.['hort'] === 50 || m.w.server.playerStore.getCached(friend.charId)?.journal?.['hort'] === 50, 'the step');
    await settle(50);
  } };
}
const quests = (m: Mover): Quests => (m.w.server as unknown as { quests: Quests }).quests;
const rings = async (m: Mover): Promise<{ record: number; page: number }> => ({ record: sum((await everywhere(m, [RING]))[RING]!) + LOOSE.length - (await m.taken()).length - LOOSE.length, page: m.have(RING) });

test('finding 2220: credited with a friend\'s step, and no line of one\'s own: one ring', async (t) => {
  const { m, step } = await pair(t);
  await step(); m.hear();
  assert.equal(m.have(RING), 0, 'not sent yet');
  await settle(TOLD); m.hear();
  await play(t, m, 'declare; settle; declare');
  assert.deepEqual(await rings(m), { record: 1, page: 1 });
  m.c.close();
});
test('finding 2220: both hear the line in the same moment, the friend\'s step comes first: one ring', async (t) => {
  const { m, step } = await pair(t);
  m.line = 'deaf'; // what the server says is still on its way
  await step();
  await m.quest();
  m.line = 'live'; m.hear(); await settle(TOLD); m.hear();
  await play(t, m, 'declare; settle; declare');
  assert.deepEqual(await rings(m), { record: 1, page: 1 });
  m.c.close();
});
test('finding 2220: the same, one\'s own step comes first: one ring', async (t) => {
  const { m, step } = await pair(t);
  await m.quest(); await step(); m.hear(); await settle(TOLD); m.hear();
  await play(t, m, 'declare; settle; declare');
  assert.deepEqual(await rings(m), { record: 1, page: 1 });
  m.c.close();
});
test('finding 2220: a script of one\'s own wrote the stage and gave nothing: the friend\'s ring still comes', async (t) => {
  const { m, step } = await pair(t);
  m.line = 'deaf';
  await step();
  m.one('JournalEntry', { questId: 'hort', index: 50 });
  await m.answers();
  m.line = 'live'; m.hear(); await settle(TOLD); m.hear();
  await play(t, m, 'declare; settle; declare');
  assert.deepEqual(await rings(m), { record: 1, page: 1 });
  m.c.close();
});
test('finding 2220: gone, or the server killed, while the ring waits: it is in the record once', async (t) => {
  for (const [how, own] of [['lose; back', false], ['lose; back new', false], ['kill; back new', false], ['lose; back new', true]] as const) {
    const { m, step } = await pair(t);
    m.line = 'deaf';
    await step();
    if (own) await m.quest();
    m.line = 'live';
    if (own) m.hear();
    await play(t, m, how);
    await settle(TOLD); m.hear();
    await play(t, m, 'declare; settle; declare');
    assert.deepEqual(await rings(m), { record: 1, page: 1 }, `${how}, one's own line: ${own}`);
    m.c.close();
  }
});

// NOBODY IS LEFT WITHOUT IT. What can happen in the second and a half: each time all of theirs is there in the end, and the friend's ring too
// unless their own line gave one. `own`: 'line' (the stage and its ring), 'script' (the stage alone), 'no'.
const say = (m: Mover, own: 'line' | 'script' | 'no'): void => {
  if (own === 'no') return;
  if (own === 'line') m.add(RING, 1);
  m.one('JournalEntry', { questId: 'hort', index: 50 });
  if (own === 'line') m.one('PlayerItemAcquired', { id: RING, n: 1, script: true });
  m.declare();
};
const CASES: [string, { pack?: number; own: 'line' | 'script' | 'no'; then?: (m: Mover, t: TestContext, friend: Friend) => Promise<void>; rings: number; more?: number }][] = []; // more: so many too many are allowed, never one too few
for (const own of ['line', 'script', 'no'] as const) CASES.push(
  ['had one already', { pack: 1, own, rings: 2 }],
  ['had three already', { pack: 3, own, rings: 4 }],
  ['picks one up from the floor', { own, then: async (m) => m.pick({ loose: 4711 }), rings: 2 }],
  ['is given one by staff', { own, then: async (m) => m.gift(RING, 1), rings: 2 }],
  ['puts one down', { pack: 1, own, then: async (m) => m.drop(RING, 1), rings: 1 }],
  ['ends the talk and goes through a door', { own, then: async (m, t) => { m.c.sendEvent('DialogueLock', { ref: contentRef(777), cellKey: GROUP_CELL, want: false } as never); await play(t, m, 'go house'); }, rings: 1 }],
  ['dies', { own, then: async (m) => { m.c.sendEvent('PlayerDeath', { n: 1 } as never); await m.answers(); }, rings: 1 }],
  ['loses the line', { own, then: async (m, t) => play(t, m, 'lose; back'), rings: 1 }],
  ['reloads the page', { own, then: async (m, t) => play(t, m, 'lose; back new'), rings: 1 }],
  ['is there when the server stops', { own, then: async (m, t) => play(t, m, 'stop; back new'), rings: 1 }],
  ['is there when the server is killed', { own, then: async (m, t) => play(t, m, 'kill; back new'), rings: 1, more: own === 'line' ? 1 : 0 }], // the row on disk may be older than the page's report
);
for (const [what, c] of CASES) test(`finding 2220: who ${what} while the ring waits (one's own ${c.own}) has it`, async (t) => {
  const { m, step, friend } = await pair(t, [{ id: GOLD, n: 100 }, ...(c.pack ? [{ id: RING, n: c.pack }] : [])]);
  m.line = 'deaf';
  await step();
  say(m, c.own);
  await m.answers();
  m.line = 'live'; m.hear();
  await c.then?.(m, t, friend);
  await settle(TOLD); m.hear();
  await play(t, m, 'declare; settle; declare');
  const record = (await everywhere(m, [RING]))[RING]!.pack!, page = m.have(RING);
  assert.equal(record, page);
  assert.ok(page >= c.rings && page <= c.rings + (c.more ?? 0), `${page} rings, not ${c.rings}`);
  m.c.close();
});
// Finding 2203: the line stands still for longer than the second and a half, and their own report is on it all the while.
for (const own of ['line', 'script', 'no'] as const) test(`finding 2203: the line stands still while the ring waits (one's own ${own}): one ring`, async (t) => {
  const { m, step } = await pair(t);
  const socket = (m.c.ws as unknown as { _socket: { pause(): void; resume(): void } })._socket;
  m.line = 'deaf';
  await step();
  socket.pause();
  await settle(TOLD);
  say(m, own); // what it said long ago arrives now
  socket.resume();
  await m.answers();
  m.line = 'live'; m.hear(); await settle(TOLD); m.hear();
  await play(t, m, 'declare; settle; declare');
  assert.deepEqual(await rings(m), { record: 1, page: 1 });
  m.c.close();
});
test('finding 2203: a line that does not answer: the wait has an end, once', async (t) => {
  const { m } = await pair(t);
  const me = m.w.server.roster.inWorld().find((p) => p.name === 'Mover')!;
  let done = 0;
  me.peer.whenHeard!(5_000, () => { done++; });
  await until(() => done === 1, 'the answer', 2000);
  const socket = (m.c.ws as unknown as { _socket: { pause(): void; resume(): void } })._socket;
  socket.pause();
  me.peer.whenHeard!(300, () => { done++; });
  await settle(150);
  assert.equal(done, 1);
  await settle(400);
  assert.equal(done, 2);
  socket.resume();
  await settle(150);
  assert.equal(done, 2);
  m.c.close();
});
test('finding 2220: the pack\'s report comes before the stage: never without it', async (t) => {
  for (const early of ['before the friend\'s step', 'after it']) {
    const { m, step } = await pair(t);
    m.line = 'deaf';
    const gain = (): void => { m.add(RING, 1); m.one('PlayerItemAcquired', { id: RING, n: 1, script: true }); m.declare(); };
    if (early !== 'after it') { gain(); await m.answers(); }
    await step();
    if (early === 'after it') gain();
    m.one('JournalEntry', { questId: 'hort', index: 50 });
    await m.answers(); m.line = 'live'; m.hear(); await settle(TOLD); m.hear();
    await play(t, m, 'declare; settle; declare');
    const { record, page } = await rings(m);
    t.diagnostic(`${early}: ${page}`);
    assert.equal(record, page);
    assert.ok(page >= 1 && page <= 2, `${early}: ${page}`);
    m.c.close();
  }
});
test('finding 2220: two credited lines with the same item within the wait', async (t) => {
  const q = tables['phase-quests.json'] as Record<string, unknown>, w = tables['phase-ref-effects.json'].writers as Record<string, string[]>;
  q['hort2'] = { name: 'H2', stages: [10, 50], items: { 50: { [RING]: 1 } } }; w['hort2:50'] = ['info:2'];
  t.after(() => { delete q['hort2']; delete w['hort2:50']; });
  for (const [own, n] of [[[], 2], [['hort'], 2], [['hort2'], 2], [['hort', 'hort2'], 2]] as [string[], number][]) {
    const { m, step, friend } = await pair(t);
    m.one('JournalEntry', { questId: 'hort2', index: 10 });
    friend.c.sendEvent('JournalEntry', { questId: 'hort2', index: 10 });
    await until(() => m.rec()?.journal?.['hort2'] === 10 && m.w.server.playerStore.getCached(friend.charId)?.journal?.['hort2'] === 10, 'both on the second quest');
    await m.answers();
    m.line = 'deaf';
    await step();
    friend.c.sendEvent('JournalEntry', { questId: 'hort2', index: 50 });
    await until(() => m.rec()?.journal?.['hort2'] === 50, 'the second step');
    for (const quest of own) { m.add(RING, 1); m.one('JournalEntry', { questId: quest, index: 50 }); m.one('PlayerItemAcquired', { id: RING, n: 1, script: true }); m.declare(); }
    await m.answers(); m.line = 'live'; m.hear(); await settle(TOLD); m.hear();
    await play(t, m, 'declare; settle; declare');
    const { record, page } = await rings(m);
    t.diagnostic(`own ${own.join('+') || 'none'}: ${page}`);
    assert.equal(record, page);
    assert.equal(page, n, `own ${own.join('+') || 'none'}`);
    m.c.close();
  }
});
test('finding 2220: the very next line takes the ring: it is gone once, and the credited one can be handed in when it is there', async (t) => {
  for (const own of ['line', 'no'] as const) {
    const { m, step } = await pair(t);
    m.line = 'deaf';
    await step(); say(m, own); await m.answers();
    if (own === 'line') { m.add(RING, -1); m.declare(); await m.answers(); }
    m.line = 'live'; m.hear(); await settle(TOLD); m.hear();
    if (own === 'no') { assert.equal(m.have(RING), 1, 'there to hand in'); m.add(RING, -1); m.declare(); await m.answers(); }
    await play(t, m, 'declare; settle; declare');
    assert.deepEqual(await rings(m), { record: 0, page: 0 }, own);
    m.c.close();
  }
});
test('finding 2220: six friends before the one who says it: each has the ring once, whoever of them said the line', async (t) => {
  for (const speak of [1, 3, 6]) {
    const m = await start(t, 'Mover', { warmMoves: true, opFirst: true }, B), all = [m];
    for (let i = 1; i < 6; i++) { const f = new Mover(m.w, `Friend${i}`, m.rules); await f.first(B.pack); all.push(f); }
    const P = (x: Mover) => m.w.server.roster.inWorld().find((p) => p.name === x.name)!;
    for (const f of all.slice(1)) m.w.party({ me: P(m) } as never, { me: P(f) } as never);
    await settle(300);
    for (const f of all) { f.c.sendEvent('DialogueLock', { ref: contentRef(777), cellKey: GROUP_CELL, want: true } as never); }
    await until(() => all.every((f) => quests(m).talkingOrJustTalked(P(f).id)), 'the talk');
    for (const f of all) { await f.answers(); f.line = 'deaf'; }
    for (const f of all.slice(0, speak)) say(f, 'line');
    for (const f of all) await f.answers();
    for (const f of all) { f.line = 'live'; f.hear(); }
    await settle(TOLD);
    const got: string[] = [];
    for (const f of all) { f.hear(); await play(t, f, 'declare; settle; declare'); const r = await rings(f); got.push(`${r.record}/${r.page}`); }
    assert.deepEqual(got, Array(6).fill('1/1'), `${speak} said it`);
    for (const f of all) f.c.close();
  }
});
test('finding 2220, from its reading: a second ring sent while the first is not reported yet, and the line breaks: both are in the record', async () => {
  for (const first of ['a line before', 'a give without the wait'] as const) for (const apart of [0, 100]) {
    const sent: unknown[] = [], doc = { inventory: [] as { id: string; n: number }[] };
    const p = { charId: 'c', name: 'x', peer: { sendEvent: (_: string, b: unknown) => sent.push(b), heardAt: 0 } } as never as Parameters<typeof giveItem>[0];
    const store = { getCached: () => doc, update: () => undefined } as never;
    if (first === 'a line before') giveLineItem(p, store, RING, 1, 'one', 50); else giveItem(p, store, RING, 1);
    await settle(apart);
    giveLineItem(p, store, RING, 1, 'two', 50);
    await settle(TOLD);
    assert.equal(sent.length, 2, 'both sent');
    settleOwedGives(p, new Map([[RING, 1]])); // the page has the first and says so; the second is on the wire
    doc.inventory = [{ id: RING, n: 1 }];
    foldOwedGives(p, doc.inventory, 0); // the line breaks
    assert.equal(doc.inventory.reduce((k, i) => k + i.n, 0), 2, `${first}, ${apart} ms apart`);
  }
});
