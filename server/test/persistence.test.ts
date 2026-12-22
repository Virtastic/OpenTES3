// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// M2: playerstore round-trip/atomicity, restore-on-login, appearance/equipment fan-out,
// late-joiner state sync, stats visible-only relay, death -> resurrect flow.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { PlayerStore, repairBases } from '../src/persist/playerstore';
import { checkpointSoon } from '../src/persist/sqlite';
import { onLog } from '../src/log';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

const APPEARANCE = { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_02', isMale: true, class: 'nightblade', name: 'Drelas' };
const EQUIP_SLOTS = new Map<number, string>([[0, 'iron_helmet'], [16, 'iron_longsword']]);

test('OT3-92: a sweep is one transaction -- fast, and all-or-nothing', async () => {
  const dataDir = tmpDataDir();
  const store = new PlayerStore(dataDir);
  for (let i = 0; i < 1000; i++) store.update(`p${i}`, (doc) => { doc.spells = ['a']; });
  const t0 = performance.now();
  await store.flushAll();
  assert.ok(performance.now() - t0 < 500, 'a 1000-doc sweep stays in one cheap commit');
  for (let i = 0; i < 1000; i++) store.update(`p${i}`, (doc) => { doc.spells = ['b']; });
  let n = 0;
  // OT3-2374: at the second document. A sweep commits every 15 ms (FLUSH_SLICE_MS), so at the 500th a busy
  // machine had p0's slice on disk already, rightly, and this failed by chance.
  store.setLivePositionProvider(() => { if (++n === 2) throw new Error('crash'); return undefined; });
  await store.flushAll(); // dies inside its first slice: logged, rolled back
  const peek = new PlayerStore(dataDir);
  assert.deepEqual((await peek.get('p0'))?.spells, ['a'], 'the half-done sweep left nothing behind');
  await peek.close();
  store.setLivePositionProvider(() => undefined);
  await store.close(); // the rolled-back keys were still dirty, so this writes them
  const after = new PlayerStore(dataDir);
  assert.deepEqual((await after.get('p0'))?.spells, ['b']);
  await after.close();
});

test('playerstore round-trip and atomicity', async () => {
  const dataDir = tmpDataDir();
  const store = new PlayerStore(dataDir);
  store.update('drelas', (doc) => {
    doc.appearance = { ...APPEARANCE };
    doc.equipment = { 0: 'iron_helmet', 16: 'iron_longsword' };
    doc.inventory = [{ id: 'gold_001', n: 250 }];
    doc.stats = { level: 7, attributes: { strength: 55 } };
    doc.spells = ['fire_bite'];
    doc.position = { cellKey: '3,-2', x: 1, y: 2, z: 3 };
  });
  await store.close();

  // Durability across a restart. The tmp-file/rename dance this used to simulate belongs to
  // the old JSON writer; SQLite's WAL is what makes a torn write impossible now, so the
  // assertion is the one that actually matters: reopen the store and the doc is intact.
  const store2 = new PlayerStore(dataDir);
  const doc = await store2.get('drelas');
  assert.deepEqual(doc?.appearance, APPEARANCE);
  assert.deepEqual(doc?.equipment, { 0: 'iron_helmet', 16: 'iron_longsword' }); // numeric keys restored
  assert.deepEqual(doc?.inventory, [{ id: 'gold_001', n: 250 }]);
  assert.equal(doc?.stats?.level, 7);
  assert.deepEqual(doc?.spells, ['fire_bite']);
  // `at` is a flush timestamp added by the store; this asserts WHERE, so compare the spatials.
  assert.deepEqual(
    doc?.position && { cellKey: doc.position.cellKey, x: doc.position.x, y: doc.position.y, z: doc.position.z },
    { cellKey: '3,-2', x: 1, y: 2, z: 3 });
  assert.deepEqual(readPlayerDoc(dataDir, 'drelas')?.['spells'], ['fire_bite'], 'the row is readable outside the store');
  await store2.close();
});

// 1.7.13 saved bars above their max (prod "Control": magicka 50/30). Active spells are not
// saved, so nothing explains it on the next join: the load caps current at base.
test('playerstore caps a saved bar that sits above its base', async () => {
  const dataDir = tmpDataDir();
  const store = new PlayerStore(dataDir);
  store.update('control', (doc) => {
    doc.stats = { dynamic: { hp: { c: 35, b: 57 }, mp: { c: 50, b: 30 }, ft: { c: 200, b: 200 } } };
  });
  await store.close();
  const store2 = new PlayerStore(dataDir);
  const doc = await store2.get('control');
  assert.deepEqual(doc?.stats?.dynamic, { hp: { c: 35, b: 57 }, mp: { c: 30, b: 30 }, ft: { c: 200, b: 200 } });
  await store2.close();
});

// Prod "Control" after a reconnect: the boot template's maximums were saved over an Orc's
// (health 35/35, magicka 30/50). The next join derives them back from the attributes.
test('playerstore repairs saved maximums the attributes contradict', async () => {
  const dataDir = tmpDataDir();
  const store = new PlayerStore(dataDir);
  store.update('control', (doc) => {
    doc.appearance = { race: 'orc', head: 'h', hair: 'h', isMale: true, birthsign: 'charioteer' } as typeof doc.appearance;
    doc.stats = {
      level: 1,
      attributes: { strength: 55, endurance: 60, willpower: 50, intelligence: 30, agility: 35, speed: 55, personality: 30, luck: 40 },
      dynamic: { hp: { c: 35, b: 35 }, mp: { c: 30, b: 50 }, ft: { c: 200, b: 200 } },
    };
  });
  await store.close();
  const store2 = new PlayerStore(dataDir);
  const doc = await store2.get('control');
  // OT3-2191 (finding 1121): the current keeps its share of the maximum (30 of 50 is 18 of 30), as in the
  // engine. The template's bars are long gone; what saves 30/50 today is a Fortify Intelligence.
  assert.deepEqual(doc?.stats?.dynamic, { hp: { c: 35, b: 57 }, mp: { c: 18, b: 30 }, ft: { c: 200, b: 200 } });
  await store2.close();
  // A real racial multiplier is left alone: a Breton Atronach is 3.5x.
  const d = { stats: { level: 3, attributes: { intelligence: 50 }, dynamic: { hp: { c: 80, b: 80 }, mp: { c: 175, b: 175 }, ft: { c: 1, b: 1 } } } };
  repairBases(d as never);
  assert.deepEqual(d.stats.dynamic, { hp: { c: 80, b: 80 }, mp: { c: 175, b: 175 }, ft: { c: 1, b: 1 } });
});

// OT3-848 (s713 on 75690b46: B toughened to 515 came back 30 after a resume). The resume re-reads
// the doc (releaseCached at leave, get at join) and repairBases runs on that read. A raised maximum
// a real character earned -- a level-up's health gain -- survives it; a level-1 maximum above
// floor((Str + End) / 2), which only the sethpbase: hook makes, is the derived one again, and the
// server log says so.
test('OT3-848: a resume keeps a levelled maximum and says when it repairs a level-1 one', async (t) => {
  const repaired: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (e.event === 'players.bases_repaired') repaired.push(e as never); }));
  const dataDir = tmpDataDir();
  const store = new PlayerStore(dataDir);
  const attributes = { strength: 40, endurance: 20, willpower: 40, intelligence: 40, agility: 40, speed: 40, personality: 40, luck: 40 };
  store.update('levelled', (doc) => {
    doc.stats = { level: 4, attributes, dynamic: { hp: { c: 61, b: 61 }, mp: { c: 40, b: 40 }, ft: { c: 140, b: 140 } } };
  });
  store.update('toughened', (doc) => {
    doc.stats = { level: 1, attributes, dynamic: { hp: { c: 515, b: 515 }, mp: { c: 40, b: 40 }, ft: { c: 140, b: 140 } } };
  });
  // The session ends (player.leave_world): written, dropped from the cache; the resume reads disk.
  await store.releaseCached('levelled');
  await store.releaseCached('toughened');
  const lv = await store.get('levelled');
  assert.deepEqual(lv?.stats?.dynamic?.hp, { c: 61, b: 61 }, 'a level-4 maximum above the level-1 formula is kept');
  const tg = await store.get('toughened');
  assert.deepEqual(tg?.stats?.dynamic?.hp, { c: 30, b: 30 }, 'a level-1 maximum is floor((Str + End) / 2), the current capped under it');
  await store.close();
  assert.equal(repaired.length, 1, `one repair logged, for the level-1 doc only: ${JSON.stringify(repaired)}`);
  assert.equal(repaired[0]?.player, 'toughened');
  assert.deepEqual(repaired[0]?.repairs, [{ stat: 'hp', from: 515, to: 30 }]);
});

