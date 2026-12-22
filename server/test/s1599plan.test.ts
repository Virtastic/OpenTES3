// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 191 (OT3-1681): s1599 (the vampire onset raises, unflagged). This pins, without a browser, its shape, its verdicts and,
// on the retail masters (skipped without them), the records, the cell and the script lines it relies on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const F = join(DIR, 's1599-vampire-onset-raises-unflagged.mjs');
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

test('s1599: one file, in JOURNEY.md, managed peer, retail skip', { skip }, () => {
  const name = F.split('/').pop()!;
  assert.deepEqual(readdirSync(DIR).filter((x) => x.startsWith('s1599-')), [name]);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), new RegExp(`^\\| s1599 \\| ${name.replace(/\./g, '\\.')} \\|`, 'm'));
  const s = readFileSync(F, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /if \(!RETAIL\)/);
});

type M = { START: string; NPC: string; ONSET: string; SIGNAL: number;
  statFlags: (e: object[], n: string) => object[]; onsetLanded: (a: number, b: number) => string | null };

test('s1599 verdicts: a raise past the signal is the onset; only A\'s stat kinds count', { skip }, async () => {
  const m = await import(F) as M;
  assert.equal(m.onsetLanded(40, 60), null);
  assert.ok(m.onsetLanded(40, 40 + m.SIGNAL));
  assert.ok(m.onsetLanded(NaN, 60));
  const ev = [{ player: 'a', kind: 'stat_raise' }, { player: 'a', kind: 'attr_no_level' }, { player: 'a', kind: 'inventory_gold' }, { player: 'b', kind: 'stat_raise' }];
  assert.equal(m.statFlags(ev, 'a').length, 2);
});

test('s1599 on the retail masters: Arrille in the cell, the onset adds the two abilities', { skip: retail }, async () => {
  const d = await db();
  const m = await import(F) as M;
  assert.deepEqual(d.refsById.get(m.NPC)!.map((r) => r.cell), [m.START.toLowerCase()]);
  const s = d.scripts.get(m.ONSET)!;
  srcMatch(s, /Player->AddSpell, "Vampire Attributes"/);
  srcMatch(s, /Player->AddSpell, "Vampire Skills"/);
  assert.equal(d.spellTypes.get('vampire attributes'), 1, 'an ability');
  assert.equal(d.spellTypes.get('vampire skills'), 1, 'an ability');
});
