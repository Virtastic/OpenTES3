// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-874: ONE ROOM, ONE WORLD (sim peer physics). The peer holds every occupied interior at once
// (Scene::setSimAnchors, mSimAnchorInteriors) in ONE Bullet collision world, and interiors share
// coordinates: most rooms' refs sit within ~1500 u of the origin. Nothing kept two held rooms
// apart: the movement solver's unstuck contact test (ContactCollectionCallback) and its sweeps
// filtered only by phase, so an NPC in one held room was pushed by another held room's floors and
// walls, out through its own floor. The 80f43aa0 pair matrix is the evidence: there A and B play
// each step in turn, so A stands in the step's interior while B is still in the last step's one.
//   - Eydis Fire-Eye (Balmora, Guild of Fighters) ~300 u below the talker from fg_deseledebt 100
//     on: A talked to her while B stood in Suran, Desele's House of Earthly Delights.
//   - Lorbumol gro-Aglakh (Vivec, Guild of Fighters) 1660 u, then 847k..900k u (falling, nothing
//     beneath that room): A talked to him at fg_khajiitbounty 100 while B stood in Ald-ruhn,
//     Guild of Fighters.
//   - Berwen (Tel Mora, Berwen: Trader) 2919..10332 u: A talked to her at fg_corprusstalker 30
//     while B stood in Sadrith Mora, Wolverine Hall.
// The solo run holds one room at a time and showed none of it. The fix: every physics body on the
// peer carries its cell's ROOM (0 = exterior; 0 everywhere off the peer), and two bodies meet only
// in the same room (phasefilter.hpp phasesCollide, so every sweep, contact test and projectile
// filter that already asked about phases), plus traceDown's thin ground ray.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error plain ESM tool, no types
import { readRecords, zstr } from '../tools/esm-reader.mjs';

const PHYS = fileURLToPath(new URL('../../openmw/apps/openmw/mwphysics', import.meta.url));
const src = (rel: string): string => readFileSync(join(PHYS, rel), 'utf8');
const haveEngine = existsSync(join(PHYS, 'phasefilter.hpp'));
const skipEngine = haveEngine ? false : 'engine sources absent (server-only copy)';

/** The text of one brace-balanced block starting at the first `{` after `sig`. */
function block(text: string, sig: string): string {
  const at = text.indexOf(sig);
  assert.ok(at >= 0, `${sig} not found`);
  const i = text.indexOf('{', at);
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    if (text[j] === '{') depth++;
    else if (text[j] === '}' && --depth === 0) return text.slice(at, j + 1);
  }
  throw new Error(`${sig}: unbalanced`);
}

test('two physics bodies meet only in the same room, before any phase rule', { skip: skipEngine }, () => {
  const f = src('phasefilter.hpp');
  const roomOf = block(f, 'inline std::uint32_t roomOf(');
  assert.match(roomOf, /holder != nullptr \? holder->getRoom\(\) : 0/, 'a body without a holder (heightfield, water) is room 0, the exterior');
  const pc = block(f, 'inline bool phasesCollide(const btCollisionObject* me, const btCollisionObject* other)');
  const room = pc.indexOf('if (!sameRoom(me, other))');
  assert.ok(room > 0, 'phasesCollide refuses bodies of two rooms');
  assert.ok(room < pc.indexOf('phaseMaskOf(me)'), 'the room test comes before the untagged fast path (mask 0 meets everything)');
  // Every filter that asked about phases now asks about rooms too.
  assert.match(block(f, 'inline bool bodiesCollide('), /phasesCollide\(me, other\)/, 'bodiesCollide goes through phasesCollide');
  assert.match(src('actorconvexcallback.hpp'), /bodiesCollide\(mMe, proxy\)/, 'actor sweeps (movement, step, findGround)');
  assert.match(src('projectileconvexcallback.hpp'), /phasesCollide\(mCaster, proxy\)/, 'projectiles fly in their caster\'s room');
  const ms = src('movementsolver.cpp');
  assert.match(block(ms, 'class ContactCollectionCallback'), /bodiesCollide\(mMe, proxy\)/, 'the unstuck contact test: another room\'s overlap does not push us out');
  // traceDown's second, infinitely thin ray (World | HeightMap) ignored every filter.
  const td = block(ms, 'osg::Vec3f MovementSolver::traceDown(');
  assert.match(td, /RoomRayResultCallback resultCallback1\(actor->getCollisionObject\(\), from, to\)/, 'traceDown\'s ground ray stays in the actor\'s room');
  assert.ok(!/btCollisionWorld::ClosestRayResultCallback resultCallback1/.test(td), 'no unfiltered ground ray left');
  assert.match(block(ms, 'class RoomRayResultCallback'), /sameRoom\(mMe, static_cast<const btCollisionObject\*>\(proxy->m_clientObject\)\)/);
});

