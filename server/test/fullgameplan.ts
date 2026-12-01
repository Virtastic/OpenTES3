// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1030: shared checks for the full-game scenarios' plan tests (s1140-s1159 and on). A scenario
// clicks INFO ids read from the retail masters; a wrong id or a line that writes another stage
// makes a harness run fail after an hour of baking. Each plan test pins, without a browser:
//   - the scenario's shape: one file of that id, a JOURNEY.md row, node-checkable source;
//   - on the retail masters (skipped without them): that every INFO id the source quotes is a line
//     of the topic, speaker, filter and result its LINES table says, and no other id is quoted;
//   - where the scenario moves a player beside an NPC, that the NPC stands there in the masters.
// Not a test file (no .test.ts): imported by the sNNNNplan.test.ts files.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = join(process.cwd(), '..');
export const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
/** play/mwdata (gitignored) or OMW_MWDATA; undefined without Morrowind.esm. */
export const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
export const hasMaster = (name: string) => !!MW && existsSync(join(MW, name));

export type Cond = { type: string; fn: string; cmp: string; name: string; value: number | null };
export type Info = { id: string; actor?: string; faction?: string; pcFaction?: string; result: string; text: string; conds: Cond[] };
export type Db = { dials: Map<string, { type: number; infos: Map<string, Info> }>; placed: Map<string, { id: string; cell: string; pos?: number[] }> };

/** What one quoted INFO must be. `actor` null: a line any speaker may say (a class or race
 *  filter), `result` regexes on its script, `cond` on its filters, `text` on what it says. */
export type Line = { topic: string; actor: string | null; result?: RegExp[]; cond?: (c: Cond[]) => boolean; text?: RegExp; why: string };

/** Skip reason for the shape test (the scenario is absent from a server-only build context). */
export const skipShape = (file: string) => (existsSync(join(DIR, file)) ? false : 'wasm-build/ is not in this build context');
/** Skip reason for the retail tests. */
export const skipRetail = (file: string, master = 'Morrowind.esm') => skipShape(file) || (hasMaster(master) ? false : `no retail ${master} under play/mwdata`);

export const source = (file: string) => readFileSync(join(DIR, file), 'utf8');

/** One scenario of this id, and its JOURNEY.md row. */
export function checkShape(id: string, file: string): string {
  assert.deepEqual(readdirSync(DIR).filter((f) => f.startsWith(`${id}-`)), [file], `the id ${id} is used by exactly one scenario`);
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  assert.ok(journey.split('\n').some((l) => l.startsWith(`| ${id} | ${file} |`)), `JOURNEY.md has the ${id} row`);
  return source(file);
}

/** Every INFO id the source quotes: a string of 6+ digits in quotes (expectInfo, greets, lists). */
export const quotedIds = (src: string) => [...new Set([...src.matchAll(/'(\d{6,})'/g)].map((m) => m[1]!))];

let dbCache: Db | null = null;
export async function retailDb(): Promise<Db> {
  if (dbCache) return dbCache;
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => Db };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  dbCache = load(defaultContentList(MW!));
  return dbCache;
}

/** Every quoted id is pinned and every pinned id is quoted; each is the line LINES says. */
export async function checkLines(src: string, lines: Record<string, Line>): Promise<void> {
  const db = await retailDb();
  assert.deepEqual(quotedIds(src).sort(), Object.keys(lines).sort(), 'the scenario quotes exactly the pinned INFO ids');
  for (const [id, want] of Object.entries(lines)) {
    const info = db.dials.get(want.topic)?.infos.get(id);
    assert.ok(info, `INFO ${id} (${want.why}) is not in the topic "${want.topic}"`);
    assert.equal(info.actor ?? null, want.actor, `INFO ${id} (${want.why}) is said by ${info.actor}, not ${want.actor}`);
    for (const re of want.result ?? []) assert.match(info.result, re, `INFO ${id} (${want.why}): result ${JSON.stringify(info.result)}`);
    if (want.cond) assert.ok(want.cond(info.conds), `INFO ${id} (${want.why}) lacks its filter: ${JSON.stringify(info.conds)}`);
    if (want.text) assert.match(info.text, want.text, `INFO ${id} (${want.why}): text ${JSON.stringify(info.text.slice(0, 160))}`);
  }
}

/** A journal filter on `quest` with comparison `cmp` (0 = '=', 1 '!=', 2 '>', 3 '>=', 4 '<', 5 '<=') and value. */
export const journalCond = (quest: string, cmp: number, value: number) => (cs: Cond[]) =>
  cs.some((c) => c.type === '4' && c.name === quest && c.cmp === String(cmp) && c.value === value);
/** A Choice filter (function 50) of value n. */
export const choiceCond = (n: number) => (cs: Cond[]) => cs.some((c) => c.type === '1' && Number(c.fn) === 50 && c.value === n);
export const both = (...fs: ((c: Cond[]) => boolean)[]) => (cs: Cond[]) => fs.every((f) => f(cs));

