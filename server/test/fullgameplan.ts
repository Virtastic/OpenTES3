// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: shared checks for the full-game scenarios' plan tests (s1140-s1159 and on). A scenario
// clicks INFO ids read from the retail masters; a wrong id or a line that writes another stage
// makes a harness run fail after an hour of baking. Each plan test pins, without a browser:
//   - the scenario's shape: one file of that id, a JOURNEY.md row, node-checkable source;
//   - on the retail masters (skipped without them): that every INFO id the source quotes is a line
//     of the topic, speaker, filter and result its LINES table says, and no other id is quoted;
//   - where the scenario moves a player beside an NPC, that the NPC stands there in the masters.
// Not a test file (no .test.ts): imported by the sNNNNplan.test.ts files.
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = join(process.cwd(), '..');
export const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
/** play/mwdata (gitignored) or OMW_MWDATA; undefined without Morrowind.esm. */
export const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
export const hasMaster = (name: string) => !!MW && existsSync(join(MW, name));

export type Cond = { type: string; fn: string; cmp: string; name: string; value: number | null };
export type Info = { id: string; actor?: string; faction?: string; rank?: number; cell?: string; pcFaction?: string; result: string; text: string; conds: Cond[] };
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
    for (const re of want.result ?? []) srcMatch(info.result, re, `INFO ${id} (${want.why}): result ${JSON.stringify(info.result)}`);
    if (want.cond) assert.ok(want.cond(info.conds), `INFO ${id} (${want.why}) lacks its filter: ${JSON.stringify(info.conds)}`);
    if (want.text) srcMatch(info.text, want.text, `INFO ${id} (${want.why}): text ${JSON.stringify(info.text.slice(0, 160))}`);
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
export type Said = {
  journal?: Record<string, number>; globals?: Record<string, number>; items?: Record<string, number>; choice?: number;
  fns?: Record<number, number>; locals?: Record<string, number>; dead?: Record<string, number>;
  /** The PC's faction and 0-based rank, for lines with a PC faction filter (INFO DATA's PC rank). */
  pcFaction?: string; pcRank?: number;
  /** The speaker's disposition towards the PC, for lines with a disposition floor. */
  disposition?: number;
};
const CMPS: ((a: number, b: number) => boolean)[] = [(a, b) => a === b, (a, b) => a !== b, (a, b) => a > b, (a, b) => a >= b, (a, b) => a < b, (a, b) => a <= b];

type InfoData = { pcRank: number; race: string; cls: string; sex: number; disp: number };
let infoDataCache: Map<string, InfoData> | null = null;
/** INFO id -> what scan-quests.mjs does not keep: the PC rank its DATA asks for (0-based, -1
 *  none), the speaker race, class and sex filters. */
async function infoData(): Promise<Map<string, InfoData>> {
  if (infoDataCache) return infoDataCache;
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string; sub: (r: unknown, k: string) => Buffer | undefined };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  infoDataCache = new Map();
  for (const f of defaultContentList(MW!)) for (const r of readRecords(f)) {
    if (r.type !== 'INFO') continue;
    const d = sub(r, 'DATA');
    infoDataCache.set(zstr(sub(r, 'INAM')), {
      pcRank: d && d.length >= 11 ? d.readInt8(10) : -1, sex: d && d.length >= 10 ? d.readInt8(9) : -1, disp: d && d.length >= 8 ? d.readInt32LE(4) : 0,
      race: zstr(sub(r, 'RNAM')).toLowerCase(), cls: zstr(sub(r, 'CNAM')).toLowerCase(),
    });
  }
  return infoDataCache;
}
type Npc = { id: string; race: string; cls: string; faction?: string; rank: number; female: boolean };
let npcCache: Map<string, Npc> | null = null;
async function npcRecord(id: string): Promise<Npc> {
  if (!npcCache) {
    const { loadExtras } = await import('../tools/quest-plans.mjs' as string) as { loadExtras: (f: string[]) => { npcs: Map<string, Npc> } };
    const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
    npcCache = loadExtras(defaultContentList(MW!)).npcs;
  }
  const n = npcCache.get(id);
  assert.ok(n, `no NPC record ${id}`);
  return n;
}
/** The locals the speaker's own script declares (lower case). */
async function speakerLocals(id: string): Promise<Set<string>> {
  const db = await retailDb() as unknown as { scripts: Map<string, string>; attached: Map<string, string[]> };
  for (const [sid, objs] of db.attached) if (objs.includes(id)) {
    const text = String(db.scripts.get(sid) ?? '').replace(/;.*$/gm, '');
    return new Set([...text.matchAll(/^\s*(?:short|long|float)\s+(\w+)/gim)].map((m) => m[1]!.toLowerCase()));
  }
  return new Set();
}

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

