// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s1892 plays MV_Bastard (the outlaw Fjol) for a player who killed him and then helps a friend kill him
// (finding 642). This pins, without a browser: the scenario's shape and its JOURNEY.md row, and on the
// retail masters (skipped without them) that Larrius Varro pays for a count of exactly 1 and has no
// line for 2, the places, and the anchor static.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { readFileSync } from 'node:fs';
import { infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';

const FILE = scenarioFile('s1892');
const skip = skipWithout(FILE);

test('s1892: one scenario of that id, A kills first and B leads the party, documented in JOURNEY.md', { skip }, () => {
  const s = readFileSync(FILE!, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /slay\(ctx, a, FJOL\)[\s\S]*partyUp\(ctx, b, \[\[a, 'fj-a'\]\]\)[\s\S]*slay\(ctx, b, FJOL\)/);
  srcMatch(s, /pair\(ctx, 'fj', FORT\)[\s\S]*relogBoth\(ctx, a, b, 'fj', boot\)/);
  srcMatch(journeyText(), journeyRow('s1892'), 'JOURNEY.md has the s1892 row');
});

test('s1892 on the retail masters: the count of exactly 1, the places and the anchor', { skip: retailSkip(FILE) }, async () => {
  const { db, plan } = await retail();
  const m = await scenarioExports(FILE!) as { QUEST: string; FJOL: string; LARRIUS: string; DOCK: string; FORT: string; DOCK_STATIC: string;
    BESIDE: { x: number; y: number; z: number }; BY_FJOL: { x: number; y: number; z: number }; INFO: { paid: string }; PAY: number };
  const paid = infoOf(db, 'careless travelers', m.INFO.paid)!;
  assert.equal(paid?.actor, m.LARRIUS);
  srcMatch(paid.result, new RegExp(`Player->AddItem "Gold_001" ${m.PAY}\\s+Journal "MV_Bastard" 110`, 'i'));
  // cmp '0' is "=", as the slave lines of s1891 use it: 2 fits none of his lines.
  const dead = [...db.dials.values()].flatMap((d) => [...d.infos.values()]).filter((i) => i.actor === m.LARRIUS).flatMap((i) => i.conds.filter((c) => c.name === m.FJOL).map((c) => `${c.cmp}:${c.value}`));
  assert.deepEqual([...new Set(dead)].sort(), ['0:0', '0:1'], 'every line of his that asks for Fjol dead asks for exactly 0 or 1');
  assert.equal(dead.filter((d) => d === '0:1').length, 1, 'and one line alone pays');
  assert.deepEqual(placesOf(db, m.FJOL).map((p) => p.cell), [m.DOCK]);
  const larrius = placesOf(db, m.LARRIUS);
  assert.deepEqual(larrius.map((p) => p.cell), [m.FORT.toLowerCase()]);
  assert.ok(Math.hypot(larrius[0]!.pos![0]! - m.BESIDE.x, larrius[0]!.pos![1]! - m.BESIDE.y, larrius[0]!.pos![2]! - m.BESIDE.z) < 200, 'the spot is beside him');
  const [fx, fy, fz] = placesOf(db, m.FJOL)[0]!.pos!;
  assert.ok(Math.hypot(fx! - m.BY_FJOL.x, fy! - m.BY_FJOL.y) < 80 && Math.abs(fz! - m.BY_FJOL.z) < 20, 'the landing is on the dock beside him');
  // The nix-hounds of this cell (Fight 90) attack within 2000 u: neither the landing nor the start may be that near.
  const hounds = placesOf(db, 'in_cave_nix_lev+0').filter((p) => p.cell === m.DOCK);
  assert.equal(hounds.length, 3);
  for (const h of hounds) assert.ok(Math.hypot(h.pos![0]! - m.BY_FJOL.x, h.pos![1]! - m.BY_FJOL.y) > 2500, 'the hounds are out of reach of the dock');
  assert.ok(placesOf(db, m.DOCK_STATIC).some((p) => p.cell === m.DOCK && Math.hypot(p.pos![0]! - fx!, p.pos![1]! - fy!) < 2000), 'the anchor static is by the dock');
  assert.equal(plan(m.QUEST)?.steps.at(-1)?.stage, 105, 'the quest matrix ends it the other way (Fjol is paid off): the kill is played here alone');
});
