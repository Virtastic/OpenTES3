// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1263 plays Malacath's shrine quest (DA_Malacath) for two players by both paths (A the
// rumour chain by real dialogue, B straight to Farvyn), with a relog of A between the kill and the
// Helm. It rests on DaedraMalacath's own State local (the Helm wants State 10), farvynScript's
// OnDeath at >= 10, and five INFOs. This pins, without a browser: the scenario's shape and its
// JOURNEY.md row, and on the retail masters (skipped without them) the statue's script, the INFOs'
// speakers, filters and results, Farvyn's camp and script, the arrivals, the anchors, and that the
// quest matrix plans DA_Malacath with the same lines in its misc slice (the `fullgame` preset).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arrivalsInto, code, dist, infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const FILE = scenarioFile('s1263');
const skip = skipWithout(FILE);
type Pt = { x: number; y: number; z: number };

test('s1263: one scenario of that id, both paths, the relog before the Helm, documented in JOURNEY.md', { skip }, () => {
  const s = readFileSync(FILE!, 'utf8');
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /QUEST = 'da_malacath'/);
  assert.match(s, /converse\(ctx, a, 'achel', \[\{ topic: 'oreyn bearclaw', expectInfo: INFO\.rumour \}, \{ topic: 'farvyn oreyn', expectInfo: INFO\.vivec \}\]\)/);
  assert.match(s, /converse\(ctx, a, 'almse arenim', \[\{ topic: 'farvyn oreyn', expectInfo: INFO\.almse \}\]\)/);
  assert.match(s, /converse\(ctx, a, FARVYN, \[\{ topic: 'kharag gro-khar', expectInfo: INFO\.confront \}, \{ choice: 1, expectInfo: INFO\.behest \}\]\)/);
  assert.match(s, /a = await relogFresh\(ctx, a, 'dml-a', boot\);[\s\S]*atStatue\(ctx, a, STATUE, QUEST, 70,/, 'A relogs before the Helm');
  assert.match(s, /slay\(ctx, a, FARVYN\)[\s\S]*slay\(ctx, b, FARVYN\)/);
  assert.match(s, /closeOut\(ctx, f, a, b, 'dml', boot, \{ quest: QUEST, stage: 70, artifact: HELM \}\)/);
  assert.match(journeyText(), journeyRow('s1263'), 'JOURNEY.md has the s1263 row');
});

test('s1263 on the retail masters: the statue, the INFOs, Farvyn, the arrivals and the planner agree with the scenario', { skip: retailSkip(FILE) }, async () => {
  const { db, doors, plan, presetsOf } = await retail();
  const m = await scenarioExports(FILE!) as { STATUE: string; FARVYN: string; HELM: string; SHRINE: string; CANAL: string; MANOR: string; CAMP: string; INFO: Record<string, string>; AT: Record<string, Pt>; ANCHOR: Record<string, string> };
  assert.deepEqual(placesOf(db, m.STATUE).map((p) => p.cell), [m.SHRINE.toLowerCase()], 'one statue, in the inner shrine');
  const s = scriptOn(db, m.STATUE);
  assert.equal(s.name, 'daedramalacath');
  const t = code(s.text);
  assert.match(t, /set state to 10\s+Journal "DA_Malacath" 10\s+"Farvyn Oreyn"->enable/i, 'the charge sets State 10, writes 10, enables Farvyn');
  assert.match(t, /AddTopic "Oreyn Bearclaw"\s+AddTopic "Kharag gro-Khar"/i, 'the two topics');
  assert.match(t, /GetJournalIndex "DA_Malacath" == 60 \)[^\n]*\s+if \( Player->SayDone == 1 \)\s+if \( State == 10 \)[\s\S]*?player->AddItem "helm_bearclaw_unique" 1[\s\S]*?Journal "DA_Malacath" 70/i, 'the Helm at 60 wants State 10');
  assert.equal(m.HELM, 'helm_bearclaw_unique');
  const want: Record<string, { topic: string; actor?: string; cell?: string; result: RegExp }> = {
    rumour: { topic: 'oreyn bearclaw', cell: 'vivec', result: /Journal "DA_Malacath" 20/i },
    vivec: { topic: 'farvyn oreyn', cell: 'vivec', result: /Journal "DA_Malacath" 30/i },
    almse: { topic: 'farvyn oreyn', cell: 'gnaar mok', result: /Journal "DA_Malacath" 40/i },
    confront: { topic: 'kharag gro-khar', actor: 'farvyn oreyn', result: /Journal "DA_Malacath" 50\s+Choice "I come on the behest of Malacath to end this lie\." 1/i },
    behest: { topic: 'kharag gro-khar', actor: 'farvyn oreyn', result: /"dreynis nothro"->StartCombat Player\s+"vala herennius"->StartCombat Player/i },
  };
  for (const [k, w] of Object.entries(want)) {
    const info = infoOf(db, w.topic, m.INFO[k]!);
    assert.ok(info, `INFO ${m.INFO[k]} (${k}) is in "${w.topic}"`);
    assert.equal(info.actor, w.actor, `${k}: the speaker`);
    assert.equal(info.cell, w.cell, `${k}: the cell filter`);
    assert.match(info.result, w.result, `${k}: ${JSON.stringify(info.result)}`);
  }
  assert.ok(infoOf(db, 'kharag gro-khar', m.INFO.behest!)!.conds.some((c) => c.fn === '50' && c.value === 1), 'the behest answers choice 1');
  assert.equal(scriptOn(db, 'achel').name, '', 'Achel has no NoLore local (the rumour filter is Not Local NoLore)');
  assert.deepEqual(placesOf(db, 'achel').map((p) => p.cell), [m.CANAL.toLowerCase()]);
  assert.deepEqual(placesOf(db, 'almse arenim').map((p) => p.cell), [m.MANOR.toLowerCase()]);
  const farvyn = placesOf(db, m.FARVYN);
  assert.deepEqual(farvyn.map((p) => p.cell), [m.CAMP]);
  assert.ok(dist(farvyn[0]!.pos!, m.AT.camp!) < 300, 'the camp arrival is beside Farvyn');
  const fs = scriptOn(db, m.FARVYN);
  assert.equal(fs.name, 'farvynscript');
  assert.match(code(fs.text), /GetJournalIndex "DA_Malacath" >= 10 \)\s+if \( OnDeath == 1 \)\s+Journal "DA_Malacath" 60/i, 'his death writes 60 from 10 on');
  for (const [k, cell] of [['shrine', m.SHRINE], ['canal', m.CANAL], ['manor', m.MANOR]] as const) {
    assert.ok(arrivalsInto(doors, cell).some((p) => dist(p, m.AT[k]!) < 2), `the ${k} arrival is a load door's`);
  }
  for (const [cell, rec] of Object.entries(m.ANCHOR)) assert.equal(placesOf(db, rec).filter((p) => p.cell === cell).length, 1, `anchor ${rec} is placed once in "${cell}"`);
  const p = plan('da_malacath');
  assert.ok(p, 'the planner plans da_malacath');
  const talk = Object.fromEntries(p.steps.filter((x) => x.act === 'talk').map((x) => [x.stage, x.expectInfo]));
  assert.deepEqual(talk, { 20: m.INFO.rumour, 30: m.INFO.vivec, 40: m.INFO.almse, 50: m.INFO.confront }, 'the planner plays the same lines');
  assert.deepEqual(presetsOf(p), ['misc']);
});
