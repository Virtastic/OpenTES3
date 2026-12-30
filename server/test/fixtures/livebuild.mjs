// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2120: A WORLD PEOPLE PLAYED ON THE LIVE BUILD, AND WHAT EACH OF THEM SEES WHEN THEY COME BACK.
//
// Runs under EITHER build's code: test/upgradefixture.ts copies it into the old tree at the same path
// (server/test/fixtures/), and runs it as it stands in this one. It only speaks the wire protocol and
// the stores' own API, so what it writes is what that build writes and what it reports is what that
// build's client would be told.
//
//   node --import tsx test/fixtures/livebuild.mjs play   <spec.json> <out.json>   people play; graceful stop
//   node --import tsx test/fixtures/livebuild.mjs look   <spec.json> <out.json>   everybody logs in once
//   node --import tsx test/fixtures/livebuild.mjs resume <spec.json> <out.json>   the parked sessions come back
//   node --import tsx test/fixtures/livebuild.mjs plant  <spec.json> <out.json>   hours of play, through the build's own stores
// SYNTHETIC DATA ONLY.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const [cmd, specPath, outPath] = process.argv.slice(2);
const spec = JSON.parse(readFileSync(specPath, 'utf8'));
process.env.OMW_NO_PROBATION = '1';
if (spec.tables) process.env.OMW_PHASE_TABLES = spec.tables;

const { startServer } = await import('../../src/server.ts');
const { TestClient } = await import('../helpers.ts');
const { PlayerStore } = await import('../../src/persist/playerstore.ts');
const { CellStore } = await import('../../src/persist/cellstore.ts');

const worldDir = join(spec.root, 'worlds', spec.worldId);
const manifest = spec.list.map((name, idx) => ({ name, idx, size: 1000 + idx }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ref = (index, contentFile = 1) => ({ __refnum: { index, contentFile } });

/** How often the server's two-second pass has pushed the party frame: PartyUpdate and the like go out on it. */
let beats = 0;
async function boot() {
  const server = await startServer({
    requireGameData: false, dataDir: worldDir, sharedDir: spec.root, worldId: spec.worldId, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: spec.peerPassword }, simPeer: { enabled: false }, limits: { loginPerMinPerIp: 100000, maxConnsPerIp: 1000 },
      login: { resumeWindowSec: 600 }, mail: { enabled: true }, ...(spec.sharing ? { sharing: spec.sharing } : {}) },
  });
  const push = server.social.pushPartyUpdates;
  server.social.pushPartyUpdates = function () { push.call(this); beats++; };
  return server;
}

async function peerJoin(port, again) {
  const c = await TestClient.connect(port);
  c.system = true;
  c.hello(manifest);
  await c.waitJson('SessionHelloOk', 60_000);
  c.sendJson({ t: again ? 'SessionLoginRequest' : 'SessionRegister', account: 'simpeer-world', password: spec.peerPassword, serverPassword: spec.peerPassword });
  await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  return c;
}

/** Until the server has handled everything this client sent (its reply to a ping comes after). */
let pings = 0;
async function settled(c) {
  const id = ++pings;
  c.sendJson({ t: 'SessionPing', clientTime: id });
  await c.waitJson('SessionPong').catch(() => sleep(300));
  await sleep(60);
}

/** Until `pred`, however busy the machine is; it throws when that never comes. */
async function until(pred, what, ms = 60_000) {
  for (const end = Date.now() + ms; !pred(); await sleep(20)) if (Date.now() > end) throw new Error(`${what}: not in ${ms / 1000} s`);
}
/** The server has let them go. A fixed pause here once read as a difference between two builds. */
async function leave(server, c, id) {
  c.close();
  await until(() => server.roster.get(id) === undefined, `player ${id} has left`);
}
/** Until the server has nothing more to say to this client: two rounds in a row brought nothing. */
async function quiet(c) {
  for (let still = 0, round = 0; still < 2 && round < 100; round++) {
    const n = c.inbox.events.length;
    await settled(c); await sleep(100);
    still = c.inbox.events.length === n ? still + 1 : 0;
  }
}

