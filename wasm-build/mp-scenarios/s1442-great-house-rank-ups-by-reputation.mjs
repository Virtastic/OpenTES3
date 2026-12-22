// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1442: GREAT HOUSE RANK-UPS ("advancement", PCRaiseRank) FOR TWO PLAYERS WITH DIFFERENT REPUTATIONS
// (OT3-1044). A rank-up reads the character's own attributes, skills and faction reputation
// (RankRequirement) and runs PCRaiseRank on the character who asked. No scenario played one for a Great
// House; the planner has a rank:telvanni plan only (rank:hlaalu and rank:redoran are not planned: the
// planner reads the speaker's faction and these lines filter on the PLAYER's, see JOURNEY.md), and the
// quest matrix has never run it. Read from Morrowind.esm (pinned by server/test/s1440plan.test.ts), the
// "advancement" lines that answer a character of the given rank, RankRequirement 3 = raised, 1 = the
// requirements are met but the reputation is not (every House words it as "not enough chores / duties /
// experience"):
//   TELVANNI (rank 1 to 2), Arara Uvulas, "Sadrith Mora, Telvanni Council House": 1343227074600616390
//     raises, 2783228222687730098 refuses on reputation.
//   HLAALU (rank 1 to 2), Nileno Dorvayn, "Balmora, Hlaalu Council Manor": 388728927271969498 raises,
//     832320766971630749 refuses on reputation.
//   REDORAN (rank 5 to 6), Athyn Sarethi, "Ald-ruhn, Sarethi Manor": 264492841261269880 raises,
//     29318238942902930854 refuses on reputation.
// The faction table gives the next rank's needs (the planner's rank-up seams): rank 2 wants both
// favoured attributes 30, the first skill 10 and a reputation of 5; Redoran's rank 6 wants 31, 31, 50,
// 15 and 45. A is given the stats AND the reputation, B only the stats.
// What it proves, for each House in turn (A and B both a member of that House at the same rank):
//   1. B, with the stats and no reputation, asks first and is told no (the refusal line); B's rank holds.
//   2. A, with the same stats and the reputation, is raised (the raise line); B's rank still holds.
//   3. B earns the reputation (SEAM) and is raised; A asks again and is NOT raised a second time (the
//      next rank wants more than A has): the raises belong to whoever asked and earned it (FINDINGS).
//   4. Both relog: the ranks on the engine are A and B at the raised rank in all three Houses.
// THE SEAMS (logged): the memberships (faction:), the attributes and skills (setattr: / setskill:), the
// reputation (ModPCFacRep by mwscript:), the trips (PositionCell by mwscript: on a door).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Sadrith Mora, Telvanni Council House" is a valid ?start=
// cell; the setattr:/setskill: values are the BASE values RankRequirement reads (s710 sets them the
// same way); Arara Uvulas answers by cell, not by a placed rank.
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time (node --check and
// server/test/s1440plan.test.ts only).
import assert from 'node:assert/strict';
import { factionOf } from './_journey.mjs';
import { scriptMove, setStat } from './_contract.mjs';
import { RETAIL, standingExpr } from './_phase.mjs';
import { converse, findings, pair, relogBoth, runLine, seam } from './_trib.mjs';
import { reCell } from './_house.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;

export const HOUSES = [
  {
    faction: 'telvanni', from: 1, npc: 'arara uvulas', info: { raise: '1343227074600616390', refuse: '2783228222687730098' },
    home: { name: 'Sadrith Mora, Telvanni Council House', at: [250, 316, 355], via: 'in_t_door_small' },
    need: { attrs: [['willpower', 30], ['intelligence', 30]], skills: [['mysticism', 10], ['conjuration', 5], ['illusion', 5]], rep: 5 },
  },
  {
    faction: 'hlaalu', from: 1, npc: 'nileno dorvayn', info: { raise: '388728927271969498', refuse: '832320766971630749' },
    home: { name: 'Balmora, Hlaalu Council Manor', at: [300, -176, 16], via: 'in_hlaalu_loaddoor_01' },
    need: { attrs: [['speed', 30], ['agility', 30]], skills: [['speechcraft', 10], ['mercantile', 5], ['marksman', 5]], rep: 5 },
  },
  {
    faction: 'redoran', from: 5, npc: 'athyn sarethi', info: { raise: '264492841261269880', refuse: '29318238942902930854' },
    home: { name: 'Ald-ruhn, Sarethi Manor', at: [0, 120, 16], via: 'in_ar_door_01' },
    need: { attrs: [['endurance', 31], ['strength', 31]], skills: [['athletics', 50], ['spear', 15], ['longblade', 15]], rep: 45 },
  },
];
const rankOf = async (c, faction) => Number(String((await factionOf(c, faction)) ?? '0|').split('|')[0]) || 0;
const said = (r) => [String(r.info), ...(r.responses ?? []).filter((x) => x && x.type !== 'voice').map((x) => String(x.info))];

async function moveTo(ctx, c, from, to) {
  const [x, y, z] = to.at;
  seam(ctx, c, `from "${from.name}" to "${to.name}" by PositionCell (the walk and the ride are not played)`);
  await scriptMove(ctx, c, from.via, `Player->PositionCell ${x} ${y} ${z} 0 "${to.name}"`, reCell(to.name), `placed in ${to.name}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'ru', HOUSES[0].home.name);
  let at = HOUSES[0].home;
  const ranks = {};
  for (const h of HOUSES) {
    if (at.name !== h.home.name) { for (const c of [a, b]) await moveTo(ctx, c, at, h.home); at = h.home; }
    for (const c of [a, b]) await c.waitFor(standingExpr(h.npc), 180_000, `${c.name} sees ${h.npc} in "${h.home.name}"`);
    for (const c of [a, b]) {
      seam(ctx, c, `${h.faction} rank ${h.from} by the faction: hook (the join and the ranks before are the s1185 and s710 lines)`);
      await c.cmd(`faction:${h.faction}:${h.from}`);
      for (const until = Date.now() + 30_000; Date.now() < until && (await rankOf(c, h.faction)) < h.from;) await ctx.sleep(1_000);
      assert.equal(await rankOf(c, h.faction), h.from, `${c.name} is not ${h.faction} rank ${h.from}`);
      for (const [id, v] of h.need.attrs) await setStat(ctx, c, 'attribute', id, v, `${h.faction}'s next rank wants ${v}`);
      for (const [id, v] of h.need.skills) await setStat(ctx, c, 'skill', id, v, `${h.faction}'s next rank wants ${v}`);
    }
    const ask = async (c, side) => converse(ctx, c, h.npc, [{ topic: 'advancement' }], { side });
    const rep = async (c) => {
      seam(ctx, c, `${h.need.rep} ${h.faction} reputation by ModPCFacRep (the chores and duties are not played)`);
      await runLine(ctx, c, h.npc, `Player->ModPCFacRep ${h.need.rep} ${JSON.stringify(h.faction)}`);
      await ctx.sleep(1_500);
    };
    const upTo = async (c, want, what) => {
      for (const until = Date.now() + 30_000; Date.now() < until && (await rankOf(c, h.faction)) < want;) await ctx.sleep(1_000);
      return (await rankOf(c, h.faction)) >= want;
    };
    // 1. B: stats, no reputation.
    const rb = await ask(b, Math.PI);
    if (!said(rb).includes(h.info.refuse)) f.add(`${h.faction}: ${h.npc} answered B (stats, no reputation) with INFO ${rb.info}, not the refusal ${h.info.refuse}`);
    await ctx.sleep(2_000);
    if ((await rankOf(b, h.faction)) !== h.from) f.add(`${h.faction}: B's rank is ${await rankOf(b, h.faction)} after a refusal (was ${h.from})`);
    // 2. A: stats and reputation.
    await rep(a);
    const ra = await ask(a, 0);
    if (!said(ra).includes(h.info.raise)) f.add(`${h.faction}: ${h.npc} answered A (stats and reputation) with INFO ${ra.info}, not the raise ${h.info.raise}`);
    if (!(await upTo(a, h.from + 1))) f.add(`${h.faction}: A's rank did not rise from ${h.from} (${await rankOf(a, h.faction)})`);
    await ctx.sleep(3_000);
    if ((await rankOf(b, h.faction)) !== h.from) f.add(`${h.faction}: A's rank-up moved B's rank (${h.from} -> ${await rankOf(b, h.faction)})`);
    // 3. B earns it; A asks again.
    await rep(b);
    const rb2 = await ask(b, Math.PI);
    if (!said(rb2).includes(h.info.raise)) f.add(`${h.faction}: ${h.npc} answered B (now with the reputation) with INFO ${rb2.info}, not the raise ${h.info.raise}`);
    if (!(await upTo(b, h.from + 1))) f.add(`${h.faction}: B's rank did not rise from ${h.from} after earning the reputation (${await rankOf(b, h.faction)})`);
    const aBefore = await rankOf(a, h.faction);
    const ra2 = await ask(a, 0);
    await ctx.sleep(3_000);
    if (said(ra2).includes(h.info.raise)) f.add(`${h.faction}: ${h.npc} raised A a second time on A's one reputation payment (INFO ${ra2.info})`);
    if ((await rankOf(a, h.faction)) !== aBefore) f.add(`${h.faction}: A's rank moved on a second ask (${aBefore} -> ${await rankOf(a, h.faction)}): B's rank-up reached A`);
    ranks[h.faction] = h.from + 1;
    ctx.log(`ok: ${h.faction}: B refused on reputation, A raised to ${h.from + 1}, B raised after earning it, A not raised twice`);
  }

  // 4. both relog: the ranks on the engine.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'ru', boot);
  for (const c of [a, b]) for (const h of HOUSES) {
    const got = await rankOf(c, h.faction);
    if (got !== ranks[h.faction]) f.add(`${c.name} came back ${h.faction} rank ${got}, not ${ranks[h.faction]}`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the Great House rank-ups for two players');
  ctx.log('PASS: in all three Great Houses the refusal and the raise followed each character\'s own reputation, and neither one\'s rank-up moved the other');
}
