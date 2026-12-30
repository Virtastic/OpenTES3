// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// ONE EVENING OF THREE FRIENDS, levels 1, 6 and 20, over real sockets against the real server: friends, party, a boat
// trip, a guild order, a fight underground with loot for all, a death, a lost connection, gold and a dagger by trade,
// by drop and by letter, a leader who leaves for good, and everybody back a day later in another order. After each step
// all three are compared with what they should have: party, journal, pack, place, friends, and whom each of them sees.
// Once with a table of the one quest (always runs), once with the tables of the retail files where they are present.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { TestClient, tmpDataDir } from './helpers';
import { groupWorld, settle, until, eventsOf, GROUP_CELL, type Friend } from './partygroup';

const FAR = '6,6', MINE = 'Shulk Egg Mine, Mining Camp', GOLD = 'gold_001';
const ORDER = 'fg_egg_poachers', POTION = 'p_restore_fatigue_q', FARE = 14;
const poacher = { __refnum: { index: 270408, contentFile: 1 } };
const LOOT = [{ id: 'iron broadsword', n: 1 }, { id: GOLD, n: 30 }];
const SMALL = {
  'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
  'phase-quests.json': { [ORDER]: { name: 'Fighters Guild: The Egg Poachers', kind: 'faction', stages: [1, 10, 100], branches: [100], faction: 'fighters guild',
    items: { 100: { [POTION]: 4 } }, standing: { 100: { rep: { 'fighters guild': 5 } } } },
    fg_rathunt: { name: 'Fighters Guild: Exterminator', kind: 'faction', stages: [10, 50, 100, 105, 110], branches: [100, 110], faction: 'fighters guild' } },
};

interface Want { pack: Record<string, number>; journal: Record<string, number>; cell: string; friends: string[]; party: string[]; leader: string }

