// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1509 (finding 075): a birthsign or race changed during character creation takes the old
// one's abilities out of the book; the removal must stand (live: "elfborn ability" refused as
// spell_protected in the Census and Excise Office, kept next to the new sign's). Outside
// creation a bare removal of an ability stays refused, and a transformation never goes in chargen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spellRemovable, type StateCtx } from '../src/core/playerstate';
import type { Player } from '../src/core/players';
import { metrics } from '../src/metrics';

const ABILITY = 1;
const ctx = {
  spellType: (id: string) => (id === 'elfborn ability' || id === 'vampire attributes' ? ABILITY : undefined),
  store: { getCached: () => ({ spells: ['elfborn ability'] }) },
} as unknown as StateCtx;
const player = (inChargen: boolean) => ({ id: 1, name: 't', accountKey: 'acct-1509', charId: 'c1509', inChargen }) as unknown as Player;
const refusals = () => metrics.cureRefused.get({ kind: 'spell_protected' }) ?? 0;

test('OT3-1509: in creation, a birthsign ability removed with the old sign stands, uncounted', () => {
  const before = refusals();
  assert.equal(spellRemovable(ctx, player(true), 'elfborn ability', 'c', ['wombburn']), true);
  assert.equal(refusals(), before, 'no spell_protected refusal');
});

test('OT3-1509: after creation the same bare removal is still refused', () => {
  const before = refusals();
  assert.equal(spellRemovable(ctx, player(false), 'elfborn ability', 'c'), false);
  assert.equal(refusals(), before + 1);
});

test('OT3-1509: a transformation spell is never removable just for being in creation', () => {
  assert.equal(spellRemovable(ctx, player(true), 'vampire attributes', 'c'), false);
});
