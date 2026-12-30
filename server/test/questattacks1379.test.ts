// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1379: A LINE'S FIGHT THAT NOBODY COULD BEGIN AGAIN. Carnius Magius's "Skaal attack" (CO_13, the end
// of Raven Rock) writes 40, sets him on the player and is asked at 30 only. In the original he stays hostile. Here he
// stood calm after a death, a Recall or a reload (finding 1378's cause), with nothing more to say that begins it.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { TestClient } from './helpers';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', FAR = '6,6', NPC = 'carnius magius';

test('finding 1379 scan: the quest lines that begin a fight with the player and are barred by their own stage', { skip: MW ? false : 'no game files' }, async () => {
  const { questAttacksOf } = await import('../tools/dialogue-fights.mjs' as string) as { questAttacksOf: (r: string, s: string, subs: [string, Buffer][], z: (b?: Buffer) => string) => string[][] };
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as { readRecords: (p: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined };
  const got = new Set<string>();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) {
    for (const rec of readRecords(join(MW!, f))) {
      const result = rec.type === 'INFO' ? zstr(sub(rec, 'BNAM')) : '';
      if (result) for (const a of questAttacksOf(result, zstr(sub(rec, 'ONAM')), rec.subs, zstr)) got.add(a.join('|'));
    }
  }
  assert.deepEqual([...got].filter((r) => !r.endsWith('|co_13a|30')).sort(), ['carnius magius|carnius magius|co_13|40', 'hairan|hairan|mv_innocentashlanders|75',
    'lucan ostorius2|lucan ostorius2|mv_thieftrader|90', 'mastrius|mastrius|va_vampcurse|90']);
});

const world = (t: TestContext): Promise<GroupWorld> => groupWorld(t, {}, { [CELL]: { 'c:50:0': { id: NPC, stages: ['co_13'], ops: ['kill'] } } },
  { 'content-table.json': { questAttacks: [[NPC, NPC, 'co_13']] } });
const live = (w: GroupWorld) => w.server.world.variants.inCell(CELL).filter((v) => v.refKey === X && v.state === 'live');
const orders = (w: GroupWorld) => eventsOf(w.peer, 'ScriptOrder').filter((e) => e['kind'] === 'combat');
const stage = (w: GroupWorld, f: Friend, n: number) => w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})['co_13'] = n; });

/** He says the line (or the client only claims so), and the fight is on. */
async function line(w: GroupWorld, f: Friend, talk: boolean, speaker = NPC): Promise<void> {
  stage(w, f, 30);
  if (talk) {
    f.c.sendEvent('DialogueLock', { ref: contentRef(50), cellKey: CELL, want: true });
    await f.c.waitEvent('DialogueLockResult');
  }
  f.c.sendEvent('ScriptEffect', { ref: contentRef(50), cellKey: CELL, kind: 'combat', args: { on: true, target: 'player' }, script: `@dialogue:${speaker}` });
  await settle(200);
  stage(w, f, 40);
  w.blow(f, 50, NPC);
  await until(() => live(w).length === 1, 'the fight');
}
async function again(w: GroupWorld, f: Friend): Promise<void> {
  await settle(2300);
  await w.walk(f, FAR);
  await until(() => live(w).length === 0 && w.server.forks.size === 0, 'his copy goes with them');
  await w.walk(f, CELL);
}

test('finding 1379: Carnius fights on when they come back, until he is done with', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis');
  await line(w, a, true);
  await again(w, a);
  await until(() => live(w).length === 1 && orders(w).length === 1, 'he fights them again');
  stage(w, a, 60);
  await again(w, a);
  await settle(6300);
  assert.equal(live(w).length, 0, 'CO_13 60: over');
});

test('finding 1379: only a line the game has, said in a conversation', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis');
  await line(w, a, false);
  await again(w, a);
  await settle(6300);
  assert.equal(orders(w).length, 0, 'no conversation');
  await line(w, a, true, 'fargoth');
  await again(w, a);
  await settle(6300);
  assert.equal(orders(w).length, 0, 'no such line');
});

// Finding 2545 (OT3-3413): who left the build before 1379 in the middle of it has the stage and no record of the fight.
test('finding 2545: a character from before the fix finds him fighting on at the next login', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis');
  stage(w, a, 40);
  // Made long ago: the login puts nothing right for somebody who has no looks yet (connection.ts).
  w.server.playerStore.update(a.charId, (d) => { d.appearance = { race: 'nord', isMale: true, head: 'h', hair: 'h', class: 'warrior', name: 'Avis' }; });
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === 'Avis'), 'the page is closed');
  assert.equal(w.server.playerStore.getCached(a.charId)?.calledOut, undefined, 'nothing is kept');
  const back = await w.join('Avis', true);
  await until(() => live(w).length === 1 && orders(w).length === 1, 'he fights them');
  assert.equal(orders(w)[0]!['by'], back.id);
});
