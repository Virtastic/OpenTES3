// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2461: ROLF LONG-TOOTH IN THE RISTAAG (BM_BearHunt1, trackerScript). His home cell is -22,23. His first walk ends
// 24 units over the edge, in -21,23: the quest puts him there for whoever it is (OT3-357). His second walk leads back over the edge. The
// copy walked, the server's word stayed at the first stop: "he is there" was not heard from the new cell, no order found him any more,
// and the next stage stood him up at the first stop again. Here: the edge between 0,0 (home) and 1,0, and a third cell 0,1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ScriptOrders } from '../src/core/scriptorders';
import { TestClient } from './helpers';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as HOME, type Body, type Friend, type GroupWorld } from './partygroup';

const ROLF = 'c:50:1', GRERID = 'c:51:1', OVER = '1,0', NORTH = '0,1';
const FIRST = { x: 8216, y: 5000, z: 10 }, SECOND = { x: 8100, y: 3400, z: 10 }, THIRD = { x: 7400, y: 1100, z: 10 }, FAR = { x: 8100, y: 8300, z: 10 };
const refs = { [HOME]: { 'c:50:0': { id: 'rolf long-tooth' }, 'c:51:0': { id: 'grerid axe-wife' } } };
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === ROLF && v.state === 'live');
const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[HOME]?.[ROLF] as (Body & { cell?: string; pos?: number[] }) | undefined;
const told = (f: Friend) => eventsOf(f.c, 'ActorAI').filter((e) => e['done'] === true).length;
const walks = (w: GroupWorld) => eventsOf(w.peer, 'ScriptOrder').filter((o) => o['kind'] === 'ai' && (o['args'] as Body)['package'] === 'travel');
const said = (w: GroupWorld, fs: Friend[]) => JSON.stringify({ facts: fs.map((f) => own(w, f)), home: live(w, HOME), over: live(w, OVER), north: live(w, NORTH) },
  (_k, v) => (v instanceof Set ? [...v] : v));
/** A page's script sends him to `at`; it names him by the cell in which its own copy stands. */
const send = (f: Friend, cellKey: string, at: typeof FIRST) => f.c.sendEvent('ScriptEffect', { kind: 'ai', cellKey, ref: contentRef(50), script: 'trackerscript', args: { package: 'travel', ...at, order: true } as never });
const epochOf = (w: GroupWorld, cell: string): number => w.server.world['authority'].currentEpoch(cell)!;
/** The simulator: his copy has gone over an edge. It names the copy as it knows it. */
const crosses = (w: GroupWorld, phase: string, from: string, to: string, at: { x: number; y: number }) =>
  w.peer.sendEvent('ActorCellChange', { cellKey: from, epoch: epochOf(w, from), ref: contentRef(50), vphase: phase, toCellKey: to, ...at, z: 10, rotZ: 0 });
/** The simulator: he has arrived. */
const arrives = (w: GroupWorld, phase: string, cell: string) => w.peer.sendEvent('ActorAI', { cellKey: cell, epoch: epochOf(w, cell), ref: contentRef(50), vphase: phase, done: true });

