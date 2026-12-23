// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: THE WRONG TURNS OF EVERY QUEST. The quest audit played each plan (tools/quest-plans.mjs) on its
// normal path. This plays them with something going wrong in between: a reload, a restart, a party that forms
// or breaks up. No engine runs: a character is the state a quest can read (Body), a line's result script is
// interpreted here, and which line answers is asked of the retail dialogue (tools/dialogue-filter.mjs).
// Not a test file: hostilereplay.test.ts uses it.

export type Seam = { k: string; id?: string; npc?: string; quest?: string; name?: string; faction?: string; value?: number; n?: number; rank?: number; what?: string; clan?: string; why?: string; items?: string[]; counts?: { npc?: string; name: string; value: number } };
/** `sameInfo`: other lines that do the same; `again`: a line by chance, asked until it comes; `before`: said in the same talk first; `expectRank`: the rank's
 *  requirements are met by the step's seams. */
export type PlanStep = { act: string; stage: number; npc?: string; cell?: string; topic?: string | null; script?: string; expectInfo?: string;
  mayAnswerFirst?: string[]; choices?: { n: number; expectInfo: string }[]; seams?: Seam[];
  sameInfo?: string[]; again?: boolean; expectRank?: number; before?: { topic: string | null; expectInfo: string; choices?: { n: number; expectInfo: string }[] }[];
  also?: { npc?: string; name: string; value: number }[]; item?: string; reach?: { npc: string; cell?: string; touch?: boolean; takes?: boolean; strike?: { dead?: boolean } } };
export type HPlan = { id: string; kind: string; exp: string; line: string; stages?: number[]; finished?: number[]; steps: PlanStep[] };
export type Npc = { id: string; faction?: string; rank?: number; disposition?: number; creature?: boolean; female?: boolean; race?: string };
export type DDb = { npcs: Map<string, Npc>; creatures?: Map<string, unknown> | Set<string>; scripts: Map<string, string>; scriptOf: Map<string, string>; globals: Map<string, number>;
  dials: Map<string, { infos: Map<string, { id: string; result?: string }> }> };
export type Answer = { info: string | null; result?: string; dial?: string; unsure: { id: string; why: string }[] };
export type Tools = { db: DDb; judge?: (db: DDb, info: unknown, npc: unknown, cell: string, state: unknown) => boolean | string; answer: (db: DDb, q: { npc: string; topic: string; cell?: string; state: unknown }) => Answer };

const lc = (s: unknown): string => String(s ?? '').toLowerCase();
/** AddItem of any of these gives that many single coins (containerextensions.cpp): "Gold_100 1000" is 1000 gold. */
const GOLD: Record<string, number> = { gold_001: 1, gold_005: 1, gold_010: 1, gold_025: 1, gold_100: 1 };

/** What one character's engine holds that a quest can read. */
export class Body {
  journal = new Map<string, number>();
  globals = new Map<string, number>(); // only what differs from the content's default
  items = new Map<string, number>();
  dead = new Map<string, number>();
  factions = new Map<string, { rank: number; rep: number; out: boolean }>(); // rank 1-based
  topics = new Set<string>();
  scripts = new Set<string>();
  spells = new Set<string>();
  disp = new Map<string, number>(); // change on the NPC's base
  locals = new Map<string, number>(); // `npc|name`
  stats = new Map<string, number>(); // reputation, bounty, level, skills
  shown = new Map<string, boolean>(); // record id -> enabled or disabled by a line
  lines = new Set<string>(); // `line|item` and `line|raise`: what each line has given (`lineGives`), as the server's ledger counts it
  menus = new Map<string, OpenMenu>(); // speaker -> a question still to be answered, as cutmenu.lua keeps it (finding 436)
  got = new Map<string, number>(); // what the quests' lines (or a friend's credit) handed over, ever
  clone(): Body {
    const b = new Body();
    b.journal = new Map(this.journal); b.globals = new Map(this.globals); b.items = new Map(this.items); b.dead = new Map(this.dead);
    b.factions = new Map([...this.factions].map(([k, f]) => [k, { ...f }])); b.topics = new Set(this.topics); b.scripts = new Set(this.scripts);
    b.spells = new Set(this.spells); b.disp = new Map(this.disp); b.locals = new Map(this.locals); b.stats = new Map(this.stats); b.got = new Map(this.got); b.lines = new Set(this.lines); b.menus = new Map(this.menus); b.shown = new Map(this.shown);
    return b;
  }
  item(id: string, n: number): void {
    const g = GOLD[id];
    const k = g ? 'gold_001' : id, v = Math.max(0, (this.items.get(k) ?? 0) + n * (g ?? 1));
    if (v === 0) this.items.delete(k); else this.items.set(k, v);
  }
  give(id: string, n: number): void {
    const g = GOLD[id];
    this.item(id, n);
    this.got.set(g ? 'gold_001' : id, (this.got.get(g ? 'gold_001' : id) ?? 0) + n * (g ?? 1));
  }
}

