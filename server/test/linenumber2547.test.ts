// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2547: THE LOGIN STARTED THE LOST SCRIPT AND NOT THE NUMBER IT WAITS FOR (hole in finding 1550's mend). One line of
// dialogue writes the stage, a number and starts a script; whoever lost the script had lost the number too. Raven Rock's service never
// came, or the colony stood at 12 for good, and with either the East Empire quests ended there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as stuck from '../src/core/stuckrepair';
import type { PlayerDoc } from '../src/persist/playerstore';
import { MW } from './esmfacts';
import { frame, newWorld, parse } from './scriptplay';
// @ts-expect-error plain JS tool, no types
import * as esm from '../tools/esm-reader.mjs';

const { readRecords, sub, zstr } = esm as { readRecords(f: string): Iterable<{ type: string; subs: [string, Buffer][] }>; sub(r: unknown, n: string): Buffer | undefined; zstr(b?: Buffer): string };
const MINE = 'raven rock, mine', ALDAM = 'c:11405:2';
const T: stuck.StuckRepairTables = { stageAsked: () => undefined, stageTopics: () => undefined, phaseRefId: () => undefined, killedOnce: new Set(), respawnQuestActors: new Set(),
  phaseRefsOf: (id) => (id === 'aldam berendus' ? [{ cellKey: MINE, refKey: ALDAM }] : []) };
/** One login: what the record is after it, and what the log names as lost and not to be known. A second login does nothing more. */
function login(doc: PlayerDoc): { doc: PlayerDoc; did: number[]; open: string[] } {
  const d = structuredClone(doc);
  const once = (): [number[], string[]] => {
    const open: string[] = [];
    const did = stuck.stuckRepairAtLogin('apply', T, 'x', d, 1, (fn) => fn(d), (event, f) => { if (event === 'players.stuck_unproved') open.push(...(f['open'] as string[])); });
    return [did.map((r) => r.finding), open];
  };
  const [did, open] = once(), after = structuredClone(d);
  assert.deepEqual(once(), [[], open], 'the second login repairs nothing');
  assert.deepEqual(d, after, 'and changes nothing');
  return { doc: d, did, open };
}
const log = (q: string, ...at: number[]): PlayerDoc['journalLog'] => at.map((i) => ({ q, i, d: 1, m: 1, dm: 1 }));
const fresh = { huntsSeen: true } as const;

test('finding 2547: the service of the colony, by the stage or by what Falco was told', () => {
  for (const [at, said, is] of [[60, [], 1], [70, [], 2], [50, [20, 30], 1], [50, [20, 40], 2]] as const) {
    const r = login({ ...fresh, journal: { CO_4: at }, journalLog: log('CO_4', ...said, at) });
    assert.deepEqual([r.doc.globals, r.doc.scripts, r.did, r.open], [{ colonyservice: is }, ['colonyservtimer'], [1550, 2547], []], `CO_4 ${at} after ${said}`);
    assert.deepEqual(r.doc.journal, { CO_4: at }, 'the journal is left alone');
  }
  for (const said of [[], [30, 40]]) {
    const r = login({ ...fresh, journal: { co_4: 50 }, journalLog: log('co_4', ...said, 50) });
    assert.deepEqual([r.doc.globals, r.open], [undefined, ['co_4 50: colonyservice']], 'the record does not tell: nothing is written, the log says so');
  }
});

test('finding 2547: whom the old rule had repaired already: the script runs past the number and is begun anew', () => {
  const old = (enabled: number, globals?: Record<string, number>): PlayerDoc => ({ ...fresh, journal: { co_4: 60 }, globals, scripts: ['colonyservtimer', 'other'],
    scriptVars: { colonyservtimer: { enabled, dayspassed: 1, currentday: 9 }, other: { a: 1 } } });
  for (const [enabled, globals] of [[2, undefined], [3, undefined], [3, { ColonyService: 0 }], [3, { ColonyService: 1 }], [2, { ColonyService: 1 }]] as const) {
    const r = login(old(enabled, globals));
    assert.deepEqual([Object.values(r.doc.globals!), r.doc.scriptVars, r.doc.scripts], [[1], { other: { a: 1 } }, ['colonyservtimer', 'other']], `enabled ${enabled}, ${JSON.stringify(globals)}`);
  }
  const early = login(old(0));
  assert.deepEqual([early.doc.globals, early.doc.scriptVars!['colonyservtimer']!['dayspassed']], [{ colonyservice: 1 }, 1], 'it has not looked yet: its day counts');
});

