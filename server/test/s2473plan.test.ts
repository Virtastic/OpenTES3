// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2473 (OT3-2622) without a browser: its parts, its judge, and the lines, people and places of the game's files it rests on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { code, dist, infoOf, placesOf, retail, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts, lineWrites } from './partsplan';
import { srcMatch } from './srcassert';

interface P { x: number; y: number; z: number }
interface Scen {
  judgeBack(s: { n: number; had: boolean }): { fail?: string; skip?: string } | null;
  BOOK: Record<'quest' | 'topic' | 'item' | 'who' | 'club' | 'giver' | 'hall' | 'gives' | 'menuB' | 'back' | 'menuA' | 'paid', string> & { beside: P; office: P; liking: number };
}
const file = scenarioFile('s2473'), gone = skipWithout(file);
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2473: its parts, and what the one who gave the book back says about the build', { skip: gone }, async () => {
  await checkParts('s2473');
  const { judgeBack } = await load();
  assert.equal(judgeBack({ n: 1, had: false }), null);
  assert.ok(judgeBack({ n: 0, had: true })?.fail, 'the talk counted although the book went back');
  assert.ok(judgeBack({ n: 0, had: false })?.skip, 'her death paid nobody');
  assert.ok(judgeBack({ n: 2, had: false })?.skip);
});

test('s2473: the lines about the code book, and where the two stand', { skip: retailSkip(file) }, async () => {
  const { db } = await retail(), { BOOK } = await load();
  const says = (id: string, who: string): string => {
    const i = infoOf(db, BOOK.topic, id);
    assert.ok(i, id);
    assert.equal(i.actor?.toLowerCase(), who);
    return code(i.result);
  };
  lineWrites(db, BOOK.topic, BOOK.gives, BOOK.who, BOOK.quest, 50);
  srcMatch(says(BOOK.gives, BOOK.who), new RegExp(`Player->AddItem "?${BOOK.item}"? 1`, 'i'));
  srcMatch(says(BOOK.menuB, BOOK.who), /Choice "Return Book" 1/i);
  srcMatch(says(BOOK.back, BOOK.who), new RegExp(`Player->RemoveItem "?${BOOK.item}"? 1`, 'i'));
  srcMatch(says(BOOK.menuA, BOOK.giver), /Choice "Give Code Book" 1/i);
  lineWrites(db, BOOK.topic, BOOK.paid, BOOK.giver, BOOK.quest, 100);
  srcMatch(says(BOOK.paid, BOOK.giver), new RegExp(`Player->RemoveItem "?${BOOK.item}"? 1`, 'i'));
  for (const [who, cell, at] of [[BOOK.who, BOOK.club, BOOK.beside], [BOOK.giver, BOOK.hall, BOOK.office]] as const) {
    const [home, more] = placesOf(db, who);
    assert.ok(home && !more && home.cell === cell.toLowerCase(), who);
    const d = dist(home.pos!, at);
    assert.ok(d > 40 && d < 200, `${who} is ${Math.round(d)} away`);
  }
});
