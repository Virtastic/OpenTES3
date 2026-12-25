// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1758: ONE SCRIPT MOVES SEVEN PEOPLE AT ONCE. Raven Rock's ColonyAssassin (the murder is told of) puts Falco, two
// guards and four townspeople in their places in one frame. The page says each move twice: as the script's effect, which is the
// character's own fact, and as "this one stands there now". The second was counted, five a minute, before the server saw that there
// was nothing to do with it: the sixth and the seventh were a mark on an honest player, and the next move that did matter was refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { contentRef, eventsOf, groupWorld, settle, GROUP_CELL, type Friend } from './partygroup';

const SHOPKEEPER = 77; // no quest's: a move of theirs is the holder's to make
const PEOPLE: [who: string, index: number, dest: string][] = [
  ['falco', 40, ''], ['afer', 41, ''], ['garnas', 42, ''], // within the town
  ['gidar', 43, 'house of gidar'], ['sabinus', 44, 'house of sabinus'], ['gamin', 45, 'mine entrance'], ['apronia', 46, 'the bar'],
];
const REFS = { [GROUP_CELL]: Object.fromEntries(PEOPLE.map(([id, i]) => [`c:${i}:0`, { id, ops: ['move'], stages: ['co_12a:10'] }])) };
const move = (f: Friend, index: number, dest: string, x: number, script: string): void => {
  f.c.sendEvent('ActorAI', { cellKey: GROUP_CELL, epoch: 0, ref: contentRef(index), position: { cell: dest, x, y: 700, z: 20 } });
  f.c.sendEvent('ScriptEffect', { ref: contentRef(index), cellKey: GROUP_CELL, kind: 'move', script, args: { x, y: 700, z: 20, destCellKey: dest || GROUP_CELL } });
};

for (const classes of [true, false]) for (const together of [false, true]) {
  test(`finding 1758: seven people moved by one script, ${together ? 'a friend beside them' : 'alone'}, script classes ${classes ? 'on' : 'off'}`, async (t) => {
    const w = await groupWorld(t, { sharing: { scriptClasses: classes } }, REFS);
    const marks: string[] = [];
    (w.server.world as unknown as { moderationNote: (a: string, k: string) => void }).moderationNote = (_a, k) => { marks.push(k); };
    const who = [await w.join('Avis')];
    if (together) { who.push(await w.join('Brannoc')); w.party(who[0]!, who[1]!); }
    for (const f of who) PEOPLE.forEach(([, i, dest], n) => move(f, i, dest, 500 + 10 * n, 'ColonyAssassin'));
    await settle(500);
    for (const f of who) for (const [id, i, dest] of PEOPLE) {
      const cell = dest || GROUP_CELL;
      const fact = w.server.world.viewerFacts?.(f.charId, GROUP_CELL)?.[`c:${i}:1`];
      assert.deepEqual([id, fact?.t, fact?.t === 'moved' ? fact.cell : undefined], [id, 'moved', cell], `${f.name} has ${id} where the script put them`);
    }
    assert.deepEqual(marks, [], 'nothing on an honest player');
    // The next script's move, of somebody who is everybody's: it reaches the simulator, once from each page.
    w.peer.inbox.events.length = 0;
    for (const f of who) move(f, SHOPKEEPER, '', 900, 'shopScript');
    await settle(500);
    const got = eventsOf(w.peer, 'ActorAI').filter((e) => e['position'] !== undefined).length;
    assert.equal(got, who.length, 'the minute\'s allowance was not used up by moves that ask nothing of the simulator');
  });
}

test('finding 1758: a script in a loop is still stopped at five a minute, and marked', async (t) => {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, REFS);
  const marks: string[] = [];
  (w.server.world as unknown as { moderationNote: (a: string, k: string) => void }).moderationNote = (_a, k) => { marks.push(k); };
  const a = await w.join('Avis');
  w.peer.inbox.events.length = 0;
  for (let n = 0; n < 9; n++) { move(a, SHOPKEEPER + n, '', 900 + n, 'loopScript'); }
  await settle(500);
  assert.equal(eventsOf(w.peer, 'ActorAI').filter((e) => e['position'] !== undefined).length, 5);
  assert.deepEqual(marks, Array(4).fill('position_claim'));
});
