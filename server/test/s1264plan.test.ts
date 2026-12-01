// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1264 plays Sheogorath's shrine quest (DA_Sheogorath) for two players by its two roads
// (A by Andre Maul, B straight to Big Head, whose greeting at exactly 10 is another INFO), each with
// its own Fork of Horripilation. It rests on DaedraSheogorath, da_forkScript (60 wielding the fork,
// 55 without), five INFOs and the fork's one placement. This pins, without a browser: the
// scenario's shape and its JOURNEY.md row, and on the retail masters (skipped without them) the
// statue's script, the INFOs' speakers, filters and results, the fork's place and script, the
// netch, the arrivals, the anchors, and that the quest matrix plans DA_Sheogorath with the same
// lines in its misc slice (the `fullgame` preset).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arrivalsInto, code, dist, infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const FILE = scenarioFile('s1264');
const skip = skipWithout(FILE);
type Pt = { x: number; y: number; z: number };

test('s1264: one scenario of that id, both roads, each its own fork, documented in JOURNEY.md', { skip }, () => {
  const s = readFileSync(FILE!, 'utf8');
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /QUEST = 'da_sheogorath'/);
  assert.match(s, /converse\(ctx, a, 'andre maul', \[\{ topic: 'mad hermit', expectInfo: INFO\.hermit \}\]\)/);
  assert.match(s, /converse\(ctx, a, 'big head', \[\{ topic: 'giant bull netch', expectInfo: INFO\.netch \}, \{ topic: 'fork of horripilation', expectInfo: INFO\.fork \}\]\)/);
  assert.match(s, /converse\(ctx, b, 'big head', \[\{ topic: 'fork of horripilation', expectInfo: INFO\.fork \}\]\)/);
  assert.match(s, /c\.cmd\(`takeref:\$\{FORK\}`\)[\s\S]*c\.cmd\(`use:\$\{FORK\}`\)/, 'the fork taken and wielded');
  assert.match(s, /killNetch\(ctx, f, a\)[\s\S]*killNetch\(ctx, f, b\)/);
  assert.match(s, /closeOut\(ctx, f, a, b, 'dsh', boot, \{ quest: QUEST, stage: 70, artifact: SPEAR, gone: FORK \}\)/);
  assert.match(journeyText(), journeyRow('s1264'), 'JOURNEY.md has the s1264 row');
});

