// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2439 (OT3-2842, OT3-2859) without a browser: what the stand-in answers, who was meant by a click, and that everything the scenario presses or reads is in the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, journeyRow, journeyText, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { srcMatch } from './srcassert';

interface Scen {
  CLAIMS: Record<string, string>; retailWorld: boolean; managedPeer?: boolean; wrongPerson(list: string, aim: string, other: string, word: string): string | null;
  answer(S: { over: boolean; nameless: boolean }, method: string, path: string, bearer: string): [number, string, string];
}
const file = scenarioFile('s2439'), gone = skipWithout(file), load = async () => await scenarioExports(file!) as unknown as Scen;
const INDEX = join(ROOT, 'play', 'index.html'), LAUNCHER = join(ROOT, 'play', 'launcher.html');

test('s2439: two verdicts, the example village, and the stand-in', { skip: gone }, async () => {
  const m = await load(), ok = { over: false, nameless: false }, json = (r: [number, string, string]) => JSON.parse(r[2]) as Record<string, unknown>;
  assert.deepEqual(Object.keys(m.CLAIMS), ['1710', '1711']);
  assert.ok(m.retailWorld === false && !m.managedPeer);
  srcMatch(journeyText(), journeyRow('s2439'), 'JOURNEY.md has the row');
  assert.equal(m.answer(ok, 'POST', '/worlds', 'k1')[0], 200);
  assert.equal(m.answer({ ...ok, over: true }, 'POST', '/worlds', 'k1')[0], 401, 'the sign-in has run out');
  assert.equal(m.answer({ ...ok, over: true }, 'GET', '/worlds', '')[0], 200, 'the server itself is there');
  assert.equal(json(m.answer(ok, 'GET', '/auth/profile', 'k1'))['needsProfile'], false);
  assert.equal(json(m.answer({ ...ok, nameless: true }, 'GET', '/auth/profile', 'k1'))['needsProfile'], true);
});

test('s2439: the one aimed at, the other one, nobody', { skip: gone }, async () => {
  const { wrongPerson: w } = await load(), Y = 'row-y-1', B = 'row-b-1';
  assert.equal(w('[{"name":"Row-Y-1"}]', Y, B, 'muted'), null);
  assert.match(w('[{"name":"row-b-1"}]', Y, B, 'muted')!, /row-b-1 was muted/);
  assert.match(w('[]', Y, B, 'muted')!, /nobody was muted/);
});

test('s2439: what it presses and reads is in the page', { skip: gone || (existsSync(INDEX) ? false : 'play/ is not in this build context') }, () => {
  const page = readFileSync(INDEX, 'utf8'), door = readFileSync(LAUNCHER, 'utf8'), words = JSON.parse(readFileSync(join(process.cwd(), 'src', 'l10n', 'en.json'), 'utf8')) as Record<string, string>;
  srcMatch(page, /id="omw-social"/); srcMatch(page, /id="omw-nav"/); srcMatch(page, /setAttribute\('data-t', t\[0\]\)/);
  srcMatch(page, /function personRow[\s\S]{0,80}el\('div','row'\)[\s\S]{0,120}el\('div','nm'/);
  assert.deepEqual([words['page.social.mute'], words['page.social.block'], words['page.social.st_offline']].map((x) => x?.toLowerCase()), ['mute', 'block', 'offline']);
  for (const id of ['cs-play', 'cs-grid', 'ob-username', 'chooser', 'card-online']) srcMatch(door, new RegExp(`id="${id}"`), id);
  srcMatch(door, /\/play#mperror=not_signed_in/);
});
