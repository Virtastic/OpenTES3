// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1883: A FIGHTER AND A THIEF IN ONE PARTY, AND THE FIGHTER'S CONTRACT KILLS THE THIEF'S GIVER (OT3-2240; OT3-1063
// finding 1180). s1120 plays the same kill for two players who are NOT in a party (B's world is not touched); in a party the
// death belongs to everybody who is there, and that took Habasi, and the whole Thieves Guild line, from B for good.
//   1. A (Fighters rank 8, FG_KillBosses 10) leads the party; B (Thieves rank 1, TG_Diamonds 10) follows. Both in Habasi's
//      hall. A kills her with real blows; B strikes nothing.
//   2. B sees her die (they stand in A's world), and it is not B's kill: B's tally stays 0, A's reads 1, the server logs
//      phase.fork_death_spared.
//   3. B leaves the party and the hall and comes back: Habasi stands and takes the diamond by real clicks (TG_Diamonds 100).
//      A, in the same room, still sees her dead.
//   4. Stored records, dead facts and a relog of both: A's death is A's, B holds none.
// SEAMS (logged): the ranks (faction:), both quests' first stage (quest:; s1120 and s481 play them), the diamond (give:), the trips
// (mwscript: PositionCell), toughen, the bounty cleared (bounty:0).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: B, standing by, is not drawn into the brawl of the hall's Thieves and strikes nobody.
// Pinned to the retail masters by server/test/s1883plan.test.ts. RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { toughen } from './_journey.mjs';
import { handOver, scriptMove, seamRank } from './_contract.mjs';
import { settledTallyOf } from './_dayone.mjs';
import { STEP, acctName, deadOrGoneExpr, factsOf, hasFact, killUntil, ownerToken, partyUp, srvEvents, standingExpr } from './_phase.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, seam, skipped, stageByHook, stageNow, stored, storedStage } from './_trib.mjs';
import { BOSSES, FG_RANK, HALL, TG_RANK } from './s1120-fighters-kill-thieves-bosses.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;
export const HABASI = BOSSES[0], ORDER = ['fg_killbosses', 10], JOB = ['tg_diamonds', 10, 100];
export const DIAMOND = { item: 'ingred_diamond_01', topic: 'diamond', offer: '2880853471570827317', done: '14032238021023711406' };

const partySizeExpr = (n) => `(JSON.parse(window.omw.state.party||'{}').members||[]).length === ${n}`;
const cellRe = (h) => new RegExp(`^${h.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
async function moveTo(ctx, c, from, to) {
  seam(ctx, c, `from "${from.name}" to "${to.name}" by PositionCell (the way is not played)`);
  await scriptMove(ctx, c, from.via, `Player->PositionCell ${to.at.join(' ')} 0 "${to.name}"`, cellRe(to), `placed in ${to.name}`);
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx), hall = HALL[HABASI.hall], away = HALL.vivecFG;
  let { a, b, boot } = await pair(ctx, 'og', hall.name);
  await seamRank(ctx, a, 'fighters guild', FG_RANK, 's1120 takes the contract at this rank');
  await seamRank(ctx, b, 'thieves guild', TG_RANK, 's481 plays the joining');
  await stageByHook(ctx, a, ...ORDER, 's1120 takes the contract by dialogue');
  await stageByHook(ctx, b, JOB[0], JOB[1], 's481 takes the job by dialogue');
  await Promise.all([toughen(ctx, a, 4), toughen(ctx, b, 4)]);
  await partyUp(ctx, a, [[b, 'og-b']]);
  for (const c of [a, b]) await c.waitFor(standingExpr(HABASI.npc), 120_000, `${c.name} sees ${HABASI.npc} before the fight`);

  // --- 1. A kills her, B stands by.
  const spared0 = srvEvents(ctx, 'phase.fork_death_spared').length;
  const k = await killUntil(ctx, a, HABASI.npc, { dmg: 400, every: 1_500, budgetMs: 240_000 });
  assert.ok(k.n >= 0, `A never killed ${HABASI.npc} (${k.how}${k.why ? `: ${k.why}` : ''})`);
  await a.cmd('bounty:0');

  // --- 2. B saw it, and it is not B's.
  await b.waitFor(deadOrGoneExpr(HABASI.npc), STEP, 'x').catch(() => f.add(`${HABASI.npc} stands on B's screen beside A, in whose world she is dead`));
  await ctx.sleep(6_000);
  for (const [c, want] of [[a, 1], [b, 0]]) {
    const n = await settledTallyOf(c, HABASI.npc);
    if (n !== want) f.add(`${c.name}'s tally of ${HABASI.npc} reads ${n}, not ${want}`);
  }
  if (srvEvents(ctx, 'phase.fork_death_spared').length === spared0) f.add('the server logged no phase.fork_death_spared: B owns the death (finding 1180)');
  if ((await stageNow(b, JOB[0])) !== JOB[1]) f.add(`B's ${JOB[0]} moved to ${await stageNow(b, JOB[0])} with A's kill`);

  // --- 3. B goes away and comes back, alone.
  await b.cmd('social:PartyLeave:');
  await b.waitFor(partySizeExpr(0), STEP, 'B is still in the party after PartyLeave');
  await moveTo(ctx, b, hall, away);
  await ctx.sleep(8_000); // the server's 2 s pass takes the death back once B is out of the place
  await moveTo(ctx, b, away, hall);
  await b.waitFor(standingExpr(HABASI.npc), 60_000, `B lost ${HABASI.npc} to A's contract (finding 1180)`);
  if (!(await a.eval(deadOrGoneExpr(HABASI.npc)))) f.add(`${HABASI.npc} stands again on A's screen: A's own kill was undone`);
  await handOver(ctx, b, DIAMOND.item, 1, 'the diamond Habasi wants; the theft is not played');
  await converse(ctx, b, HABASI.npc, [{ topic: DIAMOND.topic, expectInfo: DIAMOND.offer }, { choice: 1, expectInfo: DIAMOND.done }]);
  await reaches(b, JOB[0], JOB[2], `the diamond in ${HABASI.npc}'s hand (INFO ${DIAMOND.done})`);
  ctx.log(`ok: ${HABASI.npc}, dead in A's world, took B's diamond`);

  // --- 4. records, facts, relog.
  await ctx.sleep(6_000);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, ORDER[0]), ORDER[1], `A's stored ${ORDER[0]}`);
  assert.equal(storedStage(sb, JOB[0]), JOB[2], `B's stored ${JOB[0]}`);
  const token = await ownerToken(ctx), cellKey = hall.name.toLowerCase();
  if (!hasFact(await factsOf(ctx, token, acctName(ctx, 'og-a')), cellKey, HABASI.ref, 'dead')) f.add(`A holds no dead fact on ${HABASI.npc}`);
  if (hasFact(await factsOf(ctx, token, acctName(ctx, 'og-b')), cellKey, HABASI.ref, 'dead')) f.add(`B still holds a dead fact on ${HABASI.npc}`);
  [a, b] = await relogBoth(ctx, a, b, 'og', boot);
  assert.equal(await stageNow(b, JOB[0]), JOB[2], `B's ${JOB[0]} after the relog`);
  await b.waitFor(standingExpr(HABASI.npc), 60_000, `B's relog: ${HABASI.npc} is gone`);
  if (await a.eval(standingExpr(HABASI.npc))) f.add(`${HABASI.npc} stands on A's screen after the relog`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('s1883 opposite guilds in one party');
  ctx.log(`PASS: ${HABASI.npc} died for the Fighter whose contract asked for it, and the Thief who stood by still handed in the job`);
}
