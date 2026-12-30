// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2360: THE QUEST ITEMS THE GAME ONLY HANDS OUT. Caius's package, the Morag Tong's writs, the pieces of Trueflame, a
// letter to carry: a line puts each straight into the player's pack, and no copy lies anywhere. The derived list
// (tools/quest-items.mjs) counted copies in the world and asked for one to three, so an item with none was on no list
// and could be dropped, sold and traded, and its quest was lost with it. Bound only with [economy] bindHandedOut.
//   part 1  the rule, on records made here and on the retail masters: every item by name, and nothing else;
//   part 2  what binding means, on a real server: where it cannot go, where it can, and how one that had already
//           gone comes back;
//   part 3  no script or line of the three games needs one of them laid down, or looks for it anywhere but on the player,
//           in a chest or in a body.
// Part 3 and part 1's retail half skip without the masters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { Binding, questOpen } from '../src/core/binding';
import { startServer } from '../src/server';
import { loadConfig } from '../src/config';
import { TestClient, tmpDataDir } from './helpers';
// @ts-expect-error a plain .mjs tool module
import { newState, collect, finish } from '../tools/quest-items.mjs';

type Out = { questItems: string[]; handedOut: string[]; handedOutQuests: Record<string, string[]>; rewardArtifacts: string[]; keyItems: string[]; derived: number };
const z = (s: string) => Buffer.from(s + '\0', 'latin1');
const rec = (type: string, subs: [string, Buffer][]) => ({ type, flags: 0, subs });
const script = (id: string, text: string) => rec('SCPT', [['SCHD', Buffer.concat([z(id), Buffer.alloc(52)]).subarray(0, 52)], ['SCTX', z(text)]]);
const says = (result: string) => rec('INFO', [['BNAM', z(result)]]);
const made = (...recs: { type: string; flags: number; subs: [string, Buffer][] }[]): Out => { const st = newState(); for (const r of recs) collect(st, r); return finish(st) as Out; };

test('the rule: a line or a script hands it to the player, none lies in the world, and somebody else asks for it', () => {
  const out = made(
    rec('DIAL', [['NAME', z('orders')], ['DATA', Buffer.from([0])]]),
    says('Player->AddItem "Letter_A" 1\nplayer->additem, key_a, 1\nPlayer->AddItem "keepsake" 1\nPlayer->AddItem gold_001 50\n;Player->AddItem "dropped_idea" 1'),
    says('Player->AddItem "heart" 1\nPlayer->AddItem "common_drink" 1\nPlayer->AddItem "placed_note" 1\nPlayer->AddItem "amulet_self" 1\n"clerk"->AddItem "clerks_own" 1'),
    says('Player->RemoveItem letter_a 1\nJournal "Q_Letter" 50'), says('Player->RemoveItem "gold_001" 50'), says('Player->RemoveItem "dropped_idea" 1\nPlayer->RemoveItem "clerks_own" 1\nPlayer->RemoveItem common_drink 1'),
    rec('INFO', [['SCVR', z('05IX2placed_note')]]),
    script('bodyScript', 'if ( GetItemCount "heart" >= 1 )\nset done to 1\nendif'),
    script('amuletScript', 'if ( player->GetItemCount "amulet_self" == 0 )\nreturn\nendif'),
    script('bladeScript', 'if ( Player->GetItemCount "blade_glow" > 0 )\nPlayer->RemoveItem "blade_glow" 1\nelse\nPlayer->AddItem "blade_glow" 1\nendif'),
    rec('CLOT', [['NAME', z('amulet_self')], ['SCRI', z('amuletScript')]]),
    rec('LEVI', [['NAME', z('l_drinks')], ['INAM', z('common_drink')]]),
    rec('CELL', [['NAME', z('hall')], ['FRMR', Buffer.alloc(4)], ['NAME', z('door')], ['KNAM', z('Key_A')], ...[1, 2, 3, 4].flatMap((): [string, Buffer][] => [['FRMR', Buffer.alloc(4)], ['NAME', z('placed_note')]])]),
  );
  assert.deepEqual(out.handedOut, ['heart', 'key_a', 'letter_a']);
  assert.deepEqual(out.handedOutQuests, { heart: [], key_a: [], letter_a: ['q_letter'] });
  for (const id of out.handedOut) assert.ok(!out.questItems.includes(id), id); // a list of its own: the other rules of quest items (a chest never runs out of one) are not for these
  for (const [id, why] of [['keepsake', 'nobody asks for it'], ['gold_001', 'gold'], ['dropped_idea', 'the line is commented out'], ['common_drink', 'ordinary loot too'],
    ['placed_note', 'four lie about'], ['amulet_self', 'only its own script knows it'], ['clerks_own', 'the player is never given it'], ['blade_glow', 'one script puts it there and takes it away']] as const)
    assert.ok(!out.handedOut.includes(id), why);
});

