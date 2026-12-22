// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 692: DYING IN THE CLOCKWORK CITY OR IN HIRCINE'S MAZE ENDED THE QUEST FOR GOOD.
// Almalexia sends a character to the Clockwork City once (her line asks TR_SothaSil 10, and sets 20);
// Hircine's hunt puts them in the Mortrag Glacier once (wildhuntStartScript, waking 4). No door leads
// into either. A respawn at the last town, or at the server's own point, left the character outside
// with the main quest of Tribunal or Bloodmoon open and no way back. They come back at the place's
// own arrival spot now, until that quest is done; /stuck and a party teleport do not take them out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { respawn } from '../src/plugins/builtin/respawn';
import type { PluginApi, PluginPlayer } from '../src/plugins/api';
import type { Config } from '../src/config';
import { Stuck, type StuckDeps } from '../src/core/stuck';
import type { Player } from '../src/core/players';
import { questPlaceEntry, QUEST_PLACES } from '../src/core/questplace';
import { SocialStore } from '../src/core/socialstore';
import { Social } from '../src/core/social';
import type { Roster } from '../src/core/players';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';

const DEAD: PluginPlayer = { id: 1, name: 'Faller', rank: 0 };
const HOME = { cellKey: '-2,-9', x: -11000, y: -71000, z: 100 };
const DOME = { cellKey: 'Sotha Sil, Dome of Udok', x: 100, y: 200, z: 300 };
const RING = { cellKey: 'Solstheim, Mortrag Glacier: Inner Ring', x: 1000, y: 0, z: -200 };
const CITY = { cellKey: 'Sotha Sil, Outer Flooded Halls', x: -50, y: -124, z: -37 };
const GLACIER = { cellKey: 'Solstheim, Mortrag Glacier: Entry', x: -11.328, y: -134.609, z: -107.016 };

function dieAt(at: typeof HOME, journal: Record<string, number>, town?: typeof HOME) {
  const sent: Record<string, unknown>[] = []; const via: unknown[] = [];
  const api = {
    config: { rules: { respawnCellKey: HOME.cellKey, respawnX: HOME.x, respawnY: HOME.y, respawnZ: HOME.z }, simPeer: { enabled: true } } as unknown as Config,
    log: (_l: string, event: string, f?: Record<string, unknown>) => { if (event === 'respawn.sent') via.push(f!['via']); },
    sendEvent: (_t: unknown, name: string, body: Record<string, unknown>) => { if (name === 'PlayerResurrect') sent.push(body); },
    chat: () => undefined, posOfPlayer: () => at, players: () => [], partyOnline: () => [],
    journalOf: () => journal, settlementOf: () => (town ? { name: 'mournhold', ...town } : undefined),
  } as unknown as PluginApi;
  respawn.onPlayerDeath!(api, DEAD);
  const { cellKey, x, y, z } = sent[0] as typeof HOME;
  return { to: { cellKey, x, y, z }, via: via[0] };
}

test('finding 692: a death in the Clockwork City comes back at its first hall while the quest is open', () => {
  assert.deepEqual(dieAt(DOME, { TR_SothaSil: 20 }), { to: CITY, via: 'quest_place' });
  assert.deepEqual(dieAt(DOME, { tr_sothasil: 70 }, HOME).to, CITY, 'against Almalexia, and ahead of the last town');
  assert.deepEqual(dieAt(RING, { BM_WildHunt: 40 }).to, GLACIER, 'and in Hircine\'s maze');
  assert.deepEqual(dieAt(RING, { bm_wildhunt: 25 }).to, GLACIER, 'the werewolf\'s way in');
});

test('finding 692: everybody else still goes home', () => {
  assert.deepEqual(dieAt(DOME, { TR_SothaSil: 100 }).to, HOME, 'quest done: the Mazed Band goes both ways');
  assert.deepEqual(dieAt(DOME, { TR_SothaSil: 10 }).to, HOME, 'not sent yet (a visitor): Almalexia still offers it');
  assert.deepEqual(dieAt(DOME, {}).to, HOME);
  assert.deepEqual(dieAt(RING, { BM_WildHunt: 100 }).to, HOME);
  assert.deepEqual(dieAt({ ...HOME, cellKey: 'Mournhold, Royal Palace' }, { TR_SothaSil: 50 }).to, HOME, 'dying elsewhere');
});

