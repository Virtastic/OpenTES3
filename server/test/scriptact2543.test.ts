// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2543: WHAT A SCRIPT DID ON A PAGE THAT IS GONE. The line was dead, a script showed a bridge, locked a door, set
// somebody on the player, once, and the page was loaded anew. The script's number was kept (1162), the act was not. The next page says it
// right behind Ready, before it stands anywhere, and names the object by its place in the game files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TestClient } from './helpers';
import type { JsLike } from '../src/proto/lser';
import { GROUP_CELL as CELL, eventsOf, groupWorld, settle, until, type Body, type Friend, type GroupWorld } from './partygroup';

const FAR = 'a canal', ref = (id: string) => ({ id, ops: ['enable', 'disable', 'lock', 'move'], stages: [] as string[] });
const REFS = { [FAR]: { 'c:60:0': ref('bridge a'), 'c:61:0': ref('force field'), 'c:62:0': ref('door') } };
const TABLES = { 'script-classes.json': { karrodscript: { run: 'client', why: ['reads-player'], attachedTo: ['karrod'], analysis: { globalsRead: [], readsPlayer: ['journal'], refWrites: ['startcombat'] } } } };

/** Avis has played, closed the page, and `tail` is the first thing the next one says. `then`: before it names its cell. */
async function nextPage(t: test.TestContext, tail: [string, Record<string, JsLike>][], then?: (w: GroupWorld, c: TestClient) => Promise<void>): Promise<{ w: GroupWorld; a: Friend; b: Friend; facts: (f: Friend, cell: string) => Record<string, unknown> }> {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, REFS, TABLES), a = await w.join('Avis'), b = await w.join('Stranger');
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.id === a.id), 'the page is gone');
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting('Avis');
  tail.forEach(([name, body], i) => c.sendEvent(name, { ...body, oseq: i + 1 }));
  await settle(300);
  if (then) await then(w, c);
  c.sendCellChange(CELL, 4096, 4096, 0);
  await until(() => w.server.roster.inWorld().some((p) => p.name === 'Avis' && p.cellKey === CELL), 'they stand there');
  await settle(400);
  const me = w.server.roster.inWorld().find((p) => p.name === 'Avis')!;
  return { w, b, a: { c, id: me.id, name: 'Avis', charId: me.charId, me }, facts: (f, cell) => (w.server.playerStore.getCached(f.charId)?.facts?.[cell] ?? {}) as Record<string, unknown> };
}
const shows = (key: string, enabled: boolean): [string, Record<string, JsLike>] => ['ObjectEnabled', { key, cellKey: FAR, enabled, script: 'puzzlecanal' }];
const effect = (key: string, cellKey: string, kind: string, args: Record<string, JsLike>): [string, Record<string, JsLike>] => ['ScriptEffect', { key, cellKey, kind, args, script: 'karrodscript' }];

test('finding 2543: a bridge shown, a field taken away, a door locked: theirs, on this page too, and nobody else\'s', async (t) => {
  const r = await nextPage(t, [shows('c:61:1', false), shows('c:60:1', false), shows('c:60:1', true), effect('c:62:1', FAR, 'lock', { level: 100 })]);
  const mine = r.facts(r.a, FAR);
  assert.deepEqual(mine['c:61:1'], { t: 'disabled' });
  assert.deepEqual(mine['c:62:1'], { t: 'lock', level: 100 });
  assert.notEqual((mine['c:60:1'] as { t?: string } | undefined)?.t, 'disabled', 'the last word on the bridge');
  assert.deepEqual(r.facts(r.b, FAR), {});
  const told = JSON.stringify([...eventsOf(r.a.c, 'ObjectEnabled'), ...eventsOf(r.a.c, 'PhaseView').filter((v) => v['full'] !== true)]);
  assert.match(told, /61/, 'this page did not run the script: it is told');
});

test('finding 2543: a fight ordered on the dead line goes to the simulator when the page stands there, once', async (t) => {
  const r = await nextPage(t, [effect('c:51:1', CELL, 'combat', { on: true, target: 'player', order: true })], async (w) => {
    await settle(2_500); // longer than an order waits that was only a frame early (2462)
    assert.deepEqual(eventsOf(w.peer, 'ScriptOrder'), [], 'nobody stands there yet');
  });
  const orders = eventsOf(r.w.peer, 'ScriptOrder').filter((o) => o['kind'] === 'combat');
  assert.equal(orders.length, 1);
  assert.equal(orders[0]!['by'], r.a.id);
});