const MAIN = ['bk_a1_1_caiuspackage', 'bk_a1_2_antabolistocosades', 'bk_a1_4_sharnsnotes', 'key_ministry_ext', 'dwemer_shield_battle_unique',
  'bladepiece_02', 'bladepiece_03', 'misc_dwrv_weather', 'nerevarblade_01', 'misc_skull_skaal'];
const GUILD = [...['alen', 'baladas', 'belvayn', 'bemis', 'berano', 'bero', 'brilnosu', 'galasa', 'guril', 'hloggar', 'mavon', 'navil', 'oran', 'sadus', 'saren',
  'therana', 'varro', 'vendu', 'yasalmibaal'].map((w) => `writ_${w}`),
'bk_nemindasorders', 'bonemold_gah-julan_hhda', 'bk_landdeedfake_hhrd', 'bk_treasuryorders', 'bk_treasuryreport', 'bk_ordersforbivaleteneran', 'bk_messagefrommasteraryon',
'bk_responsefromdivaythfyr', 'bk_tiramgadarscredentials', 'bk_ocato_recommendation', "therana's skirt", 'expensive_amulet_delyna', 'misc_uni_pillow_unique', 'bk_enamor',
'glass_dagger_enamor', 'common_glove_l_balmolagmer', 'common_glove_r_balmolagmer', 'bk_bm_stockcert', 'key_maryn', 'bk_a1_2_introtocadiusus'];
const SIDE = ['bipolar blade', 'bk_notefrombashuk', 'bk_notefromnelos', 'bk_playscript', "bk_uleni's_papers", 'misc_dwarfbone_unique', 'p_lovepotion_unique',
  'p_sinyaramen_unique', 'ingred_wolf_heart', 'key_nuncius', 'key_tukushapal_1', 'key_gyldenhul', 'key_menta_na', 'key_ahnassi', 'misc_dwrv_ark_key00'];
/** The rule found one more than the 64 of the hand search: Huleeya's notes for Caius, who says without them "get them and bring them to me". */
const FOUND_TOO = ['bk_a1_7_huleeyainformant'];

test('the three games: the 64 items by name, Huleeya\'s notes, and nothing else becomes bound', { skip: MW === undefined || !existsSync(join(MW, 'Bloodmoon.esm')) }, async () => {
  const { readRecords } = await import(join(import.meta.dirname, '..', 'tools', 'esm-reader.mjs')) as { readRecords(f: string): Iterable<never> };
  const st = newState();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MW!, f))) collect(st, r);
  const out = finish(st) as Out;
  const named = [...MAIN, ...GUILD, ...SIDE];
  assert.deepEqual([MAIN.length, GUILD.length, SIDE.length, new Set(named).size], [10, 39, 15, 64]);
  assert.deepEqual(named.filter((id) => !out.handedOut.includes(id)), [], 'not found by the rule');
  assert.deepEqual(out.handedOut.filter((id) => !named.includes(id)), FOUND_TOO, 'nothing else');
  assert.deepEqual(out.handedOut.filter((id) => out.questItems.includes(id)), []);
  const nobody = { open: () => false, held: () => 0 };
  const off = new Binding(new Set(out.questItems), new Set(), Date.now, undefined, new Set(out.rewardArtifacts));
  for (const id of out.handedOut) assert.ok(!off.isBound(id) && off.mayTrade('a', 'b', id), `off: ${id}`);
  const b = new Binding(new Set(out.questItems), new Set(), Date.now, undefined, new Set(out.rewardArtifacts), { items: new Map(Object.entries(out.handedOutQuests)), ...nobody });
  for (const id of [...named, ...FOUND_TOO]) assert.ok(b.isBound(id) && !b.mayTrade('a', 'b', id), id);
  for (const id of ['amulet_aundae', 'amulet_berne', 'amulet_quarra', 'blade light', 'gold_001', 'bk_saryoni_note', 'skeleton_key', 'adamantium_helm']) assert.ok(!b.isBound(id), id);
});

