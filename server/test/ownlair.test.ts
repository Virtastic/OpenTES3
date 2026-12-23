// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// A VAMPIRE WHO COMES HOME IS KNOWN AT THE DOOR. The clan's vampires spare a body that carries "Vampire <Clan> Specials"
// (mwmp/clanlair.hpp) and a fight once begun does not end when the spell comes later, so the sim peer must hold the spell
// BEFORE it is told that the player is in the lair: on foot through the door, by a teleport, and by a login inside. (The
// quest matrix stopped four plans at Raxle Berne and Dhaunayne Aundae: its runner turned the character in the lair, after
// the trip. This is the proof that a real member's arrival is not that.) The Lua runner has the peer's own half.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-1';
const CLANS = [
  ['aundae', 'ashmelech'],
  ['berne', 'galom daeus, observatory'],
  ['quarra', 'druscashti, lower level'],
] as const;

/** What the peer knew of the character's spells when it heard that `id` is in `cell`; null = nothing. */
async function knownAtTheDoor(peer: TestClient, id: number, cell: string): Promise<string[] | null> {
  const isDoor = (e: { name: string; value: unknown }) => e.name === 'PlayerCellChange'
    && (e.value as { id?: number }).id === id && (e.value as { cellKey?: string }).cellKey === cell;
  await peer.waitUntil(() => peer.inbox.events.some(isDoor), `the peer hears that ${id} is in ${cell}`, 8000);
  const at = peer.inbox.events.findIndex(isDoor);
  const docs = peer.inbox.events.slice(0, at).filter((e) => e.name === 'AvatarState' && (e.value as { id?: number }).id === id);
  const last = docs.at(-1)?.value as { spells?: string[] } | undefined;
  return last ? (last.spells ?? []).map((s) => s.toLowerCase()) : null;
}

for (const [clan, lair] of CLANS) {
  test(`a member of clan ${clan} is known in ${lair} on foot, by a teleport and by a login inside`, async (t) => {
    const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PASS } } });
    t.after(() => server.close());
    const peer = await TestClient.simPeer(server.port, PASS);
    t.after(() => peer.close());
    const special = `vampire ${clan} specials`;
    const a = await TestClient.connect(server.port);
    const first = await a.joinAsNew(`Fang${clan}`);
    await a.waitEvent('PlayerList');
    a.sendCellChange('-2,-9');
    // The clan's gifts and the walk through the door in the same breath.
    a.sendEvent('PlayerSpellbook', { add: ['Vampire Attributes', 'Vampire Skills', `Vampire ${clan[0]!.toUpperCase()}${clan.slice(1)} Specials`], remove: [] });
    a.sendCellChange(lair, 100, 100, 100);
    assert.ok((await knownAtTheDoor(peer, first.playerId, lair))?.includes(special), `${clan}: the walk`);
    // Away, and back by a teleport (another cell, no door between them).
    a.sendCellChange('5,-5', 45_000, -40_000, 100);
    await knownAtTheDoor(peer, first.playerId, '5,-5');
    peer.inbox.events.length = 0;
    a.sendEvent('PlayerSpellbook', { add: ['fireball'], remove: [] });
    a.sendCellChange(lair, 200, 200, 100);
    assert.ok((await knownAtTheDoor(peer, first.playerId, lair))?.includes(special), `${clan}: the teleport`);
    // The page closed in the lair and opened again: a new session, a new body.
    a.close();
    await a.closed;
    const b = await TestClient.connect(server.port);
    t.after(() => b.close());
    const again = await b.joinExisting(`Fang${clan}`);
    const id = again['playerId'] as number;
    b.sendCellChange(lair, 200, 200, 100);
    assert.ok((await knownAtTheDoor(peer, id, lair))?.includes(special), `${clan}: the login inside`);
  });
}
