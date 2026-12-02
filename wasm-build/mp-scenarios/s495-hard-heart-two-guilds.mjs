// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s495: ONE TARGET, TWO GUILDS' LAST CONTRACTS: SJORING HARD-HEART FOR A FIGHTER AND A THIEF (OT3-1030:
// the whole faction line for two players). The Fighters Guild's line ends with Persius Mercius
// asking for Sjoring Hard-Heart's death (FG_KillHardHeart); the Thieves Guild's ends with Gentleman
// Jim Stacey asking for the same man (TG_KillHardHeart). In one shared world the two lines meet on
// ONE actor: whoever kills him first must not pay the other's contract, and the other must still
// find him to kill. Stacey even has a line that pays a Thief whose world has Sjoring dead before
// the job was given (INFO 30204235622024525152: TG_KillHardHeart 0, Dead >= 1), so a shared death
// would hand B the Thieves' reward for A's kill.
// The ids, read from Morrowind.esm (pinned by server/test/s495plan.test.ts):
//   A (Fighters): Persius Mercius in "Ald-ruhn, Guild of Fighters", "sjoring hard-heart":
//        INFO 830160843218527715 (FG_KillCronies 100): Key_Persius Mercius, FG_KillHardHeart 10;
//        with Sjoring dead INFO 2601311142807014922: 100, PCRaiseRank twice.
//   B (Thieves): Stacey in "Vivec, Simine Fralinie: Bookseller", "sjoring hard-heart":
//        INFO 140814791369423678 (TG_KillIenith 100): TG_KillHardHeart 10; with Sjoring dead and
//        the job at 10, INFO 157232741256349268: 100 and a Skeleton_key.
//   Sjoring Hard-Heart stands in "Vivec, Guild of Fighters" (-913,-281,-499; ref c:215279:0).
// What it proves:
//   1. Each takes its contract by real clicks (A 10 with the key, B 10).
//   2. A kills Sjoring with real blows through the peer (hitn:) while B stands in the same hall:
//      Sjoring stays standing, unhurt, on B's screen (FINDING otherwise).
//   3. B, its job at 10, asks Stacey: he does NOT pay (no 157232741256349268, no key, still 10):
//      A's kill is not B's (FINDING otherwise: one guild's kill paid the other's contract).
//   4. A hands in to Persius: 100 and the double promotion.
//   5. B kills its own Sjoring and Stacey pays: 100 and the key. A's journal and rank do not move.
//   6. Both relog: Sjoring dead for both now (each its own kill), 100 each; the stored records agree.
// THE SEAMS (logged): each guild's rank and the contract before it (faction: and quest:: the
// lines' earlier contracts are the s710 matrix's), the trips between the three halls
// (mwscript: PositionCell on a ref of the current hall: the walks and the Vivec silt strider
// are not played), toughen (a level-1 character in a guild hall's fight).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Vivec, Guild of Fighters" is a valid ?start= cell; each
// hall's door record (the matrix plans' via) stands near the arrival spot; Sjoring's guild mates
// who come to his aid in A's fight are A's fork's (s592), so B is not attacked.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, quest:, mwscript:, hitn:). Unrun at commit
// time.
import assert from 'node:assert/strict';
import { countOf, factionOf, toughen } from './_journey.mjs';
import { pickTopic, goodbye, talkTo } from './_dialogue.mjs';
import { scriptMove } from './_contract.mjs';
import { RETAIL, deadOrGoneExpr, killUntil, srvEvents, standingExpr } from './_phase.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, seam, stageByHook, stageNow, stored, storedHas, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;
export const SJORING = 'sjoring hard-heart';
export const FG = { faction: 'fighters guild', rank: 8, before: ['fg_killcronies', 100], quest: 'fg_killhardheart', npc: 'persius mercius' };
export const TG = { faction: 'thieves guild', rank: 1, before: ['tg_killienith', 100], quest: 'tg_killhardheart', npc: 'stacey' };
export const INFO = { fgTake: '830160843218527715', fgPay: '2601311142807014922', tgTake: '140814791369423678', tgPay: '157232741256349268', tgPayUnasked: '30204235622024525152' };
/** The Fighters Guild's top rank, 1-based (Master). */
export const FG_MASTER = 10;
export const KEY_FG = 'key_persius mercius', KEY_TG = 'skeleton_key';
// The halls, their arrival spots (beside each speaker's placed spot, as the matrix's goTo stands)
// and a ref of each hall a script line runs on (the plans' `via`, a door).
export const HALL = {
  vivecFG: { name: 'Vivec, Guild of Fighters', at: [-833, -281, -489], via: 'in_velothismall_ndoor_01' },
  aldruhnFG: { name: 'Ald-ruhn, Guild of Fighters', at: [1553, -322, -742], via: 'ex_redoran_hut_01_a' },
  books: { name: 'Vivec, Simine Fralinie: Bookseller', at: [6512, -894, -234], via: 'in_velothismall_ndoor_01' },
};
const re = (h) => new RegExp(`^${h.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
const rankOf = async (c, faction) => Number(String((await factionOf(c, faction)) ?? '0|').split('|')[0]) || 0;

async function moveTo(ctx, c, from, to) {
  const [x, y, z] = to.at;
  seam(ctx, c, `from "${from.name}" to "${to.name}" by PositionCell (the walk and the travel between are not played)`);
  await scriptMove(ctx, c, from.via, `Player->PositionCell ${x} ${y} ${z} 0 "${to.name}"`, re(to), `placed in ${to.name}`);
}

async function member(ctx, c, g) {
  seam(ctx, c, `${g.faction} rank ${g.rank} and ${g.before[0]} ${g.before[1]} by the faction: and quest: hooks (the line before its last contract is the matrix's)`);
  await c.cmd(`faction:${g.faction}:${g.rank}`);
  for (const until = Date.now() + 30_000; Date.now() < until && (await rankOf(c, g.faction)) < g.rank;) await ctx.sleep(1_000);
  assert.ok((await rankOf(c, g.faction)) >= g.rank, `${c.name} is not ${g.faction} rank ${g.rank} after the faction: hook`);
  await stageByHook(ctx, c, g.before[0], g.before[1], 'the contract before the last');
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-11')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'hh', HALL.vivecFG.name);
  for (const c of [a, b]) await c.waitFor(standingExpr(SJORING), 180_000, `${c.name} sees ${SJORING} in "${HALL.vivecFG.name}"`);
  await member(ctx, a, FG);
  await member(ctx, b, TG);
  await Promise.all([toughen(ctx, a, 4), toughen(ctx, b, 4)]);

  // --- 1. the two contracts.
  await moveTo(ctx, a, HALL.vivecFG, HALL.aldruhnFG);
  await converse(ctx, a, FG.npc, [{ topic: SJORING, expectInfo: INFO.fgTake }]);
  await reaches(a, FG.quest, 10, `Persius's contract (INFO ${INFO.fgTake})`);
  assert.ok((await countOf(a, KEY_FG)) >= 1, "A: Persius's key did not arrive");
  await moveTo(ctx, b, HALL.vivecFG, HALL.books);
  await converse(ctx, b, TG.npc, [{ topic: SJORING, expectInfo: INFO.tgTake }]);
  await reaches(b, TG.quest, 10, `Stacey's contract (INFO ${INFO.tgTake})`);
  ctx.log('ok: A holds the Fighters\' contract, B the Thieves\'');

  // --- 2. A's kill, B in the same hall.
  await moveTo(ctx, a, HALL.aldruhnFG, HALL.vivecFG);
  await moveTo(ctx, b, HALL.books, HALL.vivecFG);
  for (const c of [a, b]) await c.waitFor(standingExpr(SJORING), 60_000, `${c.name} sees ${SJORING} before A's fight`);
  const hpB0 = JSON.parse(await b.eval('window.omw.state.actorProbe||"{}"'))[SJORING]?.hp;
  const k = await killUntil(ctx, a, SJORING, { dmg: 400, every: 1_500, budgetMs: 240_000 });
  assert.ok(k.n >= 0, `A never killed ${SJORING} (${k.how}${k.why ? `: ${k.why}` : ''})`);
  ctx.log(`ok: A killed ${SJORING} (${k.n} blows, ${k.how}); forks naming him: ${srvEvents(ctx, 'phase.fork').filter((e) => String(e.refId).toLowerCase() === SJORING).length}, world.kill: ${srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === SJORING).length}`);
  await ctx.sleep(4_000);
  const onB = JSON.parse(await b.eval('window.omw.state.actorProbe||"{}"'))[SJORING];
  if (!onB || onB.dead) f.add(`${SJORING} is ${onB ? 'dead' : 'gone'} on B's screen after A's kill: A's contract took the Thieves' target from B's world`);
  else if (hpB0 !== undefined && onB.hp < hpB0) f.add(`${SJORING} lost health on B's screen during A's fight (${hpB0} -> ${onB.hp})`);

  // --- 3. B asks Stacey before its own kill: no pay.
  await moveTo(ctx, b, HALL.vivecFG, HALL.books);
  await talkTo(ctx, b, TG.npc);
  const asked = await pickTopic(b, SJORING, { allowFail: true });
  await goodbye(b).catch(() => {});
  const heard = [asked.info, ...(asked.responses ?? []).map((r) => r.info)].map(String);
  if (heard.includes(INFO.tgPay) || heard.includes(INFO.tgPayUnasked)) f.add(`Stacey paid B for A's kill (INFO ${heard.find((i) => i === INFO.tgPay || i === INFO.tgPayUnasked)}): one guild's kill paid the other's contract`);
  if ((await stageNow(b, TG.quest)) !== 10) f.add(`B's ${TG.quest} reads ${await stageNow(b, TG.quest)} after asking Stacey before its own kill, not 10`);
  if ((await countOf(b, KEY_TG)) > 0) f.add('B holds a Skeleton_key before its own kill');
  ctx.log(`B asked Stacey before its own kill: INFO ${asked.info} (${asked.ok ? 'answered' : asked.result}); ${TG.quest} ${await stageNow(b, TG.quest)}`);

  // --- 4. A's hand-in.
  const rankA0 = await rankOf(a, FG.faction);
  await moveTo(ctx, a, HALL.vivecFG, HALL.aldruhnFG);
  await converse(ctx, a, FG.npc, [{ topic: SJORING, expectInfo: INFO.fgPay }]);
  await reaches(a, FG.quest, 100, `Persius's reward (INFO ${INFO.fgPay})`);
  // Vanilla (OT3-1457): sjoringScript's OnDeath raised A two ranks at the kill (GetPCRank >= 7), so A
  // is Master before Persius speaks and his two PCRaiseRank have no rank left to give.
  if (rankA0 !== FG_MASTER) f.add(`A's Fighters Guild rank is ${rankA0} after killing Sjoring, not ${FG_MASTER}: sjoringScript's OnDeath did not reach the killer`);
  for (const until = Date.now() + 20_000; Date.now() < until && (await rankOf(a, FG.faction)) < FG_MASTER;) await ctx.sleep(1_000);
  if ((await rankOf(a, FG.faction)) !== FG_MASTER) f.add(`A is not Master of the Fighters Guild after Persius's reward (rank ${await rankOf(a, FG.faction)})`);
  ctx.log(`ok: A finished the Fighters Guild's last contract (${FG.quest} 100, rank ${rankA0} -> ${await rankOf(a, FG.faction)})`);

  // --- 5. B's own kill and hand-in.
  await moveTo(ctx, b, HALL.books, HALL.vivecFG);
  const standsForB = await b.waitFor(standingExpr(SJORING), 60_000, 'x').then(() => true, () => false);
  assert.ok(standsForB, `B finds no living ${SJORING} to kill in "${HALL.vivecFG.name}": the Thieves' last contract cannot be finished after the Fighters' (probe ${JSON.stringify(JSON.parse(await b.eval('window.omw.state.actorProbe||"{}"'))[SJORING] ?? null)})`);
  const kb = await killUntil(ctx, b, SJORING, { dmg: 400, every: 1_500, budgetMs: 240_000 });
  assert.ok(kb.n >= 0, `B never killed its own ${SJORING} (${kb.how}${kb.why ? `: ${kb.why}` : ''})`);
  await moveTo(ctx, b, HALL.vivecFG, HALL.books);
  await converse(ctx, b, TG.npc, [{ topic: SJORING, expectInfo: INFO.tgPay }]);
  await reaches(b, TG.quest, 100, `Stacey's reward (INFO ${INFO.tgPay})`);
  assert.ok((await countOf(b, KEY_TG)) >= 1, 'B: the Skeleton_key did not arrive');
  if ((await stageNow(a, FG.quest)) !== 100) f.add(`B's contract moved A's ${FG.quest} to ${await stageNow(a, FG.quest)}`);
  if ((await stageNow(a, TG.quest)) !== null) f.add(`A holds ${TG.quest} ${await stageNow(a, TG.quest)} (B's contract reached A)`);
  if ((await stageNow(b, FG.quest)) !== null) f.add(`B holds ${FG.quest} ${await stageNow(b, FG.quest)} (A's contract reached B)`);
  ctx.log(`ok: B finished the Thieves Guild's last contract (${TG.quest} 100) on its own kill`);

  // --- 6. relog, the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'hh', boot);
  assert.equal(await stageNow(a, FG.quest), 100, `A's ${FG.quest} after the relog`);
  assert.equal(await stageNow(b, TG.quest), 100, `B's ${TG.quest} after the relog`);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, FG.quest), 100, `A's stored ${FG.quest}`);
  assert.equal(storedStage(sb, TG.quest), 100, `B's stored ${TG.quest}`);
  if (!storedHas(sb, KEY_TG)) f.add("B's stored inventory has no Skeleton_key");
  if (storedStage(sa, TG.quest) !== undefined || storedStage(sb, FG.quest) !== undefined) f.add(`a stored record holds the other guild's contract (A ${TG.quest} ${storedStage(sa, TG.quest)}, B ${FG.quest} ${storedStage(sb, FG.quest)})`);
  for (const c of [a, b]) if (await c.eval(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(HALL.vivecFG.name.toLowerCase())}`)) {
    if (!(await c.eval(deadOrGoneExpr(SJORING)))) f.add(`${SJORING} stands again on ${c.name}'s screen after the relog`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check("Sjoring Hard-Heart for the Fighters' and the Thieves' last contracts");
  ctx.log("PASS: a Fighter and a Thief each killed their own Sjoring Hard-Heart and were paid by their own guild; A's kill neither emptied B's hall nor paid B's contract");
}
