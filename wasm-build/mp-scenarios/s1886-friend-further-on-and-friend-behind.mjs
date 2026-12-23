// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1886: ONE PARTY, TWO QUESTS, AND THE FRIEND IS NEVER WHERE THE LEADER IS (OT3-2240; OT3-1063 findings 1182 and 1184).
// A leads, B follows. s1124 plays the same raid for two players who are NOT in a party.
//   1. A FRIEND FURTHER ON (1182). B has finished TG_LootAldruhnMG (100). A takes the job from Aengoth by real clicks, with B
//      beside them: TG_LootMG sends nine people of the Ald'ruhn Mages Guild away. A holds the `disabled` facts of Edwinna and
//      Erranil, B none (before the fix B lost both for good: nothing in the quest brings them back a second time).
//   2. Both in the guild hall: A sees neither. A goes on to Gnisis; B, now alone in the hall, sees both standing.
//   3. A FRIEND BEHIND (1184). IL_RescueRagash: A at 40, B still at 10. B comes after A to Arvs-Drelen. A says "follow me" to Ragash
//      by real clicks (50, the walk starts); B is not credited 50 and only walks along.
//   4. Ragash is lost on the way: A strikes her down (hitn:, the quickest way a walk can end). It is A's loss: B's tally stays 0, B's quest
//      stays at 10. B goes away, comes back without the party, and Ragash stands in her cell again, B's to free. A's stays dead.
//   5. Facts on the server, no Lua errors.
// SEAMS (logged): A's Thieves rank (faction:), B's 10 and 100, A's 40 (quest:; s1124 and s1411 play them), the trips (mwscript:
// PositionCell), toughen, the bounty cleared (bounty:0).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: Ragash's forced greeting (ragashscript, below 50) opens on B's screen or on nobody's; the window is
// closed first. A's blows land on Ragash while she follows A.
// About 8 minutes with the two boots. Pinned to the retail masters by server/test/s1886plan.test.ts. RETAIL DATA + managed peer + TEST_HOOKS.
// Run once, on 60271e3a (2026-12-23, WebGPU, classes on): everything on the screens was right; it asked the server for the facts under the
// scanner's refs, found none, and said so for A. Mended since, not run again.
import assert from 'node:assert/strict';
import { toughen } from './_journey.mjs';
import { clearWindows } from './_dialogue.mjs';
import { scriptMove, seamRank } from './_contract.mjs';
import { settledTallyOf } from './_dayone.mjs';
import { STEP, acctName, deadOrGoneExpr, factsOf, hasFact, killUntil, ownerToken, partyUp, srvEvents, standingExpr } from './_phase.mjs';
import { converse, findings, pair, reaches, seam, skipped, stageByHook, stageNow } from './_trib.mjs';
import { AENGOTH, HALL as S1124, INFO as RAID, MANIS, QUEST as LOOT } from './s1124-thieves-raid-mages-guild.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000; // the play is about 8 minutes, the two boots in pair() included
export const PLACES = { rat: S1124.rat, mages: S1124.mages, arvs: { name: 'Gnisis, Arvs-Drelen', at: [2270, 6330, 10], via: 'in_velothismall_dome_01' } };
/** Two of the nine, with their refs: who a mage needs most, and who sells the scrolls. The refs are the server's (its content list begins
 *  with builtin.omwscripts, so Morrowind.esm is file 1; the scanner's tables call it 0). */
export const GONE = [{ npc: 'edwinna elbert', ref: 'c:84443:1' }, { npc: 'erranil', ref: 'c:8206:1' }];
export const RAGASH = { npc: 'ragash gra-shuzgub', ref: 'c:11956:1', quest: 'il_rescueragash', behind: 10, ready: 40, walks: 50, topic: 'get me out', menu: '6157729145474456', choice: 3, follow: '1910828842270183680' };

