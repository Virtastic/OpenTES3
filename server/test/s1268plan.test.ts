// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1268 plays the first arc of Ahnassi's romance (Romance_Ahnassi) for two suitors of one
// NPC who take its two branches; B's branch (33) makes ahnassiScript disable her on B's engine.
// This pins, without a browser: the scenario's shape and its JOURNEY.md row, and on the retail
// masters (skipped without them) the nine INFOs' speakers, filters and results, ahnassiScript's
// Disable at 33, Daren Adryn's shack, the arrivals and anchors, and that the quest matrix plans
// Romance_Ahnassi with the same lines in its misc slice (the `fullgame` preset).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { readFileSync } from 'node:fs';
import { arrivalsInto, code, dist, infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const FILE = scenarioFile('s1268');
const skip = skipWithout(FILE);
type Pt = { x: number; y: number; z: number };

test('s1268: one scenario of that id, both branches, documented in JOURNEY.md', { skip }, () => {
  const s = readFileSync(FILE!, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /QUEST = 'romance_ahnassi'/);
  srcMatch(s, /\{ topic: 'share a care', expectInfo: INFO\.care \}, \{ choice: 1, expectInfo: INFO\.offer \}/, 'A offers');
  srcMatch(s, /\{ topic: 'share a care', expectInfo: INFO\.care \}, \{ choice: 2, expectInfo: INFO\.concern \}/, 'B only cares');
  srcMatch(s, /slay\(ctx, a, DAREN\)/);
  srcMatch(s, /storedStage\(await stored\(ctx, MARKS\.a\), QUEST\), 45/);
  srcMatch(s, /storedStage\(await stored\(ctx, MARKS\.b\), QUEST\), 33/);
  srcMatch(journeyText(), journeyRow('s1268'), 'JOURNEY.md has the s1268 row');
});

test('s1268 on the retail masters: the INFOs, ahnassiScript, Daren and the planner agree with the scenario', { skip: retailSkip(FILE) }, async () => {
  const { db, doors, plan, presetsOf } = await retail();
  const m = await scenarioExports(FILE!) as { AHNASSI: string; DAREN: string; BOOK: string; TAVERN: string; SHACK: string; FRIEND_STAGE: number; INFO: Record<string, string>; AT: Record<string, Pt>; ANCHOR: Record<string, string> };
  const want: Record<string, { topic: string; actor: string; result: RegExp; choice?: number }> = {
    guild: { topic: 'thieves guild', actor: m.AHNASSI, result: /Player->AddItem "bk_HonorThieves" 1\s+Journal "Romance_Ahnassi" 1/i },
    profession: { topic: 'her profession', actor: m.AHNASSI, result: /Choice "Give Ahnassi the gift of friendship\." 1/i },
    friend: { topic: 'her profession', actor: m.AHNASSI, result: /choice "Continue" 3/i, choice: 1 },
    cont: { topic: 'her profession', actor: m.AHNASSI, result: /Journal romance_ahnassi (\d+)\s+Journal "Romance_Ahnassi" 30\s+modDisposition 10/i, choice: 3 },
    care: { topic: 'share a care', actor: m.AHNASSI, result: /Choice "Offer to take care of the bad person for Ahnassi\." 1 "Express concern, but make no commitment\." 2/i },
    offer: { topic: 'share a care', actor: m.AHNASSI, result: /Journal Romance_Ahnassi 40\s+"Daren Adryn"->enable/i, choice: 1 },
    concern: { topic: 'share a care', actor: m.AHNASSI, result: /Journal Romance_Ahnassi 33/i, choice: 2 },
    daren: { topic: 'ahnassi', actor: m.DAREN, result: /Journal Romance_Ahnassi 42/i },
    thanks: { topic: 'share a care', actor: m.AHNASSI, result: /Journal Romance_Ahnassi 45/i },
  };
  for (const [k, w] of Object.entries(want)) {
    const info = infoOf(db, w.topic, m.INFO[k]!);
    assert.ok(info, `INFO ${m.INFO[k]} (${k}) is in "${w.topic}"`);
    assert.equal(info.actor, w.actor, `${k}: the speaker`);
    srcMatch(info.result, w.result, `${k}: ${JSON.stringify(info.result)}`);
    if (w.choice) assert.ok(info.conds.some((c) => c.fn === '50' && c.value === w.choice), `${k} answers choice ${w.choice}`);
  }
  // OT3-1030: Journal never lowers the index, so the friendship leaves the highest of its two lines.
  const lines = [...infoOf(db, 'her profession', m.INFO.cont!)!.result.matchAll(/Journal "?Romance_Ahnassi"? (\d+)/gi)].map((x) => Number(x[1]));
  assert.equal(m.FRIEND_STAGE, Math.max(...lines), `the friendship's stage is the highest of ${JSON.stringify(lines)}`);
  assert.ok(infoOf(db, 'share a care', m.INFO.thanks!)!.conds.some((c) => c.name === m.DAREN && c.value === 1), 'the thanks wants Daren dead');
  const as = scriptOn(db, m.AHNASSI);
  assert.equal(as.name, 'ahnassiscript');
  srcMatch(code(as.text), /if \( GetJournalIndex Romance_Ahnassi == 33 \)\s+Disable/i, 'she hides at 33');
  assert.deepEqual(placesOf(db, m.AHNASSI).map((p) => p.cell), [m.TAVERN.toLowerCase()]);
  assert.deepEqual(placesOf(db, m.DAREN).map((p) => p.cell), [m.SHACK.toLowerCase()]);
  assert.ok(arrivalsInto(doors, m.TAVERN).some((p) => dist(p, m.AT.tavern!) < 2), "the tavern arrival is a load door's");
  assert.ok(arrivalsInto(doors, m.SHACK).some((p) => dist(p, m.AT.shack!) < 2), "the shack arrival is a load door's");
  for (const [cell, rec] of Object.entries(m.ANCHOR)) assert.equal(placesOf(db, rec).filter((p) => p.cell === cell).length, 1, `anchor ${rec} is placed once in "${cell}"`);
  const p = plan('romance_ahnassi');
  assert.ok(p, 'the planner plans romance_ahnassi');
  const talk = Object.fromEntries(p.steps.filter((x) => x.act === 'talk').map((x) => [x.stage, x.expectInfo]));
  assert.equal(talk[1], m.INFO.guild);
  assert.equal(talk[42], m.INFO.daren);
  assert.equal(talk[45], m.INFO.thanks);
  assert.deepEqual(presetsOf(p), ['misc']);
});
