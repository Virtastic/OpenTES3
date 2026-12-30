// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: a story table of _story.mjs (s2057 to s2064) replayed without a browser, for both friends: every click on
// the retail dialogue (tools/dialogue-filter.mjs, the engine's INFO order and filters), every journal write through the
// server's own Quests with the tables scanned from the retail files, so the friend's credit (stage, topics, globals, items,
// ranks) is the server's, not a copy of its rules. What the replay cannot see is what the browser run is for: the
// engine's fights, doors and scripts; a beat's `run` is taken to do what its script says.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildEffectTables } from '../src/phase/effectcheck';
import { ContentTable } from '../src/core/content-table';
import { Quests } from '../src/core/quests';
import { clientRef, inWorldOrder } from './creditserver';
import type { Player, Roster } from '../src/core/players';
import { PlayerStore } from '../src/persist/playerstore';
import { CellStore } from '../src/persist/cellstore';
import { tmpDataDir } from './helpers';
import { MW, code, retail, type Db } from './sideplan';

export type Pre = { quest?: [string, number]; item?: [string, number]; gvar?: [string, number]; disp?: [string, number]; line?: [string, string]; cmd?: string };
export type Beat = { by?: 'a' | 'b'; friend?: 'credit' | 'first' | 'own' | 'free'; q?: string; stage?: number; name?: string; npc?: string; cell?: string; at?: number[];
  talk?: [string | number, string][]; run?: unknown; set?: [string, number][]; pre?: Pre[]; preBoth?: Pre[]; gets?: string[]; hands?: string[]; mine?: string; alsoGets?: string[]; takes?: string[]; dead?: string[]; gvars?: Record<string, number>; locals?: Record<string, Record<string, number>> };
export type Spec = { start: string; anchors: Record<string, string>; steps: Beat[]; quests: string[]; items?: { a?: string[]; b?: string[]; both?: string[] } };
type Num = Record<string, number>;
type State = { items: Num; dead: Num; disposition: Num; locals: Record<string, Num>; talked: Set<string> };
interface Ans { info: string | null; result?: string; unsure: { id: string; why: string }[] }
const low = (s: string): string => s.toLowerCase();
/** Run from the start of a game: Morrowind's two by the engine, the rest by the masters' SSCR records. */
const START_SCRIPTS = new Set(['main', 'startup', 'tribunalmain', 'marktrstartscript', 'tribfabattackcheck', 'bmstartupscript']);

export const storySkip = (): string | false => (MW && ['Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(join(MW!, f))) ? false : 'no retail Morrowind.esm + Tribunal.esm + Bloodmoon.esm');

/* eslint-disable @typescript-eslint/no-explicit-any */
let cached: Promise<{ db: Db; first: Map<string, [string, { cell: string }]>; tables: any; content: ContentTable; storyKills: Record<string, { quest: string; index: number }[]>; D: any; answer: (db: unknown, q: object) => Ans }> | null = null;
const data = () => (cached ??= (async () => {
  const { db, files } = await retail(), first = new Map<string, [string, { cell: string }]>(); // record -> where it stands first
  for (const [k, p] of db.placed.entries()) if (!first.has(p.id)) first.set(p.id, [k, p]);
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => any };
  const f = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => any; answer: (db: unknown, q: object) => Ans };
  const t = scan(files);
  const tables = inWorldOrder(buildEffectTables(t.refEffects, t.quests)), content = ContentTable.defaults();
  content.effectTables = tables as never; content.setStoryKills(t.storyKills); content.setStoryTalk(t.talk); content.setStoryMouths(t.mouths);
  content.setScriptClasses(t.scriptClasses);
  return { db, first, tables, content, storyKills: t.storyKills as Record<string, { quest: string; index: number }[]>, D: f.loadDialogue(files), answer: f.answer };
})());

