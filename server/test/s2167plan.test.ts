// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2167 (finding 1430) against the retail master, without a browser: the two targets, what their deaths write, and the places.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { arrivalsInto, code, dist, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const file = scenarioFile('s2167'), gone = skipWithout(file);
type P = { x: number; y: number; z: number };
type Writ = { quest: string; npc: string; cell: string; via: string; at: P };

test('s2167: on the managed peer, under ten minutes, with a JOURNEY.md row', { skip: gone }, async () => {
  const m = await scenarioExports(file!);
  assert.equal(m['managedPeer'], true);
  assert.ok(Number(m['timeoutMs']) <= 600_000);
  srcMatch(journeyText(), journeyRow('s2167'), 'JOURNEY.md has the s2167 row');
});

test('s2167: both deaths write 80 or 90 for somebody with the order, and both targets stand by the door', { skip: retailSkip(file) }, async () => {
  const { db, doors } = await retail();
  const m = await scenarioExports(file!) as unknown as { WRITS: Record<string, Writ>; HOME: { cell: string; via: string }; DONE: number[] };
  assert.deepEqual(m.DONE, [80, 90]);
  for (const w of Object.values(m.WRITS)) {
    const text = code(scriptOn(db, w.npc).text);
    srcMatch(text, new RegExp(`OnDeath == 1 \\)\\s*if \\( GetJournalIndex "?${w.quest}"? > 0 \\)[\\s\\S]*Journal ${w.quest} 80[\\s\\S]*Journal ${w.quest} 90`, 'i'));
    const at = placesOf(db, w.npc);
    assert.deepEqual(at.map((p) => p.cell), [w.cell.toLowerCase()], `${w.npc} stands there and nowhere else`);
    assert.ok(dist(at[0]!.pos!, w.at) < 300, `${w.npc} is ${dist(at[0]!.pos!, w.at)} away`);
    assert.ok(arrivalsInto(doors, w.cell).some((p) => dist(p, w.at) < 5), `${w.cell}: a door lands there`);
    assert.ok(doors.some((d) => d.id === w.via && d.cell === w.cell.toLowerCase()), `${w.via} stands in ${w.cell}`);
  }
  assert.ok(placesOf(db, m.HOME.via).some((p) => p.cell === m.HOME.cell.toLowerCase()));
});

test('s2167: the way out begins three frames after the engine has taken the killing blow, not before', { skip: gone }, async () => {
  const m = await scenarioExports(file!) as unknown as { blowAndLeave: (npc: string, then: string) => string; doorOut: (w: Writ) => string; STAND_STILL: string; WRITS: Record<string, Writ>; HOME: { cell: string } };
  const { yurt } = m.WRITS;
  for (const then of [m.STAND_STILL, m.doorOut(yurt!)]) {
    const sent: string[] = [], frames: (() => void)[] = [];
    let taken = (): void => {};
    const window: Record<string, unknown> = { omw: { send: (t: string) => { sent.push(t); return { then: (fn: () => void) => { taken = fn; } }; } } };
    new Function('window', 'requestAnimationFrame', `return ${m.blowAndLeave(yurt!.npc, then)}`)(window, (fn: () => void) => { frames.push(fn); });
    const gone = (): boolean => window['__omwHungUp'] === true || sent.length > 1;
    assert.deepEqual(sent, [`hitn:${yurt!.npc}:900`]);
    assert.equal(frames.length, 0, 'no frame is counted before the engine has the blow');
    taken();
    for (let i = 1; i <= 3; i++) { assert.equal(gone(), false, `still there before frame ${i}`); frames.shift()!(); }
    assert.equal(gone(), true);
    if (then !== m.STAND_STILL) assert.match(sent[1]!, new RegExp(`^mwscript:${yurt!.via}:Player->PositionCell -?\\d+ -?\\d+ -?\\d+ 0 "${m.HOME.cell}"$`));
  }
});
