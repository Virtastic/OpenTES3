// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 142 (OT3-1613): s1562 has an escort fight a mudcrab on the road, two players
// watching. This pins, without a browser, its shape and the peer/server lines it reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error -- plain .mjs tool without types
import { readRecords, sub, zstr } from '../tools/esm-reader.mjs';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1562-escort-keeps-on-after-a-fight.mjs');
const LUA = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'companion.lua');
const skip = existsSync(FILE) && existsSync(LUA) ? false : 'wasm-build/ or openmw/ is not in this build context';
const ESM = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].filter((d): d is string => !!d)
  .map((d) => join(d, 'Morrowind.esm')).find((f) => existsSync(f));
type Rec = { type: string; subs: [string, Buffer][] };

test('s1562: one scenario of that id, a fight proved by the peer, the 142 signature and the dismissal checked, in JOURNEY.md', { skip }, async () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1562-/.test(f)), ['s1562-escort-keeps-on-after-a-fight.mjs']);
  const s = readFileSync(FILE, 'utf8');
  srcMatch(s, /hitn:\$\{CRAB\}/);
  srcMatch(s, /e\.follow === null/);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /^\| s1562 \| s1562-escort-keeps-on-after-a-fight\.mjs \|/m);
  // The peer lines the scenario reads are still printed in this shape by companion.lua.
  const lua = readFileSync(LUA, 'utf8');
  srcMatch(lua, /\[mp\] companion report on peer: %s -> %s/);
  srcMatch(lua, /\[mp\] hit on peer: %s by %s/);
  const mod = await import(FILE) as { DROPPED: (r: string) => RegExp };
  assert.ok(mod.DROPPED('Arrille').test('[mp] companion report on peer: arrille -> nil active=Combat dest=nil'));
  assert.ok(!mod.DROPPED('arrille').test('[mp] companion report on peer: arrille -> escort:12 active=Combat dest=nil'));
});

// OT3-1632: proof run 4af9ae17 failed both tries on the guide search "within 3000 u of the shore
// crab": Morrowind.esm places no living Seyda Neen NPC that close. The scenario now names its guides;
// each must be an exterior NPC placement within CRAB_RADIUS of the crab and over 800 u from the spawn.
test('s1562: every named guide is placed in Morrowind.esm within reach of the crab, away from the spawn', { skip: skip || (ESM ? false : 'needs the retail Morrowind.esm') }, async () => {
  const mod = await import(FILE) as { GUIDES?: string[]; CRAB_RADIUS?: number; CRAB_AT: { x: number; y: number } };
  assert.ok(Array.isArray(mod.GUIDES) && mod.GUIDES.length > 0, 'the scenario names its guides');
  const radius = mod.CRAB_RADIUS ?? 3_000, DEST = { x: -12288, y: -69632 };
  const npcs = new Set<string>(), at = new Map<string, { x: number; y: number }>();
  const recs = [...readRecords(ESM!) as Iterable<Rec>];
  for (const r of recs) if (r.type === 'NPC_') npcs.add(zstr(sub(r, 'NAME')).toLowerCase());
  for (const r of recs) {
    if (r.type !== 'CELL') continue;
    const data = sub(r, 'DATA') as Buffer | undefined;
    if (!data || (data.readUInt32LE(0) & 1)) continue; // interiors out
    let id: string | null = null;
    for (const [k, v] of r.subs) {
      if (k === 'NAME') { id = id === null ? '' : zstr(v).toLowerCase(); continue; }
      if (k === 'DATA' && id && v.length === 24 && npcs.has(id) && !at.has(id)) at.set(id, { x: v.readFloatLE(0), y: v.readFloatLE(4) });
    }
  }
  for (const g of mod.GUIDES) {
    const p = at.get(g);
    assert.ok(p, `${g} is an exterior NPC placement in Morrowind.esm`);
    const toCrab = Math.hypot(p.x - mod.CRAB_AT.x, p.y - mod.CRAB_AT.y), toDest = Math.hypot(p.x - DEST.x, p.y - DEST.y);
    assert.ok(toCrab < radius, `${g} stands ${Math.round(toCrab)} u from the crab (radius ${radius})`);
    assert.ok(toDest > 800, `${g} stands ${Math.round(toDest)} u from the spawn`);
  }
});
