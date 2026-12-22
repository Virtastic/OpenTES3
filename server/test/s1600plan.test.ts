// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 192 (OT3-1682): s1600 (the Bittercup drink, unflagged). This pins, without a browser, its shape, its verdicts and,
// on the retail masters (skipped without them), the records, the cell and the script lines it relies on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const F = join(DIR, 's1600-bittercup-drink-unflagged.mjs');
const skip = existsSync(F) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const retail = skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata');
type Db = { scripts: Map<string, string>; attached: Map<string, string[]>; spellTypes: Map<string, number>; dials: unknown;
  refsById: Map<string, { refKey: string; cell: string }[]> };
async function db(): Promise<Db> {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => Db };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  return load(defaultContentList(MW!));
}

test('s1600: one file, in JOURNEY.md, managed peer, retail skip', { skip }, () => {
  const name = F.split('/').pop()!;
  assert.deepEqual(readdirSync(DIR).filter((x) => x.startsWith('s1600-')), [name]);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), new RegExp(`^\\| s1600 \\| ${name.replace(/\./g, '\\.')} \\|`, 'm'));
  const s = readFileSync(F, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /if \(!RETAIL\)/);
});

type M = { START: string; CUP: string; RAISE: number; ATTRS: string[];
  statFlags: (e: object[], n: string) => object[]; drank: (a: Record<string, number>, b: Record<string, number>) => string | null };

test('s1600 verdicts: exactly one attribute +20', { skip }, async () => {
  const m = await import(F) as M;
  const base = Object.fromEntries(m.ATTRS.map((k) => [k, 40]));
  assert.equal(m.drank(base, { ...base, strength: 60, luck: 20 }), null);
  assert.ok(m.drank(base, base));
  assert.ok(m.drank(base, { ...base, strength: 59 }));
  assert.equal(m.statFlags([{ player: 'a', kind: 'stat_raise' }, { player: 'b', kind: 'stat_raise' }], 'a').length, 1);
});

test('s1600 on the retail masters: the cup in Ald Redaynia, Tower, its script raises by 20', { skip: retail }, async () => {
  const d = await db();
  const m = await import(F) as M;
  assert.ok(d.refsById.get(m.CUP)!.some((r) => r.cell === m.START.toLowerCase()));
  assert.ok(d.attached.get('bittercup')!.includes(m.CUP));
  const { scriptStatRaises } = await import('../tools/scan-quests.mjs' as string) as { scriptStatRaises: (s: string) => Record<string, number> };
  const up = scriptStatRaises(d.scripts.get('bittercup')!);
  for (const a of m.ATTRS) assert.equal(up[`attributes:${a}`], m.RAISE, a);
  srcMatch(d.scripts.get('bittercup')!, /"Drink from the Bitter Cup" "Pick it up\."/);
});
