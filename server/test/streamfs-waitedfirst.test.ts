// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1539: a returning player waits behind the loading screen until the place they left is here (finding 924), and
// somebody new is shown when their gear is (927). The game does not stand still meanwhile, so the background's lists (the
// music, rolled gear, the area behind a door) took their share of the line beside it. Runs the real worker source on a
// simulated line (streamfsline.ts).

import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK, line, skip } from './streamfsline';

const N = 8, place = Array.from({ length: N }, (_, i) => i * CHUNK), rest = Array.from({ length: 40 }, (_, i) => (50 + i) * CHUNK);

for (const mbit of [2, 5, 20, 50]) {
  test(`finding 1539: what somebody waits for has the line to itself: ${mbit} Mbit/s`, { skip }, async () => {
    const took = async (background: boolean) => {
      const l = line(mbit, []);
      await l.read(100 * CHUNK); // the line's speed is known by then
      if (background) l.prefetch(rest, false);
      const t = l.now();
      l.prefetch(place, true);
      const step = async (): Promise<void> => { while (!place.every((s) => l.flags[s / CHUNK])) await l.wait(50); };
      await step();
      const ms = l.now() - t;
      if (background) { // and the rest goes on afterwards
        const had = () => rest.filter((s) => l.flags[s / CHUNK]).length, before = had();
        await l.wait(CHUNK * 8 / (mbit * 1e6) * 1000 * 4 + 1000);
        assert.ok(had() > before, 'the background goes on');
      }
      return ms;
    };
    const alone = await took(false), beside = await took(true), piece = CHUNK * 8 / (mbit * 1e6) * 1000;
    // Two of the background's pieces may be under way already.
    assert.ok(beside < alone + 2.3 * piece, `${(beside / 1000).toFixed(1)} s, alone ${(alone / 1000).toFixed(1)} s`);
  });
}
