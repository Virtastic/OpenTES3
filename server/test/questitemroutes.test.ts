// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: EVERY ITEM THE GAME ASKS FOR CAN BE GOT BY THE SECOND, THIRD AND HUNDREDTH CHARACTER.
//
// tools/quest-item-sources.mjs reads the retail masters: every item a line, a script or a lock asks for, and every
// place it comes from. Here (1) each of them must have a route that still gives it once somebody else has been there,
// or be named below with the reason nobody ever gets it, in the single-player game either; and (2) each kind of route
// the table leans on is walked by three characters, one after the other, through a real server.
// The whole table: `node tools/quest-item-sources.mjs --table <Data Files>`.
// Part 1 is skipped without the retail masters (CI, the peer image). Part 2 always runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

type Route = { how: string; ok: boolean; at: string };
type Item = { name: string; needs: string[]; routes: Route[]; bound: boolean };
type Move = { to: string; call: string; item: string; by: string; run: string; placed: number; own: boolean };
type Sources = { questItemSources(files: string[]): { items: Map<string, Item>; moves: Move[] } };
const tool = async (f: string): Promise<unknown> => await import(join(import.meta.dirname, '..', 'tools', f));

const ROOT = join(import.meta.dirname, '..', '..');
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Bloodmoon.esm')));
const skip = MW ? false : 'no retail masters under play/mwdata';

/** Items with no route, checked against the raw records: the only mention of each is its own record and what asks for it. */
const NOBODY_GETS: Record<string, string> = {};
const because = (why: string, ...ids: string[]) => { for (const id of ids) NOBODY_GETS[id] = why; };
because('the game places this key nowhere: its lock is picked or opened by magic', 'key_andas_tomb', 'key_aurane1', 'key_falas_chest',
  'key_fedar', 'key_hinnabi', "key_j'zhirr", 'key_mzanchend_chest', 'key_nelothtelnaga2', 'key_nelothtelnaga4', 'key_omaren_chest',
  'key_pellecia aurrus', 'key_senim_tomb', 'key_sethan');
because('the game places this key nowhere: the Tel Aruhn slaves\' line about it is never reached', 'key_tel_aruhn_slave1', 'key_telaruhnslaves_01');
because('a museum copy the game never places: nobody can donate Stendarr\'s Hammer', 'stendar_hammer_unique_x');
because('a flash of light dressed as a ring: its script hides it at once and deletes it after 3 s', 'glenmoril_ring_bm', 'hroldar_ring', 'ritual_ring', 'ulfgar_ring');
because('a centurion\'s own ammunition: its script refills the centurion', 'centurion_projectile_dart', 'centurion_projectile_dart_shock');

const EXERCISED = ['ground', 'chest', 'pocket', 'body', 'spawned', 'given', 'filled'];

const table = skip ? undefined : (async () => {
  const { questItemSources } = await tool('quest-item-sources.mjs') as Sources;
  const { defaultContentList } = await tool('content-args.mjs') as { defaultContentList(dir: string): string[] };
  return questItemSources(defaultContentList(MW!));
})();

test('every item the game asks for has a route for the second character', { skip }, async () => {
  const { items } = await table!;
  assert.ok(items.size > 840, `only ${items.size} items found: the reader lost some (851 on 2026-12-22)`);
  const stuck = [...items].filter(([id, x]) => !NOBODY_GETS[id] && !x.routes.some((r) => r.ok));
  assert.equal(stuck.length, 0, `${stuck.length} items only the first character can get, e.g. ${stuck.slice(0, 5)
    .map(([id, x]) => `${id} (${x.needs[0]}; ${x.routes[0] ? `${x.routes[0].how}: ${x.routes[0].at}` : 'nowhere'})`).join(', ')}`);
  const stale = Object.keys(NOBODY_GETS).filter((id) => !items.has(id) || items.get(id)!.routes.some((r) => r.ok));
  assert.deepEqual(stale, [], 'listed as never to be had, and has a route (or is no longer asked for)');
});

test('the table leans on no kind of route that part 2 does not walk', { skip }, async () => {
  const used = new Set([...(await table!).items.values()].flatMap((x) => x.routes.filter((r) => r.ok).map((r) => r.how)));
  assert.deepEqual([...used].filter((h) => !EXERCISED.includes(h)), []);
});