async function evening(t: TestContext, tables: Record<string, unknown>): Promise<void> {
  const w = await groupWorld(t, { rules: { respawnDelaySeconds: 0 }, mail: { enabled: true } }, undefined, tables);
  const { server, peer } = w;
  const [avis, brannoc, cyra] = [await w.join('Avis'), await w.join('Brannoc'), await w.join('Cyra')];
  const all = [avis, brannoc, cyra];
  // Made in character creation, a character is known by its name (a letter is addressed to it).
  for (const f of all) server.accounts.nameCharacter((await server.accounts.get(f.me.accountKey))!, f.charId, f.name);
  const doc = (f: Friend) => server.playerStore.getCached(f.charId)!;
  const names = (keys: readonly string[]) => keys.map((k) => all.find((f) => f.me.accountKey === k)?.name ?? k).sort();
  const want = new Map<Friend, Want>();
  const pack = (f: Friend): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const i of doc(f).inventory ?? []) if (i.n > 0) out[i.id.toLowerCase()] = (out[i.id.toLowerCase()] ?? 0) + i.n;
    return out;
  };
  const journal = (f: Friend) => Object.fromEntries(Object.entries((doc(f) as { journal?: Record<string, number> }).journal ?? {}).sort());
  const seen = (f: Friend) => ({
    pack: pack(f), journal: journal(f), cell: f.me.cellKey ?? '',
    friends: names(server.social['d'].store.friendsOf(f.me.accountKey).map((x) => x.account)),
    party: names(server.social.partyMembers(f.me.accountKey)),
    leader: names([server.social['d'].store.partyOf(f.me.accountKey)?.leader ?? '']).join(),
  });
  const sorted = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).filter(([, n]) => n !== 0).sort());
  /** What each engine holds is what it last declared: the pack the server's record gives is declared back. */
  const declare = (f: Friend) => f.c.sendEvent('PlayerInventory', { items: Object.entries(want.get(f)!.pack).filter(([, n]) => n > 0).map(([id, n]) => ({ id, n })) });
  const here = () => all.filter((f) => server.roster.inWorld().includes(f.me));
  async function check(step: string): Promise<void> {
    for (const f of here()) {
      const x = want.get(f)!;
      const wanted = { ...x, pack: sorted(x.pack), journal: sorted(x.journal), friends: [...x.friends].sort(), party: [...x.party].sort() };
      const same = () => JSON.stringify({ ...seen(f), pack: sorted(seen(f).pack) }) === JSON.stringify(wanted);
      await until(same, '', 15_000).catch(() => {});
      assert.deepEqual({ ...seen(f), pack: sorted(seen(f).pack) }, wanted, `${step}: ${f.name}`);
      // Who shares the cell is in this player's own list of people, under the number they have now.
      for (const o of here()) {
        if (o === f || o.me.cellKey !== f.me.cellKey) continue;
        const known = () => [...eventsOf(f.c, 'PlayerJoinWorld'), ...eventsOf(f.c, 'PlayerList').flatMap((l) => (l['players'] ?? []) as Record<string, unknown>[])]
          .some((p) => p['id'] === o.me.id && p['name'] === o.name);
        const placed = () => eventsOf(f.c, 'PlayerCellChange').some((p) => p['id'] === o.me.id && p['cellKey'] === o.me.cellKey);
        await until(() => known() && placed(), `${step}: ${f.name} is told of ${o.name}`, 15_000);
      }
    }
  }
  const social = async (f: Friend, name: string, body: Record<string, string>) => {
    f.c.sendEvent(name, body);
    return (await f.c.waitEvent('SocialResult', (v) => (v as { op: string }).op === name)).value as { ok: boolean; detail: string };
  };
  /** The server has handled what these players sent, and they have read what it sent them before its answer (one socket,
   *  in order). A fixed wait was too short on a busy machine. */
  const heardBack = async (...who: Friend[]) => {
    for (const f of who) {
      f.c.inbox.events = f.c.inbox.events.filter((e) => e.name !== 'MailBox');
      f.c.sendEvent('MailList', {});
      await f.c.waitEvent('MailBox', () => true, 30_000);
    }
  };
  /** What the server hands a player (a helper's gold, a reward shared): the engine builds it and declares it. */
  const gifts = () => {
    for (const f of here()) for (let e; (e = f.c.inbox.events.findIndex((x) => x.name === 'AdminGive')) !== -1;) {
      const g = f.c.inbox.events.splice(e, 1)[0]!.value as { recordId: string; count: number };
      want.get(f)!.pack[g.recordId] = (want.get(f)!.pack[g.recordId] ?? 0) + g.count;
      given.push([f.name, g.recordId, g.count]);
      declare(f);
    }
  };
  const given: [string, string, number][] = [];
  const step = async (f: Friend, index: number, quest = ORDER) => { w.awake(avis); w.awake(brannoc); w.awake(cyra); f.c.sendEvent('JournalEntry', { questId: quest, index }); await heardBack(f, ...here()); gifts(); };
  const back = async (f: Friend) => {
    f.c = await TestClient.connect(server.port);
    t.after(() => f.c.close());
    await f.c.joinExisting(f.name);
    await until(() => server.roster.inWorld().some((p) => p.name === f.name), `${f.name} is back`);
    f.me = server.roster.inWorld().find((p) => p.name === f.name)!;
    f.id = f.me.id;
    const at = doc(f) as { position?: { cellKey?: string; x: number; y: number; z: number }; cellKey?: string };
    const p = at.position ?? { cellKey: undefined, x: 0, y: 0, z: 0 };
    assert.equal(p.cellKey, want.get(f)!.cell, `${f.name} is put where they left`);
    f.c.sendCellChange(p.cellKey!, p.x, p.y, p.z);
    await until(() => f.me.cellKey === p.cellKey, `${f.name} stands there`);
    w.awake(f);
  };
  /** The engine did what a TradeApply told it, and says so. */
  const applied = async (f: Friend) => { const a = (await f.c.waitEvent('TradeApply')).value as { id: number }; f.c.sendEvent('TradeApplied', { id: a.id, short: [] }); };
  /** The server does not listen to what these engines declare for 2.5 s after that. */
  const heard = async (...who: Friend[]) => { for (const f of who) { await until(() => (f.me.tradeHoldUntil ?? 0) <= Date.now(), `${f.name} is heard again`); declare(f); } };
  const gone = async (f: Friend) => { f.c.close(); await until(() => !server.roster.inWorld().some((p) => p.name === f.name), `${f.name} is gone`); };

  // 1. They meet, become friends and form a party.
  const start: [Friend, number, Record<string, number>][] = [[avis, 1, { [GOLD]: 40, 'iron dagger': 1 }], [brannoc, 6, { [GOLD]: 200, 'iron dagger': 1, 'steel longsword': 1 }], [cyra, 20, { [GOLD]: 5000, 'ebony broadsword': 1 }]];
  for (const [f, level, items] of start) {
    server.playerStore.update(f.charId, (d) => { d.stats = { ...(d.stats ?? {}), level } as never; d.inventory = Object.entries(items).map(([id, n]) => ({ id, n })); });
    want.set(f, { pack: { ...items }, journal: {}, cell: GROUP_CELL, friends: [], party: [], leader: '' });
    declare(f);
  }
  await check('met');
  for (const [x, y] of [[cyra, avis], [cyra, brannoc], [avis, brannoc]] as const) {
    assert.equal((await social(x, 'FriendRequest', { name: y.name })).detail, 'sent');
    assert.equal((await social(y, 'FriendRequest', { name: x.name })).detail, 'accepted');
    want.get(x)!.friends.push(y.name); want.get(y)!.friends.push(x.name);
  }
  for (const f of [avis, brannoc]) {
    assert.equal((await social(cyra, 'PartyInvite', { acct: f.me.accountKey })).ok, true);
    assert.equal((await social(f, 'PartyAccept', { acct: cyra.me.accountKey })).ok, true);
  }
  for (const f of all) Object.assign(want.get(f)!, { party: all.map((x) => x.name), leader: 'Cyra' });
  await check('a party');

  // 2. Cyra takes a boat; the others say yes to the same trip and pay their own fare.
  cyra.c.sendCellChange(FAR, 6 * 8192 + 4096, 6 * 8192 + 4096, 0);
  cyra.c.sendEvent('PartyTravel', { state: GROUP_CELL, value: FARE, hours: 3 });
  for (const f of [avis, brannoc]) {
    await f.c.waitEvent('PartyFollowPrompt');
    f.c.sendEvent('PartyFollow', { acct: cyra.me.accountKey });
    const go = (await f.c.waitEvent('PartyFollowGo')).value as { cellKey: string; x: number; y: number; z: number; paid: number };
    assert.deepEqual([go.cellKey, go.paid], [FAR, FARE]);
    await applied(f);
    want.get(f)!.pack[GOLD]! -= FARE;
    f.c.sendCellChange(go.cellKey, go.x, go.y, go.z);
  }
  for (const f of all) want.get(f)!.cell = FAR;
  await check('travelled');
  await heard(avis, brannoc);

  // 3. Avis takes the guild's order. The two who have not taken it are paid for their help, and keep their own journal;
  // then they take it as well.
  await step(avis, 10);
  want.get(avis)!.journal[ORDER] = 10;
  await check('Avis takes the order');
  assert.deepEqual(given.map((g) => g.slice(0, 2)).sort(), [['Brannoc', GOLD], ['Cyra', GOLD]]);
  for (const f of [brannoc, cyra]) { await step(f, 10); want.get(f)!.journal[ORDER] = 10; }
  await check('all three have the order');

  // 4. Down in the mine a poacher falls to all three, and each opens a body of their own.
  for (const f of all) { await w.walk(f, MINE); want.get(f)!.cell = MINE; }
  peer.sendCellChange(MINE, 0, 0, 0);
  const { epoch } = (await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === MINE)).value as { epoch: number };
  peer.sendEvent('ActorForkRequest', { cellKey: MINE, epoch, ref: poacher, recordId: 'sevilo othan', playerId: avis.id, hp: { c: 70, b: 100 } });
  await until(() => server.forks.all().length === 1, 'the fight');
  const phase = server.forks.all()[0]!.phase;
  for (const f of all) assert.equal(server.world.avatarPhaseKey(f.me, MINE), phase, `${f.name} is in the same fight`);
  peer.sendEvent('ActorDeath', { cellKey: MINE, epoch, ref: poacher, vphase: phase, deathNo: 1, killerPlayerId: cyra.id, killedRecordId: 'sevilo othan', hitters: all.map((f) => f.id), x: 10, y: 10, z: 0, rotZ: 0 });
  await peer.waitEvent('ContainerSeedAsk');
  peer.sendEvent('ContainerOpen', { ref: poacher, cellKey: MINE, vphase: phase, contents: LOOT });
  const full = () => eventsOf(avis.c, 'ContainerState').some((b) => ((b['items'] ?? []) as unknown[]).length === LOOT.length);
  for (let k = 0; k < 60 && !full(); k++) { avis.c.sendEvent('ContainerOpen', { ref: poacher, cellKey: MINE, contents: [] }); await settle(250); }
  assert.ok(full(), 'the body holds what the poacher had');
  let op = 0;
  for (const f of all) for (const item of LOOT) {
    const opId = ++op;
    f.c.sendEvent('ContainerOpRequest', { ref: poacher, cellKey: MINE, opId, op: 'take', itemId: item.id, n: item.n });
    const r = (await f.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean };
    assert.equal(r.ok, true, `${f.name} takes ${item.id}`);
    want.get(f)!.pack[item.id] = (want.get(f)!.pack[item.id] ?? 0) + item.n;
  }
  await check('the loot');
  for (const f of all) declare(f);

  // 5. Avis, level 1, dies and stands up again, with everything they had.
  peer.sendEvent('AvatarStatsBatch', { entries: [{ id: avis.id, hp: { c: 0, b: 40 }, mp: { c: 10, b: 10 }, ft: { c: 10, b: 10 } }] });
  await until(() => doc(avis).stats?.dynamic?.hp?.c === 0, 'the simulation says so');
  avis.c.sendEvent('PlayerDeath', { n: 1 });
  const up = (await avis.c.waitEvent('PlayerResurrect')).value as { cellKey?: string; x?: number; y?: number; z?: number };
  if (up.cellKey) avis.c.sendCellChange(up.cellKey, up.x, up.y, up.z);
  avis.c.sendEvent('PlayerStatsDynamic', { hp: { c: 40, b: 40 }, mp: { c: 10, b: 10 }, ft: { c: 10, b: 10 } });
  want.get(avis)!.cell = up.cellKey ?? MINE;
  await check('died and back');
  await w.walk(avis, MINE); want.get(avis)!.cell = MINE;

  // 6. The leader's connection is gone for half a minute; the others go on.
  await gone(cyra);
  for (const f of [avis, brannoc]) assert.deepEqual(seen(f).party, ['Avis', 'Brannoc', 'Cyra']);
  await settle(30_000);
  await back(cyra);
  await check('thirty seconds away');

  // 7. Gold and a thing by trade, by drop and by letter.
  const give = (from: Friend, to: Friend, id: string, n: number) => { want.get(from)!.pack[id]! -= n; want.get(to)!.pack[id] = (want.get(to)!.pack[id] ?? 0) + n; };
  cyra.c.sendEvent('TradeRequest', { name: 'Avis' });
  await avis.c.waitEvent('TradeAsk');
  avis.c.sendEvent('TradeAccept', { name: 'Cyra' });
  await cyra.c.waitEvent('TradeState');
  cyra.c.sendEvent('TradeOffer', { payload: JSON.stringify([{ id: GOLD, n: 500 }, { id: 'ebony broadsword', n: 1 }]) });
  avis.c.sendEvent('TradeOffer', { payload: JSON.stringify([{ id: 'iron broadsword', n: 1 }]) });
  await heardBack(cyra, avis);
  for (const f of [cyra, avis, cyra, avis]) { f.c.sendEvent('TradeConfirm', {}); await heardBack(f); }
  await Promise.all([applied(cyra), applied(avis)]);
  give(cyra, avis, GOLD, 500); give(cyra, avis, 'ebony broadsword', 1); give(avis, cyra, 'iron broadsword', 1);
  await check('traded');
  await heard(cyra, avis);
  for (const [id, n] of [['steel longsword', 1], [GOLD, 50]] as const) {
    const tempId = ++op;
    brannoc.c.sendEvent('ObjectSpawnRequest', { tempId, recordId: id, cellKey: MINE, x: brannoc.me.pose?.x ?? 0, y: brannoc.me.pose?.y ?? 0, z: 0, rotZ: 0, count: n, fromInventory: true });
    const net = ((await brannoc.c.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === tempId)).value as { netId: number }).netId;
    await avis.c.waitEvent('ObjectPlace', (v) => (v as { netId: number }).netId === net);
    const opId = ++op;
    avis.c.sendEvent('ObjectTakeRequest', { opId, cellKey: MINE, net });
    assert.equal(((await avis.c.waitEvent('ObjectTakeResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean }).ok, true);
    give(brannoc, avis, id, n);
  }
  await check('dropped and taken');
  for (const f of all) declare(f);
  await heardBack(avis);
  avis.c.sendEvent('MailSend', { name: 'Brannoc', payload: JSON.stringify({ subject: 'yours', body: 'thanks', items: [{ id: 'steel longsword', n: 1 }], gold: 25 }) });
  await applied(avis); // OT3-3804: the letter goes out when her engine has given the goods up
  const sent = (await avis.c.waitEvent('MailResult')).value as { ok: boolean };
  assert.equal(sent.ok, true, JSON.stringify(sent));
  brannoc.c.sendEvent('MailList', {});
  const box = (await brannoc.c.waitEvent('MailBox', (v) => ((v as { mails: unknown[] }).mails ?? []).length > 0)).value as { mails: { id: number }[] };
  brannoc.c.sendEvent('MailCollect', { id: String(box.mails[0]!.id) });
  await applied(brannoc);
  give(avis, brannoc, 'steel longsword', 1); give(avis, brannoc, GOLD, 25);
  await check('a letter');
  await heard(avis, brannoc);

  // 8. The order is done together; then the leader leaves for good and the two go on.
  given.length = 0;
  want.get(avis)!.pack[POTION] = 4; want.get(avis)!.pack[GOLD]! += 100; // the talk's own result, on Avis's engine
  await step(avis, 100);
  declare(avis);
  // Cyra's line was gone a moment ago: a step of the party waits until their page has had eight seconds (finding 1560).
  for (let k = 0; k < 48 && !given.some((g) => g[0] === 'Cyra' && g[1] === POTION); k++) { await settle(250); gifts(); }
  for (const f of all) want.get(f)!.journal[ORDER] = 100;
  assert.deepEqual(given.filter((g) => g[1] === POTION).sort(), [['Brannoc', POTION, 4], ['Cyra', POTION, 4]], 'the reward is shared');
  await check('the order is done');
  assert.equal((await social(cyra, 'PartyLeave', {})).ok, true);
  Object.assign(want.get(cyra)!, { party: [], leader: '' });
  for (const f of [avis, brannoc]) Object.assign(want.get(f)!, { party: ['Avis', 'Brannoc'], leader: 'Avis' });
  await check('the leader left');
  for (const f of [brannoc, avis]) { await step(f, 10, 'fg_rathunt'); want.get(f)!.journal['fg_rathunt'] = 10; }
  await step(brannoc, 50, 'fg_rathunt');
  for (const f of [avis, brannoc]) want.get(f)!.journal['fg_rathunt'] = 50;
  await check('the two go on');

  // 9. Everybody logs out; a day later they come back in another order.
  for (const f of all) await gone(f);
  // The retail line of stage 50 hands over a key; Brannoc was gone before his page showed it, and has it all the same (finding 737).
  const KEY = 'key_drarayne_thelas', rat = (tables['phase-quests.json'] as Record<string, { items?: Record<string, Record<string, number>> }>)['fg_rathunt'];
  if (rat?.items?.['50']?.[KEY]) want.get(brannoc)!.pack[KEY] = 1;
  await server.flush();
  server.api.world.advanceTime(26);
  for (const f of [brannoc, cyra, avis]) await back(f);
  await check('a day later');
  assert.deepEqual(all.map((f) => doc(f).stats?.level), [1, 6, 20]);
}

test('an evening of three friends, with the table of the one quest', (t) => evening(t, SMALL));

test('an evening of three friends, with the retail tables', { skip: MW === undefined }, async (t) => {
  const dir = tmpDataDir();
  execFileSync(process.execPath, [join(import.meta.dirname, '..', 'tools', 'scan-quests.mjs'), '--out-dir', dir, join(MW!, 'Morrowind.esm')], { stdio: 'ignore' });
  await evening(t, Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => [f, JSON.parse(readFileSync(join(dir, f), 'utf8'))])));
});
