// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// For the plan tests of scenarios that walk through doors: what a master places in the named cells, and its records.
// @ts-expect-error -- plain .mjs tool without types
import { readRecords, sub, zstr } from '../tools/esm-reader.mjs';

export type P = { x: number; y: number; z: number };
export type Placed = { n: number; id: string; at?: P; to?: P; cell?: string };
export type Rec = { type: string; subs: [string, Buffer][] };
export const off = (p: P, q: P): number => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
const xyz = (v: Buffer): P => ({ x: v.readFloatLE(0), y: v.readFloatLE(4), z: v.readFloatLE(8) });
export const field = (r: Rec, k: string): Buffer => sub(r, k) as Buffer;
export const text = (r: Rec, k: string): string => String(zstr(sub(r, k)) ?? '');

const gridOf = (r: Rec): string | null => { const d = r.type === 'CELL' ? sub(r, 'DATA') as Buffer | undefined : undefined; return d && !(d.readUInt32LE(0) & 1) ? `${d.readInt32LE(4)},${d.readInt32LE(8)}` : null; };
/** `cells`: a room's name, or "x,y" for a cell outdoors. `rooms`: cell -> its refs. `recs`: "TYPE:id" (lower case) -> the record, for the types asked for. */
export function readEsm(esm: string, cells: string[], types: string[] = []): { rooms: Map<string, Placed[]>; recs: Map<string, Rec> } {
  const rooms = new Map<string, Placed[]>(), recs = new Map<string, Rec>();
  for (const r of readRecords(esm) as Iterable<Rec>) {
    if (types.includes(r.type)) recs.set(`${r.type}:${text(r, 'NAME').toLowerCase()}`, r);
    const key = [text(r, 'NAME'), gridOf(r)].find((k) => k && cells.includes(k));
    if (r.type !== 'CELL' || !key) continue;
    const refs: Placed[] = [];
    for (const [k, v] of r.subs) {
      const cur = refs[refs.length - 1];
      if (k === 'FRMR') refs.push({ n: v.readUInt32LE(0), id: '' });
      else if (cur && k === 'NAME') cur.id = String(zstr(v)).toLowerCase();
      else if (cur && k === 'DODT') cur.to = xyz(v);
      else if (cur && k === 'DNAM') cur.cell = String(zstr(v));
      else if (cur && k === 'DATA' && v.length === 24) cur.at = xyz(v);
    }
    rooms.set(key, refs);
  }
  return { rooms, recs };
}
/** The load door door:enter takes at `p`: the nearest. */
export const doorAt = (refs: Placed[], p: P): Placed => refs.filter((x) => x.to && x.at).sort((x, y) => off(x.at!, p) - off(y.at!, p))[0]!;
/** A creature's or an NPC's Fight, as the record has it. */
export const fightOf = (r: Rec | undefined): number => (r ? field(r, 'AIDT')?.readUInt8(2) ?? 0 : 0);