test('a key nobody can have never bars the way: its lock can be picked', { skip }, async () => {
  const { load } = await tool('scan-quests.mjs') as { load(f: string[]): { placed: Map<string, { id: string; cell: string; lock?: number; key?: string }> } };
  const { defaultContentList } = await tool('content-args.mjs') as { defaultContentList(dir: string): string[] };
  const barred = [...load(defaultContentList(MW!)).placed.values()].filter((p) => p.key && NOBODY_GETS[p.key.toLowerCase()] && !((p.lock ?? 0) > 0 && p.lock! <= 100));
  assert.equal(barred.length, 0, barred.slice(0, 5).map((p) => `${p.id} in ${p.cell}: ${p.key}, lock ${p.lock}`).join('; '));
});

test('what a line or a script gives to or takes from somebody is that character\'s own copy', { skip }, async () => {
  const { items, moves } = await table!;
  const say = (m: Move) => `${m.by}: ${m.to}->${m.call} ${m.item}`;
  const count = (f: (m: Move) => boolean) => moves.filter(f).length;
  assert.ok(count((m) => m.placed > 0) > 550 && count((m) => m.to === 'player') > 1000, `the reader lost some moves (${moves.length} found)`);
  // A script the sim peer runs for everybody never reaches into a player's pack.
  assert.deepEqual(moves.filter((m) => m.to === 'player' && !m.own).map(say).slice(0, 5), []);
  // What everybody shares is a creature's own arms, which nobody asks for.
  const shared = moves.filter((m) => m.placed > 0 && !m.own);
  assert.deepEqual([...new Set(shared.map((m) => m.to))].sort(), ['bm_riekling_mounted', 'centurion_projectile_c']);
  assert.deepEqual(shared.filter((m) => items.has(m.item) && !NOBODY_GETS[m.item]).map(say).slice(0, 5), []);
});

test('the reader: a first-taker route is not ok, an unreachable or uncarriable thing does not count', { skip }, async () => {
  const { items } = await table!;
  const how = (id: string) => items.get(id)!.routes.map((r) => `${r.how}${r.ok ? '' : '!'}`);
  assert.ok(how('ulfgar_ring').every((h) => h === 'effect!'));
  assert.ok(how('mazed_band_end').includes('body'), 'Almalexia\'s band');
  assert.ok(how('key_hvaults1').includes('pocket'), 'Baren Alen\'s key (finding 783)');
  assert.ok(how('ebony dart_db_unique').includes('spawned'), 'the Dark Brotherhood\'s darts');
  assert.ok(how('bk_a1_1_caiuspackage').includes('given'));
});

// ------------------------------------------------------------------------------------------------ part 2

const CELL = '0,0', PEER_PASS = 'peer-pass', QUEST = 'quest_ring', LOCK_KEY = 'key_vault', NOTE = 'plain_note';
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });
type Body = Record<string, unknown>;
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));

async function world(t: test.TestContext) {
  const dataDir = tmpDataDir();
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify({ questItems: [QUEST], keyItems: [LOCK_KEY] }));
  writeFileSync(join(dataDir, 'phase-refs.json'), JSON.stringify({ [CELL]: { 'c:71:0': { id: 'desk', ops: ['additem'] } } }));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dataDir;
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 } } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === CELL)).value as { epoch: number }).epoch;
  const three = [];
  for (const name of ['Avis', 'Brannoc', 'Cyrus']) {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    let opId = 0;
    three.push({ c, id: me.id, charId: me.charId, name,
      take: async (at: Body, itemId: string, extra: Body = {}): Promise<boolean> => {
        const id = ++opId;
        c.sendEvent('ContainerOpRequest', { ...at, cellKey: CELL, opId: id, op: 'take', itemId, n: 1, ...extra } as never);
        return ((await c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === id, 15_000)).value as Body)['ok'] === true;
      },
      pickUp: async (index: number): Promise<boolean> => {
        const id = ++opId;
        c.sendEvent('ObjectTakeRequest', { opId: id, ref: R(index), cellKey: CELL });
        return ((await c.waitEvent('ObjectTakeResult', (v) => (v as Body)['opId'] === id, 15_000)).value as Body)['ok'] === true;
      } });
  }
  /** The holder's read of a chest, a pocket or a body. */
  const holds = (at: Body, contents: string[], extra: Body = {}) =>
    peer.sendEvent('ContainerOpen', { ...at, cellKey: CELL, contents: contents.map((id) => ({ id, n: 1 })), ...extra } as never);
  return { server, peer, epoch, three, holds };
}
type World = Awaited<ReturnType<typeof world>>;
const each = async (w: World, what: string, get: (p: World['three'][number]) => Promise<boolean>) => {
  for (const p of w.three) assert.equal(await get(p), true, `${p.name} gets ${what}`);
  for (const p of w.three) assert.equal(await get(p), false, `${p.name} gets it once`);
};

