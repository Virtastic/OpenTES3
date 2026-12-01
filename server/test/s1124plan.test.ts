// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1124 plays Aengoth's raid on the Ald-ruhn Mages Guild (TG_LootAldruhnMG) for a Thief
// and a Mage: the job's StartScript disables nine Mages, its AddItem fills a chest in their hall,
// and the hand-in enables them again. This pins, without a browser: the scenario's shape (a unique
// id, the JOURNEY.md row, the logged seams, the beats in order), and on the retail masters (skipped
// without them) each INFO's speaker, filter and result; by the engine's INFO order that a Thief
// hears the job, then the hand-in menu with the tanto, then the guard menu and the pay; that a
// rank-1 Mage hears Edwinna's Nchuleft menu and its choice-1 job; the two global scripts' nine ids
// (TG_LootMG disables exactly the scenario's NINE, TG_LootMG2 enables them); manisVirmScript's
// journal gate; the nine, the guard and the locked chest placed in the Mages' hall; the arrival
// spots and via refs; and the matrix planner's steps for both quests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { infoOrder, type Ask } from './infoorder';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1124-thieves-raid-mages-guild.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const src = () => readFileSync(FILE, 'utf8');
type Hall = { name: string; at: number[]; via: string };
const scenario = async () => await import(pathToFileURL(FILE).href) as {
  QUEST: string; MG_JOB: string; AENGOTH: string; EDWINNA: string; MANIS: string; TANTO: string; CHEST: string; NINE: string[]; MG_GOLD: number;
  INFO: Record<'take' | 'hand' | 'guard' | 'paid' | 'mgMenu' | 'mgTake', string>; HALL: Record<'rat' | 'mages', Hall>; AT_CHEST: number[] };

