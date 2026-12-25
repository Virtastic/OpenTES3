// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2464 (OT3-3456): SENT ON BY HIS OWN SCRIPT, HE STOOD STILL. Urvel Dulni follows the player to the shrine (TR_ShrineDead 50), then
// dulniScript walks him two legs, each waiting for GetAIPackageDone. The first AiTravel to somebody who follows ended the
// following and was dropped itself: nobody walked, nobody was noted as waiting, and stage 60 never came. Rigmor
// (BM_Trial 105) is sent to the wolves the same way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as HOME, type Body, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', SHRINE = 'a temple shrine';
const LEG1 = { x: 2190, y: -2471, z: 4 }, LEG2 = { x: 1900, y: -2146, z: -173 };

async function world(t: test.TestContext) {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, { [HOME]: { 'c:50:0': { id: 'urvel dulni' } } });
  w.server.world.acceptScriptOrders = true;
  const epochs = new Map([[HOME, w.epoch]]);
  const copies = (cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X);
  const order = (f: Friend, cellKey: string, args: Body) =>
    f.c.sendEvent('ScriptEffect', { kind: 'ai', cellKey, ref: contentRef(50), script: 'dulniscript', args: { ...args, order: true } as never });
  const orders = (f?: Friend) => eventsOf(w.peer, 'ScriptOrder').filter((o) => o['kind'] === 'ai' && (f === undefined || o['by'] === f.id));
  const follow = async (f: Friend) => {
    order(f, HOME, { package: 'follow', target: 'player' });
    await until(() => copies(HOME).length === 1, 'he follows');
  };
  /** Through the door: the friends, then he. */
  const inside = async (...who: Friend[]) => {
    const vphase = copies(HOME)[0]!.phase;
    for (const f of who) await w.walk(f, SHRINE);
    w.peer.sendCellChange(SHRINE, 0, 0, 0);
    epochs.set(SHRINE, ((await w.peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === SHRINE)).value as { epoch: number }).epoch);
    w.peer.sendEvent('ActorCellChange', { cellKey: HOME, epoch: w.epoch, ref: contentRef(50), vphase, toCellKey: SHRINE, x: 2017, y: -2146, z: -173, rotZ: 0 });
    await until(() => copies(SHRINE).length === 1, 'he came along');
    await settle(150);
  };
  const walk = async (f: Friend, cell: string, leg: Body): Promise<Body> => {
    const n = orders(f).length;
    order(f, cell, { package: 'travel', ...leg });
    await until(() => orders(f).length > n, `${f.name}'s walk reaches the simulator`, 8000);
    const o = orders(f).at(-1)!;
    assert.equal((o['args'] as Body)['x'], leg['x']);
    return o;
  };
  const arrive = (cellKey: string, o: Body) => w.peer.sendEvent('ActorAI', { cellKey, epoch: epochs.get(cellKey)!, ref: contentRef(50), done: true,
    ...(o['vphase'] ? { vphase: o['vphase'] as string } : {}) });
  const told = (f: Friend) => eventsOf(f.c, 'ActorAI').filter((e) => e['done'] === true).length;
  return { ...w, copies, order, orders, follow, inside, walk, arrive, told };
}

test('finding 2464: one player alone: he walks both legs, and each arrival is told', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis');
  await w.follow(a);
  await w.inside(a);
  for (const [i, leg] of [LEG1, LEG2].entries()) {
    const o = await w.walk(a, SHRINE, leg);
    assert.equal(o['vphase'], w.copies(SHRINE)[0]?.phase, 'the walk is for the copy that stands there now');
    await settle(200);
    assert.equal(w.told(a), i, 'not before he is there');
    w.arrive(SHRINE, o);
    await until(() => w.told(a) === i + 1, `arrival ${i + 1} is told`, 4000);
  }
  assert.equal(w.copies(SHRINE)[0]?.follow, undefined, 'he follows nobody any more');
  w.order(a, SHRINE, { package: 'follow', target: 'player' });
  await until(() => w.copies(SHRINE)[0]?.follow === a.id, 'and at stage 60 he follows again');
});

test('finding 2464: two friends whose pages both send him: one body, and both hear of each arrival', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis'), b = await w.join('Bera');
  w.party(a, b);
  await w.follow(a);
  await w.inside(a, b);
  for (const [i, leg] of [LEG1, LEG2].entries()) {
    const n = w.orders().length;
    for (const f of [a, b]) w.order(f, SHRINE, { package: 'travel', ...leg });
    await until(() => w.orders().length > n, `leg ${i + 1} reaches the simulator`, 8000);
    await settle(2500); // the queue's pass: a walk that waited for the copy is out by now
    const out = w.orders().slice(n);
    assert.deepEqual([...new Set(out.map((o) => o['vphase']))], [w.copies(SHRINE)[0]?.phase], 'the one they share');
    w.arrive(SHRINE, out.at(-1)!);
    await until(() => w.told(a) === i + 1 && w.told(b) === i + 1, `both hear of arrival ${i + 1}`, 4000);
  }
});

