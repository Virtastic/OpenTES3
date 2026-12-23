// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1618: MALACATH FORGOT WHOM HE HAD SENT. His statue writes DA_Malacath 10 and remembers in its own `state`
// that it has spoken; it pays the Helm to nobody without that memory. The journal is filed at once, the memory up to a second
// later: a page lost in between cost the Helm. The game's own script is played here. (Mehrunes Dagon's question: 1850.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { repairStuck, type StuckRepairTables } from '../src/core/stuckrepair';
import type { PlayerDoc } from '../src/persist/playerstore';
import { MW, ROOT } from './esmfacts';
import { frame, newWorld, parse, type Script, type World } from './scriptplay';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

const CELL = 'assurdirapal, inner shrine', REF = 'c:7:1';
const T: StuckRepairTables = { stageAsked: () => undefined, stageTopics: () => undefined, phaseRefId: () => undefined, killedOnce: new Set(), respawnQuestActors: new Set(),
  phaseRefsOf: () => [], scriptPlace: (s) => (s === 'daedramalacath' ? { cellKey: CELL, refKey: REF } : undefined) };
const at = (stage: number, state?: number): PlayerDoc => ({ journal: { DA_Malacath: stage }, ...(state === undefined ? {} : { memberVars: { [CELL]: { [REF]: { state } } } }) });
const repaired = (doc: PlayerDoc): PlayerDoc => {
  const d = structuredClone(doc);
  assert.deepEqual(repairStuck(T, d, 1).map((r) => r.finding), [1618]);
  assert.deepEqual(repairStuck(T, d, 1), [], 'once');
  return d;
};

test('finding 1618: whoever Malacath has sent is remembered', () => {
  for (const stage of [10, 30, 60]) for (const state of [undefined, 0]) {
    const d = repaired(at(stage, state));
    assert.deepEqual([d.journal, d.memberVars?.[CELL]?.[REF]?.state], [{ DA_Malacath: stage }, 10]);
  }
  for (const doc of [at(10, 10), at(60, 10), at(70), at(70, 10), { journal: {} }]) {
    const d = structuredClone(doc);
    assert.deepEqual([repairStuck(T, d, 1), d], [[], doc], JSON.stringify(doc));
  }
});

test('finding 1618: the statue of the game itself pays one Helm', { skip: MW ? false : 'no retail Data Files' }, async () => {
  const { defaultContentList } = await import(join(ROOT, 'server', 'tools', 'content-args.mjs')) as { defaultContentList(d: string): string[] };
  const text = (sq.load as (f: string[]) => { scripts: Map<string, string> })(defaultContentList(MW!)).scripts.get('daedramalacath')!;
  const s: Script = parse('daedramalacath', text);
  /** Farvyn is dead and they are back at the statue: two clicks, and what they have then. */
  const back = (doc: PlayerDoc): [number | undefined, number | undefined] => {
    const w: World = newWorld(), own = new Map<string, number>(Object.entries(doc.memberVars?.[CELL]?.[REF] ?? {}));
    w.journal.set('da_malacath', 60);
    for (let k = 0; k < 2; k++) { w.events.add('onactivate'); frame(s, own, w); w.events.delete('onactivate'); for (let i = 0; i < 20; i++) frame(s, own, w); }
    return [w.items.get('player helm_bearclaw_unique'), w.journal.get('da_malacath')];
  };
  assert.deepEqual(back(at(10)), [undefined, 60], 'as it was: he says nothing, for good');
  assert.deepEqual(back(repaired(at(10))), [1, 70]);
  assert.deepEqual(back(at(10, 10)), [1, 70], 'nobody lost the page');
});
