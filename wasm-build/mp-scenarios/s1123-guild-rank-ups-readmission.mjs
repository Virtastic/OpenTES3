// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1123: THE GUILDS' RANK-UPS AND A READMISSION FOR TWO PLAYERS. OT3-1030 (the full game for two
// players; the coverage map's row "Rank-ups (7) and readmissions (7): none" for the Fighters, Mages
// and Thieves Guilds). A promotion in Morrowind is the "advancement" topic: the line that raises
// the rank answers only when the faction's RankRequirement reads 3 (the next rank's favoured
// attributes, skills AND reputation met), and the lines before it refuse a member who falls short.
// In one world the rank is the character's: a member who qualifies is promoted, the one beside
// them who does not is refused by the same NPC at the same moment, and an expulsion and a
// readmission (the Thieves' "make amends", a fine and the ExpThievesGuild count) are the expelled
// character's alone.
// The ids, read from Morrowind.esm (pinned by server/test/s1123plan.test.ts), all in Balmora:
//   Fighters, Eydis Fire-Eye (rank 7), "Balmora, Guild of Fighters": raise 1378729702645021565
//        (RankRequirement 3: PCRaiseRank); refusals 1056415252841031382 / 3175629439143964105 /
//        2083432752205215749 (RankRequirement 0 / 1 / 2).
//   Mages, Ranis Athrys (rank 7), "Balmora, Guild of Mages": raise 13223869023728562 (a rank-1
//        mage pays no dues yet; the dues lines want PC rank 3); refusals 107193086989225800 /
//        4019180222525518104 / 19832237922992719418.
//   Thieves, Habasi (rank 8), "Balmora, South Wall Cornerclub": raise 26171111263194021999;
//        refusals 15847243611060214429 / 1529322178139754522 / 256993512447710148. "make amends"
//        (expelled, ExpThievesGuild 0, gold >= 1000) = 25008450318337230, a Pay/Nevermind menu;
//        choice 1 = 231882382698622131: 1000 gold, PCClearExpelled, ExpThievesGuild + 1.
// What it proves:
//   1. Both are rank 1 in all three guilds (SEAM: faction:, the joins are s480/s481/s489's). A meets
//      the next rank of each (SEAMS, logged: both favoured attributes 50, the first favoured skill
//      20, +5 reputation by ModPCFacRep); B does not (reputation 0 of the 5 it needs).
//   2. In each hall both ask the guild's officer "advancement" AT ONCE (a conversation is not a
//      lock, OT3-155): A is answered by the raise and reads rank 2; B by a refusal and stays at 1.
//   3. B is expelled from the Thieves Guild (SEAM: the factionexpel: hook, PCExpell's effect, s841);
//      A stays a member and Habasi still answers A as one (a refusal for rank 3, never an
//      expelled member's line).
//   4. B makes amends by the real menu (1000 gold given first: SEAM) and is readmitted: not
//      expelled, 1000 gold less, its ExpThievesGuild 1; A's gold and ExpThievesGuild do not move.
//   5. B, readmitted, qualifies (SEAMS as A's) and Habasi promotes B to rank 2; A's ranks stay 2.
//   6. The stored records (players.db) and a fresh login of both keep every rank, B's readmission
//      and the ExpThievesGuild count of each.
// The trips between the three halls are PositionCell seams on a ref of each hall (the matrix
// plans' via), as s495's.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Balmora, Guild of Fighters" is a valid ?start= cell
// (s436, s489); the factions mirror reads "<rank>|<reputation>|<expelled>" (quests.lua
// factionFingerprint) with the faction: hook's 1 = joined; a fresh character's reputation in a
// guild it joined by the hook is 0.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, factionexpel:, setskill:, mwscript:).
// Unrun at commit time.
import assert from 'node:assert/strict';
import { STEP, factionOf, globalOf } from './_journey.mjs';
import { goldOf } from './_dialogue.mjs';
import { scriptMove } from './_contract.mjs';
import { RETAIL, standingExpr } from './_phase.mjs';
import { MARKS, converse, findings, pair, relogBoth, runLine, seam, stored } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

