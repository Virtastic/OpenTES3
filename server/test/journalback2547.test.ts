// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2547, second part (core/journalback.ts, [persist] stuckJournal): the site of the Factor's Estate is asked for again, and the
// matchmaker's evening is drawn again where the log shows whose it was. It changes stored characters, so: healthy ones stay as they are, a
// second login does nothing, "report" writes nothing, and the list for a copy of the database names the same characters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { journalBack, journalBackAtLogin } from '../src/core/journalback';
import { stuckRepairAtLogin, type StuckRepairTables } from '../src/core/stuckrepair';
import { PlayerStore, type PlayerDoc } from '../src/persist/playerstore';
import { stuckJournal } from '../tools/stuck-journal';
import { TestClient, tmpDataDir } from './helpers';
import { startServer } from '../src/server';
import { MW } from './esmfacts';
import { frame, newWorld, parse } from './scriptplay';
// @ts-expect-error plain JS tool, no types
import * as esm from '../tools/esm-reader.mjs';

const { readRecords, sub, zstr } = esm as { readRecords(f: string): Iterable<{ type: string; subs: [string, Buffer][] }>; sub(r: unknown, n: string): Buffer | undefined; zstr(b?: Buffer): string };
const T: StuckRepairTables = { stageAsked: () => undefined, stageTopics: () => undefined, phaseRefId: () => undefined, killedOnce: new Set(), respawnQuestActors: new Set(), phaseRefsOf: () => [] };
const log = (q: string, ...at: number[]): PlayerDoc['journalLog'] => at.map((i) => ({ q, i, d: 1, m: 1, dm: 1 }));
/** One login with both repairs, as the server does it; and a second, which must find nothing. */
function login(doc: PlayerDoc, mode: 'off' | 'report' | 'apply' = 'apply'): { doc: PlayerDoc; did: string[]; logged: Record<string, unknown>[] } {
  const d = structuredClone(doc), logged: Record<string, unknown>[] = [];
  const once = (): string[] => {
    stuckRepairAtLogin('apply', T, 'x', d, 1, (fn) => fn(d), () => {});
    return journalBackAtLogin(mode, 'x', d, (fn) => fn(d), (ev, f) => { if (ev === 'players.stuck_journal') logged.push(f); }).map((r) => r.what);
  };
  const did = once(), after = structuredClone(d);
  if (mode === 'apply') { assert.deepEqual(once(), [], 'the second login does nothing'); assert.deepEqual(d, after, 'and changes nothing'); }
  return { doc: d, did, logged };
}
const estate = (more: Partial<PlayerDoc> = {}): PlayerDoc => ({ huntsSeen: true, journal: { CO_Estate: 40, co_4: 100 }, journalLog: log('CO_Estate', 10, 20, 30, 40), globals: { colonystate: 30 },
  scripts: ['colonyestatetimer', 'other'], scriptVars: { colonyestatetimer: { done: 1, dayspassed: 0, currentday: 8 }, other: { a: 1 } }, ...more });
const evening = (at: number[], globals: Record<string, number>, more: Partial<PlayerDoc> = {}): PlayerDoc => ({ huntsSeen: true, journal: { MS_MatchMaker: 118 }, journalLog: log('MS_MatchMaker', 50, ...at, 118), globals, ...more });

test('2547: the estate goes back to the step where Aldam Berendus asks, with a new revision of the journal', () => {
  const r = login(estate());
  assert.equal(r.did.length, 1);
  assert.deepEqual([r.doc.journal, r.doc.scripts, r.doc.scriptVars, r.doc.globals], [{ CO_Estate: 20, co_4: 100 }, ['other'], { other: { a: 1 } }, { colonystate: 30 }]);
  assert.ok(typeof r.doc.journalEpoch === 'string' && r.doc.journalEpoch !== '', 'or the open page would keep its 40');
  assert.deepEqual(r.doc.journalLog, estate().journalLog, 'what they have read stays in the journal');
});

