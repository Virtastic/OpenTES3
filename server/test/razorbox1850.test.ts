// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1850: MEHRUNES DAGON ASKS ONCE. His statue writes DA_Mehrunes 10 in the frame in which it opens "Would you like
// a chance to prove your worth to me?", and speaks to nobody whose journal stands at 10. The desktop game cannot be left with
// that box open. A page can: closed, lost or reloaded before the answer, the quest was over for that character. The game's own
// script is played here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { repairStuck, type StuckRepairTables } from '../src/core/stuckrepair';
import type { PlayerDoc } from '../src/persist/playerstore';
import { MW, ROOT } from './esmfacts';
import { frame, newWorld, parse, type Script, type World } from './scriptplay';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

const CELL = 'yasammidan, shrine', REF = 'c:7:0';
const T: StuckRepairTables = { stageAsked: () => undefined, stageTopics: () => undefined, phaseRefId: () => undefined, killedOnce: new Set(), respawnQuestActors: new Set(),
  phaseRefsOf: () => [], scriptPlace: (s) => (s === 'daedramehrunes' ? { cellKey: CELL, refKey: REF } : undefined) };
const repaired = (doc: PlayerDoc): [number[], PlayerDoc] => {
  const d = structuredClone(doc), found = repairStuck(T, d, 1).map((r) => r.finding), after = structuredClone(d);
  assert.deepEqual(repairStuck(T, d, 1), [], 'once');
  assert.deepEqual(d, after);
  return [found, d];
};
const at10 = (state?: number): PlayerDoc => ({ journal: { DA_Mehrunes: 10, ms_x: 5 }, journalLog: [{ q: 'ms_x', i: 5, d: 1, m: 1, dm: 1 }, { q: 'DA_Mehrunes', i: 10, d: 1, m: 1, dm: 1 }],
  ...(state === undefined ? {} : { memberVars: { [CELL]: { [REF]: { state } } } }) });

test('finding 1850: a page lost while Mehrunes Dagon waits for the answer: he asks again', () => {
  for (const state of [undefined, 0, 10, 20]) {
    const [f, d] = repaired(at10(state));
    assert.deepEqual(f, [1850], `state ${state}`);
    assert.deepEqual(d.journal, { ms_x: 5 });
    assert.deepEqual(d.journalLog?.map((e) => e.q), ['ms_x'], 'the script writes the entry again with the question');
    assert.notEqual(d.memberVars?.[CELL]?.[REF]?.state, 20, 'the value that keeps the statue silent');
  }
  for (const stage of [20, 25, 30, 40]) {
    const doc: PlayerDoc = { journal: { da_mehrunes: stage }, memberVars: { [CELL]: { [REF]: { state: 20 } } } }, d = structuredClone(doc);
    assert.deepEqual([repairStuck(T, d, 1), d], [[], doc], `answered: ${stage}`);
  }
});

const skip = MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Data Files';
test('finding 1850: the statue of the game itself', { skip }, async () => {
  const { defaultContentList } = await import(join(ROOT, 'server', 'tools', 'content-args.mjs')) as { defaultContentList(d: string): string[] };
  const text = (sq.load as (f: string[]) => { scripts: Map<string, string> })(defaultContentList(MW!)).scripts.get('daedramehrunes')!;
  const s: Script = parse('daedramehrunes', text);
  const frames = (own: Map<string, number>, w: World, n: number) => { for (let i = 0; i < n; i++) frame(s, own, w); };
  /** A click, and the answer once the box is there. */
  const askAndSay = (own: Map<string, number>, w: World, button: number): number | undefined => {
    w.inputs.set('getbuttonpressed', -1);
    w.events.add('onactivate');
    frames(own, w, 5);
    if (!w.log.some((l) => l.startsWith('messagebox "would you like'))) return w.journal.get('da_mehrunes');
    w.inputs.set('getbuttonpressed', button);
    frames(own, w, 1);
    w.inputs.set('getbuttonpressed', -1);
    frames(own, w, 5);
    return w.journal.get('da_mehrunes');
  };
  const world = (doc: PlayerDoc): World => { const w = newWorld(); for (const [q, i] of Object.entries(doc.journal ?? {})) w.journal.set(q.toLowerCase(), i); return w; };
  const own = (doc: PlayerDoc): Map<string, number> => new Map(Object.entries(doc.memberVars?.[CELL]?.[REF] ?? {}));
  assert.equal(askAndSay(new Map(), newWorld(), 0), 20, 'nobody reloads');
  for (const state of [undefined, 0, 10, 20]) {
    const doc = at10(state);
    assert.equal(askAndSay(own(doc), world(doc), 0), 10, `as it was, state ${state}: he says nothing, for good`);
    const d = repaired(doc)[1];
    assert.equal(askAndSay(own(d), world(d), 0), 20, `state ${state}: the chance`);
    assert.equal(askAndSay(own(d), world(d), 1), 25, `state ${state}: and the refusal`);
  }
});
