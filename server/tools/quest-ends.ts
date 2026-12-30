// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: IS THERE ALWAYS A WAY TO THE END? One reckoning over the quest tables, quest by quest. Two friends have the same quest; each does
// whatever lines and scripts let them, in any order, and party credit hands on what THIS TREE's server hands on (January's: the
// Christmas release has neither finding 2587 nor 2589, so its players can meet more than is printed here). For every state one of them can get into, also who joined late and far behind: can they finish
// the quest ALONE from there? Printed are the dead ends, with the shortest way into them, and what was not judged: a quest the model cannot finish for a
// player alone (one of its rules is missing, or the game's own dead end) says nothing about friends, so it is named and never counts as clean.
//
//   npx tsx tools/quest-ends.ts <Data Files> [--part main|faction|side] [--quest a,b] [--hold-steps] [--no-laid] [--gaps]
//     --hold-steps  [rules] partyHoldSteps on       --no-laid  without finding 2589     --gaps  also the stages it does not judge
//
// A STATE is the quest's stage and the side facts the quest asks for and hardly anything else gives:
//   thing:x   a thing that only this quest's own lines and scripts hand out (or lay somewhere). What is also placed, sold or carried counts as had.
//   topic:t   a topic that only this quest's own lines teach
//   here:p    somebody hidden at first and shown by this quest
//   dead:p    somebody whose death a line or a script asks for
//   runs:s    a script that only this quest starts
// and an open menu (finding 436). WHAT CREDIT DOES is not written here: the stage and the things come from the server's own Quests
// (test/creditserver.ts), who is shown from phase/stageenable.ts, topics, scripts and deaths from the same tables the server hands on from.
// One rule is repeated here because it stands inside server.ts: what a credited line lays into a chest (finding 2589).
//
// WHY ONE STATE AT A TIME IS ENOUGH FOR TWO: whoever does not play stands still, so each friend can be in any state either can reach while the other
// is in any other. All pairs of (who writes, who is given) are tried, which is never too few, sometimes too many.
//
// WHAT IS NOT IN IT, so a clean run does not say more than it can: other quests (their stages count as met: BM_SadSeer and BM_CariusGone of finding 1604 are
// not seen), liking, rank, level, sex, money, globals and script variables (met), hours and places (met), a greeting that ends the talk, a person led away or taken away
// by a line, a script that has stopped (it counts as running), counts (one of a thing, "enough" dead), a kill shared by sight, and every fault of the wire, the page or the save. What lies
// behind a dead end is told only once that one is mended. Each dead end is to be READ before it is called one.
import { pathToFileURL } from 'node:url';
import { ContentTable } from '../src/core/content-table';
import { buildEffectTables, type EffectTables } from '../src/phase/effectcheck';
import { missedGatedEnables, missedStageEnables, stageActRefs, stageEnableRefs } from '../src/phase/stageenable';
import { creditServer } from '../test/creditserver';

/** Dead ends that were read and are known: "quest:stage" -> why it is no new fault. Only with a finding or a reason. */
export const KNOWN: Readonly<Record<string, string>> = {};

type Cmp = 'eq' | 'ne' | 'gt' | 'ge' | 'lt' | 'le';
export type Cond = { k: 'stage' | 'thing' | 'dead'; id: string; cmp: Cmp; v: number } | { k: 'died' } | { k: 'choice'; v: number } | { k: 'open' };
export interface Stmt { op: string; ref: string | null; args: string[]; asked: Cond[] }

export interface Info { id: string; file: number; index: number; text: string; result: string; actor?: string; faction?: string; rank: number; cls?: string; cell?: string;
  pcFaction?: string; sex: number; pcRank: number; conds: { type: string; fn: string; cmp: string; name: string; value: number | null }[] }
export interface Dial { id: string; type: number; infos: Map<string, Info> }
/** What load() of scan-quests.mjs returns, as far as it is read here. */
export interface Db { dials: Map<string, Dial>; scripts: Map<string, string>; startup: Set<string>; attached: Map<string, string[]>; refsById: Map<string, unknown[]>;
  contItems: Map<string, [number, string][]>; actorItems: Map<string, [number, string][]>; levItems: Map<string, { e: [string, number][] }>; npcFaction: Map<string, string> }
export interface QuestRow { stages: number[]; branches?: number[]; kind?: string; name?: string }
export interface Tools { topicLinks: (db: Db, info: Info) => string[] }
/** `laid` false: without finding 2589. `menu` false: without finding 436 (for the test). */
export interface Rules { holdSteps?: boolean; laid?: boolean; menu?: boolean }
export interface DeadEnd { quest: string; stage: number; facts: string[]; lacks: string[]; way: string[]; known?: string }
/** `judged` false: the model finds no way to the end even for a player alone, so nothing is said of this quest. `alone`: the stages where a player alone can get
 *  stuck in the model; `gaps`: the stages a friend can come to that it cannot judge (no way on from there for anybody, or behind one of `alone`). */
export interface Reckoned { quest: string; deadEnds: DeadEnd[]; states: number; judged: boolean; alone: number[]; gaps: number[]; oneStage: boolean; tooMany: boolean }

