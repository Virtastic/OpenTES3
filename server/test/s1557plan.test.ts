// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 124-125: s1557 brings two friends into Ashmelech one after the other. This
// pins, without a browser, the scenario's shape and, on the retail masters (skipped without them),
// the script line it counts and the ten vampires it stands on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1557-clan-vampires-restored-once.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Tribunal.esm')));

test('s1557: one scenario of that id, no party, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1557-/.test(f)), ['s1557-clan-vampires-restored-once.mjs']);
  const s = readFileSync(FILE, 'utf8');
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /export const serverRules = SCRIPT_CLASSES_RULES/);
  assert.doesNotMatch(s, /social:|partyUp/, 'no party');
  assert.match(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /^\| s1557 \| s1557-clan-vampires-restored-once\.mjs \|/m);
});

test('s1557 on the retail masters: Vampire_Aundae restores once under `done`, ten of its vampires stand in Ashmelech', { skip: skip || (MW ? false : 'no retail masters under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => {
    scripts: Map<string, string>; attached: Map<string, string[]>; refsById: Map<string, { refKey: string; cell: string }[]> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const db = load(defaultContentList(MW!));
  const s = String(db.scripts.get('vampire_aundae'));
  assert.match(s, /if \( done == 0 \)[\s\S]*?ModRestoration 75\s+set done to 1/i);
  const inLair = (db.attached.get('vampire_aundae') ?? [])
    .filter((id) => (db.refsById.get(id) ?? []).some((r) => r.cell === 'ashmelech'));
  assert.equal(inLair.length, 10, inLair.join(','));
});
