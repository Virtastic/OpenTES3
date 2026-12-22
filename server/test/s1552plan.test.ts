// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (findings 085, 095, 111): s1552 plays party credit in a party of two: a credited EB_Express 20 carries
// Llaalam's letter and topic to the friend, and Almalexia's send (TR_SothaSil 20, a journey stage) is left to the
// friend, who then takes it themselves. This pins, without a browser, the scenario's shape and, on the retail
// masters (skipped without them), every INFO it quotes, the line Almalexia says at 10, where she stands, and the
// scanner's tables the run leans on (20 is a journey stage; EB_Express 20's topic and item).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MW, checkBeside, checkLines, checkShape, choiceCond, engineOrder, hasMaster, journalCond, skipRetail, skipShape, source, type Line } from './fullgameplan';

const ID = 's1552', FILE = 's1552-party-credit-journey-and-delivery.mjs';
const skipTrib = () => skipRetail(FILE) || (hasMaster('Tribunal.esm') ? false : 'no retail Tribunal.esm under play/mwdata');

test('s1552: one scenario, party before the credit, B checked at 10 after A\'s send, documented in JOURNEY.md', { skip: skipShape(FILE) }, () => {
  const s = checkShape(ID, FILE);
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /export const serverEnv = scriptClassesEnv/, "the scanner's tables: journey, topics and items come from them");
  const order = ['social:PartyAccept', 'expectInfo: INFO.accept', "reaches(b, EB, 20", "'quest.party_credit_journey'", "stageNow(b, TR)) !== 10", "reaches(b, TR, 20", 'stored(ctx, MARKS.b)'].map((k) => s.indexOf(k));
  assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1]!)), `the beats run in order: ${order.join(', ')}`);
  // almaScript disables Almalexia while TR_MazedBand < 90: the seam must come before the move into the chapel
  // (f694ab05: the peer disabled her as the chapel loaded and "sees almalexia" timed out both tries).
  const mazed = s.indexOf('stageByHook(ctx, c, MAZED, 90'), move = s.indexOf('Player->PositionCell');
  assert.ok(mazed > 0 && mazed < move, `TR_MazedBand 90 is seamed before the move (${mazed} < ${move})`);
  srcMatch(s, /MAZED = 'tr_mazedband'/);
  // and the stage alone does not show her: almaScript never Enables, Gavas's info does (a per-character
  // fact), so the run enables her after the move and before it waits to see her (hotfix 10 proof, 120 s).
  const en = s.indexOf('setenabled:${ALMA}:1'), sees = s.indexOf('sees ${ALMA}');
  assert.ok(en > move && en < sees, `setenabled: Almalexia after the move, before the wait (${move} < ${en} < ${sees})`);
  // An AddTopic unlock never shows in journal(player).topics (s75): the topic check reads topicsApplied too.
  srcMatch(s, /topicsApplied/, 'the credited topic is read from topicsApplied, not only the journal topic list');
  srcNoMatch(s, /quest:tr_sothasil:20|stageByHook\([^)]*TR, 20/i, 'B\'s 20 must come from B\'s own conversation');
});

const LINES: Record<string, Line> = {
  '29246122175967962': { topic: 'running an errand', actor: 'llaalam dredil', result: [/Journal "EB_Express" 10/i], cond: journalCond('eb_express', 0, 0), why: 'the errand offered: 10' },
  '274292533383316844': { topic: 'running an errand', actor: 'llaalam dredil', result: [/Journal "EB_Express" 20/i, /AddItem "bk_letterfromllaalam" 1/i, /AddTopic "delivery for Llaalam Dredil"/i], cond: choiceCond(1), why: 'choice 1: 20, the letter, the topic' },
  '165579374197431762': { topic: 'must be stopped', actor: 'almalexia', result: [/Choice "I am prepared to go\." 1/i], cond: journalCond('tr_sothasil', 0, 10), why: 'at == 10: the send offered' },
  '5011294721301725275': { topic: 'must be stopped', actor: 'almalexia', result: [/Journal TR_SothaSil 20/i, /StartScript SothaSilTeleport/i], cond: choiceCond(1), why: 'choice 1: 20 and the trip' },
};

test('s1552 on the retail masters: every INFO it quotes is the line its comment names', { skip: skipTrib() }, async () => {
  await checkLines(source(FILE), LINES);
});

test("s1552 on the retail masters: Almalexia's lines at 10 come in the order the run expects; she stands by the chapel spot", { skip: skipTrib() }, async () => {
  const order = (await engineOrder('must be stopped')).filter((i) => i.actor === 'almalexia').map((i) => i.id);
  // The choice answer first (filtered on the choice), then the == 10 offer, then the < 10 request (writes 10).
  assert.ok(order.indexOf('5011294721301725275') < order.indexOf('165579374197431762'), order.join(','));
  assert.ok(order.indexOf('165579374197431762') < order.indexOf('320352193233691170'), order.join(','));
  const s = source(FILE);
  const m = s.match(/CHAPEL = \{ cell: '([^']+)', x: (-?\d+), y: (-?\d+)/)!;
  await checkBeside([{ npc: 'almalexia', cell: m[1]!, x: Number(m[2]), y: Number(m[3]) }], 200);
});

test("s1552 on the retail masters: almaScript keeps Almalexia disabled below TR_MazedBand 90 (the seam the run needs)", { skip: skipTrib() }, () => {
  const esm = readFileSync(join(MW!, 'Tribunal.esm')).toString('latin1');
  const at = esm.search(/Begin almaScript/i);
  assert.ok(at > 0, 'almaScript in Tribunal.esm');
  srcMatch(esm.slice(at, at + 400), /GetJournalIndex TR_MazedBand < 90 \)\s*Disable/i);
});

test('s1552 on the retail masters: TR_SothaSil 20 is a journey stage; EB_Express 20 carries its topic and letter', { skip: skipTrib() }, () => {
  const out = mkdtempSync(join(tmpdir(), 's1552-'));
  try {
    const r = spawnSync(process.execPath, [join(process.cwd(), 'tools', 'scan-quests.mjs'), '--out-dir', out, '--data-dir', MW!], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr.slice(-2000));
    const q = JSON.parse(readFileSync(join(out, 'phase-quests.json'), 'utf8')) as Record<string, Record<string, unknown>>;
    assert.ok((q.tr_sothasil!.journey as number[]).includes(20), 'TR_SothaSil 20 is a journey stage');
    assert.ok(!((q.eb_express!.journey as number[] | undefined) ?? []).includes(20));
    // Its own topic, and since finding 470 those the line's text links and the one it was asked under.
    assert.deepEqual((q.eb_express!.topics as Record<string, string[]>)['20'], ['delivery for llaalam dredil', 'east empire company', 'lette', 'running an errand']);
    srcMatch(JSON.stringify((q.eb_express!.items as Record<string, unknown>)?.['20']), /bk_letterfromllaalam/i);
  } finally { rmSync(out, { recursive: true, force: true }); }
});
