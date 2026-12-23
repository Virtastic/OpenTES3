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

test('s2172: a rise counts as her own script\'s only when that script ordered it', { skip: gone }, async () => {
  const { whoRaised } = await scenarioExports(file!) as unknown as { whoRaised: (lives: object[], orders: object[]) => object };
  const T = 1_800_000_000_000, at = (s: number) => T + s * 1000, order = (s: number, script: string) => ({ ts: new Date(at(s)).toISOString(), script });
  const lives = [{ up: at(0), down: at(5) }, { up: at(7), down: at(12) }, { up: at(28), down: at(33) }];
  assert.deepEqual(whoRaised(lives, [order(6, 'ColonySpriggan2'), order(27, 'colonyspriggan2')]), { own: 1, rescued: 1, unasked: 0 });
  assert.deepEqual(whoRaised(lives, [order(6, 'ColonySpriggan2'), order(13, 'ColonySpriggan2')]), { own: 2, rescued: 0, unasked: 0 });
  assert.deepEqual(whoRaised(lives, [order(13, 'ColonySpriggan2'), order(27, 'colonyspriggan2')]), { own: 0, rescued: 1, unasked: 1 }, 'the later order raised her');
  assert.deepEqual(whoRaised([lives[0]!], []), { own: 0, rescued: 0, unasked: 0 });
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