/** One effect of a line, in the order the script writes them. */
export type Did = { op: string; quest?: string; stage?: number; raised?: boolean; target?: string };

const tokens = (line: string): string[] => [...line.matchAll(/"([^"]*)"|[^\s,"()]+|[()]/g)].map((m) => lc(m[1] ?? m[0]));

/** Runs a dialogue result on `b` as the engine would: the journal, items, globals, factions, topics, scripts,
 *  spells and disposition. `else` arms are followed when the test can be read, and left out when it cannot. */
export function run(tools: Tools, b: Body, text: string | undefined, npcId: string): { did: Did[]; other: string[] } {
  const did: Did[] = [], other: string[] = [];
  const npc = tools.db.npcs.get(npcId);
  const own = tools.db.scripts.get(tools.db.scriptOf.get(npcId) ?? '') ?? '';
  const isLocal = (n: string): boolean => new RegExp(`^\\s*(short|long|float)\\s+${n}\\b`, 'im').test(own);
  const globalOf = (n: string): number => b.globals.get(n) ?? tools.db.globals.get(n) ?? 0;
  const value = (t: string[]): number | undefined => {
    const w = t.filter((x) => x !== '(' && x !== ')');
    const one = (x: string | undefined): number | undefined => {
      if (x === undefined) return undefined;
      if (/^-?[\d.]+$/.test(x)) return Number(x);
      if (tools.db.globals.has(x)) return globalOf(x);
      if (isLocal(x)) return b.locals.get(`${npcId}|${x}`) ?? 0;
      return undefined;
    };
    if (w[0] === 'getjournalindex') return b.journal.get(w[1] ?? '') ?? 0;
    if (w[0] === 'player->getitemcount' || (w[0] === 'player' && w[1] === '->getitemcount')) return b.items.get(w[w.length - 1]!) ?? 0;
    if (w.length === 1) return one(w[0]);
    if (w.length === 3 && ['+', '-', '*', '/'].includes(w[1]!)) {
      const x = one(w[0]), y = one(w[2]);
      if (x === undefined || y === undefined) return undefined;
      return w[1] === '+' ? x + y : w[1] === '-' ? x - y : w[1] === '*' ? x * y : x / y;
    }
    return undefined;
  };
  const test = (s: string): boolean => {
    const m = /^(.*?)(==|!=|>=|<=|>|<)(.*)$/.exec(s.replace(/[()]/g, ' '));
    const x = m ? value(tokens(m[1]!)) : value(tokens(s)), y = m ? value(tokens(m[3]!)) : 0;
    if (x === undefined || y === undefined) { other.push(`if ${s}`); return false; }
    if (!m) return x !== 0;
    return m[2] === '==' ? x === y : m[2] === '!=' ? x !== y : m[2] === '>=' ? x >= y : m[2] === '<=' ? x <= y : m[2] === '>' ? x > y : x < y;
  };
  const stack: { on: boolean; taken: boolean }[] = [];
  const live = (): boolean => stack.every((s) => s.on);
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    let line = raw.replace(/;.*$/, '').trim();
    if (!line) continue;
    const kw = /^(if|elseif|else|endif)\b(.*)$/i.exec(line);
    if (kw) {
      const k = lc(kw[1]), top = stack[stack.length - 1];
      if (k === 'if') { const on = live() && test(kw[2]!); stack.push({ on, taken: on }); }
      else if (k === 'endif') stack.pop();
      else if (top) { const on = !top.taken && stack.slice(0, -1).every((s) => s.on) && (k === 'else' || test(kw[2]!)); top.on = on; top.taken ||= on; }
      continue;
    }
    if (!live()) continue;
    let who = npcId, named = false;
    const arrow = /^\s*(?:"([^"]+)"|([\w' -]+?))\s*->\s*(.*)$/.exec(line);
    if (arrow) { who = lc(arrow[1] ?? arrow[2]).trim(); line = arrow[3]!; named = true; }
    const t = tokens(line), op = t[0] ?? '';
    const num = (i: number, d: number): number => value(t.slice(i, i + 1)) ?? d;
    const fac = (i: number): string | undefined => t[i] ?? npc?.faction;
    const faction = (f: string | undefined): { rank: number; rep: number; out: boolean } | undefined => {
      if (!f) return undefined;
      let x = b.factions.get(f);
      if (!x) b.factions.set(f, x = { rank: 0, rep: 0, out: false });
      return x;
    };
    switch (op) {
      case 'journal': case 'setjournalindex': {
        const q = t[1] ?? '', n = num(2, 0), had = b.journal.get(q);
        const raised = had === undefined || (op === 'journal' ? n > had : n !== had);
        if (raised) { b.journal.set(q, n); lineGave(b, q, n, true); }
        did.push({ op, quest: q, stage: n, raised });
        break;
      }
      case 'set': {
        const m = /^set\s+(?:"([^"]+)"|([\w']+))(?:\.(\w+))?\s+to\s+(.*)$/i.exec(line);
        const v = m ? value(tokens(m[4]!)) : undefined;
        if (!m || v === undefined) { other.push(line); break; }
        const x = lc(m[1] ?? m[2]);
        if (m[3]) b.locals.set(`${x}|${lc(m[3])}`, v);
        else if (isLocal(x)) b.locals.set(`${npcId}|${x}`, v);
        else if (tools.db.globals.has(x)) b.globals.set(x, v);
        else other.push(line);
        break;
      }
      case 'additem': case 'removeitem':
        if (who === 'player') { if (op === 'additem') b.give(t[1] ?? '', num(2, 1)); else b.item(t[1] ?? '', -num(2, 1)); }
        break;
      case 'addspell': if (who === 'player') b.spells.add(t[1] ?? ''); break;
      case 'removespell': if (who === 'player') b.spells.delete(t[1] ?? ''); break;
      case 'addtopic': b.topics.add(t[1] ?? ''); break;
      case 'startscript': b.scripts.add(t[1] ?? ''); break;
      case 'stopscript': b.scripts.delete(t[1] ?? ''); break;
      case 'pcjoinfaction': { const f = faction(fac(1)); if (f && f.rank === 0) f.rank = 1; break; }
      case 'pcraiserank': { const f = faction(fac(1)); if (f) f.rank += 1; break; }
      case 'pclowerrank': { const f = faction(fac(1)); if (f) f.rank = Math.max(0, f.rank - 1); break; }
      case 'pcexpell': { const f = faction(fac(1)); if (f) f.out = true; break; }
      case 'pcclearexpelled': { const f = faction(fac(1)); if (f) f.out = false; break; }
      case 'modpcfacrep': case 'setpcfacrep': { const f = faction(fac(2)); if (f) f.rep = (op === 'setpcfacrep' ? 0 : f.rep) + num(1, 0); break; }
      case 'moddisposition': case 'setdisposition': {
        const base = tools.db.npcs.get(who)?.disposition ?? 50;
        b.disp.set(who, op === 'moddisposition' ? (b.disp.get(who) ?? 0) + num(1, 0) : num(1, 0) - base);
        break;
      }
      case 'modreputation': case 'setreputation': if (who === 'player') b.stats.set('reputation', (op === 'setreputation' ? 0 : b.stats.get('reputation') ?? 0) + num(1, 0)); break;
      case 'setpccrimelevel': b.stats.set('bounty', num(1, 0)); break;
      case 'payfine': case 'payfinethief': b.stats.set('bounty', 0); break;
      case 'enable': case 'disable': b.shown.set(who, op === 'enable'); did.push({ op, target: who }); break;
      case 'goodbye': case 'choice': case 'messagebox': case 'showmap': case 'playsound': break;
      default: other.push(`${named ? `${who}->` : ''}${line}`);
    }
  }
  return { did, other };
}