// OT3-899: a werewolf saved transformed carries the WOLF's maximum (the man's x fWereWolfHealth),
// and the restore takes it back to the man's before the engine transforms the body again
// (identity.lua, shared.wolfRestoreBase). The load must keep a level-1 wolf's doubled maximum:
// resetting it to floor((Str + End) / 2) made that restore halve a man's maximum.
test('OT3-899: a resume keeps a transformed werewolf\'s maximum, at level 1 and past it', async (t) => {
  const repaired: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (e.event === 'players.bases_repaired') repaired.push(e as never); }));
  const dataDir = tmpDataDir();
  const store = new PlayerStore(dataDir);
  const attributes = { strength: 40, endurance: 20, willpower: 40, intelligence: 40, agility: 40, speed: 40, personality: 40, luck: 40 };
  const wolf = { ...APPEARANCE, isWerewolf: true };
  store.update('wolf1', (doc) => {
    doc.appearance = wolf;
    doc.stats = { level: 1, attributes, dynamic: { hp: { c: 44, b: 60 }, mp: { c: 0, b: 0 }, ft: { c: 160, b: 160 } } };
  });
  store.update('wolf4', (doc) => {
    doc.appearance = wolf;
    doc.stats = { level: 4, attributes, dynamic: { hp: { c: 100, b: 122 }, mp: { c: 0, b: 0 }, ft: { c: 160, b: 160 } } };
  });
  store.update('wolf1bad', (doc) => { // a level-1 wolf whose maximum no transformation gives
    doc.appearance = wolf;
    doc.stats = { level: 1, attributes, dynamic: { hp: { c: 120, b: 120 }, mp: { c: 40, b: 40 }, ft: { c: 160, b: 160 } } };
  });
  await store.releaseCached('wolf1');
  await store.releaseCached('wolf4');
  await store.releaseCached('wolf1bad');
  assert.deepEqual((await store.get('wolf1'))?.stats?.dynamic?.hp, { c: 44, b: 60 }, 'a level-1 wolf keeps 2 x floor((Str + End) / 2)');
  assert.deepEqual((await store.get('wolf4'))?.stats?.dynamic?.hp, { c: 100, b: 122 }, 'a level-4 wolf keeps its maximum');
  assert.deepEqual((await store.get('wolf1bad'))?.stats?.dynamic?.hp, { c: 60, b: 60 }, 'a wrong level-1 wolf maximum becomes the wolf\'s derived one');
  await store.close();
  const hpRepairs = repaired.filter((r) => (r.repairs as { stat: string }[]).some((x) => x.stat === 'hp'));
  assert.deepEqual(hpRepairs.map((r) => r.player), ['wolf1bad'], `only the wrong maximum is repaired: ${JSON.stringify(repaired)}`);
  // And the man, untransformed, still derives the man's (the rule is the form's, not the disease's).
  const man = { appearance: { ...APPEARANCE }, stats: { level: 1, attributes, dynamic: { hp: { c: 60, b: 60 } } } };
  repairBases(man as never);
  assert.deepEqual(man.stats.dynamic.hp, { c: 60, b: 30 });
});