const sees = async (pred: () => boolean, what: () => string, ms = 6000): Promise<void> => { await until(pred, '', ms).catch(() => assert.fail(what())); };
/** The simulator holds the ring round a player: here the three cells. */
async function hold(w: GroupWorld): Promise<void> {
  const sim = w.server.roster.inWorld().find((p) => p.system === true)!;
  for (const cell of [OVER, NORTH]) w.server.world.authorityEnter(sim, cell);
  const held = w.server.world.peerHolds!;
  w.server.world.peerHolds = (c) => [HOME, OVER, NORTH].includes(c) || held(c);
  await until(() => [HOME, OVER, NORTH].every((c) => w.server.world.holderOf(c) !== undefined), `all three cells are held: ${JSON.stringify([HOME, OVER, NORTH].map((c) => w.server.world.holderOf(c) ?? null))}`);
}
async function ristaag(t: Parameters<typeof groupWorld>[0], again?: string): Promise<GroupWorld> {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, refs, { 'actor-homes.json': { [HOME]: { 'c:50:0': 1, 'c:51:0': 1 } } }, again);
  w.server.world.acceptScriptOrders = true;
  return w;
}
/** `n` friends whose scripts have sent him on his first walk: he stands over the edge. */
async function first(t: Parameters<typeof groupWorld>[0], names: string[]): Promise<{ w: GroupWorld; fs: Friend[]; phase: string }> {
  const w = await ristaag(t);
  const fs: Friend[] = [];
  for (const n of names) fs.push(await w.join(n));
  if (fs.length > 1) w.party(fs[0]!, ...fs.slice(1));
  await hold(w);
  await settle(300);
  for (const f of fs) send(f, HOME, FIRST);
  await sees(() => live(w, OVER).length === 1 && own(w, fs[0]!)?.cell === OVER, () => `he stands at the first stop: ${said(w, fs)}`);
  // In the played run each friend had him there by their own script (the second one's asked again); here the second one's order is a repeat.
  for (const f of fs.slice(1)) if (!own(w, f)) assert.ok(w.server.world.writeFact!(f.charId, HOME, ROLF, { ...own(w, fs[0]!) } as never));
  return { w, fs, phase: live(w, OVER)[0]!.phase };
}
/** ... and now on the second: every script asks, one order goes out, and he is over the edge. */
async function second(t: Parameters<typeof groupWorld>[0], names: string[]) {
  const s = await first(t, names), { w, fs, phase } = s;
  for (const f of fs) send(f, OVER, SECOND);
  await until(() => walks(w).at(-1)?.['vphase'] === phase, 'the order names his copy');
  await settle(150);
  crosses(w, phase, OVER, HOME, { x: 8190, y: 4700 });
  await sees(() => live(w, HOME).length === 1, () => `his crossing is taken: ${said(w, fs)}`, 3000);
  return { ...s, now: live(w, HOME)[0]!.phase };
}

for (const names of [['Avis'], ['Avis', 'Brannoc']]) {
  const who = names.length > 1 ? 'two friends' : 'one player alone';
  test(`finding 2461: ${who}: he walks back over the edge, is heard to arrive, and takes the next order`, async (t) => {
    const { w, fs, now } = await second(t, names);
    assert.equal(live(w, OVER).length, 0, `one Rolf: ${said(w, fs)}`);
    const row = eventsOf(w.peer, 'VariantRehome').at(-1);
    assert.deepEqual([row?.['ref'], row?.['toCellKey'], row?.['toPhase']], [ROLF, HOME, now], 'the simulator is told, and keeps the body');
    for (const f of fs) assert.deepEqual([own(w, f)?.cell, own(w, f)?.pos], [HOME, [SECOND.x, SECOND.y, SECOND.z]], `${f.name}: he belongs where the script has sent him`);
    const before = fs.map(told);
    arrives(w, now, HOME);
    for (const [i, f] of fs.entries()) await until(() => told(f) === before[i]! + 1, `${f.name}'s script hears that he is there`, 3000);
    send(fs[0]!, HOME, THIRD);
    await until(() => (walks(w).at(-1)?.['args'] as Body)['x'] === THIRD.x, 'the third walk is ordered', 3000);
    assert.equal(walks(w).at(-1)!['vphase'], now, 'and of this very copy');
  });

  test(`finding 2461: ${who}: a stage is written in the middle of the way back: the same body walks on, and is heard to arrive`, async (t) => {
    const { w, fs, now } = await second(t, names);
    const orders = walks(w).length;
    w.peer.inbox.events = w.peer.inbox.events.filter((e) => e.name !== 'VariantRehome');
    for (const f of fs) assert.ok(w.server.world.writeFact!(f.charId, HOME, GRERID, { t: 'dead' }));
    await until(() => live(w, HOME)[0]?.phase !== now, 'the world has another name');
    await settle(300);
    assert.deepEqual([live(w, HOME).length, live(w, OVER).length, live(w, HOME)[0]!.kind], [1, 0, 'rest'], said(w, fs));
    const names2 = eventsOf(w.peer, 'VariantRehome').map((e) => [e['toCellKey'], e['toPhase']]);
    assert.deepEqual(names2.at(-1), [HOME, live(w, HOME)[0]!.phase], 'the body takes the new name, and is not set down again');
    assert.equal(eventsOf(w.peer, 'ActorAI').filter((e) => e['position'] !== undefined).length, 0);
    const before = fs.map(told);
    arrives(w, live(w, HOME)[0]!.phase, HOME);
    for (const [i, f] of fs.entries()) await until(() => told(f) === before[i]! + 1, `${f.name}'s script hears that he is there`, 3000);
    assert.equal(walks(w).length, orders, 'nobody had to ask twice');
  });
}

