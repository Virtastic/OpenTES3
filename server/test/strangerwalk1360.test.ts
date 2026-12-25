// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1360: ONE FARGOTH FOR EVERYBODY WHO WATCHES HIM. lookoutScript (MS_Lookout) runs on each
// watcher's client: seven AiTravel legs across Seyda Neen, each waiting for GetAiPackageDone, to the stump
// with his money. All the orders reached the one shared Fargoth. A second stranger's script pulled him off
// the first one's route, each arrival was told to both (so a script went on with him elsewhere), and
// whoever talked to him, for the ring, held each leg for up to two minutes. Galbedir (MG_Sabotage)
// leaves her desk the same way. A walk inside the cell is now the character's own copy's (phase/fork.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import type { TestClient } from './helpers';
import { AiWaits } from '../src/core/aiwaits';
import { questWorld, CELL, R, K, evs, settle, type Body } from './questmpworld';

const FARGOTH = 200, HUNTER = 201;
const LEGS = [[-11468, -71511], [-10920, -71140], [-10440, -70630], [-10960, -70180], [-11690, -69850], [-12280, -69750], [-12700, -69630]]
  .map(([x, y], i) => ({ x: x! + 16384 + i, y: y! + 73728, z: 173 })); // his route, laid into the test's cell
/** What the player is told about a private fight. */
const forkLines = (c: TestClient) => evs(c, 'ChatMessage').filter((m) => JSON.stringify(m).includes('srv.fork')).length;

async function town(t: test.TestContext, extra: { cell?: string; config?: Record<string, unknown> } = {}) {
  const w = await questWorld(t, { [FARGOTH]: 'fargoth', [HUNTER]: 'skaal_hunter' }, {
    ...(extra.cell ? { cell: extra.cell } : {}),
    config: { sharing: { scriptClasses: true }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 }, ...(extra.config ?? {}) } });
  w.server.world.acceptScriptOrders = true;
  const cell = extra.cell ?? CELL;
  type Who = Awaited<ReturnType<typeof w.join>>;
  const order = (p: Who, args: Body, index = FARGOTH, script = 'lookoutscript') =>
    p.c.sendEvent('ScriptEffect', { kind: 'ai', cellKey: cell, ref: R(index), script, args: { ...args, order: true } as never });
  const orders = (p?: Who) => evs(w.peer, 'ScriptOrder').filter((o) => o['kind'] === 'ai' && (p === undefined || o['by'] === p.id));
  const walk = async (p: Who, leg: number, index = FARGOTH): Promise<Body> => {
    const n = orders(p).length;
    order(p, { package: 'travel', ...LEGS[leg]! }, index);
    await w.peer.waitUntil(() => orders(p).length > n, `leg ${leg} of ${p.name} reaches the peer`, 4000);
    return orders(p).at(-1)!;
  };
  const arrive = (o: Body) => w.peer.sendEvent('ActorAI', { cellKey: cell, epoch: w.epoch, ref: o['ref'] as never, done: true, ...(o['vphase'] ? { vphase: o['vphase'] as string } : {}) });
  const told = (p: Who) => evs(p.c, 'ActorAI').filter((e) => e['done'] === true).length;
  return { ...w, order, orders, walk, arrive, told };
}

