// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2373 (finding 2363) without a browser: the manor, where its door lands, and five things that differ and belong to no quest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, arrivalsInto, dist, journeyRow, journeyText, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { markersAreCode } from './partsplan';
import { srcMatch } from './srcassert';

interface Scen { MANOR: { cell: string; at: { x: number; y: number; z: number } }; THINGS: Record<string, string>; ORDER: number[]; EXTRA: number[]; CLAIMS: Record<string, string>; NEEDS: Record<string, [string, string]>; managedPeer: boolean; serverRules: string }
const file = scenarioFile('s2373'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2373: its two verdicts, off at the start, five different things', { skip: gone }, async () => {
  const m = await load();
  assert.deepEqual([...m.ORDER, ...m.EXTRA].sort(), Object.keys(m.CLAIMS).map(Number).sort());
  markersAreCode(m);
  if (m.ORDER.length) srcMatch(m.serverRules, /homeThingsApart = false/);
  assert.equal(new Set(Object.values(m.THINGS)).size, 5);
  assert.ok(m.managedPeer);
  srcMatch(journeyText(), journeyRow('s2373'), 'JOURNEY.md has the row');
});

test('s2373: they land inside the manor, and the things are records of the game that no script speaks of', { skip }, async () => {
  const { MANOR, THINGS } = await load(), { db, doors, files } = await retail();
  assert.ok(arrivalsInto(doors, MANOR.cell).some((p) => dist(p, MANOR.at) < 60), 'where its street door lands');
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<{ type: string }>; zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined };
  const ids = new Set<string>();
  for (const f of files) for (const r of readRecords(f)) if (r.type === 'WEAP' || r.type === 'MISC') ids.add(zstr(sub(r, 'NAME')).toLowerCase());
  for (const id of Object.values(THINGS)) {
    assert.ok(ids.has(id), `${id} is no thing of the game`);
    assert.ok(![...db.scripts.values()].some((s) => s.toLowerCase().includes(`"${id}"`)), `a script speaks of ${id}`);
  }
});
