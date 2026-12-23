// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-945: A SHRINE'S BLESSING REACHES THE AVATAR. shrineTemple & co. `Cast "<blessing>" Player` on
// the activating client; its PlayerActiveSpells add had no source the server knew (#359) and was
// consumed as active_spell_unknown. It is relayed now when the player activated THAT content ref
// (blessing-refs.json) just before -- once per activation, and never for a spell the ref does not cast.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { ContentTable } from '../src/core/content-table';
import { blessings, BLESSING_MS, MAX_PER_SPELL } from '../src/core/blessings';
import { TestClient, tmpDataDir } from './helpers';
import { metrics } from '../src/metrics';
import type { Player } from '../src/core/players';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PEER_PASS = 'peer-secret-945';

type Scan = {
  scriptCastsAtPlayer: (text: string) => string[];
  blessingRefs: (placed: Map<string, { id: string; cell?: string }>, scripts: Map<string, string>,
    attached: Map<string, string[]>, kinds: Map<string, string>) => Record<string, Record<string, string[]>>;
};

test('OT3-945 scan: blessing-refs.json lists each placed object whose script casts at the player, with its spells', async () => {
  const { scriptCastsAtPlayer, blessingRefs } = await import('../tools/scan-quests.mjs' as string) as Scan;
  // shrineTemple's shape (abridged), a bare id, ExplodeSpell, and casts that are not at the player.
  const temple = 'if ( button == 0 )\n Cast "Cure Common Disease Other" Player\nendif\nCast, "Lady\'s Grace Shrine", player\n';
  assert.deepEqual(scriptCastsAtPlayer(temple), ['cure common disease other', "lady's grace shrine"]);
  assert.deepEqual(scriptCastsAtPlayer('ExplodeSpell stone_ulfgar'), ['stone_ulfgar']);
  assert.deepEqual(scriptCastsAtPlayer('"guard"->Cast "fireball" "dagoth ur"\nCast "x" Fargoth'), [], 'not at the player');
  const placed = new Map([
    ['c:1:0', { id: 'furn_shrine_tribunal_cure_01', cell: 'balmora, temple' }],
    ['c:2:0', { id: 'furn_shrine_tribunal_cure_01', cell: 'ald-ruhn, temple' }],
    ['c:3:0', { id: 'larienna macrina', cell: '-2,2' }], // an NPC whose script casts at the player: dialogue, not a shrine
    ['c:4:0', { id: 'chest_small_01', cell: 'balmora, temple' }],
  ]);
  const scripts = new Map([['shrinetemple', temple], ['bill_fg_larienna_macrina', 'Cast "heal companion" player'], ['chestscript', 'Lock 50']]);
  const attached = new Map([['shrinetemple', ['furn_shrine_tribunal_cure_01']], ['bill_fg_larienna_macrina', ['larienna macrina']], ['chestscript', ['chest_small_01']]]);
  const kinds = new Map([['furn_shrine_tribunal_cure_01', 'ACTI'], ['chest_small_01', 'CONT']]);
  assert.deepEqual(blessingRefs(placed, scripts, attached, kinds), {
    'balmora, temple': { 'c:1:0': ['cure common disease other', "lady's grace shrine"] },
    'ald-ruhn, temple': { 'c:2:0': ['cure common disease other', "lady's grace shrine"] },
  });
});

test('OT3-945 content table: blessing refs, re-keyed into the world list, case-insensitive cells', () => {
  const t = ContentTable.defaults();
  assert.equal(t.blessingCasts('balmora, temple', 'c:1:0'), undefined, 'no table');
  t.setBlessingRefs({ 'Balmora, Temple': { 'c:1:0': ["Lady's Grace Shrine", 7, ''] }, '0,0': { 'c:2:0': 'x' } });
  assert.deepEqual(t.blessingCasts('balmora, temple', 'c:1:0'), ["lady's grace shrine"]);
  assert.equal(t.blessingCasts('0,0', 'c:2:0'), undefined, 'a malformed row lists nothing');
  t.adoptContentList(['builtin.omwscripts', 'Morrowind.esm']);
  assert.deepEqual(t.blessingCasts('BALMORA, TEMPLE', 'c:1:1'), ["lady's grace shrine"], 'Morrowind.esm is 1 on the wire');
  assert.equal(t.blessingCasts('balmora, temple', 'c:1:0'), undefined);
});

test('OT3-945 unit: one activation lets each of its spells in once, within BLESSING_MS', () => {
  const saved = { now: blessings.now, castsOf: blessings.castsOf };
  let now = 5_000_000;
  blessings.now = () => now;
  blessings.castsOf = (cell, ref) => (cell === '0,0' && ref === 'c:500:0' ? ["lady's grace shrine", 'almsivi restoration'] : undefined);
  try {
    const p = { name: 'u945' } as Player;
    assert.equal(blessings.noteActivated(p, '0,0', 'c:9:0'), false, 'not a shrine');
    assert.equal(blessings.available(p, "lady's grace shrine"), 0);
    assert.equal(blessings.noteActivated(p, '0,0', 'c:500:0'), true);
    assert.equal(blessings.available(p, "Lady's Grace Shrine"), 1);
    blessings.take(p, new Map([["lady's grace shrine", 1]]));
    assert.equal(blessings.available(p, "lady's grace shrine"), 0, 'used up');
    assert.equal(blessings.available(p, 'almsivi restoration'), 1, 'the other choice still waits');
    for (let i = 0; i < 5; i++) blessings.noteActivated(p, '0,0', 'c:500:0');
    assert.equal(blessings.available(p, "lady's grace shrine"), MAX_PER_SPELL, 'activating again and again banks no more');
    now += 20 * 60_000;
    assert.equal(blessings.available(p, "lady's grace shrine"), MAX_PER_SPELL, 'finding 1698: the question may stay open a while');
    now += BLESSING_MS;
    assert.equal(blessings.available(p, "lady's grace shrine"), 0, 'the menus are bounded');
  } finally { Object.assign(blessings, saved); }
});

