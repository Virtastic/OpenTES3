// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2263: A QUEST PERSON DIED AND NO PLAYER HAD FOUGHT THEM: dead for good for everybody in sight, also for whoever
// still had to talk to them. The real server with the retail tables; the people, their lines and the orders to kill them are the game's own.
//   OMW_MWDATA=<Data Files> ../ci/capped.sh 4 -- node --import tsx --test test/unfought2263.test.ts
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './tmpdirs';
import { fresh, type Tools } from './hostile';
import { KillEffects } from '../src/core/killeffects';
import type { Player } from '../src/core/players';
import { HostileWorld, Soul, fence, nap } from './hostileworld';

const MW = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const skip = MW ? false : 'no retail ESMs under play/mwdata';
type J = Record<string, unknown>;
type Ref = { cell: string; key: string; index: number; file: number };
let world: HostileWorld, timer: NodeJS.Timeout, answered = 0, deaths = 0, names = 0;
const rows: Record<string, [string, number, number][]> = {};
const evs = (c: { inbox: { events: { name: string; value: unknown }[] } }, name: string): J[] => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as J);
const until = async (f: () => boolean, what: string, ms = 20_000): Promise<void> => { for (let left = ms; !f(); left -= 20) { assert.ok(left > 0, what); await nap(20); } };

before(async () => {
  if (!MW) return;
  const tables = tmpDir('unfought-tables-');
  const done = spawnSync('bash', [fileURLToPath(new URL('../tools/build-tables.sh', import.meta.url)), MW, tables], { encoding: 'utf8', maxBuffer: 64 << 20 });
  assert.equal(done.status, 0, done.stderr.slice(0, 500));
  const tool = async <T>(name: string): Promise<T> => await import(`../tools/${name}.mjs` as string) as T;
  const { loadDialogue, answer } = await tool<{ loadDialogue: (files: string[]) => Tools['db']; answer: Tools['answer'] }>('dialogue-filter');
  const files = (await tool<{ defaultContentList: (dir: string) => string[] }>('content-args')).defaultContentList(MW);
  for (const [k, v] of Object.entries(JSON.parse(readFileSync(join(tables, 'story-talk.json'), 'utf8')) as typeof rows)) rows[k.toLowerCase()] = v;
  world = new HostileWorld({ db: loadDialogue(files), answer }, tables, { sharing: { scriptClasses: true } });
  await world.start();
  timer = setInterval(() => { // the simulator stands up whom it is told to, and says so
    const asks = evs(world.peer, 'ActorRevive');
    for (answered = Math.min(answered, asks.length); answered < asks.length; answered++) {
      const a = asks[answered]!, epoch = epochOf(a['cellKey'] as string);
      if (epoch !== undefined) world.peer.sendEvent('ActorRevive', { ref: (a['ref'] ?? { __refnum: a['__refnum'] }) as never, cellKey: a['cellKey'] as string, epoch });
    }
  }, 50);
});
after(async () => { clearInterval(timer); await world?.stop(); });

const epochOf = (cell: string): number | undefined => [...evs(world.peer, 'ActorAuthorityGrant')].reverse().find((e) => e['cellKey'] === cell)?.['epoch'] as number | undefined;
async function peerIn(cell: string): Promise<void> {
  const m = /^(-?\d+),(-?\d+)$/.exec(cell);
  world.peer.sendCellChange(cell, m ? Number(m[1]) * 8192 + 4096 : 0, m ? Number(m[2]) * 8192 + 4096 : 0, 0);
  await until(() => world.server.world.holderOf(cell) === world.peer.playerId, `the simulator holds ${cell}`);
  world.server.world.peerHolds = (ck) => ck === cell; // a live simulator does (its anchors are not modelled here)
  await fence(world.peer);
}
/** Somebody at these stages, beside `r`. */
async function at(r: Ref, journal: Record<string, number>): Promise<Soul> {
  const u = new Soul(world, `Soul${String.fromCharCode(65 + Math.floor(names / 26), 65 + names++ % 26)}`), b = fresh();
  for (const [q, i] of Object.entries(journal)) b.journal.set(q, i);
  await u.create(r.cell); u.become(b, r.cell); await fence(u.c); u.awake();
  return u;
}
const party = (a: Soul, b: Soul): void => { const s = world.server.social; assert.equal(s.partyInvite(a.me, b.me.accountKey), 'ok'); assert.equal(s.partyAccept(b.me, a.me.accountKey), 'ok'); };
/** Dead, and no player's blow, order or fight in it: the simulator names itself. */
async function dies(r: Ref, id: string, contents: { id: string; n: number }[] = []): Promise<void> {
  await nap(400); // it stands before it falls
  const ref = { __refnum: { index: r.index, contentFile: r.file } }, epoch = epochOf(r.cell)!;
  world.peer.sendEvent('ActorDeath', { ref, cellKey: r.cell, epoch, deathNo: ++deaths, killedRecordId: id, killerPlayerId: world.peer.playerId! });
  await until(() => lies(r), `${id} fell`);
  world.peer.sendEvent('ContainerOpen', { ref, cellKey: r.cell, contents });
  await fence(world.peer); await nap(100);
}
const doc = (u: Soul) => world.server.playerStore.getCached(u.charId);
const own = (u: Soul, r: Ref): string | undefined => doc(u)?.facts?.[r.cell]?.[r.key]?.t;
const kills = (u: Soul, id: string): number => doc(u)?.kills?.[id] ?? 0;
const lies = (r: Ref): boolean => (world.server.world as unknown as { cells: { getCached(c: string): { actorDeaths?: J } | undefined } }).cells.getCached(r.cell)?.actorDeaths?.[r.key] !== undefined;
const stands = (u: Soul, r: Ref): boolean => !lies(r) && world.server.world.refPresentFor(u.me, r.cell, r.key);
/** Every quest this person has a word in is over: no story with them. */
const past = (id: string): Record<string, number> => Object.fromEntries(rows[id]!.map(([q]) => [q, 1000]));