// Each guild: its officer and hall (the arrival spot beside the officer's placed spot; `via` a ref
// of the hall a script line runs on), the next rank's favoured attributes and first favoured
// skill (the FACT record), and the advancement lines.
export const GUILDS = {
  fighters: {
    faction: 'fighters guild', name: 'Fighters Guild', npc: 'eydis fire-eye', attrs: ['SetStrength', 'SetEndurance'], skill: 'axe',
    hall: { name: 'Balmora, Guild of Fighters', at: [321, 28, 150], via: 'in_hlaalu_door' },
    raise: '1378729702645021565', refuse: ['1056415252841031382', '3175629439143964105', '2083432752205215749'],
  },
  mages: {
    faction: 'mages guild', name: 'Mages Guild', npc: 'ranis athrys', attrs: ['SetIntelligence', 'SetWillpower'], skill: 'alchemy',
    hall: { name: 'Balmora, Guild of Mages', at: [-485, -44, -236], via: 'in_hlaalu_loaddoor_01' },
    raise: '13223869023728562', refuse: ['107193086989225800', '4019180222525518104', '19832237922992719418'],
  },
  thieves: {
    faction: 'thieves guild', name: 'Thieves Guild', npc: 'habasi', attrs: ['SetAgility', 'SetPersonality'], skill: 'marksman',
    hall: { name: 'Balmora, South Wall Cornerclub', at: [-162, 562, 19], via: 'rent_balmora_south_door' },
    raise: '26171111263194021999', refuse: ['15847243611060214429', '1529322178139754522', '256993512447710148'],
  },
};
export const AMENDS = { menu: '25008450318337230', paid: '231882382698622131', fine: 1000, global: 'ExpThievesGuild' };
const ORDER = ['fighters', 'mages', 'thieves'];

const re = (h) => new RegExp(`^${h.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
/** The factions mirror of one guild: { rank, rep, expelled } (rank 0 = not a member). */
async function standing(c, faction) {
  const f = await factionOf(c, faction);
  if (f === undefined || f === null || String(f) === '') return { rank: 0, rep: 0, expelled: false };
  const [rank, rep, expelled] = String(f).split('|');
  return { rank: Number(rank) || 0, rep: Number(rep) || 0, expelled: expelled === 'true' };
}
const heard = (r) => [r?.info, ...((r?.responses ?? []).map((x) => x?.info))].filter(Boolean).map(String);
async function until(ctx, ms, pred) {
  for (const end = Date.now() + ms; Date.now() < end;) { if (await pred()) return true; await ctx.sleep(1_000); }
  return pred();
}

async function moveTo(ctx, c, from, to) {
  const [x, y, z] = to.at;
  seam(ctx, c, `from "${from.name}" to "${to.name}" by PositionCell (the walk across Balmora is not played)`);
  await scriptMove(ctx, c, from.via, `Player->PositionCell ${x} ${y} ${z} 0 "${to.name}"`, re(to), `placed in ${to.name}`);
}

/** The next rank's requirements, met by hooks (each logged): what the rank plans' seams do. */
async function qualify(ctx, c, g, via) {
  seam(ctx, c, `${g.faction}'s next rank met by hooks: ${g.attrs.join(' and ')} 50, setskill ${g.skill} 20, ModPCFacRep 5 (the training and the contracts are not played)`);
  for (const a of g.attrs) await runLine(ctx, c, via, `Player->${a} 50`);
  await c.cmd(`setskill:${g.skill}:20`);
  const rep0 = (await standing(c, g.faction)).rep;
  await runLine(ctx, c, via, `Player->ModPCFacRep 5 "${g.name}"`);
  assert.ok(await until(ctx, STEP, async () => (await standing(c, g.faction)).rep >= rep0 + 5), `${c.name}: ${g.faction} reputation did not rise by 5 (${rep0} -> ${(await standing(c, g.faction)).rep})`);
}

