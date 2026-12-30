// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2198 (OT3-1063 finding 942): CHARACTERS STUCK BY DEFECTS THAT ARE FIXED NOW. The fixes stop new cases; these
// repair the stored ones, each only where the record itself proves it. Every rule here has a stuck character and healthy ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { recentLogs } from '../src/log';
import type { PlayerDoc } from '../src/persist/playerstore';
import { PlayerStore } from '../src/persist/playerstore';
import { COURT, CORPRUS_IMMUNITIES, LINE_FIGHTS, NAVIL, RITUALS, SCRIPT_SPEAKER, SLAVE_SALES, UNDERGROUND, VAMPIRE_CLANS, VAMPIRE_COMMON, VAMPIRE_POINTS, WOMANS_ERRAND, repairStuck, stuckRepairAtLogin, type StuckRepairTables } from '../src/core/stuckrepair';
// @ts-expect-error plain JS tool, no types
import { newState, collect, finish } from '../tools/quest-items.mjs';
// @ts-expect-error plain JS tool, no types
import * as esm from '../tools/esm-reader.mjs';
import { TestClient, tmpDataDir } from './helpers';

const { readRecords, sub, zstr } = esm as { readRecords(f: string): Iterable<{ type: string; subs: [string, Buffer][] }>; sub(r: unknown, n: string): Buffer | undefined; zstr(b?: Buffer): string };
const SAVILE = 'c:175647:1', CIRALINDE = 'c:177000:1', DREMORA = 'c:5000:1', HELSETH = 'c:5002:2';
const T: StuckRepairTables = {
  stageAsked: (q, i) => (({ 'ms_x:20': ['the errand'], 'ms_x:30': ['the errand', 'the delivery'] }) as Record<string, string[]>)[`${q}:${i}`],
  stageTopics: (q, i) => (({ 'ms_x:20': ['the delivery', 'the errand'], 'ms_x:30': ['the delivery', 'the errand'], 'ms_x:40': ['a greeting'] }) as Record<string, string[]>)[`${q}:${i}`],
  phaseRefId: (_c, r) => (r === DREMORA ? 'dremora_ttmg' : r === 'c:5001:1' ? 'fjol' : undefined),
  phaseRefsOf: (id) => (({ ...Object.fromEntries(COURT.map((who, i) => [who, [{ cellKey: 'throne', refKey: `c:${5001 + i}:2` }]])), 'savile imayn': [{ cellKey: '15,5', refKey: SAVILE }], ciralinde: [{ cellKey: UNDERGROUND, refKey: CIRALINDE }] }) as Record<string, { cellKey: string; refKey: string }[]>)[id] ?? [],
  killedOnce: new Set(['fjol']), respawnQuestActors: new Set(['dremora_ttmg']),
};
const NOW = 1000;
/** The findings repaired, and the record after it. */
const run = (doc: PlayerDoc): [number[], PlayerDoc] => { const d = structuredClone(doc); return [repairStuck(T, d, NOW).map((r) => r.finding), d]; };
const healthy = (why: string, doc: PlayerDoc) => { const [f, d] = run(doc); assert.deepEqual(f, [], why); assert.deepEqual(d, doc, `${why}: nothing written`); };
/** A second login has nothing to do. */
const once = (doc: PlayerDoc) => healthy('repaired already', doc);

test('finding 469: a script that runs without the NPC it was started on gets that NPC back', () => {
  const [f, d] = run({ scripts: ['helsmovescript', 'other'], scriptTargets: { other: 'x' } });
  assert.deepEqual(f, [469]);
  assert.deepEqual(d.scriptTargets, { helsmovescript: 'king hlaalu helseth', other: 'x' });
  once(d);
  healthy('its NPC is known', { scripts: ['helsmovescript'], scriptTargets: { helsmovescript: 'king hlaalu helseth' } });
  healthy('a script that needs none', { scripts: ['colonytimer'] });
});

test('finding 2464: sent on by his own script, and the walk was thrown away: the script gives the order again', () => {
  const REF = 'c:21610:2', HOME = 'the office';
  for (const w of [ // as s2237 saw them stand there on 65b8c54f: approach 3, rigmormove 1
    { npc: 'urvel dulni', quest: 'TR_ShrineDead', stage: 50, cell: 'old mournhold: temple shrine', local: 'approach', waits: [3, 4], again: 2 },
    { npc: 'rigmor halfhand', quest: 'BM_Trial', stage: 105, cell: '-20,25', local: 'rigmorMove', waits: [1], again: 0 },
    // The door of the Great Hall opens into this cell, 46 units from the other: let go right there he was not found.
    { npc: 'rigmor halfhand', quest: 'BM_Trial', stage: 105, cell: '-20,26', local: 'rigmorMove', waits: [1], again: 0 }]) {
    const tab: StuckRepairTables = { ...T, phaseRefsOf: (id) => (id === w.npc ? [{ cellKey: HOME, refKey: REF }] : T.phaseRefsOf(id)) };
    const fix = (doc: PlayerDoc): [number[], PlayerDoc] => { const d = structuredClone(doc); return [repairStuck(tab, d, NOW).map((r) => r.finding), d]; };
    const at = (n: number, more: PlayerDoc = {}): PlayerDoc => ({ journal: { [w.quest]: w.stage }, memberVars: { [w.cell]: { [REF]: { [w.local]: n, timer: 7 } } },
      facts: { [HOME]: { [REF]: { t: 'moved', cell: w.cell, pos: [1, 2, 3], rot: [0, 0, 0] } } }, ...more } as PlayerDoc);
    const fine = (why: string, doc: PlayerDoc) => { const [g, e] = fix(doc); assert.deepEqual(g, [], `${w.npc}: ${why}`); assert.deepEqual(e, doc, `${w.npc}: ${why}`); };
    for (const n of w.waits) {
      const [f, d] = fix(at(n));
      assert.deepEqual([f, d], [[2464], at(w.again)], `${w.npc}: only that number`);
      fine('repaired already', d);
    }
    const n = w.waits[0]!;
    fine('his walk is on record (finding 1476)', at(n, { walkOrders: { [REF]: { cell: w.cell, args: { package: 'travel', x: 1, y: 2, z: 3 } } } }));
    fine('another stage', at(n, { journal: { [w.quest]: w.stage - 5 } }));
    fine('the script gives the order itself', at(w.again));
    fine('he is at home', at(n, { facts: {} }));
    fine('he was taken elsewhere', at(n, { facts: { [HOME]: { [REF]: { t: 'moved', cell: '1,1', pos: [1, 2, 3], rot: [0, 0, 0] } } } } as PlayerDoc));
    fine('he is dead for them', at(n, { facts: { [HOME]: { [REF]: { t: 'dead' } } } }));
    fine('nothing is known of his script', at(n, { memberVars: {} }));
  }
});