// ------------------------------------------------------------------------------------------------ part 2

const CELL = '0,0', PEER_PASS = 'peer-pass', WRIT = 'writ_x', PEN = 'misc_quill';
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });
const CHEST = { ref: R(60) }, SHOP = { ref: R(82) }, BODY = { ref: R(83) };
type Body = Record<string, unknown>;
type Item = { id: string; n: number };
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));

test('the way back: one given away before goes to whoever\'s quest it is, and nobody can give away the only one of their own', () => {
  const quest: Record<string, boolean> = { avis: true, brannoc: false, cyrus: true };
  const held: Record<string, number> = { avis: 0, brannoc: 1, cyrus: 1 };
  const b = new Binding(new Set(), new Set(), Date.now, undefined, new Set(), { items: new Map([['writ_x', ['mt_x']], ['pillow', []]]), open: (c, q) => q.length > 0 && quest[c]!, held: (c) => held[c]! }); // (an item no quest goes with: nobody's is open, as questOpen says)
  assert.equal(b.mayTrade('brannoc', 'avis', 'Writ_X'), true, 'Avis has none, and it is not Brannoc\'s quest');
  assert.equal(b.mayTrade('cyrus', 'avis', 'writ_x'), false, 'Cyrus needs his own');
  held['cyrus'] = 2;
  assert.equal(b.mayTrade('cyrus', 'avis', 'writ_x'), true, 'he has one too many');
  assert.equal(b.mayTrade('cyrus', 'avis', 'writ_x', 2), false, 'but keeps his own');
  assert.equal(b.mayTrade('cyrus', 'brannoc', 'writ_x'), false, 'to nobody else');
  held['avis'] = 1;
  assert.equal(b.mayTrade('brannoc', 'avis', 'writ_x'), false, 'Avis has hers again');
  assert.equal(b.isBound('writ_x'), true);
  Object.assign(held, { avis: 0, brannoc: 1, cyrus: 2 });
  assert.equal(b.mayTrade('brannoc', 'avis', 'pillow'), false, 'nobody can say whose one pillow is');
  assert.equal(b.mayTrade('cyrus', 'avis', 'pillow'), true, 'but he has two');
  assert.equal(b.mayTrade('cyrus', 'avis', 'pillow', 2), false, 'and keeps one');
  assert.equal(b.mayTrade('cyrus', 'brannoc', 'pillow'), false, 'she has one');
});