const lc = (s: unknown): string => String(s ?? '').trim().toLowerCase();
const CMP: Record<string, Cmp> = { '==': 'eq', '=': 'eq', '!=': 'ne', '>': 'gt', '>=': 'ge', '<': 'lt', '<=': 'le' };
const NOT: Record<Cmp, Cmp> = { eq: 'ne', ne: 'eq', gt: 'le', le: 'gt', ge: 'lt', lt: 'ge' };
const BY_DIGIT: Cmp[] = ['eq', 'ne', 'gt', 'ge', 'lt', 'le']; // the fifth sign of an SCVR
const holds = (a: number, cmp: Cmp, b: number): boolean => (cmp === 'eq' ? a === b : cmp === 'ne' ? a !== b : cmp === 'gt' ? a > b : cmp === 'ge' ? a >= b : cmp === 'lt' ? a < b : a <= b);
/** None of a thing, or as many as it takes ("six dead"): the model does not count. */
const some = (has: boolean, cmp: Cmp, v: number): boolean => (!has ? holds(0, cmp, v) : cmp === 'gt' || cmp === 'ge' || cmp === 'ne' ? true : cmp === 'lt' ? v > 1 : v >= 1);
/** Asks for at least one. */
const wants = (c: Cond): boolean => (c.k === 'thing' || c.k === 'dead') && !holds(0, c.cmp, c.v);

const uncomment = (line: string): string => { let q = false; for (let i = 0; i < line.length; i++) { if (line[i] === '"') q = !q; else if (line[i] === ';' && !q) return line.slice(0, i); } return line; };
const words = (s: string): string[] => [...s.matchAll(/"([^"]*)"|([^\s,"]+)/g)].map((m) => lc(m[1] ?? m[2]));
/** True in any script that gets to run (as scan-quests.mjs has it): not a condition. */
const ALWAYS = /\b(?:getdisabled|cellchanged|menumode|getpccell)\b/i;
export function condition(text: string): Cond | null {
  let t = text.trim();
  while (/^\(.*\)$/s.test(t)) t = t.slice(1, -1).trim();
  if (ALWAYS.test(t)) return null;
  const m = /^(.*?)\s*(==|>=|<=|!=|>|<|=)\s*(-?\d+)\s*$/s.exec(t);
  if (!m) return { k: 'open' };
  const [, left, sign, n] = m as unknown as [string, string, string, string], cmp = CMP[sign]!, v = Number(n);
  const of = (re: RegExp): string | undefined => { const x = re.exec(left); return x ? lc(x[1]!.replace(/"/g, '')) : undefined; };
  const quest = of(/^getjournalindex[\s,]+(.+)$/i), thing = of(/^"?player"?\s*->\s*getitemcount[\s,]+(.+)$/i), dead = of(/^getdeadcount[\s,]+(.+)$/i);
  if (quest !== undefined) return { k: 'stage', id: quest, cmp, v };
  if (thing !== undefined) return { k: 'thing', id: thing, cmp, v };
  if (dead !== undefined) return { k: 'dead', id: dead, cmp, v };
  return /^ondeath$/i.test(left) && holds(1, cmp, v) && !holds(0, cmp, v) ? { k: 'died' } : { k: 'open' };
}
const negated = (c: Cond | null): Cond | null => (c === null ? null : 'cmp' in c ? { ...c, cmp: NOT[c.cmp] } : { k: 'open' });

/** Every command of a script or of a line's result, with all it stands under. */
export function statements(text: string): Stmt[] {
  const out: Stmt[] = [];
  type Frame = { asked: (Cond | null)[]; tests: (Cond | null)[]; later: (Cond | null)[] };
  const stack: Frame[] = [{ asked: [], tests: [], later: [] }];
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = uncomment(raw).trim(), head = /^(if|elseif|else|endif|begin|end|return)\b/i.exec(line)?.[1]?.toLowerCase(), top = stack[stack.length - 1]!;
    if (!line || head === 'begin' || head === 'end') continue;
    if (head === 'if') { const c = condition(line.slice(2)); stack.push({ asked: [c], tests: [c], later: [] }); continue; }
    if (head === 'elseif') { const c = condition(line.slice(6)); top.asked = [...top.tests.map(negated), c]; top.tests.push(c); continue; }
    if (head === 'else') { top.asked = top.tests.map(negated); continue; }
    if (head === 'endif') { if (stack.length > 1) { stack.pop(); stack[stack.length - 1]!.asked.push(...top.later); } continue; }
    if (head === 'return') { if (stack.length > 1 && top.asked.length === 1) top.later.push(negated(top.asked[0]!)); continue; }
    const arrow = /^("([^"]*)"|[^\s"]+?)\s*->\s*(.*)$/.exec(line), rest = arrow ? arrow[3]! : line;
    const op = /^"?([a-z_]\w*)/i.exec(rest)?.[1]?.toLowerCase();
    if (!op) continue;
    const args = op === 'choice' ? rest.slice(op.length).replace(/"[^"]*"/g, ' ').split(/[^\d]+/).filter(Boolean) : words(rest).slice(1);
    out.push({ op, ref: arrow ? lc(arrow[2] ?? arrow[1]) : null, args, asked: stack.flatMap((f) => f.asked).filter((c): c is Cond => c !== null) });
  }
  return out;
}