test('2547: the evening is drawn again for the suitor the log names', () => {
  for (const [at, who] of [[90, 'matchmakefons'], [100, 'matchmakesunel'], [110, 'matchmakegoval']] as const) {
    const r = login(evening([at], { [who]: 3, MatchMakeSwitch: 4 }));
    assert.deepEqual([r.doc.globals, r.doc.scripts, r.doc.journal, r.doc.journalEpoch], [{ [who]: 4, matchmakeswitch: 3 }, [who], { MS_MatchMaker: 118 }, undefined], who); // one spelling is left, the engine's (putDocGlobal)
    // 5 and 6 are kept: the player's own answer. The script had gone before it drew.
    assert.deepEqual(login(evening([at], { [who]: 6, matchmakeswitch: 3 })).doc.globals, { [who]: 6, matchmakeswitch: 3 });
  }
});

test('2547: healthy characters, and those of whom it cannot be known, stay as they are', () => {
  const timer = (done: number): PlayerDoc['scriptVars'] => ({ colonyestatetimer: { done, dayspassed: 1, currentday: 8 } });
  for (const [why, doc] of Object.entries<PlayerDoc>({
    'the days are still going by': estate({ scriptVars: timer(0) }), 'the script has not run yet': estate({ scriptVars: {} }),
    'the site is known, he stands in the mine': estate({ memberVars: { 'raven rock, mine': { 'c:1:2': { factorestate: 2 } } } }), 'the site is known, he stands there': estate({ memberVars: { '-25,19': { 'c:1:2': { FactorEstate: 3 } } } }),
    'it is being built': estate({ globals: { colonystate: 31 }, scriptVars: timer(2) }), 'the count is on, the timer not told': estate({ globals: { colonystate: 33 } }),
    'it stands': estate({ journal: { co_estate: 50 }, scripts: [], scriptVars: {} }), 'he follows': estate({ journal: { co_estate: 30 }, scripts: [], scriptVars: {} }), 'nothing of it': { huntsSeen: true, journal: { co_4: 10 } },
    'the evening went well': evening([90], { matchmakefons: 7, matchmakeswitch: 4 }), 'or badly': evening([100], { matchmakesunel: 8, matchmakeswitch: 4 }), 'it ends this moment': evening([90], { matchmakefons: 4, matchmakeswitch: 3 }, { scripts: ['matchmakefons'] }),
    'the log does not say whose': evening([], { matchmakefons: 3, matchmakeswitch: 4 }), 'the log has two': evening([90, 110], { matchmakefons: 3, matchmakeswitch: 4 }),
    'another\'s number': evening([90], { matchmakesunel: 3, matchmakeswitch: 4 }), 'he is dead': evening([90], { matchmakefons: 3, matchmakeswitch: 4 }, { kills: { 'Fons Beren': 1 } }),
    'she has thanked them': evening([90], { matchmakefons: 3 }, { journal: { ms_matchmaker: 120 } }),
  })) {
    const r = login(doc);
    assert.deepEqual(r.did, [], why);
    assert.deepEqual(r.doc, doc, why);
  }
});

test('2547: "report" names the character and writes nothing, "off" says nothing', () => {
  const r = login(estate(), 'report');
  assert.deepEqual([r.doc, r.did.length], [estate(), 1]);
  assert.deepEqual([r.logged.length, r.logged[0]!['applied'], r.logged[0]!['charId']], [1, false, 'x']);
  assert.deepEqual([login(estate(), 'off').doc, login(estate(), 'off').logged], [estate(), []]);
});