test('a finished quest needs its item no more: a friend who is done with it can hand yours back, and is owed none', () => {
  const ends = (q: string, i: number): boolean => q === 'mt_x' && (i === 100 || i === 60);
  const open = (journal: Record<string, number>, log: number[] = [], quests = ['mt_x']): boolean => questOpen({ journal, journalLog: log.map((i) => ({ q: 'MT_X', i })) }, quests, ends);
  assert.equal(questOpen(undefined, ['mt_x'], ends), false);
  assert.equal(open({}), false, 'not begun');
  assert.equal(open({ MT_X: 10 }, [10]), true, 'under way');
  assert.equal(open({ MT_X: 100 }, [10, 100]), false, 'done');
  assert.equal(open({ MT_X: 80 }, [10, 60, 80]), false, 'finished on the way: a later entry does not open it again');
  assert.equal(open({ MT_X: 100, mt_y: 5 }, [100], ['mt_x', 'mt_y']), true, 'another quest wants it still');
  const j: Record<string, Record<string, number>> = { avis: { mt_x: 10 }, brannoc: { mt_x: 100 } };
  const b = new Binding(new Set(), new Set(), Date.now, undefined, new Set(), { items: new Map([['writ_x', ['mt_x']]]), open: (c, q) => questOpen({ journal: j[c]! }, q, ends), held: (c) => (c === 'brannoc' ? 1 : 0) });
  assert.equal(b.mayTrade('brannoc', 'avis', 'writ_x'), true, 'back to whoever is still on the quest');
  j['avis'] = { mt_x: 100 };
  assert.equal(b.mayTrade('brannoc', 'avis', 'writ_x'), false, 'and to nobody who is done');
});

async function world(t: test.TestContext, dataDir: string, bound: boolean, known: boolean) {
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify({ handedOut: { [WRIT]: ['mt_x'] } }));
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 }, economy: { bindHandedOut: bound } } });
  let open = true;
  const close = async () => { if (open) { open = false; await server.flush(); await server.close(); } };
  t.after(close);
  const peer = await TestClient.simPeer(server.port, PEER_PASS, known ? 'simpeer-two' : 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === CELL)).value as { epoch: number }).epoch;
  const enter = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    if (known) await c.joinExisting(name); else await c.joinAsNew(name);
    c.sendCellChange(CELL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    let id = 0;
    const move = async (op: 'take' | 'put', at: Body): Promise<unknown> => {
      const opId = ++id;
      c.sendEvent('ContainerOpRequest', { ...at, cellKey: CELL, opId, op, itemId: WRIT, n: 1 } as never);
      const r = (await c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === opId, 15_000)).value as Body;
      return r['ok'] === true ? true : r['reason'];
    };
    return { c, name, charId: server.roster.inWorld().find((p) => p.name === name)!.charId,
      has: async (...items: Item[]) => { c.sendEvent('PlayerInventory', { items }); await settle(100); },
      take: (at: Body) => move('take', at), put: (at: Body) => move('put', at),
      /** Drops it: the id it lies there under, or why not. */
      drop: async (): Promise<number | string> => {
        const tempId = ++id;
        c.sendEvent('ObjectSpawnRequest', { tempId, recordId: WRIT, cellKey: CELL, x: 4096, y: 4096, z: 0, rotZ: 0, count: 1, fromInventory: true });
        await c.waitUntil(() => c.inbox.events.some((e) => ['ObjectSpawnAck', 'ObjectSpawnRefused'].includes(e.name) && (e.value as Body)['tempId'] === tempId), 'the drop is answered');
        const v = c.inbox.events.find((e) => ['ObjectSpawnAck', 'ObjectSpawnRefused'].includes(e.name) && (e.value as Body)['tempId'] === tempId)!.value as Body;
        return typeof v['netId'] === 'number' ? v['netId'] : String(v['reason']);
      },
      pickUp: async (net: number): Promise<boolean> => {
        const opId = ++id;
        c.sendEvent('ObjectTakeRequest', { opId, net, cellKey: CELL });
        return ((await c.waitEvent('ObjectTakeResult', (v) => (v as Body)['opId'] === opId, 15_000)).value as Body)['ok'] === true;
      } };
  };
  /** The sim peer's read of a chest, a shop or a body. */
  const holds = async (at: Body, extra: Body = {}) => { peer.sendEvent('ContainerOpen', { ...at, cellKey: CELL, contents: [{ id: PEN, n: 1 }], ...extra } as never); await settle(); };
  return { server, peer, epoch, enter, holds, close };
}

test('the switch is off by default', () => {
  assert.equal(loadConfig(tmpDataDir()).economy.bindHandedOut, false);
});

