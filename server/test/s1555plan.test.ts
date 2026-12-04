// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 116/117: s1555 plays MS_JobHunt by real dialogue (Ilnori's "become an
// adventurer", Therdon's "drink away" chain) and checks that Ilnori, Therdon and Therdon2 move for
// the talker only, across a relog. This pins, without a browser, the scenario's shape and, on the
// retail masters (skipped without them), each INFO, the scripts the verdicts read, the placements
// and the static each PositionCell line runs on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1555-jobhunt-apprentices-per-character.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Tribunal.esm')));
const src = () => readFileSync(FILE, 'utf8');

test('s1555: one scenario of that id, B never talks, A relogs, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1555-/.test(f)), ['s1555-jobhunt-apprentices-per-character.mjs']);
  const s = src();
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /export const serverEnv = scriptClassesEnv/);
  assert.match(s, /export const serverRules = SCRIPT_CLASSES_RULES/);
  assert.doesNotMatch(s, /converse\(ctx, b,/, 'B never talks');
  assert.match(s, /relogFresh\(ctx, a, /, 'A relogs');
  assert.doesNotMatch(s, /social:/, 'no party');
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  assert.match(journey, /^\| s1555 \| s1555-jobhunt-apprentices-per-character\.mjs \|/m);
});

type Cond = { type: string; fn: string; cmp: string; name: string; value: number | null };
type Info = { id: string; actor?: string; result: string; conds: Cond[] };

test('s1555 on the retail masters: the INFOs, the scripts and the placements agree with the scenario', { skip: skip || (MW ? false : 'no retail Tribunal.esm under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => {
    dials: Map<string, { infos: Map<string, Info> }>; scripts: Map<string, string>; attached: Map<string, string[]>;
    refsById: Map<string, { refKey: string; cell: string }[]> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const db = load(defaultContentList(MW!));
  const s = src();
  const id = (k: string) => new RegExp(`\\b${k}: '(\\d+)'`).exec(s)![1]!;
  const info = (topic: string, k: string) => db.dials.get(topic)!.infos.get(id(k))!;
  const il = info('become an adventurer', 'ilnori');
  assert.equal(il.actor, 'ilnori_faustus');
  assert.match(il.result, /Journal "MS_JobHunt" 1\s+StartScript IlnoriCellCheck/i);
  assert.equal(info('drink away', 'drink').actor, 'therdon');
  assert.match(info('drink away', 'drink').result, /Choice "Continue" 1/);
  assert.ok(info('drink away', 'drink1').conds.some((c) => c.fn === '50' && c.value === 1));
  assert.match(info('drink away', 'drink1').result, /Choice "Continue" 2/);
  const d2 = info('drink away', 'drink2');
  assert.ok(d2.conds.some((c) => c.fn === '50' && c.value === 2));
  assert.match(d2.result, /Journal "MS_JobHunt" 20[\s\S]*StartScript TherdonCellCheck/i);
  assert.match(String(db.scripts.get('ilnoricellcheck')), /CellChanged == 1 \)\s+set ilnori_faustus\.change to 1/i);
  assert.match(String(db.scripts.get('therdoncellcheck')), /CellChanged == 1 \)\s+set therdon\.change to 1/i);
  assert.match(String(db.scripts.get('ilnoriscript')), /if \( change == 1 \)\s+Disable/i);
  assert.match(String(db.scripts.get('therdonscript')), /if \( change == 1 \)\s+Disable/i);
  assert.match(String(db.scripts.get('therdon2script')), /if \( therdon\.change == 1 \)[\s\S]*Enable[\s\S]*elseif[\s\S]*Disable/i);
  const hall = "mournhold, craftsmen's hall", guar = 'mournhold, the winged guar';
  const cells = (rec: string) => (db.refsById.get(rec) ?? []).map((r) => r.cell);
  assert.deepEqual(cells('ilnori_faustus'), [hall]);
  assert.deepEqual(cells('therdon2'), [hall]);
  assert.deepEqual(cells('therdon'), [guar]);
  assert.ok(cells('in_mh_int_center_01').includes(hall), 'the hall has the static its PositionCell runs on');
  assert.ok(cells('furn_de_bar_01').includes(guar), 'the tavern has the static its PositionCell runs on');
  assert.match(s, /via: 'in_mh_int_center_01'/);
  assert.match(s, /via: 'furn_de_bar_01'/);
});