test('2547: on the server: unset it only tells, with "apply" the page is given the earlier step as a new journal; the list says who beforehand', async () => {
  const dataDir = tmpDataDir(), db = join(dataDir, 'players.db');
  const at = async <R>(mode: 'apply' | undefined, fn: (port: number, s: Awaited<ReturnType<typeof startServer>>) => Promise<R>): Promise<R> => {
    const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride: { limits: { harness: true }, ...(mode ? { persist: { stuckJournal: mode } } : {}) } as never });
    try { return await fn(server.port, server); } finally { await server.flush(); await server.close(); }
  };
  const seen = async (port: number): Promise<{ quests: Record<string, number>; epoch: string }> => {
    const c = await TestClient.connect(port);
    try { await c.joinExisting('Aro'); return (await c.waitEvent('JournalSync')).value as never; } finally { c.close(); }
  };
  const charId = await at(undefined, async (port, server) => {
    const c = await TestClient.connect(port);
    const { playerId } = await c.joinAsNew('Aro');
    c.close();
    return server.roster.get(playerId)!.charId;
  });
  const store = new PlayerStore(dataDir);
  await store.get(charId);
  store.update(charId, (d) => { d.appearance = { race: 'dark elf', isMale: true, head: 'h', hair: 'h', class: 'warrior', name: 'Known Name' } as unknown as NonNullable<PlayerDoc['appearance']>; Object.assign(d, estate({ journal: { co_estate: 40 } })); }, 'now');
  await store.close();
  const list = stuckJournal(db);
  assert.deepEqual([list.characters, list.unreadable, list.wouldChange.map((w) => [w.charId, w.what.length])], [1, [], [[charId, 1]]]);
  const before = await at(undefined, (port) => seen(port));
  assert.equal(before.quests['co_estate'], 40, 'only told');
  const after = await at('apply', (port) => seen(port));
  assert.equal(after.quests['co_estate'], 20);
  assert.notEqual(after.epoch, before.epoch);
  assert.deepEqual(stuckJournal(db).wouldChange, [], 'and nobody is left on the list');
  assert.equal((await at('apply', (port) => seen(port))).epoch, after.epoch, 'the second login leaves the journal alone');
});

test('2547 on the retail files: the lines ask at 20 and at the site, and the evening comes out', { skip: !MW || !existsSync(join(MW, 'Bloodmoon.esm')) }, () => {
  const scripts = new Map<string, string>(), says: { who: string; when: string; does: string }[] = [];
  for (const f of ['Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MW!, f))) {
    if (r.type === 'SCPT') scripts.set(zstr(sub(r, 'SCHD')!.subarray(0, 32)).toLowerCase(), zstr(sub(r, 'SCTX')));
    if (r.type === 'INFO') says.push({ who: zstr(sub(r, 'ONAM')).toLowerCase(), when: r.subs.filter(([k]) => k === 'SCVR').map(([, v]) => v.toString('latin1')).join(' ').toLowerCase(), does: zstr(sub(r, 'BNAM')).toLowerCase() });
  }
  const aldam = says.filter((s) => s.who === 'aldam berendus');
  assert.ok(aldam.some((s) => s.when.includes('co_estate') && s.does.includes('follow me')), 'he offers to come');
  assert.equal(aldam.filter((s) => /journal\s+"?co_estate"?\s+40/.test(s.does) && /factorestate\s+to\s+[123]/.test(s.does) && s.does.includes('startscript colonyestatetimer')).length, 3, 'one answer for each site gives all of it again');
  assert.ok(says.every((s) => !/journal\s+"?co_estate"?/.test(s.does) || !/additem|modpcfacrep|pcraiserank|moddisposition/.test(s.does)), 'nothing is paid twice');
  for (const [at, who] of [[90, 'matchmakefons'], [100, 'matchmakesunel'], [110, 'matchmakegoval']] as const) {
    const doc = login(evening([at], { [who]: 3, matchmakeswitch: 4 })).doc, w = newWorld(Object.entries(doc.globals!));
    w.journal.set('ms_matchmaker', 118);
    w.inputs.set('random 100', 90); // a good draw (a bad one leaves Fons and Goval where they are: the game's own script loses the 8)
    const s = parse(who, scripts.get(who)!), own = new Map<string, number>();
    for (let i = 0; i < 4; i++) frame(s, own, w);
    assert.equal(w.globals.get(who), 7, who);
    assert.equal(w.globals.get('matchmakeswitch'), 4);
  }
});
