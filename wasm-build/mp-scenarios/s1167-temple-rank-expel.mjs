// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1167: A TEMPLE PROMOTION, AN EXPULSION AND A READMISSION, FOR TWO PLAYERS AT ONE STEWARD. Ticket
// OT3-1030 (the full-game map: "Rank-ups (7) and readmissions (7): none", the Temple's). A faction
// rank, its reputation and the expelled flag are per character; the "advancement" and "join the
// temple" lines read them through the speaker's filters (RankRequirement, PCExpelled), so one
// steward answers two members differently at the same moment. The ids, read from Morrowind.esm
// (pinned by server/test/s1167plan.test.ts), Tuls Valen (Ald-ruhn, Temple; Temple rank 8):
//   rank:  "advancement" with RankRequirement 3 (every requirement of the next rank met) = INFO
//          819843582566224524: PCRaiseRank. RankRequirement 0..2 answer with lines that write nothing.
//          A's requirements for the second rank (the matrix's rank:temple seams: the two favoured
//          attributes at 30, a favoured skill at 10, reputation 5) are met by hooks: SEAMS.
//   expel: Player->PCExpell "Temple" (mwscript: SEAM, the crime against the faction is not played).
//   back:  "join the temple" while expelled = 11604232702047821458, the menu 3 / 4; choice 3 =
//          259773258536220260: PCClearExpelled.
// Steps:
//   1. both are Temple members at the first rank (faction: SEAM; s484 plays the join).
//   2. A meets the second rank's requirements (SEAMS) and asks "advancement": A rises. B, beside
//      A, asks the same: B is answered without PCRaiseRank and keeps its rank (FINDING otherwise:
//      A's standing with the Temple was B's).
//   3. A is expelled (SEAM): B is still a member in good standing (FINDING otherwise).
//   4. A asks Tuls to be forgiven: readmitted at its rank. B unmoved.
//   5. both relog with fresh browsers: the engine's faction state and the server's stored
//      record (rank, expelled) are each one's own.
// THE HOOKS: faction:, setskill:, mwscript: (attributes, ModPCFacRep, PCExpell), bot: (dialogue).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a fresh ?start= character misses the second rank's
// reputation (0 of 5) so B's "advancement" is not the raise; the expel hook's flag reaches the
// factions mirror (s710 reads it the same way).
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, standingExpr } from './_phase.mjs';
import { factionOf } from './_journey.mjs';
import { MARKS, converse, findings, pair, relogBoth, seam, stored } from './_trib.mjs';
import { pick } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
export const CELL = 'Ald-ruhn, Temple';
export const TULS = 'tuls valen';
export const FACTION = 'temple';
export const INFO = { raise: '819843582566224524', forgive: '11604232702047821458', cleared: '259773258536220260' };
/** The second rank's requirements, as the matrix planner's rank:temple step names them. */
export const NEEDS = { attributes: { personality: 30, intelligence: 30 }, skills: { unarmored: 10 }, reputation: 5 };
const ATTR = { personality: 'SetPersonality', intelligence: 'SetIntelligence' };

