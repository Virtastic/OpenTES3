// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1120 plays the Fighters' contract on the three Thieves Guild bosses (FG_KillBosses)
// for two players: A kills them, B (a Thief and a Fighter) must keep Habasi's work and must never
// be paid for A's kills. This pins, without a browser: the scenario's shape (a unique id, the
// JOURNEY.md row, the logged seams, B asking Sjoring only after A's pay), and on the retail masters
// (skipped without them) each INFO's speaker, filter and result; by the engine's INFO order that a
// Fighter with no kills hears the JOB, A after its three kills hears the PAY, and a Fighter whose
// world had the three dead without the job would hear the UNASKED PAY (the leak the scenario
// watches for); that Habasi gives a rank-1 Thief the diamond job; each boss's one placement, ref
// and hall, the arrival spots and the via refs; and the matrix planner's steps for the contract.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { infoOrder, type Ask } from './infoorder';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1120-fighters-kill-thieves-bosses.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const src = () => readFileSync(FILE, 'utf8');
type Hall = { name: string; at: number[]; via: string };
const scenario = async () => await import(pathToFileURL(FILE).href) as {
  SJORING: string; QUEST: string; TG_JOB: string; FG_RANK: number; TG_RANK: number; BOUNTY: number;
  INFO: Record<'job' | 'pay' | 'payUnasked' | 'diamond', string>; HALL: Record<string, Hall>; BOSSES: { npc: string; hall: string; ref: string }[] };