test('finding 1360: five strangers at different legs of the lookout: each has a Fargoth of their own, and the ring-giver keeps him at his post', async (t) => {
  const h = await town(t);
  const ring = await h.join('RingGiver');
  const watchers: Awaited<ReturnType<typeof h.join>>[] = [];
  for (let i = 0; i < 5; i++) watchers.push(await h.join(`Watcher${i}`));
  ring.c.sendEvent('DialogueLock', { cellKey: CELL, ref: R(FARGOTH), want: true });
  assert.equal(((await ring.c.waitEvent('DialogueLockResult')).value as Body)['granted'], true);

  // Watcher i starts i legs after the first one.
  const LAST = 4; // (the whole way: finding 1361)
  const at = watchers.map((_, i) => -i), bodies = watchers.map(() => new Set<unknown>());
  while (at.some((l) => l < LAST)) {
    const walking: { i: number; o: Body }[] = [];
    for (const [i, p] of watchers.entries()) if (at[i]! >= 0 && at[i]! < LAST) walking.push({ i, o: await h.walk(p, at[i]!) });
    for (const { i, o } of walking) bodies[i]!.add(o['vphase']);
    for (const { i, o } of walking) {
      const before: number[] = watchers.map(h.told);
      h.arrive(o);
      await watchers[i]!.c.waitUntil(() => h.told(watchers[i]!) === before[i]! + 1, `watcher ${i} hears of the arrival`, 4000);
      await settle(30);
      for (const [j, p] of watchers.entries()) if (j !== i) assert.equal(h.told(p), before[j], `the arrival of watcher ${i}'s Fargoth is not told to watcher ${j}`);
    }
    for (const i of at.keys()) at[i]!++;
  }
  for (const b of bodies) assert.equal(b.size, 1, 'one Fargoth all the way');
  assert.equal(new Set(bodies.map((b) => [...b][0])).size, 5, 'five of them');
  assert.ok(!bodies.some((b) => b.has(undefined)), 'and none is the one at his post');
  assert.equal(h.told(ring), 0);
});

test('finding 1360: the watcher leaves in the middle and comes back: their script is not left waiting, and he walks on', async (t) => {
  const h = await town(t);
  await h.join('Bystander');
  const a = await h.join('Watcher');
  const first = await h.walk(a, 0);
  assert.ok(first['vphase']);
  assert.equal(h.fact(a, FARGOTH)?.t, 'forked');
  a.c.close();
  await h.peer.waitUntil(() => h.server.world.variants.size === 0, 'his copy goes with the watcher', 8000);
  h.server.forks.sweep();
  const back = await h.join('Watcher', true);
  await back.c.waitUntil(() => h.told(back) > 0, 'told that the walk they waited for is over', 4000);
  await settle(200);
  assert.notEqual(h.fact(back, FARGOTH)?.t, 'forked', 'nothing of the old walk is left');
  assert.ok((await h.walk(back, 1))['vphase'], 'the next leg walks a copy again');
});

test('finding 1475: the copy of the last walk is gone: the next one is over when he arrives, not when the player hears of the cell again', async (t) => {
  const h = await town(t);
  await h.join('Bystander');
  const a = await h.join('Watcher');
  await h.walk(a, 0);
  const copy = h.server.world.variants.inCell(CELL).find((v) => v.refKey === K(FARGOTH))!;
  h.server.world.retireVariant(CELL, copy.refKey, copy.phase, 'walk_quiet');
  h.server.forks.sweep();
  await a.c.waitUntil(() => h.told(a) === 1, 'told that the lost walk is over', 4000);
  const o = await h.walk(a, 1);
  assert.ok(o['vphase'], 'the next leg walks a copy again');
  const n = h.told(a);
  a.c.sendCellChange('30,30', 246_000, 246_000, 0); // out of sight and back, as at any border or door
  await settle(100);
  a.c.sendCellChange(CELL, 100, 100, 0);
  await a.c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === CELL).catch(() => undefined);
  await settle(300);
  assert.equal(h.told(a), n, 'he is still on his way');
  const now = h.server.world.variants.inCell(CELL).find((v) => v.refKey === K(FARGOTH))!;
  h.arrive({ ...o, vphase: now.phase });
  await a.c.waitUntil(() => h.told(a) === n + 1, 'and now he is there', 4000);
});