/** What takes hours of play, through this build's own stores. */
async function plant(chars) {
  const lay = (d, set) => { // plant over what was played, never instead of it
    for (const [k, v] of Object.entries(set)) {
      if (Array.isArray(v)) d[k] = [...(d[k] ?? []), ...v];
      else if (v && typeof v === 'object') lay((d[k] ??= {}), v);
      else d[k] = v;
    }
  };
  const named = (v) => JSON.parse(JSON.stringify(v).replace(/@(\w+)/g, (m, a) => chars[a] ?? m));
  const players = new PlayerStore(spec.root, spec.worldId);
  for (const [a, set] of Object.entries(spec.plantPlayers ?? {})) {
    const key = chars[a];
    await players.get(key);
    players.update(key, (d) => { if (d.facts && set.facts) d.facts = structuredClone(d.facts); lay(d, named(set)); }); // a cell of facts is saved when it is another object
  }
  const gains = new Map(Object.entries(spec.plantGains ?? {}).map(([a, g]) => [chars[a], new Map(g)]));
  const owed = new Map(Object.entries(spec.plantOwed ?? {}).map(([a, g]) => [chars[a], g]));
  if (owed.size > 0) players.setLiveOwedProvider((key) => owed.get(key)); // finding 1161
  const coins = new Map(Object.entries(spec.plantCoins ?? {}).map(([a, n]) => [chars[a], n]));
  if (coins.size > 0) players.setLiveCoinsProvider((key) => coins.get(key) ?? 0); // OT3-2586: a purchase no declaration has shown
  if (gains.size > 0) { // what a session holds and its record does not count yet, when the process dies
    players.setLiveGainsProvider((key) => gains.get(key));
    for (const key of new Set([...gains.keys(), ...coins.keys()])) { await players.get(key); players.update(key, () => {}); }
  }
  await players.close();
  const cells = new CellStore(worldDir, true);
  await cells.ready();
  const diedAt = (await cells.get(spec.cells.outdoors)).actorDeaths?.['c:9301:1']?.atH; // the world's clock as this build writes it
  if (diedAt === undefined) throw new Error('the shared death of c:9301:1 was not recorded');
  for (const c of spec.plantCells ?? []) {
    lay(await cells.get(c.cellKey), JSON.parse(JSON.stringify(named(c.doc)).replaceAll('"#now"', String(diedAt))));
    cells.markDirty(c.cellKey);
  }
  for (const [r, n] of spec.kills ?? []) for (let i = 0; i < n; i++) cells.bumpKill(r);
  await cells.flushAll();
  await cells.close();
}

