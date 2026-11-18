// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s713: TRIBUNAL, THE GOBLIN ARMY FOR TWO PLAYERS (OT3-646, beat "the goblin army"). From
// Tribunal.esm: the two warchiefs in Old Mournhold: Tears of Amun-Shae carry goblinchiefScript1/2:
// on OnDeath, when the OTHER warchief is already dead, `set gobchiefdead to 1` (a story global)
// and Journal TR_KillGoblins 50. The reward is Fedris Hler's "goblin army" answer: with only the
// warchiefs dead (Armion and Yarnar alive) INFO 499418722108683701, Player->AddItem gold_001 5000
// + Journal TR_KillGoblins 100. A shared-world trap twice over: the second warchief's death is
// read by every engine that runs his script (the bystander must not get stage 50 or the global),
// and if his death is SHARED the next character on the quest finds no warchief to kill.
// What it proves:
//   1. A (TR_KillGoblins 40 by hook) kills both warchiefs with real blows, B beside A without the
//      quest: A's journal reads 50 and gobchiefdead 1; B's journal, gobchiefdead and stored record
//      do not move.
//   2. A is moved to the Temple's reception area and asks Fedris Hler "goblin army" (bot clicks,
//      INFO 499418722108683701): stage 100 and exactly +5000 gold.
//   3. B (TR_KillGoblins 40 by hook) back in the Tears of Amun-Shae sees both warchiefs STANDING
//      (A's story kill is A's: FINDING otherwise), kills them, gets 50, and Fedris pays B too.
//   4. Both relog; journals, the global and the stored records agree.
// THE HOOKS: quest: (stages 10-40: Fedris's "new recruits", the townsfolk's rumours), jump()
// (PositionCell between the sewers and the Temple), toughen, hitn: (the blows), the quest bot.
// BOTH START IN THE TEMPLE'S RECEPTION AREA and jump() into the cave only once toughened. The
// first run (1d545cd5) booted them straight into the cave with ?start=: the engine lands a
// ?start= character on the cave door's landing (findInteriorPosition), beside two goblin
// bruisers, and a fresh level-1 character died there before its journal synced and respawned at
// the harness's respawn point in Seyda Neen ("cell is -2,-9", both runs).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the cave is held by the managed peer; snapto: beside each warchief's placed position lands on the
// cave floor; the warchiefs' licence (story-kills.json, OnDeath -> TR_KillGoblins 50) lets A
// hurt them while A is on the quest below 50; Fedris answers a ?start= character's "goblin army"
// (the topic is taught by teachTopic when he does not offer it, logged by converse()).
// SERVER CONFIG: killEffectCheck = "enforce" (as s445) so a bystander's OnDeath report is refused.
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { killUntil, realTables, standingExpr } from './_phase.mjs';
import { LONG, barsOf, countOf, toughen } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { ANCHOR, MARKS, converse, findings, jump, pair, reaches, relogBoth, sameAs, skipped, snapshotOf, stageByHook, stageNow, stageWithin, stored, storedGlobal, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = '\n[sharing]\nkillEffectCheck = "enforce"\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
const CAVE = 'Old Mournhold: Tears of Amun-Shae';
const CHIEFS = [{ rec: 'goblin_warchief1', at: { x: -4573, y: 2755, z: 975 } }, { rec: 'goblin_warchief2', at: { x: -2677, y: 5313, z: 1007 } }];
const RECEPTION = 'Mournhold Temple: Reception Area';
const FEDRIS = { rec: 'fedris hler', at: { x: -116, y: 383, z: -684 } };
const QUEST = 'tr_killgoblins', GLOBAL = 'gobchiefdead';
const REWARD = '499418722108683701';
// OT3-646 follow-up (sweep of 468af73c, both tries): B, who stood in the cave through A's kills,
// later found goblin_warchief1 absent from its screen (probe row null: neither standing, dead nor
// disabled), so B could not play the beat -- and nothing said WHEN it went, because the bystander
// snapshot watched no actors. The warchiefs are story actors (their OnDeath licence): A's kills
// are A's fork and B's originals must stand. Watched now, and the server's word on each kill
// (fork, private corpse, shared kill) goes into the finding.
const WATCH = { quests: [QUEST], globals: [GLOBAL], actors: ['goblin_warchief1', 'goblin_warchief2'] };
const killWords = (ctx) => String(ctx.serverLogTail(1e9)).split('\n')
  .filter((l) => /goblin_warchief/.test(l) && /phase\.(fork|private_corpse_hidden)|world\.kill|quest\.(corpse_loot|kill_effect)|withheld|fight forks/.test(l))
  .slice(-8).map((l) => l.slice(0, 240)).join(' | ');
// SURVIVING THE CAVE. Sweep of 58613fc9 (both tries): A's blows landed (peer "hit on peer:
// goblin_warchief1 by Generated:0x10 ok=true"), but a warchief has 500 health (Tribunal.esm) and
// hits for 25-75, his bruisers and officers join in, and at 60 a blow A needed nine blows: B (215
// health, standing by) died first, A 2 s later, both respawned in the reception area, and every
// later blow found "no victim" ("bars {c:215,b:215}" was A's own respawned health). Blows of 250
// (under [limits] maxHitDamage 1000) kill a warchief in two, and both are toughened to ~515.
const CHIEF_BLOW = 250, TOUGHEN_STEPS = 8;
/** A static of the cave (Tribunal.esm), for jump()'s `via` out of it: the warchiefs are dead by then. */
const CAVE_ANCHOR = 'in_moldcave2_s_05';
/** Into the cave from the reception area, beside the first warchief (`dx` apart for A and B). */
const intoCave = (ctx, c, dx) => jump(ctx, c, ANCHOR[RECEPTION.toLowerCase()], CAVE,
  { x: CHIEFS[0].at.x + dx, y: CHIEFS[0].at.y, z: CHIEFS[0].at.z + 20 }, 'the walk down through the sewers to the goblin cave');

async function killChiefs(ctx, c, f) {
  for (const ch of CHIEFS) {
    await snapTo(ctx, c, { x: ch.at.x + 180, y: ch.at.y, z: ch.at.z }, { cell: CAVE, within: 600, what: `beside ${ch.rec}` });
    const seen = await c.waitFor(standingExpr(ch.rec), LONG, 'x').then(() => true, () => false);
    if (!seen) { f.add(`${c.name} does not see ${ch.rec} standing (${await c.eval(`JSON.stringify(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(ch.rec)}]||null)`)})`); return false; }
    const n = (await killUntil(ctx, c, ch.rec, { dmg: CHIEF_BLOW, budgetMs: 150_000 })).n /* OT3-756: seen alive then gone counts (the private corpse is hidden fast) */;
    assert.ok(n >= 0, `${ch.rec} never died from ${c.name}'s blows (${c.name}'s own bars ${JSON.stringify(await barsOf(c))}, in "${await c.eval('window.omw.state.cell||""')}")`);
  }
  await reaches(c, QUEST, 50, "the second warchief's death (goblinchiefScript)", LONG);
  return true;
}