test('finding 1478: the bet is placed, and the robots\' fight was lost: they begin it again', () => {
  const at = (s: string) => (({ ignatiusscript: 'c:1:2', battlebot1script: 'c:2:2', battlebot2script: 'c:3:2' }) as Record<string, string>)[s];
  const tab: StuckRepairTables = { ...T, scriptPlace: (s) => (at(s) ? { cellKey: 'house', refKey: at(s)! } : undefined) };
  const fix = (doc: PlayerDoc): [number[], PlayerDoc] => { const d = structuredClone(doc); return [repairStuck(tab, d, NOW).map((r) => r.finding), d]; };
  const lost = (host = {}, bots = {}, more: PlayerDoc = {}): PlayerDoc => ({ journal: { MS_BattleBots1: 20 }, ...more,
    memberVars: { house: { 'c:1:2': { FightStart: 1, PCBotBet: 250, ...host }, 'c:2:2': { fight: 1, ...bots }, 'c:3:2': { fight: 1, ...bots } } } });
  const [f, d] = fix(lost());
  assert.deepEqual([f, d.memberVars!.house], [[1478], { 'c:1:2': { FightStart: 1, PCBotBet: 250 }, 'c:2:2': { fight: 0 }, 'c:3:2': { fight: 0 } }], 'the bet stands');
  const fine = (why: string, doc: PlayerDoc) => { const [g, e] = fix(doc); assert.deepEqual(g, [], why); assert.deepEqual(e, doc, why); };
  fine('repaired already', d);
  fine('no bet yet', lost({ FightStart: 0 }));
  fine('the result is known', lost({ BotDead: 2 }));
  fine('not begun: their scripts will', lost({}, { fight: 0 }));
  fine('the fight is on record', lost({}, {}, { calledOut: { 'c:2:2': { cell: 'house', script: 'battlebot1script', stages: {}, foe: 'centurion_steam_bbot2' } } }));
  fine('a robot fell', lost({}, {}, { kills: { centurion_steam_bbot2: 1 } }));
  fine('a robot is dead for them', lost({}, {}, { facts: { house: { 'c:3:2': { t: 'dead' } } } } as never));
  fine('paid out', lost({}, {}, { journal: { MS_BattleBots1: 80 } }));
});

test('finding 2545: a line had set him on the player before anybody kept such a fight: he fights on', () => {
  const refs: Record<string, { cellKey: string; refKey: string; home?: string }[]> = { 'carnius magius': [{ cellKey: '-27,21', refKey: 'c:9:2', home: 'the shrine' }, { cellKey: 'the shrine', refKey: 'c:9:2' }],
    toralf: [{ cellKey: '-20,17', refKey: 'c:10:2' }], hairan: [{ cellKey: '13,-1', refKey: 'c:11:0' }] };
  const tab: StuckRepairTables = { ...T, phaseRefsOf: (id) => refs[id] ?? [] };
  const fix = (doc: PlayerDoc): [number[], PlayerDoc] => { const d = structuredClone(doc); return [repairStuck(tab, d, NOW).map((r) => r.finding), d]; };
  const [f, d] = fix({ journal: { CO_13: 40 } });
  assert.deepEqual([f, d.calledOut], [[2545], { 'c:9:2': { cell: 'the shrine', script: '@dialogue:carnius magius', stages: { co_13: 40 } } }]);
  assert.deepEqual(Object.keys(fix({ journal: { CO_13a: 30 } })[1].calledOut!), ['c:10:2']);
  const fine = (why: string, doc: PlayerDoc) => { const [g, e] = fix(doc); assert.deepEqual(g, [], why); assert.deepEqual(e, doc, why); };
  fine('repaired already', d);
  fine('the line is still to come', { journal: { CO_13: 30 } });
  fine('over', { journal: { CO_13: 60 } });
  fine('he fell: one of six at that stage', { journal: { CO_13a: 30 }, kills: { toralf: 1 } });
  fine('he is dead for them', { journal: { CO_13: 40 }, facts: { 'the shrine': { 'c:9:2': { t: 'dead' } } } } as never);
  fine('Tinti writes the same stage, with no fight', { journal: { MV_InnocentAshlanders: 75 } });
});

test('finding 1477: the court was on its way to the walls when a restart took the walk: Karrod\'s script sends them again', () => {
  const vars = { initialized: 1, moveOnce: 1, moveCounter: 2, tienMove: -1, helsMove: -1, evoMove: 0 };
  const at = (more: PlayerDoc): PlayerDoc => ({ journal: { TR_Champion: 70 }, globals: { KarrodFightStart: 3 }, scripts: ['KarrodMovement'],
    scriptTargets: { KarrodMovement: 'king hlaalu helseth' }, scriptVars: { KarrodMovement: { ...vars } }, ...more });
  const [f, d] = run(at({}));
  assert.deepEqual([f, d.scriptVars], [[1477], { KarrodMovement: { ...vars, moveOnce: 0 } }], 'who had arrived is not counted again');
  once(d);
  const walk = { cell: 'throne', args: { package: 'travel', x: 1, y: 2, z: 3 } };
  healthy('their walk is on record (finding 1476)', at({ walkOrders: { [HELSETH]: walk } }));
  assert.deepEqual(run(at({ walkOrders: { 'c:1:1': walk } }))[0], [1477], 'somebody else\'s walk');
  healthy('not sent yet', at({ scriptVars: { KarrodMovement: { ...vars, moveOnce: 0 } } }));
  healthy('all six are there: it goes on by itself', at({ scriptVars: { KarrodMovement: { ...vars, moveCounter: 6 } } }));
  healthy('the duel is over', at({ journal: { TR_Champion: 80 } }));
  const sick = at({}), less: StuckRepairTables = { ...T, phaseRefsOf: (id) => (id === 'evo othreloth' ? [] : T.phaseRefsOf(id)) };
  assert.deepEqual(repairStuck(less, sick, NOW), [], 'the tables do not know them all: nobody can tell whether a walk is on record');
});

