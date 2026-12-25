// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Plays one script of the game by itself, frame by frame, against a small world: who is shown, which locks are set, what was
// handed out, the journal. What the script asks of anything else (a distance, a rank, another script's local) is an input that
// the caller, or a seeded random player, gives. Findings 1410 to 1414 use it to ask what a login changes: the same life is
// played twice, once with the page kept and once with a new page (relogTwins).

export type World = {
  shown: Map<string, boolean>; locks: Map<string, number>; journal: Map<string, number>; items: Map<string, number>;
  globals: Map<string, number>; inputs: Map<string, number>; log: string[]; events: Set<string>; entered: boolean; dt: number;
};
export const newWorld = (globals: Iterable<[string, number]> = []): World => ({ shown: new Map(), locks: new Map(), journal: new Map(), items: new Map(),
  globals: new Map(globals), inputs: new Map(), log: [], events: new Set(), entered: true, dt: 0.5 });
export const copyWorld = (w: World): World => ({ ...w, shown: new Map(w.shown), locks: new Map(w.locks), journal: new Map(w.journal), items: new Map(w.items),
  globals: new Map(w.globals), inputs: new Map(w.inputs), log: [], events: new Set(w.events) });

type Node = { line: string; n: string[] } | { arms: { asks: string[] | null; body: Node[] }[]; loop?: boolean };
export type Script = { id: string; locals: string[]; body: Node[]; asks: Map<string, number[]> };