/** One walk per kind of route. The table above may lean on nothing that is not here. */
const WALKS: Record<string, (w: World) => Promise<void>> = {
  ground: async (w) => { await each(w, 'the ring on the ground', (p) => p.pickUp(20)); },
  chest: async (w) => { w.holds({ ref: R(70) }, [NOTE]); await settle(); await each(w, 'the note in the chest', (p) => p.take({ ref: R(70) }, NOTE)); },
  pocket: async (w) => {
    w.holds({ ref: R(80) }, [QUEST, LOCK_KEY], { gold: 0 });
    await settle();
    await each(w, 'the quest item in the pocket', (p) => p.take({ ref: R(80) }, QUEST, { pick: true }));
    await each(w, 'the key in the pocket', (p) => p.take({ ref: R(80) }, LOCK_KEY, { pick: true }));
  },
  body: async (w) => {
    w.peer.sendEvent('ActorDeath', { ref: R(60), cellKey: CELL, epoch: w.epoch, deathNo: 1, killedRecordId: 'smuggler', hitters: w.three.map((p) => p.id) });
    await settle();
    w.holds({ ref: R(60) }, [NOTE]);
    await settle();
    await each(w, 'the note on the body', (p) => p.take({ ref: R(60) }, NOTE));
  },
  spawned: async (w) => {
    const spawn = { actor: true, recordId: 'assassin', cellKey: CELL, x: 4100, y: 4096, z: 0, rotZ: 0, count: 1 };
    const nets: number[] = [];
    for (const [i, p] of w.three.entries()) {
      p.c.sendEvent('ObjectSpawnRequest', { ...spawn, tempId: 1 });
      await w.peer.waitEvent('QuestSpawn', (v) => (v as Body)['forId'] === p.id);
      w.peer.sendEvent('ObjectSpawnRequest', { ...spawn, tempId: 900 + i, forId: p.id });
      nets.push(((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === 900 + i)).value as { netId: number }).netId);
      w.peer.sendEvent('ActorDeath', { net: nets[i]!, cellKey: CELL, epoch: w.epoch, deathNo: 1, killedRecordId: 'assassin', killerPlayerId: p.id, hitters: [p.id] });
      await settle();
      w.holds({ net: nets[i]! }, [NOTE]);
    }
    await settle();
    for (const [i, p] of w.three.entries()) assert.equal(await p.take({ net: nets[i]! }, NOTE), true, `${p.name} loots the assassin sent for them`);
    assert.equal(await w.three[0]!.take({ net: nets[1]! }, NOTE), false, 'and nobody else\'s');
  },
  given: async (w) => {
    for (const p of w.three) p.c.sendEvent('PlayerInventory', { items: [{ id: NOTE, n: 1 }] }); // Player->AddItem runs on their own engine
    await settle(400);
    for (const p of w.three) assert.ok(w.server.playerStore.getCached(p.charId)!.inventory?.some((i) => i.id === NOTE), `${p.name}'s record holds what they were given`);
  },
  filled: async (w) => {
    w.holds({ ref: R(71) }, ['misc_quill']);
    await settle();
    // Each character's own line puts it there; the next one finds nothing until theirs does.
    for (const p of w.three) {
      assert.equal(await p.take({ ref: R(71) }, NOTE), false, `nothing is there for ${p.name} yet`);
      p.c.sendEvent('ScriptEffect', { ref: R(71), cellKey: CELL, kind: 'additem', args: { item: NOTE, count: 1 }, script: '@dialogue:clerk' } as never);
      assert.equal(await p.take({ ref: R(71) }, NOTE), true, `${p.name} takes what was put there for them, at once`);
    }
  },
};

test('part 2 has a walk for every kind of route it says it walks', () => { assert.deepEqual(Object.keys(WALKS).sort(), [...EXERCISED].sort()); });
for (const [how, walk] of Object.entries(WALKS)) {
  test(`route "${how}": three characters, one after the other, each get their own`, async (t) => { await walk(await world(t)); });
}

