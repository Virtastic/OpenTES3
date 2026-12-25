// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-61: no player-facing tour or launcher text speaks of owners, guests, private/solo worlds
// or switching worlds: there is one shared world.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(process.cwd(), '..');
const opts = existsSync(join(root, 'play', 'index.html')) ? {} : { skip: 'play/ is not part of the server image' };
const FORBIDDEN = /\b(owner|guests?|private world|solo world|your own world|switch(ing)? worlds?)\b|<b>Solo<\/b>/i;

test('tour and launcher copy describe one shared world', opts, () => {
  const index = readFileSync(join(root, 'play', 'index.html'), 'utf8');
  const tours = index.slice(index.indexOf('TOURS.unlocked = ['), index.indexOf('var tourEl'));
  assert.ok(tours.length > 200, 'found the tour block');
  assert.equal(FORBIDDEN.test(tours), false, 'tour text');
  const launcher = readFileSync(join(root, 'play', 'launcher.html'), 'utf8');
  for (const m of launcher.matchAll(/<p class="cs-sub">([^<]*)<\/p>/g)) assert.equal(FORBIDDEN.test(m[1]!), false, m[1]);
  srcMatch(tours, /same world/);
  // OT3-452: the first-session tasks the tour must teach.
  srcMatch(tours, /Invite and follow/);
  srcMatch(tours, /If you fall/);
  srcMatch(tours, /alone/);
});

test('OT3-2043: the slide about dying says what respawn.ts does: nothing is lost, back in a town already visited', opts, () => {
  const index = readFileSync(join(root, 'play', 'index.html'), 'utf8');
  const slide = /t: 'If you fall'[\s\S]*?\n\s+b: '((?:[^'\\]|\\.)*)'/.exec(index)?.[1] ?? '';
  assert.doesNotMatch(slide, /corpse|nearest temple/, 'gear is never left behind');
  assert.match(slide, /keep everything/);
  assert.match(slide, /last town/);
});
