// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s425: THE TAB DIES MID-FIGHT IN A DUNGEON AND THE PLAYER COMES BACK TO THE SAME FIGHT.
// Ticket OT3-433 (a); audit player-journey-and-test-coverage.md, missing scenario #13.
// s134 proves loot survives a dead tab outdoors and s21/s80 prove position on the demo data;
// nothing put the pieces a dungeon run needs together: an INTERIOR the peer holds as a room
// anchor, a party, a monster already wounded, and a quest in progress.
//
// What it proves, in order:
//   1. A and B party up in Seyda Neen (A leads) and walk into Addamasartus, the slavers' cave
//      beside the town (snapto: to the cave mouth, door:enter through its door).
//   2. B has a quest stage and a story global of its own. B wounds one slaver (hitn: relay hook)
//      but does not kill it: A, who never hit it, sees its health drop (the holder's mirror).
//   3. B's tab is closed with no goodbye (close(): the socket just dies). A keeps the party of
//      two and stays in the cave, so the room stays simulated.
//   4. B logs in again with a FRESH browser (not a resume: nothing of the old engine is left):
//      B is in Addamasartus, within 600 u of where the tab died, not at the start cell or the
//      respawn point; B's party mirror shows the same two members and the same leader, and A's
//      shows B online again; the slaver is still alive and still wounded on B's screen (not
//      reset to full health, not dead); B's journal stage and story global are B's values.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - door:enter from the cave mouth picks the cave door (the nearest load door in -1,-9 from
//     the exit marker, 215 u away) and the cell mirror then reads "Addamasartus".
//   - the three slavers are Fight 90 and are NOT forked into private fights (forkrule.lua forks
//     peaceful content NPCs): B's blow lands on the shared actor and A's probe shows the wound.
//     If the blow forked instead, step 2's "A sees the wound" fails and says so.
//   - neither player dies during B's reboot (several minutes under software rendering): both
//     take two legal +60 health-base steps first (toughen). A dying is reported as such.
//   - a slaver the peer simulates does not regenerate health (NPCs do not in Morrowind).
//   - the fresh login restores the saved interior position (s21 proves it on the demo data).
// SERVER CONFIG: the harness default plus the server's own sim peer (managedPeer: interiors are
// room anchors); [rules] respawnCellKey = "" so a death is not mistaken for a restore.
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, partyUp, probeAll, rowOf, acctName } from './_phase.mjs';
import { CAVE, STEP, LONG, barsOf, cellOf, dist, enterCave, globalOf, hasExpr, joinFresh, partyOf, partySizeExpr, poseOf, stageOf, toughen } from './_journey.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000; // three retail boots, a walk into a cave and a relog
const QUEST = 'ms_fargothring', STAGE = 10;
const STORY = 'FreedSlavesCounter', STORY_VALUE = 4;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('tab-a', '', BOOT);
  let b = await ctx.launchClient('tab-b', '', BOOT);
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: JournalSync consumed`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: Seyda Neen is peer-held (puppetedActors)`);
  }

  // --- 1. the party, B's own story, then into the cave together.
  await partyUp(ctx, a, [[b, 'tab-b']]);
  await b.cmd(`quest:${QUEST}:${STAGE}`);
  await b.cmd(`gvar:${STORY}:${STORY_VALUE}`);
  await b.waitFor(hasExpr('journalEngine', QUEST, STAGE), STEP, `B's journal at ${QUEST} ${STAGE}`);
  await b.waitFor(hasExpr('globalVars', STORY, STORY_VALUE), STEP, `B's ${STORY} = ${STORY_VALUE}`);
  await Promise.all([toughen(ctx, a), toughen(ctx, b)]);
  await enterCave(ctx, a);
  await enterCave(ctx, b);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: ${CAVE.cell} is simulated (the managed peer holds the room)`);

  // --- 2. a slaver both see; B wounds it, A sees the wound.
  let mark = null;
  for (const until = Date.now() + LONG; Date.now() < until && !mark;) {
    const [pa, pb] = [await probeAll(a), await probeAll(b)];
    mark = CAVE.slavers.find((r) => pa[r] && pb[r] && !pa[r].dead && !pb[r].dead && Number(pa[r].hp) > 0) ?? null;
    if (!mark) await ctx.sleep(2_000);
  }
  assert.ok(mark, `no living slaver of ${JSON.stringify(CAVE.slavers)} is on both screens: A sees ${JSON.stringify(Object.keys(await probeAll(a)))}, B sees ${JSON.stringify(Object.keys(await probeAll(b)))}`);
  const hp0 = Number((await rowOf(a, mark)).hp);
  ctx.log(`the mark: ${mark}, health ${hp0} on A's screen`);
  let wounded = hp0;
  for (let i = 0; i < 8 && wounded >= hp0; i++) {
    await b.cmd(`hitn:${mark}:6`);
    await ctx.sleep(2_000);
    const row = await rowOf(a, mark);
    assert.ok(row && row.dead !== true, `${mark} died from a 6-point blow (health was ${hp0}): nothing left to come back to`);
    wounded = Number(row.hp);
  }
  assert.ok(wounded < hp0, `B's blows on ${mark} never showed on A's screen (health still ${wounded} of ${hp0}): the blow did not reach the shared actor (forked into a private fight, or refused)`);
  ctx.log(`B wounded ${mark}: ${hp0} -> ${wounded} on A's screen`);
  await ctx.sleep(3_000); // B's pose and the journal/global diffs reach the server
  const poseB = await poseOf(b);
  const partyBefore = await partyOf(b);
  assert.equal((await cellOf(b)).toLowerCase(), CAVE.cell.toLowerCase(), 'B must be in the cave when the tab dies');

  // --- 3. the tab dies.
  b.close();
  const bName = acctName(ctx, 'tab-b');
  await a.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).some(function(m){return String(m.name)===${JSON.stringify(bName)} && m.online===false;})`, 120_000,
    `A's party frame never showed ${bName} as offline after the tab died`);
  assert.equal(((await partyOf(a)).members || []).length, 2, 'the party dropped the member whose tab died');
  ctx.log('ok: B is gone, the party keeps B as an offline member');

  // --- 4. back with a fresh browser.
  b = await joinFresh(ctx, 'tab-b', BOOT);
  await b.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(CAVE.cell.toLowerCase())}`, LONG,
    `B did not come back inside ${CAVE.cell} (the saved interior position was not restored)`);
  let off = Infinity;
  for (const until = Date.now() + STEP; Date.now() < until && off >= 600;) { const p = await poseOf(b); if (p) off = dist(p, poseB); if (off >= 600) await ctx.sleep(1_000); }
  ctx.log(`B is back ${Math.round(off)} u from where the tab died`);
  assert.ok(off < 600, `B came back ${Math.round(off)} u from where the tab died (${JSON.stringify(poseB)}), not in place`);
  await b.waitFor(partySizeExpr(2), LONG, 'B came back without its party (party mirror has no two members)');
  const partyAfter = await partyOf(b);
  assert.equal(partyAfter.leader, partyBefore.leader, `the party leader changed while B was away (${partyBefore.leader} -> ${partyAfter.leader})`);
  assert.equal(partyAfter.youLead, false, 'B came back as the leader of a party A leads');
  await a.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).some(function(m){return String(m.name)===${JSON.stringify(bName)} && m.online===true;})`, LONG,
    `A's party frame never showed ${bName} online again`);
  // The monster: still there, still wounded.
  await b.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(mark)}]`, 300_000, `B does not see ${mark} after coming back (the cave's actors never reached the new engine)`);
  await ctx.sleep(4_000); // a first probe row can precede the holder's health mirror
  const back = await rowOf(b, mark);
  ctx.log(`${mark} on B after the return: ${JSON.stringify(back)}`);
  assert.ok(back && back.dead !== true, `${mark} is dead on B's screen after the return (it was alive at ${wounded} when the tab died)`);
  assert.ok(Number(back.hp) <= wounded + 1, `${mark} healed while B was away (${wounded} -> ${back.hp}): the returning client got a reset monster`);
  assert.ok(Number(back.hp) < hp0, `${mark} is back at full health (${back.hp} of ${hp0})`);
  // The quest state.
  assert.equal(await stageOf(b, QUEST), STAGE, `B's journal lost ${QUEST} ${STAGE} across the dead tab`);
  assert.equal(await globalOf(b, STORY), STORY_VALUE, `B's ${STORY} did not survive the dead tab`);
  const barsA = await barsOf(a);
  assert.ok(!barsA || barsA.c > 0, `A died in the cave while B was away (health ${barsA && barsA.c}): the run measured a death, not a return`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: the tab died mid-fight in a dungeon; the player came back in place, in the party, to the same wounded monster and their own quest state');
}
