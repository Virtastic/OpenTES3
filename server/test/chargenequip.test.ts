// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1518 (finding 079): chargen wears its boot outfit before the client declares a pack
// (identity.lua holds PlayerInventory until chargen completes). A stored pack that lacked the
// starting clothes (a reload mid-chargen, a server-written take) stripped them from what viewers
// saw and logged state.equipment_not_held on every such new character. Until the session's first
// declaration a chargen claim is worn as claimed; that declaration then judges it as usual.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStateEvent, type StateCtx } from '../src/core/playerstate';
import type { Player } from '../src/core/players';

const OUTFIT = ['common_shirt_01', 'common_pants_01', 'common_shoes_01', 'chargen dagger'];
function rig(inChargen: boolean) {
  const doc: Record<string, unknown> = { inventory: [{ id: 'pick_apprentice_01', n: 1 }] };
  const relayed: Record<string, string>[] = [];
  const ctx = {
    store: { getCached: () => doc, update: (_c: string, f: (d: Record<string, unknown>) => void) => f(doc) },
    roster: { viewersAndPeers: () => {} },
  } as unknown as StateCtx;
  const player = {
    id: 7, name: 't', accountKey: 'acct-1516', charId: 'c1516', cellKey: '0,0', inWorld: true, inChargen,
    peer: { sendEvent: (n: string, b: { slots: Map<number, string> }) => { if (n === 'PlayerEquipment') relayed.push(Object.fromEntries([...b.slots].map(([k, v]) => [String(k), v]))); } },
  } as unknown as Player;
  return { ctx, player, doc, relayed };
}
const claim = (ids: string[]) => new Map([['slots', new Map(ids.map((id, i) => [i, id]))]]);

test('OT3-1518: in chargen, the boot outfit is worn and relayed although the stored pack lacks it', () => {
  const { ctx, player, relayed, doc } = rig(true);
  handleStateEvent(ctx, player, 'PlayerEquipment', claim(OUTFIT) as never);
  assert.deepEqual(Object.values(relayed.at(-1)!).sort(), [...OUTFIT].sort());
  assert.equal(player.equipClaim!.stripped, 0);
  assert.equal(player.equipClaim!.timer, undefined, 'no recheck timer, nothing logged');
  assert.deepEqual(Object.values(doc.equipment as object).sort(), [...OUTFIT].sort());
  if (player.equipClaim?.timer) clearTimeout(player.equipClaim.timer);
});

test('OT3-1518: outside chargen the same claim is still judged against the pack', () => {
  const { ctx, player, relayed } = rig(false);
  handleStateEvent(ctx, player, 'PlayerEquipment', claim(OUTFIT) as never);
  assert.deepEqual(relayed.at(-1), {}, 'nothing held is worn for viewers');
  assert.equal(player.equipClaim!.stripped, OUTFIT.length);
  clearTimeout(player.equipClaim!.timer);
});
