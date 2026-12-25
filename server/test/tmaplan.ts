// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: shared pieces of the plan tests of s1160-s1179 (the Temple, the Morag Tong and the
// Ashlanders for two players). A scenario's clicks name INFO ids, records and landings read from
// Morrowind.esm; a wrong one makes a harness run fail after an hour of baking. These read the
// retail masters (play/mwdata or OMW_MWDATA; every test using them skips without) through the
// same tools the scanner and the matrix planner use. Not a test file itself.
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = join(process.cwd(), '..');
export const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
export const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
/** node:test skip value for a scenario file: false when it is here. */
export const skipUnless = (file: string): string | false => (existsSync(join(DIR, file)) ? false : 'wasm-build/ is not in this build context');
/** node:test skip value for a retail check. */
export const skipRetail = (file: string): string | false => skipUnless(file) || (MW ? false : 'no retail Morrowind.esm under play/mwdata');
export const src = (file: string) => readFileSync(join(DIR, file), 'utf8');

/** The scenario's shape every s116x/s117x shares: one file of that id, a JOURNEY.md row, the managed peer. */
export function shape(file: string) {
  const id = file.split('-')[0]!;
  assert.deepEqual(readdirSync(DIR).filter((f) => f.split('-')[0] === id), [file], `the id ${id} is used by exactly one scenario`);
  const s = src(file);
  srcMatch(s, /export const managedPeer = true/, 'the quest NPCs are the sim peer\'s');
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  assert.ok(journey.split('\n').some((l) => l.startsWith(`| ${id} | ${file} |`)), `JOURNEY.md has the ${id} row`);
  return s;
}

export type Cond = { type: string; fn: string; cmp: string; name: string; value: number | null };
export type Info = { id: string; actor?: string; faction?: string; rank: number; pcFaction?: string; result: string; conds: Cond[] };
export type Db = {
  dials: Map<string, { infos: Map<string, Info> }>;
  scripts: Map<string, string>;
  attached: Map<string, string[]>;
  refsById: Map<string, { refKey: string; cell: string }[]>;
  placed: Map<string, { id: string; cell: string; pos?: number[] }>;
};
export type Step = { act: string; stage?: number; npc?: string; cell?: string; topic?: string | null; expectInfo?: string; sameInfo?: string[]; choices?: { n: number; expectInfo: string }[]; seams?: { k: string; id?: string; rank?: number; quest?: string; value?: number; npc?: string }[] };
export type Plan = { id: string; kind: string; steps: Step[] };

let cached: { files: string[]; db: Db } | null = null;
/** The retail load order and its scanner view (load()), read once per test process. */
export async function retail(): Promise<{ files: string[]; db: Db }> {
  if (cached) return cached;
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (f: string[]) => Db };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const files = defaultContentList(MW!);
  cached = { files, db: load(files) };
  return cached;
}
/** The matrix planner's plans for the quests `re` selects. */
export async function plansOf(re: RegExp): Promise<Plan[]> {
  const { buildPlans } = await import('../tools/quest-plans.mjs' as string) as { buildPlans: (f: string[], o: object) => { plans: Plan[] } };
  return buildPlans((await retail()).files, { quests: re }).plans;
}

/** INFO `id` of `topic`, asserted present (and said by `actor` when given). */
export function infoOf(db: Db, topic: string, id: string, actor?: string): Info {
  const info = db.dials.get(topic.toLowerCase())?.infos.get(id);
  assert.ok(info, `INFO ${id} is not in the topic "${topic}"`);
  if (actor !== undefined) assert.equal(info.actor, actor, `INFO ${id} of "${topic}" is said by ${info.actor}, not ${actor}`);
  return info;
}
/** Each regex matches the INFO's result script. */
export function resultHas(info: Info, ...res: RegExp[]) {
  for (const re of res) srcMatch(info.result, re, `INFO ${info.id}: result ${JSON.stringify(info.result)}`);
}
/** The INFO filters on `name` (a journal, item, local, dead count ...) with `value` (any value when undefined). */
export function filters(info: Info, name: string, value?: number) {
  assert.ok(info.conds.some((c) => c.name === name.toLowerCase() && (value === undefined || c.value === value)),
    `INFO ${info.id} has no filter on ${name}${value === undefined ? '' : ` = ${value}`}: ${JSON.stringify(info.conds)}`);
}
/** Every expectInfo: '<id>' and every quoted id in an INFO table of the scenario, in source order. */
export const expectedIds = (s: string) => [...s.matchAll(/expectInfo: '(\d+)'/g)].map((m) => m[1]!);

/** The script attached to object `rec` (scan-quests attached: script id -> [object ids]). */
export function scriptOn(db: Db, rec: string): string {
  for (const [sid, objs] of db.attached) if (objs.includes(rec.toLowerCase())) return String(db.scripts.get(sid) ?? '');
  assert.fail(`no script is attached to ${rec}`);
}
/** The placed refs of `rec` as { cell, pos }. */
export function placesOf(db: Db, rec: string) {
  return (db.refsById.get(rec.toLowerCase()) ?? []).map((r) => db.placed.get(r.refKey)!).filter(Boolean);
}
export const gridOf = (x: number, y: number) => `${Math.floor(x / 8192)},${Math.floor(y / 8192)}`;
/** The cell a scriptMove/jump line lands in: an interior's name (lower case) or the exterior grid. */
export function landingOf(line: string): { cell: string; pos: number[] } {
  const m = /Position(Cell)?\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+-?[\d.]+(?:\s+"([^"]+)")?/i.exec(line);
  assert.ok(m, `not a Position/PositionCell line: ${line}`);
  const pos = [Number(m[2]), Number(m[3]), Number(m[4])];
  return { cell: m[1] ? m[5]!.toLowerCase() : gridOf(pos[0]!, pos[1]!), pos };
}
/** A ref of `rec` is loaded around the landing: the same interior, or the landing's 3x3 outdoors. */
export function loadedAt(db: Db, rec: string, landing: { cell: string }) {
  const places = placesOf(db, rec);
  assert.ok(places.length > 0, `${rec} is not placed anywhere`);
  const ext = /^-?\d+,-?\d+$/.test(landing.cell);
  const near = (cell: string) => {
    if (!ext) return cell === landing.cell;
    if (!/^-?\d+,-?\d+$/.test(cell)) return false;
    const [x, y] = cell.split(',').map(Number), [lx, ly] = landing.cell.split(',').map(Number);
    return Math.abs(x! - lx!) <= 1 && Math.abs(y! - ly!) <= 1;
  };
  assert.ok(places.some((p) => near(p.cell)), `no ${rec} is loaded around the landing ${landing.cell} (placed in ${places.map((p) => p.cell).join(', ')})`);
}
