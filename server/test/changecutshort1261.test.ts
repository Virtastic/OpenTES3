// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1261: A TRANSFORMATION OR A CURE CUT SHORT. The page tells the stage and the globals first and the
// spells and numbers up to three frames later. Each change here is cut between the two: by the page closing, by the
// server stopping, by the server dying, and by the sim peer going away. No half of a change may stay on the record, and
// the body the next sim peer builds has to be the changed one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { recentLogs } from '../src/log';
import type { PlayerDoc } from '../src/persist/playerstore';
import type { JsLike } from '../src/proto/lser';
import { CORPRUS_IMMUNITIES, VAMPIRE_CLANS, VAMPIRE_COMMON, VAMPIRE_POINTS } from '../src/core/stuckrepair';
import { TestClient, tmpDataDir } from './helpers';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PEER_PASS = 'peer-secret-1261';
const GIFTS = [...VAMPIRE_COMMON, VAMPIRE_CLANS[1]!];
type Numbers = Record<'attributes' | 'skills', Record<string, number>>;
const MAN: Numbers = { attributes: { strength: 40, willpower: 50, speed: 30, agility: 40, endurance: 40, luck: 40 },
  skills: { sneak: 15, athletics: 20, acrobatics: 5, handtohand: 10, unarmored: 15, illusion: 25, mysticism: 40, destruction: 35, shortblade: 5, longblade: 45 } };
const FIEND = structuredClone(MAN);
for (const g of GIFTS) for (const f of ['attributes', 'skills'] as const) for (const [k, n] of Object.entries(VAMPIRE_POINTS[g]?.[f] ?? {})) FIEND[f][k]! += n;

/** Vampire abilities, Corprus and the rest with their retail types (0 spell, 1 ability, 2 blight, 3 disease). */
const FORTIFY: Record<string, [number, number][]> = { 'vampire attributes': [[79, 0], [79, 2], [79, 4]], 'vampire skills': [[83, -1]], [VAMPIRE_CLANS[1]!]: [[79, 2], [83, -1]] };
const TYPES: Record<string, number> = { fireball: 0, corprus: 2, 'werewolf blood': 3, 'werewolf vision': 1, 'vampire blood aundae': 3,
  ...Object.fromEntries([...GIFTS, ...CORPRUS_IMMUNITIES].map((s) => [s, s === 'vampire touch' ? 0 : 1])) };
const MAG: Record<string, number> = { 'vampire attributes': 20, 'vampire skills': 30, [VAMPIRE_CLANS[1]!]: 20 };

type Send = [string, JsLike][];
interface Change { before: { spells: string[]; numbers: Numbers; globals?: Record<string, number> }; told: Send; rest: Send; after: { spells: string[]; numbers: Numbers } }
const global = (name: string, value: number, seq = 1): [string, JsLike] => ['GlobalVarUpdate', { name, value, seq }];
const numbers = (n: Numbers): Send => [['PlayerAttributes', n.attributes], ['PlayerSkills', n.skills]];
const CHANGES: Record<string, Change> = {
  vampire: { before: { spells: ['fireball', 'vampire blood aundae'], numbers: MAN }, told: [global('PCVampire', 1), global('VampClan', 1)],
    rest: [...numbers(FIEND), ['PlayerSpellbook', { add: GIFTS, remove: ['vampire blood aundae'] }]], after: { spells: ['fireball', ...GIFTS], numbers: FIEND } },
  'vampire cured': { before: { spells: ['fireball', ...GIFTS], numbers: FIEND, globals: { PCVampire: 1, VampClan: 1 } },
    told: [['JournalEntry', { questId: 'ms_vampirecure', index: 50 }], global('PCVampire', -1, 2), global('VampClan', -1, 2)],
    rest: [...numbers(MAN), ['PlayerSpellbook', { add: [], remove: GIFTS }]], after: { spells: ['fireball'], numbers: MAN } },
  'corprus cured': { before: { spells: ['fireball', 'corprus'], numbers: MAN }, told: [['JournalEntry', { questId: 'a2_3_corpruscure', index: 50 }]],
    rest: [['PlayerSpellbook', { add: [...CORPRUS_IMMUNITIES], remove: ['corprus'] }]], after: { spells: ['fireball', ...CORPRUS_IMMUNITIES], numbers: MAN } },
};

const tables = join(tmpDataDir(), 'phase-tables');
mkdirSync(tables, { recursive: true });
for (const [f, v] of Object.entries({ 'phase-refs.json': { '0,0': { 'c:1:0': { id: 'x', ops: ['disable'], stages: [] } } }, 'phase-ref-effects.json': {},
  'phase-quests.json': { a2_3_corpruscure: { name: 'C', stages: [25, 50], spells: { 50: { add: [...CORPRUS_IMMUNITIES], remove: ['corprus'] } } }, ms_vampirecure: { name: 'V', stages: [30, 40, 50] } } })) writeFileSync(join(tables, f), JSON.stringify(v));