test('finding 1475: an arrival is told once to a page, again after a reload, and to one who gives the order he has carried out again', async (t) => {
  const h = await town(t);
  await h.join('Bystander');
  const a = await h.join('Watcher');
  const again = async (p: typeof a): Promise<void> => { // the cell once more: a border, a door
    p.c.sendCellChange('30,30', 246_000, 246_000, 0);
    await settle(100);
    p.c.inbox.events.length = 0;
    p.c.sendCellChange(CELL, 100, 100, 0);
    await p.c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === CELL);
    await settle(200);
  };
  const o = await h.walk(a, 0);
  h.arrive(o);
  await a.c.waitUntil(() => h.told(a) === 1, 'there', 4000);
  const sure = AiWaits.TOLD_SURE_MS;
  AiWaits.TOLD_SURE_MS = -1; // they stay beside him for more than a minute: the page has it for certain
  t.after(() => { AiWaits.TOLD_SURE_MS = sure; });
  await again(a);
  assert.equal(h.told(a), 0, 'this page has heard it: said now, it would meet the next order on its way');
  // Their script gives the same order once more (a reload put it back a step): the page has forgotten the answer.
  h.order(a, { package: 'travel', ...LEGS[0]! });
  await a.c.waitUntil(() => h.told(a) === 1, 'he is there already', 4000);
  a.c.close();
  await settle(300);
  const back = await h.join('Watcher', true);
  await back.c.waitUntil(() => h.told(back) > 0, 'a new page is told', 4000);
});

test('finding 1475: two friends share his copy: the one whose order was the repeat hears of the arrival after a reload too', async (t) => {
  const h = await town(t);
  const a = await h.join('Ana'), b = await h.join('Bo');
  await h.party(a, b);
  const o = await h.walk(a, 0);
  h.order(b, { package: 'travel', ...LEGS[0]! });
  await settle(200);
  assert.equal(h.orders().length, 1, 'one body, one order');
  b.c.close();
  await settle(200);
  h.arrive(o);
  await a.c.waitUntil(() => h.told(a) === 1, 'Ana hears it', 4000);
  const back = await h.join('Bo', true);
  await back.c.waitUntil(() => h.told(back) > 0, 'and Bo when he is back', 4000);
});

test('finding 1475: two friends share his copy: the next order of the second is a repeat too, and he is not there before he has walked', async (t) => {
  const h = await town(t);
  const a = await h.join('Ana'), b = await h.join('Bo');
  await h.party(a, b);
  for (const leg of [0, 1, 2]) {
    const o = await h.walk(a, leg), n = h.told(b);
    h.order(b, { package: 'travel', ...LEGS[leg]! });
    await settle(250);
    assert.equal(h.orders().length, leg + 1, 'one body, one order');
    assert.equal(h.told(b), n, `leg ${leg}: Bo is not told of the leg before`);
    h.arrive(o);
    await b.c.waitUntil(() => h.told(b) === n + 1, `leg ${leg}: he is there for Bo`, 4000);
  }
});

test('finding 1475: the walk of a stranger on another day is not this one', () => {
  const w = new AiWaits(), ref = { kind: 'refnum', index: 200, contentFile: 1, key: 'c:200:1' } as never, key = 'c:200:1';
  w.ordered('long ago', ref, undefined, 'leg 1');
  w.finished(key, undefined, CELL);
  w.ordered('yesterday', ref, undefined, 'leg 2');
  w.finished(key, undefined, CELL);
  w.ordered('first', ref, undefined, 'leg 2');
  assert.equal(w.repeated('second', ref, undefined, 'leg 2', CELL), false, 'he is on his way');
  w.finished(key, undefined, CELL);
  assert.deepEqual([...w.arrived('second', CELL, '', 7)].length, 1);
  assert.equal(w.repeated('third', ref, undefined, 'leg 2', CELL), true, 'and there for whoever asks for the same later');
  // Somebody behind the others gives an order he has carried out long since: he is not left waiting for it.
  w.ordered('first', ref, undefined, 'leg 3');
  assert.equal(w.repeated('late', ref, undefined, 'leg 2', CELL), true, 'he has gone on from there');
  assert.equal(w.repeated('late', ref, undefined, 'leg 3', CELL), false, 'and is on his way with the next');
  w.finished(key, undefined, CELL);
  assert.equal(w.repeated('late', ref, undefined, 'leg 4', CELL), false, 'an order that waits until somebody has done talking to him is not carried out');
});