test('finding 466: a timer the stage always starts, and that is not running, is started', () => {
  const [f, d] = run({ journal: { co_1: 50 }, scripts: ['other'] });
  assert.deepEqual([f, d.scripts], [[466], ['other', 'colonytimer']]);
  once(d);
  assert.deepEqual(run({ journal: { CO_1: 310 } })[1].scripts, ['colonytimer'], 'expelled: the line starts it too');
  assert.deepEqual(run({ journal: { ms_matchmaker: 100 } })[1].scripts, ['matchmakertimer']);
  assert.deepEqual(run({ journal: { ms_warlords_a: 30 } })[1].scripts, ['warlord_ascript']);
  healthy('it runs', { journal: { co_1: 50 }, scripts: ['colonytimer'] });
  healthy('not there yet', { journal: { co_1: 40, ms_matchmaker: 80, ms_warlords_a: 20 } });
  healthy('the timer has done its work and stopped', { journal: { ms_matchmaker: 118 } });
  healthy('past it', { journal: { ms_matchmaker: 150, ms_warlords_a: 35 } });
});

test('finding 467: the champion a credited friend could never fight: his script is started on the King', () => {
  const [f, d] = run({ journal: { tr_champion: 20 }, globals: { KarrodFightStart: 0 } });
  assert.deepEqual([f, d.scripts, d.scriptTargets], [[467], ['karrodmovement'], { karrodmovement: 'king hlaalu helseth' }]);
  once(d);
  healthy('the script has moved him already', { journal: { tr_champion: 20 }, globals: { karrodfightstart: 1 } });
  healthy('it runs', { journal: { tr_champion: 20 }, scripts: ['karrodmovement'], scriptTargets: { karrodmovement: 'king hlaalu helseth' } });
  healthy('the duel is on or over', { journal: { tr_champion: 70 } });
});

test('finding 465: the Skaal stones count as many as the rituals that are done', () => {
  const six = { bm_water: 100, bm_earth: 100, bm_trees: 100, bm_beasts: 100, bm_sun: 100, bm_wind: 100 };
  const [f, d] = run({ journal: { ...six, bm_stones: 70 }, globals: { Stones: 4 } });
  assert.deepEqual([f, d.globals], [[465], { stones: 6 }], 'the next stone they stand by ends the ritual');
  once(d);
  assert.deepEqual(run({ journal: { bm_water: 100, bm_earth: 100, bm_sun: 40, bm_stones: 62 } })[1].globals, { stones: 2 }, 'no count at all');
  healthy('the count is right', { journal: { bm_water: 100, bm_earth: 70, bm_stones: 60 }, globals: { stones: 1 } });
  healthy('counted out: the stone set it to -1', { journal: { ...six, bm_stones: 80 }, globals: { stones: -1 } });
  healthy('its last stage is written, the journal is a step behind', { journal: { ...six, bm_stones: 70 }, globals: { stones: -1 } });
  healthy('not begun', { journal: { bm_stones: 50 } });
});

test('finding 2694: the Good Beast is dead, and the six stones can still be filled', () => {
  const five = { bm_water: 100, bm_earth: 100, bm_trees: 100, bm_sun: 100, bm_wind: 100 };
  const [f, d] = run({ journal: { ...five, bm_beasts: 105, bm_stones: 70 }, globals: { stones: 5 } });
  assert.deepEqual([f, d.globals], [[465], { stones: 6 }], 'the next stone they stand by writes 80');
  once(d);
  assert.deepEqual(run({ journal: { bm_beasts: 105, bm_stones: 50 } })[1].globals, { stones: 1 }, 'the bear first, the other five to come');
  healthy('the bear still walks to the stone', { journal: { ...five, bm_beasts: 50, bm_stones: 70 }, globals: { stones: 5 } });
});

test('2124: a stone whose ritual was begun for a friend remembers that it spoke', () => {
  const T2 = { ...T, scriptPlace: (s: string) => (s === 'stonebeastsscript' ? { cellKey: '-20,24', refKey: 'c:10509:2' } : undefined) };
  const at = (journal: Record<string, number>, vars?: Record<string, number>) => {
    const d: PlayerDoc = { journal, globals: { stones: 1 }, ...(vars ? { memberVars: { '-20,24': { 'c:10509:2': vars } } } : {}) };
    const found = repairStuck(T2, d, 0).map((r) => r.finding);
    assert.deepEqual(repairStuck(T2, d, 0), [], 'once');
    return [found, d.memberVars?.['-20,24']?.['c:10509:2']];
  };
  assert.deepEqual(at({ BM_Beasts: 50 }), [[2124], { doonce: 1 }]);
  assert.deepEqual(at({ bm_beasts: 10 }, { doOnce: 0, play: 1 }), [[2124], { doOnce: 1, play: 1 }]);
  assert.deepEqual(at({ bm_beasts: 50 }, { doOnce: 1 }), [[], { doOnce: 1 }]);
  assert.deepEqual(at({ bm_beasts: 100 }), [[], undefined], 'over');
  assert.deepEqual(at({ bm_stones: 50 }), [[], undefined], 'not begun');
});

test('2210: the wolf door that let a friend in knows whoever was credited with the answer', () => {
  const at = (journal: Record<string, number>, vars?: Record<string, number>) => {
    const d: PlayerDoc = { journal, ...(vars ? { memberVars: { '-24,25': { 'c:19769:2': vars } } } : {}) };
    const T2 = { ...T, scriptPlace: (s: string) => (s === 'wolfdoorscript' ? { cellKey: '-24,25', refKey: 'c:19769:2' } : undefined) };
    const found = repairStuck(T2, d, 0).map((r) => r.finding);
    assert.deepEqual(repairStuck(T2, d, 0), [], 'once');
    return [found, d.memberVars?.['-24,25']?.['c:19769:2']];
  };
  assert.deepEqual(at({ BM_Airship_a: 20 }), [[2210], { controlvar: 2 }]);
  assert.deepEqual(at({ bm_airship_a: 20 }, { controlvar: 1 }), [[2210], { controlvar: 2 }], 'they had asked it already');
  assert.deepEqual(at({ bm_airship_a: 20 }, { controlvar: 2 }), [[], { controlvar: 2 }]);
  assert.deepEqual(at({ bm_airship_a: 10 }, { controlvar: -1 }), [[], { controlvar: -1 }], 'a wrong answer is a wrong answer');
  assert.deepEqual(at({}), [[], undefined]);
});

