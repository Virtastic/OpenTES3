// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: THE QUEST AUDIT, AS DATA. For every plan of the quest matrix, what its journal stages need
// (speakers, kills, items, NPC locals, scripts) and whether a stranger, a friend or the sim peer can take
// it away. The rules, read off the server's own tables (scan-quests.mjs, quest-items.mjs):
//   speaker  the INFO's actor writes a stage. Safe when a blow on them forks (peaceful, and not
//            Respawn-flagged or listed in respawnQuestActors, finding 497), when their death is storied
//            (a kill stage or a phase ref: worldstate.ts actorDeath stands them up after 2 game hours), or
//            when others of them stand.
//   kill     the stage needs a death. Safe when the target stands in the world and its death is storied or
//            forks: each killer has their own `dead` fact and tally.
//   item     the stage needs an item. Safe when each character has their own source: a loose copy, a chest,
//            a script or dialogue AddItem, or a carrier whose corpse everyone loots from their own copy.
//   local    the INFO reads its speaker's local. Safe when that local's script runs per character.
//   script   a script writes the stage. Safe when it runs on the character's own client.
// What a rule cannot clear is a FLAG; questaudit-*.test.ts pins the flags with the reason each is all right.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DIR, retail } from './sideplan';

type Rec = { type: string; subs: [string, Buffer][] };
type Cond = { type?: string; name: string; fn: string; cmp: string; value: number | null };
type Info = { actor?: string; result?: string; conds: Cond[] };
type Dial = { id: string; type: number; infos: Map<string, Info> };
type Db = { dials: Map<string, Dial>; scripts: Map<string, string>; refsById: Map<string, { refKey: string; cell: string }[]>;
  levItems: Map<string, { e: [string, number][] }> };
type Cls = { run?: string; why?: string[]; attachedTo?: string[]; analysis?: { selfOnly?: boolean } };
type Tables = { refs: Record<string, Record<string, unknown>>; scriptClasses: Record<string, Cls>; storyKills: Record<string, { quest: string; index: number }[]> };
type Decoded = { kind: string; name: string; cmp: string; value: number };
export type Actor = { type: string; fight: number; respawn: boolean; script: string };
export type Row = { id: string; steps: number; speakers: string[]; kills: string[]; items: string[]; escort: boolean; flags: string[] };

const lc = (s: string): string => s.toLowerCase();
const uncomment = (t: string): string => t.replace(/;.*$/gm, '');

type Plan = { id: string; steps: { escort?: unknown }[] };
let cached: Promise<{ plans: Plan[]; row: (p: Plan) => Row; presets: Record<string, { test: (p: unknown) => boolean }> }> | null = null;
/** The rows of every plan in one of `presets` (_qmrun.mjs PRESETS), or whose id `ids` matches. The retail
 *  masters are scanned once per process. */
export async function auditPlans(presets: string[], ids?: RegExp): Promise<Row[]> {
  const a = await (cached ??= audit());
  return a.plans.filter((p) => (ids ? ids.test(p.id) : presets.some((n) => a.presets[n]!.test(p)))).map(a.row);
}