/** One thing a player can do or have happen to them. */
interface Move { id: string; kind: 'line' | 'script' | 'kill' | 'shut'; dial?: Dial; info?: Info; needs: Cond[]; facts: string[]; anyOf: string[][]; writes: number[]; gives: string[]; takes: string[]; asks: number[] }
interface State { stage: number; facts: ReadonlySet<string>; menu?: Move; from?: State; by?: string }
const keyOf = (s: State): string => `${s.stage}|${s.menu?.id ?? ''}|${[...s.facts].sort().join('|')}`;
const MAX_STATES = 20_000;

export class World {
  private readonly results = new Map<Info, Stmt[]>();
  private readonly bodies = new Map<string, Stmt[]>();
  private readonly elsewhere = new Set<string>();
  /** Item -> the lines and scripts that make one; topic -> its lines; script -> who starts it; person -> who shows them. */
  private readonly makers = new Map<string, (Info | string)[]>();
  private readonly adders = new Map<string, (Info | string)[]>();
  private readonly starters = new Map<string, (Info | string)[]>();
  private readonly showers = new Map<string, (Info | string)[]>();
  private readonly dialOf = new Map<Info, Dial>();
  private readonly placeOf = new Map<Info, number>();
  private readonly taught = new Map<string, Info[]>();
  private readonly lower = new Map<Info, string>();
  private readonly earlier = new Map<Info, { line: Info; conds: Cond[] }[]>();
  private readonly table = ContentTable.defaults();
  constructor(readonly db: Db, readonly tables: EffectTables, readonly quests: Record<string, QuestRow>, refs: unknown, actors: unknown, private readonly tools: Tools) {
    this.table.setPhaseRefs(refs as never); this.table.setActorHomes(actors as never);
    for (const x of db.refsById.keys()) this.elsewhere.add(lc(x));
    for (const m of [db.contItems, db.actorItems]) for (const l of m.values()) for (const [, x] of l) this.elsewhere.add(lc(x));
    for (const l of db.levItems.values()) for (const [x] of l.e) this.elsewhere.add(lc(x));
    const note = (m: Map<string, (Info | string)[]>, k: string | undefined, who: Info | string): void => { if (k) { const l = m.get(k); if (!l) m.set(k, [who]); else if (!l.includes(who)) l.push(who); } };
    const read = (who: Info | string, list: Stmt[]): void => {
      for (const s of list) {
        if (s.op === 'additem' && s.ref !== null) note(this.makers, s.args[0], who);
        if (s.op.startsWith('placeat') || s.op === 'placeitem' || s.op === 'placeitemcell') note(this.makers, s.args[0], who);
        if (s.op === 'addtopic') note(this.adders, s.args[0], who);
        if (s.op === 'startscript') note(this.starters, s.args[0], who);
        if (s.op === 'enable') for (const p of s.ref !== null ? [s.ref] : typeof who === 'string' ? db.attached.get(who) ?? [] : []) note(this.showers, lc(p), who);
      }
    };
    for (const [id, text] of db.scripts) { const l = statements(text); this.bodies.set(id, l); read(id, l); }
    for (const d of db.dials.values()) { let n = 0; for (const i of d.infos.values()) { const l = statements(i.result ?? ''); this.results.set(i, l); this.dialOf.set(i, d); this.placeOf.set(i, n++); this.lower.set(i, lc(i.text)); if (d.type !== 4) read(i, l); } }
  }
  private readonly refsOf = (id: string) => this.table.phaseRefsOf(id);

  private lineConds(i: Info): Cond[] {
    return i.conds.map((c): Cond => {
      const cmp = BY_DIGIT[Number(c.cmp)], v = c.value;
      if (!cmp || v === null) return { k: 'open' };
      if (c.type === '4') return { k: 'stage', id: lc(c.name), cmp, v };
      if (c.type === '5') return { k: 'thing', id: lc(c.name), cmp, v };
      if (c.type === '6') return { k: 'dead', id: lc(c.name), cmp, v };
      return c.type === '1' && c.fn === '50' && cmp === 'eq' ? { k: 'choice', v } : { k: 'open' };
    });
  }
  private choiceOf(i: Info): number | undefined { const c = this.lineConds(i).find((x) => x.k === 'choice'); return c?.k === 'choice' ? c.v : undefined; }
  private asksOf(i: Info): number[] { return (this.results.get(i) ?? []).filter((s) => s.op === 'choice').flatMap((s) => s.args.map(Number)); }
  private questionsOf(i: Info): Info[] {
    const n = this.choiceOf(i);
    return n === undefined ? [] : [...this.dialOf.get(i)!.infos.values()].filter((q) => q.actor === i.actor && this.asksOf(q).includes(n));
  }
  private answersOf(i: Info): Info[] {
    const asks = this.asksOf(i);
    return asks.length === 0 ? [] : [...this.dialOf.get(i)!.infos.values()].filter((a) => a.actor === i.actor && asks.includes(this.choiceOf(a) ?? -1));
  }
  /** The lines of the same speaker that stand above this one and ask for nothing of the speaker or the player that this one does not. */
  private before(b: Info): { line: Info; conds: Cond[] }[] {
    let l = this.earlier.get(b);
    if (!l) {
      l = [];
      const at = this.placeOf.get(b)!;
      if (b.actor) for (const a of this.dialOf.get(b)!.infos.values()) {
        if (this.placeOf.get(a)! >= at) break;
        // The files' own order is known within one file only; `index` is the liking a line asks for.
        if (a.actor !== b.actor || a.file !== b.file || a.index > b.index || a.sex !== -1 || a.pcRank !== -1 || (a.faction && a.faction !== b.faction) || (a.cls && a.cls !== b.cls)
          || (a.cell && a.cell !== b.cell) || (a.pcFaction && a.pcFaction !== b.pcFaction)) continue;
        const conds = this.lineConds(a);
        if (!conds.some((c) => c.k === 'open')) l.push({ line: a, conds });
      }
      this.earlier.set(b, l);
    }
    return l;
  }
  /** The lines whose text teaches the topic (never a journal page, a shout). */
  private teachers(topic: string): Info[] {
    let l = this.taught.get(topic);
    if (!l) {
      l = [];
      for (const [i, d] of this.dialOf) if (d.type !== 4 && d.type !== 1 && this.lower.get(i)!.includes(topic) && this.tools.topicLinks(this.db, i).includes(topic)) l.push(i);
      this.taught.set(topic, l);
    }
    return l;
  }

