// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1090, the hp half: live 2026-12-01 03:40:14 zackns was flagged "base_step hp 35 -> 40" half a
// second after ChargenComplete. Creation sets the health maximum several times in a few seconds
// (race, class, sign and its abilities move Strength and Endurance), so the second change fell in
// the 10 s step window. creationHealth takes a maximum up to what creation can make while it runs
// and for CHARGEN_SETTLE_MS after its edge; anything else is still the step rule's.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { creationHealth, CHARGEN_SETTLE_MS, type StateCtx } from '../src/core/playerstate';
import type { Player } from '../src/core/players';

const ctxWith = (ceil: { attributes: Record<string, number> } | undefined) => ({
  store: { getCached: () => ({ appearance: { race: 'dark elf' } }) },
  chargenCeiling: () => (ceil ? { attributes: ceil.attributes, skills: {} } : undefined),
}) as unknown as StateCtx;
// A Nord warrior under The Lady: Strength 60, Endurance 50 + 25 (an ability, base): at most 68.
const NORD = ctxWith({ attributes: { strength: 60, endurance: 75, speed: 40 } });

test('OT3-1090: while creation runs, or just after its edge, its own health maximum is taken', () => {
  const now = 1_000_000;
  assert.equal(creationHealth(NORD, { inChargen: true } as Player, now, 40), true, 'in creation');
  assert.equal(creationHealth(NORD, { chargenDoneAt: now - 500 } as Player, now, 40), true, 'zackns: half a second after the edge');
  assert.equal(creationHealth(NORD, { chargenDoneAt: now - CHARGEN_SETTLE_MS } as Player, now, 68), true, 'the ceiling itself, at the window\'s end');
});

test('OT3-1090: past the ceiling, after the window, or with no ceiling it is the step rule\'s', () => {
  const now = 1_000_000;
  assert.equal(creationHealth(NORD, { inChargen: true } as Player, now, 69), false, 'above (60 + 75) / 2');
  assert.equal(creationHealth(NORD, { chargenDoneAt: now - CHARGEN_SETTLE_MS - 1 } as Player, now, 40), false, 'too long after the edge');
  assert.equal(creationHealth(NORD, {} as Player, now, 40), false, 'a character that is not new');
  assert.equal(creationHealth(NORD, { inChargen: true } as Player, now, 0), false, 'a maximum of 0');
  assert.equal(creationHealth(ctxWith(undefined), { inChargen: true } as Player, now, 40), false, 'no content table: no ceiling');
});

test('OT3-1090: the step rule asks creationHealth first, and creation\'s edge is stamped', () => {
  const ps = readFileSync(join(process.cwd(), 'src', 'core', 'playerstate.ts'), 'utf8');
  const a = ps.indexOf("if (k === 'hp' && creationHealth(ctx, player, nowMs, v.b))");
  const b = ps.indexOf("noteGain(ctx, player, 'base_step'");
  assert.ok(a > 0 && a < b, 'creationHealth runs before the base_step refusal');
  const conn = readFileSync(join(process.cwd(), 'src', 'net', 'connection.ts'), 'utf8');
  srcMatch(conn, /this\.player\.chargenDoneAt = Date\.now\(\);/);
});