test('finding 640: a slave who was paid for is the buyer\'s again', () => {
  const sold = { '15,5': { [SAVILE]: { ciralindebought: 1 } } };
  const [f, d] = run({ memberVars: sold });
  assert.deepEqual([f, d.memberVars?.[UNDERGROUND]], [[640], { [CIRALINDE]: { slavestatus: 2 } }]);
  once(d);
  assert.deepEqual(run({ memberVars: { ...sold, [UNDERGROUND]: { [CIRALINDE]: { slaveStatus: 0, nolore: 1 } } } })[1].memberVars?.[UNDERGROUND],
    { [CIRALINDE]: { slaveStatus: 2, nolore: 1 } }, 'under the name it has');
  healthy('bought and following', { memberVars: { ...sold, [UNDERGROUND]: { [CIRALINDE]: { slaveStatus: 2 } } } });
  healthy('bought and freed', { memberVars: { ...sold, [UNDERGROUND]: { [CIRALINDE]: { slaveStatus: 3 } } } });
  healthy('never bought', { memberVars: { '15,5': { [SAVILE]: { ciralindebought: 0 } } } });
  healthy('dead since', { memberVars: sold, facts: { [UNDERGROUND]: { [CIRALINDE]: { t: 'dead' } } } });
});

test('finding 1922: a slave who has walked away with the buyer, or was freed on the way, is not made a slave again', () => {
  const sold = { '15,5': { [SAVILE]: { ciralindebought: 1 } } };
  for (const v of [2, 3]) healthy(`status ${v}, kept where the slave stands`, { memberVars: { ...sold, '17,4': { [CIRALINDE]: { slaveStatus: v } } } });
  assert.deepEqual(run({ memberVars: { ...sold, '17,4': { [CIRALINDE]: { slaveStatus: 0 } } } })[0], [640], 'and one whose sale was lost still is');
});

test('finding 642: somebody who exists once died once', () => {
  const [f, d] = run({ kills: { Fjol: 2, mudcrab: 9 } });
  assert.deepEqual([f, d.kills], [[642], { Fjol: 1, mudcrab: 9 }]);
  once(d);
  healthy('one is right, and others can die often', { kills: { fjol: 1, mudcrab: 9 } });
});

test('finding 497: a quest actor who stands up again in the original game does so', () => {
  const [f, d] = run({ facts: { 'maar gan, shrine': { [DREMORA]: { t: 'dead' } } } });
  assert.deepEqual([f, d.respawnDue], [[497], { [DREMORA]: { cell: 'maar gan, shrine', atH: NOW + 72 } }]);
  once(d);
  healthy('one who stays dead', { facts: { '0,0': { 'c:5001:1': { t: 'dead' } } } });
  healthy('alive', { facts: { 'maar gan, shrine': { [DREMORA]: { t: 'disabled' } } } });
});

test('finding 481: Ranes Ienith, placed once and gone, is owed again beside Navil', () => {
  const at = { cellKey: NAVIL.cellKey, x: NAVIL.x, y: NAVIL.y, z: NAVIL.z };
  const [f, d] = run({ journal: { mt_writnavil: 75 }, kills: { 'navil ienith': 1 } });
  assert.deepEqual([f, d.owedSpawns], [[481], { 'ranes ienith': at }]);
  once(d);
  assert.deepEqual(run({ journal: { tg_killienith: 10 }, memberVars: { [NAVIL.cellKey]: { 'c:269206:1': { doOnce: 1 } } } })[1].owedSpawns, { 'ranes ienith': at }, 'only hit so far');
  healthy('Navil untouched', { journal: { mt_writnavil: 10 } });
  healthy('both dead', { journal: { mt_writnavil: 90 }, kills: { 'navil ienith': 1, 'ranes ienith': 1 } });
  healthy('quest over', { journal: { mt_writnavil: 100 }, kills: { 'navil ienith': 1 } });
  healthy('no quest asks for it', { kills: { 'navil ienith': 1 } });
  healthy('its own spot is known', { journal: { mt_writnavil: 75 }, kills: { 'navil ienith': 1 }, owedSpawns: { 'ranes ienith': { cellKey: 'x', x: 1, y: 2, z: 3 } } });
});

test('finding 1432: both brothers dead and the writ still at the first one: Ranes is owed once more', () => {
  const both = { 'navil ienith': 1, 'ranes ienith': 1 }, at = { cellKey: NAVIL.cellKey, x: NAVIL.x, y: NAVIL.y, z: NAVIL.z };
  const [f, d] = run({ journal: { mt_writnavil: 85 }, kills: both });
  assert.deepEqual([f, d.owedSpawns, d.deathScenes], [[1432], { 'ranes ienith': at }, [{ cell: NAVIL.cellKey, ref: 'spawn:ranes ienith', rec: 'ranes ienith', had: { mt_writnavil: 85 } }]]);
  once(d);
  healthy('only Ranes so far', { journal: { mt_writnavil: 85 }, kills: { 'ranes ienith': 1 } });
  healthy('Navil\'s own death is still to be played', { journal: { mt_writnavil: 85 }, kills: both, deathScenes: [{ cell: NAVIL.cellKey, ref: 'c:269206:1', rec: 'navil ienith' }] });
  healthy('counted', { journal: { mt_writnavil: 90 }, kills: both });
});

