// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (phases part 2): s1750 (two friends at different stages of A1_6 in the St. Olms
// Waistworks) clicks and names INFO ids and a placed ref read from Morrowind.esm. A wrong one
// fails a harness run after an hour of baking; this pins them without a browser (mqplans' pattern).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = 's1750-friends-two-stages-one-cell.mjs';
const skip = existsSync(join(DIR, FILE)) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const noData = skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata');

type Cond = { type: string; name: string; cmp: string; value: number | null };
type Info = { actor?: string; result: string; conds: Cond[] };
type Db = { dials: Map<string, { infos: Map<string, Info> }>; placed: Map<string, { id: string; cell: string; pos?: [number, number, number] }> };

const mod = async () => await import(pathToFileURL(join(DIR, FILE)).href) as { INFO: { duvianus: string; lie: string; agentGone: string }; DUVIANUS_REF: { ref: string; cell: string; pos: number[] } };

test('s1750: one scenario of that id, a JOURNEY.md row, a managed peer', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => f.startsWith('s1750-')), [FILE]);
  srcMatch(readFileSync(join(DIR, FILE), 'utf8'), /export const managedPeer = true/);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /^\| s1750 \| s1750-friends-two-stages-one-cell\.mjs \|/m);
});

test('s1750 on the retail masters: the lines, their stages, and Duvianus where the run stands', { skip: noData }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (f: string[]) => Db };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const d = load(defaultContentList(MW!));
  const { INFO, DUVIANUS_REF } = await mod();
  assert.deepEqual(Object.keys(INFO).sort(), ['agentGone', 'duvianus', 'lie']);
  const duv = d.dials.get('addhiranirr')?.infos.get(INFO.duvianus);
  assert.equal(duv?.actor, 'duvianus platorius');
  srcMatch(duv!.result, /Choice,?\s*"\[Lie\.\][^"]*",\s*1/i, 'choice 1 is the lie');
  assert.ok(duv!.conds.some((c) => c.name === 'a1_6_addhiranirrinformant' && c.cmp === '3' && c.value === 12), 'A1_6 >= 12');
  const lie = d.dials.get('addhiranirr')?.infos.get(INFO.lie);
  assert.equal(lie?.actor, 'duvianus platorius');
  srcMatch(lie!.result, /Journal,?\s*"A1_6_AddhiranirrInformant",\s*15\b/i);
  const gone = d.dials.get('greeting 5')?.infos.get(INFO.agentGone);
  assert.equal(gone?.actor, 'addhiranirr');
  srcMatch(gone!.result, /Journal,?\s*"A1_6_AddhiranirrInformant",\s*30\b/i);
  srcMatch(gone!.result, /"Duvianus Platorius"->disable/i, 'the line s1750 seams disables Duvianus');
  const placed = d.placed.get(DUVIANUS_REF.ref);
  assert.equal(placed?.id, 'duvianus platorius');
  assert.equal(placed?.cell, DUVIANUS_REF.cell);
  const [x, y, z] = placed!.pos!;
  assert.ok(Math.hypot(x - DUVIANUS_REF.pos[0]!, y - DUVIANUS_REF.pos[1]!, z - DUVIANUS_REF.pos[2]!) < 3, `Duvianus stands at ${placed!.pos}`);
  // A15 (B's stage) does not disable him: only 30 does (B keeps seeing him).
  assert.ok(!/disable/i.test(lie!.result));
});
