// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1265 plays Boethiah's shrine quest (DA_Boethiah) for two players: the ruin's charge,
// Duma gro-Lag's commission and payment, twenty of the character's own days for the global
// ShrineBoethiah to rebuild the shrine at Khartag Point, Duma's greeting there and Goldbrand from
// the rebuilt shrine. This pins, without a browser: the scenario's shape and its JOURNEY.md row,
// and on the retail masters (skipped without them) both shrines' scripts, the four INFOs' speakers,
// filters and results, ShrineBoethiah's day count, gates and Enables, duma2script, the book's
// place, the arrivals and anchors, and that the quest matrix plans DA_Boethiah with the same lines
// in its misc slice (the `fullgame` preset).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { code, dist, infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const FILE = scenarioFile('s1265');
const skip = skipWithout(FILE);
type Pt = { x: number; y: number; z: number };

test('s1265: one scenario of that id, both characters through the rebuild, documented in JOURNEY.md', { skip }, () => {
  const s = readFileSync(FILE!, 'utf8');
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /QUEST = 'da_boethiah'/);
  assert.match(s, /\{ topic: 'sculptor', expectInfo: INFO\.commission \}, \{ choice: 1, expectInfo: INFO\.agree \}/);
  assert.match(s, /\{ topic: 'sculptor', expectInfo: INFO\.pay \}/);
  assert.match(s, /await sleepDays\(ctx, a\);[\s\S]*await sleepDays\(ctx, b\);/, 'each sleeps its own days');
  assert.match(s, /c\.cmd\(`sleep:\$\{h\}`\)/);
  assert.match(s, /f\.add\(`B \(no \$\{QUEST\}\) finds the rebuilt shrine enabled/, 'the rebuild must not leak to B');
  assert.match(s, /closeOut\(ctx, f, a, b, 'dbo', boot, \{ quest: QUEST, stage: 70, artifact: GOLDBRAND \}\)/);
  assert.match(journeyText(), journeyRow('s1265'), 'JOURNEY.md has the s1265 row');
});

test('s1265 on the retail masters: the shrines, the INFOs, ShrineBoethiah, the arrivals and the planner agree with the scenario', { skip: retailSkip(FILE) }, async () => {
  const { db, doors, plan, presetsOf } = await retail();
  const m = await scenarioExports(FILE!) as { RUIN: string; FIXED: string; DUMA: string; DUMA2: string; BOOK: string; GOLDBRAND: string; MANOR: string; SEA: string; SEA_DX: number; TOWN: string; POINT: string; DAYS: number; INFO: Record<string, string>; AT: Record<string, Pt>; ANCHOR: Record<string, string> };
  const ruin = placesOf(db, m.RUIN);
  assert.deepEqual(ruin.map((p) => p.cell), [m.SEA], 'the ruined shrine is placed once, in the sea');
  assert.ok(Math.hypot(ruin[0]!.pos![0]! - m.AT.sea!.x, ruin[0]!.pos![1]! - m.AT.sea!.y) < 400, 'the sea arrival is above the head');
  // OT3-1030: each arrival, with the bystander's offset, lands in the cell the move waits for.
  const cellAt = (x: number, y: number) => `${Math.floor(x / 8192)},${Math.floor(y / 8192)}`;
  for (const dx of [0, m.SEA_DX]) assert.equal(cellAt(m.AT.sea!.x + dx, m.AT.sea!.y), m.SEA, `the sea arrival at dx ${dx} is in ${m.SEA}`);
  for (const dx of [0, 150]) assert.equal(cellAt(m.AT.point!.x + dx, m.AT.point!.y), m.POINT, `the point arrival at dx ${dx} is in ${m.POINT}`);
  const r = scriptOn(db, m.RUIN);
  assert.equal(r.name, 'daedraboethiah');
  const rt = code(r.text);
  assert.match(rt, /GetDeadCount "duma gro-lag" > 0 \)\s+return/i, 'silent once Duma is dead');
  assert.match(rt, /GetJournalIndex "DA_Boethiah" <= 10 \)/i, "the charge from 0 (M'Aiq's 10 not needed)");
  assert.match(rt, /Player->AddTopic "sculptor"\s+Journal "DA_Boethiah" 20\s+Journal "DA_Boethiah" 30/i, 'the topic, 20, 30');
  const want: Record<string, { topic: string; actor: string; result: RegExp }> = {
    commission: { topic: 'sculptor', actor: m.DUMA, result: /Journal "DA_Boethiah" 40\s+Choice "I wish for you to recreate the Shrine of Boethiah\." 1/i },
    agree: { topic: 'sculptor', actor: m.DUMA, result: /Journal "DA_Boethiah" 50/i },
    pay: { topic: 'sculptor', actor: m.DUMA, result: /Journal "DA_Boethiah" 60\s+Player->RemoveItem "Gold_001" 2000\s+Player->RemoveItem "bk_Boethiah's Glory_unique" 1[\s\S]*StartScript ShrineBoethiah/i },
  };
  for (const [k, w] of Object.entries(want)) {
    const info = infoOf(db, w.topic, m.INFO[k]!);
    assert.ok(info, `INFO ${m.INFO[k]} (${k}) is in "${w.topic}"`);
    assert.equal(info.actor, w.actor, `${k}: the speaker`);
    assert.match(info.result, w.result, `${k}: ${JSON.stringify(info.result)}`);
  }
  const pay = infoOf(db, 'sculptor', m.INFO.pay!)!;
  assert.ok(pay.conds.some((c) => c.name === 'gold_001' && c.cmp === '3' && c.value === 2000), 'the payment wants 2000 gold');
  assert.ok(pay.conds.some((c) => c.name === m.BOOK && c.cmp === '2' && c.value === 0), 'and the book');
  const greet = [...db.dials].find(([k, d]) => /^greeting \d$/.test(k) && d.infos.has(m.INFO.built!))?.[1].infos.get(m.INFO.built!);
  assert.ok(greet, `INFO ${m.INFO.built} is a greeting`);
  assert.equal(greet.actor, m.DUMA2);
  assert.match(greet.result, /Journal DA_Boethiah 61/i);
  assert.ok(greet.conds.some((c) => c.name === 'duma' && c.value === 10), 'his greeting wants his local duma 10');
  assert.match(code(scriptOn(db, m.DUMA2).text), /"Ex_DAE_Boethiah_fixed"->GetDisabled != 1 \)\s+set duma to 10/i, 'duma is 10 while the rebuilt shrine stands');
  const sb = code(String(db.scripts.get('shrineboethiah') ?? ''));
  assert.match(sb, /if \( dacurrentDay == Day \)\s+Return\s+endif\s+Set dacurrentDay to Day\s+Set daysPassed to \( daysPassed \+ 1 \)/i, 'one count per Day it sees');
  assert.match(sb, /GetPCCell "Caldera, Ghorak Manor" == 1 \)\s+return/i, 'not while in Ghorak Manor');
  assert.match(sb, /if \( dumaMove == 0 \)\s+"duma gro-lag"->Disable\s+"duma gro-lag2"->Enable/i, 'Duma moves on the first day away');
  assert.match(sb, /GetPCCell "Khartag Point" == 1 \)\s+Return/i, 'nothing while at Khartag Point');
  assert.match(sb, /if \( daysPassed > 20 \)\s+"terrain_rock_wg_UNIQUE"->Disable[\s\S]*?"Ex_DAE_Boethiah_fixed"->Enable\s+StopScript ShrineBoethiah/i, 'after 20 days the rebuilt shrine');
  assert.ok(m.DAYS > 21, 'the sleep covers the twenty days and the first');
  const fixed = placesOf(db, m.FIXED);
  assert.deepEqual(fixed.map((p) => p.cell), [m.POINT]);
  const ft = scriptOn(db, m.FIXED);
  assert.equal(ft.name, 'daedraboethiah2');
  assert.match(code(ft.text), /Player->AddItem "katana_goldbrand_unique" 1[\s\S]*?Journal "DA_Boethiah" 70/i, 'Goldbrand: 70');
  assert.equal(m.GOLDBRAND, 'katana_goldbrand_unique');
  assert.ok(dist(placesOf(db, m.DUMA2)[0]!.pos!, m.AT.point!) < 300, 'the point arrival is beside where Duma stands');
  assert.deepEqual(placesOf(db, m.DUMA).map((p) => p.cell), [m.MANOR.toLowerCase()]);
  assert.deepEqual(placesOf(db, m.BOOK).map((p) => p.cell), ["vivec, jobasha's rare books"], "the book's one copy is at Jobasha's");
  assert.ok(doors.some((d) => d.dest === m.MANOR.toLowerCase() && dist(d.arrive, m.AT.manor!) < 2), "the manor arrival is a load door's");
  assert.ok(doors.some((d) => d.cell === m.MANOR.toLowerCase() && d.dest === m.TOWN && dist(d.arrive, m.AT.town!) < 2), "the town arrival is the manor door's");
  for (const [cell, rec] of Object.entries(m.ANCHOR)) assert.ok(placesOf(db, rec).some((p) => p.cell === cell), `anchor ${rec} is placed in "${cell}"`);
  const p = plan('da_boethiah');
  assert.ok(p, 'the planner plans da_boethiah');
  const talk = Object.fromEntries(p.steps.filter((x) => x.act === 'talk').map((x) => [x.stage, x.expectInfo]));
  assert.equal(talk[40], m.INFO.commission);
  assert.equal(talk[60], m.INFO.pay);
  assert.equal(talk[61], m.INFO.built);
  assert.deepEqual(presetsOf(p), ['misc']);
});