test('finding 470: a friend who never heard the line gets the topics its credit gives now', () => {
  const [f, d] = run({ journal: { ms_x: 20 }, topics: ['Background'] });
  assert.deepEqual([f, d.topics], [[470], ['Background', 'the delivery', 'the errand']]);
  once(d);
  healthy('who heard it knows its topic; what the speaker could not tell them stays unknown', { journal: { ms_x: 20 }, topics: ['The Errand'] });
  healthy('one of two lines is enough', { journal: { ms_x: 30 }, topics: ['the delivery'] });
  healthy('a greeting can write it: nothing is proved', { journal: { ms_x: 40 }, topics: ['background'] });
  healthy('a record from before topics were kept', { journal: { ms_x: 20 } });
});

// ---- finding 1260: characters the live build left between a stage and its spells (987) ----
const GIFTS = [...VAMPIRE_COMMON, 'vampire aundae specials'];
const MAN = { attributes: { strength: 40, willpower: 50, speed: 30, agility: 40, endurance: 40, luck: 40, intelligence: 40 },
  skills: { sneak: 15, athletics: 20, acrobatics: 5, handtohand: 10, unarmored: 15, illusion: 25, mysticism: 40, destruction: 35, shortblade: 5, longblade: 45 } };
const FIEND = { attributes: { ...MAN.attributes, strength: 60, willpower: 90, speed: 50 },
  skills: { sneak: 45, athletics: 50, acrobatics: 35, handtohand: 40, unarmored: 45, illusion: 55, mysticism: 90, destruction: 85, shortblade: 25, longblade: 45 } };
const numbers = (d: PlayerDoc) => ({ attributes: d.stats?.attributes, skills: d.stats?.skills });
const sorted = (d: PlayerDoc) => [...(d.spells ?? [])].sort();

test('finding 1260: cured by the journal and still a vampire: the spells go, with their points', () => {
  const [f, d] = run({ globals: { PCVampire: -1, VampClan: -1 }, journal: { ms_vampirecure: 50 }, spells: ['fireball', ...GIFTS, 'vampire blood berne'],
    spellSrc: { fireball: 'c', 'vampire touch': 'c' }, appearance: { vampireSpell: 'vampire sun damage' } as never, stats: { level: 9, ...structuredClone(FIEND) } });
  assert.deepEqual([f, d.spells, d.spellSrc], [[987], ['fireball', 'vampire blood berne'], { fireball: 'c' }], 'a new bite is only a disease, and stays');
  assert.deepEqual(numbers(d), MAN);
  assert.equal(d.appearance?.vampireSpell, undefined);
  once(d);
  // Points an earlier logout lost (989) cannot come out below nothing.
  assert.equal(run({ globals: { pcvampire: -1 }, spells: GIFTS, stats: { ...structuredClone(FIEND), skills: { mysticism: 45 } } })[1].stats?.skills?.['mysticism'], 0);
  healthy('cured', { globals: { pcvampire: -1 }, spells: ['fireball'], stats: { ...MAN } });
  healthy('cured and bitten again', { globals: { pcvampire: -1 }, spells: ['vampire blood quarra'], stats: { ...MAN } });
  healthy('a vampire', { globals: { pcvampire: 1, vampclan: 1 }, spells: GIFTS, stats: { ...FIEND } });
  healthy('the journal says cured, PCVampire does not: a friend\'s credit looks the same', { globals: { pcvampire: 1, vampclan: 1 }, journal: { ms_vampirecure: 50 }, spells: GIFTS, stats: { ...FIEND } });
});

test('finding 1260: a vampire without powers gets the clan\'s, with their points', () => {
  for (const [clan, special] of Object.entries(VAMPIRE_CLANS)) {
    const [f, d] = run({ globals: { pcvampire: 1, vampclan: Number(clan) }, spells: ['fireball', `vampire blood ${special.split(' ')[1]}`], stats: { level: 9, ...structuredClone(MAN) } });
    assert.deepEqual([f, sorted(d)], [[987], ['fireball', ...VAMPIRE_COMMON, special].sort()], special);
    once(d);
    if (clan === '1') assert.deepEqual(numbers(d), FIEND);
  }
  healthy('bitten, not turned yet', { globals: { pcvampire: 0 }, spells: ['vampire blood aundae'], stats: { ...MAN } });
  healthy('deleted Vampire Touch from the book', { globals: { pcvampire: 1, vampclan: 1 }, spells: GIFTS.filter((s) => s !== 'vampire touch'), stats: { ...FIEND } });
  healthy('no clan in the record: which gifts is not known', { globals: { pcvampire: 1 }, spells: ['fireball'], stats: { ...MAN } });
  healthy('never a vampire', { spells: ['fireball'], stats: { ...MAN } });
});

test('finding 1260: Corprus after the potion goes, and the potion\'s immunities come', () => {
  const [f, d] = run({ journal: { A2_3_CorprusCure: 50 }, spells: ['fireball', 'corprus', 'corprus immunity'], corprus: { w: 3, next: 900 }, stats: { ...structuredClone(MAN) } });
  assert.deepEqual([f, sorted(d), d.corprus], [[987], ['fireball', ...CORPRUS_IMMUNITIES].sort(), { w: 3, next: 900 }]);
  assert.deepEqual(numbers(d), MAN);
  once(d);
  healthy('before the potion', { journal: { a2_2_6thhouse: 50, a2_3_corpruscure: 25 }, spells: ['corprus'], corprus: { w: 3, next: 900 } });
  healthy('cured', { journal: { a2_3_corpruscure: 50 }, spells: [...CORPRUS_IMMUNITIES] });
});

test('a record no rule can read is left alone and the login goes on', () => {
  const seen: string[] = [];
  const bad = { journal: { ms_x: 20 }, topics: ['background', 7] } as unknown as PlayerDoc;
  assert.deepEqual(stuckRepairAtLogin('apply', T, 'c1', bad, NOW, () => { throw new Error('must not write'); }, (ev) => seen.push(ev)), []);
  assert.deepEqual(seen, ['players.stuck_repair_failed']);
});

