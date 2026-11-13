// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s445: MAIN-QUEST KILL GATE, PART 1: DAGOTH GARES' ONDEATH FOR TWO PLAYERS AT DIFFERENT STAGES
// (OT3-438; audit quests-main-and-factions.md #15 S3, trace T5, journey #11). Gares' own script
// (CorprusOnPC, on him in Ilunibi, Soul's Rattle) says, on OnDeath: player->AddSpell "Corprus",
// Journal A2_2_6thHouse 50. With script classes OFF every client runs it, so both engines read the
// death; the server must give the consequence to the KILLER only (OT3-292/319, killEffectCheck =
// "enforce"). s223 does the same for a Telvanni rat and s430 for a writ target; nothing covered
// the main quest's first big gate, where the wrong answer gives a bystander a disease and a
// journal stage they never earned.
//
// A is on the quest at stage 5 (what Caius's "orders" write when Gares is enabled); B has no
// entry (stage 0). Both stand in Soul's Rattle, B beside A, no party.
//   1. A kills Gares with real blows (hitn: relay hook); the server logs world.kill for him.
//   2. A's engine journal reaches A2_2_6thHouse 50 and A's stored spellbook gets "corprus".
//   3. THE SERVER'S RECORDS (players.db): A: stage 50 + corprus; B: no A2_2_6thHouse entry and no
//      corprus; B's engine reads no stage 50 either after a settle (or the report was refused:
//      quest.kill_effect_bystander lines, all mode=enforce, none from A).
//   4. The kill tally is A's alone (OT3-319).
// Part 2 (the Heart of Lorkhan, in turn) is s446.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - "Ilunibi, Soul's Rattle" is a valid ?start= cell; snapto: to Gares' placed position
//     (4159,4786,12223) lands on a floor there (the cell is tall).
//   - Gares' ForceGreeting opens a dialogue window on arrival: closeWindows() ends it.
//   - two level-1 characters with +180 health survive Gares and the ash creatures nearby long
//     enough for A to land the blows; a death is reported as such.
//   - the managed peer simulates the cell (puppetedActors > 0), as in s223.
// SERVER CONFIG: [sharing] scriptClasses = false, killEffectCheck = "enforce" (the default is
// "observe": under which step 3 is expected to FAIL; that is the open decision OT3-409), the
// scanner's real tables, [rules] respawnCellKey = "".
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, deadExpr, hitUntil, realTables, srvEvents, waitSrv } from './_phase.mjs';
import { STEP, LONG, barsOf, docByGlobal, hasExpr, pick, stageOf, toughen } from './_journey.mjs';
import { closeWindows, snapTo } from './_dayone.mjs';

