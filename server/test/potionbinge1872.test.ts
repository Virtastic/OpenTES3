// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (sp-with-friends 1872): FORTY POTIONS AT ONCE. The pack stands the game still, so everything drunk in it
// starts in one frame and is declared in one message. Past 32 the message was malformed, past 40 in five seconds it was
// dropped whole: the body that fights had none of them, and the page none the wiser. The same at a login, or after a
// restart of the simulator, with as many still running (the record keeps 64).
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStateEvent, MAX_LIVE_ACTIVES, type StateCtx } from '../src/core/playerstate';
import type { Player } from '../src/core/players';
import { jsToL } from '../src/proto/lser';

type Op = { key: string; id: string; mags?: number[] };
function rig(saved = 0) {
  const doc: Record<string, unknown> = {
    stats: { level: 40, dynamic: {} }, spells: ['big_spell'], inventory: [{ id: 'mp_potion_1', n: 200 }],
    ...(saved ? { actives: Array.from({ length: saved }, () => ({ id: 'mp_potion_1', effects: [0], elapsed: 1 })) } : {}),
  };
  const anomalies: string[] = [];
  const relayed: { add: Op[]; remove: Op[] }[] = [];
  const effect = { id: 'fortifyattribute', affectedAttribute: 'intelligence', magnitudeMin: 150, magnitudeMax: 150, duration: 600 };
  const ctx = {
    store: { getCached: () => doc, update: (_c: string, f: (d: Record<string, unknown>) => void) => f(doc) },
    roster: { viewersAndPeers: (_k: string, f: (o: unknown) => void) => f({ id: 1, peer: { sendEvent: (_n: string, op: never) => relayed.push(op) } }) },
    recordOf: (id: string) => (id === 'mp_potion_1' ? { kind: 'potion', data: { effects: [effect] } }
      : id === 'big_spell' ? { kind: 'spell', data: { effects: Array.from({ length: 8 }, () => ({ ...effect, magnitudeMax: 100 })) } } : undefined),
    peerFor: () => undefined, noteAnomaly: (_a: string, k: string) => anomalies.push(k),
  } as unknown as StateCtx;
  const player = { id: 9, name: 'v', accountKey: `acct-1872-${saved}`, charId: 'c1872', cellKey: '0,0', inWorld: true, peer: { sendEvent: () => {} } } as unknown as Player;
  const ops = (n: number, from = 0) => Array.from({ length: n }, (_x, i) => ({ key: String(from + i), id: 'mp_potion_1', effects: [0], mags: [150] }));
  const say = (add: unknown[], remove: unknown[] = []) => handleStateEvent(ctx, player, 'PlayerActiveSpells', jsToL({ add, remove } as never) as never);
  const whole = () => relayed.flatMap((r) => r.add).filter((o) => o.mags?.[0] === 150).length;
  return { anomalies, relayed, ops, say, whole };
}

test('45 potions drunk in one go all reach the fighting body, whole, and all end on it', () => {
  const r = rig();
  r.say(r.ops(45));
  assert.equal(r.whole(), 45);
  r.say([], r.ops(45));
  assert.equal(r.relayed.flatMap((o) => o.remove).length, 45);
  assert.deepEqual(r.anomalies, []);
});

test('a login with 60 of them still running, and a new simulator a moment later', () => {
  const r = rig(60);
  r.say(r.ops(60));
  assert.equal(r.whole(), 60);
  r.say(r.ops(60)); // MP_ResyncActive: the same ones, said again
  r.say(r.ops(60));
  assert.equal(r.whole(), 180);
  assert.deepEqual(r.anomalies, []);
});

test('a flood is still a flood: fresh effects without end, and spells past the magnitude budget', () => {
  const r = rig();
  for (let k = 0; k < 20; k++) { r.say(r.ops(32, k * 32)); r.say([], r.ops(32, k * 32)); }
  assert.ok(r.relayed.length <= 6, `${r.relayed.length} messages got through`);
  assert.ok(r.anomalies.includes('active_spell_flood'));
  const many = rig();
  many.say(many.ops(MAX_LIVE_ACTIVES + 1));
  assert.equal(many.relayed.length, 0, 'more than a body can have');
  const s = rig();
  s.say(Array.from({ length: 10 }, (_x, i) => ({ key: `s${i}`, id: 'big_spell', effects: [0, 1, 2, 3, 4, 5, 6, 7], mags: Array(8).fill(100) })));
  assert.ok(s.anomalies.includes('active_spell_magnitude'));
});