test('killedOnce: placed once, asked for exactly once, and nothing brings them back', () => {
  const z = (s: string) => Buffer.from(s + '\0', 'latin1');
  const n4 = (n: number) => { const b = Buffer.alloc(4); b.writeInt32LE(n, 0); return b; };
  const rec = (type: string, subs: [string, Buffer][]) => ({ type, flags: 0, subs });
  const npc = (id: string, flag = 8, script = '') => rec('NPC_', [['NAME', z(id)], ['FLAG', n4(flag)], ['AIDT', Buffer.alloc(12)], ...(script ? [['SCRI', z(script)] as [string, Buffer]] : [])]);
  const asks = (id: string, cmp: string, n: number) => rec('INFO', [['SCVR', z(`06DX${cmp}${id}`)], ['INTV', n4(n)]]);
  const st = newState();
  for (const r of [npc('Fjol'), npc('twice'), npc('guard', 8 | 4), npc('ranes'), npc('phoenix', 8, 'risescript'), npc('pair'), npc('atleast'), npc('raised'),
    rec('LEVC', [['CNAM', z('levelled')]]), npc('levelled'),
    ...['fjol', 'twice', 'guard', 'ranes', 'phoenix', 'pair', 'raised', 'levelled'].map((id) => asks(id, '0', 1)), asks('twice', '0', 2), asks('atleast', '3', 1),
    rec('SCPT', [['SCHD', z('risescript')], ['SCTX', z('begin risescript\nif ( ondeath == 1 )\n resurrect\nendif\nend')]]),
    rec('SCPT', [['SCHD', z('other')], ['SCTX', z('PlaceAtPC "ranes" 1 128 1\n"raised"->Resurrect')]]),
    rec('CELL', [['NAME', z('a')], ...['Fjol', 'twice', 'guard', 'ranes', 'phoenix', 'pair', 'pair', 'atleast', 'raised', 'levelled'].flatMap((id): [string, Buffer][] => [['FRMR', n4(1)], ['NAME', z(id)]])]),
  ]) collect(st, r);
  assert.deepEqual(finish(st).killedOnce, ['fjol']);
});

// ---- the constants, against the game files ----
const MW = process.env.OMW_MWDATA;
const ATTRS = ['strength', 'intelligence', 'willpower', 'agility', 'speed', 'endurance', 'personality', 'luck'];
const SKILLS = ['block', 'armorer', 'mediumarmor', 'heavyarmor', 'bluntweapon', 'longblade', 'axe', 'spear', 'athletics', 'enchant', 'destruction', 'alteration', 'illusion', 'conjuration',
  'mysticism', 'restoration', 'alchemy', 'unarmored', 'security', 'sneak', 'acrobatics', 'lightarmor', 'shortblade', 'marksman', 'mercantile', 'speechcraft', 'handtohand'];
test('finding 2292: a man who was handed the woman\'s errand has his own; hers, and every other stage, stay', () => {
  const tab: StuckRepairTables = { ...T, stageTopics: (q, i) => (q === 'mv_victimromance' && i === 105 ? ['maurrie aurmine', 'tel aruhn'] : undefined) };
  const fix = (doc: PlayerDoc): [number[], PlayerDoc] => { const d = structuredClone(doc); return [repairStuck(tab, d, NOW).map((r) => r.finding), d]; };
  const at = (i: number, isMale?: boolean): PlayerDoc => ({ journal: { MV_VictimRomance: i, other: 100 }, topics: ['note from nelos', 'tel aruhn'],
    journalLog: [{ q: 'MV_VictimRomance', i: 60, d: 3, m: 7, dm: 19 }, { q: 'MV_VictimRomance', i, d: 4, m: 7, dm: 20, n: 'maurrie aurmine' }],
    ...(isMale === undefined ? {} : { appearance: { race: 'dark elf', isMale } }) }) as unknown as PlayerDoc;
  const was = at(100, true), [f, d] = fix(was);
  assert.deepEqual(f, [2292]);
  assert.deepEqual(d, { ...was, journal: { MV_VictimRomance: 105, other: 100 }, topics: ['note from nelos', 'tel aruhn', 'maurrie aurmine'],
    journalLog: [...was.journalLog!, { q: 'MV_VictimRomance', i: 105, d: 4, m: 7, dm: 20, n: 'maurrie aurmine' }] });
  const fine = (why: string, doc: PlayerDoc) => { const [g, e] = fix(doc); assert.deepEqual(g, [], why); assert.deepEqual(e, doc, why); };
  fine('repaired already', d);
  fine('a woman: it is hers', at(100, false));
  fine('nobody knows', at(100));
  for (const i of [60, 105, 110, 115]) fine(`a man at ${i}`, at(i, true));
});

test('finding 2545: over the retail files, only that one\'s line writes the stage, and it sets them on the player', { skip: !MW || !existsSync(join(MW, 'Bloodmoon.esm')) }, () => {
  const said = new Map<string, Set<string>>();
  for (const file of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const rec of readRecords(join(MW!, file))) {
    const text = rec.type === 'INFO' ? zstr(sub(rec, 'BNAM')) : rec.type === 'SCPT' ? zstr(sub(rec, 'SCTX')) : '';
    for (const [who, quest, at] of LINE_FIGHTS) {
      if (!new RegExp(`^[ \\t]*journal[ ,\\t]+"?${quest}"?[ ,\\t]+${at}\\b`, 'im').test(text)) continue;
      const by = rec.type === 'INFO' ? zstr(sub(rec, 'ONAM')).toLowerCase() : 'a script';
      said.set(who, (said.get(who) ?? new Set()).add(`${by}, ${/startcombat[ ,\t]+"?player/i.test(text) ? 'a fight' : 'no fight'}`));
    }
  }
  for (const [who] of LINE_FIGHTS) assert.deepEqual([...said.get(who) ?? []], [`${who}, a fight`]);
});

