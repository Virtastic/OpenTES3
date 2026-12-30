// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2498 (finding 3853) without a browser: its parts, its judge, and the ring in the game's own files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';

interface Tried { drop: { lies: boolean; kept: number }; sale: { refused: boolean; kept: number } }
const file = scenarioFile('s2498'), gone = skipWithout(file);
const load = async () => await scenarioExports(file!) as unknown as { judge(over: boolean, t: Tried): string | null; RING: string; QUEST: string; ON: number; OVER: number };

test('s2498: its parts and its judge', { skip: gone }, async () => {
  await checkParts('s2498');
  const { judge } = await load();
  const held: Tried = { drop: { lies: false, kept: 2 }, sale: { refused: true, kept: 2 } }, free: Tried = { drop: { lies: true, kept: 1 }, sale: { refused: false, kept: 0 } };
  assert.equal(judge(false, held), null);
  assert.equal(judge(true, free), null);
  assert.match(judge(true, held)!, /does not lie on the floor/, 'red without the mend');
  assert.match(judge(false, free)!, /lies on the floor/);
  assert.match(judge(true, { ...free, sale: { refused: true, kept: 1 } })!, /refused as bound/);
  assert.match(judge(true, { ...free, sale: { refused: false, kept: 1 } })!, /1 rings in the pack after the sale/);
  assert.match(judge(false, { ...held, sale: { refused: true, kept: 1 } })!, /after the refused sale/);
});

test('s2498: the ring belongs to Fargoth\'s quest alone, and its last stage finishes it', { skip: retailSkip(file) || (MW !== undefined && !existsSync(join(MW, 'Bloodmoon.esm'))) }, async () => {
  // @ts-expect-error a plain .mjs tool module
  const { newState, collect, finish } = await import('../tools/quest-items.mjs');
  // @ts-expect-error a plain .mjs tool module
  const { readRecords } = await import('../tools/esm-reader.mjs');
  const { RING, QUEST, ON, OVER } = await load(), state = newState(), finishing = new Set<number>(), stages = new Set<number>();
  // The marks of an ending for the quests of Morrowind.esm stand in the files of the expansions, which say its journal again.
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) {
    let topic = '';
    for (const r of readRecords(join(MW!, f)) as Iterable<{ type: string; subs: [string, Buffer][] }>) {
      collect(state, r);
      if (r.type === 'DIAL') topic = r.subs.find((s) => s[0] === 'NAME')![1].toString('latin1').replace(/\0.*$/s, '').toLowerCase();
      if (r.type !== 'INFO' || topic !== QUEST) continue;
      const at = r.subs.find((s) => s[0] === 'DATA')![1].readInt32LE(4);
      stages.add(at);
      if (r.subs.some((s) => s[0] === 'QSTF')) finishing.add(at);
    }
  }
  assert.deepEqual((finish(state) as { boundQuests: Record<string, string[]> }).boundQuests[RING], [QUEST]);
  assert.ok(stages.has(ON) && !finishing.has(ON), `${QUEST} ${ON}: ${[...stages]}`);
  assert.ok(finishing.has(OVER), `${QUEST} ends at ${[...finishing]}`);
});
