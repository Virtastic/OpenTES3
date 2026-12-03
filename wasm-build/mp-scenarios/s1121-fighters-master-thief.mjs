// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1121: THE FIGHTERS GUILD'S OTHER ROAD TO MASTER, FOR TWO PLAYERS: SJORING'S "MASTER THIEF"
// (FG_BigBosses) AND PERSIUS'S UNASKED PAY (FG_KillHardHeart 0 -> 100). OT3-1030 (the full game for
// two players: the Fighters/Thieves rivalry and the guild-master endings). Sjoring Hard-Heart sends
// a Fighter of rank 9 to kill Gentleman Jim Stacey, the Thieves Guild's master; told she is dead he
// writes FG_BigBosses 100 and turns on the Fighter himself (SetFight 100, StartCombat Player). Once
// he is dead, Persius Mercius in Ald-ruhn makes that Fighter Master of the guild WITHOUT ever having
// given the job (INFO 239495628700830035: FG_KillHardHeart 0, Dead Sjoring >= 1: 100 and two ranks):
// in a shared world one Fighter's fight would hand every Fighter the guild, and one Fighter's kill
// of Stacey would close the Thieves Guild's last contract to every Thief. s495 plays the Fighters'
// other road (Persius's contract first); this one plays the road through Stacey.
// The ids, read from Morrowind.esm (pinned by server/test/s1121plan.test.ts):
//   Sjoring, "Vivec, Guild of Fighters", "master thief" (PC Fighters rank index 8, disposition 30):
//     6500325681567321531 FG_BigBosses 10; with Stacey dead 272228573618720353: FG_BigBosses 100,
//     SetFight 100, StartCombat Player, Goodbye.
//   Stacey, "Vivec, Simine Fralinie: Bookseller" (c:268559:0), "sjoring hard-heart":
//     140814791369423678 (TG_KillIenith >= 100): TG_KillHardHeart 10.
//   Persius Mercius, "Ald-ruhn, Guild of Fighters", "sjoring hard-heart" (PC Fighters rank index 7):
//     239495628700830035 (FG_KillHardHeart 0, Dead sjoring hard-heart >= 1): FG_KillHardHeart 100,
//     PCRaiseRank twice; 2601311142807014922 the same for a Fighter who took the job.
// What it proves:
//   1. A (Fighters rank 9: SEAM) takes "master thief" by real clicks: FG_BigBosses 10. B is a rank-1
//      Thief (TG_KillIenith 100: SEAM) and a rank-8 Fighter (SEAM; vanilla lets one character be both).
//   2. In Stacey's shop A kills Stacey with real blows through the peer (hitn:) while B stands there:
//      she stays standing and unhurt for B, the shared world records no death of her, and she still
//      gives B, a Thief, the guild's last contract by real clicks (TG_KillHardHeart 10).
//   3. Back in the Fighters' hall A tells Sjoring: FG_BigBosses 100, and Sjoring turns on A. B stands
//      in the same hall: B is not attacked (B's health holds, B never dies) and Sjoring still stands
//      for B after A kills him (FINDINGS otherwise).
//   4. In Ald-ruhn Persius makes A Master by the unasked line (239495628700830035): FG_KillHardHeart
//      100 and A's rank rises.
//   5. B, a Fighter whose world still has Sjoring alive, asks Persius the same topic: no pay (neither
//      239495628700830035 nor 2601311142807014922), no FG_KillHardHeart, no rank.
//   6. The stored records, the server's dead facts (A on Stacey and Sjoring, B on neither), a relog.
// THE SEAMS (logged): the ranks and the contract before (faction:, quest:), the trips between the
// three halls (mwscript: PositionCell on a ref of each hall, the plans' via), toughen, the murder
// bounties cleared (bounty:0), a disposition lift when Sjoring's is below 30, topics taught to the
// engine when no greeting has (topic:).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: Stacey and Sjoring fight below Fight 80 (a player's blow
// forks them, OT3-270); Sjoring's dialogue StartCombat on A's client becomes A's fight only
// (OT3-358's script-started fork) and his guild mates who come to his aid are in A's fork (s592).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, quest:, mwscript:, hitn:, bounty:, topic:).
// Unrun at commit time.
import assert from 'node:assert/strict';
import { barsOf, factionOf, toughen } from './_journey.mjs';
import { dispositionOf, goodbye, pickTopic, talkTo, teachTopic } from './_dialogue.mjs';
import { scriptMove } from './_contract.mjs';
import { RETAIL, acctName, factsOf, hasFact, killUntil, ownerToken, srvEvents, standingExpr } from './_phase.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, seam, stageByHook, stageNow, stored, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;
export const SJORING = 'sjoring hard-heart', STACEY = 'stacey', PERSIUS = 'persius mercius';
export const QUEST = 'fg_bigbosses', MASTER = 'fg_killhardheart', TG_LAST = 'tg_killhardheart', TG_BEFORE = ['tg_killienith', 100];
export const A_RANK = 9, B_FG_RANK = 8, B_TG_RANK = 1;
/** The Fighters Guild's top rank, 1-based (Master); sjoringScript's OnDeath raises a killer of rank >= 7 (0-based) two ranks. */
export const FG_MASTER = 10;
export const INFO = {
  take: '6500325681567321531', told: '272228573618720353', tgTake: '140814791369423678',
  masterUnasked: '239495628700830035', masterAsked: '2601311142807014922',
};
export const HALL = {
  vivecFG: { name: 'Vivec, Guild of Fighters', at: [-833, -281, -489], via: 'in_velothismall_ndoor_01' },
  books: { name: 'Vivec, Simine Fralinie: Bookseller', at: [6512, -894, -234], via: 'in_velothismall_ndoor_01' },
  aldruhnFG: { name: 'Ald-ruhn, Guild of Fighters', at: [1553, -322, -742], via: 'ex_redoran_hut_01_a' },
};
export const REFS = { stacey: 'c:268559:0', sjoring: 'c:215279:0' };
const re = (h) => new RegExp(`^${h.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
const rankOf = async (c, faction) => Number(String((await factionOf(c, faction)) ?? '0|').split('|')[0]) || 0;
const heard = (r) => [r?.info, ...((r?.responses ?? []).map((x) => x?.info))].filter(Boolean).map(String);
const probeRow = async (c, rec) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[rec] ?? null;

async function moveTo(ctx, c, from, to) {
  const [x, y, z] = to.at;
  seam(ctx, c, `from "${from.name}" to "${to.name}" by PositionCell (the walk and the travel between are not played)`);
  await scriptMove(ctx, c, from.via, `Player->PositionCell ${x} ${y} ${z} 0 "${to.name}"`, re(to), `placed in ${to.name}`);
}
async function rank(ctx, c, faction, n) {
  await c.cmd(`faction:${faction}:${n}`);
  for (const until = Date.now() + 30_000; Date.now() < until && (await rankOf(c, faction)) < n;) await ctx.sleep(1_000);
  assert.ok((await rankOf(c, faction)) >= n, `${c.name} is not ${faction} rank ${n} after the faction: hook`);
}
async function sjoringWarm(ctx, c) {
  const d = await dispositionOf(c, SJORING).catch(() => null);
  if (d !== null && d !== undefined && Number(d) < 30) {
    seam(ctx, c, `${SJORING}'s disposition ${d} lifted by ModDisposition ${30 - Number(d) + 5} (his lines want 30; persuasion is not driven)`);
    await c.cmd(`mwscript:${SJORING}:ModDisposition ${30 - Number(d) + 5}`);
    await ctx.sleep(2_000);
  }
}
/** A kills `rec` (a forked fight); the fork the server opened, or null. Murder bounty cleared.
 *  `forks0` is where to look from: Sjoring's fork opens on his dialogue StartCombat (OT3-358), in
 *  the converse BEFORE the blows, so his caller takes it before that line (OT3-1476). */
