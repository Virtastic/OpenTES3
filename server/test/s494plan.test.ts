// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s494 ends the Morag Tong's line for two players by its two branches (A lets Eno Hlaalu
// retire, B slays him). Its clicks name INFO ids read from Morrowind.esm, and its findings rest on
// what enoHlaaluScript does; a wrong id or a misread script makes a harness run fail after an hour
// of baking. This pins, without a browser: the scenario's shape (a unique id, the JOURNEY.md row,
// the seams it logs), and on the retail masters (skipped without them) every expected INFO's
// speaker and result, the script's Disable and OnDeath rank-up, and that the matrix planner plays
// MT_Grandmaster with the same lines and the same rank seam.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's494-morag-tong-grandmaster.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const src = () => readFileSync(FILE, 'utf8');

test('s494: one scenario of that id, both branches, the rank seam logged, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s494-/.test(f)), ['s494-morag-tong-grandmaster.mjs']);
  const s = src();
  assert.match(s, /export const managedPeer = true/, 'Eno is the sim peer\'s');
  assert.match(s, /QUEST = 'mt_grandmaster'/);
  assert.match(s, /RANK = 9\b/, 'the faction: hook rank the line wants (PC rank 8)');
  assert.match(s, /seam\(ctx, c, `\$\{FACTION\} at rank \$\{RANK\} by the faction: hook/);
  assert.match(s, /\{ choice: 1, expectInfo: INFO\.retire \}/, 'A: retirement');
  assert.match(s, /\{ choice: 2, expectInfo: INFO\.slay \}/, 'B: the duel');
  assert.match(s, /killUntil\(ctx, b, ENO,/, 'B kills Eno with blows through the peer');
  assert.match(s, /reaches\(a, QUEST, 110,/);
  assert.match(s, /storedStage\(sb, QUEST\), 20/);
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  assert.match(journey, /^\| s494 \| s494-morag-tong-grandmaster\.mjs \|/m, 'JOURNEY.md has the s494 row');
});

type Info = { id: string; actor?: string; result: string; pcFaction?: string; conds: { name: string; value: number | null }[] };

test('s494 on the retail masters: the INFOs, enoHlaaluScript and the planner agree with the scenario', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => { dials: Map<string, { infos: Map<string, Info> }>; scripts: Map<string, string> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const { buildPlans } = await import('../tools/quest-plans.mjs' as string) as { buildPlans: (f: string[], o: object) => { plans: { id: string; steps: { stage: number; npc?: string; cell?: string; topic?: string; expectInfo?: string; choices?: { n: number; expectInfo: string }[]; seams?: { k: string; id?: string; rank?: number }[] }[] }[] } };
  const files = defaultContentList(MW!);
  const db = load(files);
  const ids = [...src().matchAll(/(offer|retire|slay): '(\d+)'/g)].map((m) => [m[1] ?? '', m[2] ?? ''] as const);
  assert.equal(ids.length, 3);
  const want: Record<string, RegExp[]> = {
    offer: [/Journal MT_Grandmaster 20/i, /Choice "Allow him to retire\." 1 "Slay him\." 2/i],
    retire: [/Journal MT_Grandmaster 110/i, /PCRaiseRank/i],
    slay: [/SetFight 100/i, /StartCombat Player/i],
  };
  for (const [k, id] of ids) {
    const info = db.dials.get('grandmaster')?.infos.get(id);
    assert.ok(info, `INFO ${id} (${k}) is in the topic "grandmaster"`);
    assert.equal(info.actor, 'eno hlaalu');
    for (const re of want[k]!) assert.match(info.result, re, `INFO ${id} (${k}): ${JSON.stringify(info.result)}`);
  }
  assert.equal(db.dials.get('grandmaster')!.infos.get(ids[0]![1])!.pcFaction, 'morag tong', 'the offer is for members only');
  const script = String(db.scripts.get('enohlaaluscript') ?? '');
  assert.match(script, /if \( GetJournalIndex MT_Grandmaster >= 110 \)\s+if \( GetDisabled == 0 \)\s+Disable/i, 'Eno disables himself at 110 on a cell change');
  assert.match(script, /Set test to GetPCRank "Morag Tong"\s+if \( test == 7 \)[\s\S]*if \( test == 8 \)\s+PCRaiseRank/i, 'his death raises a PC at rank 8');
  const plan = buildPlans(files, { quests: /^mt_grandmaster$/ }).plans.find((p) => p.id === 'mt_grandmaster');
  assert.ok(plan, 'the planner plans mt_grandmaster');
  const s20 = plan.steps.find((s) => s.stage === 20)!, s110 = plan.steps.find((s) => s.stage === 110)!;
  assert.equal(s20.expectInfo, ids[0]![1]);
  assert.equal(s20.cell, 'vivec, arena hidden area');
  assert.deepEqual(s20.seams?.filter((x) => x.k === 'faction'), [{ k: 'faction', id: 'morag tong', rank: 9 }], 'the same rank seam (PC rank 8 + 1)');
  assert.deepEqual(s110.choices?.map((c) => [c.n, c.expectInfo]), [[1, ids[1]![1]]]);
});
