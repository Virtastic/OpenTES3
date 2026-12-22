// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s1891 plays one slave bought from Savile Imayn and freed by two strangers (findings 640 and 641).
// This pins, without a browser: the scenario's shape and its JOURNEY.md row, and on the retail masters
// (skipped without them) the INFOs, the places it moves to, slaveScript's Disable, and that the
// scanner's tables hold what the scenario needs: the slave a phase ref, her slaveStatus a member write.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { readFileSync } from 'node:fs';
import { arrivalsInto, code, dist, infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const FILE = scenarioFile('s1891');
const skip = skipWithout(FILE);
type Spot = { x: number; y: number; z: number };
type Exports = { MARKET: string; PIT: string; SAVILE: string; SLAVE: string; HALL_STATIC: string; PRICE: number;
  AT: { hall: Spot; pen: Spot; inside: Spot; outside: Spot }; INFO: { offer: string; bought: string; already: string; free: string[]; freed: string[] } };

test('s1891: one scenario of that id, both buy, both relog under their launch labels, documented in JOURNEY.md', { skip }, () => {
  const s = readFileSync(FILE!, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /buyHer\(ctx, f, a, 0\)/);
  srcMatch(s, /buyHer\(ctx, f, b, Math\.PI\)/);
  const launched = [...s.matchAll(/launchClient\('([^']+)'/g)].map((m) => m[1]).sort();
  const relogged = [...s.matchAll(/relogFresh\(ctx, \w, '([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(relogged, launched);
  srcMatch(journeyText(), journeyRow('s1891'), 'JOURNEY.md has the s1891 row');
});

test('s1891 on the retail masters: the sale, the freeing, the places and the tables', { skip: retailSkip(FILE) }, async () => {
  const { files, db, doors } = await retail();
  const m = await scenarioExports(FILE!) as Exports;
  const offer = infoOf(db, m.SLAVE, m.INFO.offer)!, bought = infoOf(db, m.SLAVE, m.INFO.bought)!, already = infoOf(db, m.SLAVE, m.INFO.already)!;
  for (const [k, i] of Object.entries({ offer, bought, already })) assert.equal(i?.actor, m.SAVILE, `${k}: the speaker`);
  srcMatch(offer.result, /Choice "Buy the slave\." 1/i);
  assert.ok(bought.conds.some((c) => c.name === 'gold_001' && c.value === m.PRICE), 'the price');
  srcMatch(bought.result, /"Ciralinde"->PositionCell 1030 -2660 180 180 "Tel Aruhn, Underground"\s+Set "Ciralinde"\.slaveStatus to 2/i);
  assert.deepEqual([m.AT.hall.x, m.AT.hall.y], [1030, -2660]);
  assert.ok(already.conds.some((c) => c.name === 'ciralindebought' && c.value === 1), 'the "already bought" line');
  const goFree = [...db.dials.get('go free')!.infos.values()].filter((i) => i.conds.some((c) => c.name === 'slavestatus' && c.cmp === '0' && c.value === 2));
  assert.deepEqual(goFree.map((i) => i.id).sort(), [...m.INFO.free].sort(), 'every line an owned slave has for "go free"');
  for (const id of m.INFO.freed) srcMatch(infoOf(db, 'go free', id)!.result, /Set slaveStatus to 3\s+Set FreedSlavesCounter to FreedSlavesCounter \+ 1/i);
  srcMatch(code(scriptOn(db, m.SLAVE).text), /slaveStatus == 3 \)[\s\S]*CellChanged == 1 \)\s+Disable/i, 'slaveScript hides a freed slave');

  const pit = m.PIT.toLowerCase();
  assert.deepEqual(placesOf(db, m.SAVILE).map((p) => p.cell), [m.MARKET]);
  assert.deepEqual(placesOf(db, m.SLAVE).map((p) => p.cell), [pit]);
  assert.ok(Math.hypot(placesOf(db, m.SLAVE)[0]!.pos![0]! - m.AT.pen.x, placesOf(db, m.SLAVE)[0]!.pos![1]! - m.AT.pen.y) < 5, 'her pen');
  assert.ok(placesOf(db, m.HALL_STATIC).some((p) => p.cell === pit), 'the anchor static stands in the pit');
  assert.ok(arrivalsInto(doors, pit).some((p) => dist(p, m.AT.inside) < 5), 'the arrival spot inside');
  assert.ok(arrivalsInto(doors, m.MARKET).some((p) => dist(p, m.AT.outside) < 5), 'the arrival spot beside Savile');

  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => { refs: Record<string, Record<string, { id: string; ops?: string[] }>>; memberWrites: Record<string, Record<string, Record<string, string[]>>> } };
  const t = scan(files);
  const row = Object.entries(t.refs[pit] ?? {}).find(([, r]) => r.id === m.SLAVE);
  assert.ok(row && ['move', 'disable'].every((op) => row[1].ops?.includes(op)), `finding 641: she is a phase ref (${JSON.stringify(row)})`);
  assert.deepEqual(t.memberWrites[m.MARKET]?.[pit]?.[row![0]], ['slavestatus'], 'finding 640: the sale files her slaveStatus');
});