/** Both ask the officer "advancement" at once: A is raised, B refused. */
async function promoteA(ctx, f, a, b, g) {
  const [ra0, rb0] = [(await standing(a, g.faction)).rank, (await standing(b, g.faction)).rank];
  const [rA, rB] = await Promise.all([
    converse(ctx, a, g.npc, [{ topic: 'advancement', expectInfo: g.raise }], { side: 0 }),
    converse(ctx, b, g.npc, [{ topic: 'advancement' }], { side: Math.PI }),
  ]);
  assert.ok(await until(ctx, STEP, async () => (await standing(a, g.faction)).rank === ra0 + 1),
    `A: ${g.npc}'s raise (INFO ${g.raise}) did not lift A's ${g.faction} rank ${ra0} (now ${(await standing(a, g.faction)).rank}; heard ${heard(rA).join(',')})`);
  await ctx.sleep(5_000);
  const hb = heard(rB);
  if (hb.includes(g.raise)) f.add(`${g.npc} answered B with the raise (INFO ${g.raise}) though B's reputation is below the next rank's: the rank requirement read another character's state`);
  else if (!hb.some((i) => g.refuse.includes(i))) f.add(`${g.npc} answered B's "advancement" with ${hb.join(',') || 'nothing'}, none of the refusals ${g.refuse.join('/')}`);
  const rb1 = (await standing(b, g.faction)).rank;
  if (rb1 !== rb0) f.add(`B's ${g.faction} rank moved ${rb0} -> ${rb1} when A was promoted`);
  ctx.log(`ok: ${g.faction}: A ${ra0} -> ${(await standing(a, g.faction)).rank} (INFO ${g.raise}); B refused (INFO ${hb.join(',')}), still ${rb1}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  const FG = GUILDS.fighters, MG = GUILDS.mages, TG = GUILDS.thieves;
  let { a, b, boot } = await pair(ctx, 'pr', FG.hall.name);

  // --- 1. members of all three; A qualifies for each next rank, B does not.
  for (const c of [a, b]) {
    seam(ctx, c, 'rank 1 in the Fighters, Mages and Thieves Guilds by the faction: hook (the joins are s480, s481 and s489)');
    for (const k of ORDER) {
      await c.cmd(`faction:${GUILDS[k].faction}:1`);
      assert.ok(await until(ctx, STEP, async () => (await standing(c, GUILDS[k].faction)).rank === 1), `${c.name} is not ${GUILDS[k].faction} rank 1 after the faction: hook`);
    }
  }
  for (const k of ORDER) await qualify(ctx, a, GUILDS[k], FG.hall.via);
  for (const k of ORDER) {
    const s = await standing(b, GUILDS[k].faction);
    assert.ok(s.rep < 5, `B already has ${s.rep} ${GUILDS[k].faction} reputation: B would qualify and the refusal proves nothing`);
  }
  const goldA0 = await goldOf(a);
  const expA0 = Number(await globalOf(a, AMENDS.global) ?? 0);

  // --- 2. the three promotions, both at the officer at once.
  for (const [i, k] of ORDER.entries()) {
    const g = GUILDS[k];
    if (i > 0) { const from = GUILDS[ORDER[i - 1]].hall; await moveTo(ctx, a, from, g.hall); await moveTo(ctx, b, from, g.hall); }
    for (const c of [a, b]) await c.waitFor(standingExpr(g.npc), 120_000, `${c.name} sees ${g.npc} in "${g.hall.name}"`);
    await promoteA(ctx, f, a, b, g);
  }

  // --- 3. B expelled from the Thieves Guild; A is still a member and spoken to as one.
  seam(ctx, b, `expelled from the ${TG.faction} by the factionexpel: hook (what PCExpell does: a crime against a member is not played)`);
  await b.cmd(`factionexpel:${TG.faction}`);
  assert.ok(await until(ctx, STEP, async () => (await standing(b, TG.faction)).expelled), `B is not expelled from ${TG.faction} after the hook (${JSON.stringify(await standing(b, TG.faction))})`);
  await ctx.sleep(4_000);
  const sa = await standing(a, TG.faction);
  if (sa.expelled || sa.rank !== 2) f.add(`B's expulsion moved A's ${TG.faction} standing: ${JSON.stringify(sa)}`);
  const ra = await converse(ctx, a, TG.npc, [{ topic: 'advancement' }]);
  if (!heard(ra).some((i) => TG.refuse.includes(i))) f.add(`Habasi answered A (rank 2, short of rank 3's reputation) with ${heard(ra).join(',') || 'nothing'}, not a member's refusal: B's expulsion reached A`);

  // --- 4. B makes amends.
  const goldB0 = await goldOf(b);
  seam(ctx, b, `${AMENDS.fine} gold by AddItem (the fine is earned in play)`);
  await runLine(ctx, b, TG.hall.via, `Player->AddItem gold_001 ${AMENDS.fine}`);
  assert.ok(await until(ctx, STEP, async () => (await goldOf(b)) >= goldB0 + AMENDS.fine), `B: the ${AMENDS.fine} gold did not arrive`);
  await converse(ctx, b, TG.npc, [{ topic: 'make amends', expectInfo: AMENDS.menu }, { choice: 1, expectInfo: AMENDS.paid }]);
  assert.ok(await until(ctx, STEP, async () => !(await standing(b, TG.faction)).expelled), `B is still expelled after paying Habasi (INFO ${AMENDS.paid})`);
  assert.equal(await goldOf(b), goldB0, `B's fine: gold ${goldB0} + ${AMENDS.fine} given, ${await goldOf(b)} after paying (expected ${goldB0})`);
  assert.ok(await until(ctx, STEP, async () => Number(await globalOf(b, AMENDS.global) ?? 0) === 1), `B's ${AMENDS.global} is ${await globalOf(b, AMENDS.global)}, not 1`);
  if (Number(await globalOf(a, AMENDS.global) ?? 0) !== expA0) f.add(`B's readmission moved A's ${AMENDS.global} (${expA0} -> ${await globalOf(a, AMENDS.global)})`);
  if ((await goldOf(a)) !== goldA0) f.add(`A's gold moved during B's fine (${goldA0} -> ${await goldOf(a)})`);
  ctx.log(`ok: B was readmitted to the ${TG.faction} (rank ${(await standing(b, TG.faction)).rank}, ${AMENDS.global} 1); A untouched`);

  // --- 5. B, readmitted, qualifies and is promoted; A's ranks stay.
  await qualify(ctx, b, TG, TG.hall.via);
  const rb0 = (await standing(b, TG.faction)).rank;
  await converse(ctx, b, TG.npc, [{ topic: 'advancement', expectInfo: TG.raise }], { side: Math.PI });
  assert.ok(await until(ctx, STEP, async () => (await standing(b, TG.faction)).rank === rb0 + 1), `B: Habasi's raise did not lift B's rank ${rb0}`);
  for (const k of ORDER) if ((await standing(a, GUILDS[k].faction)).rank !== 2) f.add(`A's ${GUILDS[k].faction} rank is ${(await standing(a, GUILDS[k].faction)).rank} after B's promotion, not 2`);

  // --- 6. the stored records and a fresh login.
  await ctx.sleep(6_000);
  const want = { a: { fighters: 2, mages: 2, thieves: 2 }, b: { fighters: 1, mages: 1, thieves: 2 } };
  const docs = { a: await stored(ctx, MARKS.a), b: await stored(ctx, MARKS.b) };
  for (const who of ['a', 'b']) {
    for (const k of ORDER) {
      const s = Object.entries(docs[who].factions ?? {}).find(([id]) => id.toLowerCase() === GUILDS[k].faction)?.[1];
      assert.equal(Number(s?.rank ?? 0), want[who][k], `${who.toUpperCase()}'s stored ${GUILDS[k].faction} rank (${JSON.stringify(s)})`);
      assert.ok(!s?.expelled, `${who.toUpperCase()}'s stored ${GUILDS[k].faction} membership reads expelled`);
    }
  }
  const storedExp = (d) => Number(Object.entries(d.globals ?? {}).find(([n]) => n.toLowerCase() === AMENDS.global.toLowerCase())?.[1] ?? 0);
  assert.equal(storedExp(docs.b), 1, `B's stored ${AMENDS.global}`);
  if (storedExp(docs.a) !== expA0) f.add(`A's stored ${AMENDS.global} reads ${storedExp(docs.a)}`);
  [a, b] = await relogBoth(ctx, a, b, 'pr', boot);
  for (const [c, who] of [[a, 'a'], [b, 'b']]) {
    for (const k of ORDER) {
      const s = await standing(c, GUILDS[k].faction);
      assert.equal(s.rank, want[who][k], `${c.name}'s ${GUILDS[k].faction} rank after the relog`);
      assert.equal(s.expelled, false, `${c.name} came back expelled from ${GUILDS[k].faction}`);
    }
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the guild rank-ups and the Thieves\' readmission for two players');
  ctx.log('PASS: three guild officers promoted the qualified member and refused the other at the same moment; an expulsion and a readmission stayed the expelled character\'s; the records and a relog kept every rank');
}