test('bound: not dropped, sold or traded; stored in a chest and put on a body, where the story asks for it', async (t) => {
  const w = await world(t, tmpDataDir(), true, false);
  const a = await w.enter('Avis'), b = await w.enter('Brannoc');
  await a.has({ id: WRIT, n: 1 });
  await w.holds(CHEST);
  await w.holds(SHOP, { gold: 500 });
  w.peer.sendEvent('ActorDeath', { ...BODY, cellKey: CELL, epoch: w.epoch, deathNo: 1, killedRecordId: 'innocent', hitters: [] });
  await w.holds(BODY);
  assert.equal(await a.drop(), 'bound');
  assert.equal(await a.put(SHOP), 'bound', 'a merchant, a companion, a pack animal');
  a.c.sendEvent('TradeRequest', { name: b.name });
  await b.c.waitEvent('TradeAsk');
  b.c.sendEvent('TradeAccept', { name: a.name });
  await a.c.waitEvent('TradeState');
  a.c.sendEvent('TradeOffer', { payload: JSON.stringify([{ id: WRIT, n: 1 }]) });
  await settle();
  const table = (): string => JSON.stringify(b.c.inbox.events.filter((e) => e.name === 'TradeState').at(-1));
  assert.doesNotMatch(table(), /writ_x/, 'it is not on the table');
  b.c.sendEvent('JournalEntry', { questId: 'mt_x', index: 10 }); // it is the friend's: they gave it away before it was bound
  await settle();
  a.c.sendEvent('TradeOffer', { payload: JSON.stringify([{ id: WRIT, n: 1 }]) });
  await settle();
  assert.match(table(), /writ_x/, 'it can go home');
  a.c.sendEvent('TradeOffer', { payload: '[]' }); // what lies on the table stays where it is until it is taken off
  await settle();
  // The dwarven bone and Enamor go into a chest, the Heart of the Wolf into the body of the innocent: a script waits for each there.
  for (const at of [CHEST, BODY]) {
    assert.equal(await a.put(at), true, 'it goes in');
    assert.notEqual(await b.take(at), true, 'nobody else finds it');
    assert.equal(await a.take(at), true, 'and comes out again');
  }
});

test('one dropped, stored or sold before it was bound comes back to its owner, who then keeps it', async (t) => {
  const dataDir = tmpDataDir();
  let lies: number;
  {
    const w = await world(t, dataDir, false, false);
    const a = await w.enter('Avis'), b = await w.enter('Brannoc'), c = await w.enter('Cyrus');
    await w.holds(CHEST);
    await w.holds(SHOP, { gold: 500 });
    for (const p of [a, b, c]) await p.has({ id: WRIT, n: 1 });
    const net = await a.drop();
    assert.equal(typeof net, 'number', `it could be dropped (${net})`);
    lies = net as number;
    assert.equal(await b.put(CHEST), true);
    assert.equal(await c.put(SHOP), true, 'and sold');
    for (const p of [a, b, c]) await p.has();
    await w.close();
  }
  const w = await world(t, dataDir, true, true);
  const a = await w.enter('Avis'), b = await w.enter('Brannoc'), c = await w.enter('Cyrus');
  assert.equal(await a.pickUp(lies), true, 'from the ground');
  assert.equal(await b.take(CHEST), true, 'from the chest');
  assert.equal(await c.take(SHOP), true, 'bought back');
  for (const p of [a, b, c]) { await p.has({ id: WRIT, n: 1 }); assert.equal(await p.drop(), 'bound', p.name); }
});

