// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2172 (finding 630, CO_10) against the retail master, without a browser: the four spriggans' scripts and places, and Unel's line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { arrivalsInto, code, dist, infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const file = scenarioFile('s2172'), gone = skipWithout(file);
type P = { x: number; y: number; z: number };

test('s2172: on the managed peer, by the switch of the run, one client, with a JOURNEY.md row', { skip: gone }, async () => {
  const m = await scenarioExports(file!);
  assert.equal(m['managedPeer'], true);
  assert.equal(m['serverRules'], undefined, 'HARNESS_SCRIPT_CLASSES decides');
  assert.ok(Number(m['timeoutMs']) <= 600_000);
  srcMatch(journeyText(), journeyRow('s2172'), 'JOURNEY.md has the s2172 row');
});

test('s2172: a rise counts as her script\'s own, unless the server\'s rescue of the same ref stands beside it', { skip: gone }, async () => {
  const { whoRaised } = await scenarioExports(file!) as unknown as { whoRaised: (r: object[], l: object[], key: string) => { own: number; rescued: number } };
  const at = (s: number) => new Date(1_800_000_000_000 + s * 1000).toISOString();
  const risen = [{ ts: at(1), refKey: 'a' }, { ts: at(30), refKey: 'a' }, { ts: at(30), refKey: 'b' }];
  assert.deepEqual(whoRaised(risen, [{ ts: at(30), key: 'a' }], 'a'), { own: 1, rescued: 1 });
  assert.deepEqual(whoRaised(risen, [{ ts: at(30), key: 'a' }], 'b'), { own: 1, rescued: 0 });
  assert.deepEqual(whoRaised(risen, [], 'c'), { own: 0, rescued: 0 });
});

test('s2172: each spriggan rises twice by her own script, the fourth writes 30, and Unel says 40', { skip: retailSkip(file) }, async () => {
  const { db, doors } = await retail();
  const m = await scenarioExports(file!) as unknown as { GROVE: string; VIA: string; SPRIGGANS: { id: string; at: P }[]; UNEL: { npc: string; cell: string; at: P; topic: string; info: string } };
  for (const s of m.SPRIGGANS) {
    const at = placesOf(db, s.id);
    assert.deepEqual(at.map((p) => p.cell), [m.GROVE], s.id);
    assert.ok(dist(at[0]!.pos!, s.at) < 5, s.id);
    assert.equal((code(scriptOn(db, s.id).text).match(/^\s*Resurrect\s*$/gim) ?? []).length, 2, `${s.id}: two Resurrects`);
  }
  const text = (n: number) => code(scriptOn(db, m.SPRIGGANS[n]!.id).text);
  srcMatch(text(1), /"bm_spriggan_co1"\.deathvar >= 1 \)\s*Enable/i);
  srcMatch(text(2), /"bm_spriggan_co2"\.deathvar >= 1 \)\s*Enable/i);
  srcMatch(text(3), /"bm_spriggan_co2"\.deathvar >= 1 \)\s*Enable/i);
  srcMatch(text(3), /Journal "?CO_10"?,? 30/i);
  const line = infoOf(db, m.UNEL.topic, m.UNEL.info);
  assert.equal(line?.actor, m.UNEL.npc);
  srcMatch(line!.result, /Journal "?CO_10"?,? 40/i);
  const unel = placesOf(db, m.UNEL.npc);
  assert.deepEqual(unel.map((p) => p.cell), [m.UNEL.cell.toLowerCase()]);
  assert.ok(dist(unel[0]!.pos!, m.UNEL.at) < 200 && arrivalsInto(doors, m.UNEL.cell).length > 0);
  assert.ok(placesOf(db, m.VIA).some((p) => p.cell === m.GROVE), 'a grass of the grove for the travel hook');
});
