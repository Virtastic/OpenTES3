// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3569 (rest of finding 525): two in one party stand by the one copy of an NPC, which follows Avis. Brannoc says the line that turns
// him on "the player". The simulator lets no follower of Avis fight Avis's friend, so the server says that a line did it (`turns`), and
// only then: in a talk, about a copy. What the simulator does with it: wasm-build/lua-tests/run.lua, "OT3-3569".
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL, type Body, type Friend } from './partygroup';

const X = 'c:50:1', Q = 'ms_cloudcleaver';
const REFS = { [CELL]: { 'c:50:0': { id: 'lost pilgrim', stages: [`${Q}:10`, `${Q}:70`] } } };

test('OT3-3569: the simulator hears that a line turned the friend\'s follower on the one who said it', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  for (const f of [a, b]) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})[Q] = 10; }, 'soon');
  w.party(a, b);
  await settle(600);
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  const live = () => w.server.world.variants.inCell(CELL).filter((v) => v.refKey === X && v.state === 'live');
  await until(() => live().length === 1 && w.server.world.variantRouteFor(b.me, CELL, X) === live()[0]!.phase, 'both stand by the one copy');
  const said = () => eventsOf(w.peer, 'ActorAI').filter((e) => 'combat' in e);
  const claim = async (f: Friend, extra: Body = {}, index = 50): Promise<Body> => {
    const n = said().length;
    f.c.sendEvent('ActorAI', { ref: contentRef(index), cellKey: CELL, epoch: 0, combat: f.id, crime: true, seen: false, ...extra });
    await until(() => said().length > n, 'the claim reaches the simulator');
    return said().at(-1)!;
  };
  const talks = async (f: Friend, want: boolean, index = 50): Promise<void> => {
    f.c.inbox.events.length = 0;
    f.c.sendEvent('DialogueLock', { ref: contentRef(index), cellKey: CELL, want });
    if (want) await f.c.waitEvent('DialogueLockResult', (v) => (v as { granted?: boolean }).granted === true);
  };
  const alone = await claim(b, { turns: true });
  assert.equal(alone['turns'], undefined, 'no talk, no line; and the page cannot say it');
  assert.equal(alone['vphase'], live()[0]!.phase, 'about the copy');
  await talks(b, true);
  assert.equal((await claim(b, { seen: true }))['turns'], undefined, 'a crime he saw is no line');
  assert.equal((await claim(b, { crime: false }))['turns'], undefined, 'nor is a taunt: nobody provokes a friend\'s companion and kills him');
  const line = await claim(b);
  assert.equal(line['turns'], true, 'the line did it');
  assert.equal(line['combat'], b.id);
  assert.equal(line['vphase'], live()[0]!.phase);
  await talks(b, false);
  await talks(b, true, 60);
  assert.equal((await claim(b, {}, 60))['turns'], undefined, 'somebody who is nobody\'s copy: as before');
  assert.equal(live().length, 1, 'and he still walks with Avis when it is over');
  assert.equal(w.server.playerStore.getCached(a.charId)?.facts?.[CELL]?.[X]?.t, 'forked');
});