/** `b` as tools/dialogue-filter.mjs reads a character, in front of `npc`. */
export function stateOf(tools: Tools, b: Body, npcId: string, choice?: number): Record<string, unknown> {
  const npc = tools.db.npcs.get(npcId);
  const o = <V>(m: Map<string, V>): Record<string, V> => Object.fromEntries(m);
  const f = npc?.faction ? b.factions.get(npc.faction) : undefined;
  const s = (k: string, d: number): number => b.stats.get(k) ?? d;
  return {
    journal: o(b.journal), globals: { ...o(b.globals), ...(b.stats.has('hour') ? { gamehour: b.stats.get('hour')! } : {}) }, items: o(b.items), dead: o(b.dead), choice: choice ?? -1,
    factions: Object.fromEntries([...b.factions].filter(([, x]) => x.rank > 0).map(([k, x]) => [k, x.rank - 1])),
    locals: Object.fromEntries([...b.locals].filter(([k]) => k.startsWith(`${npcId}|`) || k.startsWith('*|')).map(([k, v]) => [k.slice(k.indexOf('|') + 1), v])),
    disposition: { [npcId]: Math.min(100, Math.max(s('liked', 0), (npc?.disposition ?? 50) + (npc?.race === 'dark elf' ? 5 : 0) - 10 + (b.disp.get(npcId) ?? 0))) },
    funcs: { ...Object.fromEntries([...b.stats].filter(([k]) => /^fn\d+$/.test(k)).map(([k, v]) => [k.slice(2), v])), 39: f?.out ? 1 : 0, 60: b.globals.get('pcvampire') === 1 ? 1 : 0, 43: s('bounty', 0),
      44: npc && npc.female !== true ? 1 : 0, 45: npc?.race === 'dark elf' ? 1 : 0, 63: b.stats.get(`talked|${npcId}`) ?? 0 },
  };
}