test('finding 2461: into a third cell: the same', async (t) => {
  const { w, fs, phase } = await first(t, ['Avis', 'Brannoc']);
  for (const f of fs) send(f, OVER, FAR);
  await until(() => walks(w).at(-1)?.['vphase'] === phase, 'the order names his copy');
  crosses(w, phase, OVER, NORTH, { x: 8150, y: 8195 });
  await sees(() => live(w, NORTH).length === 1, () => `his crossing is taken: ${said(w, fs)}`, 3000);
  for (const f of fs) assert.deepEqual([own(w, f)?.cell, own(w, f)?.pos?.[1]], [NORTH, FAR.y]);
  assert.equal(live(w, NORTH)[0]!.from, HOME);
  assert.equal(live(w, OVER).length, 0);
});

test('finding 2461: without an order (pushed, or in a fight) he is where he went over', async (t) => {
  const { w, fs, phase } = await first(t, ['Avis']);
  crosses(w, phase, OVER, HOME, { x: 8190, y: 4990 });
  await sees(() => live(w, HOME).length === 1, () => `his crossing is taken: ${said(w, fs)}`, 3000);
  assert.deepEqual([own(w, fs[0]!)?.cell, own(w, fs[0]!)?.pos], [HOME, [8190, 4990, 10]]);
});

test('finding 2461: a late or repeated word of the old crossing changes nothing; a stranger\'s Rolf neither', async (t) => {
  const { w, fs, phase, now } = await second(t, ['Avis', 'Brannoc']);
  const c = await w.join('Cyra');
  assert.ok(w.server.world.writeFact!(c.charId, HOME, ROLF, { t: 'moved', cell: OVER, pos: [FIRST.x, FIRST.y, FIRST.z], rot: [0, 0, 0] }));
  await until(() => live(w, OVER).length === 1, 'the stranger\'s own is at the first stop');
  const hers = live(w, OVER)[0]!.phase, facts = JSON.stringify(fs.map((f) => own(w, f)));
  crosses(w, phase === hers ? now : phase, OVER, HOME, { x: 8190, y: 4700 });
  crosses(w, now, OVER, HOME, { x: 8190, y: 4700 });
  await settle(400);
  assert.equal(JSON.stringify(fs.map((f) => own(w, f))), facts);
  assert.equal(own(w, c)?.cell, OVER);
  assert.deepEqual([live(w, HOME).length, live(w, OVER).length], [1, 1], said(w, [...fs, c]));
});

test('finding 2461: whoever comes back later finds him at the second stop, and a stuck script\'s order finds him', async (t) => {
  const { w, fs: [a] } = await second(t, ['Avis']);
  await w.walk(a!, '9,9');
  await until(() => live(w, HOME)[0]?.pose?.x !== 8190, 'the body on its way is gone, nobody is there', 8000);
  await w.walk(a!, HOME);
  await sees(() => live(w, HOME)[0]?.pose?.x === SECOND.x, () => `he stands at the second stop: ${said(w, [a!])}`);
  send(a!, HOME, THIRD);
  await until(() => walks(w).at(-1)?.['vphase'] === live(w, HOME)[0]!.phase && (walks(w).at(-1)!['args'] as Body)['x'] === THIRD.x, 'the third walk', 3000);
});

