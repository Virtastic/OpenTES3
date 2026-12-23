// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// WHO STANDS IN THE TOWN: a crowd of characters at different places in the story, for the crowd bench (swarm.ts --story) and for
// counting phases without a server. Pure and seeded: character i of a mix is always the same person.
//
//   storyOf(i, plans, shares)  the quests character i has played, in order, each with the plan it played and the stages that plan writes
//   factsOf(story, ...)        what those stages changed in the world for them (core/quest-effects.ts, `/quest set ... effects`)
//
// `plans` is plans.json of tools/quest-plans.mjs; with --endings a quest has a plan for each way it can end, and characters differ in it.
//
// THE MIX IS AN ASSUMPTION. Nobody knows yet how far the players of a real evening are: the presets are three guesses.
// WHAT factsOf LEAVES OUT (as quest-effects.ts says): people a quest moves, locks set to a level, an enable whose base state is unknown, an
// effect whose record stands in the world more than once. So it gives fewer different worlds than the game would.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { planQuestEffects, type PhaseRefRow } from '../src/core/quest-effects';
import { buildEffectTables, type EffectTables } from '../src/phase/effectcheck';
import type { CellFacts, Fact } from '../src/phase/facts';

/** What the mix reads of a plan (tools/quest-plans.mjs). `quest` is there on the plan of another ending ("<quest>+<stage>"). */
export interface MixPlan { kind: string; id: string; quest?: string; line: string; class?: string; steps: { act?: string; stage?: number; cell?: string; seams?: { k: string; quest?: string; value?: number }[] }[] }
export type Phase = 'new' | 'middle' | 'far';
export interface Shares {
  new: number; middle: number; far: number; // of 100
  /** Of 100 characters, how many killed somebody who is in no quest, and at most how many such people each. 0 = nobody. */
  killers?: number; victims?: number;
}
export const MIXES: Record<string, Shares> = {
  'first-night': { new: 70, middle: 25, far: 5 },
  mixed: { new: 40, middle: 40, far: 20 },
  'old-world': { new: 20, middle: 40, far: 40 },
};
export interface Played { plan: string; quest: string; stage: number; stages: number[] }
export interface Story { stage: Phase; quests: Played[]; kills: { cellKey: string; refKey: string }[] }

/** A small seeded generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const HOUSES = new Set(['hlaalu', 'redoran', 'telvanni']);
const natural = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });
const questOf = (p: MixPlan): string => (p.quest ?? p.id).toLowerCase();
const stagesOf = (p: MixPlan): number[] => p.steps.flatMap((s) => (typeof s.stage === 'number' && s.stage > 0 ? [s.stage] : []));

/** The phase tables of a directory as the server has them: refs are numbered as on the wire (builtin.omwscripts is 0, so the scanner's file 0 is 1). */
export function mixTables(dir: string): { tables: EffectTables; refsById: (id: string) => readonly PhaseRefRow[]; people: { cellKey: string; refKey: string }[] } {
  const read = (f: string): unknown => JSON.parse(readFileSync(join(dir, f), 'utf8'));
  const wire = (r: string): string => { const [c, i, f] = r.split(':'); return `${c}:${i}:${Number(f) + 1}`; };
  const refs = read('phase-refs.json') as Record<string, Record<string, { id?: string; stages?: string[] }>>, by = new Map<string, PhaseRefRow[]>(), quest = new Set<string>();
  for (const [cellKey, rows] of Object.entries(refs)) for (const [r, row] of Object.entries(rows)) {
    quest.add(wire(r));
    if (row.id) by.set(row.id.toLowerCase(), [...(by.get(row.id.toLowerCase()) ?? []), { cellKey, refKey: wire(r), stages: (row.stages ?? []).map((x) => x.toLowerCase()) }]);
  }
  const people = Object.entries(read('actor-homes.json') as Record<string, Record<string, number>>).flatMap(([cellKey, rows]) => Object.keys(rows).map((r) => ({ cellKey, refKey: wire(r) }))).filter((p) => !quest.has(p.refKey));
  return { tables: buildEffectTables(read('phase-ref-effects.json') as Parameters<typeof buildEffectTables>[0]), refsById: (id) => by.get(id.toLowerCase()) ?? [], people };
}

interface Line { quests: string[] } // in the order they are played
interface Book { lines: Map<string, Line>; plans: Map<string, MixPlan[]>; needs: Map<string, string[]>; cells: Map<string, string[]> }
const books = new WeakMap<readonly MixPlan[], Book>();
/** The lines of the game, each quest after those its plans ask for. */
export function bookOf(plans: readonly MixPlan[]): Book {
  const known = books.get(plans);
  if (known) return known;
  const byQuest = new Map<string, MixPlan[]>(), needs = new Map<string, string[]>(), cells = new Map<string, string[]>(), of = new Map<string, string[]>();
  for (const p of plans) {
    if (p.kind !== 'quest' || p.class === 'unplayable' || stagesOf(p).length === 0) continue;
    const q = questOf(p);
    if (!byQuest.has(q)) { byQuest.set(q, []); of.set(p.line, [...(of.get(p.line) ?? []), q]); }
    byQuest.get(q)!.push(p);
    needs.set(q, [...new Set([...(needs.get(q) ?? []), ...p.steps.flatMap((s) => (s.seams ?? []).flatMap((x) => (x.k === 'journal' && x.quest && x.quest.toLowerCase() !== q ? [x.quest.toLowerCase()] : [])))])]);
    cells.set(q, [...new Set([...(cells.get(q) ?? []), ...p.steps.flatMap((s) => (s.cell ? [s.cell.toLowerCase()] : []))])]);
  }
  const lines = new Map<string, Line>();
  for (const [line, ids] of of) {
    const left = new Set(ids), out: string[] = [], open = new Set<string>();
    const visit = (q: string): void => {
      if (!left.has(q) || open.has(q)) return;
      open.add(q);
      // The main quest is named in its order (a1, a2, b1 ... c3); only within one part does a quest wait for a later name (a1_6 for a1_v).
      for (const n of [...(needs.get(q) ?? [])].sort(natural)) if (line !== 'main' || n.slice(0, 2) <= q.slice(0, 2)) visit(n);
      open.delete(q); left.delete(q); out.push(q);
    };
    for (const q of [...ids].sort(natural)) visit(q);
    lines.set(line, { quests: out });
  }
  const book = { lines, plans: byQuest, needs, cells };
  books.set(plans, book);
  return book;
}

