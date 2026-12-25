// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2461: ROLF LONG-TOOTH IN THE RISTAAG (BM_BearHunt1, trackerScript). His home cell is -22,23. His first walk ends
// 24 units over the edge, in -21,23: the quest puts him there for whoever it is (OT3-357). His second walk leads back over the edge. The
// copy walked, the server's word stayed at the first stop: "he is there" was not heard from the new cell, no order found him any more,
// and the next stage stood him up at the first stop again. Here: the edge between 0,0 (home) and 1,0, and a third cell 0,1.
import test from 'node:test';
import assert from 'node:assert/strict';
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
  // In the played run each friend had him there by their own script (the second one's asked again); here the second one's order was a repeat until finding 2536; now each has him there already.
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

test('finding 2461: two strangers whose scripts send him over the edge at the same time: he is there for each of them', async (t) => {
  const w = await ristaag(t), a = await w.join('Avis'), b = await w.join('Brannoc');
  await hold(w);
  await settle(300);
  send(a, HOME, FIRST);
  await sees(() => own(w, a)?.cell === OVER, () => said(w, [a, b]));
  send(b, HOME, FIRST);
  await sees(() => own(w, b)?.cell === OVER, () => `for the second one, too: ${said(w, [a, b])}`, 3000);
});