test('findings 2543 and 2462: a fight ordered on the dead line in a room nobody has loaded since waits for the page as well', async (t) => {
  const CELLAR = 'a cellar nobody knows';
  const r = await nextPage(t, [effect('c:71:1', CELLAR, 'combat', { on: true, target: 'player', order: true })], async (w) => {
    await settle(2_500);
    assert.deepEqual(eventsOf(w.peer, 'ScriptOrder'), [], 'nobody stands there yet');
    w.server.world.authorityEnter(w.server.roster.systemsInWorld()[0]!, CELLAR); // the simulator takes it as somebody comes
    await until(() => w.server.world.holderOf(CELLAR) !== undefined, 'the simulator has it');
  });
  await r.w.walk(r.a, CELLAR);
  await settle(300);
  assert.equal(eventsOf(r.w.peer, 'ScriptOrder').filter((o) => o['kind'] === 'combat').length, 1);
});

test('finding 2543: an actor the script placed beside them, once', async (t) => {
  const ask = { tempId: 0, actor: true, recordId: 'a hunter', cellKey: CELL, x: 4096, y: 4096, z: 0, rotZ: 0, count: 1, stored: true };
  const r = await nextPage(t, [['ObjectSpawnRequest', ask]]);
  assert.equal(eventsOf(r.w.peer, 'QuestSpawn').filter((e) => e['recordId'] === 'a hunter').length, 1);
  await r.w.walk(r.a, FAR);
  await r.w.walk(r.a, CELL);
  await settle(300);
  assert.equal(eventsOf(r.w.peer, 'QuestSpawn').filter((e) => e['recordId'] === 'a hunter').length, 1, 'and no more');
});

test('finding 2543: what is not of their own story is not changed by a late report, nor is anything long after the join', async (t) => {
  const r = await nextPage(t, [['ObjectEnabled', { key: 'c:999:1', cellKey: CELL, enabled: false, script: 'puzzlecanal' }], effect('c:998:1', CELL, 'lock', { level: 50 }), ['ObjectEnabled', { key: 'n:5', cellKey: CELL, enabled: false, script: 'x' }]]);
  assert.deepEqual(r.facts(r.a, CELL), {});
  const row = (r.w.server.world as unknown as { cells: { getCached(k: string): { enabled?: object; locks?: object } | undefined } }).cells.getCached(CELL);
  assert.deepEqual([row?.enabled ?? {}, row?.locks ?? {}], [{}, {}], 'nor the shared world');
  r.a.me.joinedWorldAt = Date.now() - 120_000;
  r.a.me.replayFrom = undefined;
  r.a.c.sendEvent(...shows('c:61:1', false));
  await settle(300);
  assert.deepEqual(r.facts(r.a, FAR), {});
});

test('finding 2543, from the review: a friend beside them keeps what they have done since', async (t) => {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, { ...REFS, [CELL]: { 'c:63:0': ref('gate') } }, { ...TABLES,
    'phase-quests.json': { gate_q: { name: 'The Gate', stages: [10] } }, 'phase-ref-effects.json': { stages: { 'gate_q:10': [{ op: 'lock', target: 'gate' }] }, unattributed: [], writers: {} } });
  let a = await w.join('Avis');
  const b = await w.join('Brannoc');
  for (const f of [a, b]) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})['gate_q'] = 10; }); // both are at the stage that locks it
  w.party(a, b);
  await settle(300);
  const gate = (f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.['c:63:1'];
  a.c.sendEvent('ScriptEffect', { ref: { __refnum: { index: 63, contentFile: 1 } }, cellKey: CELL, kind: 'lock', args: { level: 30 }, script: 'karrodscript' });
  await until(() => gate(b) !== undefined, 'what a script does while they stand together is for both');
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === 'Avis'), 'the page is gone');
  b.c.sendEvent('ScriptEffect', { ref: { __refnum: { index: 63, contentFile: 1 } }, cellKey: CELL, kind: 'lock', args: { level: 5 }, script: 'karrodscript' });
  await until(() => (gate(b) as { level?: number }).level === 5, 'the friend goes on alone');
  a = await w.join('Avis', true);
  a.c.sendEvent(...effect('c:63:1', CELL, 'lock', { level: 100 }));
  await until(() => (gate(a) as { level?: number } | undefined)?.level === 100, 'the late report is theirs');
  assert.deepEqual(gate(b), { t: 'lock', level: 5 });
});