export type Played = { ok: boolean; why?: string; infos: string[]; did: Did[] };
export type OpenMenu = { topic: string; info: string; quest: string; stage: number };
/** cutmenu.lua: a line that writes a stage and asks is kept until any other line of that speaker, the answer, is said. */
function menuOf(b: Body, npc: string, topic: string, a: Answer): void {
  const text = (a.result ?? '').replace(/;.*$/gm, ''), cur = b.menus.get(npc), j = /^\s*journal[\s,]+"?([^",\r\n]+?)"?[\s,]+(\d+)/im.exec(text);
  const asks = /^\s*choice[\s,"]/im.test(text) && !/^\s*goodbye\s*$/im.test(text), at = j ? { quest: lc(j[1]), stage: Number(j[2]) } : cur;
  if (asks && at) b.menus.set(npc, { topic, info: a.info!, quest: at.quest, stage: at.stage }); else b.menus.delete(npc);
}
/** One talk step on `b`: the topic, the answers to its choices, what they wrote. Fails when another line answers. */
export function talk(tools: Tools, b: Body, step: PlanStep): Played {
  const npc = lc(step.npc), infos: string[] = [], did: Did[] = [];
  const topic = (x: string | null | undefined): string => x ?? 'greeting', ok = (x: Answer, want?: string): boolean => !!x.info && (x.info === want || !!step.sameInfo?.includes(x.info));
  const at = (what: string, choice?: number, dice?: number): Answer => {
    const st = stateOf(tools, b, npc, choice) as { globals: Record<string, number>; funcs: Record<string, number> };
    if (dice !== undefined) st.globals['random100'] = dice;
    if (step.expectRank !== undefined) st.funcs['2'] = 3;
    return tools.answer(tools.db, { npc, topic: what, cell: step.cell ?? '', state: st });
  };
  const ask = (choice?: number): Answer => {
    let x = at(topic(step.topic), choice);
    for (let d = 0; step.again && choice === undefined && !ok(x, step.expectInfo) && d < 100; d++) x = at(topic(step.topic), choice, d);
    return x;
  };
  const say = (a: Answer, what = topic(step.topic)): void => { infos.push(a.info!); did.push(...run(tools, b, a.result, npc).did); menuOf(b, npc, lc(what), a); };
  for (const p of step.before ?? []) {
    let x = at(topic(p.topic));
    if (x.info !== p.expectInfo) return { ok: false, why: `${npc} on "${topic(p.topic)}" before it: ${x.info ?? 'no line'}, not ${p.expectInfo}`, infos, did };
    say(x, topic(p.topic));
    for (const c of p.choices ?? []) { x = at(topic(p.topic), c.n); if (x.info !== c.expectInfo) return { ok: false, why: `${npc}, answer ${c.n} before it: ${x.info ?? 'no line'}, not ${c.expectInfo}`, infos, did }; say(x, topic(p.topic)); }
  }
  // A menu left open opens first (cutmenu.lua): the plan goes on from the line it stands at, the opener or an answer in the middle of the chain.
  const menu = b.menus.get(npc), chain = [step.expectInfo, ...(step.choices ?? []).map((c) => c.expectInfo)];
  const at0 = menu && b.journal.get(menu.quest) === menu.stage ? chain.lastIndexOf(menu.info) : -1, from = at0 >= 0 && at0 < chain.length - 1 ? at0 : -1;
  let a: Answer;
  if (from < 0) {
    a = ask();
    for (let i = 0; i < 4 && a.info && !ok(a, step.expectInfo) && step.mayAnswerFirst?.includes(a.info); i++) { say(a); a = ask(); }
    if (!ok(a, step.expectInfo)) return { ok: false, why: `${npc} on "${topic(step.topic)}": ${a.info ?? 'no line'}, not ${step.expectInfo}${a.unsure.length ? ` (${a.unsure.length} unsure)` : ''}`, infos, did };
    say(a);
  }
  for (const c of (step.choices ?? []).slice(Math.max(0, from))) {
    a = ask(c.n);
    if (a.info !== c.expectInfo) return { ok: false, why: `${npc}, answer ${c.n}: ${a.info ?? 'no line'}, not ${c.expectInfo}`, infos, did };
    say(a);
  }
  b.stats.set(`talked|${npc}`, 1);
  return { ok: true, infos, did };
}

