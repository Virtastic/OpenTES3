// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1550: THE STAGE IS IN THE JOURNAL AND THE SCRIPT OF THE SAME LINE DOES NOT RUN (1156, 466). The stronghold is
// never built, the estate never sold, Mehra Milo stays in the prison. The login repair starts a script only where the game's
// files say that it runs for certain, and that is what the last test asks of them. Finding 1551: the same for Hircine's dreams (986).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ContentTable } from '../src/core/content-table';
import { buildEffectTables } from '../src/phase/effectcheck';
import { missedStageActs, SERVES, stageActRefs } from '../src/phase/stageenable';
import { factsOf } from './esmfacts';
import { tmpDataDir } from './helpers';
import { krishNeeded } from '../src/phase/respawndead';
import { ci, DREAMS, LAST_DREAM, RUNS_WHILE, SHARED_OUT, WOLFS_SIEGE, repairStuck, type Asked, type StuckRepairTables } from '../src/core/stuckrepair';
import type { PlayerDoc } from '../src/persist/playerstore';
import { MW } from './esmfacts';
import { frame, newWorld, nextMove, parse, play, rng } from './scriptplay';
// @ts-expect-error plain JS tool, no types
import * as esm from '../tools/esm-reader.mjs';

const { readRecords, sub, zstr } = esm as { readRecords(f: string): Iterable<{ type: string; subs: [string, Buffer][] }>; sub(r: unknown, n: string): Buffer | undefined; zstr(b?: Buffer): string };
const LIBRARY = 'vivec, library of vivec', PRISON = 'ministry of truth, holding cells', MEHRA = 'c:294923:1';
const T: StuckRepairTables = { stageAsked: () => undefined, stageTopics: () => undefined, phaseRefId: () => undefined, killedOnce: new Set(), respawnQuestActors: new Set(),
  phaseRefsOf: (id) => (id === 'mehra milo' ? [LIBRARY, PRISON].map((cellKey) => ({ cellKey, refKey: MEHRA })) : []) };
const started = (doc: PlayerDoc): string[] => { const d = structuredClone(doc); repairStuck(T, d, 1); assert.deepEqual(repairStuck(T, structuredClone(d), 1), [], 'once'); return d.scripts ?? []; };

test('finding 1550: a stage whose script was lost gets it back, and nobody else does', () => {
  assert.deepEqual(started({ journal: { HH_Stronghold: 50 } }), ['strong_build_start_h']);
  assert.deepEqual(started({ journal: { hr_stronghold: 170 }, globals: { Stronghold: 3 }, scripts: ['other'] }), ['other', 'strong_build2_r']);
  assert.deepEqual(started({ journal: { ht_stronghold: 270 }, globals: { stronghold: 5 } }), ['strong_build3_t']);
  assert.deepEqual(started({ journal: { hh_stronghold: 90 }, globals: { stronghold: 1 }, scripts: ['strong_build1_h'] }), ['strong_build1_h'], 'it runs');
  assert.deepEqual(started({ journal: { hh_stronghold: 90 }, globals: { stronghold: 2 } }), [], 'built, the journal a step behind');
  assert.deepEqual(started({ journal: { hh_stronghold: 100 }, globals: { stronghold: 2 } }), [], 'built');
  assert.deepEqual(started({ journal: { co_estate: 40, co_4: 60 } }).sort(), ['colonyestatetimer', 'colonyservtimer']);
  assert.deepEqual(started({ journal: { co_estate: 50, co_4: 90, co_9: 60, co_12: 20, ms_natural: 25, ms_estatesale: 80 } }), [], 'they have done their work');
  assert.deepEqual(started({ journal: { co_11: 70 }, globals: { colonystate: 13 } }), ['colonyguards']);
  assert.deepEqual(started({ journal: { co_11: 70 }, globals: { colonystate: 20 } }), []);
  assert.deepEqual(started({ journal: { a1_2_antabolisinformant: 1 } }), ['sleepers']);
  assert.deepEqual(started({ journal: { a1_2_antabolisinformant: 10 } }), [], 'nothing says that Caius started it');
  assert.deepEqual(started({ journal: { a1_2_antabolisinformant: 10 }, journalLog: [{ q: 'A1_2_AntabolisInformant', i: 1, d: 1, m: 1, dm: 1 }] }), ['sleepers']);
  // Mehra Milo: taken to the prison when the note was found (A2_4_MiloGone 1), and out of it at 20.
  const at = (cell: string) => ({ [LIBRARY]: { [MEHRA]: { t: 'moved' as const, cell, pos: [0, 0, 0] as [number, number, number], rot: [0, 0, 0] as [number, number, number] } } });
  assert.deepEqual(started({ journal: { a2_4_milogone: 20 }, facts: at(PRISON) }), ['movemehra'], 'still in her cell');
  assert.deepEqual(started({ journal: { a2_4_milogone: 20 }, facts: at('holamayan monastery') }), []);
  assert.deepEqual(started({ journal: { a2_4_milogone: 20 }, facts: { [LIBRARY]: { [MEHRA]: { t: 'dead' } } } }), []);
  assert.deepEqual(started({ journal: { co_12: 10, co_12a: 0 } }), ['colonyassassin']);
  // Finding 1494: Gaenor vanishes when he is attacked (15, 20), and he comes back by the timer of stage 10 (25).
  for (const at of [10, 15, 20]) assert.deepEqual(started({ journal: { ms_natural: at } }), ['gaenortimer'], `MS_Natural ${at}`);
  assert.deepEqual(started({ journal: { ms_natural: 40 } }), [], 'he was killed at the first blow');
});