test('finding 1475: he arrives as the player goes out by the door: told again when they are back, for the page may have dropped it', async (t) => {
  const h = await town(t);
  await h.join('Bystander');
  const a = await h.join('Watcher');
  const o = await h.walk(a, 0);
  h.arrive(o); // the page is behind its loading screen already, the server has not heard of the door yet
  await a.c.waitUntil(() => h.told(a) === 1, 'told', 4000);
  a.c.sendCellChange('30,30', 246_000, 246_000, 0);
  await settle(100);
  a.c.sendCellChange(CELL, 100, 100, 0);
  await a.c.waitUntil(() => h.told(a) === 2, 'and again at the return', 4000);
  a.c.sendEvent('CellStateRequest', { cellKey: CELL });
  await settle(200);
  assert.equal(h.told(a), 2, 'not with every message about the cell');
});

test('finding 1360: a quest fact written in the middle of the walk moves the copy to another phase: the arrival still reaches who waits', async (t) => {
  const h = await town(t);
  const a = await h.join('Watcher');
  const o = await h.walk(a, 0);
  assert.equal(await h.blow(a, HUNTER), 'forked'); // any fact of theirs in the cell
  await h.reread();
  const now = h.server.world.variants.inCell(CELL).find((v) => v.refKey === K(FARGOTH))!;
  assert.ok(now, 'the copy is still there');
  a.c.close();
  h.arrive({ ...o, vphase: now.phase });
  await settle(100);
  const back = await h.join('Watcher', true);
  await back.c.waitUntil(() => h.told(back) > 0, 'heard of it', 4000);
});

test('finding 1360: it is no fight: he may be told to follow, from where he stands, and a leg out of the cell places him there', async (t) => {
  const h = await town(t);
  const a = await h.join('Leader'), b = await h.join('Sender');
  await h.walk(a, 0);
  h.order(a, { package: 'follow', target: 'player' });
  await a.c.waitUntil(() => h.server.escorts.owns((h.fact(a, FARGOTH) as { id?: string })?.id ?? ''), 'an escort', 4000);
  assert.equal(h.server.forks.size, 0);
  assert.equal(h.server.world.variants.size, 1, 'one copy, not two');

  await h.walk(b, 0);
  h.order(b, { package: 'travel', x: 4096 + 8192, y: 4096, z: 0 });
  await b.c.waitUntil(() => h.fact(b, FARGOTH)?.t === 'moved', 'relocated for them', 4000);
  assert.equal(forkLines(a.c) + forkLines(b.c), 0, 'nobody is told of a fight that ended');
});

test('finding 1360: a town full of walkers leaves room for fights: the ninth walk waits (finding 1400), and a blow still forks', async (t) => {
  const h = await town(t);
  const ps: Awaited<ReturnType<typeof h.join>>[] = [];
  for (let i = 0; i < 9; i++) ps.push(await h.join(`W${i}`));
  const got = [];
  for (const [i, p] of ps.entries()) {
    h.order(p, { package: 'travel', ...LEGS[0]!, x: LEGS[0]!.x + i * 5 });
    if (i < 8) { await h.peer.waitUntil(() => h.orders(p).length > 0, `${p.name} walks`, 4000); got.push(h.orders(p)[0]!['vphase']); }
  }
  await settle(300);
  assert.equal(got.filter((v) => v !== undefined).length, 8);
  assert.equal(h.orders(ps[8]!).length, 0, 'the shared one stays where he is');
  assert.equal(forkLines(ps[8]!.c), 0, 'nothing said');
  const f = await h.join('Fighter');
  assert.equal(await h.blow(f, HUNTER), 'forked');
});