// Backlog 186 / commit 0833ff36 pinned a TRUNCATE checkpoint at the end of flushAll, so a backup
// tarred right after a flush copied one players.db. OT3-954: that checkpoint fsynced the -wal and
// the .db ON THE EVENT LOOP every sweep; it now runs on the disk worker (PASSIVE, persist/sqlite.ts),
// and backups read the live database through VACUUM INTO (tools/backup-sqlite.mjs), which needs no
// checkpoint. flushAll leaves the -wal alone; the worker folds it back.
test('playerstore flushAll leaves the checkpoint to the disk worker', async () => {
  const dataDir = tmpDataDir();
  const store = new PlayerStore(dataDir);
  const wal = join(dataDir, 'players.db-wal');
  store.update('drelas', (doc) => { doc.spells = ['fire_bite']; }, 'now');
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(statSync(wal).size > 0, 'the write landed in the WAL first');
  await store.flushAll();
  assert.ok(statSync(wal).size > 0, 'no TRUNCATE checkpoint on the loop');
  const r = await checkpointSoon(store.database, true);
  assert.ok(r && r.log > 0 && r.checkpointed === r.log, `the worker folded every frame back: ${JSON.stringify(r)}`);
  await store.close();
});

test('m2 state sync end to end', async (t) => {
  const dataDir = tmpDataDir();
  // OT3-1076: the respawn at once (the death wait is deathwait.test.ts's).
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride: { rules: { respawnDelaySeconds: 0 } as never } });
  t.after(() => server.close());

  let a = await TestClient.connect(server.port);
  const first = await a.joinAsNew('Alice');
  let aId = first.playerId;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 10, 20, 30);
  await a.waitEvent('PlayerCellChange');

  await t.test('appearance/equipment relay to ALL with id (sender included)', async () => {
    a.sendEvent('PlayerAppearance', APPEARANCE);
    const seen = await a.waitEvent('PlayerAppearance');
    assert.deepEqual(seen.value, { id: aId, ...APPEARANCE });
    a.sendEvent('PlayerEquipment', { slots: EQUIP_SLOTS });
    const eq = await a.waitEvent('PlayerEquipment');
    // Slot keys ride as Lua NUMBER keys -> lToJs renders the mixed-key table as __kv.
    assert.deepEqual(eq.value, { id: aId, slots: { __kv: [[0, 'iron_helmet'], [16, 'iron_longsword']] } });
  });

  await t.test('stats relay is visible-only; appearance is not', async () => {
    const b = await TestClient.connect(server.port);
    const { playerId: bId } = await b.joinAsNew('Bob');
    await b.waitEvent('PlayerList');
    b.sendCellChange('50,50', 0, 0, 0); // far from Alice
    await b.waitEvent('PlayerCellChange');

    // Far apart: neither appearance (OT3-59) nor dynamic stats reach a far cell.
    a.sendEvent('PlayerAppearance', APPEARANCE);
    a.sendEvent('ChatSend', { text: 'look-fence' });
    await b.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'look-fence');
    assert.equal(b.inbox.events.filter((e) => e.name === 'PlayerAppearance').length, 0);
    b.inbox.events.length = 0;
    const stats = { hp: { c: 12.5, b: 50 }, mp: { c: 0, b: 30 }, ft: { c: 99, b: 100 } };
    a.sendEvent('PlayerStatsDynamic', stats);
    await a.waitEvent('PlayerStatsDynamic'); // sender's own cell sees it (proves relay ran)
    // FIFO fence on b's socket: the chat broadcast is enqueued after any would-be stats
    // relay, so once b sees it, no stats frame can still be in flight.
    a.sendEvent('ChatSend', { text: 'stats-fence' });
    await b.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'stats-fence');
    assert.equal(b.inbox.events.filter((e) => e.name === 'PlayerStatsDynamic').length, 0);

    // Adjacent: stats arrive.
    b.sendCellChange('1,1', 0, 0, 0);
    await b.waitEvent('PlayerCellChange');
    a.sendEvent('PlayerStatsDynamic', stats);
    const got = await b.waitEvent('PlayerStatsDynamic');
    assert.deepEqual(got.value, { id: aId, ...stats });
    assert.ok(bId !== aId);
    b.close();
    await b.closed;
    await a.waitEvent('PlayerLeaveWorld');
  });

  await t.test('store-only messages persist and Welcome restores the doc', async () => {
    a.sendEvent('PlayerAttributes', { strength: 55, intelligence: 40 });
    a.sendEvent('PlayerSkills', { longblade: 35, destruction: 22 });
    a.sendEvent('PlayerLevel', { level: 7, progress: 6, attributeIncreases: { strength: 2 }, specializationIncreases: { magic: 4 },
      skillProgress: { longblade: 0.625, destruction: 1.5, bogus: -1 } }); // OT3-278: out-of-range entries dropped
    a.sendEvent('PlayerSpellbook', { add: ['fire_bite', 'heal_companion'], remove: [] });
    a.sendEvent('PlayerSpellbook', { add: [], remove: ['heal_companion'] });
    a.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 250 }, { id: 'p_restore_health_s', n: 3 }] });
    // OT3-278 (state F1): the running effects. A source the character holds is kept; one it was
    // never seen to hold is dropped (a modified client cannot save itself a buff).
    a.sendEvent('PlayerActivesSave', { list: [
      { id: 'fire_bite', effects: [0], mags: [7], elapsed: 12.5 },
      { id: 'p_restore_health_s', effects: [0, 1], elapsed: 3 },
      { id: 'someone_elses_fortify', effects: [0], elapsed: 0 },
    ] });
    a.sendEvent('PlayerSelection', { spell: 'fire_bite', stance: 2 }); // OT3-278 (state F6)
    a.sendMove({ x: 111, y: 222, z: 333 }); // freshest pose -> position at flush time
    a.sendEvent('ChatSend', { text: 'sync' }); // fence: all prior frames processed
    await a.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'sync');

    a.close();
    await a.closed;

    // Reconnect: Welcome must carry the doc.
    a = await TestClient.connect(server.port);
    a.hello();
    await a.waitJson('SessionHelloOk');
    a.login('Alice', 'hunter22'); // joinAsNew's fixed password
    const w = await a.waitJson('SessionWelcome');
    const rec = w['playerRecord'] as {
      appearance: typeof APPEARANCE;
      equipment: Record<string, string>;
      inventory: { id: string; n: number }[];
      stats: { dynamic: unknown; attributes: Record<string, number>; skills: Record<string, number>; level: number;
        levelProgress?: { progress: number; attributes?: Record<string, number>; specializations?: Record<string, number> };
        skillProgress?: Record<string, number> };
      spells: string[];
      position: { cellKey: string; x: number; y: number; z: number };
      actives?: unknown;
      selection?: unknown;
    };
    assert.deepEqual(rec.selection, { spell: 'fire_bite', stance: 2 }, 'the selected spell and stance come back');
    assert.deepEqual(rec.actives, [
      { id: 'fire_bite', effects: [0], mags: [7], elapsed: 12.5 },
      { id: 'p_restore_health_s', effects: [0, 1], elapsed: 3 },
    ], 'the timed effects come back with the time they had run; the unknown source was dropped');
    assert.deepEqual(rec.appearance, APPEARANCE);
    assert.deepEqual(rec.equipment, { '0': 'iron_helmet', '16': 'iron_longsword' }); // JSON keys are strings
    assert.deepEqual(rec.inventory, [{ id: 'gold_001', n: 250 }, { id: 'p_restore_health_s', n: 3 }]);
    assert.deepEqual(rec.stats.attributes, { strength: 55, intelligence: 40 });
    assert.deepEqual(rec.stats.skills, { longblade: 35, destruction: 22 });
    assert.equal(rec.stats.level, 7);
    // The skill increases counted toward the next level-up come back too: they reset to 0 on
    // every relog before, so a player in short sessions never reached the 10 that level them.
    assert.deepEqual(rec.stats.levelProgress, { progress: 6, attributes: { strength: 2 }, specializations: { magic: 4 } });
    // OT3-278 (state F2): and each skill's progress toward its next point (0..1 only).
    assert.deepEqual(rec.stats.skillProgress, { longblade: 0.625 });
    assert.deepEqual(rec.spells, ['fire_bite']);
    assert.deepEqual(rec.position, { cellKey: '0,0', x: 111, y: 222, z: 333 }); // logout captured the live pose
    aId = w['playerId'] as number;
    a.sendJson({ t: 'SessionReady' });
    await a.waitEvent('PlayerList');
    a.sendCellChange('0,0', 111, 222, 333);
    await a.waitEvent('PlayerCellChange');
  });

  await t.test('late joiner receives existing players state; joiner stored state broadcasts', async () => {
    const c = await TestClient.connect(server.port);
    const { playerId: cId } = await c.joinAsNew('Cara');
    c.sendCellChange('0,0', 0, 0, 0); // OT3-59: looks come with coming into view
    // Joiner gets Alice's cached appearance + equipment without Alice resending.
    const app = await c.waitEvent('PlayerAppearance', (v) => (v as { id: number }).id === aId);
    assert.deepEqual(app.value, { id: aId, ...APPEARANCE });
    const eq = await c.waitEvent('PlayerEquipment', (v) => (v as { id: number }).id === aId);
    assert.deepEqual(eq.value, { id: aId, slots: { __kv: [[0, 'iron_helmet'], [16, 'iron_longsword']] } });
    // Cara is fresh (no doc): Alice must receive nothing about her at join time.
    assert.equal(a.inbox.events.filter((e) => e.name === 'PlayerAppearance' && (e.value as { id: number }).id === cId).length, 0);

    // Cara relogging after chargen DOES broadcast her stored state to Alice.
    c.sendEvent('PlayerAppearance', { ...APPEARANCE, name: 'Cara' });
    await a.waitEvent('PlayerAppearance', (v) => (v as { id: number }).id === cId);
    c.close();
    await c.closed;
    await a.waitEvent('PlayerLeaveWorld');
    const c2 = await TestClient.connect(server.port);
    c2.hello();
    await c2.waitJson('SessionHelloOk');
    c2.login('Cara', 'hunter22');
    const w2 = await c2.waitJson('SessionWelcome');
    const c2Id = w2['playerId'] as number;
    c2.sendJson({ t: 'SessionReady' });
    c2.sendCellChange('0,0', 0, 0, 0);
    const rejoined = await a.waitEvent('PlayerAppearance', (v) => (v as { id: number }).id === c2Id);
    assert.equal((rejoined.value as { name: string }).name, 'Cara');
    c2.close();
    await c2.closed;
  });

  await t.test('death fires plugins: PlayerResurrect where you fell', async () => {
    // OT3-122: a PlayerDeath is taken only once the doc agrees (hp 0); Alice reported hp 12.5 above.
    a.sendEvent('PlayerStatsDynamic', { hp: { c: 0, b: 50 }, mp: { c: 0, b: 30 }, ft: { c: 99, b: 100 } });
    await new Promise((r) => setTimeout(r, 300));
    a.sendEvent('PlayerDeath', {});
    const res = await a.waitEvent('PlayerResurrect');
    // [rules] respawnCellKey ships "" (backlog 355): back where they fell, the last cell
    // change Alice sent above.
    assert.deepEqual(res.value, { cellKey: '0,0', x: 111, y: 222, z: 333, restoreHp: true });
  });

  await t.test('/status includes level', async () => {
    const status = (await (await fetch(`http://127.0.0.1:${server.port}/status`)).json()) as {
      players: { id: number; level?: number }[];
    };
    assert.equal(status.players.find((p) => p.id === aId)?.level, 7);
  });

  await t.test('invalid state bodies are dropped, not relayed', async () => {
    a.inbox.events.length = 0;
    a.sendEvent('PlayerAppearance', { race: 'x'.repeat(65), head: 'h', hair: 'h', isMale: true, class: 'c', name: 'n' });
    a.sendEvent('PlayerEquipment', { slots: new Map<number, string>([[21, 'too_high']]) });
    a.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 10001 }] });
    a.sendEvent('ChatSend', { text: 'fence2' });
    await a.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'fence2');
    assert.equal(a.inbox.events.filter((e) => ['PlayerAppearance', 'PlayerEquipment'].includes(e.name)).length, 0);
  });
});