/** Character `i` of the mix. `people`: whom a killer may have killed (outside quests); none given, nobody killed anybody. */
export function storyOf(i: number, plans: readonly MixPlan[], shares: Shares, o: { seed?: number; people?: readonly { cellKey: string; refKey: string }[] } = {}): Story {
  const book = bookOf(plans), rand = rng((o.seed ?? 1) * 1_000_003 + i * 7919), pick = <T>(a: readonly T[]): T => a[Math.floor(rand() * a.length)]!;
  for (let k = 0; k < 3; k++) rand();
  const total = shares.new + shares.middle + shares.far, at = rand() * total;
  const stage: Phase = at < shares.new ? 'new' : at < shares.new + shares.middle ? 'middle' : 'far';
  // How far along a line somebody of that kind is, and how much of the small quests they have done.
  const [lo, hi, side, guilds] = stage === 'new' ? [0, 0.08, 0.02, 1] : stage === 'middle' ? [0.08, 0.5, 0.12, 2] : [0.5, 1, 0.3, 3];
  const quests: Played[] = [], seen = new Set<string>();
  const play = (q: string, whole: boolean): void => {
    const ways = book.plans.get(q);
    if (!ways || quests.some((x) => x.quest === q)) return;
    const p = pick(ways), all = stagesOf(p), n = whole ? all.length : 1 + Math.floor(rand() * all.length);
    const stages = all.slice(0, n);
    quests.push({ plan: p.id, quest: q, stage: Math.max(...stages), stages });
    for (const c of book.cells.get(q) ?? []) seen.add(c);
  };
  const walk = (line: string): void => {
    const ids = book.lines.get(line)?.quests ?? [];
    const upTo = (lo + rand() * (hi - lo)) * ids.length, done = Math.floor(upTo);
    for (const q of ids.slice(0, done)) play(q, true);
    if (ids[done]) play(ids[done]!, false); // the one they are in the middle of
  };
  if (book.lines.has('main')) walk('main');
  const joinable = [...book.lines.keys()].filter((l) => l !== 'main' && l !== 'side').sort();
  let house = false;
  for (let g = stage === 'new' ? Math.floor(rand() * 2) : guilds; g > 0 && joinable.length; g--) {
    const line = joinable.splice(Math.floor(rand() * joinable.length), 1)[0]!;
    if (HOUSES.has(line)) { if (house) continue; house = true; }
    walk(line);
  }
  // Side quests: three times as likely where the character has been already.
  for (const q of book.lines.get('side')?.quests ?? []) {
    const been = (book.cells.get(q) ?? []).some((c) => seen.has(c));
    if (rand() < side * (been ? 1.5 : 0.5)) play(q, rand() < 0.7);
  }
  const kills: Story['kills'] = [], people = o.people ?? [];
  if (people.length && rand() * 100 < (shares.killers ?? 0)) for (let n = 1 + Math.floor(rand() * (shares.victims ?? 1)); n > 0; n--) kills.push({ ...pick(people) });
  return { stage, quests, kills };
}

/** The character's own world after that story. Only the stages of the plan they played count: the other ending's dead are alive for them. */
export function factsOf(story: Story, tables: EffectTables, refsById: (id: string) => readonly PhaseRefRow[]): Record<string, CellFacts> {
  const facts: Record<string, CellFacts> = {};
  const put = (cell: string, ref: string, f: Fact | undefined): void => {
    if (f) { (facts[cell] ??= {})[ref] = f; return; }
    if (!facts[cell]) return;
    delete facts[cell]![ref];
    if (Object.keys(facts[cell]!).length === 0) delete facts[cell];
  };
  for (const q of story.quests) {
    const mine = byQuest(tables).get(q.quest);
    if (!mine) continue;
    const been = new Set(q.stages);
    const byOpTarget = new Map(mine.map(([k, ls]) => [k, ls.filter((l) => l.index !== undefined && been.has(l.index))] as const));
    for (const c of planQuestEffects({ ...tables, byOpTarget }, refsById, facts, q.quest, q.stage).changes) put(c.cellKey, c.refKey, c.fact);
  }
  for (const k of story.kills) put(k.cellKey, k.refKey, { t: 'dead' });
  return facts;
}
type Listings = EffectTables['byOpTarget'] extends ReadonlyMap<string, infer L> ? L : never;
const indexed = new WeakMap<EffectTables, Map<string, [string, Listings][]>>();
function byQuest(tables: EffectTables): Map<string, [string, Listings][]> {
  let m = indexed.get(tables);
  if (!m) {
    m = new Map();
    for (const [k, ls] of tables.byOpTarget) for (const q of new Set(ls.map((l) => l.quest))) if (q !== undefined) m.set(q, [...(m.get(q) ?? []), [k, ls.filter((l) => l.quest === q) as unknown as Listings]]);
    indexed.set(tables, m);
  }
  return m;
}
