// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1435 (docs/sp-with-friends/1435-the-bandit-who-also-fights-you.md): the simulator said only whom an actor strikes at right
// now. A bandit who went for your companion or friend first, with you next on its list, fought you without your page or the server
// knowing: the server granted a talk with it. `also` names the other players it fights.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, eventsOf, contentRef, GROUP_CELL as CELL, type Body, type Friend } from './partygroup';

const REF = contentRef(50), COMPANION = contentRef(51);
const talk = async (f: Friend, want = true): Promise<Body | undefined> => {
  f.c.inbox.events.length = 0;
  f.c.sendEvent('DialogueLock', { ref: REF, cellKey: CELL, want });
  await settle(200);
  return eventsOf(f.c, 'DialogueLockResult').at(-1);
};

for (const how of ['the shared actor', 'a private copy'] as const) {
  test(`finding 1435: who fights a companion or a friend first, and you as well, does not talk to you (${how})`, async (t) => {
    const w = await groupWorld(t);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    w.party(a, b);
    await settle();
    let vphase: Body = {};
    if (how === 'a private copy') {
      w.blow(a, 50);
      await settle(300);
      vphase = { vphase: w.server.forks.all()[0]!.phase };
    }
    const says = async (body: Body): Promise<Body | undefined> => {
      a.c.inbox.events.length = 0;
      w.peer.sendEvent('ActorAI', { ref: REF, cellKey: CELL, epoch: w.epoch, ...vphase, ...body });
      await settle();
      return eventsOf(a.c, 'ActorAI').at(-1);
    };
    assert.deepEqual((await says({ combat: false, foeRef: COMPANION, also: [a.id] }))?.['also'], [a.id], "Avis's page hears that it fights them too");
    assert.equal((await talk(a))?.['reason'], 'busy_combat', 'beside the companion');
    await says({ combat: b.id, also: [a.id] });
    assert.equal((await talk(a))?.['reason'], 'busy_combat', 'beside the friend');
    assert.equal((await says({ combat: b.id, also: ['x', 1.5, -1, ...Array.from({ length: 40 }, () => a.id)] }))?.['also'], undefined, 'nonsense goes nowhere');
    await says({ combat: b.id });
    assert.equal((await talk(a))?.['granted'], true, 'the friend alone: talked to walking, as before (finding 904)');
    await talk(a, false);
    await says({ combat: false, foeRef: COMPANION, also: [a.id] });
    await says({ combat: false });
    assert.equal((await talk(a))?.['granted'], true, 'the fight is over');
  });
}
