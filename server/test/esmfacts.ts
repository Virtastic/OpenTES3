// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The retail facts the OT3-1030 system scenarios (s1240-s1259) stand on, read straight from a
// master with tools/esm-reader.mjs: an NPC's services, skills and travel rows, where it is placed,
// a dialogue line's result. A plan test asks these so a wrong id fails in a second, not after a
// bake and a harness run. Not a test file itself (no .test.ts).
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = join(import.meta.dirname, '..', '..');
export const SCEN_DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
/** The retail Data Files: OMW_MWDATA, else play/mwdata; undefined when neither has Morrowind.esm. */
export const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));

type Rec = { type: string; subs: [string, Buffer][] };
interface Reader { readRecords: (f: string) => Iterable<Rec>; sub: (r: Rec, k: string) => Buffer | undefined; zstr: (b?: Buffer) => string }
const reader = async () => await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs')) as Reader;

// AIDT service flags (ESM::NPC::Services) and the 27 skills in NPDT order.
export const SERVICE = { Training: 0x4000, Spellmaking: 0x8000, Enchanting: 0x10000 } as const;
export const SKILLS = ['Block', 'Armorer', 'Medium Armor', 'Heavy Armor', 'Blunt Weapon', 'Long Blade', 'Axe', 'Spear', 'Athletics',
  'Enchant', 'Destruction', 'Alteration', 'Illusion', 'Conjuration', 'Mysticism', 'Restoration', 'Alchemy', 'Unarmored', 'Security',
  'Sneak', 'Acrobatics', 'Light Armor', 'Short Blade', 'Marksman', 'Mercantile', 'Speechcraft', 'Hand-to-hand'];

export interface Npc { id: string; cls: string; services: number; skills: number[] | null; travel: { cell: string; pos: number[] }[] }
export interface Ref { cell: string; id: string; pos: number[]; yaw?: number; owner?: string }
export interface Info { topic: string; id: string; cls: string; actor: string; text: string; result: string }
export interface Facts { npcs: Map<string, Npc>; refs: Ref[]; infos: Info[]; spells: Map<string, number[]>; activators: Map<string, string>; scripts: Map<string, string> }

/** One pass over `file`: every NPC, every placed reference (with its cell's name, "x,y" outdoors),
 *  every INFO, every spell's effect ids, every activator's script and every script's text (by
 *  lower-cased id). */
export async function factsOf(file: string): Promise<Facts> {
  const { readRecords, sub, zstr } = await reader();
  const npcs = new Map<string, Npc>(), refs: Ref[] = [], infos: Info[] = [], spells = new Map<string, number[]>();
  const activators = new Map<string, string>(), scripts = new Map<string, string>();
  let topic = '';
  for (const r of readRecords(file)) {
    if (r.type === 'NPC_') {
      const ai = sub(r, 'AIDT'), np = sub(r, 'NPDT');
      const travel: Npc['travel'] = [];
      for (const [k, v] of r.subs) {
        if (k === 'DODT') travel.push({ cell: '', pos: [v.readFloatLE(0), v.readFloatLE(4), v.readFloatLE(8)] });
        else if (k === 'DNAM' && travel.length) travel[travel.length - 1]!.cell = zstr(v);
      }
      npcs.set(zstr(sub(r, 'NAME')).toLowerCase(), {
        id: zstr(sub(r, 'NAME')).toLowerCase(), cls: zstr(sub(r, 'CNAM')),
        services: ai && ai.length >= 12 ? ai.readUInt32LE(8) : 0,
        skills: np && np.length === 52 ? [...np.subarray(10, 37)] : null, travel,
      });
    } else if (r.type === 'CELL') {
      const d = sub(r, 'DATA');
      const interior = !!d && (d.readUInt32LE(0) & 1) === 1;
      const cell = interior ? zstr(sub(r, 'NAME')) : `${d?.readInt32LE(4)},${d?.readInt32LE(8)}`;
      let cur: Ref | null = null;
      for (const [k, v] of r.subs) {
        if (k === 'FRMR') { cur = { cell, id: '', pos: [] }; refs.push(cur); } else if (cur && k === 'NAME') cur.id = zstr(v).toLowerCase();
        else if (cur && k === 'ANAM') cur.owner = zstr(v).toLowerCase();
        else if (cur && k === 'DATA' && v.length === 24) { cur.pos = [v.readFloatLE(0), v.readFloatLE(4), v.readFloatLE(8)]; cur.yaw = v.readFloatLE(20); }
      }
    } else if (r.type === 'DIAL') {
      topic = zstr(sub(r, 'NAME')).toLowerCase();
    } else if (r.type === 'INFO') {
      infos.push({ topic, id: zstr(sub(r, 'INAM')), cls: zstr(sub(r, 'CNAM')), actor: zstr(sub(r, 'ONAM')).toLowerCase(),
        text: zstr(sub(r, 'NAME')), result: zstr(sub(r, 'BNAM')) });
    } else if (r.type === 'SPEL') {
      spells.set(zstr(sub(r, 'NAME')).toLowerCase(), r.subs.filter(([k]) => k === 'ENAM').map(([, v]) => v.readInt16LE(0)));
    } else if (r.type === 'ACTI') {
      activators.set(zstr(sub(r, 'NAME')).toLowerCase(), zstr(sub(r, 'SCRI')).toLowerCase());
    } else if (r.type === 'SCPT') {
      const head = sub(r, 'SCHD');
      if (head) scripts.set(zstr(head.subarray(0, 32)).toLowerCase(), zstr(sub(r, 'SCTX')));
    }
  }
  return { npcs, refs, infos, spells, activators, scripts };
}

let cache: Promise<Facts> | undefined;
/** Morrowind.esm's facts, read once per test process. */
export const morrowind = () => (cache ??= factsOf(join(MW!, 'Morrowind.esm')));

/** The NPC's three best skills by NPDT value, by name (what its Training window offers). */
export const topSkills = (n: Npc) => (n.skills ?? []).map((v, i) => [SKILLS[i]!, v] as const).sort((x, y) => y[1] - x[1]).slice(0, 3);