// ---------------------------------------------------------------- wire
const TABLE = {
  items: ['gold_001'],
  spells: {
    "lady's grace shrine": { mag: 10, dur: 60, t: 0 },
    'fireball': { mag: 30, dur: 1, t: 0 },
    'feather': { mag: 30, dur: 60, t: 0 },
  },
  // OT3-1063 (sp-with-friends 006): fireball on oneself can only hurt (a trap's add is let through
  // on that ground, trapselfharm.test.ts); the "wrong spell" canary is a helpful one, Feather (8).
  effects: { "lady's grace shrine": [[79, 5]], 'fireball': [[14, -1]], 'feather': [[8, -1]] },
  objectEffects: {},
  dialogueEffects: {},
};
const SHRINE = { __refnum: { index: 500, contentFile: 0 } };
const BARREL = { __refnum: { index: 501, contentFile: 0 } };

async function world(t: { after(fn: () => unknown): void }) {
  const dataDir = tmpDataDir();
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify(TABLE));
  const server = await startServer({
    requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } },
  });
  const saved = { now: blessings.now, castsOf: blessings.castsOf };
  blessings.castsOf = (cell, ref) => (cell.toLowerCase() === '0,0' && ref === 'c:500:0' ? ["lady's grace shrine"] : undefined);
  t.after(() => { Object.assign(blessings, saved); return server.close(); });
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Pilgrim');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  await sleep(200);
  peer.inbox.events.length = 0;
  return { server, peer, a };
}
const relayed = (peer: TestClient, id: string) => peer.inbox.events.some((e) => e.name === 'AvatarActiveSpells'
  && ((e.value as { add?: { id: string }[] }).add ?? []).some((op) => op.id === id));
const unknownCount = () => metrics.implausibleGains.get({ kind: 'active_spell_unknown' }) ?? 0;
const bless = (a: TestClient, key: string, id = "lady's grace shrine") =>
  a.sendEvent('PlayerActiveSpells', { add: [{ key, id, effects: [0] }], remove: [] });

test('OT3-945 wire: a shrine activated, then its blessing: relayed to the peer; once per activation', async (t) => {
  const { peer, a } = await world(t);
  const before = unknownCount();
  a.sendEvent('ObjectActivated', { ref: SHRINE, cellKey: '0,0', rid: 'furn_shrine_tribunal_cure_01' });
  await sleep(150);
  bless(a, '71');
  await peer.waitEvent('AvatarActiveSpells', (v) => ((v as { add?: { id: string }[] }).add ?? []).some((op) => op.id === "lady's grace shrine"), 2000);
  assert.equal(unknownCount(), before, 'not an unknown active spell');
  // The avatar rebuilt: the same running instance is re-added, and is still known.
  peer.inbox.events.length = 0;
  bless(a, '71');
  await peer.waitEvent('AvatarActiveSpells', undefined, 2000);
  assert.equal(unknownCount(), before, 'a resync of the same instance');
  // A second blessing with no second activation is not the shrine's.
  peer.inbox.events.length = 0;
  bless(a, '72');
  await sleep(300);
  assert.ok(!relayed(peer, "lady's grace shrine"), 'a second cast from one activation');
  assert.equal(unknownCount(), before + 1);
});

test('OT3-945 wire canaries: no activation, the wrong spell, or a forged rid on another ref: still refused', async (t) => {
  const { peer, a } = await world(t);
  const before = unknownCount();
  bless(a, '81');
  await sleep(300);
  assert.ok(!relayed(peer, "lady's grace shrine"), 'a blessing with no shrine activated');
  // The shrine activated, but a helpful spell it never casts.
  a.sendEvent('ObjectActivated', { ref: SHRINE, cellKey: '0,0', rid: 'furn_shrine_tribunal_cure_01' });
  await sleep(150);
  bless(a, '82', 'feather');
  await sleep(300);
  assert.ok(!relayed(peer, 'feather'), 'a spell the shrine does not cast');
  assert.equal(unknownCount(), before + 2);
});

test('OT3-945 wire canaries: a barrel activated under a shrine\'s rid, and a shrine claimed in a cell it is not in', async (t) => {
  const { server, peer, a } = await world(t);
  const before = unknownCount();
  a.sendEvent('ObjectActivated', { ref: BARREL, cellKey: '0,0', rid: 'furn_shrine_tribunal_cure_01' });
  await sleep(150);
  bless(a, '91');
  await sleep(300);
  assert.ok(!relayed(peer, "lady's grace shrine"), 'the rid is the client\'s word; the ref is not a shrine');
  // The content files put c:500:0 in Balmora's temple; a claim that it is in 0,0 is refused (refClaim).
  server.world.contentRefCell = (key) => (key === 'c:500:0' ? 'balmora, temple' : undefined);
  a.sendEvent('ObjectActivated', { ref: SHRINE, cellKey: '0,0', rid: 'furn_shrine_tribunal_cure_01' });
  await sleep(150);
  bless(a, '92');
  await sleep(300);
  assert.ok(!relayed(peer, "lady's grace shrine"), 'a shrine somewhere else');
  assert.equal(unknownCount(), before + 2);
});
