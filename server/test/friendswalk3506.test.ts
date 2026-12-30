// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3506 (s2242 on 583dfd775): A FRIEND WHO HUNTED ALONG AND GOES ON ALONE. Both pages order Rolf Long-Tooth's first walk (trackerScript), and
// the second order can count as the first one said again: then only one record says where the quest put him. After the friends part he stands at
// his first place for the other one, and the last walk (stage 60) is ordered from there. The cells are those of walkback2461.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as HOME, type Body, type Friend, type GroupWorld } from './partygroup';

const ROLF = 'c:50:1', GRERID = 'c:51:1', OVER = '1,0';
const FIRST = { x: 8216, y: 5000, z: 10 }, SECOND = { x: 8100, y: 3400, z: 10 }, THIRD = { x: 7400, y: 1100, z: 10 };
const row = { ops: ['aifollow', 'aitravel', 'disable', 'enable'], stages: ['bm_bearhunt1:105', 'bm_bearhunt1:15'] };
const refs = { [HOME]: { 'c:50:0': { id: 'rolf long-tooth', ...row }, 'c:51:0': { id: 'grerid axe-wife', ...row } } };
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === ROLF && v.state === 'live');
const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[HOME]?.[ROLF] as (Body & { cell?: string }) | undefined;
const told = (f: Friend) => eventsOf(f.c, 'ActorAI').filter((e) => e['done'] === true).length;
const orders = (w: GroupWorld, pkg: string) => eventsOf(w.peer, 'ScriptOrder').filter((o) => o['kind'] === 'ai' && (o['args'] as Body)['package'] === pkg);
const said = (w: GroupWorld, fs: Friend[]) => JSON.stringify({ facts: fs.map((f) => own(w, f) ?? null), home: live(w, HOME), over: live(w, OVER) }, (_k, v) => (v instanceof Set ? [...v] : v));
const ask = (f: Friend, cellKey: string, args: Body) => f.c.sendEvent('ScriptEffect', { kind: 'ai', cellKey, ref: contentRef(50), script: 'trackerscript', args: { ...args, order: true } as never });
const walk = (f: Friend, cellKey: string, at: typeof FIRST) => ask(f, cellKey, { package: 'travel', ...at });
const epochOf = (w: GroupWorld, cell: string): number => w.server.world['authority'].currentEpoch(cell)!;
const arrives = (w: GroupWorld, phase: string | undefined, cell: string) => w.peer.sendEvent('ActorAI', { cellKey: cell, epoch: epochOf(w, cell), ref: contentRef(50), ...(phase !== undefined ? { vphase: phase } : {}), done: true });

async function woods(t: test.TestContext): Promise<GroupWorld> {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, refs, { 'actor-homes.json': { [HOME]: { 'c:50:0': 1, 'c:51:0': 1 } } });
  w.server.world.acceptScriptOrders = true;
  const sim = w.server.roster.inWorld().find((p) => p.system === true)!, held = w.server.world.peerHolds!;
  w.server.world.authorityEnter(sim, OVER);
  w.server.world.peerHolds = (c) => [HOME, OVER].includes(c) || held(c);
  await until(() => [HOME, OVER].every((c) => w.server.world.holderOf(c) !== undefined), 'both cells are held');
  return w;
}

/** Stage 60, alone, beside him at his first place: the last walk, his arrival, and he comes along against the werewolves. */
async function lastWalk(w: GroupWorld, b: Friend, from?: typeof FIRST): Promise<void> {
  assert.deepEqual(own(w, b)?.pos, from && [from.x, from.y, from.z], `where B's record puts him: ${said(w, [b])}`);
  w.peer.inbox.events = w.peer.inbox.events.filter((e) => e.name !== 'ScriptOrder');
  const before = told(b);
  walk(b, HOME, THIRD);
  await until(() => orders(w, 'travel').length > 0, `the simulator is asked: ${said(w, [b])}`, 6000);
  const o = orders(w, 'travel').at(-1)!, phase = o['vphase'] as string | undefined;
  assert.deepEqual([o['cellKey'], (o['args'] as Body)['x'], o['by']], [HOME, THIRD.x, b.id]);
  await until(() => live(w, HOME).length === 1, `a copy of B's own stands: ${said(w, [b])}`, 6000);
  assert.equal(live(w, HOME)[0]!.phase, phase, 'and it is the one that was asked');
  await settle(300);
  assert.equal(told(b), before, 'nobody says he is there before he is');
  arrives(w, phase, HOME);
  await until(() => told(b) === before + 1, 'B\'s script hears that he is there', 6000);
  ask(b, HOME, { package: 'follow', target: 'player' });
  await until(() => orders(w, 'follow').length > 0 || w.server.world.variants.inCell(HOME).some((v) => v.refKey === ROLF && v.kind === 'escort'), `he comes along: ${said(w, [b])}`, 6000);
}

test('a record that puts him nowhere: from his first place he takes the last walk, arrives and comes along', async (t) => {
  const w = await woods(t), b = await w.join('Brannoc');
  await settle(300);
  await lastWalk(w, b);
});

test('s2242: the whole of it: hunted in the friend\'s world, the friend goes home, a new login, alone', async (t) => {
  const w = await woods(t), a = await w.join('Avis');
  let b = await w.join('Brannoc');
  w.party(a, b);
  await settle(300);
  walk(a, HOME, FIRST);
  await settle(90);
  walk(b, HOME, FIRST);
  await until(() => live(w, OVER).length === 1 && own(w, a)?.cell === OVER, `he stands at the first stop: ${said(w, [a, b])}`);
  const phase = live(w, OVER)[0]!.phase;
  for (const f of [a, b]) walk(f, OVER, SECOND);
  await until(() => orders(w, 'travel').at(-1)?.['vphase'] === phase, 'the second walk');
  await settle(150);
  w.peer.sendEvent('ActorCellChange', { cellKey: OVER, epoch: epochOf(w, OVER), ref: contentRef(50), vphase: phase, toCellKey: HOME, x: 8190, y: 4700, z: 10, rotZ: 0 });
  await until(() => live(w, HOME).length === 1, `he is over the line: ${said(w, [a, b])}`);
  arrives(w, live(w, HOME)[0]!.phase, HOME);
  await settle(200);
  console.log('RECORDS', said(w, [a, b]));
  for (const f of [a, b]) w.server.world.writeFact!(f.charId, HOME, GRERID, { t: 'dead' });
  b.c.close(); a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.system !== true), 'both are gone');
  await settle(10_500); // longer than two same orders count as one
  b = await w.join('Brannoc', true);
  await settle(600);
  await lastWalk(w, b, SECOND); // both scripts sent him there, so it is on both records
});