async function play() {
  mkdirSync(join(spec.root, 'gamedata'), { recursive: true });
  for (const f of spec.gamedata) writeFileSync(join(spec.root, 'gamedata', f), 'synthetic');
  const out = { chars: {}, tokens: {}, refused: [], events: {} };
  const server = await boot();
  const peer = await peerJoin(server.port, false);
  const [SN, IN] = [spec.cells.outdoors, spec.cells.indoors];
  peer.sendCellChange(SN, 0, 0, 0);
  const { epoch } = (await peer.waitEvent('ActorAuthorityGrant', (v) => v.cellKey === SN)).value;
  const people = {};
  for (const a of spec.accounts) {
    const c = await TestClient.connect(server.port);
    const { playerId, welcome } = await c.joinAsNew(a, spec.password, manifest);
    c.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_02', isMale: true, class: 'nightblade', birthsign: 'the lover', name: spec.names[a] });
    c.sendCellChange(SN, 100, 200, 300);
    await c.waitUntil(() => server.roster.get(playerId)?.cellKey === SN, `${a} arrived`);
    const p = server.roster.get(playerId);
    people[a] = { c, id: playerId, charId: p.charId, acct: p.accountKey };
    out.chars[a] = p.charId;
    out.tokens[a] = welcome.sessionToken;
  }
  const { ava, bram, cleo, dmitri } = people;
  const send = (who, name, body) => who.c.sendEvent(name, body);

  // What every played character has.
  for (const [i, who] of Object.values(people).entries()) {
    send(who, 'PlayerStatsDynamic', { hp: { c: 35 + i, b: 45 + i }, mp: { c: 20, b: 60 }, ft: { c: 90, b: 150 } });
    send(who, 'PlayerAttributes', { strength: 40 + i, intelligence: 45, willpower: 35, agility: 60, speed: 50, endurance: 35, personality: 40, luck: 40 });
    send(who, 'PlayerSkills', { longblade: 30 + i, sneak: 45, security: 35, alchemy: 15, alchemy_damage: 5 });
    send(who, 'PlayerLevel', { level: 1, reputation: 0, progress: 4, attributes: { strength: 2 } });
    send(who, 'PlayerSpellbook', { add: ['fire bite', 'hearth heal', 'mark', 'recall'] });
    send(who, 'PlayerInventory', { items: [{ id: 'gold_001', n: 200 }, { id: 'iron_longsword', n: 1 }, { id: 'iron boots', n: 1 }, { id: 'pick_apprentice_01', n: 3 }, { id: 'p_restore_health_s', n: 4 }],
      itemStates: { iron_longsword: [{ n: 1, condition: 311 }], pick_apprentice_01: [{ n: 1, condition: 9, own: true }, { n: 2 }] } });
    send(who, 'PlayerEquipment', { slots: new Map([[16, 'iron_longsword'], [7, 'iron boots']]) });
    send(who, 'PlayerQuickKeys', { list: [{ type: 0, id: 'iron_longsword' }, { type: 1, id: 'fire bite' }, { type: 3 }, { type: 3 }, { type: 3 }, { type: 3 }, { type: 3 }, { type: 3 }, { type: 3 }] });
    send(who, 'PlayerMapNotes', { list: [{ cell: '#-2,-9', x: -14000.5, y: -71000, note: 'Fargoth hides here' }] });
    send(who, 'PlayerMark', { cell: 'Balmora, Guild of Mages', x: 1, y: 2.5, z: -3, rz: 1.25 });
    send(who, 'PlayerTalkedTo', { list: [{ ref: ref(9001) }, { ref: ref(9002) }] });
    send(who, 'PlayerBooksRead', { list: ['bookskill_alchemy1'] });
    send(who, 'PlayerPowers', { list: [{ id: 'fire bite', at: 24 * 16 + 9 }] });
    send(who, 'PlayerSelection', { spell: 'fire bite', stance: 1 });
    send(who, 'PlayerActivesSave', { list: [{ id: 'hearth heal', effects: [0], mags: [10], elapsed: 2 }] });
    await settled(who.c);
  }
  // Their stories.
  const say = async (who, quest, index) => { send(who, 'JournalEntry', { questId: quest, index, name: 'Socucius Ergalla' }); await settled(who.c); };
  await say(ava, 'rh_qa', 10); await say(ava, 'rh_qa', 20); await say(ava, 'rh_qt', 10);
  await say(bram, 'rh_qa', 10);
  await say(dmitri, 'rh_qa', 10); await say(dmitri, 'rh_qa', 20);
  for (const who of [ava, bram, dmitri]) {
    send(who, 'TopicsLearned', { topics: ['background', 'little secret'], entries: [{ t: 'background', i: '1234567890', a: 'Fargoth' }] });
    send(who, 'GlobalVarUpdate', { name: 'rh_flag', value: 1 });
    send(who, 'GlobalScriptsUpdate', { started: ['Sleepers', 'rh_timer'] });
    await settled(who.c);
    send(who, 'GlobalScriptVars', { id: 'sleepers', vars: new Map([['state', 30], ['timer', 12.5]]) });
    send(who, 'FactionUpdate', { factionId: 'fighters guild', rank: 0, reputation: 0 });
    send(who, 'FactionReactions', { list: [{ a: 'fighters guild', b: 'thieves guild', v: -3 }] });
    send(who, 'MemberVarUpdate', { ref: ref(9001), cellKey: SN, name: 'rh_talked', value: 1 });
    await settled(who.c);
  }
  // A crime, with the goods on them.
  send(cleo, 'CrimeUpdate', { bounty: 40, base: 0, kind: 'theft' });
  send(cleo, 'PlayerStolen', { list: [{ item: 'iron boots', owner: 'arrille', faction: false, count: 1 }] });
  await settled(cleo.c);

  // Things in the world: a drop, a pickup, a door, a lock picked by hand, a trap sprung, a chest, a corpse.
  send(ava, 'ObjectSpawnRequest', { tempId: 7, recordId: 'p_restore_health_s', cellKey: SN, x: 110, y: 210, z: 300, rotZ: 0, count: 2, fromInventory: true });
  out.events.drop = (await ava.c.waitEvent('ObjectSpawnAck', () => true, 5_000).catch(() => undefined))?.value ?? null;
  send(bram, 'ObjectTakeRequest', { ref: ref(9100), cellKey: SN, opId: 1, itemId: 'ingred_kwama_cuttle_01', n: 1 });
  send(ava, 'DoorState', { ref: ref(9101), cellKey: SN, open: true });
  peer.sendEvent('ObjectLock', { ref: ref(9102), cellKey: SN, lockLevel: 50 });
  peer.sendEvent('ObjectEnabled', { ref: ref(9103), cellKey: SN, enabled: false, script: 'rh_script' });
  peer.sendEvent('ObjectMove', { ref: ref(9104), cellKey: SN, x: 1, y: 2, z: 3, rotZ: 0.5 });
  await settled(peer);
  const open = async (who, body, contents) => {
    who.c.sendEvent('ContainerOpen', { ...body, cellKey: SN, contents });
    await peer.waitEvent('ContainerSeedAsk', () => true, 3_000).then(() => peer.sendEvent('ContainerOpen', { ...body, cellKey: SN, contents })).catch(() => {});
    return (await who.c.waitEvent('ContainerState', () => true, 5_000).catch(() => undefined))?.value ?? null;
  };
  const chest = { ref: ref(9200) };
  out.events.chest = await open(ava, chest, [{ id: 'gold_001', n: 25 }, { id: 'iron dagger', n: 1 }]);
  send(ava, 'ContainerOpRequest', { ...chest, cellKey: SN, opId: 1, op: 'take', itemId: 'gold_001', n: 25 });
  out.events.take = (await ava.c.waitEvent('ContainerOpResult', () => true, 5_000).catch(() => undefined))?.value ?? null;
  peer.sendEvent('ActorDeath', { ref: ref(9300), cellKey: SN, epoch, deathNo: 1, killedRecordId: 'rh_mudcrab', killerPlayerId: bram.id, hitters: [bram.id] });
  peer.sendEvent('ActorDeath', { ref: ref(9301), cellKey: SN, epoch, deathNo: 1, killedRecordId: 'rh_kwama' }); // by another creature: everybody's
  await settled(peer);
  const corpse = { ref: ref(9300) };
  out.events.corpse = await open(bram, corpse, [{ id: 'ingred_crab_meat_01', n: 2 }]);
  send(bram, 'ContainerOpRequest', { ...corpse, cellKey: SN, opId: 2, op: 'take', itemId: 'ingred_crab_meat_01', n: 1 });
  out.events.loot = (await bram.c.waitEvent('ContainerOpResult', () => true, 5_000).catch(() => undefined))?.value ?? null;

  // People: a party, a friend, a mute, a block, a letter with something in it.
  send(ava, 'PartyInvite', { acct: bram.acct }); await settled(ava.c);
  send(bram, 'PartyAccept', { acct: ava.acct }); await settled(bram.c);
  send(ava, 'FriendRequest', { name: 'bram' }); await settled(ava.c);
  send(bram, 'FriendAccept', { acct: ava.acct }); await settled(bram.c);
  send(cleo, 'MuteAdd', { name: 'dmitri' }); await settled(cleo.c);
  send(dmitri, 'BlockAdd', { name: 'cleo' }); await settled(dmitri.c);
  send(ava, 'PlayerInventory', { items: [{ id: 'gold_001', n: 225 }, { id: 'iron_longsword', n: 1 }, { id: 'iron boots', n: 1 }, { id: 'pick_apprentice_01', n: 3 }, { id: 'p_restore_health_s', n: 2 }] });
  await settled(ava.c);
  send(ava, 'MailSend', { name: spec.names.bram, payload: JSON.stringify({ subject: 'For you', body: 'line one\nline two', items: [{ id: 'p_restore_health_s', n: 1 }], gold: 30 }) });
  out.events.mail = (await ava.c.waitEvent('MailResult', () => true, 5_000).catch(() => undefined))?.value ?? null;

  for (const [a, who] of Object.entries(people)) {
    for (const e of who.c.inbox.events) if (/Refused|Denied/.test(e.name)) out.refused.push([a, e.name, e.value]);
  }
  // cleo walks indoors and leaves; the others are still playing when the server is stopped for the update.
  send(cleo, 'PlayerCellChange', { cellKey: IN, x: 5, y: 6, z: 7 });
  await settled(cleo.c);
  await leave(server, cleo.c, cleo.id);
  await server.close();
  peer.close();

  await plant(out.chars);
  return out;
}

