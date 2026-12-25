// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (Bloodmoon follow-up): s1690 plays ColonyTimer's move of Gidar Verothan, Gamin Girith and
// Sabinus Oranius into Raven Rock, which runs only while the player is OUTSIDE Raven Rock. Pinned
// without a browser: the scenario's shape and JOURNEY.md row; on Bloodmoon.esm (skipped without it)
// the script's gidarmove block (GetPCCell "Raven Rock" == 0, the three Position lines at the
// scenario's posts), the three refs placed in "Fort Frostmoth" -22,16 at the scenario's homes, the
// cell names the scenario relies on (-22,16 is not "Raven Rock", -25,19 is), and the via ref; and in
// the code the path that files the move on the runner's character from afar: the engine notes the
// effect with its destination cell, the server admits a ScriptEffect on a ref the game files place
// in that cell, capture turns `move` into a cross-cell `moved` fact, and the parallel cross-cell
// position claim on a phase ref is dropped (the fact carries it).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1690-colony-timer-moves-settlers.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Bloodmoon.esm')));
const ENGINE = join(ROOT, 'openmw', 'apps', 'openmw', 'mwscript', 'transformationextensions.cpp');
type P = { x: number; y: number; z: number };
const scenario = async () => await import(pathToFileURL(FILE).href) as {
  FROSTMOTH: string; COLONY: string; BASKS: string; SETTLERS: Record<string, { home: P; post: P }>;
};
type Rec = { type: string; subs: [string, Buffer][] };
const esm = async () => await import(pathToFileURL(join(ROOT, 'server', 'tools', 'esm-reader.mjs')).href) as {
  readRecords: (p: string) => Iterable<Rec>; zstr: (b?: Buffer) => string; sub: (r: Rec, n: string) => Buffer | undefined;
};

