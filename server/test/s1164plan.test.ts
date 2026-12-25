// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1164 plays the Ahemmusa side line "The White Guar" (MS_WhiteGuar) for two players.
// Pins, without a browser, the scenario's shape, and on the retail masters: Urshamusa Rapli's six
// lines (speaker, filters, results), the guar's and Ashamanu's scripts (the Enable at 20, the Disable
// at 70, the guar's 50 within 512, Ashamanu's 60/65 within 256), that Ashamanu alone carries the
// amulet (a quest item), that each spot the scenario snaps to is inside the radius that script
// reads and in the ref's cell, and the matrix planner's lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { filters, gridOf, infoOf, placesOf, plansOf, resultHas, retail, scriptOn, shape, skipRetail, skipUnless } from './tmaplan';

const FILE = 's1164-ashlander-white-guar.mjs';

test('s1164: one scenario of that id, both quests in full, the findings, documented in JOURNEY.md', { skip: skipUnless(FILE) }, () => {
  const s = shape(FILE);
  srcMatch(s, /QUEST = 'ms_whiteguar'/);
  srcMatch(s, /await quest\(ctx, a, f, null\)/); srcMatch(s, /await quest\(ctx, b, f, 'A'\)/);
  // OT3-1464: Ashamanu is a corpse by her record: found dead and looted, never killed or expected standing.
  srcMatch(s, /waitFor\(deadExpr\(ASHAMANU\)/);
  srcMatch(s, /takeFrom\(ctx, c, ASHAMANU, AMULET\)/);
  srcNoMatch(s, /killUntil\(ctx, c, ASHAMANU,/);
  srcNoMatch(s, /waitFor\(standingExpr\(ASHAMANU\)/);
  srcMatch(s, /f\.add\(`\$\{GUAR\} is not standing on/);
});

test('s1164 on the retail masters: the lines, the scripts, the amulet, the spots and the planner agree', { skip: skipRetail(FILE) }, async () => {
  const { db, files } = await retail();
  const m = await import('../../wasm-build/mp-scenarios/s1164-ashlander-white-guar.mjs' as string) as {
    INFO: Record<string, string>; URSHAMUSA: string; GUAR: string; ASHAMANU: string; AMULET: string; SHIELD: string;
    SPOTS: Record<string, { x: number; y: number; z: number; cell: string }>;
  };
  const U = m.URSHAMUSA;
  const greet = infoOf(db, 'greeting 5', m.INFO.greet!, U);
  filters(greet, 'ms_whiteguar', 10); resultHas(greet, /Journal "MS_WhiteGuar" 10/i);
  const dreams = infoOf(db, 'dreams and visions', m.INFO.dreams!, U);
  filters(dreams, 'ms_whiteguar', 20); resultHas(dreams, /Journal "MS_WhiteGuar" 20/i, /Choice "[^"]+" 1/i);
  const accept = infoOf(db, 'dreams and visions', m.INFO.accept!, U);
  filters(accept, '', 1); resultHas(accept, /Journal "MS_WhiteGuar" 30/i, /AddTopic "White Guar"/i);
  for (const [k, stage] of [['guar65', 65], ['guar60', 60]] as const) {
    const i = infoOf(db, 'white guar', m.INFO[k]!, U);
    filters(i, 'ms_whiteguar', stage); filters(i, m.AMULET);
    resultHas(i, /"Ashamanu"->Disable/i, /"Guar_White_UNIQUE"->Disable/i, /Journal "MS_WhiteGuar" 70/i);
  }
  const amulet = infoOf(db, 'amulet of ashamanu', m.INFO.amulet!, U);
  resultHas(amulet, /Journal "MS_WhiteGuar" 80/i, /Player->RemoveItem "amulet of ashamanu \(unique\)" 1/i, /Player->AddItem "shield of the undaunted" 1/i);
  // The scripts.
  const guar = scriptOn(db, m.GUAR), her = scriptOn(db, m.ASHAMANU);
  for (const s of [guar, her]) {
    assert.ok(/GetJournalIndex "MS_WhiteGuar" >= 70 \)\s+Disable/i.test(s), 'it Disables itself at 70');
    assert.ok(/GetJournalIndex MS_WhiteGuar >= 20 \)\s+Enable/i.test(s), 'it Enables itself at 20');
  }
  assert.ok(/GetDistance Player <= 512[\s\S]*AiEscort Player[\s\S]*Journal "MS_WhiteGuar" 50/i.test(guar), 'the guar escorts and writes 50 within 512');
  assert.ok(/GetDistance Player <= 256[\s\S]*Journal "MS_WhiteGuar" 60[\s\S]*GetDistance Player <= 256[\s\S]*Journal "MS_WhiteGuar" 65/i.test(her), 'Ashamanu writes 60/65 within 256');
  // The amulet: a quest item, Ashamanu its only carrier.
  const { newState, collect, finish } = await import('../tools/quest-items.mjs' as string) as { newState: () => unknown; collect: (s: unknown, r: unknown) => void; finish: (s: unknown) => { questItems: string[]; questCarriers: Record<string, string[]> } };
  const { readRecords } = await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<unknown> };
  const st = newState();
  for (const f of files) for (const r of readRecords(f)) collect(st, r);
  const qi = finish(st);
  assert.ok(qi.questItems.includes(m.AMULET));
  assert.deepEqual(Object.entries(qi.questCarriers).filter(([, h]) => h.includes(m.AMULET)).map(([w]) => w), [m.ASHAMANU]);
  // OT3-1464: Ashamanu is a born corpse: her NPC_ record carries full stats (NPDT 52 bytes, not
  // autocalculated) with health 0, so every engine loads her dead (Npc::ensureCustomData); journal
  // 60/65 call her "the corpse of a woman". The scenario must find a corpse, not a standing actor.
  const { readRecords: rr, zstr: zs, sub: sb } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (f: string) => Iterable<{ type: string }>; zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined };
  let npdt: Buffer | undefined;
  for (const f of files) for (const r of rr(f)) if (r.type === 'NPC_' && zs(sb(r, 'NAME')).toLowerCase() === m.ASHAMANU) npdt = sb(r, 'NPDT');
  assert.ok(npdt && npdt.length === 52, 'Ashamanu has full (non-autocalc) stats');
  assert.equal(npdt.readUInt16LE(38), 0, "Ashamanu's record health is 0: a corpse from the start");
  // The spots: in the ref's cell, inside the radius its script reads.
  for (const [key, rec, radius] of [['camp', U, 400], ['guar', m.GUAR, 512], ['her', m.ASHAMANU, 256]] as const) {
    const s = m.SPOTS[key]!;
    const p = placesOf(db, rec);
    assert.equal(p.length, 1, `${rec} is placed once`);
    const pos = p[0]!.pos!;
    assert.equal(gridOf(s.x, s.y), s.cell, `${key}: the spot is in ${s.cell}`);
    assert.equal(p[0]!.cell, s.cell, `${rec} is placed in ${s.cell}`);
    const d = Math.hypot(s.x - pos[0]!, s.y - pos[1]!);
    assert.ok(d < radius, `${key}: ${Math.round(d)} u from ${rec}, not within ${radius}`);
  }
  // The planner.
  const plan = (await plansOf(/^ms_whiteguar$/)).find((p) => p.id === 'ms_whiteguar')!;
  const at = (n: number) => plan.steps.find((x) => x.stage === n)?.expectInfo;
  assert.equal(at(10), m.INFO.greet); assert.equal(at(20), m.INFO.dreams);
  // ashamanuScript writes 60 with the guar beside her, else 65, both only at 50 or less: nobody ever reads both. The guar leads
  // the way there, so the plan has 60, and Urshamusa's line of 60; her line of 65 counts too, and the scenario takes either.
  assert.deepEqual(plan.steps.map((x) => x.stage), [10, 20, 30, 50, 60, 70, 80]);
  assert.equal(at(70), m.INFO.guar60); assert.equal(at(80), m.INFO.amulet);
  assert.ok(plan.steps.find((x) => x.stage === 70)!.sameInfo?.includes(m.INFO.guar65!));
});
