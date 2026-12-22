// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: WHICH INFO ANSWERS, the engine's way, for the plan tests of scenarios that judge an
// answer (the s112x guild scenarios). The engine walks a topic's INFOs in order and the first whose
// every filter holds answers; a later line never answers past it. This walks the retail masters'
// order (scan-quests load(): file order) with the filters guild dialogue uses: the speaker, its
// faction and rank, the cell, the PC faction and rank, the disposition, RankRequirement (2),
// SameFaction (46), PCExpelled (39), Choice (50), journals, globals, items, Dead and NotId. Any
// other filter does not hold, so a line that needs one is never predicted to answer.
// Not a test file (no .test.ts): imported by them.
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

export type Cond = { type: string; fn: string; cmp: string; name: string; value: number | null };
export type Info = { id: string; actor?: string; faction?: string; rank: number; cell?: string; result: string; pcFaction?: string; conds: Cond[] };
/** The asking character and the NPC asked. `member`: faction -> rank INDEX (0 = the first rank). */
export type Ask = {
  npc: string; cell: string; member: Record<string, number>;
  rr?: number; expelled?: number; choice?: number; disposition?: number;
  journal?: Record<string, number>; globals?: Record<string, number>; items?: Record<string, number>; dead?: Record<string, number>;
};
type Db = { dials: Map<string, { infos: Map<string, Info> }>; refsById: Map<string, { refKey: string; cell: string }[]>; placed: Map<string, { id: string; cell: string; pos: number[] }>; scripts: Map<string, string>; attached: Map<string, string[]> };
type Ex = { infos: Map<string, { pcRank: number; disposition?: number }>; npcs: Map<string, { faction?: string; rank?: number; female?: boolean }>; factions: Map<string, { skills: number[] }> };
type Qp = {
  decodeCond: (c: Cond) => { kind: string; fn?: number; name: string; cmp: string; value: number };
  compare: (l: number, cmp: string, v: number) => boolean;
  loadExtras: (f: string[]) => Ex;
  buildPlans: (f: string[], o: object) => { plans: { id: string; kind: string; steps: { stage?: number; npc?: string; cell?: string; expectInfo?: string; choices?: { n: number; expectInfo: string }[]; seams?: { k: string; [x: string]: unknown }[] }[] }[] };
  SKILLS: string[];
};

/** Loads the masters once; `first(topic, ask)` is the INFO that answers, or undefined. */
export async function infoOrder(mwdata: string) {
  const tools = join(process.cwd(), 'tools');
  const { load } = await import(pathToFileURL(join(tools, 'scan-quests.mjs')).href) as { load: (files: string[]) => Db };
  const { defaultContentList } = await import(pathToFileURL(join(tools, 'content-args.mjs')).href) as { defaultContentList: (d: string) => string[] };
  const qp = await import(pathToFileURL(join(tools, 'quest-plans.mjs')).href) as Qp;
  const files = defaultContentList(mwdata);
  const db = load(files);
  const ex = qp.loadExtras(files);
  const lc = (s: string) => s.toLowerCase();
  function holds(i: Info, q: Ask): boolean {
    const npc = ex.npcs.get(q.npc);
    if (i.actor && i.actor !== q.npc) return false;
    if (i.faction && (i.faction !== npc?.faction || (npc?.rank ?? -1) < i.rank)) return false;
    if (i.cell && !q.cell.startsWith(i.cell)) return false;
    const extra = ex.infos.get(i.id);
    const pcRank = extra?.pcRank ?? -1;
    if (i.pcFaction) { if (!(i.pcFaction in q.member) || q.member[i.pcFaction]! < pcRank) return false; }
    else if (pcRank >= 0) { const f = npc?.faction; if (!f || !(f in q.member) || q.member[f]! < pcRank) return false; }
    if ((extra?.disposition ?? 0) > (q.disposition ?? 100)) return false;
    for (const c of i.conds.map(qp.decodeCond)) {
      let v: number | undefined;
      const name = lc(c.name);
      if (c.kind === 'func') v = ({ 2: q.rr ?? 0, 46: npc?.faction && npc.faction in q.member ? 1 : 0, 39: q.expelled ?? 0, 50: q.choice ?? 0 } as Record<number, number>)[c.fn!];
      else if (c.kind === 'journal') v = q.journal?.[name] ?? 0;
      else if (c.kind === 'global') v = q.globals?.[name] ?? 0;
      else if (c.kind === 'item') v = q.items?.[name] ?? 0;
      else if (c.kind === 'dead') v = q.dead?.[name] ?? 0;
      else if (c.kind === 'notId') v = name === q.npc ? 0 : 1;
      if (v === undefined || !qp.compare(v, c.cmp, c.value)) return false;
    }
    return true;
  }
  const first = (topic: string, q: Ask) => [...(db.dials.get(topic)?.infos.values() ?? [])].find((i) => holds(i, q));
  const info = (topic: string, id: string) => db.dials.get(topic)?.infos.get(id);
  return { files, db, ex, qp, first, info };
}