test('the room is cached on the body: its cell at add time, its new cell on a cross-cell move, 0 off the peer', { skip: skipEngine }, () => {
  const h = src('ptrholder.hpp');
  assert.match(h, /std::atomic<std::uint32_t> mRoom\{ 0 \};/, 'atomic (set on the main thread, read by the physics workers), 0 by default');
  assert.match(h, /void setRoom\(std::uint32_t room\)/);
  const p = src('physicssystem.cpp');
  const fn = block(p, 'std::uint32_t roomOfCell(const MWWorld::CellStore* cell)');
  assert.match(fn, /cell == nullptr \|\| cell->isExterior\(\) \|\| !MWMP::isSimPeer\(\)\)\s*return 0;/, 'exterior, no cell, client or single player: room 0 (the rule is inert)');
  assert.match(fn, /try_emplace\(cell->getCell\(\)->getId\(\), next\)/, 'one id per interior cell, interned');
  assert.match(fn, /rooms\.size\(\) \+ 1/, 'interior ids start at 1: never the exterior\'s 0');
  assert.match(p, /obj->setRoom\(roomOfCell\(ptr\.getCell\(\)\)\);/, 'addObject: statics, doors, activators');
  assert.match(p, /actor->setRoom\(roomOfCell\(ptr\.getCell\(\)\)\);/, 'addActor');
  const up = block(p, 'void PhysicsSystem::updatePtr(');
  assert.equal((up.match(/setRoom\(roomOfCell\(updated\.getCell\(\)\)\)/g) ?? []).length, 2, 'updatePtr re-rooms an object and an actor carried into another active cell (and the player on changePlayerCell)');
});

// ---- the evidence, on the retail data (play/mwdata or OMW_MWDATA; skipped without either)
const mw = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))]
  .find((d): d is string => !!d && existsSync(join(d, 'Morrowind.esm')));

type Box = { min: number[]; max: number[]; n: number };

/** Per interior cell (lower-cased name): the bounding box of its refs' positions, and where the
 *  named NPC records stand in it. */
function interiors(file: string, cells: Set<string>, npcs: Set<string>): { boxes: Map<string, Box>; spots: Map<string, { cell: string; pos: number[] }> } {
  const boxes = new Map<string, Box>();
  const spots = new Map<string, { cell: string; pos: number[] }>();
  for (const r of readRecords(file)) {
    if (r.type !== 'CELL') continue;
    let name = '', interior = false, inRef = false, id = '';
    let box: Box | null = null;
    for (const [k, d] of r.subs as [string, Buffer][]) {
      if (!inRef && k === 'NAME' && name === '') { name = zstr(d).toLowerCase(); continue; }
      if (!inRef && k === 'DATA' && d.length === 12) {
        interior = (d.readUInt32LE(0) & 1) === 1;
        if (!interior || !cells.has(name)) break;
        box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], n: 0 };
        continue;
      }
      if (k === 'FRMR') { inRef = true; id = ''; continue; }
      if (!inRef || !box) continue;
      if (k === 'NAME') id = zstr(d).toLowerCase();
      else if (k === 'DATA' && d.length === 24) {
        const pos = [d.readFloatLE(0), d.readFloatLE(4), d.readFloatLE(8)];
        for (let i = 0; i < 3; i++) { box.min[i] = Math.min(box.min[i]!, pos[i]!); box.max[i] = Math.max(box.max[i]!, pos[i]!); }
        box.n++;
        if (npcs.has(id)) spots.set(id, { cell: name, pos });
      }
    }
    if (box) boxes.set(name, box);
  }
  return { boxes, spots };
}

test('Morrowind.esm: each NPC the pair matrix lost stands inside the room the other player held at that moment', { skip: mw ? false : 'no retail Morrowind.esm under play/mwdata' }, () => {
  const cases = [
    { npc: 'eydis fire-eye', home: 'balmora, guild of fighters', other: "suran, desele's house of earthly delights" },
    { npc: 'lorbumol gro-aglakh', home: 'vivec, guild of fighters', other: 'ald-ruhn, guild of fighters' },
    { npc: 'berwen', home: 'tel mora, berwen: trader', other: "sadrith mora, wolverine hall: fighter's guild" },
  ];
  const { boxes, spots } = interiors(join(mw!, 'Morrowind.esm'),
    new Set(cases.flatMap((c) => [c.home, c.other])), new Set(cases.map((c) => c.npc)));
  for (const c of cases) {
    const at = spots.get(c.npc);
    assert.ok(at, `${c.npc} not found among the refs of ${c.home}`);
    assert.equal(at.cell, c.home);
    const box = boxes.get(c.other);
    assert.ok(box && box.n > 20, `${c.other}: refs read`);
    const inside = at.pos.every((v, i) => v >= box.min[i]! && v <= box.max[i]!);
    assert.ok(inside, `${c.npc} at ${at.pos.map(Math.round)} in ${c.home} lies inside ${c.other}'s refs ` +
      `(${box.min.map(Math.round)} .. ${box.max.map(Math.round)}): the two rooms overlap in one collision world`);
  }
});