async function boot(t: { after(fn: () => unknown): void }, dataDir: string) {
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tables;
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } } as never })
    .finally(() => { if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev; });
  let open = true;
  const stop = async () => { if (open) { open = false; await server.close(); } };
  t.after(stop);
  return { server, stop, docOf: async (id: string) => (server.playerStore.getCached(id) ?? await server.playerStore.get(id))! };
}
type World = Awaited<ReturnType<typeof boot>>;
const sorted = (l: readonly string[] | undefined) => [...(l ?? [])].sort();
const sheet = (d: PlayerDoc | undefined) => ({ spells: sorted(d?.spells), attributes: { ...d?.stats?.attributes }, skills: { ...d?.stats?.skills } });
const want = (s: Change['after']) => ({ spells: sorted(s.spells), attributes: s.numbers.attributes, skills: s.numbers.skills });

let peers = 0;
async function peerOf(t: { after(fn: () => unknown): void }, w: World): Promise<TestClient> {
  const peer = await TestClient.simPeer(w.server.port, PEER_PASS, `simpeer-${++peers}`);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  return peer;
}
const enter = async (c: TestClient, w: World, name: string): Promise<string> => {
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitUntil(() => w.server.roster.inWorld().some((p) => p.name === name), 'in the world');
  const p = w.server.roster.inWorld().find((q) => q.name === name)!;
  p.journalSyncAt = 0; // played a while: past the login's replay window
  return p.charId;
};
/** A character of the world as `before` says, in the world. */
async function start(t: { after(fn: () => unknown): void }, before: Change['before'], dataDir = tmpDataDir()) {
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify({ effects: FORTIFY,
    spells: Object.fromEntries(Object.entries(TYPES).map(([id, k]) => [id, { t: k, mag: MAG[id] ?? 1, dur: 0 }])) }));
  const w = await boot(t, dataDir), peer = await peerOf(t, w);
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  c.playerId = (await c.joinAsNew('Lamia'))['playerId'] as number;
  const id = await enter(c, w, 'Lamia');
  const app = { race: 'dark elf', isMale: true, head: 'h', hair: 'h', class: 'warrior', name: 'Lamia' } as unknown as NonNullable<PlayerDoc['appearance']>;
  w.server.playerStore.update(id, (d) => { d.appearance = app; d.spells = [...before.spells]; d.globals = { ...before.globals }; d.journal = { ms_done: 100 };
    d.stats = { level: 9, ...structuredClone(before.numbers) }; }, 'now');
  return { ...w, peer, c, id, dataDir };
}
const say = (c: TestClient, events: Send) => { for (const [name, body] of events) c.sendEvent(name, body); };
const relog = async (t: { after(fn: () => unknown): void }, w: World) => {
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  const welcome = await c.joinExisting('Lamia') as unknown as { playerId: number; playerRecord: PlayerDoc };
  c.playerId = welcome.playerId;
  return { c, record: welcome.playerRecord };
};
const bodyWith = (peer: TestClient, id: number, spells: string[]) => peer.waitEvent('AvatarState', (v) => {
  const b = v as { id?: number; spells?: string[] };
  return b.id === id && b.spells !== undefined && JSON.stringify(sorted(b.spells)) === JSON.stringify(sorted(spells));
}, 5000);

for (const [name, change] of Object.entries(CHANGES)) {
  test(`finding 1261: ${name}, and the page closes before it told the spells: the record has the whole change`, async (t) => {
    const w = await start(t, change.before);
    say(w.c, change.told);
    await sleep(250);
    assert.deepEqual(sheet(await w.docOf(w.id)), want(change.after), 'stored with the global or the stage');
    w.c.close();
    await sleep(200);
    assert.deepEqual(sheet((await relog(t, w)).record), want(change.after), 'and the next page is built from it');
  });

  test(`finding 1261: ${name}: the page that goes on tells the rest, and it changes nothing`, async (t) => {
    const w = await start(t, change.before), odd = recentLogs(5000, 'state.implausible_gain').length;
    say(w.c, change.told);
    await sleep(150);
    say(w.c, change.rest);
    await sleep(250);
    assert.deepEqual(sheet(await w.docOf(w.id)), want(change.after));
    await bodyWith(w.peer, w.c.playerId, change.after.spells);
    const back = w.c.inbox.events.filter((e) => e.name === 'SelfSpells').flatMap((e) => (e.value as { add?: string[] }).add ?? []);
    assert.deepEqual(back.filter((s) => !change.after.spells.includes(s)), [], 'nothing it lost is handed back');
    assert.equal(recentLogs(5000, 'state.implausible_gain').length, odd, 'and nothing looks like a cheat');
  });

  for (const how of ['stops', 'dies'] as const) test(`finding 1261: ${name}, and the server ${how} in the middle`, async (t) => {
    const w = await start(t, change.before);
    say(w.c, change.told);
    await sleep(400);
    let dir = w.dataDir;
    if (how === 'dies') cpSync(dir, dir = tmpDataDir(), { recursive: true }); // what is on disk at this moment
    await w.stop();
    const next = await boot(t, dir), peer = await peerOf(t, next), { c, record } = await relog(t, next);
    assert.deepEqual(sheet(record), want(change.after));
    await enter(c, next, 'Lamia');
    await bodyWith(peer, c.playerId, change.after.spells);
    // The page was open all along: it tells the rest now.
    say(c, change.rest);
    await sleep(250);
    assert.deepEqual(sheet(await next.docOf(w.id)), want(change.after), 'told twice, stored once');
  });

  test(`finding 1261: ${name}, and the sim peer goes away in the middle: the next one builds the changed body`, async (t) => {
    const w = await start(t, change.before);
    say(w.c, change.told);
    await sleep(150);
    w.peer.close();
    await sleep(150);
    say(w.c, change.rest); // nobody simulates this moment
    await sleep(200);
    assert.deepEqual(sheet(await w.docOf(w.id)), want(change.after));
    const peer = await peerOf(t, w);
    await bodyWith(peer, w.c.playerId, change.after.spells);
  });
}