test('finding 1551: a werewolf whose dream was lost dreams on', () => {
  const run = (doc: PlayerDoc) => { const d = structuredClone(doc), f = repairStuck(T, d, 1).map((r) => r.finding); assert.deepEqual(repairStuck(T, structuredClone(d), 1), [], 'once'); return [f, d.scripts, d.scriptVars]; };
  const wolf = { globals: { PCWerewolf: 1 }, scripts: ['werechangescript'] };
  assert.deepEqual(run({ ...wolf, journal: { BM_Ceremony2: 10 }, scriptVars: { werechangescript: { firstdream: 1, dreamcount: 0, timer: 2 } } }), [[1551], ['werechangescript'], { werechangescript: { firstdream: 1, dreamcount: 1, timer: 2 } }]);
  assert.deepEqual(run({ ...wolf, journal: { bm_ceremony2: 100, bm_bearhunt2: 50 }, scriptVars: { werechangescript: { firstdream: 1, dreamCount: 1 } } })[2], { werechangescript: { firstdream: 1, dreamCount: 2 } });
  assert.deepEqual(run({ globals: { pcwerewolf: 1 }, scripts: [], journal: {} }), [[1551], ['werechangescript'], undefined], 'made a werewolf, and nothing ever changes them');
  assert.deepEqual(run({ globals: { pcwerewolf: 1 }, journal: { bm_frostgiant2: 70, bm_bearhunt2: 100 } })[2], { werechangescript: { firstdream: 1, dreamcount: 3 } });
  for (const [why, doc] of Object.entries<PlayerDoc>({
    'dreams as it should': { ...wolf, journal: { bm_ceremony2: 10 }, scriptVars: { werechangescript: { firstdream: 1, dreamcount: 1 } } },
    'the hunt has begun': { ...wolf, journal: { bm_frostgiant2: 100 }, scriptVars: { werechangescript: { dreamcount: 4 } } },
    'no quest dream yet': wolf, 'cured': { globals: { pcwerewolf: -1 }, journal: { bm_ceremony2: 50 } }, 'under the ring': { globals: { pcwerewolf: -2 }, journal: { bm_ceremony2: 50 } },
  })) { const d = structuredClone(doc); assert.deepEqual([repairStuck(T, d, 1), d], [[], doc], why); }
});

