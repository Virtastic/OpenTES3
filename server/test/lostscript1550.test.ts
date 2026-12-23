// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1550: THE STAGE IS IN THE JOURNAL AND THE SCRIPT OF THE SAME LINE DOES NOT RUN (1156, 466). The stronghold is
// never built, the estate never sold, Mehra Milo stays in the prison. The login repair starts a script only where the game's
// files say that it runs for certain, and that is what the last test asks of them. Finding 1551: the same for Hircine's dreams (986).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DREAMS, RUNS_WHILE, repairStuck, type Asked, type StuckRepairTables } from '../src/core/stuckrepair';
import type { PlayerDoc } from '../src/persist/playerstore';
import { MW } from './esmfacts';
import { newWorld, nextMove, parse, play, rng } from './scriptplay';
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

test('finding 1550 on the retail files: every line that writes the stage starts the script, and it does not stop while the stage stands', { skip: !MW || !existsSync(join(MW, 'Bloodmoon.esm')) }, () => {
  const scripts = new Map<string, string>(), lines: string[] = [];
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MW!, f))) {
    if (r.type === 'SCPT') scripts.set(zstr(sub(r, 'SCHD')!.subarray(0, 32)).toLowerCase(), zstr(sub(r, 'SCTX')));
    if (r.type === 'INFO') lines.push(zstr(sub(r, 'BNAM')).toLowerCase().replace(/;.*$/gm, ''));
  }
  const wrong: string[] = [];
  const globals = new Set(['stronghold', 'colonystate', 'colonyservice', 'karrodfightstart']);
  for (const r of RUNS_WHILE) {
    const ask = (g: (n: string) => number, heard: number, stage: (q: string) => number = () => 0): Asked => ({ global: g, stage, heard: (i) => i === heard, takenTo: () => PRISON });
    const stages = [...Array(400).keys()].filter((i) => r.at(i, ask(() => 0, i)));
    // Where a rule holds beyond the stage that starts it, that stage is the one it asks to have been heard.
    const starts = r.script === 'bonescript' ? [20] : r.script === 'sleepers' ? [1] : r.script === 'karrodmovement' ? [20] : stages;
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
  // Finding 1551: who starts the werewolf's script, that nobody stops it, and the count beside each dream's stage.
  const all = [...[...scripts.values()].map((x) => x.toLowerCase().replace(/;.*$/gm, '')), ...lines];
  assert.equal(all.filter((x) => /startscript[\s,]+"?werechangescript/.test(x)).length, 1);
  assert.ok(!all.some((x) => /stopscript[\s,]+"?werechangescript/.test(x)));
  assert.match(scripts.get('werecheckscript')!.toLowerCase(), /startscript werechangescript\s+set pcwerewolf to 1/);
  const dream = scripts.get('werechangescript')!.toLowerCase().replace(/;.*$/gm, '');
  for (const [q, n] of DREAMS) {
    const after = [...dream.matchAll(new RegExp(`journal ${q} 10\\s+set dreamcount to (\\d)`, 'g'))].map((m) => Number(m[1]));
    assert.ok(after.length > 0 && after.every((x) => x === n), q);
    assert.equal(after.length, dream.match(new RegExp(`journal ${q} 10\\b`, 'g'))!.length);
  }
  assert.match(scripts.get('movemehra')!.toLowerCase(), /== 20 \)[\s\S]*cellchanged == 1[\s\S]*"mehra milo"->positioncell[^\r\n]*"holamayan monastery"\s*stopscript movemehra/);
});