test('s1120: one scenario of that id, A the killer, B asking only after A\'s pay, the seams logged, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1120-/.test(f)), ['s1120-fighters-kill-thieves-bosses.mjs']);
  const s = src();
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /seam\(ctx, a, `fighters guild rank \$\{FG_RANK\} by the faction: hook/);
  assert.match(s, /seam\(ctx, b, `fighters guild rank \$\{FG_RANK\} and thieves guild rank \$\{TG_RANK\}/);
  assert.match(s, /seam\(ctx, c, `from "\$\{from\.name\}" to "\$\{to\.name\}" by PositionCell/);
  const pay = s.indexOf('// --- 4. A\'s pay'), askB = s.indexOf("converse(ctx, b, SJORING");
  assert.ok(pay > 0 && askB > pay, 'B asks Sjoring after A was paid');
  assert.match(s, /hb\.includes\(INFO\.payUnasked\) \|\| hb\.includes\(INFO\.pay\)/, 'a pay to B is a finding');
  // Habasi is killed with B in her hall, and B takes her job after.
  const killH = s.indexOf('killBoss(ctx, f, a, BOSSES[0])'), jobB = s.indexOf("converse(ctx, b, 'habasi'");
  assert.ok(killH > 0 && jobB > killH, 'B takes Habasi\'s job after A killed her');
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  assert.match(journey, /^\| s1120 \| s1120-fighters-kill-thieves-bosses\.mjs \|/m, 'JOURNEY.md has the s1120 row');
});

test('s1120 on the retail masters: the lines, the engine\'s order, the bosses and the planner agree with the scenario', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { db, qp, files, first, info } = await infoOrder(MW!);
  const S = await scenario();
  const topic = 'thieves guild bosses';
  const job = info(topic, S.INFO.job)!, pay = info(topic, S.INFO.pay)!, unasked = info(topic, S.INFO.payUnasked)!;
  for (const [k, i] of [['job', job], ['pay', pay], ['payUnasked', unasked]] as const) {
    assert.ok(i, `INFO ${S.INFO[k]} (${k}) is in "${topic}"`);
    assert.equal(i.actor, S.SJORING, `${k} is Sjoring's`);
    assert.equal(i.pcFaction, 'fighters guild', `${k} is for a Fighter`);
  }
  assert.match(job.result, new RegExp(`AddItem Gold_001 ${S.BOUNTY}`, 'i'));
  assert.match(job.result, /Journal FG_KillBosses 10\b/i);
  for (const i of [pay, unasked]) {
    assert.match(i.result, /PCRaiseRank/i);
    assert.match(i.result, /Journal FG_KillBosses 100/i);
    for (const b of S.BOSSES) assert.ok(i.conds.some((c) => c.type === '6' && c.name === b.npc && c.value === 1), `${i.id} wants ${b.npc} dead`);
  }
  // The engine's order, for a Fighter at the contract's rank index (FG_RANK - 1), warm enough.
  const fighter = (o: Partial<Ask> = {}): Ask => ({ npc: S.SJORING, cell: S.HALL.vivecFG!.name.toLowerCase(), member: { 'fighters guild': S.FG_RANK - 1, 'thieves guild': S.TG_RANK - 1 }, disposition: 40, ...o });
  const allDead = Object.fromEntries(S.BOSSES.map((b) => [b.npc, 1]));
  assert.equal(first(topic, fighter())?.id, S.INFO.job, 'a Fighter with no kills and no contract hears the job');
  assert.equal(first(topic, fighter({ journal: { fg_killbosses: 10 }, dead: allDead }))?.id, S.INFO.pay, 'A, contract at 10 and the three dead, hears the pay');
  assert.equal(first(topic, fighter({ dead: allDead }))?.id, S.INFO.payUnasked, 'a Fighter whose world has the three dead WITHOUT the contract would be paid: the leak the scenario watches');
  assert.equal(first(topic, fighter({ journal: { fg_killbosses: 10 }, dead: { habasi: 1 } }))?.id === S.INFO.pay, false, 'one boss is not the pay');
  assert.notEqual(first(topic, fighter({ member: { 'fighters guild': S.FG_RANK - 2 } }))?.id, S.INFO.job, 'the job wants the rank the scenario seams');
  // Habasi's diamond job for a rank-1 Thief (s481's line).
  const southWall = S.HALL.southWall!.name.toLowerCase();
  const thief: Ask = { npc: 'habasi', cell: southWall, member: { 'thieves guild': S.TG_RANK - 1, 'fighters guild': S.FG_RANK - 1 } };
  assert.equal(first('diamond', thief)?.id, S.INFO.diamond, 'Habasi answers a rank-1 Thief\'s "diamond" with the job');
  assert.match(info('diamond', S.INFO.diamond)!.result, /Journal TG_Diamonds 10\b/i);
  // The bosses and the halls.
  for (const b of S.BOSSES) {
    const refs = (db.refsById.get(b.npc) ?? []).map((r) => ({ ...r, ...db.placed.get(r.refKey)! }));
    assert.equal(refs.length, 1, `one ${b.npc}`);
    assert.equal(refs[0]!.refKey, b.ref, `${b.npc}'s ref`);
    const h = S.HALL[b.hall]!;
    assert.equal(refs[0]!.cell, h.name.toLowerCase(), `${b.npc} stands in "${h.name}"`);
    assert.ok(Math.hypot(refs[0]!.pos[0]! - h.at[0]!, refs[0]!.pos[1]! - h.at[1]!) < 150, `the arrival spot is beside ${b.npc}`);
  }
  const sj = (db.refsById.get(S.SJORING) ?? []).map((r) => db.placed.get(r.refKey)!);
  assert.equal(sj[0]!.cell, S.HALL.vivecFG!.name.toLowerCase());
  assert.ok(Math.hypot(sj[0]!.pos[0]! - S.HALL.vivecFG!.at[0]!, sj[0]!.pos[1]! - S.HALL.vivecFG!.at[1]!) < 150, 'the arrival spot is beside Sjoring');
  for (const h of Object.values(S.HALL)) assert.ok((db.refsById.get(h.via) ?? []).some((r) => r.cell === h.name.toLowerCase()), `${h.via} has a ref in "${h.name}"`);
  // The matrix's plan for the contract plays the same lines on the same bodies.
  const plan = qp.buildPlans(files, { quests: /^fg_killbosses$/ }).plans.find((p) => p.id === 'fg_killbosses')!;
  const step = (st: number) => plan.steps.find((x) => x.stage === st);
  assert.equal(step(10)?.expectInfo, S.INFO.job);
  assert.equal(step(100)?.expectInfo, S.INFO.pay);
  assert.deepEqual(step(10)?.seams?.filter((x) => x.k === 'faction'), [{ k: 'faction', id: 'fighters guild', rank: S.FG_RANK }]);
  assert.deepEqual(step(100)?.seams?.filter((x) => x.k === 'dead').map((x) => [x.npc, x.refKey]).sort(), S.BOSSES.map((b) => [b.npc, b.ref]).sort());
});