const partySizeExpr = (n) => `(JSON.parse(window.omw.state.party||'{}').members||[]).length === ${n}`;
const cellRe = (h) => new RegExp(`^${h.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
async function moveTo(ctx, c, from, to) {
  seam(ctx, c, `from "${from.name}" to "${to.name}" by PositionCell (the way is not played)`);
  await scriptMove(ctx, c, from.via, `Player->PositionCell ${to.at.join(' ')} 0 "${to.name}"`, cellRe(to), `placed in ${to.name}`);
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx), { rat, mages, arvs } = PLACES;
  const { a, b } = await pair(ctx, 'fb', rat.name);
  const token = await ownerToken(ctx), factsFor = (label) => factsOf(ctx, token, acctName(ctx, label));
  await seamRank(ctx, a, 'thieves guild', 1, 's480 plays the joining');
  await stageByHook(ctx, b, LOOT, 10, 'the raid B did long ago; s1124 plays it');
  await stageByHook(ctx, b, LOOT, 100, 'and handed in');
  await stageByHook(ctx, b, RAGASH.quest, RAGASH.behind, 'Darius\'s order; s1411 plays it');
  await stageByHook(ctx, a, RAGASH.quest, RAGASH.ready, 'Baladas\'s word; s1411 plays it');
  await Promise.all([toughen(ctx, a, 4), toughen(ctx, b, 4)]);
  await partyUp(ctx, a, [[b, 'fb-b']]);

  // --- 1. A takes the raid, B stands by.
  await a.waitFor(standingExpr(AENGOTH), 120_000, `A sees ${AENGOTH}`);
  await converse(ctx, a, AENGOTH, [{ topic: "anareren's devil tanto", expectInfo: RAID.take }]);
  await reaches(a, LOOT, 10, `Aengoth's raid (INFO ${RAID.take})`);
  await ctx.sleep(5_000); // the script's nine orders reach the server
  if ((await stageNow(b, LOOT)) !== 100) f.add(`B's ${LOOT} went to ${await stageNow(b, LOOT)} with A's 10`);
  const hall = mages.name.toLowerCase();
  const [fa, fb] = [await factsFor('fb-a'), await factsFor('fb-b')];
  for (const { npc, ref } of GONE) {
    if (!hasFact(fa, hall, ref, 'disabled')) f.add(`A, on the raid, holds no disabled fact on ${npc}`);
    if (hasFact(fb, hall, ref, 'disabled')) f.add(`B, who finished the raid, lost ${npc} for good (finding 1182)`);
  }

  // --- 2. The hall: empty beside A, and as it should be once A has gone on.
  await moveTo(ctx, a, rat, mages);
  await moveTo(ctx, b, rat, mages);
  // Not before A's page knows the hall: Manis is the one who stands there only during the raid (manisVirmScript), the nine are gone.
  await a.waitFor(standingExpr(MANIS), 45_000, 'x').catch(() => f.add(`${MANIS} never stood in A's hall during the raid: what A sees there proves nothing`));
  for (const { npc } of GONE) if (await a.eval(standingExpr(npc))) f.add(`${npc} still stands on A's screen during the raid`);
  await clearWindows(ctx, a, 'Manis Virmaulese\'s forced greeting').catch(() => {});
  await a.cmd('bounty:0');
  await moveTo(ctx, a, mages, arvs);
  for (const { npc } of GONE) await b.waitFor(standingExpr(npc), 60_000, `B, alone in the hall, does not see ${npc} (finding 1182)`);
  ctx.log(`ok: ${GONE.map((g) => g.npc).join(' and ')} stand in B's hall while A's is empty`);

  // --- 3. A walks off with Ragash, B only comes along.
  await moveTo(ctx, b, mages, arvs);
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(RAGASH.npc), 60_000, `${c.name} sees ${RAGASH.npc}`);
    await clearWindows(ctx, c, `${RAGASH.npc}'s forced greeting`).catch(() => {});
  }
  const walks0 = srvEvents(ctx, 'phase.escort').length;
  await converse(ctx, a, RAGASH.npc, [{ topic: RAGASH.topic, expectInfo: RAGASH.menu }, { choice: RAGASH.choice, expectInfo: RAGASH.follow }]);
  await reaches(a, RAGASH.quest, RAGASH.walks, `Ragash follows (INFO ${RAGASH.follow})`);
  for (const until = Date.now() + STEP; Date.now() < until && srvEvents(ctx, 'phase.escort').length === walks0;) await ctx.sleep(1_000);
  assert.ok(srvEvents(ctx, 'phase.escort').length > walks0, 'the server started no walk for A');
  if ((await stageNow(b, RAGASH.quest)) !== RAGASH.behind) f.add(`B's ${RAGASH.quest} went to ${await stageNow(b, RAGASH.quest)} with A's ${RAGASH.walks}`);

  // --- 4. She is lost on the way, and B has still to free her.
  const k = await killUntil(ctx, a, RAGASH.npc, { dmg: 400, every: 1_500, budgetMs: 90_000 });
  assert.ok(k.n >= 0, `${RAGASH.npc} did not fall (${k.how}${k.why ? `: ${k.why}` : ''})`);
  await a.cmd('bounty:0');
  await ctx.sleep(4_000);
  const n = await settledTallyOf(b, RAGASH.npc);
  if (n !== 0) f.add(`B's tally of ${RAGASH.npc} reads ${n}, not 0`);
  if ((await stageNow(b, RAGASH.quest)) !== RAGASH.behind) f.add(`B's ${RAGASH.quest} went to ${await stageNow(b, RAGASH.quest)} with A's loss`);
  await b.cmd('social:PartyLeave:');
  await b.waitFor(partySizeExpr(0), STEP, 'B is still in the party after PartyLeave');
  await moveTo(ctx, b, arvs, mages);
  await ctx.sleep(6_000); // the server's 2 s pass gives her back once B is out of the place
  await moveTo(ctx, b, mages, arvs);
  await b.waitFor(standingExpr(RAGASH.npc), 60_000, `B lost ${RAGASH.npc} to A's walk (finding 1184)`);
  if (!(await a.eval(deadOrGoneExpr(RAGASH.npc)))) f.add(`${RAGASH.npc} stands again on A's screen`);

  // --- 5. the facts.
  const cell = arvs.name.toLowerCase();
  if (!hasFact(await factsFor('fb-a'), cell, RAGASH.ref, 'dead')) f.add(`A holds no dead fact on ${RAGASH.npc}`);
  const left = await factsFor('fb-b');
  for (const t of ['dead', 'forked', 'moved']) if (hasFact(left, cell, RAGASH.ref, t)) f.add(`B holds a ${t} fact on ${RAGASH.npc}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('s1886 a friend further on and a friend behind');
  ctx.log('PASS: the friend who had finished the raid kept the guild hall, and the friend a step behind kept Ragash');
}