const CAIUS = 'caius cosades', AWAY = 'balmora, guild of mages';
for (const leads of ['the one with the quest', 'the friend'] as const) test(`finding 2263: somebody nobody may fight for the quest's sake dies by a creature: they live on for whoever has still to talk to them (${leads} leads)`, { skip }, async () => {
  const r = world.refOf(CAIUS)!;
  await peerIn(r.cell);
  const quest = await at(r, { ...past(CAIUS), a1_4_muzgobinformant: 20 }), friend = await at(r, past(CAIUS)), stranger = await at(r, past(CAIUS)), begins = await at(r, {});
  if (leads === 'the friend') party(friend, quest); else party(quest, friend);
  await nap(2500); // the party stands in the leader's world
  await dies(r, CAIUS);
  assert.deepEqual([quest, friend, stranger, begins].map((u) => own(u, r)), [undefined, 'dead', 'dead', undefined], 'no story with him: dead for good, as before');
  assert.deepEqual([quest, friend, stranger, begins].map((u) => kills(u, CAIUS)), [0, 1, 1, 0]);
  // Down for the usual two hours, whatever killed him may be there still; and the server may start again in between.
  await nap(6000);
  assert.equal(lies(r), true, 'he does not stand up at once');
  for (const u of [quest, friend, stranger, begins]) await u.allAcked();
  await world.restart(); answered = 0;
  for (const u of [quest, friend, stranger, begins]) { await u.back(false); u.go(r.cell); await fence(u.c); }
  await peerIn(r.cell);
  await nap(5000);
  assert.equal(lies(r), true, 'nor because of a restart');
  world.server.api.world.advanceTime(2.1);
  if (leads === 'the friend') { world.server.social.partyLeave(quest.me.accountKey); await nap(2500); } // before, they see the leader's world
  await until(() => stands(quest, r), 'he is there for the talk');
  assert.deepEqual([own(friend, r), own(stranger, r), stands(stranger, r)], ['dead', 'dead', false]);
  // Whoever has not begun with him saw the body all the time and is not startled by him (1470): he is there when they come again.
  begins.go(AWAY); await until(() => own(begins, r) === undefined, 'nothing stays with them');
  // The creature is there still.
  await dies(r, CAIUS);
  await nap(6000);
  assert.equal(lies(r), true, 'and not again and again');
  assert.deepEqual([own(quest, r), kills(quest, CAIUS), kills(stranger, CAIUS)], [undefined, 0, 1], 'the second death is nobody\'s new kill');
  world.server.api.world.advanceTime(2.1);
  await until(() => stands(quest, r), 'and there again');
  for (const u of [quest, friend, stranger, begins]) u.c.close();
});