for (const crossed of [true, false]) test(`finding 2461: the server restarts ${crossed ? 'on his way, after the edge' : 'before the edge (the record of a script that waited for good, too)'}: his copy is sent on, and is heard to arrive`, async (t) => {
  const s = crossed ? await second(t, ['Avis']) : await first(t, ['Avis']);
  if (!crossed) {
    send(s.fs[0]!, OVER, SECOND);
    await until(() => walks(s.w).at(-1)?.['vphase'] === s.phase, 'the order names his copy');
  }
  await settle(2500);
  s.fs[0]!.c.close(); s.w.peer.close();
  await s.w.stop();
  const w = await ristaag(t, s.w.dataDir), a = await w.join('Avis', true);
  await hold(w);
  w.peer.sendEvent('ResyncRequest', { cellKey: OVER }); // held since: it reads the cell
  await until(() => walks(w).length > 0, 'he is sent on', 12_000);
  const cell = crossed ? HOME : OVER, o = walks(w)[0]!;
  await until(() => live(w, cell).length === 1, 'his copy stands'); // asked a moment earlier: the simulator keeps it (finding 1992)
  assert.deepEqual([o['cellKey'], o['vphase']], [cell, live(w, cell)[0]?.phase], `their own copy is asked, where it stands: ${said(w, [a])}`);
  if (!crossed) {
    crosses(w, o['vphase'] as string, OVER, HOME, { x: 8190, y: 4700 });
    await sees(() => live(w, HOME).length === 1, () => `his crossing is taken: ${said(w, [a])}`, 3000);
  }
  const before = told(a);
  arrives(w, live(w, HOME)[0]!.phase, HOME);
  await until(() => told(a) === before + 1, 'the script hears that he is there', 3000);
});

test('finding 2461: a new simulator while he is on his way, after the edge: it is told of the walk where he is now', async (t) => {
  const { w, fs: [a], now } = await second(t, ['Avis']);
  w.server.world.simExpected = () => true;
  w.peer.close();
  await settle(400);
  w.peer = await TestClient.simPeer(w.server.port, 'peer-secret-1', 'simpeer-second');
  t.after(() => w.peer.close());
  w.peer.sendCellChange(HOME, 4096, 4096, 0);
  await until(() => w.server.world.holderOf(HOME) !== undefined, 'it holds his cell');
  await until(() => walks(w).length > 0, 'and is told of the walk', 12_000);
  assert.deepEqual([walks(w)[0]!['cellKey'], walks(w)[0]!['vphase']], [HOME, now], said(w, [a!]));
});

// OT3-3435: what was left of it.
test('finding 2461: two strangers whose scripts send him over the edge at the same time: he is there for each of them', async (t) => {
  const w = await ristaag(t), a = await w.join('Avis'), b = await w.join('Brannoc');
  await hold(w);
  await settle(300);
  send(a, HOME, FIRST);
  await sees(() => own(w, a)?.cell === OVER, () => said(w, [a, b]));
  send(b, HOME, FIRST);
  await sees(() => own(w, b)?.cell === OVER, () => `for the second one, too: ${said(w, [a, b])}`, 3000);
});

test('finding 2461: with everybody gone his copy goes once, and is back when they are', async (t) => {
  const { w, fs: [a] } = await first(t, ['Avis']);
  const reg = w.server.world.variants, ask = reg.request.bind(reg);
  let made = 0;
  reg.request = ((...args: Parameters<typeof ask>) => { if (args[1] === ROLF) made++; return ask(...args); }) as typeof reg.request;
  await w.walk(a!, '9,9');
  await until(() => live(w, OVER).length === 0, 'nobody is there', 8000);
  made = 0;
  for (let i = 0; i < 3; i++) { w.peer.sendEvent('ResyncRequest', { cellKey: OVER }); await settle(2100); }
  assert.equal(made, 0, 'and he is not stood up again for nobody');
  await w.walk(a!, OVER);
  await sees(() => live(w, OVER)[0]?.pose?.x === FIRST.x, () => `he stands at the first stop: ${said(w, [a!])}`);
});

