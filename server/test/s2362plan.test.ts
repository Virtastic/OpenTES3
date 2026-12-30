// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2362 (finding 2271) without a browser: she, her line and its stages are the retail files', and A is past her last line while B is within it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { MW, code, dist, infoOf, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';

interface Scen {
  SHARN: { who: string; quest: string; done: number; open: number; topic: string; info: string; gives: string; cell: string; at: [number, number, number]; via: string; outside: string };
  ORDER: number[]; CLAIMS: Record<string, string>; LIMIT_MS: Record<string, number>; PARTS: Record<string, unknown>; timeoutMs: number; managedPeer: boolean; serverRules: string;
}

const file = scenarioFile('s2362'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;
const journal = (q: string, n: number): RegExp => new RegExp(`Journal,?\\s*"?${q}"?,?\\s*${n}\\b`, 'i');

test('s2362: which parts are played, and for how long', { skip: gone }, async () => {
  const m = await load(), all = [...m.ORDER, ...[]].sort();
  for (const o of [m.CLAIMS, m.LIMIT_MS, m.PARTS]) assert.deepEqual(Object.keys(o).map(Number).sort(), all);
  assert.ok(m.managedPeer && Object.values(m.LIMIT_MS).reduce((a, b) => a + b, 0) < m.timeoutMs, 'no part takes the time of the next');
  srcMatch(m.serverRules, /scriptClasses = true[\s\S]*partyCredit = "adjacent"/);
  srcMatch(journeyText(), journeyRow('s2362'), 'JOURNEY.md has the row');
});

test('s2362: she and the anchors are where it looks for them', { skip }, async () => {
  const { SHARN: S } = await load(), { db } = await retail(), [home, more] = placesOf(db, S.who), [x, y, z] = S.at;
  assert.ok(home && !more && home.cell === S.cell.toLowerCase() && dist(home.pos!, { x, y, z }) < 10, `${S.who} at ${home?.cell} ${home?.pos}`);
  assert.ok(placesOf(db, S.via).some((p) => p.cell === S.cell.toLowerCase()), S.via);
  assert.ok(placesOf(db, S.outside).some((p) => p.cell === "balmora, caius cosades' house"), S.outside);
});

test('s2362: B needs her line, A has no more of them', { skip }, async () => {
  const { SHARN: S } = await load(), { db } = await retail(), i = infoOf(db, S.topic, S.info);
  assert.ok(i, S.info);
  assert.equal(i.actor?.toLowerCase(), S.who);
  srcMatch(code(i.result), new RegExp(`Journal,?\\s*"?${S.quest}"?,?\\s*${S.done}\\b`, 'i'));
  srcMatch(code(i.result), new RegExp(`AddItem,?\\s*"?${S.gives}`, 'i'));
  const writes = [...db.dials.values()].flatMap((d) => [...d.infos.values()]).filter((x) => x.actor?.toLowerCase() === S.who)
    .flatMap((x) => [...code(x.result).matchAll(new RegExp(`Journal,?\\s*"?${S.quest}"?,?\\s*(\\d+)`, 'gi'))].map((h) => Number(h[1])));
  assert.ok(writes.some((n) => n > S.open), 'she still moves B on');
  assert.equal(Math.max(...writes), S.done, 'A has the last step she writes');
});