const SKILLS = ['block', 'armorer', 'mediumarmor', 'heavyarmor', 'bluntweapon', 'longblade', 'axe', 'spear', 'athletics', 'enchant', 'destruction', 'alteration', 'illusion', 'conjuration',
  'mysticism', 'restoration', 'alchemy', 'unarmored', 'security', 'sneak', 'acrobatics', 'lightarmor', 'shortblade', 'marksman', 'mercantile', 'speechcraft', 'handtohand'];
/** The attribute conditions' function numbers: strength is 10, the others follow the skills. */
const ATTRIBUTE_FN: Record<string, number> = { strength: 10, intelligence: 51, willpower: 52, agility: 53, speed: 54, endurance: 55, personality: 56, luck: 57 };
/** What the filters ask of every character, for one who meets none of the special cases. */
export const PLAIN_FN: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 100, 5: 0, 6: 1, 7: 100, 8: 50, 9: 100, 38: 0, 40: 0, 41: 0, 42: 5, 43: 0, 44: 1, 45: 0, 47: 0, 48: 0, 49: 0, 58: 0, 59: 0, 60: 0, 61: 0, 62: 0, 63: 0,
  64: 0, 65: 0, 66: 0, 67: 0, 68: 0, 69: 0, 70: 0, 71: 0, 73: 0, ...Object.fromEntries(SKILLS.map((_, i) => [11 + i, 5])), ...Object.fromEntries(Object.values(ATTRIBUTE_FN).map((f) => [f, 40])) };

