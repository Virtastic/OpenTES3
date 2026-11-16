// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s427: THE NEXT DAY. Both players log out, the world restarts overnight, both come back.
// Ticket OT3-435; audit player-journey-and-test-coverage.md, missing scenario #15; state audit
// OT3-342 (global-script locals, 6a569a02) and OT3-368 (party anchor persisted, dcb1369a).
// s203 relogs with the server up; s175 restarts the world with the players connected. Nothing
// did what happens every night: nobody online, a new server process, then both return.
//
// What it proves, per character (A and B write DIFFERENT values, so a mix-up shows):
//   - the journal stage, a story global and an inn's rent global;
//   - A's faction rank (B joins nothing and must come back in nothing);
//   - an item in the pack;
//   - A's RUNNING GLOBAL SCRIPT AND ITS LOCALS: Strong_Build1_H (Hlaalu stronghold phase 1) is
//     started and its day counter `daysPassed` set to 3. After the return the script runs again
//     with daysPassed 3 (or 4 if a game midnight passed), not the 1 a freshly started copy
//     writes on its first frame, and it has not jumped to the "built" journal stage;
//   - the PARTY: the same two members, A still the leader, B still the synced story anchor
//     (PartySync before the logout).
//
// HOW A SCRIPT LOCAL IS READ (OT3-614): the test-build gscript:<id>:<nonce> hook reads
// world.mwscript.getGlobalScript(id) in its own handler (the binding OT3-278's diff and restore
// use) and publishes the globalScript mirror {id, nonce, present, running, vars}. The read says
// whether the script runs, not only its value. It replaces `Set abelmawiaCounter to
// Strong_Build1_H.daysPassed` run as Fargoth's dialogue result into a scratch global: sweep 3
// (attempt 1, before the night) and sweep 4 (34ad269c, after it) dispatched that line 4-6 times
// on a lane at ~0.3 fps with no compile or DelayedAction error and the scratch never left -1, so
// "the script is not running" and "the hook could not read it" were one NaN.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the mwscript: hook runs `StartScript Strong_Build1_H` and `Set Strong_Build1_H.daysPassed
//     to 3` (member access to a GLOBAL script by name; both worked in sweeps 3 and 4). Checked
//     BEFORE the logout: if the first read does not return 3 the scenario fails there and says
//     the hook, not the product, is the problem.
//   - the client's 5 s global-script diff has sent the changed local within 15 s.
//   - [sharing] scriptClasses is OFF (the default): with it ON a world-class script is the
//     peer's and never stored on the character, and this scenario does not apply.
//   - with nobody online for the length of two retail boots the anchor does not hand over:
//     [limits] partyLeadGraceSec is raised to an hour here (default 120 s, and the second
//     player's boot can take longer than that after the first is back).
// SERVER CONFIG: [limits] partyLeadGraceSec = 3600. No sim peer needed.
// SWEEP 3 (1e15ed9f): the hook lines compile and work (the retry read 3 before and after the
// night); the first attempt's single read never reached the mirror on a loaded lane, so the
// read is resent. The party leader is compared by NAME: its wire id is re-keyed at each boot.
// RETAIL DATA + an engine baked with TEST_HOOKS=1 (and OT3-614's gscript: hook).
import assert from 'node:assert/strict';
import { BOOT, FARGOTH, RETAIL, acctName, memberAcct, partyUp } from './_phase.mjs';
import { STEP, LONG, countOf, factionOf, give, globalOf, hasExpr, joinFresh, partyOf, partySizeExpr, stageOf } from './_journey.mjs';

export const serverRules = '\n[limits]\npartyLeadGraceSec = 3600\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const QUEST = 'a1_2_antabolisinformant', STORY = 'FreedSlavesCounter', RENT = 'Rent_Balmora_Eight';
const FACTION = 'fighters guild', RANK = 2;
const SCRIPT = 'Strong_Build1_H', LOCAL = 'daysPassed', LOCAL_VALUE = 3, BUILT_QUEST = 'hh_stronghold';
const VALS = { a: { stage: 10, story: 7, rent: 1, item: 'iron dagger' }, b: { stage: 1, story: 3, rent: 0, item: 'iron longsword' } };

async function write(c, v) {
  await c.cmd(`quest:${QUEST}:${v.stage}`);
  await c.cmd(`gvar:${STORY}:${v.story}`);
  await c.cmd(`gvar:${RENT}:${v.rent}`);
  await c.waitFor(hasExpr('journalEngine', QUEST, v.stage), STEP, `${c.name}: journal ${QUEST} at ${v.stage}`);
  await c.waitFor(hasExpr('globalVars', STORY, v.story), STEP, `${c.name}: ${STORY} = ${v.story}`);
  await c.waitFor(hasExpr('globalVars', RENT, v.rent), STEP, `${c.name}: ${RENT} = ${v.rent}`);
}
/** The script's state as the engine holds it (OT3-614): the gscript: hook publishes the
 *  globalScript mirror {id, present, running, vars} from world.mwscript.getGlobalScript in the
 *  hook's own handler, the binding OT3-278's diff and restore use. null when the hook never
 *  answered (an engine baked before it). Resent every 8 s for up to 40 s (a loaded lane).
 *  Sweeps 3 (attempt 1, before the night) and 4 (after it) read the local through
 *  `Set <scratch global> to Strong_Build1_H.daysPassed` run as Fargoth's dialogue result: the
 *  hook line was dispatched 4-6 times, no compile or DelayedAction error, and the scratch never
 *  left -1 on a lane at ~0.3 fps, so "not running" and "never read" looked the same. */
