// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1306: s2134 plays a movie beside a smuggler. Holds its place and its claim to the retail data and the server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MOVIES } from '../src/core/storymovie';
import type { PlayerDoc } from '../src/persist/playerstore';
import type { Player } from '../src/core/players';
import { MW, SCEN_DIR, morrowind } from './esmfacts';

const FILE = join(SCEN_DIR, 's2134-nobody-is-hurt-during-a-movie.mjs');

test('s2134: she stands within reach of both spots, and the movie is A\'s at that stage alone', { skip: !MW || !existsSync(FILE) }, async () => {
  const s = await import(FILE) as { NPC: string; CAVE: string; MOVIE: string; STAGE: [string, number]; SPOT: Record<'a' | 'b', { x: number; y: number; z: number }> };
  const her = (await morrowind()).refs.filter((r) => r.cell === s.CAVE && r.id.toLowerCase() === s.NPC);
  assert.equal(her.length, 1);
  for (const at of Object.values(s.SPOT)) assert.ok(Math.hypot(her[0]!.pos![0]! - at.x, her[0]!.pos![1]! - at.y) < 200);
  const plays = (journal: Record<string, number>) => MOVIES.get(s.MOVIE)!.when({ journal } as PlayerDoc, {} as Player);
  assert.ok(plays({ [s.STAGE[0]]: s.STAGE[1] }));
  assert.ok(!plays({}));
});