test('finding 1494: a werewolf who has been taken to the Wild Hunt is not taken there again by the repair', { skip: !MW || !existsSync(join(MW, 'Bloodmoon.esm')) }, () => {
  let text = '';
  for (const r of readRecords(join(MW!, 'Bloodmoon.esm'))) if (r.type === 'SCPT' && zstr(sub(r, 'SCHD')!.subarray(0, 32)).toLowerCase() === 'werechangescript') text = zstr(sub(r, 'SCTX'));
  const s = parse('werechangescript', text);
  /** The next night of this record after a login: is the character carried to the glacier, away from wherever they are? */
  const taken = (doc: PlayerDoc): boolean => {
    const d = structuredClone(doc);
    repairStuck(T, d, 1);
    assert.deepEqual(repairStuck(T, structuredClone(d), 1), [], 'once');
    return night(d);
  };
  const night = (d: PlayerDoc): boolean => {
    const w = newWorld(Object.entries(d.globals ?? {}).map(([k, v]) => [k.toLowerCase(), v])), own = new Map(Object.entries(d.scriptVars?.['werechangescript'] ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    for (const [q, i] of Object.entries(d.journal ?? {})) w.journal.set(q.toLowerCase(), i);
    w.globals.set('gamehour', 22);
    for (let i = 0; i < 40; i++) frame(s, own, w);
    return w.log.some((l) => /positioncell/i.test(l));
  };
  const wolf = (journal: Record<string, number>, dreamcount?: number, journalLog?: PlayerDoc['journalLog']): PlayerDoc => ({ globals: { pcwerewolf: 1 }, scripts: ['werechangescript'], journalLog,
    journal: { bm_skaalattack: 100, bm_ceremony2: 100, bm_bearhunt2: 100, ...journal }, scriptVars: { werechangescript: { firstdream: 1, ...(dreamcount === undefined ? {} : { dreamcount }) } } });
  assert.equal(taken(wolf({ bm_frostgiant2: 100 }, 3)), true, 'the night of the last dream');
  assert.equal(taken(wolf({ bm_frostgiant2: 100, bm_wildhunt: 15 }, 3)), true, 'Korst has a plan, and nobody has slept yet: as in the original');
  // Every dream, its count lost altogether or in part, and the hunt not begun, open, just over and long over.
  const dreams: [number, Record<string, number>][] = [[1, { bm_ceremony2: 10 }], [1, { bm_ceremony2: 50 }], [1, { bm_ceremony2: 100 }], [2, { bm_bearhunt2: 10 }], [2, { bm_bearhunt2: 50 }],
    [2, { bm_bearhunt2: 100 }], [3, { bm_frostgiant2: 10 }], [3, { bm_frostgiant2: 70 }], [3, { bm_frostgiant2: 100 }]];
  const before = (n: number): Record<string, number> => ({ bm_skaalattack: 100, ...(n > 1 ? { bm_ceremony2: 100 } : {}), ...(n > 2 ? { bm_bearhunt2: 100 } : {}) });
  const log25: PlayerDoc['journalLog'] = [{ q: 'BM_WildHunt', i: 25, d: 1, m: 1, dm: 1 }];
  const wrong: string[] = [];
  let n = 0;
  for (const [count, own] of dreams) for (const hunt of [undefined, 10, 15, 20, 25, 30, 82, 85, 92, 100]) for (const log of hunt !== undefined && hunt >= 25 ? [undefined, log25] : [undefined]) {
    const journal = { ...before(count), ...own, ...(hunt === undefined ? {} : { bm_wildhunt: hunt }) }, begun = hunt !== undefined && hunt >= 20;
    const doc = (scriptVars: PlayerDoc['scriptVars'], scripts = ['werechangescript']): PlayerDoc => ({ globals: { pcwerewolf: 1 }, scripts, journal, scriptVars, journalLog: log });
    const lost: [string, PlayerDoc][] = [['no memory', doc(undefined)], ['neither script nor memory', doc(undefined, [])], ['no count', doc({ werechangescript: { firstdream: 1 } })],
      ...[...Array(count).keys()].map((had): [string, PlayerDoc] => [`count ${had}`, doc({ werechangescript: { firstdream: 1, dreamcount: had } })]),
      ...(log || hunt === 25 ? [['count 3, the last one lost', doc({ werechangescript: { firstdream: 1, dreamcount: 3 } })] as [string, PlayerDoc]] : [])];
    const should = !begun && night(doc({ werechangescript: { firstdream: 1, dreamcount: count } }));
    for (const [why, d] of lost) { n++; if (taken(d) !== should) wrong.push(`${JSON.stringify(own)}, hunt ${hunt}${log ? ', 25 in the log' : ''}, ${why}: ${should ? 'not taken' : 'taken'}`); }
  }
  assert.ok(n > 300);
  assert.deepEqual(wrong.slice(0, 10), []);
});

test('finding 1553: Aesliip\'s ten atronachs, whom the scan does not list, are known by where they stand', () => {
  const cell = "solstheim, aesliip's lair, caverns", doc = (n: number): PlayerDoc => ({ journal: { BM_Draugr: 75 }, globals: { deaddaedra: 6 }, kills: { atronach_frost_bm: n },
    facts: { [cell]: { 'c:33132:2': { t: 'dead' }, ...Object.fromEntries([...Array(n).keys()].map((i) => [`c:${33133 + i}:2`, { t: 'dead' as const }])) } } });
  const d = doc(10);
  assert.deepEqual(repairStuck(T, d, 1).map((r) => r.finding), [1553]);
  assert.deepEqual([d.globals!['deaddaedra'], d.deathScenes], [9, [{ cell, ref: 'c:33142:2', rec: 'atronach_frost_bm', to: ['bm_draugr', 80] }]]);
  assert.deepEqual(repairStuck(T, doc(9), 1), [], 'one still stands');
});

test('finding 1550 on the retail files: every line that writes the stage starts the script, and it does not stop while the stage stands', { skip: !MW || !existsSync(join(MW, 'Bloodmoon.esm')) }, async () => {
  const scripts = new Map<string, string>(), lines: string[] = [], carries = new Map<string, string>();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MW!, f))) {
    if (r.type === 'SCPT') scripts.set(zstr(sub(r, 'SCHD')!.subarray(0, 32)).toLowerCase(), zstr(sub(r, 'SCTX')));
    if (r.type === 'NPC_' || r.type === 'CREA') carries.set(zstr(sub(r, 'NAME')).toLowerCase(), zstr(sub(r, 'SCRI')).toLowerCase());
    if (r.type === 'INFO') lines.push(zstr(sub(r, 'BNAM')).toLowerCase().replace(/;.*$/gm, ''));
  }
  const wrong: string[] = [];
  const globals = new Set(['stronghold', 'colonystate', 'colonyservice', 'karrodfightstart']);
  for (const r of RUNS_WHILE) {
    const ask = (g: (n: string) => number, heard: number, stage: (q: string) => number = () => 0): Asked => ({ global: g, stage, heard: (i) => i === heard, takenTo: () => PRISON });
    const stages = [...Array(400).keys()].filter((i) => r.at(i, ask(() => 0, i)));
    // Where a rule holds beyond the stage that starts it, that stage is the one it asks to have been heard.
    const starts = r.script === 'bonescript' ? [20] : r.script === 'gaenortimer' ? [10] : r.script === 'sleepers' ? [1] : r.script === 'karrodmovement' ? [20] : stages;
    for (const stage of starts) {
      const by = lines.filter((l) => new RegExp(`^\\s*journal[\\s,]+"?${r.quest}"?[\\s,]+${stage}\\s*$`, 'm').test(l));
      if (by.length === 0 || !by.every((l) => new RegExp(`^\\s*startscript[\\s,]+"?${r.script}"?\\s*$`, 'm').test(l))) wrong.push(`${r.quest} ${stage}: a line that does not start ${r.script}`);
      const s = parse(r.script, scripts.get(r.script)!);
      for (let seed = 1; seed <= 150; seed++) {
        const w = newWorld([...globals].map((g) => [g, 0])), own = new Map<string, number>(), dice = rng(seed * 7919);
        w.journal.set(r.quest, stage);
        for (let i = 0; i < 40; i++) {
          const m = nextMove(s, w, dice, globals);
          play(s, own, w, m);
          if (!w.log.some((l) => /^stopscript/.test(l))) continue;
          const now = w.journal.get(r.quest)!;
          // A global that somebody else pushed on ends the rule by itself; so does her walk to Holamayan.
          if (r.script !== 'movemehra' && r.at(now, ask((g) => w.globals.get(g) ?? 0, stage, (q) => w.journal.get(q) ?? 0))) wrong.push(`${r.script} has stopped and ${r.quest} stands at ${now}`);
          break;
        }
      }
    }
  }
  assert.deepEqual([...new Set(wrong)], []);
  // Finding 1553: each of them carries a script that adds one at its death, and there are as many as are waited for.
  // @ts-ignore -- plain .mjs tools, no types
  const scanner = await import('../tools/scan-quests.mjs'), files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW!, f));
  const db = scanner.load(files), scanned = scanner.scan(files), listed = JSON.stringify(scanned.refs).toLowerCase();
  // Finding 1554: the counts that say a death was read. `huntercount` and `trackercount` are written by what places the next one too.
  const table = await ContentTable.load(tmpDataDir());
  table.setStoryKills(scanned.storyKills);
  table.setScriptClasses(scanned.scriptClasses);
  const says = (id: string) => [...table.onDeathGlobals.get(id) ?? []].filter((g) => table.countsDeathOf(id, g)).sort().join(' ');
  assert.deepEqual(['skaal_hunter', 'skaal_tracker', 'bm_icetroll_fg_uni', 'bm_werewolf_skaal1a3', 'hels_assassin1', 'atronach_frost_bm'].map(says),
    ['huntersdead', 'trackersdead', 'krishcount trollsdead', 'skaalattack werewolfdead', 'helsassdead', 'deaddaedra']);
  // Finding 1556: whom the line of a step places elsewhere itself. The two games' main quests, by name.
  table.setPhaseRefs(scanned.refs);
  const effects = buildEffectTables(scanned.refEffects);
  const placed = ['a2_4_milogone:1', 'bm_draugr:20', 'bm_draugr:100'].flatMap((x) => stageActRefs(effects, (id) => table.phaseRefsOf(id), x.split(':')[0]!, Number(x.split(':')[1])));
  assert.deepEqual(placed.map((r) => [r.target, r.op, (r.to as { destCellKey?: string } | undefined)?.destCellKey]),
    [['mehra milo', 'move', 'ministry of truth, holding cells'], ['korst wind-eye', 'move', '-20,23'], ['tharsten heart-fang', 'move', 'skaal village, the greathall']]);
  // Finding 1558: and the errand's own object, put where they are to find it.
  const put = ['tg_lootaldruhnmg:10', 'tg_vintagebrandy:10', 'tg_cookbookalchemy:10', 'eb_tradespy:30', 'hh_disguisedarmor:10', 'hh_disguisedarmor:11', 'tg_brotherthief:100'].flatMap((x) =>
    stageActRefs(effects, (id) => table.phaseRefsOf(id), x.split(':')[0]!, Number(x.split(':')[1])).filter((r) => r.op === 'additem'));
  assert.deepEqual(put.map((r) => (r.to as { item: string }).item), ['devil_tanto_tgamg', 'p_vintagecomberrybrandy1', 'bk_dispelrecipe_tgca', 'bk_letterfromllaalam2', 'bk_nemindasorders', 'bk_nemindasorders', 'key_tgbt']);
  // At a login: nobody who sells or trains, by the records of the three games themselves (service flags).
  const facts = await Promise.all(files.map(factsOf)), of = (id: string) => table.phaseRefsOf(id);
  const serves = (id: string) => facts.some((f) => ((f.npcs.get(id)?.services ?? 0) & 0x3ffff) !== 0 || (f.npcs.get(id)?.travel.length ?? 0) > 0);
  const stages = [...effects.stageActs.keys()].map((x) => { const at = x.lastIndexOf(':'); return { q: x.slice(0, at), i: Number(x.slice(at + 1)) }; });
  const taken = stages.flatMap(({ q, i }) => stageActRefs(effects, of, q, i)).filter((r) => r.op === 'disable').map((r) => r.target);
  assert.deepEqual([...new Set(taken.filter(serves))].sort(), [...SERVES].sort());
  const login = stages.flatMap(({ q, i }) => missedStageActs(effects, of, { journal: { [q]: i } }));
  assert.deepEqual(login.map((r) => r.target).filter((id) => SERVES.has(id)), []);
  assert.deepEqual([login.filter((r) => r.op === 'move').length, login.length], [5, 33], 'as listed in the finding');
  for (const c of [...SHARED_OUT, ...WOLFS_SIEGE]) {
    let there = 0;
    for (const id of c.dead) {
      const own = (scripts.get(carries.get(id) ?? '') ?? '').toLowerCase().replace(/;.*$/gm, '');
      assert.match(own, new RegExp(`ondeath == 1[\\s\\S]*set ${c.global} to \\( ${c.global} \\+ 1 \\)`), `${c.global}: ${id}`);
      there += Math.min(c.each, (db.refsById.get(id) ?? []).length);
    }
    assert.ok(there >= c.need, `${c.global}: ${there}`);
    // The repair has to find them: in the scan's own table, or where `at` says.
    if (c.at) assert.deepEqual(c.dead.flatMap((id) => (db.refsById.get(id) ?? []).map((r: { cell: string; refKey: string }) => `${r.cell.toLowerCase()} ${r.refKey.split(':')[1]}`)).sort(),
      [...Array(c.at.last - c.at.first + 1).keys()].map((i) => `${c.at!.cellKey} ${c.at!.first + i}`), c.global);
    else if (c.stage !== undefined) assert.deepEqual(c.dead.filter((id) => !listed.includes(`"${id}"`)), [], `${c.global}: not in phase-refs.json`);
    if (c.stage !== undefined) for (const id of c.dead) assert.match(scripts.get(carries.get(id)!)!.toLowerCase().replace(/;.*$/gm, ''),
      new RegExp(`set ${c.global} to[\\s\\S]*if \\( ${c.global} [>=]= ${c.need} \\)[\\s\\S]*journal ${c.quest} ${c.stage}\\b`), `${id} writes ${c.quest} ${c.stage} itself`);
  }
  // Finding 1551: who starts the werewolf's script, that nobody stops it, and the count beside each dream's stage.
  const all = [...[...scripts.values()].map((x) => x.toLowerCase().replace(/;.*$/gm, '')), ...lines];
  assert.equal(all.filter((x) => /startscript[\s,]+"?werechangescript/.test(x)).length, 1);
  assert.ok(!all.some((x) => /stopscript[\s,]+"?werechangescript/.test(x)));
  assert.match(scripts.get('werecheckscript')!.toLowerCase(), /startscript werechangescript\s+set pcwerewolf to 1/);
  const dream = scripts.get('werechangescript')!.toLowerCase().replace(/;.*$/gm, '');
  assert.equal(all.filter((x) => /journal[\s,]+"?bm_wildhunt"?[\s,]+25\b/.test(x)).length, 2, 'this script and WereChange2Script, which nobody starts');
  for (const [q, at, n] of [...DREAMS, LAST_DREAM]) {
    const after = [...dream.matchAll(new RegExp(`journal ${q} ${at}\\s+(?:(?:player|startscript)[^\\r\\n]*\\s+)*set dreamcount to (\\d)`, 'g'))].map((m) => Number(m[1]));
    assert.ok(after.length > 0 && after.every((x) => x === n), q);
    assert.equal(after.length, dream.match(new RegExp(`journal ${q} ${at}\\b`, 'g'))!.length);
  }
  assert.match(scripts.get('movemehra')!.toLowerCase(), /== 20 \)[\s\S]*cellchanged == 1[\s\S]*"mehra milo"->positioncell[^\r\n]*"holamayan monastery"\s*stopscript movemehra/);
});

test('finding 1553: who shared a quest\'s enemies out with a friend, and has them all dead, has them counted', () => {
  const run = (doc: PlayerDoc) => { const d = structuredClone(doc), f = repairStuck(T, d, 1).map((r) => r.finding); assert.deepEqual(repairStuck(T, structuredClone(d), 1), [], 'once'); return [f, d.globals]; };
  const trolls = (kills: number, trollsdead: number, stage = 70): PlayerDoc => ({ journal: { BM_FrostGiant1: stage }, kills: { bm_icetroll_fg_uni: kills }, globals: { TrollsDead: trollsdead } });
  assert.deepEqual(run(trolls(8, 4)), [[1553], { trollsdead: 8 }]);
  for (const d of [trolls(7, 4), trolls(8, 8), trolls(8, 4, 80), trolls(8, 4, 0), trolls(9, 9)]) assert.deepEqual(run(d), [[], d.globals]);
  const open = { ...trolls(8, 7), deathScenes: [{ cell: 'c', ref: 'r', rec: 'bm_icetroll_fg_uni', fx: true as const }] };
  assert.deepEqual(run(open), [[], open.globals], 'finding 1554: the eighth is still to be read, and nine would be too many for Krish');
  const five = { 'mol gro-shat': 1, 'mazorn gro-gar': 1, 'mus roscius': 1, sorian: 1 };
  assert.deepEqual(run({ journal: { bm_smugglers: 93 }, kills: { ...five, 'gualtierus spurius': 1 } }), [[1553], { smugdead: 5 }]);
  assert.deepEqual(run({ journal: { bm_smugglers: 93 }, kills: { ...five, sorian: 3 } }), [[], undefined], 'four of them, one twice');
});

test('finding 2742: a werewolf who has killed the eight trolls and is short of their count has it back, and Krish is the ninth', () => {
  const siege = (kills: number, trolls: number, count: number, stage = 50): PlayerDoc =>
    ({ journal: { BM_FrostGiant2: stage }, kills: { bm_icetroll_fg_uni: kills }, globals: { TrollsDead: trolls, KrishCount: count } });
  const run = (d: PlayerDoc): unknown[] => { const n = repairStuck(T, d, 1).map((r) => r.finding), g = d.globals!; return [n, ci(g, 'trollsdead'), ci(g, 'krishcount')]; };
  assert.deepEqual(run(siege(8, 6, 6)), [[1553, 1553], 8, 8]);
  assert.deepEqual(run(siege(8, 6, 7)), [[1553, 1553], 8, 8], 'Krish counted, two trolls lost: he falls once more');
  assert.deepEqual(run(siege(8, 8, 8)), [[], 8, 8]);
  assert.deepEqual(run(siege(8, 8, 9)), [[2742], 8, 9], 'nothing is missing but the stage (below)');
  for (const [kills, stage] of [[7, 50], [8, 0], [8, 70]] as const) assert.deepEqual(run(siege(kills, 6, 6, stage)), [[], 6, 6]);
  // What the repair leaves is what `krishNeeded` waits for.
  assert.equal(krishNeeded(0, 50, 8, 8), true);
  // All nine counted and no 70: a page that closed in that moment, or a count that went past the nine the script asks for.
  const done = (count: number, stage = 50): PlayerDoc => ({ ...siege(8, 8, count, stage), journalLog: [{ q: 'BM_FrostGiant2', i: stage, d: 3, m: 7, dm: 3 }] });
  for (const count of [9, 10]) {
    const d = done(count);
    assert.deepEqual(repairStuck(T, d, 1).map((r) => r.finding), [2742]);
    assert.deepEqual([d.journal, d.journalLog!.map((e) => e.i)], [{ BM_FrostGiant2: 70 }, [50, 70]]);
    assert.deepEqual(repairStuck(T, d, 1), [], 'once');
  }
  for (const d of [done(8), done(9, 10), done(9, 70), done(9, 100)]) { const was = structuredClone(d.journal); repairStuck(T, d, 1); assert.deepEqual(d.journal, was); }
});

test('finding 1553: where only the dead ones\' script writes the stage, the last death is owed to them once more', () => {
  const at = (n: number) => ({ cellKey: 'the chambers', refKey: `c:${n}:1` });
  const t2 = { ...T, phaseRefsOf: (id: string) => (/^hels_assassin[123]$/.test(id) ? [at(Number(id.at(-1)))] : []) };
  const doc = (dead: number[], stage = 85): PlayerDoc => ({ journal: { TR_Assassins: stage }, globals: { helsassdead: 1 }, kills: Object.fromEntries(dead.map((n) => [`hels_assassin${n}`, 1])),
    facts: { 'the chambers': Object.fromEntries(dead.map((n) => [`c:${n}:1`, { t: 'dead' as const }])) } });
  const d = doc([1, 2, 3]);
  assert.deepEqual(repairStuck(t2, d, 1).map((r) => r.finding), [1553]);
  assert.equal(d.globals!['helsassdead'], 2);
  assert.deepEqual(d.deathScenes, [{ cell: 'the chambers', ref: 'c:3:1', rec: 'hels_assassin3', to: ['tr_assassins', 90] }]);
  assert.deepEqual(repairStuck(t2, d, 1), [], 'owed once');
  d.deathScenes![0]!.done = true;
  assert.deepEqual(repairStuck(t2, d, 1), [], 'and not again once it was played');
  for (const other of [doc([1, 2]), doc([1, 2, 3], 90), doc([1, 2, 3], 80)]) assert.deepEqual(repairStuck(t2, other, 1), []);
  const alive = doc([1, 2, 3]);
  delete alive.facts!['the chambers']!['c:2:1'];
  assert.deepEqual(repairStuck(t2, alive, 1), [], 'one of them stands again: they can be killed');
});
