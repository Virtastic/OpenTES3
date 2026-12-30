// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2172 (finding 630, CO_10) against the retail master, without a browser: the four spriggans' scripts and places, and Unel's line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { srcMatch } from './srcassert';
import { ROOT, arrivalsInto, code, dist, infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const file = scenarioFile('s2172'), gone = skipWithout(file);
type P = { x: number; y: number; z: number };

test('s2172: on the managed peer, by the switch of the run, one client, with a JOURNEY.md row', { skip: gone }, async () => {
  const m = await scenarioExports(file!);
  assert.equal(m['managedPeer'], true);
  assert.equal(m['serverRules'], undefined, 'HARNESS_SCRIPT_CLASSES decides');
  assert.ok(Number(m['timeoutMs']) <= 600_000);
  srcMatch(journeyText(), journeyRow('s2172'), 'JOURNEY.md has the s2172 row');
});

test('s2172, s2066: an order lost with the old name of the copy it waited for is counted, and a run without such a copy is not judged (finding 2521)', { skip: gone }, async () => {
  const m = await scenarioExports(join(dirname(file!), '_waitingorders.mjs')) as unknown as { MEND: [string, string]; SOON_MS: number; renamedWhileWaiting(ev: object): { rows: { key: string; lost: string[] }[]; other: number };
    verdictOf(s: object, mended: boolean): [string, string] };
  const at = (ms: number) => new Date(1_800_000_000_000 + ms).toISOString(), key = 'c:23684:3';
  const lostLine = (ms: number, phase: string) => ({ ts: at(ms), text: `[mp] script order combat dropped: no copy ${phase} here (ColonySpriggan3)` });
  const ev = { order: ['aisetting', 'combat'].map((kind) => ({ ts: at(0), key, kind, script: 'ColonySpriggan3' })), request: [{ ts: at(3), key, phase: 'f1', created: true }], rehome: [{ ts: at(6), key, phase: 'f1', toPhase: 'f2' }], output: [lostLine(10_090, 'f1')] };
  const say = (more: object, mended = true) => m.verdictOf(m.renamedWhileWaiting({ ...ev, ...more }), mended);
  assert.deepEqual(m.renamedWhileWaiting(ev).rows.map((r) => [r.key, r.lost]), [[key, ['combat']]], 'as on 24 December, 16:04:11');
  assert.equal(say({})[0], 'FAIL');
  assert.equal(say({}, false)[0], 'NOT JUDGED', "the release's own runs stay as they were");
  assert.equal(say({ output: [] })[0], 'PASS');
  assert.equal(say({ output: [lostLine(10_090, 'f2')] })[0], 'FAIL', 'lost all the same after it was given the new name');
  assert.equal(say({ rehome: [...ev.rehome, { ts: at(900), key, phase: 'f2', toPhase: 'f3' }], output: [lostLine(10_090, 'f3')] })[0], 'FAIL', 'and after a second new name');
  const by = (setting: string | null, fight: string | null) => ev.order.map((o) => ({ ...o, script: o.kind === 'combat' ? fight : setting }));
  assert.equal(say({ order: by('Another', 'ColonySpriggan3') })[0], 'FAIL', 'the fight was ordered by another script than the setting beside it');
  assert.equal(say({ order: by(null, null), output: [{ ts: at(10_090), text: '[mp] script order combat dropped: no copy f1 here (nil)' }] })[0], 'FAIL', 'an order without a script');
  for (const ms of [306, 14_006]) {
    const [word, why] = say({ output: [lostLine(ms, 'f2')] });
    assert.ok(word === 'PASS' && /1 more line/.test(why), `${ms} ms: it did not wait for this copy`);
  }
  const others = { ...lostLine(10_090, 'f2'), text: lostLine(0, 'f2').text.replace('ColonySpriggan3', 'weretrackerStatScript') };
  assert.equal(say({ output: [others] })[0], 'PASS', "another one's script, in the same world");
  for (const [why, more] of Object.entries({ 'no new name': { rehome: [] }, 'the same name in another cell': { rehome: [{ ts: at(6), key, phase: 'f1', toPhase: 'f1' }] }, 'nothing was ordered': { order: [] },
    'a fight alone': { order: ev.order.slice(1) }, 'it stood by then': { rehome: [{ ts: at(3 + m.SOON_MS + 1), key, phase: 'f1', toPhase: 'f2' }] }, 'it stood before': { request: [] } })) assert.equal(say({ ...more, output: [] })[0], 'NOT JUDGED', why);
  const other = say({ output: [lostLine(10_090, 'f9')] });
  assert.ok(other[0] === 'PASS' && /1 more line/.test(other[1]), 'the order of somebody else, who never stood there');
  const lua = join(ROOT, m.MEND[0]);
  if (existsSync(lua) && readFileSync(lua, 'utf8').includes(m.MEND[1])) assert.ok(readFileSync(lua, 'utf8').split('\n').some((l) => l.includes(m.MEND[1]) && !/^\s*--/.test(l)));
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