test('finding 1360: a line that sends the speaker across the room sends the one of who heard it (Mehra Milo and the back of the library)', async (t) => {
  const h = await town(t);
  const a = await h.join('Reader'), b = await h.join('Other');
  for (const p of [a, b]) { p.c.sendEvent('DialogueLock', { cellKey: CELL, ref: R(FARGOTH), want: true }); await p.c.waitEvent('DialogueLockResult'); }
  a.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(FARGOTH), travel: { x: 5000, y: 5000, z: 0 } });
  await h.peer.waitUntil(() => evs(h.peer, 'ActorAI').some((e) => e['travel']), 'the walk reaches the peer', 4000);
  const go = evs(h.peer, 'ActorAI').find((e) => e['travel'])!;
  assert.ok(go['vphase'], 'a copy walks');
  assert.equal(h.fact(b, FARGOTH), undefined, 'the other one still has hers in front of them');
  h.arrive(go);
  await a.c.waitUntil(() => h.told(a) === 1, 'arrived', 4000);
  assert.equal(h.told(b), 0);
});

test('finding 1360: with script classes off, where his script\'s walk comes as a claim of the page, a stranger\'s Fargoth stays too', async (t) => {
  const h = await town(t, { config: { sharing: { scriptClasses: false } } });
  const a = await h.join('Watcher'), b = await h.join('Other');
  a.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(FARGOTH), travel: { x: 5000, y: 5000, z: 0 } }); // no conversation: a script's
  await h.peer.waitUntil(() => evs(h.peer, 'ActorAI').some((e) => e['travel']), 'the walk reaches the peer', 4000);
  assert.ok(evs(h.peer, 'ActorAI').filter((e) => e['travel']).every((e) => e['vphase'] !== undefined), 'only a copy walks');
  assert.equal(h.fact(b, FARGOTH), undefined);
});

// Finding 2465: MEHRA MILO SAID "FOLLOW ME" FOR EVER. Her script, on the peer, notes the walk's end in a local her greeting
// asks for, and the peer watches only what has an address of its own (quests.lua npcAddr): a private copy has none.
test('finding 2465: who carries a self-kept script walks herself: what the peer notes at the end reaches both who asked her, and the next visitor', async (t) => {
  const h = await questWorld(t, { [FARGOTH]: 'mehra milo', [HUNTER]: 'galbedir' }, {
    config: { sharing: { scriptClasses: true }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } },
    tables: { 'script-classes.json': {
      MehraMiloScript: { run: 'world', why: ['world-only', 'self-kept'], attachedTo: ['mehra milo'] },
      galbedirScript: { run: 'client', why: ['story-global'], attachedTo: ['galbedir'] } } } });
  const a = await h.join('Ana'), b = await h.join('Bo');
  await h.party(a, b);
  const send = async (p: typeof a, index: number, to: Body): Promise<Body> => {
    p.c.sendEvent('DialogueLock', { cellKey: CELL, ref: R(index), want: true });
    await p.c.waitEvent('DialogueLockResult');
    const n = evs(h.peer, 'ActorAI').filter((e) => e['travel']).length;
    p.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(index), travel: to as never });
    await h.peer.waitUntil(() => evs(h.peer, 'ActorAI').filter((e) => e['travel']).length > n, 'the walk reaches the peer', 4000);
    return evs(h.peer, 'ActorAI').filter((e) => e['travel']).at(-1)!;
  };
  const go = await send(a, FARGOTH, { x: 5000, y: 5000, z: 0 });
  // The peer's side: it says what her script noted only of a body it can name.
  if (go['vphase'] === undefined) h.peer.sendEvent('MemberVarUpdate', { ref: R(FARGOTH), cellKey: CELL, name: 'travelDone', value: 1, script: 'mehramiloscript' });
  await settle(300);
  const heard = (p: typeof a) => evs(p.c, 'MemberVarUpdate').filter((e) => e['name'] === 'travelDone' && e['value'] === 1).length;
  assert.equal(heard(a), 1, 'who was asked to follow gets the next line');
  assert.equal(heard(b), 1, 'the friend too');
  assert.equal(go['vphase'], undefined, 'it is she who walks, no copy');
  const late = await h.join('Late');
  await settle(200);
  assert.ok(evs(late.c, 'WorldCellState').some((s) => JSON.stringify(s).includes('travelDone')), 'and whoever comes later finds it in the cell');
  assert.ok((await send(b, HUNTER, { x: 5000, y: 5000, z: 0 }))['vphase'], 'anybody else still walks as a copy');
});