async function probeScript(ctx, c) {
  const want = SCRIPT.toLowerCase();
  const nonce = String(Date.now() % 1e9);
  for (const until = Date.now() + 40_000; Date.now() < until;) {
    await c.cmd(`gscript:${SCRIPT}:${nonce}`);
    for (const again = Math.min(until, Date.now() + 8_000); Date.now() < again;) {
      const raw = await c.eval('window.omw.state.globalScript||""');
      if (raw) {
        const p = JSON.parse(raw);
        if (String(p.id).toLowerCase() === want && String(p.nonce) === nonce) return p; // this read's answer
      }
      await ctx.sleep(500);
    }
  }
  return null;
}
/** The running script's local (NaN when the hook did not answer, or the script is not running). */
async function readLocal(ctx, c) {
  const p = await probeScript(ctx, c);
  c.__s427Probe = p;
  if (!p || !p.running) return NaN;
  const v = (p.vars || {})[LOCAL.toLowerCase()];
  return typeof v === 'number' ? v : NaN;
}
const probeSaid = (c) => (c.__s427Probe ? JSON.stringify(c.__s427Probe) : 'no globalScript answer to gscript: (an engine baked before OT3-614?)');
const hookLog = (c) => c.logMatches(/mpTestRunScript|mpTestGlobalScript|script error|compil|Dialogue error|DelayedAction/i).slice(-4).join(' | ') || 'no hook line in the console';

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  let a = await ctx.launchClient('nd-a', '', BOOT);
  let b = await ctx.launchClient('nd-b', '', BOOT);
  const nameB = acctName(ctx, 'nd-b');
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: JournalSync consumed`);
    await c.waitFor('(window.omw.state.globalVars||"") !== ""', STEP, `${c.name}: globals mirror live`);
  }

  // --- the day: two different stories, a faction, an item each.
  await write(a, VALS.a);
  await write(b, VALS.b);
  await a.cmd(`faction:${FACTION}:${RANK}`);
  await a.waitFor(`Object.keys(JSON.parse(window.omw.state.factions||"{}")).some((k)=>k.toLowerCase()===${JSON.stringify(FACTION)})`, STEP, `A joined ${FACTION}`);
  await ctx.sleep(1_500);
  const factionBefore = await factionOf(a, FACTION); // "<rank>|<reputation>|<expelled>" (quests.lua factionFingerprint)
  assert.ok(String(factionBefore).startsWith(`${RANK}|`), `A's ${FACTION} rank is not ${RANK} after the faction: hook (mirror "${factionBefore}")`);
  const itemsBefore = { a: await give(ctx, a, VALS.a.item), b: await give(ctx, b, VALS.b.item) };

  // --- A's running global script and its local.
  await a.cmd(`mwscript:${FARGOTH.id}:StartScript ${SCRIPT}`);
  assert.ok(!a.logMatches(/mpTestRunScript: engine built without OMW_TEST_HOOKS/).length, 'the engine has no mp.testRunResult: bake it with TEST_HOOKS=1');
  await ctx.sleep(3_000); // its first frames: daysPassed 0 -> 1, myDay = Day
  // Set, then read back; set again if the read is not the value yet (a slow frame, or the
  // script's own first frame -- daysPassed 0 -> 1 -- landing after the set).
  let localBefore = NaN;
  for (let i = 0; i < 3 && localBefore !== LOCAL_VALUE; i++) {
    await a.cmd(`mwscript:${FARGOTH.id}:Set ${SCRIPT}.${LOCAL} to ${LOCAL_VALUE}`);
    await ctx.sleep(1_500);
    localBefore = await readLocal(ctx, a);
  }
  assert.equal(localBefore, LOCAL_VALUE,
    `SCENARIO ASSUMPTION, not a product failure: the mwscript: hook could not set or read ${SCRIPT}.${LOCAL} (read ${localBefore}, wanted ${LOCAL_VALUE}; probe ${probeSaid(a)}); console: ${hookLog(a)}`);
  ctx.log(`A runs ${SCRIPT} with ${LOCAL} = ${localBefore}`);

  // --- the party: A leads, B is the synced anchor.
  await partyUp(ctx, a, [[b, 'nd-b']]);
  const acctB = await memberAcct(a, nameB);
  assert.ok(acctB, `B (${nameB}) is not in A's party mirror: ${JSON.stringify(await partyOf(a))}`);
  await a.eval("window.omw.state.socialResult = ''; 'cleared'");
  await a.cmd(`social:PartySync:${acctB}`);
  await a.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'PartySync'`, STEP, 'PartySync was answered');
  const sync = JSON.parse(await a.eval('window.omw.state.socialResult'));
  assert.ok(sync.ok, `PartySync to B was refused: ${sync.detail}`);
  for (const c of [a, b]) await c.waitFor(`((JSON.parse(window.omw.state.party||'{}').phase||{}).anchorName) === ${JSON.stringify(nameB)}`, STEP, `${c.name}: B is not the party's story anchor after PartySync`);
  // The leader BY NAME: PartyState's ids are wire ids (social.ts wireId, an HMAC under a key
  // drawn at each boot), so the same leader has a different id after the restart by design.
  const leaderName = (p) => ((p.members || []).find((m) => m.acct === p.leader) || {}).name;
  const leader = leaderName(await partyOf(a));
  assert.ok(leader, `no leader name in A's party mirror: ${JSON.stringify(await partyOf(a))}`);
  await ctx.sleep(15_000); // two 5 s global-script diffs, the debounced doc writes, the inventory declaration

  // --- the night: both log out, the server restarts with nobody online.
  a.close(); b.close();
  await ctx.sleep(5_000);
  await ctx.serverRestart({ downMs: 5_000 });
  ctx.log('the server restarted with nobody online');

  // --- the next day.
  a = await joinFresh(ctx, 'nd-a', BOOT);
  b = await joinFresh(ctx, 'nd-b', BOOT);
  for (const [c, k, other] of [[a, 'a', 'b'], [b, 'b', 'a']]) {
    const v = VALS[k], o = VALS[other];
    assert.equal(await stageOf(c, QUEST), v.stage, `${c.name}: journal ${QUEST} came back at ${await stageOf(c, QUEST)}, not ${v.stage} (the other player wrote ${o.stage})`);
    assert.equal(await globalOf(c, STORY), v.story, `${c.name}: ${STORY} came back wrong (the other player wrote ${o.story})`);
    assert.equal(await globalOf(c, RENT), v.rent, `${c.name}: ${RENT} came back wrong (the other player wrote ${o.rent})`);
    assert.equal(await countOf(c, v.item), itemsBefore[k], `${c.name}: the pack's count of ${v.item} changed overnight`);
  }
  assert.equal(await factionOf(a, FACTION), factionBefore, `A's ${FACTION} standing changed overnight (was "${factionBefore}")`);
  assert.equal(await factionOf(b, FACTION), undefined, `B came back in ${FACTION}, which only A joined`);

  // The script runs again with its local.
  let local = NaN;
  for (const until = Date.now() + LONG; Date.now() < until;) {
    local = await readLocal(ctx, a);
    if (local >= LOCAL_VALUE) break;
    await ctx.sleep(3_000); // GlobalScriptsSync starts it, the locals are put back once it runs
  }
  ctx.log(`${SCRIPT}.${LOCAL} on A after the night: ${local} (probe ${probeSaid(a)}; console: ${a.logMatches(/\[mp\] (started \d+ campaign global scripts|global script vars)/).slice(-2).join(' | ') || 'no global-script line'})`);
  assert.ok(local === LOCAL_VALUE || local === LOCAL_VALUE + 1,
    `A's ${SCRIPT}.${LOCAL} is ${local} after the night, not ${LOCAL_VALUE} (or ${LOCAL_VALUE + 1} past a game midnight): ${local === 1 ? 'the script restarted from scratch, its locals were not restored' : !a.__s427Probe ? 'the gscript: hook never answered: ' + hookLog(a) : !a.__s427Probe.running ? 'the script is not running after the night (GlobalScriptsSync did not start it): ' + probeSaid(a) : 'unexpected value: ' + probeSaid(a)}`);
  assert.equal(await stageOf(a, BUILT_QUEST), undefined, `${BUILT_QUEST} was written: the stronghold script ran past its day count`);

  // The party and its anchor.
  for (const c of [a, b]) await c.waitFor(partySizeExpr(2), LONG, `${c.name}: no party of two the next day (the party store did not survive the restart)`);
  const pa = await partyOf(a), pb = await partyOf(b);
  assert.equal(leaderName(pa), leader, `the party leader changed overnight: ${JSON.stringify(pa)}`);
  assert.equal(pa.youLead, true, 'A is no longer the leader');
  assert.equal((pa.phase || {}).anchorName, nameB, `the party's story anchor is "${(pa.phase || {}).anchorName}" on A, not B (${nameB}): the synced anchor was not persisted`);
  assert.equal((pb.phase || {}).youAnchor, true, `B is not told it is the anchor the next day: ${JSON.stringify(pb.phase)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: journal, globals, faction rank, pack, a running global script with its locals, and the party with its anchor all came back the next day');
}