/** What a dialogue result or a script's block writes, read line by line. */
export function effectsOf(result: string): { journal: [string, number][]; globals: Num; items: [string, number][]; join: string[]; raise: string[]; scripts: string[]; members: [string, string, number][] } {
  const out = { members: [] as [string, string, number][], journal: [] as [string, number][], globals: {} as Num, items: [] as [string, number][], join: [] as string[], raise: [] as string[], scripts: [] as string[] };
  for (const l of code(result).split(/\r?\n/)) {
    let x = /^\s*journal\s*,?\s*"?([\w'-]+)"?\s*,?\s*(\d+)/i.exec(l); if (x) out.journal.push([low(x[1]!), Number(x[2])]);
    x = /^\s*set\s+"?(\w+)"?\s+to\s+\(?\s*(-?\d+)\s*\)?\s*$/i.exec(l); if (x) out.globals[low(x[1]!)] = Number(x[2]);
    x = /^\s*set\s+(?:"([^"]+)"|(\w+))\.(\w+)\s+to\s+(-?\d+)\s*$/i.exec(l); if (x) out.members.push([low(x[1] ?? x[2]!), low(x[3]!), Number(x[4])]); // set "Uryn Maren".urynmove to 23
    x = /^\s*"?player"?\s*->\s*(add|remove)item\s*,?\s*(?:"([^"]+)"|([^\s",]+))\s*,?\s*(\d+)/i.exec(l); if (x) out.items.push([low(x[2] ?? x[3]!).trim(), (low(x[1]!) === 'add' ? 1 : -1) * Number(x[4])]);
    x = /^\s*startscript\s*,?\s*"?([\w']+)"?/i.exec(l); if (x) out.scripts.push(low(x[1]!));
    x = /^\s*(?:"?player"?\s*->\s*)?pc(join|raise)(?:faction|rank)\s*,?\s*"?([^"]*?)"?\s*$/i.exec(l); if (x) (low(x[1]!) === 'join' ? out.join : out.raise).push(low(x[2]!).trim());
  }
  return out;
}

