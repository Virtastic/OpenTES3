// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 186: a quest stage's one-shot animation (EndGame's Death1 on Akulakhan and the
// Heart chamber's bridge) is lost at relog, because the browser never loads a save. The scanner lists
// every terminal group a script plays under a journal stage (terminalStageAnims), and the client's
// table (scripts/mp/stageanims.lua) must be exactly that list over the retail scripts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const LUA = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'stageanims.lua');
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')]
  .find((d): d is string => !!d && ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(join(d, f))));

type Row = { script: string; target: string | null; group: string; quest: string; index: number };
type Scan = {
  terminalStageAnims: (id: string, text: string) => Row[];
  load: (files: string[]) => { scripts: Map<string, string> };
  loadOrderFrom: (dir: string) => string[];
};
const scan = async () => await import('../tools/scan-quests.mjs' as string) as Scan;

test('finding 186 scan: a terminal group under the stage the script writes, or under a journal gate', async () => {
  const { terminalStageAnims } = await scan();
  const endGame = 'begin EndGame\r\njournal C3_DestroyDagoth 20 \t;several things\r\n;\t"heart_Akulakhan"->PlayGroup, Death1\r\n'
    + '"in_akulakhan00"->PlayGroup, Death1\r\n"in_dagoth_bridge00"->PlayGroup, Death1\r\nStopScript EndGame\r\nend';
  assert.deepEqual(terminalStageAnims('EndGame', endGame), [
    { script: 'endgame', target: 'in_akulakhan00', group: 'death1', quest: 'c3_destroydagoth', index: 20 },
    { script: 'endgame', target: 'in_dagoth_bridge00', group: 'death1', quest: 'c3_destroydagoth', index: 20 },
  ]);
  const gated = 'if ( GetJournalIndex X_Q > 9 )\n if ( done == 0 )\n  PlayGroup "Death2"\n  set done to 1\n endif\nendif\nPlayGroup Death1';
  assert.deepEqual(terminalStageAnims('s', gated), [{ script: 's', target: null, group: 'death2', quest: 'x_q', index: 10 }],
    'the gated one at the gate, self; the ungated one (no stage written) is not a stage effect');
  assert.deepEqual(terminalStageAnims('s', 'Journal A 10\nJournal B 20\n"x"->PlayGroup Death1'), [], 'two stages written: which one is unknown');
  assert.deepEqual(terminalStageAnims('s', 'Journal A 10\n"x"->PlayGroup Idle2\n"x"->LoopGroup Idle3 5'), [], 'not a terminal group');
  assert.deepEqual(terminalStageAnims('s', 'if ( GetPCCell "c" == 1 )\n PlayGroup "death1"\nendif'), [], 'a cell gate is no stage');
});

test('finding 186: scripts/mp/stageanims.lua lists exactly the scanner\'s retail rows', { skip: MW ? false : 'no retail ESMs' }, async () => {
  const { terminalStageAnims, load, loadOrderFrom } = await scan();
  const db = load(loadOrderFrom(MW!));
  const want: Row[] = [];
  for (const [id, text] of db.scripts) want.push(...terminalStageAnims(id, text));
  const key = (r: Row) => `${r.script}|${r.target ?? ''}|${r.group}|${r.quest}|${r.index}`;
  const lua = readFileSync(LUA, 'utf8');
  const have: string[] = [];
  const re = /\{\s*script = '([^']+)', target = (?:'([^']+)'|nil), group = '([^']+)', quest = '([^']+)', index = (\d+) \}/g;
  for (let m; (m = re.exec(lua));) have.push(`${m[1]}|${m[2] ?? ''}|${m[3]}|${m[4]}|${m[5]}`);
  assert.deepEqual(have.sort(), want.map(key).sort());
  assert.ok(want.some((r) => r.target === 'in_akulakhan00' && r.quest === 'c3_destroydagoth' && r.index === 20), 'EndGame\'s Akulakhan is listed');
});
