// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2462: the scripts of a room run in the frame it has loaded, and the page names its new cell a frame later. An
// order said in between was "out of reach" and dropped; krishScript, the Arena's duel and the Skaal's werewolf say theirs once.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { ScriptOrders } from '../src/core/scriptorders';
import { metrics } from '../src/metrics';
import { contentRef, eventsOf, groupWorld, GROUP_CELL as CELL, settle, until, type Body, type Friend, type GroupWorld } from './partygroup';
import type { JsLike } from '../src/proto/lser';

const KRISH = 31053, FAR = 'seyda neen, arrille\'s tradehouse';
const TABLES = { 'script-classes.json': { krishscript: { run: 'client', why: ['reads-player', 'story-global'], attachedTo: [],
  analysis: { globalsRead: ['krishcount'], readsPlayer: ['journal'], journalRead: ['bm_frostgiant1'] } } } };
const REFS = { [CELL]: { [`c:${KRISH}:0`]: { id: 'bm_riekling_krish_uniqu' } } };
const say = (f: Friend, index: number, kind: string, args: Body, script = 'krishScript'): void =>
  f.c.sendEvent('ScriptEffect', { ref: contentRef(index), cellKey: CELL, kind, args: { ...args, order: true }, script });
const orders = (w: GroupWorld, by: Friend): Body[] => eventsOf(w.peer, 'ScriptOrder').filter((o) => o['by'] === by.id);
const count = (result: string, kind = 'spell'): number => metrics.scriptOrders.get({ kind, result }) ?? 0;
const early = (): number => (['spell', 'aisetting', 'stat'] as const).reduce((n, k) => n + count('early', k), 0);
async function outside(t: TestContext): Promise<{ w: GroupWorld; a: Friend }> {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, REFS, TABLES), a = await w.join('Avis');
  await w.walk(a, FAR);
  return { w, a };
}
/** As at 08:12:55 in s1885: the order, 29 ms, the cell. */
const thenEnter = async (w: GroupWorld, a: Friend): Promise<void> => { await settle(29); await w.walk(a, CELL); };

test('2462: a calm said a frame before the page names the room is on the record, though it is said once', async (t) => {
  const { w, a } = await outside(t);
  say(a, KRISH, 'aisetting', { op: 'set', setting: 'fight', value: 30 });
  await thenEnter(w, a);
  await until(() => w.server.playerStore.getCached(a.charId)?.calms?.['bm_riekling_krish_uniqu'] === 30, 'on the record', 1500);
});

// The party trial of 24 December, 07:37: two friends set down beside Krish together, and he struck the one who had not spoken with him.
for (const [who, both] of [['both pages say it', true], ['only the leader\'s page says it', false]] as const) {
  test(`2462: two friends arrive beside him together, ${who}: the simulator has him calm toward both, and nothing of theirs reaches the shared one`, async (t) => {
    const { w, a } = await outside(t), b = await w.join('Brannoc'), s = await w.join('Stranger');
    await w.walk(b, FAR);
    w.party(a, b);
    for (const f of both ? [a, b] : [a]) say(f, KRISH, 'aisetting', { op: 'set', setting: 'fight', value: 30 });
    await settle(29);
    await Promise.all([w.walk(a, CELL), w.walk(b, CELL)]);
    const calm = (f: Friend): unknown => ((eventsOf(w.peer, 'AvatarCalms').at(-1)?.['calms'] ?? []) as { id: number; fight: Body }[]).find((r) => r.id === f.id)?.fight['bm_riekling_krish_uniqu'];
    await until(() => calm(a) === 30 && calm(b) === 30, 'calm toward both', 1000);
    assert.equal(calm(s), undefined, 'not toward a stranger');
    assert.deepEqual([...orders(w, a), ...orders(w, b)], []);
    assert.equal(w.server.playerStore.getCached(b.charId)?.calms?.['bm_riekling_krish_uniqu'], both ? 30 : undefined);
  });
}

test('2462: the orders of that frame go out once each, in the order they were said, before what is said in the room', async (t) => {
  const { w, a } = await outside(t);
  const said = ['one', 'two', 'three', 'four', 'five'];
  for (const s of said.slice(0, 3)) say(a, 50, 'spell', { op: 'add', spell: s });
  await settle(29);
  a.c.sendCellChange(CELL, 4096, 4096, 0);
  for (const s of said.slice(3)) say(a, 50, 'spell', { op: 'add', spell: s });
  await until(() => orders(w, a).length === 5, 'all five', 1500);
  await settle(ScriptOrders.CELL_WAIT_MS + 300);
  assert.deepEqual(orders(w, a).map((o) => (o['args'] as Body)['spell']), said);
});

test('2462: from afar, and no cell follows: dropped as before when the wait is over', async (t) => {
  const { w, a } = await outside(t), before = count('out_of_reach');
  say(a, 50, 'spell', { op: 'add', spell: 'one' });
  await settle(400);
  assert.equal(count('out_of_reach') - before, 0, 'it waits');
  await w.walk(a, 'balmora, guild of mages'); // another room is not that room
  await until(() => count('out_of_reach') - before === 1, 'dropped', ScriptOrders.CELL_WAIT_MS + 1000);
  await w.walk(a, CELL);
  await settle(300);
  assert.deepEqual(orders(w, a), [], 'too late');
});