async function kill(ctx, f, a, rec, forks0 = srvEvents(ctx, 'phase.fork').length) {
  const k = await killUntil(ctx, a, rec, { dmg: 400, every: 1_500, budgetMs: 240_000 });
  assert.ok(k.n >= 0, `A never killed ${rec} (${k.how}${k.why ? `: ${k.why}` : ''})`);
  await a.cmd('bounty:0');
  const fork = srvEvents(ctx, 'phase.fork').slice(forks0).find((e) => String(e.refId).toLowerCase() === rec) ?? null;
  const shared = srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === rec).length;
  if (!fork) f.add(`A's fight with ${rec} never forked (no phase.fork): the death was not A's alone`);
  if (shared) f.add(`the shared world recorded ${shared} death(s) of ${rec} (world.kill)`);
  ctx.log(`ok: A killed ${rec} (${k.n} blows, ${k.how}; fork ${fork ? fork.id : 'none'})`);
  return fork;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-11')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'mt', HALL.vivecFG.name);
  for (const c of [a, b]) await c.waitFor(standingExpr(SJORING), 180_000, `${c.name} sees ${SJORING} in "${HALL.vivecFG.name}"`);
  seam(ctx, a, `fighters guild rank ${A_RANK} by the faction: hook (the line before "master thief" is the matrix's)`);
  await rank(ctx, a, 'fighters guild', A_RANK);
  seam(ctx, b, `thieves guild rank ${B_TG_RANK} and fighters guild rank ${B_FG_RANK} by the faction: hook (a character in both guilds)`);
  await rank(ctx, b, 'thieves guild', B_TG_RANK);
  await rank(ctx, b, 'fighters guild', B_FG_RANK);
  await stageByHook(ctx, b, TG_BEFORE[0], TG_BEFORE[1], 'the Thieves\' contract before the last is the matrix\'s');
  await Promise.all([toughen(ctx, a, 4), toughen(ctx, b, 4)]);

  // --- 1. A takes "master thief".
  await sjoringWarm(ctx, a);
  await converse(ctx, a, SJORING, [{ topic: 'master thief', expectInfo: INFO.take }]);
  await reaches(a, QUEST, 10, `Sjoring's "master thief" (INFO ${INFO.take})`);
  if ((await stageNow(b, QUEST)) !== null) f.add(`A's contract reached B: B's ${QUEST} reads ${await stageNow(b, QUEST)}`);

  // --- 2. Stacey, with B in her shop.
  await moveTo(ctx, a, HALL.vivecFG, HALL.books);
  await moveTo(ctx, b, HALL.vivecFG, HALL.books);
  for (const c of [a, b]) await c.waitFor(standingExpr(STACEY), 120_000, `${c.name} sees ${STACEY} before A's fight`);
  const hpB0 = (await probeRow(b, STACEY))?.hp;
  const forkStacey = await kill(ctx, f, a, STACEY);
  await ctx.sleep(4_000);
  const onB = await probeRow(b, STACEY);
  if (!onB || onB.dead) f.add(`Stacey is ${onB ? 'dead' : 'gone'} on B's screen after A's kill: a Fighter's contract took the Thieves' master from B's world`);
  else if (hpB0 !== undefined && onB.hp < hpB0) f.add(`Stacey lost health on B's screen during A's fight (${hpB0} -> ${onB.hp})`);
  await converse(ctx, b, STACEY, [{ topic: SJORING, expectInfo: INFO.tgTake }], { side: Math.PI });
  await reaches(b, TG_LAST, 10, `Stacey's last contract for B after A killed her in A's world (INFO ${INFO.tgTake})`);
  ctx.log('ok: Stacey, killed by A, still gave B the Thieves Guild\'s last contract');

  // --- 3. A tells Sjoring; he turns on A, not on B.
  await moveTo(ctx, a, HALL.books, HALL.vivecFG);
  await moveTo(ctx, b, HALL.books, HALL.vivecFG);
  for (const c of [a, b]) await c.waitFor(standingExpr(SJORING), 120_000, `${c.name} sees ${SJORING} again`);
  const barsB0 = await barsOf(b);
  const deathsB0 = srvEvents(ctx, 'player.death').filter((e) => e.name === b.name).length;
  await sjoringWarm(ctx, a);
  const forksTold = srvEvents(ctx, 'phase.fork').length; // his StartCombat forks him here, not in kill()
  await converse(ctx, a, SJORING, [{ topic: 'master thief', expectInfo: INFO.told }]).catch((e) => {
    // The line's own Goodbye and StartCombat close the window under the bot: the journal decides.
    ctx.log(`  (A's "master thief" ended with: ${e.message.split('\n')[0]})`);
  });
  await reaches(a, QUEST, 100, `Sjoring's answer to Stacey's death (INFO ${INFO.told})`);
  const forkSjoring = await kill(ctx, f, a, SJORING, forksTold);
  await ctx.sleep(4_000);
  const barsB1 = await barsOf(b);
  if (barsB0 && barsB1 && barsB1.c < barsB0.c) f.add(`B lost health (${barsB0.c} -> ${barsB1.c}) while Sjoring fought A: his turn on A reached B`);
  if (srvEvents(ctx, 'player.death').filter((e) => e.name === b.name).length > deathsB0) f.add('B died while Sjoring fought A');
  const sjB = await probeRow(b, SJORING);
  if (!sjB || sjB.dead) f.add(`Sjoring is ${sjB ? 'dead' : 'gone'} on B's screen after A's fight: A's kill reached B's world`);

  // --- 4. Persius makes A Master by the unasked line.
  const rankA0 = await rankOf(a, 'fighters guild');
  if (rankA0 !== FG_MASTER) f.add(`A's Fighters Guild rank is ${rankA0} after killing Sjoring, not ${FG_MASTER}: sjoringScript's OnDeath (PCRaiseRank twice at rank >= 7) did not reach the killer`);
  await moveTo(ctx, a, HALL.vivecFG, HALL.aldruhnFG);
  await a.waitFor(standingExpr(PERSIUS), 120_000, `A sees ${PERSIUS}`);
  await converse(ctx, a, PERSIUS, [{ topic: SJORING, expectInfo: INFO.masterUnasked }]);
  await reaches(a, MASTER, 100, `Persius's unasked reward (INFO ${INFO.masterUnasked})`);
  // Vanilla (OT3-1457): sjoringScript's OnDeath already ran PCRaiseRank twice for A (GetPCRank >= 7),
  // so A was Master before Persius spoke and his own two PCRaiseRank have no rank left to give.
  for (const until = Date.now() + 20_000; Date.now() < until && (await rankOf(a, 'fighters guild')) < FG_MASTER;) await ctx.sleep(1_000);
  assert.equal(await rankOf(a, 'fighters guild'), FG_MASTER, `A is not Master of the Fighters Guild after Persius's reward (rank ${rankA0} before it)`);
  ctx.log(`ok: A is Master of the Fighters Guild by the road through Stacey (${MASTER} 100, rank ${rankA0} -> ${await rankOf(a, 'fighters guild')})`);

  // --- 5. B, a Fighter whose Sjoring lives, asks Persius: no pay.
  await moveTo(ctx, b, HALL.vivecFG, HALL.aldruhnFG);
  await b.waitFor(standingExpr(PERSIUS), 120_000, `B sees ${PERSIUS}`);
  await teachTopic(b, SJORING);
  await talkTo(ctx, b, PERSIUS, { side: Math.PI });
  const asked = await pickTopic(b, SJORING, { allowFail: true });
  await goodbye(b).catch(() => {});
  const hb = heard(asked);
  if (hb.includes(INFO.masterUnasked) || hb.includes(INFO.masterAsked)) f.add(`Persius made B Master (INFO ${hb.find((i) => i === INFO.masterUnasked || i === INFO.masterAsked)}) for A's kill of Sjoring`);
  if ((await stageNow(b, MASTER)) !== null) f.add(`B holds ${MASTER} ${await stageNow(b, MASTER)} after asking Persius`);
  if ((await rankOf(b, 'fighters guild')) !== B_FG_RANK) f.add(`B's Fighters Guild rank moved to ${await rankOf(b, 'fighters guild')}`);
  ctx.log(`B asked Persius: ${asked.ok ? `INFO ${hb.join(',')}` : asked.result}; ${MASTER} ${await stageNow(b, MASTER)}`);

  // --- 6. records, facts, relog.
  await ctx.sleep(6_000);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, QUEST), 100, `A's stored ${QUEST}`);
  assert.equal(storedStage(sa, MASTER), 100, `A's stored ${MASTER}`);
  assert.equal(storedStage(sb, TG_LAST), 10, `B's stored ${TG_LAST}`);
  for (const q of [QUEST, MASTER]) if (storedStage(sb, q) !== undefined) f.add(`B's stored record holds ${q} ${storedStage(sb, q)}`);
  if (storedStage(sa, TG_LAST) !== undefined) f.add(`A's stored record holds ${TG_LAST} ${storedStage(sa, TG_LAST)}`);
  const token = await ownerToken(ctx);
  const [fa, fb] = [await factsOf(ctx, token, acctName(ctx, 'mt-a')), await factsOf(ctx, token, acctName(ctx, 'mt-b'))];
  for (const [rec, hall, fork, ref] of [[STACEY, HALL.books, forkStacey, REFS.stacey], [SJORING, HALL.vivecFG, forkSjoring, REFS.sjoring]]) {
    const refKey = fork?.refKey ?? ref, cellKey = hall.name.toLowerCase();
    if (!hasFact(fa, cellKey, refKey, 'dead')) f.add(`A holds no dead fact on ${rec} (${cellKey} ${refKey})`);
    if (hasFact(fb, cellKey, refKey, 'dead')) f.add(`B holds a dead fact on ${rec}: A's kill was written for B`);
  }
  [a, b] = await relogBoth(ctx, a, b, 'mt', boot);
  assert.equal(await stageNow(a, MASTER), 100, `A's ${MASTER} after the relog`);
  assert.equal(await stageNow(b, TG_LAST), 10, `B's ${TG_LAST} after the relog`);
  assert.ok((await rankOf(a, 'fighters guild')) > A_RANK, "A came back without Persius's promotion");
  assert.equal(await rankOf(b, 'fighters guild'), B_FG_RANK, "B's Fighters Guild rank after the relog");
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check("the Fighters Guild's road to Master through Stacey for two players");
  ctx.log("PASS: A killed Stacey and Sjoring in A's world and was made Master; Stacey still gave B a Thief's contract, Sjoring never fought B, and Persius did not pay B");
}