/** The two friends, their records in a real PlayerStore, and the server's Quests between them. */
export async function rig() {
  const { db, first, tables: t, content, storyKills, D, answer } = await data();
  const dir = tmpDataDir(), players = new PlayerStore(dir, 'w1'), cells = new CellStore(dir);
  const st: Record<string, State> = {};
  const who = (n: string): Player => ({ id: n === 'a' ? 1 : 2, name: n, accountKey: n, charId: n, rank: 0, inWorld: true, cellKey: '0,0', lastInputAt: Date.now(), peer: { sendEvent: () => undefined } }) as unknown as Player;
  const P: Record<string, Player> = { a: who('a'), b: who('b') }, list = [P['a']!, P['b']!];
  for (const n of ['a', 'b']) { st[n] = { items: {}, dead: {}, disposition: {}, locals: {}, talked: new Set() }; players.update(n, (doc) => { doc.journal = {}; doc.journalLog = []; }, 'debounced'); }
  const has = (m: Map<string, Set<number>> | undefined) => (q: string, i: number): boolean => m?.get(q)?.has(i) === true;
  const at = (m: Map<string, unknown> | undefined) => (q: string, i: number): unknown => m?.get(`${q}:${i}`);
  const grouped = (m: Map<string, number[][]> | undefined) => (q: string, x: number, y: number): boolean => x !== y && m?.get(q)?.some((g) => g.includes(x) && g.includes(y)) === true;
  // server.ts's own wiring of the tables, with the items kept here instead of on a client.
  const quests = new Quests({ roster: { inWorld: () => list, activeForAccount: (k: string) => list.find((p) => p.accountKey === k) } as unknown as Roster,
    cells, players, regressAllowed: () => false, partyMembers: () => ['a', 'b'], partyCreditRule: () => 'adjacent',
    scriptClasses: () => (process.env.OMW_SCRIPT_CLASSES === 'off' ? undefined : content.scriptClasses), scriptCensusClass: (id: string) => content.censusClassOf(id), selfKeptScript: (id: string) => content.selfKeptScript(id), // on, as the game ships (OT3-2755)
    questStages: (q: string) => t.questStages.get(q) ?? [], unlistedStage: (q: string, i: number) => t.unlistedStages.get(q)?.has(i) === true,
    alternativeStages: (q: string, x: number, y: number) => t.stageAlternatives.get(q)?.has(`${x}:${y}`) === true,
    stageTopics: at(t.stageTopics), stageStanding: at(t.stageStanding), stageGlobals: at(t.stageGlobals), stageItems: at(t.stageItems), stageFound: at(t.stageFound), stageFell: at(t.stageFell), stageWriters: at(t.stageWriters),
    stageLocals: at(t.stageLocals), stageScripts: at(t.stageScripts), stageSpells: at(t.stageSpells), clockStage: at(t.clockStages),
    creditItem: (m: Player, item: string, n: number) => { const i = st[m.charId]!.items; i[low(item)] = (i[low(item)] ?? 0) + n; },
    finishingStage: has(t.questFinishing), choiceStage: has(t.choiceStages), dreamStage: has(t.dreamStages), bodyStage: has(t.bodyStages), journeyStage: has(t.journeyStages),
    unwrittenStage: has(t.unwrittenStages), pickStage: has(t.pickStages), otherEnding: grouped(t.endingGroups), choiceBetween: grouped(t.choiceGroups),
    endingContinues: (q: string, x: number, y: number) => { for (const todo = [x], seen = new Set<number>(); todo.length > 0;) { const s = todo.pop()!; if (seen.has(s)) continue; seen.add(s); for (const n of t.finishChains.get(q)?.get(s) ?? []) { if (n === y) return true; todo.push(n); } } return false; },
    globalDefault: (g: string) => D.globals.get(low(g)) } as unknown as ConstructorParameters<typeof Quests>[0]);
  const doc = (n: string): any => players.getCached(n)!;
  const stage = (n: string, q: string): number | undefined => doc(n).journal?.[q];
  const write = (n: string, q: string, i: number): void => { P[n]!.lastInputAt = Date.now(); quests.handleEvent(P[n]!, 'JournalEntry', new Map<string, unknown>([['questId', q], ['index', i]]) as never); };
  // An object's local is the character's own; it goes through the server, which hands a credited stage's on to the friend
  // (state@c:14127:2, a speaker's flag). `alone`: on the record only, as below.
  const where = (id: string): { cell: string; key: string; ref: ReturnType<typeof clientRef> } | undefined => {
    const e = first.get(id), ref = e && clientRef(e[0]);
    return e && { cell: e[1].cell, ref: ref!, key: `c:${ref!.__refnum.index}:${ref!.__refnum.contentFile}` };
  };
  const setLocal = (n: string, id: string, name: string, v: number, alone = false): void => {
    const p = where(id);
    if (!p) { (st[n]!.locals[id] ??= {})[name] = v; return; } // brought in by a script: nothing to name it by
    if (alone) { players.update(n, (d) => { (((d.memberVars ??= {})[p.cell] ??= {})[p.key] ??= {})[name] = v; }, 'debounced'); return; }
    for (const x of list) x.cellKey = p.cell;
    quests.handleEvent(P[n]!, 'MemberVarUpdate', new Map<string, unknown>([['ref', p.ref], ['cellKey', p.cell], ['name', name], ['value', v]]) as never);
  };
  const localsOf = (n: string, id: string): Num => {
    const p = where(id), own = p && players.getCached(n)!.memberVars?.[p.cell]?.[p.key];
    return { ...st[n]!.locals[id], ...Object.fromEntries(Object.entries(own ?? {}).map(([k, v]) => [low(k), v as number])) };
  };
  /** What the lines wrote goes on the record; each journal write through the server, so the friend is credited (`alone`: written on the record only). */
  const apply = (n: string, text: string, npc?: string, alone = false): ReturnType<typeof effectsOf> => {
    const e = effectsOf(text), s = st[n]!;
    players.update(n, (d) => {
      for (const [g, v] of Object.entries(e.globals)) if (D.globals.has(g)) (d.globals ??= {} as never)[g as never] = v as never;
      for (const f of e.join) (d.factions ??= {})[f] ??= { rank: 1, reputation: 0 } as never;
      for (const r of e.raise) { const f = r || D.npcs.get(npc ?? '')?.faction; if (f) (d.factions ??= {})[f] = { reputation: 0, ...(d.factions?.[f] ?? {}), rank: (d.factions?.[f]?.rank ?? 0) + 1 } as never; }
      if (e.scripts.length) d.scripts = [...new Set([...(d.scripts ?? []), ...e.scripts])];
    }, 'debounced');
    if (npc) for (const [g, v] of Object.entries(e.globals)) if (!D.globals.has(g)) setLocal(n, npc, g, v, alone);
    for (const [id, g, v] of e.members) setLocal(n, id, g, v, alone);
    for (const [i, k] of e.items) s.items[i] = Math.max(0, (s.items[i] ?? 0) + k);
    for (const [q, i] of e.journal) if (alone) players.update(n, (d) => { (d.journal ??= {})[q] = Math.max(d.journal?.[q] ?? 0, i); }, 'debounced'); else write(n, q, i);
    return e;
  };
  /** The line `npc` says to `n` (`funcs`: what the engine would say of them, a level say; disposition: the record's,
   *  10 lower for a plain newcomer, unless a pre raised it). */
  const ask = (n: string, npc: string, topic: string, cell: string, choice?: number, funcs: Record<string, number> = {}): Ans => {
    const d = doc(n), s = st[n]!;
    return answer(D, { npc, topic, cell, state: { journal: d.journal ?? {}, globals: d.globals ?? {}, items: s.items, dead: s.dead, locals: { nolore: 0, ...localsOf(n, npc) },
      disposition: { [npc]: s.disposition[npc] ?? Math.max(0, (D.npcs.get(npc)?.disposition ?? 50) - 10) },
      factions: Object.fromEntries(Object.entries(d.factions ?? {}).map(([f, r]: [string, any]) => [f, r.rank - 1])),
      funcs: { 38: 0, PCWerewolf: 0, PCVampire: 0, PCCorprus: 0, PCBlightDisease: 0, PCCommonDisease: 0, PCCrimeLevel: 0, SameSex: 1, PCLevel: 1, PCReputation: 0, 5: 0, 6: 1, 42: 100, 49: 0, 58: 0, TalkedToPC: s.talked.has(npc) ? 1 : 0, ...funcs },
      ...(choice === undefined ? {} : { choice }) } });
  };
  /** `n` is somewhere else (no credit reaches them), or back beside the friend. */
  const away = (n: string, on: boolean): void => { P[n]!.inWorld = !on; };
  /** `n` is there when the friend kills `id`: is it dead for them too, by the server's rule (finding 1180)? */
  const sharesDeath = (n: string, id: string): boolean => P[n]!.inWorld && !content.storyGoesOnWith(id, doc(n).journal ?? {}, [doc(n === 'a' ? 'b' : 'a').journal ?? {}]);
  /** The menu a line left open (finding 436), as cutmenu.lua reports it; the server keeps it and hands it to a friend it credits. */
  const menu = (n: string, npc: string, m?: { topic: string; info: string; quest: string; stage: number }): void => {
    quests.handleEvent(P[n]!, 'DialogueMenu', new Map<string, unknown>([['npc', npc], ...(m ? [['menu', new Map(Object.entries(m))] as [string, unknown]] : [])]) as never);
  };
  /** The menu the next talk with `npc` opens on: while the quest is still at its stage. */
  const openMenu = (n: string, npc: string): { topic: string; info: string; quest?: string; stage?: number } | undefined => { const m = doc(n).openMenus?.[npc]; return m && (!m.quest || (stage(n, m.quest) ?? 0) === m.stage) ? m : undefined; };
  /** `n` is in faction `f` at rank `rank` (1 = the lowest), as the record counts. */
  const member = (n: string, f: string, rank: number): void => { players.update(n, (d) => { (d.factions ??= {})[f] = { reputation: 0, ...d.factions?.[f], rank } as never; }, 'debounced'); };
  return { db, D, member, tables: t, storyKills, sharesDeath, menu, openMenu, st, doc, stage, write, apply, ask, setLocal, localsOf, away, close: async () => { await (players as any).close?.(); await (cells as any).close?.(); } };
}

