// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2360 (finding 1008) without a browser: the two men, where they stand, the lines, the arena's script and the kill rules it stands on are the retail files'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { MW, code, infoOf, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

interface Duel { who: string; cell: string; via: string; quest: string; at: number; won: number; topic?: string; info?: string; yes?: string }
interface Scen {
  PIT: { cell: string; at: number[] }; DUELS: Record<string, Duel>;
  ORDER: number[]; CLAIMS: Record<string, string>; LIMIT_MS: Record<string, number>; PARTS: Record<string, unknown>; timeoutMs: number; managedPeer: boolean; serverRules: string;
}

const file = scenarioFile('s2360'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;
const journal = (q: string, n: number): RegExp => new RegExp(`Journal,?\\s*"?${q}"?,?\\s*${n}\\b`, 'i');

test('s2360: which parts are played, and for how long', { skip: gone }, async () => {
  const m = await load(), all = [...m.ORDER, ...[]].sort();
  for (const o of [m.CLAIMS, m.LIMIT_MS, m.PARTS]) assert.deepEqual(Object.keys(o).map(Number).sort(), all);
  assert.ok(m.managedPeer && Object.values(m.LIMIT_MS).reduce((a, b) => a + b, 0) < m.timeoutMs, 'no part takes the time of the next');
  srcMatch(m.serverRules, /scriptClasses = true[\s\S]*partyCredit = "adjacent"/);
  srcMatch(journeyText(), journeyRow('s2360'), 'JOURNEY.md has the row');
});

test('s2360: the men and the anchors are where it looks for them', { skip }, async () => {
  const m = await load(), { db } = await retail();
  for (const D of Object.values(m.DUELS)) {
    assert.deepEqual(placesOf(db, D.who).map((p) => p.cell), [D.cell.toLowerCase()], `${D.who} stands at home, and nowhere else`);
    assert.ok(placesOf(db, D.via).some((p) => p.cell === D.cell.toLowerCase()), `${D.via} in ${D.cell}`);
  }
});

test('s2360: the arena brings each of them in at the stage B holds, and asks whether he is dead', { skip }, async () => {
  const m = await load(), { db } = await retail(), ring = code(String(db.scripts.get('vivecarenascript') ?? ''));
  assert.ok(db.attached.get('vivecarenascript')?.some((id) => placesOf(db, id).some((p) => p.cell === m.PIT.cell.toLowerCase())), 'the ring stands in the pit');
  for (const D of Object.values(m.DUELS)) {
    srcMatch(ring, new RegExp(`GetJournalIndex,? "?${D.quest}"? == ${D.at}\\b`, 'i'), `${D.quest} ${D.at}`);
    srcMatch(ring, new RegExp(`GetDeadCount,? "${D.who}" == 0`, 'i'), `${D.who} is dead or not`);
    srcMatch(ring, new RegExp(`"${D.who}"\\s*->\\s*PositionCell`, 'i'), `${D.who} is brought in`);
    srcMatch(code(scriptOn(db, D.who).text), journal(D.quest, D.won), `his death in the pit writes ${D.quest} ${D.won}`);
  }
});

test('s2360: his challenge by two clicks', { skip }, async () => {
  const m = await load(), { db } = await retail(), T = Object.values(m.DUELS).find((d) => d.topic)!;
  const ask = infoOf(db, T.topic!, T.info!), yes = infoOf(db, T.topic!, T.yes!);
  assert.ok(ask && yes, 'both lines are there');
  srcMatch(code(ask.result), /Choice/i);
  srcMatch(code(yes.result), journal(T.quest, T.at));
});
