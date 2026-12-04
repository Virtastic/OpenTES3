// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 128: s1558 waits one friend to dawn by the Holamayan cover. This pins, without
// a browser, the scenario's shape and, on the retail masters (skipped without them), the cover's
// script, its one placed ref in 19,-4, the load door it stands A by, and Gilvas in the monastery.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1558-holamayan-cover-own-dawn.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));

test('s1558: one scenario of that id, script classes on, a frozen clock, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1558-/.test(f)), ['s1558-holamayan-cover-own-dawn.mjs']);
  const s = readFileSync(FILE, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /export const serverRules = SCRIPT_CLASSES_RULES \+ .*scale = 0/);
  srcMatch(s, /rest:\$\{by\}/);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /^\| s1558 \| s1558-holamayan-cover-own-dawn\.mjs \|/m);
});

test('s1558 on the retail masters: the cover script gates on dawn, one cover in 19,-4, Gilvas in the monastery', { skip: skip || (MW ? false : 'no retail masters under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => {
    scripts: Map<string, string>; attached: Map<string, string[]>; refsById: Map<string, { refKey: string; cell: string }[]> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const db = load(defaultContentList(MW!));
  const s = String(db.scripts.get('holamayancover'));
  srcMatch(s, /Gamehour > 6 \)\s+if \( Gamehour < 8 \)\s+set BeOpen to 1/i);
  srcMatch(s, /set open to 1/i);
  assert.deepEqual(db.attached.get('holamayancover'), ['ex_holamayan_cover_01']);
  assert.deepEqual((db.refsById.get('ex_holamayan_cover_01') ?? []).map((r) => r.cell), ['19,-4']);
  assert.ok((db.refsById.get('gilvas barelo') ?? []).some((r) => r.cell === 'holamayan monastery'), JSON.stringify(db.refsById.get('gilvas barelo')));
});