/** Everything a character is told when they come in, by event name (the last of each name wins). */
async function comeIn(server, account, cellKey, auth) {
  const c = await TestClient.connect(server.port);
  c.hello(manifest);
  await c.waitJson('SessionHelloOk', 60_000);
  auth(c, account);
  const w = await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  const at = w.playerRecord?.position ?? { cellKey, x: 0, y: 0, z: 0 };
  await c.waitEvent('PlayerList');
  if (spec.slowMs) await sleep(spec.slowMs); // a login that takes long: a busy machine, a slow line
  c.sendCellChange(at.cellKey, at.x, at.y, at.z);
  const cell = (await c.waitEvent('WorldCellState', (v) => v.cellKey === at.cellKey)).value;
  c.sendEvent('MailList', {});
  await until(() => c.inbox.events.some((e) => e.name === 'MailBox'), `${account}'s letters`);
  const seen = beats; // every visit sees one whole pass, or what it was told hangs on the moment it began
  await until(() => beats > seen, 'the two-second pass');
  await quiet(c);
  const told = {};
  for (const e of c.inbox.events) told[e.name] = e.value;
  for (const m of c.inbox.json) if (m.t !== 'SessionPong') told[`json:${m.t}`] = m;
  const p = server.roster.get(w.playerId);
  return { c, id: w.playerId, seen: { charId: p?.charId, record: w.playerRecord ?? null, cell, told } };
}