  reckon(quest: string, rules: Rules = {}): Reckoned {
    const q = lc(quest), row = this.quests[q], none: Reckoned = { quest: q, deadEnds: [], states: 0, judged: false, alone: [], gaps: [], oneStage: false, tooMany: false };
    if (!row) throw new Error(`no quest called ${q}`);
    if (row.stages.length < 2) return { ...none, oneStage: true };
    const { db, tables } = this;
    // ---------------------------------------------------------------- what is this quest's own
    const own = new Map<Info | string, boolean>();
    const asksStage = (l: readonly Cond[]): boolean => l.some((c) => c.k === 'stage' && c.id === q);
    const isOwn = (who: Info | string): boolean => {
      const had = own.get(who); if (had !== undefined) return had;
      own.set(who, false);
      const body = typeof who === 'string' ? this.bodies.get(who) ?? [] : this.results.get(who) ?? [];
      const yes = body.some((s) => (s.op === 'journal' && s.args[0] === q) || asksStage(s.asked)) || (typeof who !== 'string' && (asksStage(this.lineConds(who)) || this.questionsOf(who).some(isOwn)));
      own.set(who, yes);
      return yes;
    };
    const onlyOurs = (l: readonly (Info | string)[] | undefined): boolean => !!l && l.length > 0 && l.every(isOwn);
    const scarceThing = (x: string): boolean => !this.elsewhere.has(x) && onlyOurs(this.makers.get(x));
    const scarceTopics = new Map<string, boolean>();
    const scarceTopic = (t: string): boolean => {
      let r = scarceTopics.get(t);
      if (r === undefined) { const l = this.teachers(t).filter((i) => this.dialOf.get(i)!.id !== t); r = (l.length > 0 || this.adders.has(t)) && l.every(isOwn) && (this.adders.get(t) ?? []).every(isOwn); scarceTopics.set(t, r); }
      return r;
    };
    const ownStart = (s: string): boolean => !db.startup.has(s) && !db.attached.has(s) && onlyOurs(this.starters.get(s));
    // Hidden at the start by a script of their own, by this quest's stage alone, and shown again by this quest.
    const hidesAt = new Map<string, Cond[][]>();
    for (const [id, body] of this.bodies) for (const s of body) {
      if (s.op !== 'disable' || s.ref !== null || s.asked.length === 0 || !s.asked.every((c) => c.k === 'stage' && c.id === q)) continue;
      for (const p of (db.attached.get(id) ?? []).map(lc)) if (this.showers.has(p)) (hidesAt.get(p) ?? hidesAt.set(p, []).get(p)!).push(s.asked);
    }
    const stageOk = (l: readonly Cond[], stage: number): boolean => l.every((c) => c.k !== 'stage' || c.id !== q || holds(stage, c.cmp, c.v));
    const hiddenAt = (p: string, stage: number): boolean => (hidesAt.get(p) ?? []).some((g) => stageOk(g, stage));
    const hidden = new Set([...hidesAt.keys()].filter((p) => hiddenAt(p, 0)));
    // ...or by a script of the start, and shown by nobody but this quest (Dagoth Gares).
    for (const id of db.startup) for (const s of this.bodies.get(id) ?? []) if (s.op === 'disable' && s.ref !== null && !s.asked.some((c) => c.k === 'stage') && onlyOurs(this.showers.get(s.ref))) hidden.add(s.ref);

    // ---------------------------------------------------------------- the moves, as far as the quest needs them
    const moves = new Map<string, Move>(), wanted = new Set<string>(), todo: (() => void)[] = [];
    const want = (fact: string): void => {
      if (wanted.has(fact)) return;
      wanted.add(fact);
      const at = fact.indexOf(':'), kind = fact.slice(0, at), id = fact.slice(at + 1);
      if (kind === 'dead') todo.push(() => { moves.set(`kill ${id}`, { id: `${id} dies`, kind: 'kill', needs: [], facts: hidden.has(id) ? [`here:${id}`] : [], anyOf: [], writes: [], gives: [fact], takes: [], asks: [] }); if (hidden.has(id)) want(`here:${id}`); });
      else todo.push(() => { for (const who of [...(kind === 'thing' ? this.makers.get(id) : kind === 'here' ? this.showers.get(id) : kind === 'runs' ? this.starters.get(id) : [...this.teachers(id), ...(this.adders.get(id) ?? [])]) ?? []]) add(who); });
    };
    const added = new Set<Info | string>();
    const givesOf = (who: Info | string, s: Stmt): string[] => (s.op === 'additem' && s.ref !== null && scarceThing(s.args[0]!) ? [`thing:${s.args[0]}`]
      : s.op.startsWith('placeat') && s.args[0] && scarceThing(s.args[0]) ? [`thing:${s.args[0]}`]
        : s.op === 'addtopic' && s.args[0] && scarceTopic(s.args[0]) ? [`topic:${s.args[0]}`]
          : s.op === 'startscript' && s.args[0] && ownStart(s.args[0]) ? [`runs:${s.args[0]}`]
            : s.op === 'enable' ? (s.ref !== null ? [s.ref] : typeof who === 'string' ? (db.attached.get(who) ?? []).map(lc) : []).filter((p) => hidden.has(p)).map((p) => `here:${p}`) : []);
    const asked = (needs: readonly Cond[]): void => { for (const c of needs) if (wants(c) && 'id' in c) { if (c.k === 'dead') want(`dead:${c.id}`); else if (scarceThing(c.id)) want(`thing:${c.id}`); } };
    const add = (who: Info | string): void => {
      if (added.has(who)) return;
      added.add(who);
      if (typeof who !== 'string') {
        const dial = this.dialOf.get(who)!, body = this.results.get(who)!, needs = this.lineConds(who), facts: string[] = [];
        if (dial.type === 0 && scarceTopic(dial.id)) { facts.push(`topic:${dial.id}`); want(`topic:${dial.id}`); }
        if (who.actor && hidden.has(who.actor)) { facts.push(`here:${who.actor}`); want(`here:${who.actor}`); }
        asked(needs);
        moves.set(`line ${dial.id} ${who.id}`, { id: `${who.actor ?? who.cls ?? who.faction ?? 'somebody'}, "${dial.id}"`, kind: 'line', dial, info: who, needs, facts, anyOf: [],
          writes: body.filter((s) => s.op === 'journal' && s.args[0] === q).map((s) => Number(s.args[1])).filter(Number.isInteger),
          gives: [...new Set([...body.flatMap((s) => givesOf(who, s)), ...(dial.type === 1 ? [] : this.tools.topicLinks(db, who).filter(scarceTopic).map((t) => `topic:${t}`))])],
          takes: body.filter((s) => s.op === 'removeitem' && s.ref === 'player' && s.args[0]).map((s) => `thing:${s.args[0]}`), asks: this.asksOf(who) });
        for (const x of [...this.questionsOf(who), ...this.answersOf(who)]) add(x);
        return;
      }
      const on = [...new Set((db.attached.get(who) ?? []).map(lc))], facts: string[] = [], anyOf: string[][] = [];
      if (ownStart(who)) { facts.push(`runs:${who}`); want(`runs:${who}`); }
      if (on.length > 0 && on.every((o) => hidden.has(o))) { anyOf.push(on.map((o) => `here:${o}`)); for (const o of on) want(`here:${o}`); }
      if (on.length > 0 && on.every(scarceThing)) { anyOf.push(on.map((o) => `thing:${o}`)); for (const o of on) want(`thing:${o}`); }
      for (const [n, s] of this.bodies.get(who)!.entries()) {
        const writes = s.op === 'journal' && s.args[0] === q && Number.isInteger(Number(s.args[1])) ? [Number(s.args[1])] : [], gives = givesOf(who, s);
        if (writes.length === 0 && gives.length === 0) continue;
        const showsItself = s.op === 'enable' && s.ref === null; // the script of somebody hidden runs all the same
        const died = s.asked.some((c) => c.k === 'died') ? [on.map((o) => `dead:${o}`)] : [];
        for (const o of died.flat()) want(o);
        asked(s.asked);
        moves.set(`script ${who} ${n}`, { id: `script ${who}`, kind: 'script', needs: s.asked, facts, anyOf: [...(showsItself ? [] : anyOf), ...died], writes, gives, takes: [], asks: [] });
      }
    };
    for (const i of this.dialOf.keys()) if (this.results.get(i)!.some((s) => s.op === 'journal' && s.args[0] === q) && this.dialOf.get(i)!.type !== 4) add(i);
    for (const [id, body] of this.bodies) if (body.some((s) => s.op === 'journal' && s.args[0] === q)) add(id);
    while (todo.length > 0) todo.pop()!();

    // ---------------------------------------------------------------- what one player can do in a state
    const keep = (l: Iterable<string>): string[] => [...l].filter((f) => wanted.has(f));
    const met = (c: Cond, s: State): boolean | undefined => (c.k === 'stage' ? (c.id === q ? holds(s.stage, c.cmp, c.v) : undefined)
      : c.k === 'thing' || c.k === 'dead' ? (wanted.has(`${c.k}:${c.id}`) ? some(s.facts.has(`${c.k}:${c.id}`), c.cmp, c.v) : undefined)
        : undefined);
    /** An earlier line of the same speaker is certainly said first. */
    const above = (m: Move, s: State): boolean => this.before(m.info!).some((a) => a.conds.every((c) => (c.k === 'choice'
      ? s.menu !== undefined && s.menu.dial === m.dial && s.menu.info!.actor === a.line.actor && s.menu.asks.includes(c.v) && this.choiceOf(m.info!) === c.v : met(c, s) === true)));
    const canDo = (m: Move, s: State): boolean => {
      if (m.kind === 'kill') return !s.facts.has(m.gives[0]!) && m.facts.every((f) => s.facts.has(f));
      if (!m.facts.every((f) => s.facts.has(f)) || !m.anyOf.every((l) => l.some((f) => s.facts.has(f)))) return false;
      if (!m.needs.every((c) => c.k === 'choice' || c.k === 'open' || c.k === 'died' || met(c, s) !== false)) return false;
      if (m.kind === 'script') return m.writes.some((i) => i > s.stage) || m.gives.some((f) => wanted.has(f) && !s.facts.has(f));
      if (m.info!.actor && s.facts.has(`dead:${m.info!.actor}`)) return false;
      const n = this.choiceOf(m.info!);
      if (s.menu ? !(n !== undefined && s.menu.dial === m.dial && s.menu.info!.actor === m.info!.actor && s.menu.asks.includes(n)) : n !== undefined) return false;
      return !above(m, s);
    };
    const shownAt = new Map<string, string[]>();
    /** Whom the server shows for a journal that stands at `stage`, whatever brought it there (each stage, each login). What a global script shows only to
     *  who has that script (server.ts runsFor); one that something else starts as well counts as running, like all that is not this quest's. */
    const shown = (stage: number, facts: ReadonlySet<string>): string[] => {
      const k = `${stage}|${[...facts].filter((f) => f.startsWith('runs:')).sort().join('|')}`;
      let l = shownAt.get(k);
      if (!l) {
        const doc = { journal: { [q]: stage } }, runs = (script: string): boolean => !ownStart(lc(script)) || facts.has(`runs:${lc(script)}`);
        shownAt.set(k, l = stage === 0 ? [] : [...missedGatedEnables(tables, this.refsOf, runs, doc), ...missedStageEnables(tables, this.refsOf, doc)].map((r) => `here:${lc(r.target)}`));
      }
      return l;
    };
    const settled = (stage: number, facts: Set<string>): Set<string> => {
      for (const f of [...facts]) if (f.startsWith('here:') && hiddenAt(f.slice(5), stage)) facts.delete(f);
      for (const f of keep(shown(stage, facts))) facts.add(f);
      return facts;
    };
    const after = (m: Move, s: State): State => {
      if (m.kind === 'shut') return { stage: s.stage, facts: s.facts, from: s, by: m.id };
      const facts = new Set(s.facts);
      for (const f of keep(m.gives)) facts.add(f);
      for (const f of m.takes) facts.delete(f);
      const stage = Math.max(s.stage, ...m.writes);
      const menu = m.kind !== 'line' ? s.menu : m.asks.length > 0 ? m : undefined;
      return { stage, facts: settled(stage, facts), ...(menu ? { menu } : {}), from: s, by: `${m.id}${stage !== s.stage ? ` -> ${stage}` : ''}` };
    };
    const SHUT: Move = { id: 'the menu is closed', kind: 'shut', needs: [], facts: [], anyOf: [], writes: [], gives: [], takes: [], asks: [] };
    const list = [...moves.values()];
    const next = (s: State): [Move, State][] => {
      const can = list.filter((m) => canDo(m, s));
      if (s.menu && !can.some((m) => m.kind === 'line')) can.push(SHUT); // an answer nothing listens to
      return can.map((m) => [m, after(m, s)]);
    };

    // ---------------------------------------------------------------- what a friend is given
    const server = creditServer(['w', 'f'], tables), given = new Map<string, { stage: number; things: string[] }>();
    const factions = [...new Set([...db.npcFaction.values()].map(lc).filter(Boolean))];
    const credit = (writerAt: number, at: number, i: number): { stage: number; things: string[] } => {
      const k = `${writerAt}|${at}|${i}`;
      let r = given.get(k);
      if (!r) {
        for (const l of ['w', 'f']) {
          const doc = server.docOf(l); for (const key of Object.keys(doc)) if (key !== 'journal' && key !== 'factions') delete doc[key];
          for (const key of Object.keys(doc.journal)) delete doc.journal[key];
          for (const f of Object.keys(doc.factions)) delete doc.factions[f];
          for (const f of factions) server.join(l, f);
          server.by(l).lastInputAt = Date.now();
        }
        if (writerAt > 0) server.setJournal('w', q, writerAt);
        server.setJournal('f', q, at);
        const f = server.write('w', q, i)['f']!;
        given.set(k, r = { stage: f.stage ?? at, things: Object.entries(f.items).filter(([, n]) => n > 0).map(([x]) => `thing:${lc(x)}`) });
      }
      return r;
    };
    interface Write { at: number; i: number; m: Move }
    const HELD = new Set(['bm_draugr:100', 'bm_cursedcaptain:40', 'ic27_oracle_a:40', 'ic27_oracle_a:45', 'ic27_oracle_a:50']); // Quests.HELD_BY (finding 1604)
    const handed = (w: Write, s: State): State | undefined => {
      if (s.stage === 0 || s.stage >= w.i || (rules.holdSteps === true && HELD.has(`${q}:${w.i}`))) return undefined;
      const c = credit(w.at, s.stage, w.i);
      if (c.stage === s.stage) return undefined;
      const k = `${q}:${w.i}`, facts = new Set(s.facts), via = w.m.kind === 'line' ? 'dialogue' : 'script';
      const more = [...c.things, ...(tables.stageTopics?.get(k) ?? []).map((t) => `topic:${lc(t)}`), ...(tables.stageScripts?.get(k) ?? []).map((x) => `runs:${lc(x)}`),
        ...Object.keys((tables.stageFell?.get(k) as Record<string, number> | undefined) ?? {}).map((p) => `dead:${lc(p)}`), ...stageEnableRefs(tables, this.refsOf, q, w.i, via).map((r) => `here:${lc(r.target)}`),
        ...(rules.laid === false ? [] : stageActRefs(tables, this.refsOf, q, w.i).filter((r) => r.op === 'additem' && this.table.actorHome(r.refKey) === undefined).map((r) => `thing:${lc((r.to as { item: string }).item)}`))]; // finding 2589
      for (const f of keep(more)) facts.add(f);
      const menu = rules.menu !== false && w.m.asks.length > 0 ? w.m : undefined; // a menu of an earlier stage of theirs goes (Quests.creditMenu)
      return { stage: c.stage, facts: settled(c.stage, facts), ...(menu ? { menu } : {}), from: s, by: `given ${w.i} by a friend at ${w.at} (${w.m.id})` };
    };

    // ---------------------------------------------------------------- everything either can get into
    const start: State = { stage: 0, facts: settled(0, new Set()) };
    let tooMany = false;
    const walk = (withFriend: boolean): { states: Map<string, State>; ways: Map<string, string[]> } => {
      const states = new Map([[keyOf(start), start]]), ways = new Map<string, string[]>(), queue = [start], writes = new Map<string, Write>();
      const reach = (s: State): string => { const k = keyOf(s); if (!states.has(k)) { states.set(k, s); queue.push(s); } return k; };
      const alone = (s: State): void => {
        const to: string[] = [];
        for (const [m, n] of next(s)) {
          to.push(reach(n));
          for (const i of withFriend ? m.writes : []) {
            const w: Write = { at: s.stage, i, m }, k = `${s.stage}|${i}|${m.kind === 'line' ? m.info!.id : m.id}`;
            if (i <= s.stage || writes.has(k)) continue;
            writes.set(k, w);
            for (const o of [...states.values()]) { const g = handed(w, o); if (g) reach(g); }
          }
        }
        ways.set(keyOf(s), to);
        if (withFriend) for (const w of writes.values()) { const g = handed(w, s); if (g) reach(g); }
      };
      for (let n = 0; n < queue.length; n++) { if (states.size > MAX_STATES) { tooMany = true; break; } alone(queue[n]!); }
      return { states, ways };
    };
    const solo = walk(false), both = walk(true);
    if (tooMany) return { ...none, states: both.states.size, tooMany };

    // ---------------------------------------------------------------- from where is there a way to the end, alone
    const finishing = tables.questFinishing?.get(q), last = Math.max(...row.stages), ends = finishing && finishing.size > 0 ? finishing : new Set([last]), over = Math.max(...ends);
    const canEnd = (g: { states: Map<string, State>; ways: Map<string, string[]> }): Set<string> => {
      const back = new Map<string, string[]>(), ok = new Set<string>(), open: string[] = [];
      for (const [k, to] of g.ways) for (const t of to) (back.get(t) ?? back.set(t, []).get(t)!).push(k);
      for (const [k, s] of g.states) if (ends.has(s.stage) || s.stage > over) { ok.add(k); open.push(k); }
      while (open.length > 0) for (const k of back.get(open.pop()!) ?? []) if (!ok.has(k)) { ok.add(k); open.push(k); }
      return ok;
    };
    const soloOk = canEnd(solo), ok = canEnd(both), byStage = new Map<number, State[]>(), stuck = new Set<number>(), gaps = new Set<number>(), dead = new Map<string, DeadEnd>(), told = new Set<string>();
    for (const [k, s] of solo.states) if (!soloOk.has(k)) stuck.add(s.stage); else (byStage.get(s.stage) ?? byStage.set(s.stage, []).get(s.stage)!).push(s);
    for (const [k, s] of both.states) { // in the order they were found: `from` comes first
      if (ok.has(k) || (solo.states.has(k) && !soloOk.has(k))) continue; // a player alone can get stuck there as well, the game's own or the model's: `alone`
      const from = s.from && keyOf(s.from);
      if (from !== undefined && !ok.has(from)) { if (told.has(from)) told.add(k); else gaps.add(s.stage); continue; } // lost a step before: told there, or not judged
      const good = byStage.get(s.stage);
      if (!good) { gaps.add(s.stage); continue; } // the model finds no way on from this stage for anybody
      told.add(k);
      const lacks = good.map((g) => [...g.facts].filter((f) => !s.facts.has(f)).concat([...s.facts].filter((f) => f.startsWith('dead:') && !g.facts.has(f)).map((f) => `too early: ${f}`), g.menu && !s.menu ? ['the open menu'] : []))
        .sort((a, b) => a.length - b.length)[0]!;
      const id = `${s.stage}|${lacks.join('|')}`;
      if (dead.has(id)) continue; // the first found is the shortest
      const way: string[] = [];
      for (let x: State | undefined = s; x?.by !== undefined; x = x.from) way.unshift(x.by);
      const known = KNOWN[`${q}:${s.stage}`];
      dead.set(id, { quest: q, stage: s.stage, facts: [...s.facts].sort(), lacks, way, ...(known ? { known } : {}) });
    }
    // Of several at one stage, the one that lacks least says it.
    const least = [...dead.values()].filter((d, _n, all) => !all.some((e) => e !== d && e.stage === d.stage && e.lacks.length < d.lacks.length && e.lacks.every((f) => d.lacks.includes(f))));
    return { quest: q, deadEnds: least.sort((a, b) => a.way.length - b.way.length || a.stage - b.stage), states: both.states.size, judged: soloOk.has(keyOf(start)), alone: [...stuck].sort((a, b) => a - b), gaps: [...gaps].sort((a, b) => a - b), oneStage: false, tooMany };
  }
}

