// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-322 (review 2026-11-13): the stat raise buckets (playerstate.ts spendBucket) took a slot
// for any key a client named and never let one go: 64 made-up skills per message grew the
// session's heap without bound. The map is bounded; real keys keep working.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStateEvent } from '../src/core/playerstate';
import { jsToL } from '../src/proto/lser';

test('made-up stat keys cannot grow the raise-bucket map without bound', async () => {
  const doc: Record<string, unknown> = { stats: { skills: { alchemy: 5 } } };
  const player = { id: 1, charId: 'c1', name: 'P1', accountKey: 'a1', cellKey: '0,0', peer: { sendEvent: () => undefined } } as never as Record<string, unknown>;
  const ctx = {
    store: { getCached: () => doc, update: (_c: string, fn: (d: typeof doc) => void) => fn(doc) },
    roster: { inWorld: () => [] }, peerFor: () => undefined, isPeer: () => false, worldPeer: () => undefined,
  } as never;
  for (let m = 0; m < 50; m++) {
    const skills: Record<string, number> = {};
    for (let i = 0; i < 63; i++) skills[`fake_${m}_${i}`] = 1;
    skills.alchemy = 5;
    handleStateEvent(ctx, player as never, 'PlayerSkills', jsToL(skills));
  }
  const b = player.statBucket as Record<string, unknown>;
  assert.ok(Object.keys(b).length <= 256, `${Object.keys(b).length} stat buckets kept`);
  // The flooding session starves only itself; once those buckets refill, a real raise lands.
  for (const e of Object.values(b) as { at: number }[]) e.at -= 60_000;
  await new Promise((r) => setTimeout(r, 1_100)); // pruning runs at most once a second
  handleStateEvent(ctx, player as never, 'PlayerSkills', jsToL({ alchemy: 8 }));
  assert.equal((doc.stats as { skills: Record<string, number> }).skills.alchemy, 8);
});
