// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 137 (OT3-1607): s1561 has two friends harvest one plant in Seyda Neen and one
// rest 30 days. This pins, without a browser, the scenario's shape and, on the retail masters
// (skipped without them), the plant record, its levelled list and its one placed ref in -2,-9.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1561-plant-rolled-per-friend.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));

test('s1561: one scenario of that id, a frozen clock, a 30-day rest in parts under the cap, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1561-/.test(f)), ['s1561-plant-rolled-per-friend.mjs']);
  const s = readFileSync(FILE, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /scale = 0/);
  srcMatch(s, /container\.organic_roll/);
  const parts = JSON.parse(/REST_PARTS = (\[[^\]]*\])/.exec(s)![1]!) as number[];
  assert.ok(parts.reduce((n, h) => n + h, 0) >= 720 && parts.every((h) => h <= 720), JSON.stringify(parts));
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /^\| s1561 \| s1561-plant-rolled-per-friend\.mjs \|/m);
  // The server logs the line the scenario reads.
  srcMatch(readFileSync(join(process.cwd(), 'src', 'core', 'worldstate.ts'), 'utf8'), /'container\.organic_roll'/);
});

test('s1561: the roll filter matches the plant under the re-keyed content index (c:266721:1 live, :0 in the tables)', { skip }, async () => {
  const m = await import('../../wasm-build/mp-scenarios/s1561-plant-rolled-per-friend.mjs' as string) as { isPlantRef?: (k: string) => boolean };
  assert.equal(typeof m.isPlantRef, 'function', 'the scenario filters rolls by an exact table key');
  assert.ok(m.isPlantRef!('c:266721:0') && m.isPlantRef!('c:266721:1'));
  assert.ok(!m.isPlantRef!('c:266722:1') && !m.isPlantRef!('c:2667211:1'));
});

test('s1561 on the retail masters: flora_bc_mushroom_03 rolls random_russula and stands once in -2,-9 at the scenario ref', { skip: skip || (MW ? false : 'no retail masters under play/mwdata') }, async () => {
  const s = readFileSync(FILE, 'utf8');
  const val = (name: string) => new RegExp(`export const ${name} = '([^']*)'`).exec(s)![1]!;
  const { load, organicLoot } = await import('../tools/scan-quests.mjs' as string) as {
    load: (files: string[]) => { placed: Map<string, { id: string; cell: string }>; organic: Set<string>; contItems: Map<string, [number, string][]>; levItems: Map<string, unknown> };
    organicLoot: (...a: unknown[]) => { lists: Record<string, { cn: number; e: [string, number][] }>; conts: Record<string, [number, string][]>; refs: Record<string, Record<string, string>> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const db = load(defaultContentList(MW!));
  const loot = organicLoot(db.placed, db.organic, db.contItems, db.levItems);
  const plant = val('PLANT'), list = val('LIST'), cell = val('CELL'), ref = val('PLANT_REF');
  assert.deepEqual(loot.conts[plant], [[1, list]]);
  const l = loot.lists[list]!;
  assert.ok(l.cn > 0 && l.cn < 100, `chance-none ${l.cn}: both outcomes possible`);
  assert.deepEqual(l.e.map(([id]) => id), ['ingred_russula_01']);
  const here = Object.entries(loot.refs[cell] ?? {}).filter(([, id]) => id === plant).map(([k]) => k);
  assert.deepEqual(here, [ref], 'one such plant in the cell, so chest:adopt finds the same one for both friends');
});