test('s1264 on the retail masters: the statue, the INFOs, the fork, the netch, the arrivals and the planner agree with the scenario', { skip: retailSkip(FILE) }, async () => {
  const { db, doors, plan, presetsOf } = await retail();
  const m = await scenarioExports(FILE!) as { STATUE: string; NETCH: string; FORK: string; SPEAR: string; SHRINE: string; TOWER: string; SHACK: string; SHORE: string; INFO: Record<string, string>; AT: Record<string, Pt>; ANCHOR: Record<string, string> };
  assert.deepEqual(placesOf(db, m.STATUE).map((p) => p.cell), [m.SHRINE.toLowerCase()], 'one statue, in the shrine');
  const s = scriptOn(db, m.STATUE);
  assert.equal(s.name, 'daedrasheogorath');
  const t = code(s.text);
  assert.match(t, /Journal "DA_Sheogorath", 10\s+AddTopic "Fork of Horripilation"\s+AddTopic "giant bull netch"\s+AddTopic "mad hermit"\s+"Netch_Giant_UNIQUE"->enable/i, 'the charge: 10, the topics, the netch');
  assert.match(t, /GetJournalIndex "DA_Sheogorath" == 60 \)\s+if \( Player->GetItemCount "fork_horripilation_unique" > 0 \)[\s\S]*?player->RemoveItem "fork_horripilation_unique" 1\s+player->AddItem "spear_mercy_unique" 1[\s\S]*?Journal "DA_Sheogorath" 70/i, 'the Spear for the fork: 70');
  assert.equal(m.SPEAR, 'spear_mercy_unique');
  const want: Record<string, { topic: string; actor?: string; cell?: string; stage: number; journal?: [string, number] }> = {
    hermit: { topic: 'mad hermit', cell: 'dagon fel', stage: 20 },
    greetAt10: { topic: 'greeting 1', actor: 'big head', stage: 30, journal: ['0', 10] },
    greetPast10: { topic: 'greeting 1', actor: 'big head', stage: 30, journal: ['2', 10] },
    netch: { topic: 'giant bull netch', actor: 'big head', stage: 40 },
    fork: { topic: 'fork of horripilation', actor: 'big head', stage: 50, journal: ['3', 30] },
  };
  for (const [k, w] of Object.entries(want)) {
    const topic = w.topic.startsWith('greeting') ? [...db.dials.keys()].find((d) => /^greeting \d$/.test(d) && db.dials.get(d)!.infos.has(m.INFO[k]!)) : w.topic;
    assert.ok(topic, `INFO ${m.INFO[k]} (${k}) is in a greeting`);
    const info = infoOf(db, topic, m.INFO[k]!);
    assert.ok(info, `INFO ${m.INFO[k]} (${k}) is in "${topic}"`);
    assert.equal(info.actor, w.actor, `${k}: the speaker`);
    assert.equal(info.cell, w.cell, `${k}: the cell filter`);
    assert.match(info.result, new RegExp(`Journal "DA_Sheogorath" ${w.stage}`, 'i'), `${k}: ${JSON.stringify(info.result)}`);
    if (w.journal) assert.ok(info.conds.some((c) => c.name === 'da_sheogorath' && c.cmp === w.journal![0] && c.value === w.journal![1]), `${k}: the journal filter ${JSON.stringify(info.conds)}`);
  }
  assert.equal(scriptOn(db, 'andre maul').name, '', 'Andre Maul has no NoLore local');
  assert.deepEqual(placesOf(db, 'andre maul').map((p) => p.cell), [m.TOWER.toLowerCase()]);
  assert.deepEqual(placesOf(db, 'big head').map((p) => p.cell), [m.SHACK.toLowerCase()]);
  assert.deepEqual(placesOf(db, m.FORK).map((p) => p.cell), [m.SHACK.toLowerCase()], 'one fork, in the shack');
  const fs = scriptOn(db, m.FORK);
  assert.equal(fs.name, 'da_forkscript');
  assert.match(code(fs.text), /"netch_giant_unique"->OnDeath == 1 \)\s+If \( OnPCEquip == 1 \)\s+Journal "DA_Sheogorath" 60\s+elseif \( OnPCEquip != 1 \)\s+Journal "DA_Sheogorath" 55/i, 'wielded: 60, else 55');
  const netch = placesOf(db, m.NETCH);
  assert.deepEqual(netch.map((p) => p.cell), [m.SHORE]);
  assert.ok(dist(netch[0]!.pos!, m.AT.shore!) < 800, 'the shore arrival is below the netch');
  for (const [k, cell] of [['shrine', m.SHRINE], ['tower', m.TOWER], ['shack', m.SHACK]] as const) {
    assert.ok(arrivalsInto(doors, cell).some((p) => dist(p, m.AT[k]!) < 2), `the ${k} arrival is a load door's`);
  }
  for (const [cell, rec] of Object.entries(m.ANCHOR)) assert.equal(placesOf(db, rec).filter((p) => p.cell === cell).length, 1, `anchor ${rec} is placed once in "${cell}"`);
  const p = plan('da_sheogorath');
  assert.ok(p, 'the planner plans da_sheogorath');
  const talk = Object.fromEntries(p.steps.filter((x) => x.act === 'talk').map((x) => [x.stage, x.expectInfo]));
  assert.deepEqual(talk, { 20: m.INFO.hermit, 30: m.INFO.greetPast10, 40: m.INFO.netch, 50: m.INFO.fork }, 'the planner plays the same lines (A\'s road)');
  assert.deepEqual(presetsOf(p), ['misc']);
});
