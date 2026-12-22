// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: shared reads for the side-quest scenarios' plan tests (s1260-s1279: the Daedric shrines,
// Umbra, Ahnassi, the misc and town quests). A scenario names record ids, INFO ids, cells, door
// arrivals and anchor statics read from Morrowind.esm; a wrong one makes a harness run fail after an
// hour of baking. These helpers read the retail masters once (skipped without them) so each
// sNNNNplan.test.ts pins its scenario's ids against the data, as s493plan/s494plan do.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const ROOT = join(process.cwd(), '..');
export const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
export const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));

/** The scenario file of `id` (the one file whose name starts `<id>-`), or undefined. */
export function scenarioFile(id: string): string | undefined {
  if (!existsSync(DIR)) return undefined;
  const hits = readdirSync(DIR).filter((f) => f.startsWith(`${id}-`));
  return hits.length === 1 ? join(DIR, hits[0]!) : undefined;
}
export const skipWithout = (file: string | undefined): string | false => (file && existsSync(file) ? false : 'wasm-build/ is not in this build context');
export const retailSkip = (file: string | undefined): string | false => skipWithout(file) || (MW ? false : 'no retail Morrowind.esm under play/mwdata');
export const journeyRow = (id: string): RegExp => new RegExp(`^\\| ${id} \\| ${id}-[a-z0-9-]+\\.mjs \\|`, 'm');
export const journeyText = (): string => readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');

export type Info = { id: string; actor?: string; result: string; text: string; cell?: string; pcFaction?: string; conds: { name: string; fn: string; cmp: string; value: number | null }[] };
export type Placed = { id: string; cell: string; pos?: number[] };
export type Db = {
  dials: Map<string, { infos: Map<string, Info> }>;
  scripts: Map<string, string>;
  attached: Map<string, string[]>;
  placed: Map<string, Placed>;
};
export type Step = { act: string; stage: number; npc?: string; cell?: string; topic?: string | null; script?: string; expectInfo?: string; choices?: { n: number; expectInfo: string }[]; seams?: { k: string; id?: string; npc?: string }[] };
export type Plan = { id: string; kind?: string; exp?: string; steps: Step[] };
type Retail = { files: string[]; db: Db; plan: (id: string) => Plan | undefined; presetsOf: (p: Plan) => string[]; doors: Door[]; items: Map<string, { type: string; items: string[] }> };
export type Door = { id: string; cell: string; pos: number[]; dest: string; arrive: number[] };

let cached: Promise<Retail> | null = null;
/** The retail masters read once: the scanner's records, the quest planner, the matrix's presets
 *  and every load door's destination (DODT/DNAM). */
export function retail(): Promise<Retail> {
  cached ??= (async () => {
    const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (f: string[]) => Db };
    const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
    const { buildPlans } = await import('../tools/quest-plans.mjs' as string) as { buildPlans: (f: string[], o: object) => { plans: Plan[] } };
    const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as {
      readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined };
    const { presetsOf } = await import(pathToFileURL(join(DIR, '_qmrun.mjs')).href) as { presetsOf: (p: Plan) => string[] };
    const files = defaultContentList(MW!);
    const db = load(files);
    const plans = new Map(buildPlans(files, {}).plans.map((p) => [p.id, p]));
    const doors: Door[] = [];
    const items = new Map<string, { type: string; items: string[] }>();
    for (const f of files) {
      for (const rec of readRecords(f)) {
        if (rec.type === 'CONT' || rec.type === 'NPC_' || rec.type === 'CREA') {
          // What an actor or container carries in the files (NPCO: count, then the item id).
          const id = zstr(sub(rec, 'NAME')).toLowerCase();
          if (id) items.set(id, { type: rec.type, items: rec.subs.filter(([k]) => k === 'NPCO').map(([, v]) => zstr(v.subarray(4, 36)).toLowerCase()) });
        }
        if (rec.type !== 'CELL') continue;
        const d = sub(rec, 'DATA');
        const flags = d ? d.readUInt32LE(0) : 0;
        const cell = (flags & 1) || !d || d.length < 12 ? zstr(sub(rec, 'NAME')).toLowerCase() : `${d.readInt32LE(4)},${d.readInt32LE(8)}`;
        let cur: { id?: string; pos?: number[]; arrive?: number[]; dest?: string } | null = null;
        const flush = () => {
          if (!cur?.arrive || !cur.id || !cur.pos) return;
          const dest = cur.dest ? cur.dest.toLowerCase() : `${Math.floor(cur.arrive[0]! / 8192)},${Math.floor(cur.arrive[1]! / 8192)}`;
          doors.push({ id: cur.id, cell, pos: cur.pos, dest, arrive: cur.arrive });
        };
        for (const [k, v] of rec.subs) {
          if (k === 'FRMR') { flush(); cur = {}; } else if (!cur) continue;
          else if (k === 'NAME') cur.id = zstr(v).toLowerCase();
          else if (k === 'DATA' && v.length >= 12 && !cur.pos) cur.pos = [v.readFloatLE(0), v.readFloatLE(4), v.readFloatLE(8)].map(Math.round);
          else if (k === 'DODT') cur.arrive = [v.readFloatLE(0), v.readFloatLE(4), v.readFloatLE(8)].map(Math.round);
          else if (k === 'DNAM') cur.dest = zstr(v);
        }
        flush();
      }
    }
    return { files, db, plan: (id) => plans.get(id), presetsOf, doors, items };
  })();
  return cached;
}

/** The records (containers, NPCs, creatures) whose files' inventory holds `item`. */
export const holdersOf = (items: Map<string, { items: string[] }>, item: string): string[] =>
  [...items].filter(([, v]) => v.items.includes(item.toLowerCase())).map(([k]) => k);
/** Every placement of a record (lower-cased id). */
export const placesOf = (db: Db, id: string): Placed[] => [...db.placed.values()].filter((p) => p.id === id.toLowerCase());
/** The script text a record carries (its SCRI), or ''. */
export function scriptOn(db: Db, recordId: string): { name: string; text: string } {
  const rec = recordId.toLowerCase();
  for (const [name, objs] of db.attached) if (objs.includes(rec)) return { name, text: String(db.scripts.get(name) ?? '') };
  return { name: '', text: '' };
}
/** MWScript with comments dropped and runs of blanks squeezed: what a regex over a result reads. */
export const code = (text: string): string => text.replace(/;.*$/gm, '').replace(/[ \t]+/g, ' ');
/** An INFO by topic and id. */
export const infoOf = (db: Db, topic: string, id: string): Info | undefined => db.dials.get(topic.toLowerCase())?.infos.get(id);
/** The arrival spot of the load doors leading into `cell`. */
export const arrivalsInto = (doors: Door[], cell: string): number[][] => doors.filter((d) => d.dest === cell.toLowerCase()).map((d) => d.arrive);
export const dist = (p: number[], q: { x: number; y: number; z: number }): number => Math.hypot(p[0]! - q.x, p[1]! - q.y, p[2]! - q.z);
/** A scenario's exported object literal (ANCHOR, AT, INFO) evaluated from its source. */
export async function scenarioExports(file: string): Promise<Record<string, unknown>> {
  return await import(pathToFileURL(file).href) as Record<string, unknown>;
}