test('finding 2547: the colony goes on to 13 where the guards were hired, and each of them is remembered', () => {
  for (const at of [60, 70]) for (const state of [undefined, 9, 12]) {
    const r = login({ ...fresh, journal: { co_11: at }, journalLog: log('CO_11', 20, 30, 50, at), globals: state === undefined ? undefined : { ColonyState: state } });
    assert.equal(Object.entries(r.doc.globals!).find(([k]) => k.toLowerCase() === 'colonystate')![1], 13);
    assert.deepEqual([r.doc.globals!['aferguard'], r.doc.globals!['gratianguard'], r.doc.globals!['garnasguard']], [1, undefined, 1], 'the two who were asked');
    assert.deepEqual([r.doc.scripts, r.open], [['colonyguards'], []]);
  }
  const old = login({ ...fresh, journal: { co_11: 60 }, scripts: ['colonyguards'], globals: { colonystate: 12, aferguard: 1 }, journalLog: log('co_11', 30, 60) });
  assert.deepEqual([old.did, old.doc.globals], [[2547], { colonystate: 13, aferguard: 1 }], 'repaired by the old rule already');
});

test('finding 2547: the suitor of the evening has been spoken to', () => {
  for (const [at, who] of [[90, 'matchmakefons'], [100, 'matchmakesunel'], [110, 'matchmakegoval']] as const) {
    for (const scripts of [undefined, ['matchmakertimer']]) {
      const r = login({ ...fresh, journal: { MS_MatchMaker: at }, scripts, globals: { [who]: 3, other: 5 } });
      assert.deepEqual([r.doc.globals, r.doc.scripts], [{ [who]: 4, other: 5 }, ['matchmakertimer']], `${at}`);
    }
  }
});

test('finding 2547: a healthy character is left alone', () => {
  const servant = (at: number, service: number, enabled: number, dayspassed = 1): PlayerDoc => ({ ...fresh, journal: { co_4: at }, journalLog: log('co_4', 30, at), globals: { colonyservice: service },
    scripts: ['colonyservtimer'], scriptVars: { colonyservtimer: { enabled, dayspassed, currentday: 4 } } });
  const guards = (state: number, more: Partial<PlayerDoc> = {}): PlayerDoc => ({ ...fresh, journal: { co_11: 60 }, journalLog: log('co_11', 20, 40, 60), scripts: ['colonyguards'], globals: { colonystate: state, gratianguard: 1 }, ...more });
  const evening = (n: number): PlayerDoc => ({ ...fresh, journal: { ms_matchmaker: 90 }, scripts: ['matchmakertimer'], globals: { matchmakefons: n } });
  for (const [why, doc] of Object.entries<PlayerDoc>({
    'the first days': servant(60, 1, 0), 'the second days': servant(60, 3, 2), 'the trader': servant(70, 2, 0), 'the trader, later': servant(70, 4, 2), 'Falco\'s side': servant(50, 1, 0),
    'the smith has come': servant(80, 3, 3), 'the trader has come': servant(90, 4, 3), 'and it is reported': servant(100, 5, 3), 'nobody chosen yet': { ...fresh, journal: { co_4: 20 } },
    'Falco was told, Carnius was not': { ...fresh, journal: { co_4: 30 }, globals: { colonyservice: 1 } },
    'the guards wait': guards(13), 'the guards have come': guards(20, { scripts: [] }), 'the colony is built': guards(30, { scripts: [] }), 'a guard is asked': { ...fresh, journal: { co_11: 40 }, globals: { colonystate: 12, gratianguard: 1 } },
    'an answer to the suitor': evening(6), 'none yet': evening(4), 'the evening is over': { ...fresh, journal: { ms_matchmaker: 118 }, globals: { matchmakefons: 7 } },
    'the site of the estate is known': { ...fresh, journal: { co_estate: 40 }, scripts: ['colonyestatetimer'], globals: { colonystate: 30 }, memberVars: { [MINE]: { [ALDAM]: { factorestate: 2 } } } },
    'the estate is being built': { ...fresh, journal: { co_estate: 40 }, scripts: ['colonyestatetimer'], globals: { colonystate: 32 } },
  })) {
    const r = login(doc);
    assert.deepEqual([r.did, r.open], [[], []], why);
    assert.deepEqual(r.doc, doc, why);
  }
});

