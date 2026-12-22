// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1872: A REDORAN SENT TO SHISHI IS WELCOME THERE, A STRANGER IS NOT (HR_ShishiReport; finding 620,
// docs/quest-audit/houses.md). Theldyn Virith's line starts ShishiOdirniranFights, which calms the quest's own side in a
// cell the player is not in. Before the fix that calm never reached the sim peer, so Brerama Selas attacked the Redoran
// sent to relieve her. Read from Morrowind.esm (pinned by server/test/s1872plan.test.ts):
//   Theldyn Virith ("Ald Velothi, Outpost"), "shishi report": 27722286132390412013 (HR_Kagouti >= 100): HR_ShishiReport
//     10, StartScript ShishiOdirniranFights. 2024532482439523227 (>= 10): a menu; choice 1 with bk_shishireport =
//     2264113185113765599: 100 (Faves Andas alive).
//   Brerama Selas ("Shishi", AI Fight 90; 40 for a Redoran on the quest), same topic: 1659315471527717938: 30 and the report.
// What it proves (A Redoran, B of no House; not a party):
//   1. A takes the task by real clicks (HR_ShishiReport 10).
//   2. A stands beside Brerama for 20 s and nobody touches A; she hands over the report (30).
//   3. B walks in: B is attacked, as the game intends for a stranger, and A still is not. B leaves a few seconds after
//      the first wound: three warriors (levels 9 to 17) kill 400 health well within a minute, and the dead wake far away.
//   4. A relogs beside her and is still welcome: the calm is on A's record.
//   5. Theldyn takes the report: HR_ShishiReport 100. B holds no stage.
// THE SEAMS (logged): Redoran rank 3 (faction:), HR_Kagouti 100 (quest:), toughen, the trips (PositionCell).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the spot is open floor; the rival Telvanni in the lower rooms do not find A
// within the waits (a wound while none of Brerama's side fights is logged, not judged).
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time (needs an engine and a peer bake with finding 620's fix;
// step 4 also needs finding 676, c314fc4e2: without it a login beside her can lose the calm).
import assert from 'node:assert/strict';
import { barsOf, cellOf, countOf, relogFresh, toughen } from './_journey.mjs';
import { scriptMove } from './_contract.mjs';
import { RETAIL, SCRIPT_CLASSES_RULES, probeAll, scriptClassesEnv, standingExpr } from './_phase.mjs';
import { aiProbe } from './_companion.mjs';
import { MARKS, converse, findings, pair, reaches, seam, stageByHook, stageNow, stored, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

export const TASK = { quest: 'hr_shishireport', before: 'hr_kagouti', giver: 'theldyn virith', ally: 'brerama selas', topic: 'shishi report', item: 'bk_shishireport' };
export const INFO = { take: '27722286132390412013', report: '1659315471527717938', menu: '2024532482439523227', paid: '2264113185113765599' };
export const HOME = { name: 'Ald Velothi, Outpost', at: [500, -103, -75], via: 'in_redoran_hut_door_01' };
export const POST = { name: 'Shishi', at: [1450, 2990, -855], via: 'in_v_s_trapdoor_01' };
const re = (h) => new RegExp(`^${h.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

async function moveTo(ctx, c, from, to, dx = 0) {
  const [x, y, z] = to.at;
  seam(ctx, c, `from "${from.name}" to "${to.name}" by PositionCell (the walk is not played)`);
  await scriptMove(ctx, c, from.via, `Player->PositionCell ${x + dx} ${y} ${z} 0 "${to.name}"`, re(to), `placed in ${to.name}`);
}
/** Watches health for `ms`. Returns the largest fall below the first reading. */
async function hurtWithin(ctx, c, ms) {
  const first = (await barsOf(c))?.c ?? 0;
  assert.ok(first > 0, `${c.name}: no health reading`);
  let worst = 0;
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(500)) worst = Math.max(worst, first - ((await barsOf(c))?.c ?? first));
  return worst;
}
/** Those of Brerama's side ShishiOdirniranFights calms that are in combat on `c`'s screen. */
const SIDE = ['brerama selas', 'temis romavel', 'anise romoran'];
async function sideFights(c) {
  const out = [];
  for (const r of SIDE) if (/active=Combat/.test(await aiProbe(c, r).catch(() => ''))) out.push(r);
  return out;
}
/** A wound beside the allies is finding 620 only when one of them is fighting. */
async function judged(ctx, f, c, hurt, what) {
  if (hurt <= 0) return;
  const who = await sideFights(c);
  if (who.length) f.add(`${c.name} lost ${hurt} health ${what}; in combat: ${who.join(', ')}; around ${c.name}: ${await near(c)}`);
  else ctx.log(`NOTE: ${c.name} lost ${hurt} health ${what}, and none of ${SIDE.join(', ')} fights (somebody else's blow): ${await near(c)}`);
}
/** B's walk in, A beside: both healths until `after` ms past B's first wound, B at half health, or `ms`. */
async function together(ctx, a, b, ms, after) {
  const [a0, b0] = [(await barsOf(a))?.c ?? 0, (await barsOf(b))?.c ?? 0];
  assert.ok(a0 > 0 && b0 > 0, `no health reading (A ${a0}, B ${b0})`);
  let hurtA = 0, hurtB = 0, first = 0;
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(500)) {
    hurtA = Math.max(hurtA, a0 - ((await barsOf(a))?.c ?? a0));
    hurtB = Math.max(hurtB, b0 - ((await barsOf(b))?.c ?? b0));
    if (hurtB > 0 && !first) first = Date.now();
    if (hurtB > b0 / 2 || (first && Date.now() - first > after)) break;
  }
  return [hurtB, hurtA];
}
const near = async (c) => JSON.stringify(Object.fromEntries(Object.entries(await probeAll(c)).map(([k, r]) => [k, { fight: r.fight, dead: r.dead }])));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-11,15')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'sh', HOME.name);

  // --- 1. A takes the task.
  await a.waitFor(standingExpr(TASK.giver), 180_000, 'A sees Theldyn Virith');
  seam(ctx, a, 'Redoran rank 3 by the faction: hook');
  await a.cmd('faction:redoran:3');
  await stageByHook(ctx, a, TASK.before, 100, "Theldyn's errand before this one");
  await converse(ctx, a, TASK.giver, [{ topic: TASK.topic, expectInfo: INFO.take }]);
  await reaches(a, TASK.quest, 10, `Theldyn's errand (INFO ${INFO.take})`);
  for (const c of [a, b]) await toughen(ctx, c, 6);
  ctx.log('ok: 1. A holds HR_ShishiReport 10');

  // --- 2. A is welcome at Shishi.
  await moveTo(ctx, a, HOME, POST);
  await a.waitFor(standingExpr(TASK.ally), 120_000, 'A sees Brerama Selas');
  const hurtA = await hurtWithin(ctx, a, 20_000);
  await judged(ctx, f, a, hurtA, 'beside Brerama (finding 620: the calm never reached the sim peer)');
  await converse(ctx, a, TASK.ally, [{ topic: TASK.topic, expectInfo: INFO.report }]);
  await reaches(a, TASK.quest, 30, `Brerama's report (INFO ${INFO.report})`);
  assert.equal(await countOf(a, TASK.item), 1, 'A holds the report');
  ctx.log('ok: 2. Brerama gave A the report');

  // --- 3. B, a stranger, is not; A still is.
  await moveTo(ctx, b, HOME, POST, -60);
  const [hurtB, hurtA2] = await together(ctx, a, b, 40_000, 8_000);
  if (hurtB <= 0) f.add(`nobody attacked B, a stranger, in 40 s at Shishi: A's calm holds for everybody (around B: ${await near(b)})`);
  if (hurtA2 > 0) f.add(`A lost ${hurtA2} health while Brerama's people fought B; around A: ${await near(a)}`);
  ctx.log(`ok: 3. B lost ${hurtB} health, A ${hurtA2}`);
  // B is not needed again: a B that fell in there after all has woken far from the anchor of the way out.
  if (/^shishi$/i.test(await cellOf(b))) await moveTo(ctx, b, POST, HOME).catch((e) => ctx.log(`NOTE: B did not leave Shishi: ${e.message.split('\n')[0]}`));

  // --- 4. A relogs beside her.
  await ctx.sleep(6_000);
  a = await relogFresh(ctx, a, 'sh-a', boot);
  await a.waitFor(standingExpr(TASK.ally), 180_000, 'A sees Brerama after the relog');
  const hurtA3 = await hurtWithin(ctx, a, 20_000);
  await judged(ctx, f, a, hurtA3, 'beside Brerama after a relog: the calm was not kept (findings 620, 676)');
  ctx.log('ok: 4. A is back beside Brerama');

  // --- 5. the report is handed in.
  await moveTo(ctx, a, POST, HOME);
  await a.waitFor(standingExpr(TASK.giver), 120_000, 'A sees Theldyn again');
  await converse(ctx, a, TASK.giver, [{ topic: TASK.topic, expectInfo: INFO.menu }, { choice: 1, expectInfo: INFO.paid }]);
  await reaches(a, TASK.quest, 100, `the report handed in (INFO ${INFO.paid})`);
  if ((await stageNow(b, TASK.quest)) !== null) f.add(`B holds ${TASK.quest} ${await stageNow(b, TASK.quest)}`);
  await ctx.sleep(6_000);
  assert.equal(storedStage(await stored(ctx, MARKS.a), TASK.quest), 100, `A's stored ${TASK.quest}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('a Redoran and a stranger at Shishi');
  ctx.log('PASS: Shishi let the Redoran in, before and after a relog, and fought the stranger');
}