test('finding 692: /stuck keeps such a character inside, also after a relog', () => {
  const mk = (at: typeof HOME, journal: Record<string, number>, arrival?: typeof HOME) => {
    const deps = { now: () => 0, byId: () => undefined, inCombat: () => false, downed: () => false, inDuel: () => false, talking: () => false,
      savedDoor: () => HOME, fallbacks: () => [{ via: 'respawn_point', at: HOME }], tell: () => undefined, move: () => undefined,
      questPlace: (p: Player) => questPlaceEntry(p.cellKey, journal) } as unknown as StuckDeps;
    const p = { cellKey: at.cellKey, pose: at, arrival, inWorld: true } as unknown as Player;
    return new Stuck({ enabled: true, channelMs: 0, cooldownMs: 0 }, deps).destination(p);
  };
  assert.deepEqual(mk(DOME, { tr_sothasil: 20 }), { via: 'quest_place', to: CITY }, 'no arrival on record (a relog): the first hall, not the last outdoor door');
  assert.equal(mk(DOME, { tr_sothasil: 20 }, { ...DOME, x: 9000 })?.via, 'arrival', 'the door they came in by is still first');
  assert.equal(mk(CITY, { tr_sothasil: 20 }), undefined, 'already at the arrival spot: nowhere better, never out');
  assert.equal(mk(DOME, { tr_sothasil: 100 })?.via, 'last_door', 'quest done: as before');
});

test('finding 692: a party teleport does not take them out either (vanilla turns teleporting off there)', () => {
  const store = new SocialStore(':memory:');
  const players = new Map<string, Player>();
  let journal: Record<string, number> = { tr_sothasil: 20 };
  const add = (acct: string, at: typeof HOME) => {
    const p = { id: players.size + 1, name: acct, accountKey: acct, charId: acct, inWorld: true, cellKey: at.cellKey, pose: at,
      peer: { sendEvent: () => undefined } } as unknown as Player;
    players.set(acct, p); return p;
  };
  const roster = { inWorld: () => [...players.values()], activeForAccount: (a: string) => players.get(a), get: (id: number) => [...players.values()].find((p) => p.id === id),
    findByName: (n: string) => players.get(n) } as unknown as Roster;
  const social = new Social({ store, roster, displayName: (a) => a, resolveName: (n) => (players.has(n) ? n : undefined), now: () => 1_700_000_000_000,
    summon: { enabled: true, fareGold: 0, cooldownMs: 0, denyCells: [] },
    questHeld: (p) => questPlaceEntry(p.cellKey, p.name === 'b' ? journal : {}) !== undefined });
  const a = add('a', HOME), b = add('b', DOME);
  social.partyInvite(a, 'b'); assert.equal(social.partyAccept(b, 'a'), 'ok');
  assert.equal(social.summonRequest(a, 'b'), 'no_teleport', 'summoned out');
  store.addInvite('a', 'b', 'world', 1_700_000_000_000, 60_000);
  assert.deepEqual(social.acceptInvite(b, 'a'), { ok: false, reason: 'no_teleport' }, 'an accepted invite');
  journal = { tr_sothasil: 100 };
  assert.equal(social.summonRequest(a, 'b'), 'ok', 'quest done');
  social.stop(); store.close();
});

// The table against the game itself: no door leads in, every cell inside is reached from the arrival
// spot, and no cell of the place is missed by the prefix. Skipped without the retail masters.
test('finding 692: retail: the two places have no door from outside, and one arrival spot reaches all of each', { skip: MW === undefined || !existsSync(join(MW, 'Tribunal.esm')) || !existsSync(join(MW, 'Bloodmoon.esm')) }, async () => {
  const { readRecords } = await import(join(import.meta.dirname, '..', 'tools', 'esm-reader.mjs')) as { readRecords(f: string): Iterable<{ type: string; subs: [string, Buffer][] }> };
  const z = (b: Buffer) => b.toString('latin1').replace(/\0.*$/s, '').toLowerCase();
  const doors: [string, string][] = []; const cells = new Set<string>();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MW!, f))) {
    if (r.type !== 'CELL') continue;
    const data = r.subs.find(([k]) => k === 'DATA')![1];
    const cell = (data.readUInt32LE(0) & 1) !== 0 ? z(r.subs.find(([k]) => k === 'NAME')![1]) : 'outside';
    cells.add(cell);
    let inRef = false, to: string | undefined;
    const flush = () => { if (to !== undefined) doors.push([cell, to]); to = undefined; };
    for (const [k, b] of r.subs) {
      if (k === 'FRMR') { flush(); inRef = true; } else if (inRef && k === 'DODT') to = 'outside';
      else if (inRef && k === 'DNAM' && b.length > 1) to = z(b);
    }
    flush();
  }
  for (const place of QUEST_PLACES) {
    const inside = [...cells].filter((c) => c.startsWith(place.prefix));
    assert.ok(inside.length >= 4, `${place.prefix}: ${inside.length} cells`);
    assert.deepEqual(doors.filter(([from, to]) => !from.startsWith(place.prefix) && to.startsWith(place.prefix)), [], 'no door leads in');
    const seen = new Set([place.entry.cellKey.toLowerCase()]);
    for (let grew = true; grew;) { grew = false; for (const [from, to] of doors) if (seen.has(from) && !seen.has(to)) { seen.add(to); grew = true; } }
    assert.deepEqual(inside.filter((c) => !seen.has(c)), [], 'every cell of it is reached from the arrival spot');
  }
});