const SJORING = 'sjoring hard-heart';
test('finding 2263: whose quest asks for this death has it, whoever dealt it, also when another quest of theirs still needs the dead', { skip }, async () => {
  const r = world.refOf(SJORING)!;
  await peerIn(r.cell);
  const order = await at(r, { ...past(SJORING), tg_killhardheart: 10 }), needs = await at(r, { fg_killbosses: 10 }), both = await at(r, { fg_killbosses: 10, tg_killhardheart: 10 }), none = await at(r, past(SJORING));
  party(needs, order);
  await dies(r, SJORING);
  assert.deepEqual([order, needs, both, none].map((u) => own(u, r)), ['dead', undefined, 'dead', 'dead']);
  assert.deepEqual([order, needs, both, none].map((u) => kills(u, SJORING)), [1, 0, 1, 1], 'the giver counts the dead man');
  world.server.api.world.advanceTime(2.1);
  await until(() => stands(needs, r), 'he stands for the one whose quest goes on with him');
  await nap(5000);
  assert.deepEqual([order, both, none].map((u) => own(u, r)), ['dead', 'dead', 'dead']);
  assert.deepEqual([both, none].map((u) => stands(u, r)), [false, false], 'and for nobody else (the friend looks at their leader\'s world)');
  for (const u of [order, needs, both, none]) u.c.close();
});

const BUGROL = 'bugrol gro-bagul', NOTE = 'bk_notefrombugrol';
test('finding 2263: no second set of his quest things: who keeps him alive finds none on a body nobody made and is given none for it, and has them once for their own kill', { skip }, async () => {
  const r = world.refOf(BUGROL)!;
  await peerIn(r.cell);
  const quest = await at(r, { mv_bugrol: 10 }), none = await at(r, past(BUGROL));
  const notes = (u: Soul): number => evs(u.c, 'AdminGive').filter((e) => String(e['recordId']).toLowerCase() === NOTE).reduce((n, e) => n + (e['count'] as number), 0);
  const ref = { __refnum: { index: r.index, contentFile: r.file } }, epoch = epochOf(r.cell)!;
  let op = 0;
  const take = async (u: Soul, itemId: string): Promise<boolean> => {
    const opId = ++op;
    u.c.sendEvent('ContainerOpen', { ref, cellKey: r.cell });
    u.c.sendEvent('ContainerOpRequest', { ref, cellKey: r.cell, opId, op: 'take', itemId, n: 1 });
    return ((await u.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean }).ok;
  };
  for (const body of [1, 2, 3]) {
    await dies(r, BUGROL, [{ id: NOTE, n: 1 }, { id: 'iron dagger', n: 1 }]);
    if (body === 2) await nap(4000);
    assert.equal(own(quest, r), undefined);
    assert.deepEqual([await take(quest, NOTE), await take(quest, 'iron dagger')], [false, true], `body ${body}: his own gear, as on anybody who comes again, and not the note`);
    assert.equal(notes(quest), 0);
    world.server.api.world.advanceTime(2.1);
    await until(() => stands(quest, r), 'he stands for the quest');
  }
  world.peer.sendEvent('ActorForkRequest', { cellKey: r.cell, epoch, ref, recordId: BUGROL, playerId: quest.id, hp: { c: 50, b: 100 } });
  await until(() => own(quest, r) === 'forked', 'their own fight');
  world.peer.sendEvent('ActorDeath', { ref, cellKey: r.cell, epoch, deathNo: ++deaths, killedRecordId: BUGROL, killerPlayerId: quest.id, hitters: [quest.id], vphase: world.server.phases.keyOf(quest.charId, r.cell) });
  await until(() => kills(quest, BUGROL) === 1, 'their own kill counts');
  world.server.api.world.advanceTime(3);
  await nap(6000);
  assert.deepEqual([own(quest, r), own(none, r)], ['dead', 'dead'], 'and is for good');
  assert.equal(notes(quest), 1, 'and the note is theirs, once');
  assert.ok(notes(none) <= 1);
  for (const u of [quest, none]) u.c.close();
});

test('finding 2263: a knockout is nobody\'s death, and a private copy\'s death is everybody\'s who fought beside it, as before; nor is anything changed with the check off', () => {
  let mode: 'observe' | 'off' = 'observe';
  const k = new KillEffects({ mode: () => mode, isKillStage: () => false, isKillGlobal: () => false, sharesKill: () => false, keepsForStory: () => true });
  const p = { id: 1, charId: 'c1', name: 'P', cellKey: '0,0' } as Player, kill = { recordId: 'giver', cellKey: '0,0' };
  const own = (more: { all?: true; hitters?: number[] } = {}): boolean => k.deathOwners({ ...kill, ...more }, [p]).owners.length === 1;
  assert.deepEqual([own(), own({ all: true }), own({ hitters: [1] }), own({ hitters: [2] })], [false, true, true, false]);
  mode = 'off';
  assert.equal(own(), true);
});