test('finding 2461: two strangers with one Rolf between them and two worlds behind the edge: both hear that he is there', async (t) => {
  const { w, fs: [a], phase } = await first(t, ['Avis']);
  const b = await w.join('Brannoc');
  assert.ok(w.server.world.writeFact!(b.charId, HOME, ROLF, { ...own(w, a!) } as never));
  assert.ok(w.server.world.writeFact!(b.charId, HOME, GRERID, { t: 'dead' }));
  await settle(300);
  for (const f of [a!, b]) assert.equal(w.server.world.avatarPhaseKey(f.me, OVER), phase, 'one copy before the edge');
  for (const f of [a!, b]) send(f, OVER, SECOND);
  await until(() => walks(w).at(-1)?.['vphase'] === phase, 'the order names his copy');
  await settle(150);
  const before = [a!, b].map(told);
  crosses(w, phase, OVER, HOME, { x: 8190, y: 4700 });
  await sees(() => live(w, HOME).length === 2, () => `one for each world: ${said(w, [a!, b])}`, 4000);
  const walker = live(w, HOME).find((v) => v.pose?.x === 8190)!;
  assert.ok(walker, said(w, [a!, b]));
  const [with_, other] = w.server.world.avatarPhaseKey(a!.me, HOME) === walker.phase ? [0, 1] : [1, 0];
  await until(() => told([a!, b][other]!) === before[other]! + 1, 'whose copy stands there already', 3000);
  assert.equal(told([a!, b][with_]!), before[with_], 'the one he walks with still waits');
  arrives(w, walker.phase, HOME);
  await until(() => told([a!, b][with_]!) === before[with_]! + 1, 'and hears it when he arrives', 3000);
  assert.equal(told([a!, b][other]!), before[other]! + 1, 'nobody hears it twice');
});

/** Brannoc goes with Avis, and his script waits for the same walk. `same`: his own quest has Rolf at the same place, so he counts by his own
 *  world wherever he stands; else he has nothing of his own about Rolf. */
async function together(w: GroupWorld, a: Friend, phase: string, same = false): Promise<Friend> {
  const b = await w.join('Brannoc');
  if (same) assert.ok(w.server.world.writeFact!(b.charId, HOME, ROLF, { ...own(w, a) } as never));
  w.party(a, b);
  await sees(() => w.server.world.avatarPhaseKey(b.me, OVER) === phase, () => `he sees the leader's Rolf at the first stop: ${said(w, [a, b])}`);
  assert.equal(own(w, b)?.cell, same ? OVER : undefined);
  return b;
}
const WEST = '-1,0', FAR_WEST = '-2,0'; // beside the home cell and not beside the first stop's; and beside neither