test('the names and places the repairs rely on are the game\'s own', { skip: !MW || !existsSync(join(MW, 'Bloodmoon.esm')) }, () => {
  const starts = new Map<string, Set<string>>(), sales = new Map<string, string>(), scripts = new Map<string, string>(), results: string[] = [];
  let navil: number[] | undefined;
  const errand: Record<string, number | undefined>[] = [];
  const points: Record<string, Record<string, Record<string, number>>> = {};
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MW!, f))) {
    if (r.type === 'SPEL' && zstr(sub(r, 'NAME')).toLowerCase() in VAMPIRE_POINTS) {
      const of = (points[zstr(sub(r, 'NAME')).toLowerCase()] = {} as Record<string, Record<string, number>>);
      assert.equal(sub(r, 'SPDT')!.readUInt32LE(0), 1, 'an ability');
      for (const [k, v] of r.subs) if (k === 'ENAM') { // effect, skill, attribute, range, area, duration, min, max
        const eff = v.readUInt16LE(0), skill = eff === 83;
        assert.ok(skill || eff === 79);
        assert.equal(v.readUInt32LE(16), v.readUInt32LE(20));
        (of[skill ? 'skills' : 'attributes'] ??= {})[skill ? SKILLS[v.readInt8(2)]! : ATTRS[v.readInt8(3)]!] = v.readUInt32LE(16);
      }
    }
    if (r.type === 'SCPT') scripts.set(zstr(sub(r, 'SCHD')!.subarray(0, 32)).toLowerCase(), zstr(sub(r, 'SCTX')).toLowerCase());
    if (r.type === 'INFO') {
      const who = zstr(sub(r, 'ONAM')).toLowerCase(), result = zstr(sub(r, 'BNAM')).toLowerCase();
      results.push(result);
      const sexOf = (): number | undefined => { const i = r.subs.findIndex(([k, v]) => k === 'SCVR' && zstr(v).slice(1, 5) === '1380'); return i < 0 ? undefined : r.subs[i + 1]![1].readInt32LE(0); }; // PcSex, equal
      for (const m of result.matchAll(/^\s*journal[\s,]+"?mv_victimromance"?[\s,]+(1\d\d)/gm)) errand.push({ [`${who} ${m[1]}`]: sexOf() });
      for (const m of result.matchAll(/^\s*startscript[\s,]+"?([^"\r\n;]+?)"?\s*$/gm)) starts.set(m[1]!, (starts.get(m[1]!) ?? new Set()).add(who));
      const sale = /set (\w+bought) to 1/.exec(result), slave = /set "?([^"\r\n]+?)"?\.slavestatus to 2/.exec(result);
      if (sale && slave) sales.set(slave[1]!, sale[1]!);
    }
    if (r.type === 'CELL' && zstr(sub(r, 'NAME')).toLowerCase() === NAVIL.cellKey) {
      let id = '';
      for (const [k, v] of r.subs) { if (k === 'NAME') id = zstr(v).toLowerCase(); else if (k === 'DATA' && id === 'navil ienith') navil = [v.readFloatLE(0), v.readFloatLE(4), v.readFloatLE(8)].map(Math.round); }
    }
  }
  for (const [s, npc] of Object.entries(SCRIPT_SPEAKER)) {
    assert.deepEqual([...(starts.get(s) ?? [])], [npc], `${s} is started by one speaker`);
    const by = [...scripts].filter(([, text]) => new RegExp(`startscript[\\s,]+"?${s}\\b`).test(text)).map(([id]) => id);
    assert.deepEqual(by, s === 'karrodmovement' ? ['karrodscript'] : [], `${s}: and by no script`);
  }
  // Finding 1477: these six are sent at `moveonce` 0, and that sets the 1.
  const court = scripts.get('karrodmovement')!;
  assert.deepEqual([...court.matchAll(/"([^"\r\n]+)"->aitravel/g)].map((m) => m[1]), [...COURT]);
  assert.match(court, /if \( moveonce == 0 \)\s+if \( karrodfightstart == 3 \)[^]*?set moveonce to 1/);
  // Finding 2464: at `again` the order to walk is still to come, and the number his script waits with is set after it.
  assert.match(scripts.get('dulniscript')!, /approach == 2 \)[^]*?set approach to 3/);
  assert.match(scripts.get('rigmorscript')!, /aitravel[^]*?set rigmormove to 1/);
  assert.match(scripts.get('rigmorscript')!, /rigmormove == 1 \)\s*if \( getaipackagedone/, 'at 1 it only waits');
  // Finding 2292: 1 is a woman, 0 a man; Emusette asks nobody.
  assert.deepEqual(Object.assign({}, ...errand), { [`maurrie aurmine ${WOMANS_ERRAND[1]}`]: 1, [`maurrie aurmine ${WOMANS_ERRAND[2]}`]: 0, 'barnand erelie 110': 1, 'emusette bracques 115': undefined });
  assert.ok(![...scripts.values()].some((text) => /journal[\s,]+"?mv_victimromance/.test(text)), 'and no script');
  assert.deepEqual(Object.fromEntries(sales), SLAVE_SALES);
  for (const q of RITUALS) {
    const by = [...scripts].filter(([, text]) => new RegExp(`journal[\\s,]+"?${q}"?[\\s,]+100`).test(text));
    assert.equal(by.length, 1, `one stone ends ${q}`);
    assert.equal(by[0]![1].match(/set stones to \( stones \+ 1 \)/g)?.length, 1, `${q}: and counts once`);
    assert.ok(!results.some((r) => new RegExp(`journal[\\s,]+"?${q}\\b`).test(r)), `${q}: no line writes it`);
  }
  // Finding 1260: PCVampire is written by these four scripts alone, each beside all the spells.
  const spellsOf = (id: string, op: string) => [...scripts.get(id)!.matchAll(new RegExp(`player->${op},?\\s*"([^"]+)"`, 'g'))].map((m) => m[1]!).sort();
  const clans = Object.values(VAMPIRE_CLANS), clanOf = (c: string) => `vampire_${c.split(' ')[1]}_pc`;
  assert.deepEqual([...scripts].filter(([, text]) => /set "?pcvampire"? to/.test(text)).map(([id]) => id).sort(), [...clans.map(clanOf), 'vampire_cure_pc'].sort());
  assert.ok(!results.some((r) => /set "?pcvampire"? to/.test(r)), 'and by no line');
  for (const [n, c] of Object.entries(VAMPIRE_CLANS)) {
    assert.deepEqual(spellsOf(clanOf(c), 'addspell'), [...VAMPIRE_COMMON, c].sort());
    assert.deepEqual(spellsOf(clanOf(c), 'removespell'), [`vampire blood ${c.split(' ')[1]}`]);
    assert.match(scripts.get(clanOf(c))!, new RegExp(`pcvampire != 0[\\s\\S]*return[\\s\\S]*set pcvampire to 1[\\s\\S]*set vampclan to ${n}`));
  }
  assert.deepEqual(spellsOf('vampire_cure_pc', 'removespell'), [...VAMPIRE_COMMON, ...clans].sort());
  const fyr = results.filter((r) => /journal[\s,]+"?a2_3_corpruscure"?[\s,]+50/.test(r) && /removespell/.test(r));
  assert.ok(fyr.length > 0 && fyr.every((r) => /player->removespell,?\s*"?corprus"?/.test(r) && CORPRUS_IMMUNITIES.every((s) => r.includes(`addspell "${s}"`))));
  assert.ok(![...scripts.values(), ...results].some((text) => new RegExp(`journal[\\s,]+"?a2_3_corpruscure"?[\\s,]+(5[1-9]|[6-9]\\d|1\\d\\d)`).test(text)), '50 is the last stage');
  assert.deepEqual(points, VAMPIRE_POINTS);
  assert.deepEqual(navil, [NAVIL.x, NAVIL.y, NAVIL.z]);
  for (const s of ['colonytimer', 'warlord_ascript']) assert.ok(![...scripts.values(), ...results].some((t) => new RegExp(`stopscript[\\s,]+"?${s}`).test(t)), `${s} never stops`);
  assert.match(scripts.get('matchmakertimer')!, /getjournalindex ms_matchmaker == 118 \)\s*stopscript matchmakertimer/, 'it stops at 118 only');
});