test('s1124: one scenario of that id, the beats in order, the seams logged, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1124-/.test(f)), ['s1124-thieves-raid-mages-guild.mjs']);
  const s = src();
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /seam\(ctx, c, `\$\{faction\} rank 1 by the faction: hook/);
  assert.match(s, /seam\(ctx, c, `\$\{CHEST\}'s lock opened by Unlock/);
  assert.match(s, /seam\(ctx, c, `from "\$\{from\.name\}" to "\$\{to\.name\}"/);
  const order = ['expectInfo: INFO.take', 'goneForB.push', 'expectInfo: INFO.mgTake', 'takeFromChest(ctx, a)', 'takeFromChest(ctx, b)', 'expectInfo: INFO.paid', 'stillGone.push'].map((k) => s.indexOf(k));
  assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1]!)), `the beats run in order: ${order.join(', ')}`);
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  assert.match(journey, /^\| s1124 \| s1124-thieves-raid-mages-guild\.mjs \|/m, 'JOURNEY.md has the s1124 row');
});

test('s1124 on the retail masters: the lines, the scripts, the hall and the planner agree with the scenario', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { db, qp, files, first, info } = await infoOrder(MW!);
  const S = await scenario();
  const T = "anareren's devil tanto";
  const take = info(T, S.INFO.take)!, paid = info(T, S.INFO.paid)!;
  assert.equal(take.actor, S.AENGOTH);
  assert.match(take.result, /Journal TG_LootAldruhnMG 10\b/i);
  assert.match(take.result, /StartScript TG_LootMG\b/i);
  assert.match(take.result, new RegExp(`"${S.CHEST}"->AddItem "${S.TANTO}" 1`, 'i'), 'the job fills the chest');
  assert.match(paid.result, /Journal TG_LootAldruhnMG 100/i);
  assert.match(paid.result, new RegExp(`RemoveItem ${S.TANTO} 1`, 'i'));
  assert.match(paid.result, /StartScript TG_LootMG2/i);
  const thief = (o: Partial<Ask> = {}): Ask => ({ npc: S.AENGOTH, cell: S.HALL.rat.name.toLowerCase(), member: { 'thieves guild': 0 }, ...o });
  assert.equal(first(T, thief())?.id, S.INFO.take, 'a rank-1 Thief hears the job');
  const holding = { journal: { tg_lootaldruhnmg: 10 }, items: { [S.TANTO]: 1 } };
  assert.equal(first(T, thief(holding))?.id, S.INFO.hand, 'with the tanto the hand-in menu');
  assert.equal(first(T, thief({ ...holding, choice: 3 }))?.id, S.INFO.guard, 'choice 3: the Yes/No menu');
  assert.equal(first(T, thief({ ...holding, choice: 1 }))?.id, S.INFO.paid, 'choice 1: the pay');
  assert.notEqual(first(T, thief({ journal: { tg_lootaldruhnmg: 10 } }))?.id, S.INFO.hand, 'no hand-in without the tanto');
  const N = 'chronicles of nchuleft';
  const mage = (o: Partial<Ask> = {}): Ask => ({ npc: S.EDWINNA, cell: S.HALL.mages.name.toLowerCase(), member: { 'mages guild': 0 }, disposition: 40, ...o });
  assert.equal(first(N, mage())?.id, S.INFO.mgMenu, 'a rank-1 Mage hears Edwinna\'s menu');
  assert.equal(first(N, mage({ choice: 1 }))?.id, S.INFO.mgTake, 'choice 1: the job');
  assert.match(info(N, S.INFO.mgTake)!.result, new RegExp(`AddItem Gold_001 ${S.MG_GOLD}[\\s\\S]*Journal MG_NchuleftBook 10\\b`, 'i'));

  // The scripts: TG_LootMG disables exactly the nine, TG_LootMG2 enables them; Manis's gate.
  const ids = (text: string, verb: string) => [...text.matchAll(new RegExp(`"([^"]+)"->${verb}`, 'gi'))].map((m) => m[1]!.toLowerCase()).sort();
  assert.deepEqual(ids(db.scripts.get('tg_lootmg')!, 'Disable'), [...S.NINE].sort(), 'TG_LootMG disables the NINE');
  assert.deepEqual(ids(db.scripts.get('tg_lootmg2')!, 'Enable'), [...S.NINE].sort(), 'TG_LootMG2 enables them again');
  const manis = db.scripts.get('manisvirmscript')!.replace(/;.*$/gm, '');
  assert.deepEqual(db.attached.get('manisvirmscript'), [S.MANIS]);
  assert.match(manis, /GetJournalIndex TG_LootAldruhnMG/i);
  assert.match(manis, /if \( test == 0 \)[\s\S]*?Disable[\s\S]*?if \( test >= 100 \)[\s\S]*?Disable[\s\S]*?Enable\s+ForceGreeting/i, 'Manis is up only between 0 and 100');

  // The hall: the nine, Manis and the chest are placed there; the chest beside AT_CHEST.
  const mages = S.HALL.mages.name.toLowerCase();
  for (const rec of [...S.NINE, S.MANIS, S.CHEST]) {
    const refs = (db.refsById.get(rec) ?? []).map((r) => db.placed.get(r.refKey)!);
    assert.equal(refs.length, 1, `one ${rec}`);
    assert.equal(refs[0]!.cell, mages, `${rec} is in the Mages' hall`);
  }
  const chest = db.placed.get(db.refsById.get(S.CHEST)![0]!.refKey)!;
  assert.ok(Math.hypot(chest.pos[0]! - S.AT_CHEST[0]!, chest.pos[1]! - S.AT_CHEST[1]!) < 150, 'A stands beside the chest');
  const edw = db.placed.get(db.refsById.get(S.EDWINNA)![0]!.refKey)!;
  assert.ok(Math.hypot(edw.pos[0]! - S.HALL.mages.at[0]!, edw.pos[1]! - S.HALL.mages.at[1]!) < 150, 'the arrival spot is beside Edwinna');
  const aen = db.placed.get(db.refsById.get(S.AENGOTH)![0]!.refKey)!;
  assert.equal(aen.cell, S.HALL.rat.name.toLowerCase());
  assert.ok(Math.hypot(aen.pos[0]! - S.HALL.rat.at[0]!, aen.pos[1]! - S.HALL.rat.at[1]!) < 150, 'the arrival spot is beside Aengoth');
  for (const h of Object.values(S.HALL)) assert.ok((db.refsById.get(h.via) ?? []).some((r) => r.cell === h.name.toLowerCase()), `${h.via} has a ref in "${h.name}"`);

  // The phase tables the image builds (scan-quests.mjs phase-refs.json) hold the nine, the guard
  // and the chest as per-character refs of the raid: what lets the server keep them the thief's.
  const { scan } = await import(pathToFileURL(join(process.cwd(), 'tools', 'scan-quests.mjs')).href) as { scan: (f: string[]) => { refs: Record<string, Record<string, { id: string; ops: string[]; stages: string[] }>> } };
  const phase = Object.values(scan(files).refs[mages] ?? {});
  for (const rec of [...S.NINE, S.CHEST]) {
    const r = phase.find((x) => x.id === rec);
    assert.ok(r && r.stages.includes('tg_lootaldruhnmg:10'), `phase-refs.json keys ${rec} on the raid (${JSON.stringify(r)})`);
  }
  assert.ok(phase.some((x) => x.id === S.MANIS && x.ops.includes('enable')), 'phase-refs.json lists the guard\'s enable');

  // The matrix's plans play the same lines.
  const plans = qp.buildPlans(files, { quests: /^(tg_lootaldruhnmg|mg_nchuleftbook)$/ }).plans;
  const step = (q: string, st: number) => plans.find((p) => p.id === q)?.steps.find((x) => x.stage === st);
  assert.equal(step(S.QUEST, 10)?.expectInfo, S.INFO.take);
  assert.equal(step(S.QUEST, 100)?.expectInfo, S.INFO.hand);
  assert.deepEqual(step(S.QUEST, 100)?.choices?.map((c) => [c.n, c.expectInfo]), [[3, S.INFO.guard], [1, S.INFO.paid]]);
  assert.equal(step(S.MG_JOB, 10)?.expectInfo, S.INFO.mgMenu);
  assert.deepEqual(step(S.MG_JOB, 10)?.choices?.map((c) => [c.n, c.expectInfo]), [[1, S.INFO.mgTake]]);
});