// Finding 788: a row somebody opened while its owner lived (a trade, a pickpocket) carries a purse and is one row for
// everybody; it stayed so on the body. The first to loot it left nothing for the others.
const POCKET = { ref: R(80) }, SWORD = 'steel longsword';
const dies = async (w: World, deathNo = 1) => {
  w.peer.sendEvent('ActorDeath', { ...POCKET, cellKey: CELL, epoch: w.epoch, deathNo, killedRecordId: 'clerk', killerPlayerId: w.three[1]!.id, hitters: [w.three[1]!.id] });
  await settle();
  w.holds(POCKET, [QUEST, LOCK_KEY, NOTE, SWORD]); // the holder's read of the body, as for any death
  await settle();
};
test('788: a body whose pocket was picked, or who was traded with, is looted by each character from their own copy', async (t) => {
  const w = await world(t);
  w.holds(POCKET, [QUEST, LOCK_KEY, NOTE, SWORD], { gold: 30 });
  await settle();
  assert.equal(await w.three[0]!.take(POCKET, SWORD, { pick: true }), true, 'lifted while he lived');
  assert.equal(await w.three[1]!.take(POCKET, SWORD, { pick: true }), false, 'one pocket: first come, first served');
  await dies(w);
  await each(w, 'the note on his body', (p) => p.take(POCKET, NOTE));
  await each(w, 'the quest item on his body', (p) => p.take(POCKET, QUEST));
  await each(w, 'the key on his body', (p) => p.take(POCKET, LOCK_KEY));
  for (const p of w.three) assert.equal(await p.take(POCKET, SWORD), false, 'what was lifted before is gone');
});
test('788: what players sold to him is there once, and one who stands up again is a trader', async (t) => {
  const w = await world(t);
  w.holds(POCKET, [NOTE], { gold: 30 });
  await settle();
  const [a, b, c] = w.three;
  a!.c.sendEvent('PlayerInventory', { items: [{ id: SWORD, n: 1 }] });
  await settle();
  a!.c.sendEvent('ContainerOpRequest', { ...POCKET, cellKey: CELL, opId: 900, op: 'put', itemId: SWORD, n: 1 } as never);
  assert.equal(((await a!.c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === 900)).value as Body)['ok'], true, 'sold');
  await dies(w);
  assert.deepEqual([await b!.take(POCKET, SWORD), await c!.take(POCKET, SWORD)], [true, false], 'one sword stays one sword');
  // Another trader, nothing sold to them: a body, then raised by a script.
  const other = { ref: R(81) };
  const purse = async (): Promise<unknown> => {
    c!.c.sendEvent('ContainerOpen', { ...other, cellKey: CELL, contents: [] } as never);
    return ((await c!.c.waitEvent('ContainerState', (v) => ((v as Body)['ref'] as ReturnType<typeof R>)?.__refnum.index === 81)).value as Body)['gold'];
  };
  w.holds(other, [NOTE], { gold: 30 });
  await settle();
  assert.equal(await purse(), 30, 'a trader has a purse');
  w.peer.sendEvent('ActorDeath', { ...other, cellKey: CELL, epoch: w.epoch, deathNo: 1, killedRecordId: 'clerk', hitters: [] });
  await settle();
  assert.equal(await purse(), undefined, 'a body has no purse');
  w.peer.sendEvent('ActorRevive', { ...other, cellKey: CELL, epoch: w.epoch });
  await settle();
  w.holds(other, [NOTE], { gold: 30 });
  await settle();
  assert.equal(await purse(), 30, 'and trades again');
});

// What becomes of a quest item its owner lays down before the hand-in: a home chest keeps it for them alone, and a
// companion's or a pack animal's pack, which is one for everybody, does not take it. Checked, no defect.
test('a quest item put away before the hand-in is still its owner\'s', async (t) => {
  const w = await world(t);
  const chest = { ref: R(60) }, companion = { ref: R(82) };
  w.holds(chest, ['candle']);
  w.holds(companion, ['candle'], { gold: 0 });
  await settle();
  const [a, b, c] = w.three;
  for (const p of [a!, b!]) p.c.sendEvent('PlayerInventory', { items: [{ id: QUEST, n: 1 }] });
  await settle();
  const put = async (p: World['three'][number], at: Body, opId: number): Promise<unknown[]> => {
    p.c.sendEvent('ContainerOpRequest', { ...at, cellKey: CELL, opId, op: 'put', itemId: QUEST, n: 1 } as never);
    const r = (await p.c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === opId)).value as Body;
    return [r['ok'], r['reason'] ?? r['code'] ?? null];
  };
  assert.deepEqual(await put(a!, companion, 901), [false, 'bound'], 'the companion\'s pack does not take it');
  assert.equal((await put(a!, chest, 902))[0], true, 'the chest does');
  assert.equal(await c!.take(chest, QUEST), false, 'a third player finds nothing in the chest');
  assert.equal((await put(b!, chest, 903))[0], true, 'a second one lays their own beside it');
  for (const p of [a!, b!]) assert.deepEqual([await p.take(chest, QUEST), await p.take(chest, QUEST)], [true, false], `${p.name} takes their own back, once`);
});
