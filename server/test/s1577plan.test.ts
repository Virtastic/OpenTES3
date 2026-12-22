// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1660 (finding 178): s1577 pulls a Sotha Sil lever and then jumps into the Dome of Serlyn by
// PositionCell run on a ref of the cell A stands in. Proof 16cdd7c5 named door_sotha_load, which
// is not placed in the Outer Flooded Halls, so the jump never ran. This pins the ref on Tribunal.esm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error -- plain .mjs tool without types
import { readRecords, sub, zstr } from '../tools/esm-reader.mjs';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1577-sotha-lever-opens-door-on-screen.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const ESM = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].filter((d): d is string => !!d)
  .map((d) => join(d, 'Tribunal.esm')).find((f) => existsSync(f));
type Rec = { type: string; subs: [string, Buffer][] };
type Mod = { HALLS: string; DOME: string; LEVER: string; JUMP_VIA: string };

test('s1577: one file, the jump goes through JUMP_VIA', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1577-/.test(f)), ['s1577-sotha-lever-opens-door-on-screen.mjs']);
  const s = readFileSync(FILE, 'utf8');
  assert.match(s, /await jump\(ctx, a, JUMP_VIA, DOME,/);
});

test('s1577: the jump ref and the lever are placed in the Outer Flooded Halls (Tribunal.esm)', { skip: skip || (ESM ? false : 'needs the retail Tribunal.esm') }, async () => {
  const m = await import(FILE) as Mod;
  const refsOf = (cell: string) => {
    const out = new Set<string>();
    for (const r of readRecords(ESM!) as Iterable<Rec>) {
      if (r.type !== 'CELL' || zstr(sub(r, 'NAME')) !== cell) continue;
      let inRef = false;
      for (const [k, v] of r.subs) {
        if (k === 'FRMR') inRef = true;
        else if (inRef && k === 'NAME') { out.add(zstr(v).toLowerCase()); inRef = false; }
      }
    }
    return out;
  };
  const dome = refsOf(m.DOME);
  for (const id of ['act_sotha_monster1', 'act_sotha_red00']) assert.ok(dome.has(id), `${id} stands in ${m.DOME}`);
  const placed = new Set<string>();
  for (const r of readRecords(ESM!) as Iterable<Rec>) {
    if (r.type !== 'CELL' || zstr(sub(r, 'NAME')) !== m.HALLS) continue;
    let inRef = false;
    for (const [k, v] of r.subs) {
      if (k === 'FRMR') inRef = true;
      else if (inRef && k === 'NAME') { placed.add(zstr(v).toLowerCase()); inRef = false; }
    }
  }
  assert.ok(placed.size > 0, `${m.HALLS} has refs`);
  assert.ok(placed.has(m.LEVER), `${m.LEVER} stands in ${m.HALLS}`);
  assert.ok(placed.has(m.JUMP_VIA.toLowerCase()), `${m.JUMP_VIA} stands in ${m.HALLS} (jump runs PositionCell on a ref of A's cell)`);
  assert.ok(!placed.has('door_sotha_load') || m.JUMP_VIA === 'door_sotha_load');
});
