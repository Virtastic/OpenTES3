// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2128 (findings 1286, 1287) against the retail master, without a browser: what Sinyaramen says to a vampire with his potion and
// after it, where he and Merta stand, and what her death writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, code, dist, infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const file = scenarioFile('s2128'), gone = skipWithout(file);

test('s2128: on the managed peer, within sixteen minutes, with a JOURNEY.md row', { skip: gone }, async () => {
  const m = await scenarioExports(file!);
  assert.equal(m['managedPeer'], true);
  assert.ok(Number(m['timeoutMs']) <= 960_000); // four of them are the wait for Merta (finding 2450)
  srcMatch(journeyText(), journeyRow('s2128'), 'JOURNEY.md has the s2128 row');
});

type P = { x: number; y: number; z: number };
test('s2128: Sinyaramen\'s lines, Merta\'s death and the places', { skip: retailSkip(file) }, async () => {
  const { db } = await retail();
  const m = await scenarioExports(file!) as { HIGH_ELF: string; POTION: string; INN: string; MERTA: string; TOMB: string; TOMB_DOOR: string; AT: Record<'inn' | 'a' | 'b', P>;
    SAYS: { greets: string; choice: number; gives: string; topic: string; goesOn: string } };
  const f = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => unknown; answer: (db: unknown, q: object) => { info: string | null; result?: string } };
  const lines = f.loadDialogue([join(MW!, 'Morrowind.esm')]);
  const said = (stage: number, potion: number, topic = 'greeting'): { info: string | null } => f.answer(lines, { npc: m.HIGH_ELF, topic, cell: m.INN,
    state: { journal: { va_vampchild: stage }, globals: { pcvampire: 1, vampclan: 2 }, items: { [m.POTION]: potion }, funcs: { PCVampire: 1, SameRace: 0, SameSex: 0, PCCrimeLevel: 0, PCExpelled: 0, PCCommonDisease: 0, PCBlightDisease: 0, PCCorprus: 0, TalkedToPC: 1, PCWerewolf: 0 } } });
  assert.equal(said(20, 1).info, m.SAYS.greets);
  srcMatch(infoOf(db, 'greeting 2', m.SAYS.greets)!.result, /"I have the potion you ordered\." 1/i);
  srcMatch(infoOf(db, 'greeting 2', m.SAYS.gives)!.result, /Journal "VA_VampChild" 70/i);
  srcMatch(infoOf(db, m.SAYS.topic, m.SAYS.goesOn)!.result, /Journal "VA_VampChild" 80/i);
  assert.notEqual(said(70, 0).info, m.SAYS.greets, 'at 70 he takes no potion');
  srcMatch(infoOf(db, 'greeting 2', said(70, 0).info!)!.result, /Goodbye/i);
  // One line of his alone names the topic, and it asks for the ring: the scenario teaches it before the talk, or the talk is reopened at 70.
  const src = readFileSync(file!, 'utf8');
  assert.ok(src.indexOf('await teachTopic(c, SAYS.topic)') > 0 && src.indexOf('await teachTopic(c, SAYS.topic)') < src.indexOf('await converse('), 'the topic is known before he is spoken to');
  srcMatch(code(scriptOn(db, m.MERTA).text), /OnDeath == 1 \)\s*if \( GetJournalIndex "VA_VampCountess" >= 20 \)\s*Journal "VA_VampCountess" 40/i);
  const at = (id: string, cell: string): number[] => placesOf(db, id).find((p) => p.cell === cell.toLowerCase())!.pos!;
  assert.ok(dist(at(m.HIGH_ELF, m.INN), m.AT.inn) < 200);
  assert.ok(dist(at(m.MERTA, m.TOMB), m.AT.a) < 200);
  const b = dist(at(m.MERTA, m.TOMB), m.AT.b);
  assert.ok(b > 256 && b < 600, `B stands ${b} from Merta`);
  assert.ok(placesOf(db, m.TOMB_DOOR).some((p) => p.cell === m.TOMB.toLowerCase()));
});
