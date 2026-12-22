// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-743: WHERE A RELEASED PRISONER STANDS. A PrisonMarker is a Door record with two positions:
// its OWN (where the ref stands) and its DESTINATION (DODT, into the prison interior). Seyda
// Neen's stands outdoors in -2,-9 at (-10204, -71510) and leads to (-67, 341, 192) in the Census
// and Excise Office, a spot outside the office's rooms (the void). The jail screen releases a
// player at the closest marker's OWN position (JailScreen::onFrame -> teleportToClosestMarker ->
// ActionTeleport(marker cell, marker position)); s182 measured the release on the marker itself,
// 0 u off, in both tries on 1d545cd5. The destination was only ever used by findInteriorPosition
// (--start and the void reset), which OT3-519 stopped taking from a hidden marker while a real
// door leads in. Pinned here: the release source, and that no void spot is a release spot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error plain ESM tool, no types
import { readRecords, zstr } from '../tools/esm-reader.mjs';

const ENGINE = fileURLToPath(new URL('../../openmw/apps/openmw', import.meta.url));
const src = (rel: string): string => readFileSync(join(ENGINE, rel), 'utf8');
const haveEngine = existsSync(join(ENGINE, 'mwworld', 'worldimp.cpp'));

/** The body of one `void World::name(` ... up to the next method, for a contract check. */
function method(text: string, sig: string): string {
  const at = text.indexOf(sig);
  assert.ok(at >= 0, `${sig} not found`);
  const next = text.indexOf('\n    void World::', at + sig.length);
  const nextAny = text.indexOf('\n    MWWorld::', at + sig.length);
  const ends = [next, nextAny].filter((n) => n > 0);
  return text.slice(at, ends.length ? Math.min(...ends) : undefined);
}

test('the jail screen releases at the closest prison marker\'s own position, never its door destination', { skip: haveEngine ? false : 'engine sources absent (server-only copy)' }, () => {
  const jail = src('mwgui/jailscreen.cpp');
  srcMatch(jail, /teleportToClosestMarker\(\s*player, ESM::RefId::stringRefId\("prisonmarker"\)\)/, 'the release is teleportToClosestMarker(prisonmarker)');
  const w = src('mwworld/worldimp.cpp');
  const tp = method(w, 'void World::teleportToClosestMarker(');
  srcMatch(tp, /closestMarker\.mCell->getCell\(\)->getId\(\)/, 'the marker\'s own cell');
  srcMatch(tp, /ActionTeleport action\(cellId, closestMarker\.getRefData\(\)\.getPosition\(\), false\)/, 'the marker\'s own position');
  assert.ok(!/getDoorDest|getDestCell/.test(tp), 'the release must not read the marker\'s door destination (the void in the Census office)');
  // OT3-519: the one reader of a marker's destination as a place to stand.
  srcMatch(w, /if \(!Misc::ResourceHelpers::isHiddenMarker\(destDoor\.mBase->mId\)\)\s*return doorDest;/, 'findInteriorPosition skips a hidden marker while a real door leads in');
});

// The repo's play/mwdata (gitignored: your own install), or OMW_MWDATA; skipped without either.
const mw = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))]
  .find((d): d is string => !!d && existsSync(join(d, 'Morrowind.esm')));

type Marker = { cell: string; pos: number[]; dest?: number[]; destCell?: string };

function prisonMarkers(file: string): Marker[] {
  const out: Marker[] = [];
  for (const r of readRecords(file)) {
    if (r.type !== 'CELL') continue;
    let cell = '', interior = false, gx = 0, gy = 0, cur: Marker | null = null, isMarker = false;
    const flush = () => { if (cur && isMarker) out.push(cur); cur = null; isMarker = false; };
    for (const [k, d] of r.subs as [string, Buffer][]) {
      if (cur === null && k === 'NAME' && cell === '') { cell = zstr(d); continue; }
      if (cur === null && k === 'DATA' && d.length === 12) { interior = (d.readUInt32LE(0) & 1) === 1; gx = d.readInt32LE(4); gy = d.readInt32LE(8); continue; }
      if (k === 'FRMR') { flush(); cur = { cell: interior ? cell.toLowerCase() : `${gx},${gy}`, pos: [] }; continue; }
      if (!cur) continue;
      if (k === 'NAME') isMarker = zstr(d).toLowerCase() === 'prisonmarker';
      else if (k === 'DATA' && d.length >= 12) cur.pos = [d.readFloatLE(0), d.readFloatLE(4), d.readFloatLE(8)].map(Math.round);
      else if (k === 'DODT' && d.length >= 12) cur.dest = [d.readFloatLE(0), d.readFloatLE(4), d.readFloatLE(8)].map(Math.round);
      else if (k === 'DNAM') cur.destCell = zstr(d).toLowerCase();
    }
    flush();
  }
  return out;
}

test('Morrowind.esm: Seyda Neen\'s prison marker stands outdoors in -2,-9; (-67, 341, 192) is only its destination', { skip: mw ? false : 'no retail Morrowind.esm under play/mwdata' }, () => {
  const markers = prisonMarkers(join(mw!, 'Morrowind.esm'));
  assert.ok(markers.length > 0, 'no PrisonMarker read');
  const seyda = markers.filter((m) => m.destCell === 'seyda neen, census and excise office');
  assert.equal(seyda.length, 1, `Seyda Neen's markers: ${JSON.stringify(seyda)}`);
  const m = seyda[0]!;
  assert.equal(m.cell, '-2,-9', 'the marker stands in Seyda Neen\'s exterior cell (s182 MARKER)');
  assert.deepEqual(m.pos.slice(0, 2), [-10204, -71510], 'the release spot: the marker\'s own position (s182 MARKER)');
  assert.deepEqual(m.dest, [-67, 341, 192], 'the void spot is the marker\'s destination, which the release never reads');
  // Every exterior marker's own position lies in the cell it is filed under, so a release lands
  // in the cell it was found in (8192-unit grid).
  for (const x of markers.filter((k) => /^-?\d+,-?\d+$/.test(k.cell))) {
    const [cx, cy] = x.cell.split(',').map(Number);
    assert.deepEqual([Math.floor(x.pos[0]! / 8192), Math.floor(x.pos[1]! / 8192)], [cx, cy], `marker filed under ${x.cell} stands at ${x.pos}`);
  }
});
