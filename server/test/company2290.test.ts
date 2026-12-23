// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2290: whom a client is shown however many stand nearer (core/company.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Company, FOUGHT_MS, WHISPERED_MS } from '../src/core/company';

const list = (s: ReadonlySet<string> | undefined): string[] => [...(s ?? [])].sort();

test('2290: party, partners, whom one has written to and whom one has fought, for as long as it lasts', () => {
  let now = 1_000;
  const c = new Company(() => now);
  assert.equal(c.shownTo('me', undefined, [undefined]), undefined, 'nobody: the plain nearest');
  assert.deepEqual(list(c.shownTo('me', ['me', 'mate'], ['trader', undefined])), ['mate', 'me', 'trader']);
  c.whispered('me', 'friend');
  c.fought('me', 'foe');
  assert.deepEqual(list(c.shownTo('me', undefined, [])), ['foe', 'friend']);
  assert.deepEqual(list(c.shownTo('foe', undefined, [])), ['me'], 'a fight counts for both');
  assert.equal(c.shownTo('friend', undefined, []), undefined, 'a whisper for its writer: nobody writes themselves onto a screen');
  now += FOUGHT_MS;
  assert.deepEqual(list(c.shownTo('me', undefined, [])), ['friend']);
  now += WHISPERED_MS;
  assert.equal(c.shownTo('me', undefined, []), undefined);
});

test('2290: sixteen at most, the newest', () => {
  const c = new Company(() => 0);
  for (let i = 0; i < 40; i++) c.whispered('me', `p${i}`);
  c.whispered('me', 'p25');
  const seen = list(c.shownTo('me', undefined, []));
  assert.equal(seen.length, 16);
  assert.ok(seen.includes('p39') && seen.includes('p25') && !seen.includes('p23'));
});
