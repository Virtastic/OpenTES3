// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (sp-with-friends 1873): NEWS ABOUT MORE THAN 32 PLAYERS. What the world did to the players (a disease from a
// bite, a hostile Paralyze) comes from the simulator in one report, an entry for each player with news. With more than 32
// entries it was thrown away whole, and the simulator never says a thing twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAvatarEffectsBatch, type StateCtx } from '../src/core/playerstate';
import type { Player } from '../src/core/players';
import { jsToL } from '../src/proto/lser';

test('a report about 200 players reaches every one of them; one about more than a world holds is refused', () => {
  const told = new Set<number>();
  const docs = new Map<string, { spells: string[] }>();
  const peer = { id: 1, system: true, inWorld: true } as unknown as Player;
  const players = new Map<number, Player>();
  for (let id = 10; id < 210; id++) {
    docs.set(`c${id}`, { spells: [] });
    players.set(id, { id, name: `p${id}`, accountKey: `a${id}`, charId: `c${id}`, cellKey: '0,0', inWorld: true, peer: { sendEvent: () => { told.add(id); } } } as unknown as Player);
  }
  const ctx = {
    isPeer: (p: Player) => p === peer, peerFor: () => peer, noteAnomaly: () => {},
    roster: { get: (id: number) => players.get(id), viewersAndPeers: () => {}, interest: { near: () => {} } },
    store: { getCached: (c: string) => docs.get(c), update: (c: string, f: (d: unknown) => void) => f(docs.get(c)) },
  } as unknown as StateCtx;
  const say = (ids: number[]) => handleAvatarEffectsBatch(ctx, peer, jsToL({ entries: ids.map((id) => ({ id, spellsAdd: ['ataxia'] })) } as never) as never);
  say([...players.keys()]);
  assert.equal(told.size, 200);
  assert.equal([...docs.values()].filter((d) => d.spells.includes('ataxia')).length, 200, 'and on the record');
  told.clear();
  say(Array.from({ length: 2000 }, (_x, i) => 10 + (i % 200)));
  assert.equal(told.size, 0);
});
