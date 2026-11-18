// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s430: THE BYSTANDER GETS NOTHING. A kills a quest NPC with B standing beside them, both ON
// the quest and NOT in a party: the journal stage, the story globals and the kill tally the
// server keeps for B do not move. Ticket OT3-158 (journey scenarios); audit decision OT3-409
// ("no credit outside a party"), findings OT3-292 / OT3-319 (server/src/core/killeffects.ts).
//
// HOW THIS EXTENDS s223 (not a copy of it). s223 kills a CREATURE (rat_telvanni_unique) and
// checks one global and the tally on B's client. Not covered there, and covered here:
//   - an NPC whose death writes the JOURNAL: Odaishah Yasalmibaal (Morag Tong writ). Her script
//     BILL_MT_WritYasalmibaal reads `OnDeath == 1` and, if the PLAYER holds the writ
//     (GetJournalIndex MT_WritYasalmibaal > 0), writes stage 80 or 90. With script classes OFF
//     both engines run that script, and B holds the writ too, so B's engine DOES write the
//     stage: the worst case for a bystander, which the rat's conditional global never reaches;
//   - the assertion is on the SERVER'S RECORD of B (players.db: journal, globals, kills). Under
//     enforce the server does not apply a bystander's report, but B's client keeps its local
//     entry until a relog (config.default.toml, killEffectCheck), so a client mirror cannot
//     show the rule. B then logs in fresh and the engine journal must read the writ stage again;
//   - a positive control on A: A's record does get the stage and the kill.
//
// Steps:
//   1. A and B both take the writ (journal 10) and each set a marker global (so their stored
//      records can be told apart). No party.
//   2. Both walk into her yurt (one room, one NPC). B never touches her.
//   3. A kills her (hitn: relay hook). The server logs world.kill; no fork happened (she is
//      hostile, Fight 90: the death is shared and B sees it).
//   4. A's journal reaches 80 or 90 and A's stored kills[her] rises by one.
//   5. 12 s later B's stored record: the writ still at 10, every global as before, no kill of
//      her. B's client tally mirror did not rise. Every quest.kill_effect_bystander line names
//      B (never A) with mode enforce.
//   6. B relogs fresh, beside the corpse: once the body lies dead on B's screen, B's engine
//      journal and B's stored record still read 10 (OT3-616: the replayed death is not an OnDeath).
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the quest: hook can set MT_WritYasalmibaal to 10 (any index is accepted, as s198 does
//     with ms_lookout).
//   - a far snapto: (Seyda Neen to exterior 13,3) and door:enter reach the yurt.
//   - she does not kill a fresh character in the minute the walk-in takes (two +60 health
//     steps first; a death is reported as such).
//   - A's blows count as A fighting her (combat.ts actorHit -> killeffects noteFight), so A is
//     the killer and not a witness of an unattributed death.
// SERVER CONFIG: [sharing] scriptClasses = false, killEffectCheck = "enforce" (the default is
// "observe": counted and applied, under which step 5 is expected to FAIL -- that is the open
// decision OT3-409); the scanner's real tables (story-kills.json links her to the writ);
// [rules] respawnCellKey = ""; the server's own sim peer (the yurt is an interior).
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, RETAIL, deadExpr, killUntil, realTables, srvEvents, waitSrv } from './_phase.mjs';
import { STEP, LONG, YURT, barsOf, docByGlobal, enterDoor, hasExpr, pick, relogFresh, stageOf, toughen } from './_journey.mjs';