const tagOf = (s: Beat): string => (s.set ? `set ${s.set.map((x) => x.join(' ')).join(', ')}` : `${s.q ?? ''} ${s.stage ?? ''} ${s.name ?? s.npc ?? ''} (${s.by ?? 'a'}, ${s.friend ?? 'credit'})`);

/** Plays `spec` for both friends; returns what is wrong with the table, one line each. */
export async function replayStory(spec: Spec): Promise<string[]> {
  const r = await rig(), bad: string[] = [];
  const seen = new Set<string>([low(spec.start)]);
  let cell = low(spec.start);
  const places = (id: string) => [...r.db.placed.values()].filter((p) => p.id === low(id));
  const moved = (npc: string, to: string): boolean => { // a line or script sends them there
    const walk = new RegExp(`"?${npc.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')}"?\\s*->\\s*position\\s+(-?\\d+)[\\s,]+(-?\\d+)`, 'gi'); // into the open: the cell of the coordinates
    const put = new RegExp(`"?${npc.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')}"?\\s*->\\s*positioncell\\s+(-?\\d+)[\\s,]+(-?\\d+)`, 'gi'); // a named place outdoors ("Solstheim, Lake Fjalding"): its coordinates say which cell
    if (/^-?\d+,-?\d+$/.test(to)) for (const d of r.db.dials.values()) for (const i of d.infos.values()) for (const [, px, py] of i.result.matchAll(put)) if (`${Math.floor(Number(px) / 8192)},${Math.floor(Number(py) / 8192)}` === to) return true;
    for (const x of r.db.scripts.values()) for (const [, px, py] of String(x).matchAll(walk)) if (`${Math.floor(Number(px) / 8192)},${Math.floor(Number(py) / 8192)}` === to) return true;
    const re = new RegExp(`"?${npc.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')}"?\\s*->\\s*positioncell[^\\n]*"${to.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')}"`, 'i');
    return [...r.db.scripts.values()].some((x) => re.test(String(x))) || [...r.db.dials.values()].some((d) => [...d.infos.values()].some((i) => re.test(i.result)
      || (i.actor === npc && new RegExp(`(aifollowcell|aiescortcell|positioncell)[^\\n]*"${to.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')}"`, 'i').test(i.result))));
  };
  // An unattached script runs only when a line or a script starts it (NibaniWaitOneDay: nothing does), or the masters' own start list.
  const started = (id: string): boolean => {
    if (START_SCRIPTS.has(id)) return true;
    const re = new RegExp(`startscript\\s*,?\\s*"?${id}"?\\b`, 'i');
    return [...r.db.scripts.values()].some((x) => re.test(code(String(x)))) || [...r.db.dials.values()].some((d) => [...d.infos.values()].some((i) => re.test(code(i.result))));
  };
  const pre = (n: string, p: Pre): void => {
    const s = r.st[n]!;
    if (p.quest) r.apply(n, `Journal ${p.quest[0]} ${p.quest[1]}`, undefined, true);
    if (p.item) s.items[low(p.item[0])] = Math.max(s.items[low(p.item[0])] ?? 0, p.item[1]);
    if (p.gvar) r.apply(n, `set ${p.gvar[0]} to ${p.gvar[1]}`, undefined, true);
    if (p.disp) s.disposition[p.disp[0]] = Math.max(p.disp[1], r.D.npcs.get(p.disp[0])?.disposition ?? 0);
  };
  const act = (s: Beat, n: string, tag: string, alone: boolean): void => {
    for (const p of s.pre ?? []) pre(n, p);
    const st = r.st[n]!;
    if (!alone || s.friend === 'free') for (const d of n === (s.by ?? 'a') ? s.dead ?? [] : []) for (const x of ['a', 'b']) r.st[x]!.dead[d] = (r.st[x]!.dead[d] ?? 0) + 1; // the party shares a kill (killeffects.ts)
    for (const [g, v] of Object.entries(s.gvars ?? {})) r.apply(n, `set ${g} to ${v}`, undefined, true);
    for (const [npc, l] of Object.entries(s.locals ?? {})) for (const [k, v] of Object.entries(l)) r.setLocal(n, npc, k, v, alone);
    const texts: string[] = [];
    if (s.talk) {
      let topic = '';
      for (const [k, want] of s.talk) {
        if (typeof k === 'string') topic = k === 'greets' ? 'greeting' : low(k);
        const a = r.ask(n, s.npc!, topic, cell, typeof k === 'number' ? k : undefined);
        if (a.unsure.length) bad.push(`${tag}: ${n}: an earlier line of "${topic}" cannot be judged (${JSON.stringify(a.unsure[0])})`);
        if (String(a.info) !== want) bad.push(`${tag}: ${n}: ${typeof k === 'number' ? `choice ${k}` : `"${topic}"`} answers INFO ${a.info}, not ${want}`);
        const line = [...r.db.dials].flatMap(([id, d]) => (id === topic || (topic === 'greeting' && /^greeting \d$/.test(id)) ? [d.infos.get(want)] : [])).find(Boolean);
        if (!line) { bad.push(`${tag}: no INFO ${want} under "${topic}"`); continue; }
        r.apply(n, line.result, s.npc, alone);
        texts.push(line.result);
        st.talked.add(s.npc!);
      }
    } else if (s.q) { // a script writes it: one that is started, or that hangs on something in this cell or brought to it
      const re = new RegExp(`journal\\s*,?\\s*"?${s.q}"?\\s*,?\\s*${s.stage}\\b`, 'i');
      const by = [...r.db.scripts].filter(([, x]) => re.test(code(String(x)))).filter(([id]) => (r.db.attached.get(id) ?? []).length === 0 ? started(id)
        : r.db.attached.get(id)!.some((o) => places(o).length === 0 || places(o).some((p) => seen.has(p.cell))));
      const lines = [...r.db.dials.values()].some((d) => [...d.infos.values()].some((i) => (!i.cell || cell.startsWith(low(i.cell))) && /^\s*journal/im.test(i.result) && re.test(code(i.result))));
      if (by.length === 0 && !lines) bad.push(`${tag}: no script or line here writes ${s.q} ${s.stage}`);
      for (const x of by.slice(0, 1)) for (const f of effectsOf(String(x[1])).join) r.apply(n, `PCJoinFaction ${f}`, undefined, true);
      for (const i of s.gets ?? []) if (!places(i).some((p) => p.cell === cell) && !holds(i)) bad.push(`${tag}: no ${i} lies in "${cell}", and nobody there carries it`);
      r.apply(n, `Journal ${s.q} ${s.stage}`, undefined, alone);
    }
    if (!s.talk) for (const i of s.gets ?? []) st.items[low(i)] = (st.items[low(i)] ?? 0) + 1;
    if (s.talk) {
      const e = effectsOf(texts.join('\n'));
      if (s.q && !e.journal.some(([q, i]) => q === s.q && i === s.stage)) bad.push(`${tag}: no line of it writes the stage`);
      for (const g of s.gets ?? []) if (!e.items.some(([i, k]) => i === low(g) && k > 0)) bad.push(`${tag}: no line gives ${g}`);
      for (const g of s.takes ?? []) if (!e.items.some(([i, k]) => i === low(g) && k < 0)) bad.push(`${tag}: no line takes ${g}`);
    }
  };
  const { items: carried } = await retail();
  const holds = (item: string): boolean => [...carried].some(([id, v]) => v.items.includes(low(item)) && places(id).some((p) => p.cell === cell));
  for (const s of spec.steps) {
    const tag = tagOf(s), w = s.by ?? 'a', m = w === 'a' ? 'b' : 'a', how = s.friend ?? 'credit';
    if (s.set) { for (const [q, i] of s.set) { if (!r.tables.questStages.get(q)?.includes(i)) bad.push(`${tag}: ${q} has no stage ${i}`); for (const n of ['a', 'b']) r.apply(n, `Journal ${q} ${i}`, undefined, true); } continue; }
    if (s.cell) {
      cell = low(s.cell); seen.add(cell);
      if (!s.at) bad.push(`${tag}: a cell without a spot`);
      if (/^-?\d+,-?\d+$/.test(cell) ? cell !== `${Math.floor(s.at![0]! / 8192)},${Math.floor(s.at![1]! / 8192)}` : ![...r.db.placed.values()].some((p) => p.cell === cell)) bad.push(`${tag}: the spot is not in "${cell}"`);
    }
    if (s.npc && !places(s.npc).some((p) => p.cell === cell && (!s.cell || Math.hypot(p.pos![0]! - s.at![0]!, p.pos![1]! - s.at![1]!) < 1000)) && !moved(s.npc, cell)) bad.push(`${tag}: ${s.npc} does not stand in "${cell}" and nothing sends them there`);
    for (const p of s.preBoth ?? []) for (const n of ['a', 'b']) pre(n, p);
    const had = Object.fromEntries((s.hands ?? []).map((i) => [i, r.st[m]!.items[low(i)] ?? 0]));
    act(s, w, tag, how === 'free');
    if (how === 'credit' && s.q) {
      if ((r.stage(m, s.q) ?? -1) < s.stage!) bad.push(`${tag}: the server credits ${m} with nothing (reads ${r.stage(m, s.q)})`);
      for (const i of s.hands ?? []) if ((r.st[m]!.items[low(i)] ?? 0) <= had[i]!) bad.push(`${tag}: ${m} is credited without ${i}`);
      for (const i of s.alsoGets ?? []) { if (!places(i).some((p) => p.cell === cell) && !holds(i)) bad.push(`${tag}: no ${i} here for ${m}`); r.st[m]!.items[low(i)] = Math.max(1, r.st[m]!.items[low(i)] ?? 0); }
      if (s.mine) { if (!places(s.mine).some((p) => p.cell === cell)) bad.push(`${tag}: no loose ${s.mine} here for ${m}`); r.st[m]!.items[low(s.mine)] = Math.max(1, r.st[m]!.items[low(s.mine)] ?? 0); }
      for (const f of Object.keys(r.doc(w).factions ?? {})) if ((r.doc(m).factions?.[f]?.rank ?? 0) < r.doc(w).factions[f].rank) bad.push(`${tag}: ${m} is behind ${w} in ${f}`);
    } else if (how === 'first' || how === 'own') {
      if (s.q && (r.stage(m, s.q) ?? -1) >= s.stage! ) bad.push(`${tag}: ${m} has the stage from ${w}'s beat`);
      if (how === 'first' && s.q && s.talk && r.stage(m, s.q) !== undefined) bad.push(`${tag}: 'first', but ${m} has an entry of ${s.q} (${r.stage(m, s.q)})`);
      act(s, m, tag, false);
    }
  }
  for (const n of ['a', 'b'] as const) for (const i of [...(spec.items?.both ?? []), ...(spec.items?.[n] ?? [])]) if ((r.st[n]!.items[low(i)] ?? 0) < 1) bad.push(`the end: ${n} holds no ${i}`);
  for (const [c, rec] of Object.entries(spec.anchors)) if (places(rec).filter((p) => p.cell === c).length !== 1) bad.push(`the anchor ${rec} is not placed once in "${c}"`);
  for (const c of seen) if (!spec.anchors[c] && !/^-?\d+,-?\d+$/.test(c) && !spec.steps.some((s) => s.npc && s.cell && low(s.cell) === c)) bad.push(`no anchor in "${c}"`);
  await r.close();
  return bad;
}