/** { rank, rep, expelled } from the factions mirror ("rank|reputation|expelled"), or null. */
export async function standing(c) {
  const v = await factionOf(c, FACTION);
  if (v === undefined || v === null || String(v) === '') return null;
  const [rank, rep, exp] = String(v).split('|');
  return { rank: Number(rank) || 0, rep: Number(rep) || 0, expelled: exp === 'true' };
}
const said = (s) => JSON.stringify(s);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,6')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'trk', CELL);

  // --- 1. both members at the first rank.
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(TULS), 180_000, `${c.name} sees ${TULS} in "${CELL}"`);
    seam(ctx, c, 'a Temple member at the first rank by the faction: hook (s484 plays the real join)');
    await c.cmd(`faction:${FACTION}:1`);
    for (const until = Date.now() + 30_000; Date.now() < until && !(await standing(c));) await ctx.sleep(500);
    assert.ok(await standing(c), `${c.name} is not a Temple member after the faction: hook`);
  }
  const s0 = { a: await standing(a), b: await standing(b) };
  ctx.log(`standing at the start: A ${said(s0.a)}, B ${said(s0.b)}`);

  // --- 2. A's promotion; B asks the same.
  for (const [attr, v] of Object.entries(NEEDS.attributes)) {
    seam(ctx, a, `${attr} ${v} (mwscript ${ATTR[attr]})`);
    await a.cmd(`mwscript:${TULS}:Player->${ATTR[attr]} ${v}`);
  }
  for (const [skill, v] of Object.entries(NEEDS.skills)) { seam(ctx, a, `${skill} ${v} (setskill:)`); await a.cmd(`setskill:${skill}:${v}`); }
  seam(ctx, a, `Temple reputation +${NEEDS.reputation} (mwscript ModPCFacRep)`);
  await a.cmd(`mwscript:${TULS}:Player->ModPCFacRep ${NEEDS.reputation} "Temple"`);
  for (const until = Date.now() + 20_000; Date.now() < until && (await standing(a)).rep < s0.a.rep + NEEDS.reputation;) await ctx.sleep(1_000);
  await converse(ctx, a, TULS, [{ topic: 'advancement', expectInfo: INFO.raise }], { side: 0 });
  for (const until = Date.now() + 20_000; Date.now() < until && (await standing(a)).rank <= s0.a.rank;) await ctx.sleep(1_000);
  const s1a = await standing(a);
  assert.ok(s1a.rank > s0.a.rank, `A's Temple rank did not rise with "advancement" (${said(s0.a)} -> ${said(s1a)}): PCRaiseRank of INFO ${INFO.raise}`);
  ctx.log(`ok: A was promoted (${s0.a.rank} -> ${s1a.rank})`);
  await ctx.sleep(4_000);
  const r = await converse(ctx, b, TULS, [{ topic: 'advancement' }], { side: Math.PI });
  await ctx.sleep(4_000);
  const s1b = await standing(b);
  if (String(r.info) === INFO.raise || s1b.rank !== s0.b.rank) f.add(`B, with none of the second rank's requirements, was answered ${r.info} and stands ${said(s1b)} (was ${said(s0.b)}): A's standing was B's`);
  else ctx.log(`ok: B was answered ${r.info} and keeps rank ${s1b.rank}`);
  if (s1b.rep !== s0.b.rep) f.add(`B's Temple reputation moved with A's (${s0.b.rep} -> ${s1b.rep})`);

  // --- 3. A expelled.
  seam(ctx, a, 'expelled from the Temple by mwscript PCExpell (the crime against the faction is not played)');
  await a.cmd(`mwscript:${TULS}:Player->PCExpell "Temple"`);
  for (const until = Date.now() + 20_000; Date.now() < until && !(await standing(a)).expelled;) await ctx.sleep(1_000);
  assert.ok((await standing(a)).expelled, `A is not expelled after PCExpell (${said(await standing(a))})`);
  await ctx.sleep(4_000);
  if ((await standing(b)).expelled) f.add(`B is expelled from the Temple after A's expulsion (${said(await standing(b))})`);
  else ctx.log('ok: A is expelled, B is not');

  // --- 4. A forgiven.
  await converse(ctx, a, TULS, [{ topic: 'join the temple', expectInfo: INFO.forgive }, { choice: 3, expectInfo: INFO.cleared }], { side: 0 });
  for (const until = Date.now() + 20_000; Date.now() < until && (await standing(a)).expelled;) await ctx.sleep(1_000);
  const s2a = await standing(a);
  assert.ok(!s2a.expelled, `A is still expelled after "join the temple", choice 3 (INFO ${INFO.cleared}: PCClearExpelled)`);
  if (s2a.rank !== s1a.rank) f.add(`A came back into the Temple at rank ${s2a.rank}, not the ${s1a.rank} it was expelled at`);
  ctx.log(`ok: A was readmitted (${said(s2a)})`);
  const s2b = await standing(b);
  if (s2b.expelled || s2b.rank !== s0.b.rank) f.add(`B's standing moved with A's readmission (${said(s2b)})`);

  // --- 5. fresh logins, the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'trk', boot);
  const back = { a: await standing(a), b: await standing(b) };
  ctx.log(`standing after the relog: A ${said(back.a)}, B ${said(back.b)}`);
  assert.deepEqual([back.a?.rank, back.a?.expelled], [s2a.rank, false], 'A came back at another Temple standing');
  assert.deepEqual([back.b?.rank, back.b?.expelled], [s0.b.rank, false], 'B came back at another Temple standing');
  for (const [who, m, want] of [['A', MARKS.a, s2a], ['B', MARKS.b, s0.b]]) {
    const d = pick((await stored(ctx, m)).factions ?? {}, FACTION);
    ctx.log(`stored ${who}: ${said(d)}`);
    assert.ok(d, `the server's record of ${who} holds no Temple membership`);
    if (d.expelled === true) f.add(`the server's record of ${who} is expelled from the Temple`);
    if (Number(d.rank) !== want.rank) f.add(`the server's record of ${who} holds Temple rank ${d.rank}, the engine ${want.rank}`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('a Temple promotion, expulsion and readmission for two players');
  ctx.log("PASS: one steward promoted, saw expelled and forgave A while B's rank and standing stayed B's own; the records and a relog kept both");
}