export const managedPeer = true;
export const serverRules = '\n[sharing]\nscriptClasses = false\nkillEffectCheck = "enforce"\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const CELL = "Ilunibi, Soul's Rattle";
const GARES = 'dagoth gares';
const AT = { x: 4159, y: 4786, z: 12223 }; // his placed position (Morrowind.esm, ref 470765)
const QUEST = 'a2_2_6thhouse';
const MARK = 'FreedSlavesCounter';
const tallyOf = async (c) => {
  const m = String(await c.eval('window.omw.state.killCountOf||""')).match(/^(.*)=(\d+)$/);
  return m && m[1].toLowerCase() === GARES ? Number(m[2]) : 0;
};
const view = (d) => ({ stage: pick(d?.journal ?? {}, QUEST), corprus: (d?.spells ?? []).map((s) => String(s).toLowerCase()).includes('corprus'), kills: Number(pick(d?.kills ?? {}, GARES) ?? 0) });

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const boot = { ...BOOT, startCell: CELL };
  const a = await ctx.launchClient('gr-a', '', boot);
  const b = await ctx.launchClient('gr-b', '', boot);
  const mark = new Map([[a, 51], [b, 52]]);
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: ${CELL} is simulated (the managed peer holds the room)`);
    await c.cmd(`gvar:${MARK}:${mark.get(c)}`);
    await c.waitFor(hasExpr('globalVars', MARK, mark.get(c)), STEP, `${c.name}: marker global set`);
  }
  // --- different stages: A on the quest at 5, B not on it.
  await a.cmd(`quest:${QUEST}:5`);
  await a.waitFor(hasExpr('journalEngine', QUEST, 5), STEP, `A's journal never read ${QUEST} 5 (quest: hook)`);
  assert.equal(await stageOf(b, QUEST), undefined, 'B already has the Sixth House quest');

  await Promise.all([toughen(ctx, a, 3), toughen(ctx, b, 3)]);
  for (const [c, dx] of [[a, 0], [b, 150]]) {
    await snapTo(ctx, c, { x: AT.x - 250 + dx, y: AT.y, z: AT.z }, { cell: CELL, within: 700, what: 'beside Dagoth Gares' });
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(GARES)}]`, LONG, `${c.name} does not see ${GARES}`);
  }
  for (const c of [a, b]) await closeWindows(ctx, c).catch((e) => ctx.log(`  (${c.name}: ${e.message})`)); // his forced greeting
  await ctx.sleep(6_000); // journal and global diffs are on the server's records
  const [docA0, docB0] = [await docByGlobal(ctx, MARK, 51), await docByGlobal(ctx, MARK, 52)];
  assert.ok(docA0 && docB0, `the server's records of A and B could not be told apart by ${MARK} (A ${!!docA0}, B ${!!docB0})`);
  const a0 = view(docA0), b0 = view(docB0);
  assert.equal(b0.stage, undefined, `B's stored journal already holds ${QUEST} ${b0.stage}`);
  assert.equal(b0.corprus, false, 'B already carries corprus');
  const tallyB0 = await tallyOf(b);
  const kills0 = srvEvents(ctx, 'world.kill').filter((k) => String(k.refId).toLowerCase() === GARES).length;

  // --- 1. A kills him.
  const n = await hitUntil(ctx, a, GARES, deadExpr(GARES), { dmg: 60, budgetMs: 180_000 });
  assert.ok(n >= 0, `${GARES} never died on A's screen from A's blows (A's bars: ${JSON.stringify(await barsOf(a))})`);
  const kill = await waitSrv(ctx, 'world.kill', (ev) => { const mine = ev.filter((k) => String(k.refId).toLowerCase() === GARES); return mine.length > kills0 && mine.at(-1); }, STEP,
    `the server logged no shared death of ${GARES} (world.kill): forks: ${JSON.stringify(srvEvents(ctx, 'phase.fork').filter((e) => e.refId === GARES))}`);
  ctx.log(`A killed ${GARES} in ${n} blow(s): ${JSON.stringify(kill)}`);

  // --- 2. the killer is paid.
  await a.waitFor(hasExpr('journalEngine', QUEST, 50), STEP, `A's journal never reached ${QUEST} 50 (CorprusOnPC did not run on A's engine)`);
  await ctx.sleep(12_000); // both engines' OnDeath reports, the judgement, the progress flush
  const a1 = view(await docByGlobal(ctx, MARK, 51));
  ctx.log(`A's record: stage ${a0.stage} -> ${a1.stage}, corprus ${a0.corprus} -> ${a1.corprus}, kills ${a0.kills} -> ${a1.kills}`);
  assert.equal(a1.stage, 50, `the server did not keep the KILLER's stage 50 (A's stored ${QUEST}: ${a1.stage})`);
  assert.equal(a1.corprus, true, "the killer's stored spellbook did not get corprus");
  assert.equal(a1.kills, a0.kills + 1, `the killer's stored tally did not rise by one (${a0.kills} -> ${a1.kills})`);

  // --- 3. the bystander is not.
  const b1 = view(await docByGlobal(ctx, MARK, 52));
  const flagged = srvEvents(ctx, 'quest.kill_effect_bystander').filter((x) => String(x.actor).toLowerCase() === GARES);
  ctx.log(`B's record: stage ${b0.stage} -> ${b1.stage}, corprus ${b0.corprus} -> ${b1.corprus}, kills ${b0.kills} -> ${b1.kills}; bystander reports judged: ${flagged.length}`);
  assert.equal(b1.stage, undefined, `the server gave the BYSTANDER the kill's stage: B's stored ${QUEST} is ${b1.stage}`);
  assert.equal(b1.corprus, false, 'the server gave the BYSTANDER corprus');
  assert.equal(b1.kills, b0.kills, `B's stored tally for ${GARES} rose for A's kill`);
  assert.equal(await tallyOf(b), tallyB0, `B's client was sent a kill count for ${GARES} for A's kill`);
  assert.ok(!flagged.some((x) => String(x.from).startsWith('gr-a')), `the killer was judged a bystander: ${JSON.stringify(flagged)}`);
  assert.ok(flagged.every((x) => x.mode === 'enforce'), `a bystander report was not enforced: ${JSON.stringify(flagged)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: the killer got stage 50 and corprus; the bystander got neither (${flagged.length} report(s) refused)`);
}