test('finding 2525: a friend two cells from the edge sees him come in; he goes with another world, and the friend hears that he is there', async (t) => {
  const { w, fs: [a], phase } = await first(t, ['Avis']);
  const strangers: Friend[] = [];
  for (const n of ['Cyra', 'Dorn', 'Edra']) { // three, so that the body goes with their world and not with the two friends'
    const s = await w.join(n);
    assert.ok(w.server.world.writeFact!(s.charId, HOME, ROLF, { ...own(w, a!) } as never));
    assert.ok(w.server.world.writeFact!(s.charId, HOME, GRERID, { t: 'dead' }));
    strangers.push(s);
  }
  const b = await together(w, a!, phase), all = [a!, b, strangers[0]!];
  for (const f of all) send(f, OVER, SECOND);
  await until(() => walks(w).at(-1)?.['vphase'] === phase, 'the order names his copy');
  await w.walk(b, WEST);
  await sees(() => w.server.world.avatarPhaseKey(b.me, OVER) !== phase && w.server.world.avatarPhaseKey(b.me, HOME) === w.server.world.avatarPhaseKey(a!.me, HOME),
    () => `the leader's world is his in the home cell only: ${said(w, all)}`);
  const before = all.map(told);
  crosses(w, phase, OVER, HOME, { x: 8190, y: 4700 });
  await sees(() => live(w, HOME).length === 2, () => `one for each world: ${said(w, all)}`, 4000);
  const walker = live(w, HOME).find((v) => v.pose?.x === 8190)!;
  assert.equal(walker?.phase, w.server.world.avatarPhaseKey(strangers[0]!.me, HOME), `he goes with the three: ${said(w, all)}`);
  await until(() => told(a!) === before[0]! + 1, 'the leader, whose copy stands there already', 3000);
  await until(() => told(b) === before[1]! + 1, 'and the friend who sees that same copy', 3000);
  arrives(w, walker.phase, HOME);
  await until(() => told(strangers[0]!) === before[2]! + 1, 'the stranger when he arrives', 3000);
  assert.deepEqual([told(a!), told(b)], [before[0]! + 1, before[1]! + 1], 'nobody hears it twice');
  assert.equal(own(w, b), undefined, 'and nothing is written for the friend');
});

for (const same of [false, true]) test(`finding 2525: the leader has gone one cell further than the friend who sees him come in${same ? ', and whose own quest has him too' : ''}: he is there for the leader as well`, async (t) => {
  const { w, fs: [a], phase } = await first(t, ['Avis']);
  const b = await together(w, a!, phase, same);
  for (const f of [a!, b]) send(f, OVER, SECOND);
  await until(() => walks(w).at(-1)?.['vphase'] === phase, 'the order names his copy');
  w.server.world.sweepVariants = () => 0; // nobody is near the first stop now: he goes over the edge before the next look, up to 2 s later, takes the copy away
  await w.walk(b, WEST);
  await w.walk(a!, WEST);
  await w.walk(a!, FAR_WEST);
  await settle(200);
  assert.deepEqual([own(w, a!)?.cell, live(w, OVER).length], [OVER, 1], said(w, [a!, b]));
  const before = [a!, b].map(told);
  crosses(w, phase, OVER, HOME, { x: 8190, y: 4700 });
  await sees(() => own(w, a!)?.cell === HOME, () => `the leader's record goes with him: ${said(w, [a!, b])}`, 3000);
  assert.deepEqual([own(w, a!)?.pos, live(w, HOME).length, live(w, OVER).length], [[SECOND.x, SECOND.y, SECOND.z], 1, 0], said(w, [a!, b]));
  assert.equal(own(w, b)?.cell, same ? HOME : undefined, 'and the friend\'s, if there is one');
  arrives(w, live(w, HOME)[0]!.phase, HOME);
  await until(() => told(b) === before[1]! + 1, 'the friend hears that he is there', 3000);
  await w.walk(a!, HOME);
  await until(() => told(a!) === before[0]! + 1, 'and the leader when he comes', 3000);
});

test('finding 2461: a walk out of the cell that the server refuses: the shared Rolf stays, and the script that waits hears that it is over', async (t) => {
  const w = await ristaag(t), a = await w.join('Avis'), b = await w.join('Brannoc');
  await hold(w);
  await settle(300);
  const capture = w.server.world.phaseCapture!;
  const real = capture.capture.bind(capture);
  capture.capture = ((ev: Parameters<typeof real>[0]) => (ev.kind === 'move' ? 'refused' : real(ev))) as typeof capture.capture;
  const before = [a, b].map(told);
  send(a, HOME, FIRST);
  await until(() => told(a) === before[0]! + 1, 'their script hears that the walk is over', 3000);
  assert.equal(walks(w).length, 0, 'nobody was sent');
  assert.equal(own(w, a), undefined, said(w, [a]));
  assert.equal(told(b), before[1], 'a stranger hears nothing of it');
});

