// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2931: THE TRADER WALKED OFF IN THE MIDDLE OF THE TRADE. Nobody may make an NPC stand still for
// everybody for longer than two minutes (OT3-278), but the two minutes ran from the first word on: whoever talked for
// a few seconds, looked at what they had bought and talked again was left standing, alone in the shop as well.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Quests } from '../src/core/quests';

const CAP = 120_000, S = 1000;
interface P { id: number; charId: string; name: string; cellKey: string; inWorld: boolean; system: boolean; peer: { sendEvent(name: string, body: Record<string, unknown>): void } }

function shop(t: test.TestContext) {
  const sent: { to: number; name: string; body: Record<string, unknown> }[] = [];
  const mk = (id: number, cellKey: string, system = false): P => ({ id, charId: `c${id}`, name: `p${id}`, cellKey, inWorld: true, system,
    peer: { sendEvent: (name, body) => sent.push({ to: id, name, body }) } });
  const players = new Map<number, P>([[1, mk(1, '0,0')], [9, mk(9, '0,0', true)]]);
  const q = new Quests({
    roster: { get: (id: number) => players.get(id), inWorld: () => [...players.values()] },
    holderOf: () => 9, npcBusyFor: () => undefined, dialogueParkMs: () => CAP,
    players: { getCached: () => undefined, update: () => undefined },
  } as unknown as ConstructorParameters<typeof Quests>[0]);
  const real = Date.now;
  let now = real();
  Date.now = () => now;
  t.after(() => { Date.now = real; });
  return {
    comes: (id: number, cellKey: string) => players.set(id, mk(id, cellKey)),
    talk: (want: boolean) => q.handleEvent(players.get(1) as never, 'DialogueLock',
      new Map<string, unknown>([['ref', { __refnum: { index: 1, contentFile: 0 } }], ['cellKey', '0,0'], ['want', want]]) as never),
    pass: (ms: number) => { for (; ms > 0; ms -= 5 * S) { now += Math.min(ms, 5 * S); q.expireIdleDialogue(); } },
    /** Does he stand still for the talk? */
    stands: () => sent.filter((e) => e.to === 9 && e.name === 'ActorAI').at(-1)?.body['hold'] === true,
  };
}

test('finding 2931: a second talk after a look at the wares is not cut, with others in the shop', (t) => {
  const s = shop(t);
  s.comes(2, '0,0');
  s.talk(true); s.pass(20 * S); s.talk(false);
  s.pass(100 * S);
  s.talk(true);
  assert.equal(s.stands(), true, 'he stands still for the second talk');
  s.pass(60 * S);
  assert.equal(s.stands(), true, 'and a minute later: 80 seconds in all');
  s.pass(45 * S);
  assert.equal(s.stands(), false, 'two minutes of talk are two minutes');
  s.talk(false); s.pass(5 * S); s.talk(true);
  assert.equal(s.stands(), false, 'asking again does not renew them');
  s.talk(false); s.pass(CAP); s.talk(true);
  assert.equal(s.stands(), true, 'staying away does');
});

test('finding 2931: with nobody else about he stands as long as the talk lasts', (t) => {
  const s = shop(t);
  s.comes(2, '7,7'); // far away
  s.talk(true); s.pass(200 * S);
  assert.equal(s.stands(), true);
  s.talk(false); s.pass(5 * S); s.talk(true);
  assert.equal(s.stands(), true, 'the next talk as well');
  s.comes(3, '0,1');
  s.pass(5 * S);
  assert.equal(s.stands(), false, 'somebody comes: he is not kept from them any longer');
});