async function audit(): Promise<Awaited<NonNullable<typeof cached>>> {
  const r = await retail();
  const scanner = await import('../tools/scan-quests.mjs' as string) as {
    scan: (f: string[], o: object) => Tables; loadOverrides: (f: string) => object; DEFAULT_OVERRIDES: string;
    parseScript: (t: string) => { stagesSet: { quest: string; index: number }[] };
    killStages: (t: string) => { quest: string; actor: string }[]; choiceAnswerStages: (d: Dial, i: Info) => { quest: string }[] };
  const { decodeCond } = await import('../tools/quest-plans.mjs' as string) as { decodeCond: (c: Cond) => Decoded };
  const qi = await import('../tools/quest-items.mjs' as string) as { newState: () => unknown; collect: (s: unknown, r: Rec) => void; finish: (s: unknown) => { respawnQuestActors: string[] } };
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (f: string) => Iterable<Rec>; zstr: (b?: Buffer) => string; sub: (r: Rec, n: string) => Buffer | undefined };
  const { PRESETS } = await import(pathToFileURL(join(DIR, '_qmrun.mjs')).href) as { PRESETS: Record<string, { test: (p: unknown) => boolean }> };
  const { buildPlans } = await import('../tools/quest-plans.mjs' as string) as { buildPlans: (f: string[], o: object) => { plans: Plan[] } };
  const db = r.db as unknown as Db;
  const T = scanner.scan(r.files, { overrides: scanner.loadOverrides(scanner.DEFAULT_OVERRIDES) });

  const actors = new Map<string, Actor>();
  const holders = new Map<string, string[]>(); // item -> the containers and actors that carry it
  const state = qi.newState();
  for (const f of r.files) for (const rec of readRecords(f)) {
    qi.collect(state, rec);
    if (!['NPC_', 'CREA', 'CONT'].includes(rec.type)) continue;
    const id = lc(zstr(sub(rec, 'NAME')));
    if (rec.type !== 'CONT') {
      const ai = sub(rec, 'AIDT'), fl = sub(rec, 'FLAG');
      const flags = fl && fl.length >= 4 ? fl.readUInt32LE(0) : 0;
      actors.set(id, { type: rec.type, fight: ai ? ai[2]! : 0, respawn: (flags & (rec.type === 'NPC_' ? 4 : 2)) !== 0, script: lc(zstr(sub(rec, 'SCRI') ?? Buffer.alloc(0))) });
    }
    for (const [k, v] of rec.subs) if (k === 'NPCO' && v.length >= 5) {
      const it = lc(zstr(v.subarray(4, 36)));
      (holders.get(it) ?? holders.set(it, []).get(it)!).push(id);
    }
  }
  const forksAnyway = new Set(qi.finish(state).respawnQuestActors);
  const levelled = new Map<string, string[]>();
  for (const [id, l] of db.levItems) for (const [e] of l.e) (levelled.get(lc(e)) ?? levelled.set(lc(e), []).get(lc(e))!).push(id);
  const added = new Set<string>();
  const noteAdds = (t: string): void => { for (const m of uncomment(t).matchAll(/additem\s*,?\s*(?:"([^"]+)"|([^\s,"]+))/gi)) added.add(lc(m[1] ?? m[2]!)); };
  for (const t of db.scripts.values()) noteAdds(t);
  for (const d of db.dials.values()) for (const i of d.infos.values()) noteAdds(i.result ?? '');
  const places = (id: string): number => db.refsById.get(id)?.length ?? 0;
  // A Respawn-flagged actor's death is never storied, whatever the tables say of it (worldstate.ts actorDeath).
  const storied = (id: string): boolean => !actors.get(id)!.respawn && (T.storyKills[id] !== undefined
    || (places(id) > 0 && db.refsById.get(id)!.every((p) => T.refs[p.cell]?.[p.refKey] !== undefined)));
  const forks = (id: string): boolean => { const a = actors.get(id)!; return forksAnyway.has(id) || (a.fight < 80 && !a.respawn); };
  const itemSource = (item: string): boolean => {
    if (/^gold_/.test(item) || places(item) > 0 || added.has(item)) return true;
    const seen = new Set([item]);
    for (const x of seen) for (const l of levelled.get(x) ?? []) seen.add(l);
    return [...seen].some((x) => (holders.get(x) ?? []).some((h) => places(h) > 0));
  };

  // quest -> the INFOs that write a stage of it (their own result, or the answer to their Choice)
  const setters = new Map<string, Info[]>(), writers = new Map<string, Set<string>>();
  for (const d of db.dials.values()) {
    if (d.type === 4) continue;
    for (const i of d.infos.values()) {
      const qs = new Set(scanner.parseScript(i.result ?? '').stagesSet.map((s) => s.quest));
      if (i.result) for (const s of scanner.choiceAnswerStages(d, i)) qs.add(s.quest);
      for (const q of qs) (setters.get(q) ?? setters.set(q, []).get(q)!).push(i);
    }
  }
  for (const [id, t] of db.scripts) for (const s of scanner.parseScript(t).stagesSet) (writers.get(s.quest) ?? writers.set(s.quest, new Set()).get(s.quest)!).add(id);

  const row = (p: Plan): Row => {
    const speakers = new Set<string>(), kills = new Set<string>(), items = new Set<string>(), flags = new Set<string>();
    for (const i of setters.get(p.id) ?? []) {
      if (i.actor) speakers.add(lc(i.actor));
      for (const k of scanner.killStages(i.result ?? '')) if (k.quest === p.id) kills.add(k.actor);
      for (const c of i.conds.map((x) => decodeCond(x))) {
        const wantsSome = !(c.cmp === 'lt' || c.cmp === 'le' || (c.cmp === 'eq' && c.value === 0));
        if (c.kind === 'dead' && wantsSome) kills.add(c.name);
        if (c.kind === 'item' && wantsSome) items.add(c.name);
        const script = c.kind === 'local' && i.actor ? actors.get(lc(i.actor))?.script : undefined;
        if (script && c.name !== 'nolore') {
          const run = T.scriptClasses[script]?.run;
          if (run !== 'client') flags.add(`local ${script}.${c.name} (${run ?? 'none'})`);
        }
      }
    }
    for (const s of writers.get(p.id) ?? []) {
      const c = T.scriptClasses[s], text = uncomment(db.scripts.get(s)!);
      if (c?.run !== 'client') flags.add(`script ${s} (${c?.run ?? 'none'})`);
      if (/ondeath/i.test(text)) for (const o of c?.attachedTo ?? []) if (actors.has(o)) kills.add(o);
      for (const m of text.matchAll(/getdeadcount\s*,?\s*(?:"([^"]+)"|([^\s,")]+))/gi)) kills.add(lc(m[1] ?? m[2]!));
      for (const m of text.matchAll(/player"?\s*->\s*getitemcount\s*,?\s*(?:"([^"]+)"|([^\s,")]+))/gi)) items.add(lc(m[1] ?? m[2]!));
    }
    for (const s of speakers) {
      const a = actors.get(s);
      if (!a) { flags.add(`speaker ${s}: no such actor`); continue; }
      // Several placements: others stand. None: a script places them, for its own character.
      if (places(s) === 1 && !storied(s) && !forks(s)) flags.add(`speaker ${s}: ${a.respawn ? 'respawns' : 'hostile'}, a death is shared`);
    }
    for (const k of kills) {
      if (!actors.has(k)) flags.add(`kill ${k}: no such actor`);
      else if (places(k) === 0) flags.add(`kill ${k}: not placed`);
      else if (!storied(k) && !forks(k)) flags.add(`kill ${k}: not storied`);
    }
    for (const it of items) if (!itemSource(it)) flags.add(`item ${it}: no source`);
    return { id: p.id, steps: p.steps.length, speakers: [...speakers].sort(), kills: [...kills].sort(), items: [...items].sort(),
      escort: p.steps.some((s) => s.escort), flags: [...flags].sort() };
  };
  return { plans: buildPlans(r.files, {}).plans, row, presets: PRESETS };
}