export const managedPeer = true;
export const serverRules = '\n[sharing]\nscriptClasses = false\nkillEffectCheck = "enforce"\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const NPC = YURT.npc, QUEST = 'mt_writyasalmibaal', WRIT = 10;
const MARK = 'FreedSlavesCounter', MARK_A = 11, MARK_B = 22;
const tallyOf = async (c) => {
  const m = String(await c.eval('window.omw.state.killCountOf||""')).match(/^(.*)=(\d+)$/);
  return m && m[1].toLowerCase() === NPC ? Number(m[2]) : 0;
};
// Random100 is a dice global any script may roll; it is not story state.
const storyGlobals = (g) => Object.fromEntries(Object.entries(g ?? {}).filter(([k]) => k.toLowerCase() !== 'random100').sort(([x], [y]) => x.localeCompare(y)));
const view = (d) => ({ stage: pick(d?.journal ?? {}, QUEST), kills: Number(pick(d?.kills ?? {}, NPC) ?? 0), globals: storyGlobals(d?.globals) });

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const tables = realTables();
  const kills = tables ? JSON.parse(readFileSync(join(tables, 'story-kills.json'), 'utf8')) : {};
  assert.ok((kills[NPC] ?? []).some((k) => k.quest === QUEST && (k.index === 80 || k.index === 90)),
    `SCENARIO ASSUMPTION: the scanner's story-kills.json does not link ${NPC} to ${QUEST} 80/90 (${JSON.stringify(kills[NPC] ?? null)}): the server cannot know the stage is kill-reached`);

  const a = await ctx.launchClient('by-a', '', BOOT);
  let b = await ctx.launchClient('by-b', '', BOOT);
  for (const c of [a, b]) await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: JournalSync consumed`);

  // --- 1. both hold the writ; a marker global each.
  for (const [c, mark] of [[a, MARK_A], [b, MARK_B]]) {
    await c.cmd(`quest:${QUEST}:${WRIT}`);
    await c.cmd(`gvar:${MARK}:${mark}`);
    await c.waitFor(hasExpr('journalEngine', QUEST, WRIT), STEP, `${c.name}: the journal never read ${QUEST} ${WRIT} (quest: hook)`);
    await c.waitFor(hasExpr('globalVars', MARK, mark), STEP, `${c.name}: ${MARK} = ${mark}`);
  }
  assert.equal(((JSON.parse(await a.eval("window.omw.state.party||'{}'")).members) || []).length, 0, 'A and B must not be in a party for this scenario');

  // --- 2. into the yurt.
  await Promise.all([toughen(ctx, a), toughen(ctx, b)]);
  await enterDoor(ctx, a, YURT);
  await enterDoor(ctx, b, YURT);
  for (const c of [a, b]) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: the yurt is simulated (the managed peer holds the room)`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}]`, LONG, `${c.name} does not see ${NPC} in her yurt`);
  }
  await ctx.sleep(6_000); // the journal and global diffs are on the server's records
  const [docA0, docB0] = [await docByGlobal(ctx, MARK, MARK_A), await docByGlobal(ctx, MARK, MARK_B)];
  assert.ok(docA0 && docB0, `the server's records of A and B could not be told apart by ${MARK} (players.db): A ${!!docA0}, B ${!!docB0}`);
  const a0 = view(docA0), b0 = view(docB0);
  assert.equal(b0.stage, WRIT, `B's stored journal does not hold the writ at ${WRIT} before the kill (${b0.stage})`);
  const tallyB0 = await tallyOf(b);
  const kill0 = srvEvents(ctx, 'world.kill').filter((k) => String(k.refId).toLowerCase() === NPC).length;

  // --- 3. A kills her.
  const n = (await killUntil(ctx, a, NPC, { dmg: 60, budgetMs: 150_000 })).n /* OT3-756: seen alive then gone counts (the private corpse is hidden fast) */;
  assert.ok(n >= 0, `${NPC} never died on A's screen from A's blows (A's health: ${JSON.stringify(await barsOf(a))})`);
  const kill = await waitSrv(ctx, 'world.kill', (ev) => { const mine = ev.filter((k) => String(k.refId).toLowerCase() === NPC); return mine.length > kill0 && mine.at(-1); }, STEP,
    `the server logged no shared death of ${NPC} (world.kill): forks: ${JSON.stringify(srvEvents(ctx, 'phase.fork').filter((e) => e.refId === NPC))}`);
  ctx.log(`A killed ${NPC} in ${n} blow(s): ${JSON.stringify(kill)}`);
  assert.equal(srvEvents(ctx, 'phase.fork').filter((e) => e.refId === NPC).length, 0, `${NPC}'s fight forked into a private copy: B was never a bystander of it`);
  await b.waitFor(deadExpr(NPC), STEP, `B does not see ${NPC} dead: B was not a witness`);

  // --- 4. the killer is paid.
  await a.waitFor(`Object.entries(JSON.parse(window.omw.state.journalEngine||"{}")).some(([k,v])=>k.toLowerCase()===${JSON.stringify(QUEST)}&&(v===80||v===90))`, STEP,
    `A's journal never reached ${QUEST} 80/90 after the kill (her OnDeath script did not run on A's engine)`);
  await ctx.sleep(12_000); // both engines' OnDeath reports, the judgement, the 1.5 s progress flush
  const a1 = view(await docByGlobal(ctx, MARK, MARK_A));
  ctx.log(`A's record: stage ${a0.stage} -> ${a1.stage}, kills ${a0.kills} -> ${a1.kills}`);
  assert.ok(a1.stage === 80 || a1.stage === 90, `the server did not keep the KILLER's stage (A's stored ${QUEST} is ${a1.stage})`);
  assert.equal(a1.kills, a0.kills + 1, `the killer's stored tally for ${NPC} did not rise by one (${a0.kills} -> ${a1.kills})`);

  // --- 5. the bystander is not.
  const docB1 = await docByGlobal(ctx, MARK, MARK_B);
  assert.ok(docB1, `B's record is no longer found by ${MARK} = ${MARK_B}: B's marker global itself was changed`);
  const b1 = view(docB1);
  ctx.log(`B's record: stage ${b0.stage} -> ${b1.stage}, kills ${b0.kills} -> ${b1.kills}; B's engine journal now reads ${await stageOf(b, QUEST)} (local until relog)`);
  const flagged = srvEvents(ctx, 'quest.kill_effect_bystander').filter((x) => String(x.actor).toLowerCase() === NPC);
  ctx.log(`bystander reports the server judged: ${flagged.length}${flagged.length ? ' -- ' + JSON.stringify(flagged.slice(-2)) : " (B's engine reported nothing kill-reached)"}`);
  assert.equal(b1.stage, WRIT, `the server gave the BYSTANDER the kill's stage: B's stored ${QUEST} went ${b0.stage} -> ${b1.stage}`);
  assert.deepEqual(b1.globals, b0.globals, `B's stored story globals changed for A's kill`);
  assert.equal(b1.kills, b0.kills, `B's stored kill tally for ${NPC} rose for A's kill (${b0.kills} -> ${b1.kills})`);
  assert.equal(await tallyOf(b), tallyB0, `B's client was sent a kill count for ${NPC} (WorldKillCount) for A's kill`);
  assert.ok(!flagged.some((x) => String(x.from).startsWith('by-a')), `the killer was judged a bystander: ${JSON.stringify(flagged)}`);
  assert.ok(flagged.every((x) => x.mode === 'enforce'), `a bystander report was not enforced: ${JSON.stringify(flagged)}`);

  // --- 6. B's own engine after a fresh login.
  // OT3-616: B logs in beside the corpse. Its fresh engine kills the puppet to match the cell's
  // record; that replayed death must not read as OnDeath to her script (release sweep 5: B's
  // journal read 90 here, written by B's own engine a minute after the kill). Wait for the body
  // and its death animation before reading, so a late replay cannot pass unseen.
  b = await relogFresh(ctx, b, 'by-b', BOOT);
  let sawCorpse = true;
  try { await b.waitFor(deadExpr(NPC), 60_000, `B does not see ${NPC}'s corpse after the relog`); } catch { sawCorpse = false; }
  await ctx.sleep(10_000); // the death animation, her script's next run, the report, the progress flush
  ctx.log(`after the relog: B ${sawCorpse ? 'sees' : 'does NOT see'} the corpse; B's engine journal reads ${await stageOf(b, QUEST)}`);
  assert.equal(await stageOf(b, QUEST), WRIT, `after a relog B's journal reads ${QUEST} ${await stageOf(b, QUEST)}, not the writ stage ${WRIT}`);
  const b2 = view(await docByGlobal(ctx, MARK, MARK_B));
  assert.equal(b2.stage, WRIT, `after the relog the server gave B the kill's stage: B's stored ${QUEST} went ${b1.stage} -> ${b2.stage} (a replayed OnDeath was applied)`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: the killer got the stage and the kill; the bystander's journal, globals and tally did not move (${flagged.length} report(s) refused)`);
}