/** `quest:stage` -> what every line that writes the stage gives beside it (phase-quests.json), and those lines. The server
 *  holds it for a character with the stage, once per line (findings 736, 737). So a stage met without its talk brings it. */
export const lineGives = new Map<string, { lines: string[]; items: [string, number][]; reputation: number }>();
function lineGave(b: Body, quest: string, stage: number, said = false): void {
  const g = lineGives.get(`${quest}:${stage}`);
  if (!g) return;
  const first = (what: string): boolean => { const had = g.lines.some((l) => b.lines.has(`${l}|${what}`)); for (const l of g.lines) b.lines.add(`${l}|${what}`); return !had && !said; };
  for (const [id, n] of g.items) if (first(id)) b.give(id, n);
  if (g.reputation && first('raise')) b.stats.set('reputation', (b.stats.get('reputation') ?? 0) + g.reputation);
}

/** Meets a step's seams on `b`: what the player does between two talks (finds the item, kills the target, joins). */
export function meet(b: Body, seams: readonly Seam[] | undefined): { items: [string, number][]; kills: [string, number][]; stages: [string, number][]; unmet: string[] } {
  const items: [string, number][] = [], kills: [string, number][] = [], stages: [string, number][] = [], unmet: string[] = [];
  const fac = (id: string): { rank: number; rep: number; out: boolean } => { let f = b.factions.get(id); if (!f) b.factions.set(id, f = { rank: 0, rep: 0, out: false }); return f; };
  const fn = (code: number, v: number): void => { b.stats.set(`fn${code}`, v); };
  for (const s of seams ?? []) {
    switch (s.k) {
      case 'item': b.item(lc(s.id), s.n ?? 1); items.push([lc(s.id), s.n ?? 1]); break;
      case 'dead': b.dead.set(lc(s.npc), Math.max(b.dead.get(lc(s.npc)) ?? 0, s.n ?? 1)); kills.push([lc(s.npc), s.n ?? 1]);
        if (s.counts) { if (s.counts.npc) b.locals.set(`${lc(s.counts.npc)}|${lc(s.counts.name)}`, s.counts.value); else b.globals.set(lc(s.counts.name), s.counts.value); }
        break;
      case 'journal': b.journal.set(lc(s.quest), s.value!); lineGave(b, lc(s.quest), s.value!); stages.push([lc(s.quest), s.value!]); break;
      case 'global': b.globals.set(lc(s.name), s.value!); break;
      case 'local': b.locals.set(`${lc(s.npc)}|${lc(s.name)}`, s.value!); break;
      case 'faction': { const f = fac(lc(s.id)); f.rank = Math.max(f.rank, s.rank ?? 1); break; }
      case 'reputation': { const f = fac(lc(s.faction)); f.rep = Math.max(f.rep, s.value!); break; }
      case 'expel': fac(lc(s.faction)).out = true; break;
      case 'disposition': b.disp.set(lc(s.npc), (b.disp.get(lc(s.npc)) ?? 0) + s.value!); break; // below 0: a line for somebody disliked (HT_SpyBaladas 60)
      case 'level': fn(6, s.value!); break;
      case 'health': fn(64, s.value!); break;
      case 'pcreputation': b.stats.set('reputation', s.value!); fn(5, s.value!); break;
      case 'skill': fn(11 + SKILLS.indexOf(lc(s.id)), s.value!); break;
      case 'attribute': fn(ATTRIBUTE_FN[lc(s.id)]!, s.value!); fn(2, 3); break; // asked only for a rank: its requirements are met now
      // Done instead of written since 2026-12-22: what the speaker's script then reads off it (quest-plans.mjs).
      case 'worn': b.item(lc(s.id), 1); items.push([lc(s.id), 1]); if (s.npc) b.locals.set(`${lc(s.npc)}|${lc(s.name)}`, 1); else if (s.name) b.globals.set(lc(s.name), 1); break;
      case 'put': for (const i of s.items ?? []) b.item(lc(i), -1); b.locals.set(`${lc(s.npc)}|${lc(s.name)}`, 1); break;
      case 'spell': b.locals.set(`${lc(s.npc)}|${lc(s.name)}`, 1); break;
      case 'led': b.locals.set(`${lc(s.npc)}|${lc(s.name)}`, s.value!); break;
      case 'soul': b.locals.set(`${lc(s.npc)}|${lc(s.name)}`, s.value!); break; // the script counts the filled gem into it
      case 'clothes': fn(42, s.value!); break;
      case 'talk': b.stats.set(`talked|${lc(s.npc)}`, 1); fn(63, 1); break;
      case 'hour': { // the clock, and what the speaker's script reads from it
        b.stats.set('hour', s.value!);
        const m = /^local (\S+) eq (-?\d+)/.exec(s.why ?? '');
        if (m) b.locals.set(`*|${m[1]!}`, Number(m[2]));
        break;
      }
      case 'vampire': b.globals.set('pcvampire', 1); b.globals.set('vampclan', ['aundae', 'berne', 'quarra'].indexOf(lc(s.clan)) + 1); break;
      default: {
        // What the plan's runner has no hook for (a vampire, a rank's requirements met): given here as asked.
        const m = /^function #(\d+) (eq|ge|gt|ne|le|lt) (-?\d+)$/.exec(s.what ?? '');
        if (m) fn(Number(m[1]), m[2] === 'gt' ? Number(m[3]) + 1 : m[2] === 'lt' ? Number(m[3]) - 1 : m[2] === 'ne' ? (Number(m[3]) === 0 ? 1 : 0) : Number(m[3]));
        else if (/^RankRequirement 3/.test(s.what ?? '')) fn(2, 3);
        else unmet.push(s.what ?? s.k);
      }
    }
  }
  return { items, kills, stages, unmet };
}