test('s1690: one scenario of that id, the seams logged, documented in JOURNEY.md', { skip }, () => {
  assert.equal(readdirSync(DIR).filter((n) => /^s1690-/.test(n)).length, 1);
  const s = readFileSync(FILE, 'utf8');
  srcMatch(s, /seam\(ctx, a, "StartScript ColonyTimer[\s\S]*?mwscript:\$\{FALCO\}:StartScript ColonyTimer/);
  srcMatch(s, /A holds moved facts[\s\S]*?goOut\(ctx, a, FALCO, AT_HOME, FROSTMOTH\)[\s\S]*?movedFacts\(ctx, token, 'cm-b', keys\)[\s\S]*?seesAll\(ctx, b, 'home'[\s\S]*?seesAll\(ctx, a, 'post'[\s\S]*?seesNone\(ctx, b, 'post'/);
  assert.match(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /^\| s1690 \| s1690-colony-timer-moves-settlers\.mjs \|/m);
});

test('s1690: ColonyTimer, the three refs and the cells on Bloodmoon.esm', { skip: skip || (MW ? false : 'no retail Bloodmoon.esm') }, async () => {
  const { readRecords, zstr, sub } = await esm();
  const sc = await scenario();
  const bm = join(MW!, 'Bloodmoon.esm');
  let text = '';
  const homes: Record<string, { cell: string; x: number; y: number; z: number }> = {};
  const cellNames: Record<string, string> = {};
  const inFrostmoth = new Set<string>();
  for (const r of readRecords(bm)) {
    if (r.type === 'SCPT') {
      const t = sub(r, 'SCTX');
      const s = t ? t.toString('latin1') : '';
      if (/^\s*begin\s+colonytimer\b/i.test(s)) text = s;
      continue;
    }
    if (r.type !== 'CELL') continue;
    const d = sub(r, 'DATA');
    if (!d || d.length < 12 || (d.readUInt32LE(0) & 1)) continue;
    const grid = `${d.readInt32LE(4)},${d.readInt32LE(8)}`;
    if (grid !== sc.FROSTMOTH && grid !== sc.COLONY) continue;
    cellNames[grid] = zstr(sub(r, 'NAME'));
    let name: string | null = null;
    for (const [k, v] of r.subs) {
      if (k === 'FRMR') name = null;
      else if (k === 'NAME' && name === null) { name = zstr(v).toLowerCase(); if (grid === sc.FROSTMOTH) inFrostmoth.add(name); }
      else if (k === 'DATA' && name && v.length === 24 && sc.SETTLERS[name]) homes[name] = { cell: grid, x: v.readFloatLE(0), y: v.readFloatLE(4), z: v.readFloatLE(8) };
    }
  }
  assert.notEqual(text, '', 'ColonyTimer is not in Bloodmoon.esm');
  // The block runs once (gidarmove) and only outside Raven Rock.
  const block = /if \( gidarmove == 0 \)\s*if \( GetPCCell "Raven Rock" == 0 \)([\s\S]*?)set gidarmove to 1/i.exec(text);
  assert.ok(block, 'ColonyTimer no longer has the gidarmove / GetPCCell "Raven Rock" == 0 block');
  for (const [rec, s] of Object.entries(sc.SETTLERS)) {
    const m = new RegExp(`"${rec}"->Position\\s+(-?[\\d.]+)\\s+(-?[\\d.]+)\\s+(-?[\\d.]+)`, 'i').exec(block[1]!);
    assert.ok(m, `ColonyTimer does not Position ${rec}`);
    assert.deepEqual([Number(m[1]), Number(m[2]), Number(m[3])], [s.post.x, s.post.y, s.post.z], `${rec}: the scenario's post`);
    // Position (not PositionCell): an exterior coordinate, in the colony's cell.
    assert.equal(`${Math.floor(s.post.x / 8192)},${Math.floor(s.post.y / 8192)}`, sc.COLONY, `${rec}'s post is not in ${sc.COLONY}`);
    const h = homes[rec];
    assert.ok(h, `${rec} is not placed in ${sc.FROSTMOTH}`);
    assert.equal(h.cell, sc.FROSTMOTH);
    assert.ok(Math.hypot(h.x - s.home.x, h.y - s.home.y) < 2, `${rec}: placed at ${h.x},${h.y}, the scenario says ${s.home.x},${s.home.y}`);
  }
  assert.equal(cellNames[sc.FROSTMOTH], 'Fort Frostmoth', 'the settlers\' cell is not named Fort Frostmoth (GetPCCell "Raven Rock" there would differ)');
  assert.equal(cellNames[sc.COLONY], 'Raven Rock');
  assert.ok(inFrostmoth.has(sc.BASKS), `${sc.BASKS} (the via ref out of ${sc.FROSTMOTH}) is not placed there`);
});

test('s1690: a script Position of a phase NPC from afar is filed as the runner\'s moved fact (code path)', { skip: existsSync(join(ROOT, 'server', 'src', 'core', 'worldstate.ts')) && existsSync(ENGINE) ? false : 'needs the full repo (server/src and the engine sources)' }, () => {
  const ws = readFileSync(join(ROOT, 'server', 'src', 'core', 'worldstate.ts'), 'utf8');
  // admitted from afar when the game files place the ref in the effect's cell (OT3-1458)
  srcMatch(ws, /private scriptEffect\([\s\S]*?!cellsVisible\(player\.cellKey, cellKey\) && !this\.cells\.has\(cellKey\)\s*&& this\.contentRefPos\?\.\(cellKey, ref\.key\) === undefined && this\.contentRefId\?\.\(cellKey, ref\.key\) === undefined\s*&& this\.refHome\(player, cellKey, ref\.key\) === undefined\)/);
  srcMatch(ws, /typeof args\.destCellKey === 'string' \? \{ destCellKey: args\.destCellKey \}/);
  // the parallel cross-cell position claim on a phase ref is the fact's, not the holder's
  srcMatch(ws, /this\.phaseCapture\?\.relevant\([^\n]*\n\s*&& \(!inCell \|\| [^\n]*\n[^\n]*position claim on a phase ref \(a fact\)/); // finding 763: and one within it
  const cap = readFileSync(join(ROOT, 'server', 'src', 'phase', 'capture.ts'), 'utf8');
  srcMatch(cap, /case 'move': \{[\s\S]*?const cell = a\.destCellKey \|\| ev\.cellKey[\s\S]*?t: 'moved', cell, pos: /);
  if (existsSync(ENGINE)) {
    const cpp = readFileSync(ENGINE, 'utf8');
    srcMatch(cpp, /note\.mCellKey = cellKeyBefore;\s*note\.mDestCellKey = MWMP::cellKeyOf\(\*moved\.getCell\(\)\);/);
    srcMatch(cpp, /class OpPosition[\s\S]*?const std::string effectCell = moveEffectCell\(ptr\);[\s\S]*?noteMoveEffect\(ptr, effectCell\);/);
  }
});