test('finding 2547: the site of the estate cannot be known: nothing is written, the log names it', () => {
  const doc: PlayerDoc = { ...fresh, journal: { co_estate: 40 }, scripts: ['colonyestatetimer'], globals: { colonystate: 30 } };
  const r = login(doc);
  assert.deepEqual([r.doc, r.did, r.open], [doc, [], ['co_estate 40: factorestate']]);
  // This colony has gone past 13 and lost its count since: 13 would be wrong for it.
  const far: PlayerDoc = { ...fresh, journal: { co_11: 60, colony_update: 60 }, scripts: ['colonyguards'], globals: { colonystate: 0 } };
  const f = login(far);
  assert.deepEqual([f.doc, f.open], [far, ['co_11 60: colonystate']]);
});

const BM = !!MW && existsSync(join(MW, 'Bloodmoon.esm'));
test('finding 2547 on the retail files: every line that writes the stage sets the number, and the script comes to its end with it', { skip: !BM }, () => {
  const scripts = new Map<string, string>(), lines: string[] = [];
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MW!, f))) {
    if (r.type === 'SCPT') scripts.set(zstr(sub(r, 'SCHD')!.subarray(0, 32)).toLowerCase(), zstr(sub(r, 'SCTX')));
    if (r.type === 'INFO') lines.push(zstr(sub(r, 'BNAM')).toLowerCase().replace(/;.*$/gm, ''));
  }
  const by = (q: string, i: number) => lines.filter((l) => new RegExp(`^\\s*journal[\\s,]+"?${q}"?[\\s,]+${i}\\s*$`, 'm').test(l));
  const sets = (g: string, n: number, l: string) => new RegExp(`^\\s*set\\s+${g}\\s+to\\s+${n}\\s*$`, 'm').test(l);
  assert.ok(stuck.LINE_NUMBERS?.length > 0);
  for (const [q, i, g, n] of [['co_4', 30, 'colonyservice', 1], ['co_4', 40, 'colonyservice', 2], ['co_4', 60, 'colonyservice', 1], ['co_4', 70, 'colonyservice', 2], ['co_11', 60, 'colonystate', 13],
    ['co_11', 70, 'colonystate', 13], ['co_11', 30, 'aferguard', 1], ['co_11', 40, 'gratianguard', 1], ['co_11', 50, 'garnasguard', 1], ['ms_matchmaker', 90, 'matchmakefons', 4],
    ['ms_matchmaker', 100, 'matchmakesunel', 4], ['ms_matchmaker', 110, 'matchmakegoval', 4]] as const) {
    const w = by(q, i);
    assert.ok(w.length > 0 && w.every((l) => sets(g, n, l)), `${q} ${i} sets ${g} to ${n}`);
  }
  assert.ok(by('co_4', 50).length === 1 && !/set\s+colonyservice/.test(by('co_4', 50)[0]!), 'Carnius does not name it to Falco\'s side');

  /** Days go by; where does the journal stand in the end? */
  const live = (script: string, quest: string, doc: PlayerDoc, days = 12): { stage: number; world: ReturnType<typeof newWorld> } => {
    const s = parse(script, scripts.get(script)!), w = newWorld(Object.entries(doc.globals ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    for (const g of ['colonyservice', 'colonystate', 'colonyside']) if (!w.globals.has(g)) w.globals.set(g, 0);
    for (const [q, i] of Object.entries(doc.journal ?? {})) w.journal.set(q.toLowerCase(), i);
    const own = new Map(Object.entries(doc.scriptVars?.[script] ?? {}));
    for (let day = 1; day <= days; day++) { w.inputs.set('day', day); for (let i = 0; i < 6; i++) frame(s, own, w); }
    return { stage: w.journal.get(quest)!, world: w };
  };
  for (const [at, said, end] of [[60, [], 80], [70, [], 90], [50, [30], 80], [50, [40], 90]] as const) {
    const lost: PlayerDoc = { ...fresh, journal: { co_4: at }, journalLog: log('co_4', ...said, at) };
    const waiting = { ...lost, scripts: ['colonyservtimer'], scriptVars: { colonyservtimer: { enabled: 3, dayspassed: 0, currentday: 7 } } };
    assert.equal(live('colonyservtimer', 'co_4', { ...lost, scripts: ['colonyservtimer'] }).stage, at, 'without the number it runs for ever');
    for (const d of [lost, waiting]) assert.equal(live('colonyservtimer', 'co_4', login(d).doc).stage, end, `CO_4 ${at}`);
  }
  const { world } = live('colonytimer', 'colony_update', login({ ...fresh, journal: { co_1: 50, co_11: 60, colony_update: 40 }, globals: { colonystate: 12 } }).doc);
  assert.deepEqual([world.globals.get('colonystate'), world.journal.get('colony_update')], [20, 50], 'the colony goes on');
});
