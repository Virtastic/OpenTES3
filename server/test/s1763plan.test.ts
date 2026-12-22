// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s1763 (finding 469): the scenario's ids against the retail data: every click is the first line that NPC would say, the quote
// starts TeleportTanusea on her, the script waits for the player to leave Vivec and puts her where the scenario looks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, code, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';

const file = scenarioFile('s1763');
const gone = skipWithout(file), skip = retailSkip(file);
type Spot = { cell: string; via: string; at: number[] };
type Ex = { Q: string; ENDRYN: string; TANUSEA: string; TOPIC: string; SERMONS: string; POTION: string; INFO: Record<string, string>; SPOTS: Record<string, Spot> };

test('s1763 runs with the peer, relogs A, and JOURNEY.md has its row', { skip: gone }, () => {
  const s = readFileSync(file!, 'utf8');
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /a = await relogFresh\(/);
  assert.match(journeyText(), journeyRow('s1763'));
});

test('s1763: every click is the line that NPC says at that stage', { skip }, async () => {
  const { Q, ENDRYN, TANUSEA, TOPIC, SERMONS, POTION, INFO, SPOTS } = await scenarioExports(file!) as unknown as Ex;
  const f = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => unknown; answer: (db: unknown, q: object) => { info: string | null; result?: string; unsure: unknown[] } };
  const D = f.loadDialogue(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x)));
  const says = (npc: string, spot: string, i: number, state: object, want: string, writes: RegExp): void => {
    const a = f.answer(D, { npc, topic: TOPIC, cell: SPOTS[spot]!.cell, state: { journal: i ? { [Q]: i } : {}, factions: { temple: 0 }, items: { [SERMONS]: 1 }, ...state } });
    assert.deepEqual([String(a.info), a.unsure], [want, []], `${npc} at ${i} ${JSON.stringify(state)}`);
    assert.match(code(a.result ?? ''), writes);
  };
  says(ENDRYN, 'fane', 0, { items: {} }, INFO['sent']!, /journal tt_diseasecarrier 10/i);
  says(TANUSEA, 'pit', 10, {}, INFO['menu']!, /choice[^\n]* 1 [^\n]* 2/i);
  says(TANUSEA, 'pit', 10, { choice: 1 }, INFO['quote']!, /journal tt_diseasecarrier 50\s+startscript teleporttanusea/i);
  says(ENDRYN, 'fane', 50, {}, INFO['done']!, new RegExp(`journal tt_diseasecarrier 100\\s+player->additem ${POTION} 2`, 'i'));
});

test('s1763: the script waits for Vivec to be left and puts her beside the landing', { skip }, async () => {
  const { TANUSEA, SPOTS } = await scenarioExports(file!) as unknown as Ex;
  const { db } = await retail();
  const t = code(db.scripts.get('teleporttanusea')!);
  assert.match(t, /if \( GetPCCell "Vivec" == 1 \)\s*Return/i);
  const to = /^\s*PositionCell (\S+) (\S+) (\S+) \S+ "([^"]+)"/im.exec(t)!; // no ref before it: the NPC the script runs on
  assert.equal(to[4], SPOTS['hall']!.cell);
  const near = (p: number[], q: number[]): boolean => Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!) < 80 && Math.abs(p[2]! - q[2]!) < 40;
  assert.ok(near([1, 2, 3].map((i) => Number(to[i])), SPOTS['hall']!.at), 'the landing in the hall is beside her');
  assert.ok(near(placesOf(db, TANUSEA)[0]!.pos!, SPOTS['pit']!.at), 'the landing in the pit is beside her');
  assert.ok(!/^vivec/i.test(SPOTS['hall']!.cell) && /^vivec/i.test(SPOTS['pit']!.cell) && /^vivec/i.test(SPOTS['fane']!.cell));
  for (const s of Object.values(SPOTS)) assert.equal(placesOf(db, s.via).filter((p) => p.cell === s.cell.toLowerCase()).length, 1, `${s.via} is placed once in "${s.cell}"`);
});