test('finding 1261: a change in the first seconds after a login (a replay of the closed page) waits for the next login\'s repair', async (t) => {
  const { before, told, after } = CHANGES['vampire']!;
  const w = await start(t, before);
  w.server.roster.inWorld().find((p) => p.charId === w.id)!.journalSyncAt = Date.now();
  say(w.c, told);
  await sleep(200);
  assert.deepEqual(sheet(await w.docOf(w.id)), want(before), 'this page was built without the powers: its numbers have no points in them');
  w.c.close();
  await sleep(200);
  assert.deepEqual(sheet((await relog(t, w)).record), want(after));
});

test('finding 1261: a stage told again does not bring back a spell its owner deleted', async (t) => {
  const { before, told, after } = CHANGES['corprus cured']!;
  const w = await start(t, before);
  say(w.c, told);
  await sleep(150);
  w.server.playerStore.update(w.id, (d) => { d.spells = ['fireball']; }, 'now');
  say(w.c, told);
  await sleep(150);
  assert.deepEqual((await w.docOf(w.id)).spells, ['fireball']);
  assert.notDeepEqual(after.spells, ['fireball']);
});

// ---- the werewolf: its script runs on for days and starts again with the page, so nothing has to come in one step ----
const WOLF = { race: 'dark elf', isMale: true, head: 'h', hair: 'h', class: 'warrior', name: 'Lamia' };
for (const how of ['server', 'peer'] as const) test(`finding 1261: the first change into a werewolf, and the ${how === 'server' ? 'server restarts' : 'sim peer goes away'} in the middle`, async (t) => {
  const w = await start(t, { spells: ['fireball', 'werewolf blood'], numbers: MAN });
  say(w.c, [['GlobalScriptsUpdate', { started: ['werechangescript'] }], global('PCWerewolf', 1)]); // WereCheckScript, 5 s before the change
  await sleep(300);
  let { c, peer } = w as { c: TestClient; peer: TestClient }, at: World = w;
  if (how === 'server') {
    await w.stop();
    at = await boot(t, w.dataDir);
    const back = await relog(t, at);
    c = back.c;
    assert.deepEqual([sorted(back.record.spells), back.record.globals?.['PCWerewolf'], back.record.scripts], [['fireball', 'werewolf blood'], 1, ['werechangescript']], 'the script goes on where it was');
    await enter(c, at, 'Lamia');
  } else { w.peer.close(); await sleep(150); }
  say(c, [['PlayerSpellbook', { add: ['werewolf vision'], remove: ['werewolf blood'] }], ['PlayerAppearance', { ...WOLF, isWerewolf: true }]]);
  await sleep(250);
  const doc = await at.docOf(w.id);
  assert.deepEqual([sorted(doc.spells), doc.appearance?.isWerewolf], [['fireball', 'werewolf vision'], true]);
  assert.deepEqual(sheet(doc).attributes, MAN.attributes, 'a wolf\'s own numbers are never the character\'s');
  peer = await peerOf(t, at);
  await bodyWith(peer, c.playerId, ['fireball', 'werewolf vision']);
  assert.ok(peer.inbox.events.some((e) => e.name === 'PlayerAppearance' && (e.value as { id?: number; isWerewolf?: boolean }).id === c.playerId && (e.value as { isWerewolf?: boolean }).isWerewolf === true)
    || peer.inbox.events.some((e) => JSON.stringify(e.value ?? null).includes('"isWerewolf":true')), 'and it is a wolf');
});