/** Somebody nobody's quest names: the one body everybody shares. One order a minute for each character, and "over" after `ms`. */
const NOBODY = contentRef(60);
async function spent(t: Parameters<typeof groupWorld>[0], ms: number) {
  const was = [ScriptOrders.MAX_AI_PER_REF_PER_MIN, ScriptOrders.RATE_OVER_MS] as const;
  [ScriptOrders.MAX_AI_PER_REF_PER_MIN, ScriptOrders.RATE_OVER_MS] = [1, ms];
  t.after(() => { [ScriptOrders.MAX_AI_PER_REF_PER_MIN, ScriptOrders.RATE_OVER_MS] = was; });
  const w = await ristaag(t), a = await w.join('Avis'), b = await w.join('Brannoc');
  await hold(w);
  await settle(300);
  const go = (f: Friend, x: number) => f.c.sendEvent('ScriptEffect', { kind: 'ai', cellKey: HOME, ref: NOBODY, script: 'trackerscript', args: { package: 'travel', x, y: 3000, z: 10, order: true } as never });
  const goes = (x: number) => until(() => walks(w).some((o) => (o['args'] as Body)['x'] === x), `sent to ${x}`);
  go(a, 3000);
  await goes(3000);
  return { w, a, b, go, goes };
}

test('OT3-3435: a walk was dropped for the rate limit, a friend\'s same one goes out: both hear "done" when he arrives, and not before', async (t) => {
  const { w, a, b, go, goes } = await spent(t, 1500);
  go(a, 4000);
  await settle(300);
  assert.equal(walks(w).length, 1, 'over the limit');
  go(b, 4000);
  await goes(4000);
  const before = [a, b].map(told);
  await settle(2000);
  assert.deepEqual([a, b].map(told), before, 'he walks');
  w.peer.sendEvent('ActorAI', { cellKey: HOME, epoch: epochOf(w, HOME), ref: NOBODY, done: true });
  await until(() => [a, b].every((f, i) => told(f) === before[i]! + 1), 'both hear it');
});

const done = (w: GroupWorld) => w.peer.sendEvent('ActorAI', { cellKey: HOME, epoch: epochOf(w, HOME), ref: NOBODY, done: true });

test('OT3-3435: a page that reconnects while its script waits for a dropped walk hears that it is over, once: the walk before it is not the one it waits for', async (t) => {
  const { w, a, go } = await spent(t, 4000);
  done(w);
  await until(() => told(a) === 1, 'the first walk is done');
  go(a, 4000);
  await settle(300);
  const dropped = Date.now();
  assert.equal(walks(w).length, 1, 'over the limit');
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.id === a.id), 'gone');
  const back = await w.join('Avis', true);
  await until(() => told(back) > 0, 'before they were back or after', 8000);
  await settle(Math.max(300, dropped + 4800 - Date.now()));
  assert.equal(told(back), 1, 'once');
});

test('OT3-3435: he arrives from the walk before while a dropped one is waited for: "done" is heard once', async (t) => {
  const { w, a, go } = await spent(t, 1200);
  go(a, 4000);
  await settle(300);
  assert.equal(walks(w).length, 1, 'over the limit');
  done(w);
  await until(() => told(a) === 1, 'he stands');
  await settle(1800);
  assert.equal(told(a), 1);
});

test('OT3-3435: the server restarts while a dropped walk is waited for: it is given again', async (t) => {
  const { w, a, go } = await spent(t, 60_000);
  done(w);
  await until(() => told(a) === 1, 'the first walk is done');
  go(a, 4000);
  await settle(300);
  assert.equal(walks(w).length, 1, 'over the limit');
  await w.stop();
  const again = await ristaag(t, w.dataDir), back = await again.join('Avis', true);
  await until(() => walks(again).some((o) => (o['args'] as Body)['x'] === 4000), 'he is sent there');
  assert.equal(told(back), 0, 'and it is not over before');
});
