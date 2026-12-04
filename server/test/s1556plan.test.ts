// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 119-121: s1556 runs the Dome of Serlyn fabricant machine for two friends. This
// pins, without a browser, the scenario's shape and, on the retail masters (skipped without them),
// the machine script's lines the verdicts read and the placements the scenario stands on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1556-serlyn-fabricants-per-world.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Tribunal.esm')));

test('s1556: one scenario of that id, no party, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1556-/.test(f)), ['s1556-serlyn-fabricants-per-world.mjs']);
  const s = readFileSync(FILE, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /export const serverRules = SCRIPT_CLASSES_RULES/);
  srcNoMatch(s, /social:|partyUp/, 'no party');
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /^\| s1556 \| s1556-serlyn-fabricants-per-world\.mjs \|/m);
});

test('s1556 on the retail masters: the machine script and the placements agree with the scenario', { skip: skip || (MW ? false : 'no retail Tribunal.esm under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => {
    scripts: Map<string, string>; attached: Map<string, string[]>; refsById: Map<string, { refKey: string; cell: string }[]> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const db = load(defaultContentList(MW!));
  const m1 = String(db.scripts.get('sotha_machine1'));
  srcMatch(m1, /if \(\s*"act_sotha_mach_door2"\.state == 0 \)\s+if \( make == 0 \)\s+set move to 1/i, 'lever 1 moves only with door 2 shut and make 0');
  srcMatch(m1, /PlaceItemCell, "fabricant_machine_1", "Sotha Sil, Dome of Serlyn" 4364, 5091, 12541/i);
  srcMatch(m1, /if \( timer > 15 \)/);
  assert.deepEqual(db.attached.get('sotha_machine1'), ['act_sotha_monster1']);
  const at = (id: string) => (db.refsById.get(id) ?? []).map((r) => r.cell);
  for (const id of ['act_sotha_monster1', 'door_sotha_load', 'act_sotha_mach_door1']) assert.ok(at(id).includes('sotha sil, dome of serlyn'), id);
});
