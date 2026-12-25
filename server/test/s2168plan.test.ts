// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2168 (finding 1431) against the retail master, without a browser: Relam's three lines, Rabinna's script, and the places.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { arrivalsInto, code, dist, infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const file = scenarioFile('s2168'), gone = skipWithout(file);
type P = { x: number; y: number; z: number };

test('s2168: on the managed peer, under ten minutes, with a JOURNEY.md row', { skip: gone }, async () => {
  const m = await scenarioExports(file!);
  assert.equal(m['managedPeer'], true);
  assert.ok(Number(m['timeoutMs']) <= 600_000);
  srcMatch(journeyText(), journeyRow('s2168'), 'JOURNEY.md has the s2168 row');
});

test('s2168: Relam gives her away in three lines, and her script writes 101 and 114', { skip: retailSkip(file) }, async () => {
  const { db, doors } = await retail();
  const m = await scenarioExports(file!) as unknown as { RELAM: string; RABINNA: string; HOME: { cell: string; via: string }; DEN: { cell: string; at: P }; MISSION: { cell: string; at: P };
    SAYS: { topic?: string; choice?: number; expectInfo: string }[] };
  const [first, asks, yes] = m.SAYS as [typeof m.SAYS[0], typeof m.SAYS[0], typeof m.SAYS[0]];
  const line = (topic: string, id: string): string => {
    const i = infoOf(db, topic, id);
    assert.equal(i?.actor, m.RELAM, `${topic} ${id} is Relam's`);
    return i!.result;
  };
  srcMatch(line(first.topic!, first.expectInfo), /Journal "MV_SlaveMule" 10/i);
  srcMatch(line(asks.topic!, asks.expectInfo), /Journal "MV_SlaveMule" 20[\s\S]*him for you\." 1/i);
  assert.equal(yes.choice, 1);
  srcMatch(line(asks.topic!, yes.expectInfo), /Journal "MV_SlaveMule" 30[\s\S]*"Rabinna"->AiFollowCell Player/i);
  const text = code(scriptOn(db, m.RABINNA).text);
  srcMatch(text, /GetCurrentAiPackage == 3 \)\s*set hasfollowed to 1/i);
  srcMatch(text, /hasfollowed == 1 \)\s*If \( OnDeath == 1 \)[\s\S]*GetJournalIndex "MV_SlaveMule" <= 100 \)\s*Journal "MV_SlaveMule", 101/i);
  srcMatch(text, /GetPCCell "Ebonheart, Argonian Mission" == 1 \)\s*if \( Rabinna->GetDistance Player <=256 \)\s*Journal MV_SlaveMule 114/i);
  for (const n of [m.RELAM, m.RABINNA]) {
    const at = placesOf(db, n);
    assert.deepEqual(at.map((p) => p.cell), [m.DEN.cell.toLowerCase()], `${n} stands there and nowhere else`);
    assert.ok(dist(at[0]!.pos!, m.DEN.at) < 200, `${n} is ${dist(at[0]!.pos!, m.DEN.at)} away`);
  }
  assert.ok(arrivalsInto(doors, m.MISSION.cell).some((p) => dist(p, m.MISSION.at) < 5), 'the street door lands there');
  assert.ok(placesOf(db, m.HOME.via).some((p) => p.cell === m.HOME.cell.toLowerCase()));
});
