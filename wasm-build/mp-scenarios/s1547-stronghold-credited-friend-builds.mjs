// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1547: A FRIEND CREDITED THE STRONGHOLD STAGE BUILDS THEIR OWN STRONGHOLD (OT3-1063 finding 097,
// OT3-1551 ae013b032). s1183 plays the Redoran stronghold for one builder; here B is in A's PARTY
// when A pays Galsa Gindu. Party credit moves B to HR_Stronghold 50 (adjacent, both at 10). Galsa's
// line starts Strong_Build_Start_R for whoever hears it; before the fix the credited member never had
// it, so B's stronghold was never built and the quest stuck at 50. The scanner now lists the stage's
// quest-driver scripts and party credit starts them on the member's engine (ClientScriptStart) and
// keeps them on the character (doc.scripts).
// What it proves (both Redoran rank 5, a party, in Galsa Gindu's House):
//   1. Both take "stronghold" by real clicks (HR_Stronghold 10).
//   2. A invites B, B accepts: a party of two.
//   3. A pays (contract by give:, 5000 drakes by an AddItem line: SEAMS): A reaches 50 by the line,
//      B reaches 50 by party credit; the server logs quest.party_credit_scripts naming B with
//      strong_build_start_r, and B's stored record keeps it in scripts.
//   4. Only B rests, day by day (rest:24, B's personal clock): B's OWN Strong_Build_Start_R writes
//      HR_Stronghold 55 and Stronghold 1 for B. A never rests, so A's 55 (if any) can only come from
//      party credit of B's stage, after B's.
//   5. B's stored record: HR_Stronghold 55, Stronghold 1. No Lua error.
// THE SEAMS (logged): Redoran rank 5 (faction:), the contract (give:), the drakes (mwscript:), the
// days (rest:24). Short: no site trip (s1183 plays the site). RETAIL DATA + the scanner's tables
// (stageScripts) + managed peer + TEST_HOOKS; peer rebuild with ae013b032. Unrun at commit time
// (node --check and server/test/s1547plan.test.ts only).
import assert from 'node:assert/strict';
import { countOf, give, mirror, pick } from './_journey.mjs';
import { goldOf } from './_dialogue.mjs';
import { RETAIL, scriptClassesEnv, srvEvents, standingExpr } from './_phase.mjs';
import { MARKS, converse, findings, pair, reaches, runLine, seam, stageNow, stageWithin, stored, storedGlobal, storedStage } from './_trib.mjs';
import { HOUSE, INFO, REDORAN } from './s1183-redoran-stronghold-built-for-one.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