/** Where a script's step has the character go (`reach`, since 23 December), said as what the step asks for: the thing they pick up
 *  there (the Dwemer cube, which Hasphat's next line asks for), the one they carry, the one they kill. */
export const fetched = (p: HPlan): HPlan => ({ ...p, steps: p.steps.map((s) => {
  if (s.act !== 'script') return s;
  const thing = s.reach?.takes ? s.reach.npc : s.item, has = (k: string, id: string): boolean => (s.seams ?? []).some((m) => m.k === k && lc(k === 'dead' ? m.npc : m.id) === lc(id));
  const more: Seam[] = [];
  if (thing && !has('item', thing)) more.push({ k: 'item', id: thing, n: 1 });
  if (s.reach?.strike?.dead && !has('dead', s.reach.npc)) more.push({ k: 'dead', npc: s.reach.npc, n: 1 });
  return more.length ? { ...s, seams: [...s.seams ?? [], ...more] } : s;
}) });
/** Plays one step on `b` (its seams first), or says why it cannot. A kill, a script or a hook writes its stage. */
export function play(tools: Tools, b: Body, plan: HPlan, s: PlanStep): Played {
  meet(b, s.seams);
  if (s.act === 'talk') {
    const t = talk(tools, b, s);
    if (t.ok && s.stage !== undefined && (b.journal.get(plan.id) ?? -1) < s.stage) return { ...t, ok: false, why: `stage ${b.journal.get(plan.id) ?? '-'}, not ${s.stage}` };
    return t;
  }
  if (s.act === 'kill' && s.npc && !b.dead.get(lc(s.npc))) b.dead.set(lc(s.npc), 1);
  const had = b.journal.get(plan.id) ?? -1;
  if (had < s.stage) { b.journal.set(plan.id, s.stage); lineGave(b, plan.id, s.stage); }
  for (const x of s.also ?? []) if (x.npc) b.locals.set(`${lc(x.npc)}|${lc(x.name)}`, x.value); else b.globals.set(lc(x.name), x.value); // what the same script sets beside the stage (the booze found)
  // An arena duel ends in its victim's own script (Trebonius, Varus Vatinius), which does not run here; the server ends it for whoever is not in the pit (697).
  if (s.act === 'kill' && b.globals.get('duelactive')) b.globals.set('duelactive', 0);
  return { ok: true, infos: [], did: [{ op: 'journal', quest: plan.id, stage: s.stage, raised: had < s.stage }] };
}
/** The rest of the plan from where `b` stands, alone: ok when it reaches the stage the plan ends on. A step that
 *  does not go through is tried again after what a player would do next: get what the steps before it needed
 *  (kill the target, find the item), then ask the earlier speakers once more. */