test('finding 2464: sent on where he was fetched: their own copy walks, never the one everybody sees', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis'), stranger = await w.join('Stranger');
  await w.follow(a);
  const o = await w.walk(a, HOME, { x: 4900, y: 4300, z: 0 }); // inside the cell, as Rigmor's way to the pen
  assert.ok(o['vphase'], 'a copy');
  w.arrive(HOME, o);
  await until(() => w.told(a) === 1, 'the arrival is told', 4000);
  assert.equal(w.told(stranger), 0);
});

test('finding 2464: "stay here" still only ends the following', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis');
  await w.follow(a);
  await w.inside(a);
  w.order(a, SHRINE, { package: 'wander', range: 0, duration: 0 });
  await until(() => w.copies(SHRINE).length === 1 && w.copies(SHRINE)[0]!.follow === undefined, 'he stays');
  await settle(2500);
  assert.equal(w.orders().length, 0);
});

/** Rigmor's way: fetched in his hut, out of the door with both, and sent on there, to a place in that same cell. */
test('finding 2464: Rigmor and two friends: out of the hut, then to the pen, whoever says it first, and the slower one hears of each arrival', async (t) => {
  const HUT = 'a skaal hut', PEN = [{ x: 4900, y: 4300, z: 0 }, { x: 5300, y: 4500, z: 0 }] as const;
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, { [HUT]: { 'c:50:0': { id: 'rigmor halfhand' } } });
  w.server.world.acceptScriptOrders = true;
  const a = await w.join('Avis'), b = await w.join('Bera');
  w.party(a, b);
  for (const f of [a, b]) await w.walk(f, HUT);
  w.peer.sendCellChange(HUT, 0, 0, 0);
  const hut = ((await w.peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === HUT)).value as { epoch: number }).epoch;
  const copies = (cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X);
  const order = (f: Friend, cellKey: string, args: Body) =>
    f.c.sendEvent('ScriptEffect', { kind: 'ai', cellKey, ref: contentRef(50), script: 'rigmorscript', args: { ...args, order: true } as never });
  const orders = () => eventsOf(w.peer, 'ScriptOrder').filter((o) => o['kind'] === 'ai' && (o['args'] as Body)['package'] === 'travel');
  const told = (f: Friend) => eventsOf(f.c, 'ActorAI').filter((e) => e['done'] === true).length;
  order(a, HUT, { package: 'follow', target: 'player' });
  await until(() => copies(HUT).length === 1, 'he follows');
  const vphase = copies(HUT)[0]!.phase;
  for (const f of [a, b]) await w.walk(f, HOME);
  w.peer.sendCellChange(HOME, 4096, 4096, 0);
  let epoch = 0; // the grant of now, not the one from before the hut
  await until(() => { const g = eventsOf(w.peer, 'ActorAuthorityGrant').filter((v) => v['cellKey'] === HOME).at(-1); epoch = Number(g?.['epoch'] ?? 0); return epoch > 0; }, 'outside is held');
  w.peer.sendEvent('ActorCellChange', { cellKey: HUT, epoch: hut, ref: contentRef(50), vphase, toCellKey: HOME, x: 4100, y: 4100, z: 0, rotZ: 0 });
  await until(() => copies(HOME).length === 1, 'he came out with them');
  await settle(150);
  // As the engine: every walk it is told of ends, one to where he stands already at once.
  let answered = orders().length;
  const answer = () => {
    for (const o of orders().slice(answered)) {
      answered++;
      assert.equal(o['cellKey'], HOME);
      assert.equal(o['vphase'], copies(HOME)[0]?.phase, 'for the copy they share, never for the one everybody sees');
      w.peer.sendEvent('ActorAI', { cellKey: HOME, epoch, ref: contentRef(50), done: true, vphase: o['vphase'] as string });
    }
  };
  for (const [i, leg] of PEN.entries()) {
    const [quick, slow] = i === 0 ? [b, a] : [a, b]; // the first word is the friend's he does not follow
    const n = orders().length, q = told(quick);
    order(quick, HOME, { package: 'travel', ...leg });
    await until(() => orders().length > n, `leg ${i + 1} reaches the simulator`, 8000);
    assert.equal((orders().at(-1)!['args'] as Body)['x'], leg.x);
    answer();
    await until(() => told(quick) > q, `arrival ${i + 1} is told`, 4000);
    await settle(300);
    const m = told(slow); // their script is behind: its order clears what the page has heard
    order(slow, HOME, { package: 'travel', ...leg });
    await until(() => { answer(); return told(slow) > m; }, `the slower one hears of arrival ${i + 1} after their own order`, 4000);
  }
  assert.equal(copies(HOME).length, 1);
  assert.equal(copies(HOME)[0]!.follow, undefined);
});