async function look() {
  const out = { seen: {}, marks: {} };
  const t0 = performance.now();
  const server = await boot();
  out.startMs = Math.round(performance.now() - t0);
  const peer = await peerJoin(server.port, true);
  out.helloMs = Math.round(performance.now() - t0) - out.startMs;
  for (const a of spec.accounts) {
    const { c, id, seen } = await comeIn(server, a, spec.cells.outdoors, (x, acc) => x.login(acc, spec.password));
    out.seen[a] = seen;
    if (spec.then) for (const [name, body] of spec.then[a] ?? []) { c.sendEvent(name, body); await settled(c); }
    server.social.onlineEverywhere(); // somebody's Players list, read with them still in it (finding 752: the next one in saw that)
    await leave(server, c, id);
  }
  peer.close();
  await server.close();
  return out;
}

async function resume() {
  const out = { resumed: {}, again: {} };
  const server = await boot();
  const peer = await peerJoin(server.port, true);
  for (const [a, token] of Object.entries(spec.tokens)) {
    const c = await TestClient.connect(server.port);
    c.hello(manifest);
    await c.waitJson('SessionHelloOk', 60_000);
    c.sendJson({ t: 'SessionResume', token });
    const w = await Promise.race([c.waitJson('SessionWelcome'), c.waitJson('SessionDisconnect')]).catch((e) => ({ t: String(e) }));
    out.resumed[a] = w.t === 'SessionWelcome' ? (server.roster.get(w.playerId)?.charId ?? true) : `${w.t} ${w.code ?? ''}`;
    if (w.t === 'SessionWelcome') await leave(server, c, w.playerId); else c.close();
  }
  peer.close();
  await server.close();
  return out;
}

const run = { play, look, resume, plant: async () => { await plant(spec.chars); return {}; } }[cmd];
if (!run) throw new Error(`unknown command ${cmd}`);
let result;
try { result = { ok: true, ...(await run()) }; } catch (e) { result = { ok: false, error: String((e && e.stack) || e) }; }
writeFileSync(outPath, JSON.stringify(result, null, 1));
if (existsSync(outPath)) setTimeout(() => process.exit(0), 50).unref();
