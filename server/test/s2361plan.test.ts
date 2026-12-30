// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2361 (finding 1557) without a browser: the two senders, their lines, the scripts that carry the player off and the server's table agree with the retail files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { QUEST_PLACES } from '../src/core/questplace';
import { MW, code, infoOf, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';

interface Place { cell: string; who: string; quest: string; asked: number; sent: number; topic: string; info: string; yes?: string; inside: string }
interface Scen {
  CITY: Place; MAZE: Place; BACK_MS: number;
  ORDER: number[]; CLAIMS: Record<string, string>; LIMIT_MS: Record<string, number>; PARTS: Record<string, unknown>; timeoutMs: number; managedPeer: boolean; serverRules: string;
}

const file = scenarioFile('s2361'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;
const journal = (q: string, n: number): RegExp => new RegExp(`Journal,?\\s*"?${q}"?,?\\s*${n}\\b`, 'i');

test('s2361: which parts are played, and for how long', { skip: gone }, async () => {
  const m = await load(), all = [...m.ORDER, ...[]].sort();
  for (const o of [m.CLAIMS, m.LIMIT_MS, m.PARTS]) assert.deepEqual(Object.keys(o).map(Number).sort(), all);
  assert.ok(m.managedPeer && Object.values(m.LIMIT_MS).reduce((a, b) => a + b, 0) < m.timeoutMs, 'no part takes the time of the next');
  srcMatch(m.serverRules, /scriptClasses = true/);
  srcMatch(journeyText(), journeyRow('s2361'), 'JOURNEY.md has the row');
});

test('s2361: the server puts back whom it sends, to the place it says', { skip: gone }, async () => {
  const m = await load();
  for (const M of [m.CITY, m.MAZE]) {
    const q = QUEST_PLACES.find((p) => p.quest === M.quest);
    assert.ok(q && q.sent.includes(M.sent), M.quest);
    assert.equal(q.entry.cellKey.toLowerCase(), M.inside.toLowerCase());
  }
  assert.ok(m.BACK_MS >= 60_000, 'the server looks 8 s after the login, and again while the player is busy');
});

test('s2361: the senders and their lines', { skip }, async () => {
  const m = await load(), { db } = await retail();
  for (const M of [m.CITY, m.MAZE]) {
    assert.ok(placesOf(db, M.who).some((p) => p.cell === M.cell.toLowerCase()), `${M.who} in ${M.cell}`);
    const i = infoOf(db, M.topic, M.info);
    assert.ok(i, `${M.topic} ${M.info}`);
    assert.equal(i.actor?.toLowerCase(), M.who);
    srcMatch(code(i.result), M.yes ? /Choice/i : journal(M.quest, M.asked));
  }
  const yes = infoOf(db, m.CITY.topic, m.CITY.yes!);
  assert.ok(yes, 'her answer');
  srcMatch(code(yes.result), journal(m.CITY.quest, m.CITY.sent));
  srcMatch(code(yes.result), /StartScript,? "?SothaSilTeleport/i);
});

test('s2361: only a script leads in', { skip }, async () => {
  const m = await load(), { db, doors } = await retail();
  srcMatch(code(String(db.scripts.get('sothasilteleport') ?? '')), new RegExp(`PositionCell[^\\n]*"${m.CITY.inside}"`, 'i'));
  srcMatch(code(String(db.scripts.get('wildhuntstartscript') ?? '')), new RegExp(`PositionCell[^\\n]*"${m.MAZE.inside}"`, 'i'));
  for (const prefix of ['sotha sil, ', 'solstheim, mortrag glacier: '])
    assert.deepEqual(doors.filter((d) => d.dest.startsWith(prefix) && !d.cell.startsWith(prefix)).map((d) => d.cell), [], `a door leads into ${prefix}`);
});
