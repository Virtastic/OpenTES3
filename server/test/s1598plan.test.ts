// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 190 (OT3-1680): s1598 (a guild master's kill gives two ranks, unflagged). This pins, without a browser, its shape, its verdicts and,
// on the retail masters (skipped without them), the records, the cell and the script lines it relies on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const F = join(DIR, 's1598-guildmaster-kill-two-ranks-unflagged.mjs');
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

test('s1598: one file, in JOURNEY.md, managed peer, retail skip', { skip }, () => {
  const name = F.split('/').pop()!;
  assert.deepEqual(readdirSync(DIR).filter((x) => x.startsWith('s1598-')), [name]);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), new RegExp(`^\\| s1598 \\| ${name.replace(/\./g, '\\.')} \\|`, 'm'));
  const s = readFileSync(F, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /if \(!RETAIL\)/);
});

type M = { START: string; MASTER: string; SCRIPT: string; FACTION: string; SEAM_RANK: number;
  twoRanks: (a: number, b: number) => string | null; factionFlags: (e: object[], n: string) => object[] };

test('s1598 verdicts: +2 passes, +1/+0 fail; only A\'s Fighters Guild lines count', { skip }, async () => {
  const m = await import(F) as M;
  assert.equal(m.twoRanks(8, 10), null);
  assert.ok(m.twoRanks(8, 9));
  assert.ok(m.twoRanks(8, 8));
  assert.ok(m.twoRanks(NaN, 10));
  const ev = [{ player: 'a', faction: 'Fighters Guild' }, { player: 'b', faction: 'fighters guild' }, { player: 'a', faction: 'mages guild' }];
  assert.equal(m.factionFlags(ev, 'a').length, 1);
});

test('s1598 on the retail masters: Sjoring in the guild hall, his script raises twice from PC rank 7', { skip: retail }, async () => {
  const d = await db();
  const m = await import(F) as M;
  assert.deepEqual(d.refsById.get(m.MASTER)!.map((r) => r.cell), [m.START.toLowerCase()]);
  assert.ok(d.attached.get(m.SCRIPT)!.includes(m.MASTER));
  const s = d.scripts.get(m.SCRIPT)!;
  srcMatch(s, /if \( OnDeath == 1 \)\s+if \( GetPCRank "Fighters Guild" >= 7 \)\s+PCRaiseRank\s+PCRaiseRank/i);
  assert.equal(m.SEAM_RANK - 1, 7, 'the faction: hook is 1-based');
});