// Death must reach the DISK immediately, not on the 45 s sweep — so that a SERVER crash
// (OOM, kill -9) between the death and the next sweep cannot resurrect the player. That is a
// lost-progress bug and an exploit at once.
//
// NOTE ON WHAT THIS DOES *NOT* TEST: an abrupt client disconnect is already covered by the
// flush in connection.cleanup(), so asserting "die then terminate the socket" proves nothing
// about the death flush — verified by negative control, where that version passed with the
// death flush removed. The distinguishing case is checking the file while the player is
// STILL CONNECTED: no disconnect flush has run, so only an immediate write can have landed.
test('death is written immediately, before any disconnect or sweep', async () => {
  const dir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1' });
  try {
    const c = await TestClient.connect(server.port);
    const { welcome } = await c.joinAsNew('dying_player');
    const charId = welcome['characterId'] as string; // docs are keyed by character id now
    c.sendCellChange('7,7', 0, 0, 0);

    // Alive first: this rides the sweep, so it must NOT be on disk yet.
    c.sendEvent('PlayerStatsDynamic', {
      hp: { c: 100, b: 100 }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 80 },
    });
    await new Promise((r) => setTimeout(r, 300));

    c.sendEvent('PlayerStatsDynamic', {
      hp: { c: 0, b: 100 }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 80 },
    });
    await new Promise((r) => setTimeout(r, 400));

    // STILL CONNECTED. No cleanup flush, no server.flush(), sweep is 45 s away.
    const doc = readPlayerDoc(dir, charId) as
      { stats?: { dynamic?: { hp?: { c: number } } } };
    assert.equal(doc.stats?.dynamic?.hp?.c, 0,
      'death must hit the disk at once — a crash before the next sweep must not resurrect');

    c.ws.close();
  } finally {
    await server.close();
  }
});