/** The three games (or any content files) as the server's tables have them. */
export async function worldOf(files: string[]): Promise<World> {
  const s = await import('./scan-quests.mjs' as string) as Tools & { load: (f: string[]) => Db; scan: (f: string[]) => { refEffects: never; quests: Record<string, QuestRow>; refs: unknown; actors: unknown } };
  const t = s.scan(files), quests = Object.fromEntries(Object.entries(t.quests).map(([q, r]) => [lc(q), r]));
  return new World(s.load(files), buildEffectTables(t.refEffects, t.quests as never), quests, t.refs, t.actors, s);
}
const PARTS = ['main', 'faction', 'side'];
/** The three main quests first (with all of Tribunal's and Bloodmoon's own), then the factions, then the rest; or one of these parts. */
export const inOrder = (quests: Record<string, QuestRow>, part?: string): string[] => {
  const rank = (q: string): number => (quests[q]!.kind === 'main' || /^(?:tr|bm)_/.test(q) ? 0 : quests[q]!.kind === 'faction' ? 1 : 2);
  return Object.keys(quests).filter((q) => part === undefined || PARTS[rank(q)] === part).sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2), flag = (f: string): boolean => { const i = args.indexOf(f); if (i >= 0) args.splice(i, 1); return i >= 0; };
  const holdSteps = flag('--hold-steps'), laid = !flag('--no-laid'), showGaps = flag('--gaps');
  const qi = args.indexOf('--quest'), only = qi >= 0 ? args.splice(qi, 2)[1]?.split(',').map(lc) : undefined;
  const pi = args.indexOf('--part'), part = pi >= 0 ? args.splice(pi, 2)[1] : undefined;
  if (args.length !== 1 || (part !== undefined && !PARTS.includes(part))) { console.error('usage: tsx tools/quest-ends.ts <Data Files> [--part main|faction|side] [--quest a,b] [--hold-steps] [--no-laid] [--gaps]'); process.exit(2); }
  const { defaultContentList } = await import('./content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const w = await worldOf(defaultContentList(args[0]!));
  const unknown = (only ?? []).filter((q) => !w.quests[q]);
  if (unknown.length > 0) { console.error(`no quest called ${unknown.join(', ')}`); process.exit(2); }
  let n = 0, ends = 0, known = 0, states = 0, failed = 0; const big: string[] = [], short: string[] = [], unjudged: string[] = [], partly: string[] = [];
  for (const q of only ?? inOrder(w.quests, part)) {
    let r: Reckoned;
    try { r = w.reckon(q, { holdSteps, laid }); } catch (e) { failed++; console.log(`FAIL ${q}: ${(e as Error).message}`); continue; }
    if (r.oneStage) { short.push(q); continue; }
    if (r.tooMany) { big.push(q); continue; }
    if (!r.judged) unjudged.push(q); else n++;
    states += r.states;
    if (r.judged && (r.alone.length > 0 || r.gaps.length > 0)) partly.push(`${q}${r.alone.length > 0 ? `  stuck alone at ${r.alone.join(', ')}` : ''}${r.gaps.length > 0 ? `  with a friend, not judged: ${r.gaps.join(', ')}` : ''}`);
    for (const d of r.deadEnds) {
      if (d.known) { known++; continue; }
      ends++;
      console.log(`${d.quest} ${d.stage}${d.lacks.length > 0 ? `  lacks ${d.lacks.join(', ')}` : ''}\n    ${d.way.join('\n    ')}`);
    }
  }
  console.log(`== ${n} quests judged, ${states} states; ${ends} dead ends to read, ${known} known; ${partly.length} of the judged have stages that are not (--gaps)`);
  console.log(`   NOT judged at all, no way to the end even alone (${unjudged.length}): ${unjudged.join(', ') || 'none'}`);
  console.log(`   NOT judged, too many states (${big.length}): ${big.join(', ') || 'none'}; one stage only, nothing to reckon: ${short.length}; failed: ${failed}`);
  if (showGaps) for (const g of partly) console.log(`   ${g}`);
  process.exit(failed > 0 ? 1 : 0);
}
