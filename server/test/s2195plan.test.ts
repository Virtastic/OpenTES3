// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2783: what s2195 (eight trolls, four each, script classes off: finding 1552) takes from the retail masters. Without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, code, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const gone = skipWithout(scenarioFile('s2195')) || skipWithout(scenarioFile('s1885'));
const skip = gone || (MW && existsSync(join(MW, 'Bloodmoon.esm')) && existsSync(join(MW, 'Tribunal.esm')) ? false : 'no retail Tribunal.esm + Bloodmoon.esm');
type P3 = [number, number, number];
type S1885 = { TROLL: string; KRISH: string; CAVERNS: string; HUMAN: string; TROLLS: P3[]; INFO: { krish: string } };

test('s2195: a scenario of its own, on the managed peer, with the script classes off and a JOURNEY.md row', { skip: gone }, async () => {
  const m = await scenarioExports(scenarioFile('s2195')!);
  assert.equal(m['managedPeer'], true);
  assert.match(String(m['serverRules']), /^scriptClasses = false$/m);
  srcMatch(journeyText(), journeyRow('s2195'), 'JOURNEY.md has the s2195 row');
});

test('s2195: eight trolls, a place for the friend beside each, the count and Krish\'s line', { skip }, async () => {
  const m = await scenarioExports(scenarioFile('s2195')!) as { BESIDE: P3[]; AT_KRISH: P3[] }, k = await scenarioExports(scenarioFile('s1885')!) as S1885;
  const { db } = await retail(), cell = k.CAVERNS.toLowerCase();
  const off = (p: number[], q: number[]) => Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!);
  const trolls = placesOf(db, k.TROLL).filter((p) => p.cell === cell).map((p) => p.pos!);
  assert.equal(trolls.length, 8);
  assert.equal(m.BESIDE.length, 8);
  for (const [i, t] of k.TROLLS.entries()) {
    assert.equal(trolls.filter((p) => off(p, t) < 5).length, 1, `troll ${i + 1}`);
    assert.ok(off(m.BESIDE[i]!, t) > 400 && off(m.BESIDE[i]!, t) < 750, `the friend at troll ${i + 1}`);
  }
  const krish = placesOf(db, k.KRISH).find((p) => p.cell === cell)!.pos!;
  for (const p of m.AT_KRISH) assert.ok(off(p, krish) < 512, 'near enough for him to speak');
  srcMatch(code(scriptOn(db, k.TROLL).text), /OnDeath == 1 \)[\s\S]*set trollsdead to \( trollsdead \+ 1 \)/i);
  srcMatch(code(scriptOn(db, k.KRISH).text), /trollsdead == 8[\s\S]*GetDistance Player <= 512[\s\S]*ForceGreeting/i);
  const f = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => unknown; answer: (db: unknown, q: object) => { info: string | null; result?: string } };
  const D = f.loadDialogue(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x)));
  const say = (trollsdead: number) => f.answer(D, { npc: k.KRISH, topic: 'greeting', cell: k.CAVERNS, state: { journal: { [k.HUMAN]: 70 }, globals: { trollsdead } } });
  assert.equal(say(8).info, k.INFO.krish);
  srcMatch(code(say(8).result!), /Journal BM_FrostGiant1 80/i);
  assert.notEqual(say(4).info, k.INFO.krish, 'four are not enough');
});
