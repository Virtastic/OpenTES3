// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 193 (OT3-1686): s1601 (two museum sales in a minute, no gold flag, nothing held). This pins, without a browser, its shape, its verdicts and,
// on the retail masters (skipped without them), the records, the cell and the script lines it relies on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const F = join(DIR, 's1601-museum-two-artifacts-unflagged.mjs');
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

test('s1601: one file, in JOURNEY.md, managed peer, retail skip', { skip }, () => {
  const name = F.split('/').pop()!;
  assert.deepEqual(readdirSync(DIR).filter((x) => x.startsWith('s1601-')), [name]);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), new RegExp(`^\\| s1601 \\| ${name.replace(/\./g, '\\.')} \\|`, 'm'));
  const s = readFileSync(F, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /if \(!RETAIL\)/);
});

type M = { START: string; CURATOR: string; SALES: [string, number][];
  goldFlags: (g: object[], h: object[], n: string) => object[]; saleLines: (i: string, g: number) => string[] };

test('s1601 verdicts: A\'s inventory_gold gains and held lines count, nothing else', { skip }, async () => {
  const m = await import(F) as M;
  const g = [{ player: 'a', kind: 'inventory_gold' }, { player: 'a', kind: 'inventory_stack' }, { player: 'b', kind: 'inventory_gold' }];
  assert.equal(m.goldFlags(g, [{ from: 'a' }, { from: 'b' }], 'a').length, 2);
  assert.deepEqual(m.saleLines('x', 5), ['player->RemoveItem "x" 1', 'player->AddItem "gold_001" 5']);
  const total = m.SALES.reduce((s, [, n]) => s + n, 0);
  assert.ok(total > 40_000, 'the two sales pass the 40k gold bucket (the held signature)');
});

test('s1601 on the retail masters: Torasa in the museum, her results pay what the scenario sells for', { skip: retail }, async () => {
  const d = await db();
  const m = await import(F) as M;
  assert.deepEqual(d.refsById.get(m.CURATOR)!.map((r) => r.cell), [m.START.toLowerCase()]);
  const { dialogueSales } = await import('../tools/scan-quests.mjs' as string) as { dialogueSales: (x: unknown) => Record<string, number> };
  const sales = dialogueSales(d.dials);
  for (const [item, gold] of m.SALES) assert.equal(sales[item], gold, item);
});