export function finish(tools: Tools, b: Body, plan: HPlan, end: number): { ok: boolean; why: string[]; again: number[] } {
  const why: string[] = [], again: number[] = [];
  const at = (): number => b.journal.get(plan.id) ?? -1;
  plan.steps.forEach((s, i) => {
    if (at() >= (s.stage ?? 0)) return;
    const was = b.clone();
    let t = play(tools, b, plan, s);
    if (t.ok) return;
    const before = plan.steps.slice(0, i);
    restore(b, was);
    for (const x of before) meet(b, x.seams?.filter((m) => m.k !== 'journal' || (b.journal.get(lc(m.quest)) ?? -1) < m.value!));
    // The replay tells the server of no death, so the friend's page was told of none: partydrops.ts plays those on the server itself.
    for (const x of before) if (x.act === 'kill' && x.npc && !b.dead.get(lc(x.npc))) b.dead.set(lc(x.npc), 1);
    const found = b.clone();
    t = play(tools, b, plan, s);
    if (t.ok) return;
    // Or they flatter or taunt the speaker first: what is held against the friend here is only how much they are liked.
    for (const liked of s.act === 'talk' ? [100, 40, 20, 0, -100] : []) {
      restore(b, found); b.disp.set(lc(s.npc), liked);
      if (play(tools, b, plan, { ...s, seams: s.seams?.filter((m) => m.k !== 'disposition') }).ok) return;
    }
    restore(b, found);
    for (const x of before) {
      if (x.act !== 'talk') continue;
      const c = b.clone(), r = talk(tools, c, x);
      if (r.ok) { restore(b, c); again.push(x.stage); }
    }
    t = play(tools, b, plan, s);
    if (!t.ok) { restore(b, found); why.push(`${s.stage}: ${t.why}`); }
  });
  return { ok: at() >= end, why, again };
}
const restore = (b: Body, from: Body): void => { Object.assign(b, from.clone()); };
export function fresh(): Body {
  const b = new Body();
  for (const k in PLAIN_FN) b.stats.set(`fn${k}`, PLAIN_FN[k as unknown as number]!);
  return b;
}
