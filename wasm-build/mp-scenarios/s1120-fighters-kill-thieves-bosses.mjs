// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1120: THE GUILD WAR FROM THE FIGHTERS' SIDE: SJORING HARD-HEART'S "THIEVES GUILD BOSSES"
// (FG_KillBosses) FOR TWO PLAYERS. OT3-1030 (the full game for two players: the Fighters/Thieves
// rivalry). Sjoring pays a Fighter for the deaths of the three Thieves Guild bosses -- Habasi
// (Balmora), Aengoth (Ald-ruhn) and Big Helende (Sadrith Mora) -- the very officers who give a Thief
// work. In one shared world a Fighter's contract would empty the Thieves Guild for everyone. And
// Sjoring has a line that pays a Fighter who never took the contract once all three are dead in
// that Fighter's world (INFO 2940914149935422219: FG_KillBosses 0, Dead >= 1 each), so a shared
// death would pay every Fighter for one player's three kills.
// The ids, read from Morrowind.esm (pinned by server/test/s1120plan.test.ts):
//   Sjoring Hard-Heart, "Vivec, Guild of Fighters", "thieves guild bosses" (PC Fighters Guild rank
//   index 7, disposition 30): the job 2775271151102611424 (5000 gold, FG_KillBosses 10); the pay
//   10883256021598227631 (Dead big helende, habasi, aengoth >= 1, FG_KillBosses >= 10: PCRaiseRank,
//   100, +15 reputation); the unasked pay 2940914149935422219 (the same deaths, FG_KillBosses 0).
//   Habasi in "Balmora, South Wall Cornerclub" (c:367742:0), Aengoth in "Ald-ruhn, The Rat In The
//   Pot" (c:9442:0), Big Helende in "Sadrith Mora, Dirty Muriel's Cornerclub" (c:270619:0).
//   B's job from Habasi: "jobs", "diamond" = INFO 7662151753138117646 (TG_Diamonds 10, s481's).
// What it proves:
//   1. A (Fighters rank 8: SEAM) takes the contract by real clicks: FG_KillBosses 10 and 5000 gold.
//      B (Fighters rank 8 AND Thieves rank 1: SEAMS; vanilla lets one character be both) stands by.
//   2. In the South Wall Cornerclub A kills Habasi with real blows through the peer (hitn:) while B
//      stands there: Habasi stays standing and unhurt on B's screen, the shared world records no
//      death of her, B's tally does not move (FINDINGS otherwise); and Habasi still gives B, a
//      Thief, the diamond job by real clicks (TG_Diamonds 10): a Fighter's kill never closed the
//      Thieves Guild to a Thief.
//   3. A kills Aengoth and Big Helende in their halls, alone.
//   4. A hands in to Sjoring: FG_KillBosses 100, Fighters rank 9.
//   5. B, a Fighter of the same rank who never took the contract, asks Sjoring the same topic:
//      it is offered the JOB (2775271151102611424: 10 and its own 5000 gold), never the unasked
//      pay (2940914149935422219) or the pay (10883256021598227631): A's three kills are not B's.
//   6. The stored records (journal, ranks, kill tallies), the server's dead facts (A holds one on
//      each boss's ref, B none) and a fresh login of both.
// THE SEAMS (logged): the ranks (faction:), the trips between the five halls (mwscript:
// PositionCell on a ref of the current hall: the walks, striders and boats are not played),
// toughen, the murder bounties cleared (bounty:0), a disposition lift when Sjoring's is below 30.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the three bosses fight below Fight 80 (a player's blow
// forks them, OT3-270); "Vivec, Guild of Fighters" is a valid ?start= cell (s495); the boss halls'
// other Thieves who come to a boss's aid are in A's fork (s592), so B is not attacked.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, mwscript:, hitn:, bounty:). Unrun at
// commit time.
import assert from 'node:assert/strict';
import { factionOf, toughen } from './_journey.mjs';
import { dispositionOf, goldOf } from './_dialogue.mjs';
import { scriptMove } from './_contract.mjs';
import { RETAIL, acctName, factsOf, hasFact, killUntil, ownerToken, srvEvents, standingExpr } from './_phase.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, seam, stageNow, stored, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;
export const SJORING = 'sjoring hard-heart', QUEST = 'fg_killbosses', TG_JOB = 'tg_diamonds';
export const FG_RANK = 8, TG_RANK = 1;
export const INFO = { job: '2775271151102611424', pay: '10883256021598227631', payUnasked: '2940914149935422219', diamond: '7662151753138117646' };
export const BOUNTY = 5000;
// The halls: the arrival spot beside each speaker's or boss's placed spot (as the matrix's goTo
// stands) and a ref of the hall a script line runs on (the plans' `via`).
export const HALL = {
  vivecFG: { name: 'Vivec, Guild of Fighters', at: [-833, -281, -489], via: 'in_velothismall_ndoor_01' },
  southWall: { name: 'Balmora, South Wall Cornerclub', at: [-162, 562, 19], via: 'rent_balmora_south_door' },
  ratInThePot: { name: 'Ald-ruhn, The Rat In The Pot', at: [251, 419, -246], via: 'in_redoran_hut_door_01' },
  muriel: { name: "Sadrith Mora, Dirty Muriel's Cornerclub", at: [-237, -493, 401], via: 'in_c_door_wood_square' },
};
export const BOSSES = [
  { npc: 'habasi', hall: 'southWall', ref: 'c:367742:0' },
  { npc: 'aengoth', hall: 'ratInThePot', ref: 'c:9442:0' },
  { npc: 'big helende', hall: 'muriel', ref: 'c:270619:0' },
];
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
/** Sjoring's lines want disposition 30: lifted by a logged seam when this character's is below. */
async function sjoringWarm(ctx, c) {
  const d = await dispositionOf(c, SJORING).catch(() => null);
  if (d !== null && d !== undefined && Number(d) < 30) {
    seam(ctx, c, `${SJORING}'s disposition ${d} lifted by ModDisposition ${30 - Number(d) + 5} (his lines want 30; persuasion is not driven)`);
    await c.cmd(`mwscript:${SJORING}:ModDisposition ${30 - Number(d) + 5}`);
    await ctx.sleep(2_000);
  }
}
/** A kills one boss in its hall; returns the fork the server opened for it (or null). */
async function killBoss(ctx, f, a, boss) {
  await a.waitFor(standingExpr(boss.npc), 120_000, `A sees ${boss.npc} in "${HALL[boss.hall].name}"`);
  const forks0 = srvEvents(ctx, 'phase.fork').length;
  const k = await killUntil(ctx, a, boss.npc, { dmg: 400, every: 1_500, budgetMs: 240_000 });
  assert.ok(k.n >= 0, `A never killed ${boss.npc} (${k.how}${k.why ? `: ${k.why}` : ''})`);
  await a.cmd('bounty:0'); // the murder's bounty: guards and the hall's Thieves are not the test
  const fork = srvEvents(ctx, 'phase.fork').slice(forks0).find((e) => String(e.refId).toLowerCase() === boss.npc) ?? null;
  const shared = srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === boss.npc).length;
  if (!fork) f.add(`A's fight with ${boss.npc} never forked (no phase.fork): the boss's death was not A's alone`);
  if (shared) f.add(`the shared world recorded ${shared} death(s) of ${boss.npc} (world.kill): one Fighter's contract killed her for everyone`);
  ctx.log(`ok: A killed ${boss.npc} (${k.n} blows, ${k.how}; fork ${fork ? fork.id : 'none'})`);
  return fork;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-11')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'kb', HALL.vivecFG.name);
  for (const c of [a, b]) await c.waitFor(standingExpr(SJORING), 180_000, `${c.name} sees ${SJORING} in "${HALL.vivecFG.name}"`);
  seam(ctx, a, `fighters guild rank ${FG_RANK} by the faction: hook (the line before Sjoring's contracts is the matrix's)`);
  await rank(ctx, a, 'fighters guild', FG_RANK);
  seam(ctx, b, `fighters guild rank ${FG_RANK} and thieves guild rank ${TG_RANK} by the faction: hook (a character in both guilds)`);
  await rank(ctx, b, 'fighters guild', FG_RANK);
  await rank(ctx, b, 'thieves guild', TG_RANK);
  await Promise.all([toughen(ctx, a, 4), toughen(ctx, b, 2)]);
  const goldB0 = await goldOf(b);

  // --- 1. A takes the contract.
  await sjoringWarm(ctx, a);
  const goldA0 = await goldOf(a);
  await converse(ctx, a, SJORING, [{ topic: 'thieves guild bosses', expectInfo: INFO.job }]);
  await reaches(a, QUEST, 10, `Sjoring's contract (INFO ${INFO.job})`);
  for (const until = Date.now() + 20_000; Date.now() < until && (await goldOf(a)) < goldA0 + BOUNTY;) await ctx.sleep(1_000);
  assert.ok((await goldOf(a)) >= goldA0 + BOUNTY, `A: the contract's ${BOUNTY} gold did not arrive (${goldA0} -> ${await goldOf(a)})`);
  if ((await stageNow(b, QUEST)) !== null) f.add(`A's contract reached B: B's ${QUEST} reads ${await stageNow(b, QUEST)}`);
  if ((await goldOf(b)) !== goldB0) f.add(`B's gold moved with A's contract (${goldB0} -> ${await goldOf(b)})`);
  ctx.log('ok: A holds the contract (10, the gold); B none');

  // --- 2. Habasi, with B in her hall.
  await moveTo(ctx, a, HALL.vivecFG, HALL.southWall);
  await moveTo(ctx, b, HALL.vivecFG, HALL.southWall);
  for (const c of [a, b]) await c.waitFor(standingExpr('habasi'), 120_000, `${c.name} sees habasi before A's fight`);
  const hpB0 = (await probeRow(b, 'habasi'))?.hp;
  const tallyB0 = String(await b.eval('window.omw.state.killCountOf||""'));
  const forks = [await killBoss(ctx, f, a, BOSSES[0])];
  await ctx.sleep(4_000);
  const onB = await probeRow(b, 'habasi');
  if (!onB || onB.dead) f.add(`habasi is ${onB ? 'dead' : 'gone'} on B's screen after A's kill: a Fighter's contract took the Thieves' officer from B's world`);
  else if (hpB0 !== undefined && onB.hp < hpB0) f.add(`habasi lost health on B's screen during A's fight (${hpB0} -> ${onB.hp})`);
  if (String(await b.eval('window.omw.state.killCountOf||""')) !== tallyB0) f.add(`B's kill tally moved for A's kill of habasi (${tallyB0} -> ${await b.eval('window.omw.state.killCountOf||""')})`);
  await converse(ctx, b, 'habasi', [{ topic: 'jobs' }, { topic: 'diamond', expectInfo: INFO.diamond }], { side: Math.PI });
  await reaches(b, TG_JOB, 10, `Habasi's diamond job for B after A killed her in A's world (INFO ${INFO.diamond})`);
  ctx.log('ok: Habasi, killed by A, still gave B (a Thief) the diamond job');

  // --- 3. the other two bosses, A alone.
  let from = HALL.southWall;
  for (const boss of BOSSES.slice(1)) {
    await moveTo(ctx, a, from, HALL[boss.hall]);
    from = HALL[boss.hall];
    forks.push(await killBoss(ctx, f, a, boss));
  }

  // --- 4. A's pay.
  await moveTo(ctx, a, from, HALL.vivecFG);
  await a.waitFor(standingExpr(SJORING), 120_000, `A sees ${SJORING} again`);
  const rankA0 = await rankOf(a, 'fighters guild');
  await sjoringWarm(ctx, a);
  await converse(ctx, a, SJORING, [{ topic: 'thieves guild bosses', expectInfo: INFO.pay }]);
  await reaches(a, QUEST, 100, `Sjoring's pay (INFO ${INFO.pay})`);
  for (const until = Date.now() + 20_000; Date.now() < until && (await rankOf(a, 'fighters guild')) <= rankA0;) await ctx.sleep(1_000);
  assert.ok((await rankOf(a, 'fighters guild')) > rankA0, `A's Fighters Guild rank did not rise with the pay (${rankA0})`);
  ctx.log(`ok: A finished ${QUEST} (100, rank ${rankA0} -> ${await rankOf(a, 'fighters guild')})`);

  // --- 5. B, a Fighter who never took the contract, asks Sjoring.
  await moveTo(ctx, b, HALL.southWall, HALL.vivecFG);
  await b.waitFor(standingExpr(SJORING), 120_000, `B sees ${SJORING}`);
  await sjoringWarm(ctx, b);
  const goldB1 = await goldOf(b);
  const r = await converse(ctx, b, SJORING, [{ topic: 'thieves guild bosses' }], { side: Math.PI });
  const hb = heard(r);
  if (hb.includes(INFO.payUnasked) || hb.includes(INFO.pay)) f.add(`Sjoring PAID B (INFO ${hb.find((i) => i === INFO.payUnasked || i === INFO.pay)}) for A's three kills: B's world has the Thieves' bosses dead`);
  else if (!hb.includes(INFO.job)) f.add(`Sjoring answered B's "thieves guild bosses" with ${hb.join(',') || 'nothing'}, not the job ${INFO.job}`);
  else {
    await reaches(b, QUEST, 10, `Sjoring's contract for B (INFO ${INFO.job})`);
    for (const until = Date.now() + 20_000; Date.now() < until && (await goldOf(b)) < goldB1 + BOUNTY;) await ctx.sleep(1_000);
    if ((await goldOf(b)) < goldB1 + BOUNTY) f.add(`B took the contract but its ${BOUNTY} gold did not arrive`);
  }
  if ((await rankOf(b, 'fighters guild')) !== FG_RANK) f.add(`B's Fighters Guild rank moved to ${await rankOf(b, 'fighters guild')} (A's pay reached B?)`);
  if ((await stageNow(a, QUEST)) !== 100) f.add(`B's question moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);
  ctx.log(`B asked Sjoring: INFO ${hb.join(',')}; ${QUEST} ${await stageNow(b, QUEST)}`);

  // --- 6. records, facts, relog.
  await ctx.sleep(6_000);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, QUEST), 100, `A's stored ${QUEST}`);
  assert.equal(storedStage(sb, TG_JOB), 10, `B's stored ${TG_JOB}`);
  const kills = (d, rec) => Number(Object.entries(d.kills ?? {}).find(([k]) => k.toLowerCase() === rec)?.[1] ?? 0);
  for (const boss of BOSSES) {
    if (kills(sa, boss.npc) < 1) f.add(`A's stored kill tally has no ${boss.npc}`);
    if (kills(sb, boss.npc) !== 0) f.add(`B's stored kill tally holds ${kills(sb, boss.npc)} ${boss.npc}: A's kill was credited to B`);
  }
  const token = await ownerToken(ctx);
  const [fa, fb] = [await factsOf(ctx, token, acctName(ctx, 'kb-a')), await factsOf(ctx, token, acctName(ctx, 'kb-b'))];
  for (const boss of BOSSES) {
    const cellKey = HALL[boss.hall].name.toLowerCase();
    const fork = forks.find((x) => x && String(x.refId).toLowerCase() === boss.npc);
    const refKey = fork?.refKey ?? boss.ref;
    if (!hasFact(fa, cellKey, refKey, 'dead')) f.add(`A holds no dead fact on ${boss.npc} (${cellKey} ${refKey})`);
    if (hasFact(fb, cellKey, refKey, 'dead')) f.add(`B holds a dead fact on ${boss.npc}: A's kill was written for B`);
  }
  [a, b] = await relogBoth(ctx, a, b, 'kb', boot);
  assert.equal(await stageNow(a, QUEST), 100, `A's ${QUEST} after the relog`);
  assert.equal(await stageNow(b, TG_JOB), 10, `B's ${TG_JOB} after the relog`);
  assert.ok((await rankOf(a, 'fighters guild')) > FG_RANK, "A came back without the pay's promotion");
  assert.equal(await rankOf(b, 'thieves guild'), TG_RANK, "B's Thieves Guild rank after the relog");
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check("the Fighters' contract on the Thieves Guild's bosses for two players");
  ctx.log("PASS: A killed the three Thieves Guild bosses in A's world and was paid and promoted; Habasi still gave B a Thief's job, and Sjoring offered B the contract, never A's pay");
}