test('2462: a "stop fighting" that waited in vain ends no fight begun meanwhile', async (t) => {
  const { w, a } = await outside(t), over: string[] = [];
  w.server.world.onQuestFight = { begun: () => undefined, over: (_p, refKey) => { over.push(refKey); }, waits: () => undefined };
  say(a, 50, 'combat', { on: false, target: 'player' });
  await until(() => over.length > 0, 'heard on arrival, as before', 1000);
  await settle(300);
  const heard = over.length;
  await settle(ScriptOrders.CELL_WAIT_MS + 200);
  assert.equal(over.length, heard, 'and not again when the wait is over');
});

test('2462: one order that fails takes no other along', async (t) => {
  const { w, a } = await outside(t), was = early(), so = w.server.world.scriptOrders, handle = so.handle.bind(so);
  for (const s of ['one', 'two', 'three']) say(a, 50, 'spell', { op: 'add', spell: s });
  await until(() => early() - was === 3, 'all three wait', 1000);
  so.handle = (p, o, ...rest) => (o.args['spell'] === 'one' ? Promise.reject(new Error('broken')) : handle(p, o, ...rest));
  await w.walk(a, CELL);
  await until(() => orders(w, a).length === 2, 'the two behind it', 1500);
  assert.deepEqual(orders(w, a).map((o) => (o['args'] as Body)['spell']), ['two', 'three']);
});

test('2462: a flood from afar: a fixed number waits, the rest is judged at once, and what waited meets the minute\'s limit', async (t) => {
  const { w, a } = await outside(t), before = count('out_of_reach'), was = early();
  for (let i = 0; i < 100; i++) say(a, 50, 'spell', { op: 'add', spell: `s${i % 4}`, n: i }, 'floodscript');
  await until(() => early() - was + count('out_of_reach') - before === 100, 'all heard', 1500);
  assert.equal(early() - was, ScriptOrders.MAX_CELL_WAIT);
  await w.walk(a, CELL);
  await settle(500);
  assert.ok(orders(w, a).length <= 4 * ScriptOrders.MAX_PER_REF_KIND_PER_MIN, `${orders(w, a).length} went out`);
});

test('2462: who leaves while it waits: nothing goes out, nor after a new login in that room', async (t) => {
  const { w, a } = await outside(t);
  say(a, 50, 'spell', { op: 'add', spell: 'one' });
  await settle(29);
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.id === a.id), 'gone', 4000);
  const back = await w.join('Avis', true);
  await settle(ScriptOrders.CELL_WAIT_MS + 300);
  assert.deepEqual([...orders(w, a), ...orders(w, back)], []);
});

// OT3-3450: mandasGuards calms its seven once. Nobody had loaded their room since the server started, and they are in none of the tables.
test('2462: a room nobody has loaded, somebody in no table: the calm and the "stop fighting" wait for the cell too, and reach the simulator', async (t) => {
  const { w, a } = await outside(t), ROOM = 'milk, mandas\' cave', GUARD = 60;
  w.server.world.simExpected = () => true;
  const order = (kind: string, args: Body): void => a.c.sendEvent('ScriptEffect', { ref: contentRef(GUARD), cellKey: ROOM, kind, args: { ...args, order: true }, script: 'mandasGuards' });
  order('aisetting', { op: 'set', setting: 'fight', value: 30 });
  order('combat', { on: false });
  await settle(29);
  await w.walk(a, ROOM);
  await settle(200);
  w.peer.sendCellChange(ROOM, 0, 0, 0); // the simulator comes after the player, as it does
  const got = (): unknown[] => orders(w, a).filter((o) => o['cellKey'] === ROOM).map((o) => o['kind']);
  for (let i = 0; i < 30 && got().length < 2; i++) { w.server.world.sweepOrders(); await settle(200); }
  assert.deepEqual(got(), ['aisetting', 'combat']);
});

test('2462: of a room nobody has loaded, an order whose cell never comes is dropped when the wait is over, and what is no order at once', async (t) => {
  const { w, a } = await outside(t), ROOM = 'milk, mandas\' cave', before = count('out_of_reach', 'aisetting');
  const effects = (): number => metrics.scriptEffects.get({ kind: 'additem', result: 'out_of_reach' }) ?? 0, was = effects();
  const say = (kind: string, args: Body): void => a.c.sendEvent('ScriptEffect', { ref: contentRef(60), cellKey: ROOM, kind, args: args as JsLike, script: 'mandasGuards' });
  say('additem', { item: 'gold_001', count: 5 });
  say('aisetting', { op: 'set', setting: 'fight', value: 30, order: true });
  await until(() => effects() - was === 1, 'the gift', 1000);
  assert.equal(count('out_of_reach', 'aisetting') - before, 0, 'the order waits');
  await until(() => count('out_of_reach', 'aisetting') - before === 1, 'dropped', ScriptOrders.CELL_WAIT_MS + 1000);
  assert.deepEqual(orders(w, a), []);
});