// A CUSTOM CLASS COMES BACK. Its id is a record the creating engine minted (Generated:0x<n>)
// that the next engine does not have, so the id alone lost the class on every relog: the
// character wore the boot template's class, level-ups counted against the wrong majors. The
// doc carries the class's content beside the id; the restore rebuilds the record from it.
test('a custom class rides the doc by content, not just by id', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  let a = await TestClient.connect(server.port);
  await a.joinAsNew('Custom');
  await a.waitEvent('PlayerList');
  const classSpec = { name: 'Sea Reaver', description: 'salt and steel', specialization: 'combat',
    attributes: ['strength', 'endurance'], majorSkills: ['longblade', 'block', 'heavyarmor', 'athletics', 'armorer'],
    minorSkills: ['axe', 'bluntweapon', 'mediumarmor', 'restoration', 'mercantile'] };
  a.sendEvent('PlayerAppearance', { ...APPEARANCE, class: 'Generated:0x3', classSpec });
  // A malformed spec (four majors) is dropped, the appearance itself still lands.
  a.sendEvent('ChatSend', { text: 'sync' });
  await a.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'sync');
  a.close();
  await a.closed;

  a = await TestClient.connect(server.port);
  a.hello();
  await a.waitJson('SessionHelloOk');
  a.login('Custom', 'hunter22');
  const w = await a.waitJson('SessionWelcome');
  const rec = w['playerRecord'] as { appearance: Record<string, unknown> };
  assert.equal(rec.appearance['class'], 'Generated:0x3');
  assert.deepEqual(rec.appearance['classSpec'], classSpec, 'the class content must come back with the record');
  a.close();
});