/** Where `npc` is placed in the masters (its first ref): cell key and position. */
export async function placedAt(npc: string): Promise<{ cell: string; pos: number[] }> {
  const db = await retailDb();
  for (const p of db.placed.values()) if (p.id === npc) return { cell: p.cell, pos: (p.pos ?? [0, 0, 0]).map((n) => Math.round(n)) };
  assert.fail(`${npc} is placed nowhere in the masters`);
}

/** The PositionCell lines the scenario writes put the player within `near` units of the NPC the
 *  line is named for: `{ npc, cell, x, y }` from the scenario's own table. */
export async function checkBeside(spots: { npc: string; cell: string; x: number; y: number }[], near = 200): Promise<void> {
  for (const s of spots) {
    const at = await placedAt(s.npc);
    assert.equal(at.cell, s.cell.toLowerCase(), `${s.npc} stands in ${at.cell}, not ${s.cell}`);
    const d = Math.hypot(at.pos[0]! - s.x, at.pos[1]! - s.y);
    assert.ok(d <= near, `the spot (${s.x}, ${s.y}) is ${Math.round(d)} u from ${s.npc} at ${JSON.stringify(at.pos)}`);
  }
}

type PlanStep = { stage: number; npc?: string; topic?: string; expectInfo?: string; choices?: { n: number; expectInfo: string }[] };
/** The matrix planner's steps for the quests `re` matches (quest-plans.mjs, the engine's INFO order). */
export async function plannerSteps(re: RegExp): Promise<(quest: string, stage: number) => PlanStep | undefined> {
  const { buildPlans } = await import('../tools/quest-plans.mjs' as string) as { buildPlans: (f: string[], o: object) => { plans: { id: string; steps: PlanStep[] }[] } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const plans = buildPlans(defaultContentList(MW!), { quests: re }).plans;
  return (quest, stage) => plans.find((p) => p.id === quest)?.steps.find((s) => s.stage === stage);
}

/** A character's state as far as firstLine judges filters: journal indexes, globals, items held,
 *  the menu choice just made, function values (by function number: 15 PC Blunt Weapon, ...), the
 *  speaker's locals. Names lower case. A filter of another kind fails the call: the test names it. */
export type Said = { journal?: Record<string, number>; globals?: Record<string, number>; items?: Record<string, number>; choice?: number; fns?: Record<number, number>; locals?: Record<string, number> };
const CMPS: ((a: number, b: number) => boolean)[] = [(a, b) => a === b, (a, b) => a !== b, (a, b) => a > b, (a, b) => a >= b, (a, b) => a < b, (a, b) => a <= b];

let orderCache: Map<string, { list: string[] }> | null = null;
/** The INFOs of `topic` in the ENGINE's order (quest-plans.mjs loadExtras, ESM::InfoOrder). */
export async function engineOrder(topic: string): Promise<Info[]> {
  const db = await retailDb();
  if (!orderCache) {
    const { loadExtras } = await import('../tools/quest-plans.mjs' as string) as { loadExtras: (f: string[]) => { order: Map<string, { list: string[] }> } };
    const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
    orderCache = loadExtras(defaultContentList(MW!)).order;
  }
  const infos = db.dials.get(topic)?.infos;
  assert.ok(infos, `no topic "${topic}"`);
  const out: Info[] = [];
  for (const id of orderCache.get(topic)?.list ?? []) if (infos.has(id)) out.push(infos.get(id)!);
  for (const [id, i] of infos) if (!out.some((x) => x.id === id)) out.push(i);
  return out;
}

/** The first line of `topic` that `actor` says to a character in state `s`, in the engine's order:
 *  lines of another speaker are skipped, a line with no speaker must carry no speaker filter the
 *  caller has not judged (its race/class are not loaded here: such a line fails the call unless
 *  `anyone` lists it as one this speaker does not say). */
export async function firstLine(topic: string, actor: string, s: Said, { anyone = [] as string[] } = {}): Promise<string | undefined> {
  for (const i of await engineOrder(topic)) {
    if (i.actor && i.actor !== actor) continue;
    if (!i.actor && anyone.includes(i.id)) continue;
    assert.ok(i.actor, `INFO ${i.id} of "${topic}" names no speaker: judge it (anyone) before relying on firstLine`);
    assert.ok(!i.pcFaction, `INFO ${i.id} of "${topic}" filters on the PC's faction (${i.pcFaction}): firstLine does not judge it`);
    const pass = i.conds.every((c) => {
      const cmp = CMPS[Number(c.cmp)]!, v = Number(c.value ?? 0);
      if (c.type === '4') return cmp(s.journal?.[c.name] ?? 0, v);
      if (c.type === '2') return cmp(s.globals?.[c.name] ?? 0, v);
      if (c.type === '5') return cmp(s.items?.[c.name] ?? 0, v);
      if (c.type === '3') return cmp(s.locals?.[c.name] ?? 0, v);
      if (c.type === '1' && Number(c.fn) === 50) return s.choice !== undefined && cmp(s.choice, v);
      if (c.type === '1' && s.fns?.[Number(c.fn)] !== undefined) return cmp(s.fns[Number(c.fn)]!, v);
      assert.fail(`INFO ${i.id} of "${topic}": filter ${JSON.stringify(c)} is not judged by firstLine`);
    });
    if (pass) return i.id;
  }
  return undefined;
}
