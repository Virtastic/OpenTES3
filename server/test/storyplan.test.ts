// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: the main quests played by two friends in a party (s2057 on, _story.mjs). Each table is replayed for both of
// them on the retail dialogue and the server's own party credit (storyreplay.ts), so a run of 20 to 40 minutes in a
// browser cannot fail for a wrong INFO, item, cell or anchor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { journeyRow, journeyText, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { replayStory, storySkip, type Spec } from './storyreplay';

// STORY=s2058 replays one of them.
const IDS = ['s2057', 's2058', 's2059', 's2060', 's2061', 's2062', 's2063', 's2064', 's2065', 's2066', 's2067'].filter((id) => !process.env.STORY || process.env.STORY.split(',').includes(id));
for (const id of IDS) {
  const gone = skipWithout(scenarioFile(id));
  test(`${id}: every beat replayed for both friends, on the retail masters and the server's credit`, { skip: gone || storySkip() }, async () => {
    const m = await scenarioExports(scenarioFile(id)!) as { SPEC: Spec };
    const bad = await replayStory(m.SPEC);
    assert.equal(bad.length, 0, `${bad.length}:\n${bad.slice(0, 40).join('\n')}`);
  });
  // Rolf Long-Tooth stands 44 units from his cell's edge, so whoever is put beside him stands in the next one, and s2066 waited for the wrong cell.
  test(`${id}: outside, both friends are put into the beat's own cell, or into a neighbour the story has an anchor for`, { skip: gone }, async () => {
    const { SPEC } = await scenarioExports(scenarioFile(id)!) as { SPEC: { anchors: Record<string, string>; steps: { cell?: string; at?: number[]; q?: string; stage?: number }[] } };
    const { placeCell, spot } = await import(pathToFileURL(join(dirname(scenarioFile(id)!), '_story.mjs')).href) as { placeCell: (c: string, p: object) => string; spot: (at: number[], i: number) => object };
    if (!Array.isArray(SPEC.steps)) return;
    for (const st of SPEC.steps) for (const i of [0, 1]) {
      if (!st.cell || !Array.isArray(st.at)) continue;
      const real = placeCell(st.cell, spot(st.at, i));
      assert.ok(real === st.cell || SPEC.anchors[real] !== undefined, `${st.q} ${st.stage}: friend ${i} lands in ${real}, the beat names ${st.cell}`);
    }
  });
  test(`${id}: runs on the managed peer with the shipped party rule, and is documented in JOURNEY.md`, { skip: gone }, () => {
    const s = readFileSync(scenarioFile(id)!, 'utf8');
    assert.match(s, /export const managedPeer = true/);
    assert.match(s, /export const serverRules = STORY_RULES/);
    assert.match(s, /playStory\(ctx, SPEC\)/);
    assert.match(journeyText(), journeyRow(id), `JOURNEY.md has the ${id} row`);
  });
}

test('a walk along a cell edge: the two friends stand on either side of it, elsewhere side by side', { skip: skipWithout(scenarioFile('s2066')) }, async () => {
  const { borderSpot } = await import(pathToFileURL(join(dirname(scenarioFile('s2066')!), '_story.mjs')).href) as { borderSpot: (p: object, i: number, outside: boolean) => { x: number; y: number } };
  const rolf = { x: -172008, y: 195049, z: 802 }, cell = (p: { x: number; y: number }) => `${Math.floor(p.x / 8192)},${Math.floor(p.y / 8192)}`;
  assert.deepEqual([0, 1].map((i) => cell(borderSpot(rolf, i, true))), ['-22,23', '-21,23']);
  assert.deepEqual([0, 1].map((i) => borderSpot({ x: -169000, y: 193000 }, i, true).x), [-169000, -168955]);
  assert.equal(borderSpot({ x: 10, y: 10 }, 0, false).x, 10, 'indoors there is no edge');
});