test('the hand-in still takes it, and a friend who lacks one is given their own', async (t) => {
  const w = await world(t, tmpDataDir(), true, false);
  const a = await w.enter('Avis'), b = await w.enter('Brannoc');
  const pack = (charId: string): Item[] => ((w.server.playerStore.getCached(charId) as unknown as { inventory?: Item[] }).inventory ?? []);
  for (const p of [a, b]) { // each from their own talk with the giver
    p.c.sendEvent('ItemGain', { items: [{ id: WRIT, n: 1, why: 'script', script: '@dialogue:giver' }] });
    p.c.sendEvent('PlayerItemAcquired', { id: WRIT, n: 1 });
    await p.has({ id: WRIT, n: 1 });
    assert.deepEqual(pack(p.charId), [{ id: WRIT, n: 1 }], p.name);
  }
  a.c.sendEvent('JournalEntry', { questId: 'mt_x', index: 100 });
  await a.has({ id: 'gold_001', n: 500 });
  assert.deepEqual(pack(a.charId), [{ id: 'gold_001', n: 500 }], 'handed in');
  assert.deepEqual(pack(b.charId), [{ id: WRIT, n: 1 }], 'the friend still has theirs');
});

// Part 3: what binding could break. A quest that wants the thing laid down, or put where a character's own copy is not looked at.
test('the three games: none has to be laid down, and a script looks for one on the player, in three chests and in one body only', { skip: MW === undefined || !existsSync(join(MW, 'Bloodmoon.esm')) }, async () => {
  const { readRecords } = await import(join(import.meta.dirname, '..', 'tools', 'esm-reader.mjs')) as { readRecords(f: string): Iterable<{ type: string; subs: [string, Buffer][] }> };
  const st = newState(), texts: [string, string][] = [], own = new Map<string, string>();
  const text = (b?: Buffer): string => (b ? b.toString('latin1').replace(/\0.*$/s, '') : '').replace(/;[^\r\n]*/g, '');
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MW!, f))) {
    collect(st, r);
    const sub = (n: string): Buffer | undefined => r.subs.find(([k]) => k === n)?.[1];
    if (r.type === 'SCPT') texts.push([text(sub('SCHD')?.subarray(0, 32)).toLowerCase(), text(sub('SCTX'))]);
    else if (r.type === 'INFO') texts.push(['line', text(sub('BNAM'))]);
    else if (sub('SCRI') && sub('NAME')) own.set(text(sub('NAME')).toLowerCase(), text(sub('SCRI')).toLowerCase());
  }
  const handed = new Set((finish(st) as Out).handedOut), elsewhere = new Set<string>(), laidDown: string[] = [];
  for (const id of handed) for (const [name, body] of texts) if (name !== 'line' && name === own.get(id)) {
    if (/\bonpcdrop\b/i.test(body)) laidDown.push(`${id}: ${name}`);
    if (/\bonactivate\b/i.test(body) && !/\bonpcequip\b/i.test(body)) laidDown.push(`${id}: ${name}, clicked where it lies`);
  }
  for (const [name, body] of texts) for (const whole of body.split(/\r?\n/)) {
    const line = whole.replace(/\b(?:(?:else)?if|while)\b/gi, '('); // `if player->(GetItemCount ...`: `if` is no command that takes the player's name
    const m = /(?:("[^"]+"|[\w']+)\s*->\s*\(?\s*)?(\w+)[\s,]+(?:"([^"]+)"|([^\s,"()]+))/g;
    for (const hit of line.matchAll(m)) {
      const id = (hit[3] ?? hit[4])!.toLowerCase(), call = hit[2]!.toLowerCase(), who = (hit[1] ?? '').replace(/"/g, '').toLowerCase();
      if (!handed.has(id) || !['getitemcount', 'getdistance', 'placeitem', 'placeatpc', 'placeatme', 'drop'].includes(call)) continue;
      if (who !== 'player') elsewhere.add(`${call} ${id} on ${who || `the one with ${name}`}`);
    }
  }
  assert.deepEqual(laidDown, []);
  // Each of these is a character's own copy: a chest (container-reads.json) or the body of the one they killed.
  assert.deepEqual([...elsewhere].filter((s) => !/^getitemcount (bk_landdeedfake_hhrd|misc_dwarfbone_unique|glass_dagger_enamor|bk_enamor|ingred_wolf_heart) on /.test(s)), []);
  assert.ok(elsewhere.size >= 4, [...elsewhere].join('; '));
});