const tokens = (s: string): string[] => (s.replace(/;.*$/, '').match(/"[^"]*"|->|==|!=|<=|>=|[-+]?\d+\.?\d*(?![\w'])|\.\d+|[A-Za-z_][\w']*(?:\.[A-Za-z_]\w*)?|[-+*/()<>=.]/g) ?? [])
  .map((t) => t.replace(/^"(.*)"$/, '"$1').toLowerCase()).filter((t) => t !== '"');
const COMPARES = new Set(['==', '=', '!=', '<', '<=', '>', '>=']);
/** Functions that answer something, and how many arguments they take. */
const ASKS: Record<string, number> = { getjournalindex: 1, getdisabled: 0, getitemcount: 1, getdeadcount: 1, getdistance: 1, getsecondspassed: 0, cellchanged: 0, menumode: 0, onactivate: 0, ondeath: 0,
  onmurder: 0, onknockout: 0, getbuttonpressed: 0, random: 1, getpccell: 1, getspelleffects: 1, geteffect: 1, getsoundplaying: 1, getpos: 1, getangle: 1, getstartingpos: 1, getstartingangle: 1,
  gethealth: 0, getmagicka: 0, getfatigue: 0, getlocked: 0, saydone: 0, getaipackagedone: 0, getcurrentaipackage: 0, gettarget: 1, getdetected: 1, getlos: 1, getlineofsight: 1, getdisposition: 0, getpcrank: -1,
  getattacked: 0, hitonme: 1, hitattemptonme: 1, getcommondisease: 0, getblightdisease: 0, getpccrimelevel: 0, getwaterlevel: 0, getstandingpc: 0, getstandingactor: 0, getcollidingpc: 0, getcollidingactor: 0,
  getweapondrawn: 0, getspellreadied: 0, getpcsleep: 0, getinterior: 0, iswerewolf: 0, hasitemequipped: 1, hassoulgem: 1, getcurrentweather: 0, getpcfacrep: -1, getreputation: 0, getlevel: 0, getscale: 0,
  getpcrunning: 0, getpcsneaking: 0, getpcjumping: 0, scriptrunning: 1, getforcesneak: 0, getrace: 1, getspell: 1, getwindspeed: 0, getsecundaphase: 0, getmasserphase: 0, getcurrenttime: 0, getfight: 0, getflee: 0,
  getalarm: 0, gethello: 0, getarmortype: 1, getweapontype: 0, getinvisibile: 0, getwerewolfkills: 0, getplayercontrolsdisabled: 0, getfactionreaction: 2, samefaction: 0, getpcexpelled: -1, pcexpelled: -1, getplayerfightingdisabled: 0 };
const isStat = (f: string): boolean => /^get(?!item|dead|dist|journal|pos|angle)[a-z]+$/.test(f);

export function parse(id: string, text: string): Script {
  const locals: string[] = [], root: Node[] = [], asks = new Map<string, number[]>();
  const open: { node?: Extract<Node, { arms: unknown }>; body: Node[] }[] = [{ body: root }];
  for (const raw of text.split(/\r?\n/)) {
    const n = tokens(raw);
    const h = n[0];
    if (h === undefined || h === 'begin' || h === 'end') continue;
    if (h === 'short' || h === 'long' || h === 'float') { if (n[1]) locals.push(n[1].replace('"', '')); continue; }
    if (h === 'if' || h === 'while') {
      const node = { arms: [{ asks: n.slice(1), body: [] as Node[] }], ...(h === 'while' ? { loop: true } : {}) };
      open.at(-1)!.body.push(node);
      open.push({ node, body: node.arms[0]!.body });
    } else if (h === 'elseif' || h === 'else') {
      const top = open.at(-1)!;
      if (!top.node) continue;
      top.body = [];
      top.node.arms.push({ asks: h === 'else' && n[1] !== 'if' ? null : n.slice(h === 'else' ? 2 : 1), body: top.body });
    } else if (h === 'endif' || h === 'endwhile') { if (open.length > 1) open.pop(); } else open.at(-1)!.body.push({ line: raw.trim(), n });
    // What a comparison asks after, for the inputs worth trying.
    const at = n.findIndex((t) => COMPARES.has(t));
    if (at > 0 && /^(?:if|elseif|while)$/.test(h)) {
      const key = n.slice(1, at).filter((t) => t !== '(' && t !== ')').join(' '), v = Number(n[at + 1]);
      if (Number.isFinite(v)) asks.set(key, [...new Set([...(asks.get(key) ?? []), v])]);
    }
  }
  return { id, locals: [...new Set(locals)], body: root, asks };
}

const nameOf = (t: string | undefined): string => (t ?? '').replace(/^"/, '');

/** One frame. `own`: the locals, changed in place. `self`: the object the script is on. */
export function frame(s: Script, own: Map<string, number>, w: World, self = 'self'): void {
  let steps = 0;
  const is = new Set(s.locals);
  const read = (key: string): number => {
    if (is.has(key)) return own.get(key) ?? 0;
    if (w.globals.has(key)) return w.globals.get(key)!;
    return w.inputs.get(key) ?? 0;
  };
  const call = (ref: string, f: string, a: string[]): number => {
    const on = ref === '' ? self : ref;
    switch (f) {
      case 'getjournalindex': return w.journal.get(nameOf(a[0])) ?? 0;
      case 'getdisabled': return w.shown.get(on) === false ? 1 : 0;
      case 'getsecondspassed': return w.dt;
      case 'cellchanged': return w.entered ? 1 : 0;
      case 'getlocked': return (w.locks.get(on) ?? 0) > 0 ? 1 : 0;
      case 'getbuttonpressed': return w.inputs.get('getbuttonpressed') ?? -1;
      case 'saydone': case 'getaipackagedone': return w.inputs.get(`${ref} -> ${f}`) ?? w.inputs.get(f) ?? 1;
      case 'getitemcount': return (w.items.get(`${on} ${nameOf(a[0])}`) ?? 0) + (w.inputs.get([ref && `${ref} ->`, f, ...a].filter(Boolean).join(' ').replace(/"/g, '')) ?? 0);
      default:
    }
    if (w.events.has(f)) return 1;
    return w.inputs.get([ref && `${ref} ->`, f, ...a].filter(Boolean).join(' ').replace(/"/g, '')) ?? 0;
  };
  const evaluate = (t: string[]): number => {
    let i = 0;
    const atom = (): number => {
      const x = t[i++];
      if (x === undefined) return 0;
      if (x === '(') { const v = compare(); if (t[i] === ')') i++; return v; }
      if (x === '-') return -atom();
      if (/^[-+]?\.?\d/.test(x)) return Number(x);
      let ref = '', f = x;
      if (t[i] === '->') { ref = nameOf(x); f = t[i + 1] ?? ''; i += 2; }
      f = nameOf(f);
      if (t[i] === '.' && t[i + 1] !== undefined) { f = `${f}.${t[i + 1]}`; i += 2; }
      if (!(f in ASKS) && !isStat(f)) return ref ? w.inputs.get(`${ref}.${f}`) ?? 0 : read(f);
      const n = ASKS[f] ?? 0, a: string[] = [];
      for (let k = 0; k < Math.abs(n); k++) { if (t[i] === undefined || COMPARES.has(t[i]!) || t[i] === ')' || (n < 0 && !t[i]!.startsWith('"'))) break; a.push(t[i++]!); }
      return call(ref, f, a);
    };
    const mul = (): number => { let v = atom(); while (t[i] === '*' || t[i] === '/') { const o = t[i++]; const r = atom(); v = o === '*' ? v * r : r === 0 ? 0 : v / r; } return v; };
    const add = (): number => {
      let v = mul();
      while (t[i] === '+' || t[i] === '-' || /^[-+]\d/.test(t[i] ?? '')) { if (/^[-+]\d/.test(t[i]!)) { v += Number(t[i++]); continue; } const o = t[i++]; const r = mul(); v = o === '+' ? v + r : v - r; }
      return v;
    };
    const compare = (): number => {
      const v = add(), o = t[i];
      if (o === undefined || !COMPARES.has(o)) return v;
      i++;
      const r = add();
      return (o === '==' || o === '=' ? v === r : o === '!=' ? v !== r : o === '<' ? v < r : o === '<=' ? v <= r : o === '>' ? v > r : v >= r) ? 1 : 0;
    };
    return compare();
  };
  const act = (line: string, n: string[]): void => {
    let ref = '', k = 0;
    if (n[1] === '->') { ref = nameOf(n[0]); k = 2; }
    const op = nameOf(n[k]), a = n.slice(k + 1), on = ref === '' ? self : ref;
    if (op === 'set') {
      const to = a.indexOf('to');
      const name = a.slice(0, to).map(nameOf).join('');
      const v = evaluate(a.slice(to + 1));
      if (is.has(name)) own.set(name, v); else if (name.includes('.')) w.inputs.set(name, v); else w.globals.set(name, v);
      return;
    }
    // "disable reeh_jah" is the engine's "disable" with a word too many: the object itself.
    if (op === 'enable') w.shown.set(on, true);
    else if (op === 'disable') w.shown.set(on, false);
    else if (op === 'setdelete') w.shown.set(on, false);
    else if (op === 'lock') w.locks.set(on, Number(a[0] ?? 1) || 1);
    else if (op === 'unlock') w.locks.set(on, 0);
    else if (op === 'journal') { const q = nameOf(a[0]), v = Number(a[1] ?? 0); if (v > (w.journal.get(q) ?? 0)) { w.journal.set(q, v); w.log.push(`journal ${q} ${v}`); } } else if (op === 'additem' || op === 'placeitem' || op === 'placeatpc' || op === 'placeatme') {
      const key = op === 'additem' ? `${on} ${nameOf(a[0])}` : `placed ${nameOf(a[0])}`;
      w.items.set(key, (w.items.get(key) ?? 0) + (op === 'additem' ? Number(a[1] ?? 1) || 1 : 1));
      w.log.push(`${op} ${key}`);
    } else if (op === 'removeitem') { const key = `${on} ${nameOf(a[0])}`; w.items.set(key, (w.items.get(key) ?? 0) - (Number(a[1] ?? 1) || 1)); w.log.push(`removeitem ${key}`); } else w.log.push(line.toLowerCase().replace(/\s+/g, ' '));
  };
  const run = (body: Node[]): boolean => { // false: the script has returned
    for (const node of body) {
      if (steps++ > 5000) return false;
      if ('line' in node) {
        if (node.n[0] === 'return') return false;
        act(node.line, node.n);
        continue;
      }
      if (node.loop) { let turns = 0; while (evaluate(node.arms[0]!.asks!) !== 0 && turns++ < 50) if (!run(node.arms[0]!.body)) return false; continue; }
      for (const arm of node.arms) if (arm.asks === null || evaluate(arm.asks) !== 0) { if (!run(arm.body)) return false; break; }
    }
    return true;
  };
  run(s.body);
  w.events.clear();
  w.entered = false;
}

export type Rng = () => number;
export const rng = (seed: number): Rng => { let x = seed >>> 0; return () => { x = (x + 0x6d2b79f5) >>> 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

const EVENT = /^(?:onactivate|ondeath|onmurder|onknockout|getattacked)$/;
const FIXED = /^(?:menumode|cellchanged|getdisabled|getlocked|getsecondspassed)$/;

/** What a random player does next: a step of a quest, a click, a walk up to it, somebody's death, some seconds. */
export type Move = { t: 'journal'; q: string; v: number } | { t: 'event'; e: string } | { t: 'input'; k: string; v: number } | { t: 'global'; k: string; v: number } | { t: 'wait'; frames: number } | { t: 'visit' };
export function nextMove(s: Script, w: World, r: Rng, globals: ReadonlySet<string>): Move {
  const is = new Set(s.locals), keys = [...s.asks.keys()].filter((k) => !is.has(k) && !FIXED.test(k));
  const p = r();
  if (keys.length === 0 || p < 0.25) return { t: 'wait', frames: 1 + Math.floor(r() * 12) };
  if (p < 0.37) return { t: 'visit' };
  const k = keys[Math.floor(r() * keys.length)]!, plain = k.replace(/"/g, ''), vs = s.asks.get(k)!;
  const v = vs[Math.floor(r() * vs.length)]!;
  if (/^getjournalindex /.test(plain)) return { t: 'journal', q: plain.slice(16), v: v + (r() < 0.75 ? 0 : 1) };
  if (/^onpc/.test(plain) || EVENT.test(plain)) return is.has(plain) ? { t: 'input', k: plain, v: 1 } : { t: 'event', e: plain };
  const near = [v, v, v + 1, v - 1][Math.floor(r() * 4)]!;
  if (globals.has(plain)) return { t: 'global', k: plain, v: near };
  if (/^getdeadcount /.test(plain)) return { t: 'input', k: plain, v: Math.max(w.inputs.get(plain) ?? 0, v) };
  return { t: 'input', k: plain, v: near };
}
export function play(s: Script, own: Map<string, number>, w: World, m: Move, self?: string): void {
  let frames = 2;
  if (m.t === 'journal') { if (m.v > (w.journal.get(m.q) ?? 0)) w.journal.set(m.q, m.v); } else if (m.t === 'event') w.events.add(m.e);
  else if (m.t === 'input') w.inputs.set(m.k, m.v);
  else if (m.t === 'global') w.globals.set(m.k, m.v);
  else if (m.t === 'visit') w.entered = true;
  else frames = m.frames;
  for (let i = 0; i < frames; i++) frame(s, own, w, self);
}
