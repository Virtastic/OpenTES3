// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2460: A FRIEND'S REST USED UP YOUR DAY. Olvyne Dobar asks for time (MS_Warlords_a 30, Warlord_aScript): on the next
// day of whoever spoke to her Dovor Oren is dead and she and Felvan Ienith sit in jail. Until then he still gives his own errands and
// pays for them. Both friends run the script; one rests beside the other, and their script kills him: that was written into the world
// of the other as well, whose day had hours to go. The stage itself was already left to each one's own day (finding 468). That the pair
// moves to the jail stays shared: they talk there as before, and a friend who follows somebody sees that one's world.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { fileURLToPath } from 'node:url';
import { questWorld, R, settle, type Body } from './questmpworld';
import { buildEffectTables, EffectCheck } from '../src/phase/effectcheck';

const VACANT = 'mournhold, vacant manor', JAIL = 'mournhold, royal palace: jail', OUTSIDE = 'mournhold, godsreach';
const DOVOR = 8866, FELVAN = 8867, Q = 'ms_warlords_a', TIMER = 'warlord_ascript';
const row = (op: string, target: string, line: number): Body => ({ op, cmd: op, args: [], source: `script:${TIMER}`, site: `script:${TIMER}:${line}`, target, when: [] });
const TABLES = {
  'phase-refs.json': {
    [VACANT]: { [`c:${DOVOR}:0`]: { id: 'dovor oren', ops: ['kill'], stages: [`${Q}:35`] }, [`c:${FELVAN}:0`]: { id: 'felvan ienith', ops: ['move'], stages: [`${Q}:35`] } },
    [JAIL]: { [`c:${FELVAN}:0`]: { id: 'felvan ienith', ops: ['move'], stages: [`${Q}:35`], home: VACANT } },
  },
  'phase-quests.json': { [Q]: { name: 'The Warlords', stages: [10, 20, 30, 40, 50], unlisted: [35], clock: { 35: TIMER } } },
  // As the scanner files them: under the stage the timer writes, and under the one whose line starts the timer.
  'phase-ref-effects.json': { stages: {
    [`${Q}:30`]: [row('kill', 'dovor oren', 24), row('move', 'felvan ienith', 25)].map((r) => ({ ...r, source: 'info:scared:1', via: [TIMER] })),
    [`${Q}:35`]: [row('kill', 'dovor oren', 24), row('move', 'felvan ienith', 25)] }, unattributed: [] },
  'script-classes.json': { [TIMER]: { run: 'client', attachedTo: [], analysis: { globalsRead: ['day'], refWrites: ['positioncell', 'sethealth'] } } },
};

/** Two friends at 30, `rests` of them sleeps a day; `both`: the other runs the timer too. In whose world is he dead, and who has moved? */
async function oneRests(t: test.TestContext, rests: 'leader' | 'friend', both: boolean) {
  const w = await questWorld(t, {}, { cell: VACANT, tables: TABLES });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  await w.party(a, b);
  const out = rests === 'leader' ? a : b, stays = out === a ? b : a;
  for (const p of [a, b]) w.server.playerStore.update(p.charId, (d) => {
    (d.journal ??= {})[Q] = 30;
    if (p === out || both) d.scripts = [TIMER];
  }, 'soon');
  for (const p of [a, b]) p.c.sendCellChange(OUTSIDE, 0, 0, 0);
  await settle(300);
  for (const p of [a, b]) w.server.roster.get(p.id)!.lastInputAt = w.server.roster.get(p.id)!.lastActivityAt = Date.now();
  out.c.sendEvent('WorldTimeRequest', { advanceHours: 24, reason: 'rest', slept: 24 });
  await settle(300);
  const day = async (p: typeof a): Promise<void> => {
    const effect = (i: number, kind: string, args: Body = {}): void => p.c.sendEvent('ScriptEffect', { ref: R(i), cellKey: VACANT, kind, args, script: TIMER } as never);
    effect(DOVOR, 'kill');
    effect(FELVAN, 'move', { x: -490.53, y: 800.05, z: -88.71, rotZ: 1.5, destCellKey: JAIL });
    p.c.sendEvent('JournalEntry', { questId: Q, index: 35 });
    await settle(400);
  };
  const seen = (p: typeof a) => [w.fact(p, DOVOR, VACANT)?.t, w.fact(p, FELVAN, VACANT)?.t, w.server.playerStore.getCached(p.charId)?.journal?.[Q]];
  await day(out);
  const first = { out: seen(out), stays: seen(stays) };
  await day(stays);
  return { first, later: seen(stays) };
}

for (const rests of ['leader', 'friend'] as const) {
  test(`finding 2460: the ${rests} rests a day: the other one's day goes on, and ends when it is over`, async (t) => {
    assert.deepEqual(await oneRests(t, rests, true), { first: { out: ['dead', 'moved', 35], stays: [undefined, 'moved', 30] }, later: ['dead', 'moved', 35] });
  });
}

test('finding 2460: a friend whose character does not run the timer gets it with the one who does, as before', async (t) => {
  const { first } = await oneRests(t, 'leader', false);
  assert.deepEqual(first.stays.slice(0, 2), ['dead', 'moved']);
});

const mw = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))]
  .find((d): d is string => !!d && ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(pathJoin(d, f))));
test('finding 2460, retail: the one death that waits for each one\'s own day', { skip: mw ? false : 'no retail ESMs under play/mwdata' }, async () => {
  // @ts-ignore -- plain .mjs tools, no types
  const scanner = await import('../tools/scan-quests.mjs');
  const s = scanner.scan(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => pathJoin(mw!, f)));
  const t = buildEffectTables(s.refEffects, s.quests);
  const timers = new Set(t.clockStages!.values());
  const deaths = (Object.entries(s.refEffects.stages) as [string, { op: string; target: string; site?: string }[]][])
    .flatMap(([stage, l]) => l.filter((e) => e.op === 'kill' && timers.has(/^script:(.+):\d+$/.exec(e.site ?? '')?.[1]?.toLowerCase() ?? '')).map((e) => `${stage} ${e.target}`));
  assert.deepEqual([...new Set(deaths)].sort(), ['ms_warlords:210 dovor oren', `${Q}:30 dovor oren`, `${Q}:35 dovor oren`]);
  const shared = (runs: boolean, script = 'Warlord_aScript'): boolean => new EffectCheck({ mode: 'observe', allow: [], tables: () => t, refId: () => 'Dovor Oren', journal: () => ({ [Q]: 30 }),
    runs: (_c, x) => runs && x === TIMER }).applies({ kind: 'kill', cellKey: VACANT, refKey: 'c:8866:1', script } as never, 'b', 'a');
  assert.deepEqual([shared(false), shared(true), shared(true, '@dialogue:somebody')], [true, false, true]);
});
