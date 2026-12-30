// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2595, second part (core/unreaddeaths.ts, [persist] unreadDeaths): characters who were left without a quest's step because a death
// was struck off as read before the mend. It changes stored characters, so: only where the record proves it, once, and by a row that is opened
// again, never by a stage; "report" (the default) writes nothing. The characters here are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { unreadDeaths, unreadDeathsAtLogin, type UnreadDeathTables } from '../src/core/unreaddeaths';
import { DeathScenes } from '../src/core/deathscene';
import { WorldState } from '../src/core/worldstate';
import { ContentTable } from '../src/core/content-table';
import type { PlayerDoc } from '../src/persist/playerstore';
import { tmpDataDir } from './helpers';
import { groupWorld, settle, until, eventsOf, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';
// @ts-expect-error -- an untyped .mjs tool
import { sureDeaths as scanned } from '../tools/scan-quests.mjs';

const sureDeaths = scanned as (text: string) => [string, number][];
const K = 'c:50:1', stages = (q: string, i: number) => ({ quests: new Map([[q, new Set([i])]]), recs: ['warden'] });
const T: UnreadDeathTables = { sure: (r) => (r === 'warden' ? [['ruin', 50]] : []), stagesOf: (r) => (r === 'warden' || r === 'clerk' ? stages('ruin', 50) : undefined), finished: (q, i) => q === 'ruin' && i === 45 };
const log = (...at: [string, number][]): PlayerDoc['journalLog'] => at.map(([q, i]) => ({ q, i, d: 1, m: 1, dm: 1 }));
const scene = (more = {}) => ({ cell: 'ruin, hall', ref: K, rec: 'warden', done: true as const, ...more });
const stuck = (more: Partial<PlayerDoc> = {}): PlayerDoc => ({ journal: { Ruin: 30, other: 5 }, journalLog: log(['Ruin', 10], ['Ruin', 30]), kills: { Warden: 1 },
  facts: { 'ruin, hall': { [K]: { t: 'dead' } } }, deathScenes: [scene(), { cell: 'x', ref: 'c:7:1', rec: 'clerk', done: true }], ...more });
function login(doc: PlayerDoc, mode: 'off' | 'report' | 'apply' = 'apply'): { doc: PlayerDoc; did: string[]; logged: [string, Record<string, unknown>][] } {
  const d = structuredClone(doc), logged: [string, Record<string, unknown>][] = [];
  const did = unreadDeathsAtLogin(mode, T, 'x', d, (fn) => fn(d), (ev, f) => logged.push([ev, f])).map((r) => r.what);
  return { doc: d, did, logged };
}

test('2595: the row is opened again and nothing else is touched; a second login does nothing', () => {
  const r = login(stuck()), { deathScenes, ...rest } = r.doc, { deathScenes: _was, ...before } = stuck();
  assert.deepEqual(r.did, ['warden: ruin 50']);
  assert.deepEqual(rest, before, 'no stage, no item, no count, no fact');
  assert.deepEqual(deathScenes, [{ cell: 'ruin, hall', ref: K, rec: 'warden', again: true, had: { ruin: 30 } }, stuck().deathScenes![1]]);
  assert.deepEqual(r.logged, [['players.unread_deaths', { charId: 'x', applied: true, n: 1, repairs: [{ finding: 2595, what: 'warden: ruin 50' }] }]]);
  assert.deepEqual(login(r.doc).did, []);
  assert.deepEqual(login({ ...r.doc, deathScenes: [scene({ again: true })] }).did, [], 'nor when it was played and the stage did not come');
});

test('2595: whoever it cannot be proved for stays as they are', () => {
  for (const [why, doc] of Object.entries<PlayerDoc>({
    'it was read': stuck({ journal: { ruin: 50 }, journalLog: log(['ruin', 50]) }),
    'it was read, and the journal went back since': stuck({ journalLog: log(['Ruin', 10], ['Ruin', 50], ['Ruin', 30]) }),
    'they are past it': stuck({ journal: { ruin: 60 }, journalLog: log(['ruin', 60]) }),
    'they are not on the quest': stuck({ journal: {}, journalLog: log() }),
    'the quest is over': stuck({ journal: { ruin: 45 } }),
    'staff have set the journal': stuck({ journalEpoch: 'e' }),
    'there is no log to ask': stuck({ journalLog: undefined }),
    'the victim stands': stuck({ facts: {} }),
    'it was not their kill': stuck({ kills: {} }),
    'it is still to be played': stuck({ deathScenes: [{ cell: 'ruin, hall', ref: K, rec: 'warden' }] }),
    'the script may have had a reason': stuck({ deathScenes: [scene({ rec: 'clerk' })], kills: { clerk: 1 } }),
    'a script had placed the victim': stuck({ deathScenes: [scene({ ref: 'spawn:warden' })], facts: { 'ruin, hall': { 'spawn:warden': { t: 'dead' } } } }),
    'it was played for a count': stuck({ deathScenes: [scene({ to: ['ruin', 50] })] }),
    'nothing at all': {},
  })) {
    const r = login(doc);
    assert.deepEqual([r.did, r.logged], [[], []], why);
    assert.deepEqual(r.doc, doc, why);
  }
});

test('2595: nobody from whom the step would only take something; the captain\'s are named for staff', () => {
  const at = (rec: string, q: string, i: number, now: number): number => unreadDeaths({ sure: () => [[q, i]], stagesOf: () => stages(q, i), finished: () => false },
    stuck({ journal: { [q]: now }, journalLog: log([q, now]), kills: { [rec]: 1 }, deathScenes: [scene({ rec })] })).length;
  assert.deepEqual([10, 55, 60, 65, 70, 80, 200, 210].map((n) => at('Baro Egnatius', 'co_5', 200, n)), [1, 1, 0, 0, 0, 0, 0, 0], 'the errand still pays, or has paid');
  const captain = (now: number): { doc: PlayerDoc; seen: string[] } => {
    const doc = stuck({ journal: { co_5: now }, journalLog: log(['co_5', now]), kills: { 'Baro Egnatius': 1 }, deathScenes: [scene({ rec: 'Baro Egnatius' })] }), was = structuredClone(doc), seen: string[] = [];
    unreadDeathsAtLogin('apply', { sure: () => [['co_5', 200]], stagesOf: () => stages('co_5', 200), finished: (_q, i) => i === 70 || i === 80 }, 'x', doc, (fn) => fn(doc),
      (ev, f) => seen.push(`${ev} ${String(f['at'] ?? f['n'])}`));
    if (now >= 60) assert.deepEqual(doc, was, 'nothing written');
    return { doc, seen };
  };
  for (const n of [60, 65, 70, 80]) assert.deepEqual(captain(n).seen, [`players.unread_deaths_by_hand Baro Egnatius: co_5 ${n}`]);
  assert.deepEqual([captain(55).seen, captain(210).seen], [['players.unread_deaths 1'], []]);
  assert.deepEqual([5, 20, 50].map((n) => at('yngling half-troll', 'b6_ynglinghort', 70, n)), [1, 1, 0], 'his word is given');
  assert.deepEqual([10, 30].map((n) => [at('gaenor', 'ms_natural', 40, n), at('gaenor_b', 'ms_natural', 40, n)]), [[0, 1], [0, 1]], 'he comes back once');
});

test('2595: "report" counts them and writes nothing, "off" does nothing, and a fault never costs the login', () => {
  const r = login(stuck(), 'report');
  assert.deepEqual([r.doc, r.did.length, r.logged[0]![1]['applied'], r.logged[0]![1]['n']], [stuck(), 1, false, 1]);
  const off = login(stuck(), 'off');
  assert.deepEqual([off.doc, off.did, off.logged], [stuck(), [], []]);
  const bad: string[] = [], d = stuck();
  assert.deepEqual(unreadDeathsAtLogin('apply', { ...T, sure: () => { throw new Error('x'); } }, 'x', d, (fn) => fn(d), (ev) => bad.push(ev)), []);
  assert.deepEqual([bad, d], [['players.unread_deaths_failed'], stuck()]);
  assert.deepEqual(unreadDeaths(T, stuck()).length, 1);
});

test('2595: the scanner takes a stage for sure only where the script always writes it', () => {
  const s = (body: string) => sureDeaths(`Begin x\nshort done\n${body}\nEnd x`);
  assert.deepEqual(s('if ( OnDeath == 1 )\nJournal "Ruin" 50\nset done to 1\nendif'), [['ruin', 50]]);
  assert.deepEqual(s('if ( MenuMode == 1 )\nreturn\nendif\nIf ( onDeath == 1 ) ; it fell\nJournal, Ruin, 50\nJournal Ruin_B 1\nendif\nif ( done == 1 )\nreturn\nendif'), [['ruin', 50], ['ruin_b', 1]]);
  for (const [why, body] of Object.entries({
    'asks its journal': 'if ( OnDeath == 1 )\nif ( GetJournalIndex Ruin >= 10 )\nJournal Ruin 50\nendif\nendif',
    'only once': 'if ( done == 0 )\nif ( OnDeath == 1 )\nJournal Ruin 50\nendif\nendif',
    'may have ended before': 'if ( done == 1 )\nreturn\nendif\nif ( OnDeath == 1 )\nJournal Ruin 50\nendif',
    'may end in the block': 'if ( OnDeath == 1 )\nif ( done == 1 )\nreturn\nendif\nJournal Ruin 50\nendif',
    'the other branch': 'if ( OnDeath == 1 )\nset done to 1\nelse\nJournal Ruin 50\nendif',
    'the death was read before': 'if ( done == 1 )\nif ( OnDeath == 1 )\nset done to 2\nendif\nendif\nif ( OnDeath == 1 )\nJournal Ruin 50\nendif',
    'somebody else\'s death': 'if ( "warden"->OnDeath == 1 )\nJournal Ruin 50\nendif',
    'after the block': 'if ( OnDeath == 1 )\nset done to 1\nendif\nJournal Ruin 50',
  })) assert.deepEqual(s(body), [], why);
});

test('2595: the table: not a stage that only ends the quest badly', async () => {
  const t = await ContentTable.load(tmpDataDir()), row = (o: object) => ({ quest: 'Ruin', index: 50, source: 'script:s', ...o });
  t.setStoryKills({ Warden: [row({ sure: true }), row({ index: 40 })], clerk: [row({ sure: true, fails: true })], smith: [row({ sure: true, harm: true })] });
  assert.deepEqual([t.sureDeathStages('warden'), t.sureDeathStages('clerk'), t.sureDeathStages('smith'), t.sureDeathStages('nobody')], [[['ruin', 50]], [], [], []]);
});

const SCRIPT = 'wardenscript', REFS = { [CELL]: { 'c:50:0': { id: 'warden', stages: ['ruin:50'] } } };
const TABLES = { 'story-kills.json': { warden: [{ quest: 'ruin', index: 50, source: `script:${SCRIPT}`, sure: true }] }, 'client-local-refs.json': { [CELL]: { 'c:50:0': SCRIPT } } };
const falls = (f: Friend) => eventsOf(f.c, 'ActorDeath').filter((b: Body) => JSON.stringify(b).includes('50') && b['mute'] !== true).length;
const doc = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)!;
test('2595: on the server: unset it writes nothing; with "apply" the death is shown to them once more, their script writes the step, and never again', async (t) => {
  const was = [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS, WorldState.UNSENT_MS] as const;
  [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS, WorldState.UNSENT_MS] = [600, 200, 200, 100, 0];
  t.after(() => { [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS, WorldState.UNSENT_MS] = was; });
  let w = await groupWorld(t, {}, REFS, TABLES), a = await w.join('Avis');
  a.c.sendEvent('JournalEntry', { questId: 'ruin', index: 30 });
  await until(() => doc(w, a).journal?.['ruin'] === 30, 'on the quest');
  w.server.playerStore.update(a.charId, (d) => { d.appearance = { race: 'dark elf', isMale: true, head: 'h', hair: 'h', class: 'warrior', name: 'Avis' } as unknown as NonNullable<PlayerDoc['appearance']>; // made, or the login leaves the record alone
    ((d.facts ??= {})[CELL] ??= {})[K] = { t: 'dead' }; (d.kills ??= {})['warden'] = 1; d.deathScenes = [{ cell: CELL, ref: K, rec: 'warden', done: true }]; });
  const again = async (mode?: 'apply'): Promise<void> => {
    await w.stop();
    w = await groupWorld(t, mode ? { persist: { unreadDeaths: mode } } : {}, REFS, TABLES, w.dataDir);
    a = await w.join('Avis', true);
  };
  await again();
  await settle(1500);
  assert.deepEqual([falls(a), doc(w, a).deathScenes], [0, [{ cell: CELL, ref: K, rec: 'warden', done: true }]], 'only told');
  await again('apply');
  await until(() => falls(a) === 1, 'it falls for them once more', 6000);
  assert.equal(doc(w, a).journal?.['ruin'], 30, 'the server writes no stage');
  a.c.sendEvent('JournalEntry', { questId: 'ruin', index: 50 });
  await until(() => doc(w, a).journal?.['ruin'] === 50 && doc(w, a).deathScenes?.[0]?.done === true, 'their script does');
  assert.equal(doc(w, a).kills?.['warden'], 1, 'one kill');
  await again('apply');
  await settle(1500);
  assert.equal(falls(a), 0, 'and it is over');
});
