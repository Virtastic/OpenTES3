// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: the main quests played by two friends in a party (s2057 on, _story.mjs). Each table is replayed for both of
// them on the retail dialogue and the server's own party credit (storyreplay.ts), so a run of 20 to 40 minutes in a
// browser cannot fail for a wrong INFO, item, cell or anchor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
  test(`${id}: runs on the managed peer with the shipped party rule, and is documented in JOURNEY.md`, { skip: gone }, () => {
    const s = readFileSync(scenarioFile(id)!, 'utf8');
    assert.match(s, /export const managedPeer = true/);
    assert.match(s, /export const serverRules = STORY_RULES/);
    assert.match(s, /playStory\(ctx, SPEC\)/);
    assert.match(journeyText(), journeyRow(id), `JOURNEY.md has the ${id} row`);
  });
}