async function paid(ctx, c, side) {
  await jump(ctx, c, CAVE_ANCHOR, RECEPTION, { x: FEDRIS.at.x + 150, y: FEDRIS.at.y, z: FEDRIS.at.z + 20 }, 'the walk back up to the Temple');
  const gold0 = await countOf(c, 'gold_001');
  await converse(ctx, c, FEDRIS.rec, [{ topic: 'goblin army', expectInfo: REWARD }], { side });
  await reaches(c, QUEST, 100, `Fedris's reward (INFO ${REWARD})`);
  const gold1 = await countOf(c, 'gold_001');
  assert.equal(gold1 - gold0, 5000, `${c.name}: Fedris paid ${gold1 - gold0} gold, not 5000`);
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'gob', RECEPTION);
  await Promise.all([toughen(ctx, a, TOUGHEN_STEPS), toughen(ctx, b, TOUGHEN_STEPS)]);
  await intoCave(ctx, a, 180);
  await intoCave(ctx, b, 330);

  // --- 1. A's kills; B beside A without the quest.
  await stageByHook(ctx, a, QUEST, 40, "Fedris's errand and the rumours of the Godsreach sewers");
  const b0 = await snapshotOf(b, WATCH);
  await snapTo(ctx, b, { x: CHIEFS[0].at.x + 330, y: CHIEFS[0].at.y, z: CHIEFS[0].at.z }, { cell: CAVE, within: 600, what: 'near the first warchief' });
  assert.ok(await killChiefs(ctx, a, f), 'A could not fight the warchiefs');
  await ctx.sleep(10_000); // both engines' OnDeath reports, the judgement, the progress flush
  const moved = sameAs(b0, await snapshotOf(b, WATCH), 'B', 'A killed the warchiefs');
  if (moved) f.add(`${moved}; the server on the kills: ${killWords(ctx) || '(nothing)'}`);
  if (storedStage(await stored(ctx, MARKS.b), QUEST) !== undefined) f.add(`B's stored ${QUEST} is ${storedStage(await stored(ctx, MARKS.b), QUEST)} after A's kills`);

  // --- 2. A's reward.
  await paid(ctx, a, 0);

  // --- 3. B, the same beat (B never left the cave).
  await stageByHook(ctx, b, QUEST, 40, 'B takes the same errand');
  if (await killChiefs(ctx, b, f)) await paid(ctx, b, Math.PI);
  else f.add(`B could not play the warchiefs: A's kills took them from B's world (B now: ${JSON.stringify((await snapshotOf(b, WATCH)).actors)}; the server on the kills: ${killWords(ctx) || '(nothing)'})`);
  if (!(await stageWithin(b, QUEST, 100, 5_000))) f.add(`B's ${QUEST} ends at ${await stageNow(b, QUEST)}, not 100`);

  // --- 4. relog and the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'gob', boot);
  assert.equal(await stageNow(a, QUEST), 100, `A's journal after the relog: ${await stageNow(a, QUEST)}`);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, QUEST), 100, `A's stored ${QUEST}: ${storedStage(sa, QUEST)}`);
  assert.equal(storedGlobal(sa, GLOBAL), 1, `A's stored ${GLOBAL}: ${storedGlobal(sa, GLOBAL)}`);
  if (storedStage(sb, QUEST) !== 100) f.add(`B's stored ${QUEST}: ${storedStage(sb, QUEST)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the goblin warchiefs for two players');
  ctx.log('PASS: each character killed its own warchiefs, got stage 50 and was paid 5000 by Fedris; the bystander kept nothing of the other\'s kills');
}