// ---- through a real server ----
test('wired: the stuck character is repaired at the login, before anything is sent; the healthy one is not touched; a second login does nothing', async (t) => {
  const tables = join(tmpDataDir(), 'phase-tables'), dataDir = tmpDataDir();
  mkdirSync(tables, { recursive: true });
  const w = (f: string, v: unknown) => writeFileSync(join(tables, f), JSON.stringify(v));
  w('phase-refs.json', { '0,0': { 'c:1:0': { id: 'x', ops: ['disable'], stages: [] } } });
  w('phase-ref-effects.json', {});
  w('phase-quests.json', { ms_x: { name: 'X', stages: [10, 20], topics: { 20: ['the delivery', 'the errand'] }, asked: { 20: ['the errand'] } } });
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tables;
  t.after(() => { if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev; });
  const start = async (stuckRepair?: 'report') => {
    const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
      configOverride: { limits: { harness: true }, ...(stuckRepair ? { persist: { stuckRepair } } : {}) } as never });
    let open = true;
    const stop = async () => { if (open) { open = false; await server.close(); } };
    t.after(stop);
    return { server, stop };
  };
  const look = { race: 'dark elf', isMale: true, head: 'h', hair: 'h', class: 'warrior', name: 'Known Name' } as unknown as NonNullable<PlayerDoc['appearance']>;
  const ids: Record<string, string> = {};
  const login = async (port: number, name: string): Promise<{ topics: string[]; scripts: string[]; record: PlayerDoc }> => {
    const c = await TestClient.connect(port);
    try {
      const record = ((await c.joinExisting(name)) as unknown as { playerRecord: PlayerDoc }).playerRecord;
      const j = (await c.waitEvent('JournalSync')).value as { topics?: string[] };
      const s = c.inbox.events.find((e) => e.name === 'GlobalScriptsSync')?.value as { running?: string[] } | undefined;
      return { topics: j.topics ?? [], scripts: s?.running ?? [], record };
    } finally { c.close(); }
  };
  const first = await start();
  for (const name of ['Stucky', 'Healthy']) {
    const c = await TestClient.connect(first.server.port);
    const { playerId } = await c.joinAsNew(name);
    ids[name] = first.server.roster.get(playerId)!.charId;
    c.close();
  }
  await first.stop();
  const edit = async (fn: (s: PlayerStore) => Promise<void>) => { const s = new PlayerStore(dataDir); try { await fn(s); } finally { await s.close(); } };
  await edit(async (s) => {
    for (const [name, topics] of [['Stucky', ['background']], ['Healthy', ['background', 'the errand']]] as const) {
      await s.get(ids[name]!);
      s.update(ids[name]!, (d) => { d.appearance = look; d.journal = { ms_x: 20, co_1: 50 }; d.topics = [...topics]; d.scripts = name === 'Healthy' ? ['colonytimer'] : [];
        d.globals = { pcvampire: name === 'Healthy' ? 1 : -1, vampclan: name === 'Healthy' ? 1 : -1 }; d.spells = ['fireball', ...GIFTS]; d.stats = { level: 9, ...structuredClone(FIEND) }; }, 'now');
    }
  });

  const lines = () => recentLogs(5000, 'players.stuck_repair');
  const seen0 = lines().length;
  const report = await start('report');
  assert.deepEqual((await login(report.server.port, 'Stucky')).topics, ['background'], 'report only says so');
  await report.stop();
  assert.equal(lines().length, seen0 + 1);
  assert.equal(lines().at(-1)!['applied'], false);

  const second = await start();
  const got = await login(second.server.port, 'Stucky');
  assert.deepEqual(got.topics.sort(), ['background', 'the delivery', 'the errand']);
  assert.deepEqual([got.record.spells, numbers(got.record)], [['fireball'], MAN], 'the page builds the character from the repaired record');
  const well = await login(second.server.port, 'Healthy');
  assert.deepEqual(well.topics.sort(), ['background', 'the errand']);
  assert.deepEqual([well.record.spells, numbers(well.record)], [['fireball', ...GIFTS], FIEND], 'a vampire stays one');
  const mine = lines().slice(seen0 + 1);
  assert.equal(mine.length, 1, 'one line, for the one who was stuck');
  assert.deepEqual([mine[0]!['charId'], mine[0]!['applied'], (mine[0]!['repairs'] as { finding: number }[]).map((r) => r.finding)], [ids['Stucky'], true, [466, 987, 470]]);
  assert.doesNotMatch(JSON.stringify(mine[0]), /Stucky|Known Name/, 'no name in the log');
  await login(second.server.port, 'Stucky');
  assert.equal(lines().length, seen0 + 2, 'the second login has nothing to do');
  await second.stop();
  await edit(async (s) => { assert.deepEqual((await s.get(ids['Stucky']!))!.scripts, ['colonytimer'], 'and it is on disk'); });
});