/** The first line of `topic` that `actor` (an NPC record) says to a character in state `s`, in the
 *  engine's order (mwdialogue/filter.cpp): the speaker filters (id, race, class, faction and rank,
 *  sex, cell; the Not* conditions; NotLocal against the speaker's script), the PC faction and rank,
 *  then the conditions. A function condition the state does not give (`fns`) fails the call, naming
 *  the line: the test must say what the character reads. `cell` is the speaker's cell (lower case). */
export async function firstLine(topic: string, actor: string, s: Said & { cell?: string } = {}): Promise<string | undefined> {
  const npc = await npcRecord(actor);
  const locals = await speakerLocals(actor);
  const data = await infoData();
  for (const i of await engineOrder(topic)) {
    const x = data.get(i.id)!;
    if (i.actor && i.actor !== actor) continue;
    if (x.race && x.race !== npc.race) continue;
    if (x.cls && x.cls !== npc.cls) continue;
    if (x.sex === 0 && npc.female) continue;
    if (x.sex === 1 && !npc.female) continue;
    if (i.faction && (i.faction !== npc.faction || (i.rank ?? -1) > npc.rank)) continue;
    if (i.cell && !(s.cell ?? '').startsWith(i.cell)) continue;
    // The Not* conditions are inverted booleans (selectwrapper.cpp Type_Inverted): no comparison.
    const speakerOk = i.conds.every((c) => {
      if (c.type === '7') return npc.id !== c.name;
      if (c.type === '8') return npc.faction !== c.name;
      if (c.type === '9') return npc.cls !== c.name;
      if (c.type === 'A') return npc.race !== c.name;
      if (c.type === 'B') return !(s.cell ?? '').startsWith(c.name);
      // NotLocal: !(the speaker's script declares it AND its value compares true).
      if (c.type === 'C') return !(locals.has(c.name) && CMPS[Number(c.cmp)]!(s.locals?.[c.name] ?? 0, Number(c.value ?? 0)));
      return true;
    });
    if (!speakerOk) continue;
    if (x.disp > 0) {
      assert.ok(s.disposition !== undefined, `INFO ${i.id} of "${topic}" asks for disposition ${x.disp}: give the state a disposition`);
      if (s.disposition! < x.disp) continue;
    }
    if (i.pcFaction) {
      assert.ok(s.pcFaction !== undefined, `INFO ${i.id} of "${topic}" filters on the PC's faction (${i.pcFaction}): give the state a pcFaction`);
      if (i.pcFaction !== s.pcFaction || (s.pcRank ?? 0) < x.pcRank) continue;
    }
    const pass = i.conds.every((c) => {
      if ('789ABC'.includes(c.type)) return true;
      const cmp = CMPS[Number(c.cmp)]!, v = Number(c.value ?? 0);
      if (c.type === '4') return cmp(s.journal?.[c.name] ?? 0, v);
      if (c.type === '2') return cmp(s.globals?.[c.name] ?? 0, v);
      if (c.type === '5') return cmp(s.items?.[c.name] ?? 0, v);
      if (c.type === '3') return locals.has(c.name) && cmp(s.locals?.[c.name] ?? 0, v); // filter.cpp: no such local, no match
      if (c.type === '6') return cmp(s.dead?.[c.name] ?? 0, v);
      if (c.type === '1' && Number(c.fn) === 50) return s.choice !== undefined && cmp(s.choice, v);
      if (c.type === '1' && s.fns?.[Number(c.fn)] !== undefined) return cmp(s.fns[Number(c.fn)]!, v);
      assert.fail(`INFO ${i.id} of "${topic}": filter ${JSON.stringify(c)} is not judged by firstLine`);
    });
    if (pass) return i.id;
  }
  return undefined;
}