export const SCRIPT = 'strong_build_start_r';
const CONTRACT = 'bk_stronghold_c_hlaalu', GLOBAL = 'stronghold';
const STEP = 60_000;
const acct = (ctx, label) => `${label}-${ctx.runId}`;
const timeOf = async (c) => JSON.parse(await c.eval('window.omw.state.gameTime||"{}"'));
const globalNow = async (c, name) => pick(await mirror(c, 'globalVars'), name) ?? null;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-5,9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  const { a, b } = await pair(ctx, 'sc', HOUSE.name);
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(REDORAN.giver), 180_000, `${c.name} sees Galsa Gindu in "${HOUSE.name}"`);
    seam(ctx, c, `${REDORAN.faction} rank ${REDORAN.rank} (Kinsman) by the faction: hook`);
    await c.cmd(`faction:${REDORAN.faction}:${REDORAN.rank}`);
    await c.waitFor(`(function(){var f=JSON.parse(window.omw.state.factions||"{}");for(var k in f)if(k.toLowerCase()==="redoran")return Number(String(f[k]).split("|")[0])>=${REDORAN.rank};return false;})()`, 30_000, `${c.name} is Redoran rank ${REDORAN.rank}`);
  }

  // --- 1. both take the quest.
  await converse(ctx, a, REDORAN.giver, [{ topic: 'stronghold', expectInfo: INFO.take }]);
  await converse(ctx, b, REDORAN.giver, [{ topic: 'stronghold', expectInfo: INFO.take }], { side: Math.PI });
  for (const c of [a, b]) await reaches(c, REDORAN.quest, 10, `Galsa's "stronghold" (INFO ${INFO.take})`);

  // --- 2. the party.
  await a.eval("window.omw.state.socialResult = ''; 'cleared'");
  await a.cmd(`social:PartyInvite:${acct(ctx, 'sc-b')}`);
  await a.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'PartyInvite'`, STEP, 'the party invite was answered');
  assert.ok(JSON.parse(await a.eval('window.omw.state.socialResult')).ok, 'PartyInvite refused');
  await b.waitFor(`JSON.parse(window.omw.state.partyInvites||'[]').length > 0`, STEP, 'B got the invite');
  await b.cmd(`social:PartyAccept:${JSON.parse(await b.eval("window.omw.state.partyInvites||'[]'"))[0].acct}`);
  for (const c of [a, b]) await c.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length === 2`, STEP, `${c.name} sees a party of two`);

  // --- 3. A pays; B is credited 50 and the build timer.
  seam(ctx, a, `${CONTRACT} by give: (Duke Dren's contract is not played)`);
  await give(ctx, a, CONTRACT, 1);
  seam(ctx, a, '5000 drakes by "Player->AddItem gold_001 5000" (mwscript:)');
  const had = await goldOf(a);
  await runLine(ctx, a, REDORAN.giver, 'Player->AddItem gold_001 5000');
  for (const until = Date.now() + 30_000; (await goldOf(a)) < had + 5000 && Date.now() < until;) await ctx.sleep(1_000);
  const sent0 = srvEvents(ctx, 'quest.party_credit_scripts').length;
  await converse(ctx, a, REDORAN.giver, [{ topic: 'stronghold', expectInfo: INFO.payMenu }, { choice: 1, expectInfo: INFO.paid }]);
  await reaches(a, REDORAN.quest, 50, `paying Galsa (INFO ${INFO.paid})`);
  await reaches(b, REDORAN.quest, 50, "party credit of A's payment (B stood beside A)");
  assert.equal(await countOf(b, CONTRACT), 0, 'B holds a contract');
  const sent = srvEvents(ctx, 'quest.party_credit_scripts').slice(sent0)
    .filter((e) => String(e.questId).toLowerCase() === REDORAN.quest && (e.scripts ?? []).includes(SCRIPT));
  if (!sent.some((e) => String(e.to ?? '').startsWith('sc-b') || e.to === b.name)) f.add(`no quest.party_credit_scripts naming B with ${SCRIPT}: ${JSON.stringify(sent)}`);
  await ctx.sleep(3_000);
  const sb0 = await stored(ctx, MARKS.b);
  if (!(sb0.scripts ?? []).map((s) => String(s).toLowerCase()).includes(SCRIPT)) f.add(`B's stored scripts lack ${SCRIPT}: ${JSON.stringify(sb0.scripts)}`);
  ctx.log('ok: A paid (50); B credited 50 and the build timer');

  // --- 4. only B rests: B's own timer builds B's stronghold.
  const ta0 = await timeOf(a);
  let days = 0;
  for (; days < 8 && !(await stageWithin(b, REDORAN.quest, 55, 1_000)); days++) {
    const t0 = await timeOf(b);
    seam(ctx, b, `a day passes by rest:24 (day ${days + 1}; B's personal clock)`);
    await b.cmd('rest:24');
    for (const until = Date.now() + 30_000; Date.now() < until;) {
      const t1 = await timeOf(b);
      if (`${t1.month}/${t1.day}` !== `${t0.month}/${t0.day}`) break;
      await ctx.sleep(1_000);
    }
    await ctx.sleep(3_000);
  }
  if (!(await stageWithin(b, REDORAN.quest, 55, 30_000))) {
    f.add(`${SCRIPT} did not finish on B's client after ${days} days (HR_Stronghold ${await stageNow(b, REDORAN.quest)}, Stronghold ${await globalNow(b, GLOBAL)}): the credited build timer did not run`);
  } else {
    if (Number(await globalNow(b, GLOBAL)) !== 1) f.add(`B's Stronghold is ${await globalNow(b, GLOBAL)} after B's 55, not 1`);
    ctx.log(`ok: B's own timer wrote 55 after ${days} of B's days`);
  }
  const ta1 = await timeOf(a);
  if (Number.isFinite(ta1.abs) && Number.isFinite(ta0.abs) && ta1.abs - ta0.abs > 12) f.add(`A's clock moved ${(ta1.abs - ta0.abs).toFixed(1)} h on B's rests`);
  ctx.log(`A after B's rests: HR_Stronghold ${await stageNow(a, REDORAN.quest)}, Stronghold ${await globalNow(a, GLOBAL)} (55 only by party credit of B's stage)`);

  // --- 5. stored.
  await ctx.sleep(6_000);
  const sb = await stored(ctx, MARKS.b);
  if (storedStage(sb, REDORAN.quest) !== 55) f.add(`B's stored ${REDORAN.quest} is ${storedStage(sb, REDORAN.quest)}, not 55`);
  if (Number(storedGlobal(sb, GLOBAL)) !== 1) f.add(`B's stored Stronghold is ${storedGlobal(sb, GLOBAL)}, not 1`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('a credited friend builds their own stronghold');
  ctx.log("PASS: B, credited HR_Stronghold 50 by A's payment in a party, ran the build timer on B's own days and reached 55 with Stronghold 1");
}
