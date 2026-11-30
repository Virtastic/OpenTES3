// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s198: A MIXED-LEVEL PARTY KILLS SOMETHING AND EVERYONE IS PAID (OT3-82, OT3-90, OT3-91; gate
// module 12, QA-PLAYTEST-V2 section 1 "Quest credit"). Three characters in one party:
//   A  level 1, on the quest at stage 10 (the writer)
//   B  level 10, NOT on the quest            -> a helper, and a mentor (L10+ helping below L5)
//   C  level 1, on the quest but PAST it (30) -> a helper; once A passes C, C is behind and
//                                               OT3-90 party credit advances C's own journal
//
// Asserted, each on the mechanism the server actually implements:
//   1. KILL CREDIT IS PER CHARACTER (OT3-51/82, worldstate.ts ActorDeath): A really kills a
//      peer-held creature (real swings, _realfight.mjs) with B beside it and C two cells away.
//      A's and B's OWN WorldKillCount tallies for the record go up by one; C, who did not see
//      it (cellsVisible), gets nothing. OT3-319 keeps this: B is A's party member beside it (the
//      OT3-90 rule), so B shares the kill whatever [sharing] killEffectCheck says; a non-party
//      witness would be counted (observe) or not credited (enforce).
//   2. OWN LOOT (OT3-82 containerView): A puts an item in the corpse -- it lands in A's copy
//      only, so B's open of the same corpse does NOT show it. When the creature's roll is not
//      empty, A and B each take the same rolled item and BOTH end up holding it.
//   3. HELPER GOLD (OT3-91 helperrewards.ts): A advances 10 -> 20 with B and C co-present and
//      active. B (not on the quest) is paid HELPER_GOLD + MENTOR_BONUS_GOLD = 60, C (past the
//      stage) HELPER_GOLD = 40; B's journal stays without the quest, C's stays at 30.
//   4. PARTY CREDIT (OT3-90 creditParty): A advances to 40, past C: C's own journal moves to 40
//      (C is behind and already on the quest), and C is not paid for it.
//   5. DAILY CAP (OT3-91 HELPER_DAILY_CAP 600): B is paid 60 per stage until 600, then nothing,
//      while C (40 a stage, under its own cap) is still paid for the stage B gets nothing for.
//
// EVERY STAGE WRITTEN HERE IS ONE THE RETAIL CONTENT HAS (OT3-659). Helper gold is paid only for
// a stage the quest tables list (OT3-584: an alt writing made-up indexes farmed it), and the
// sweep runs with the real tables (HARNESS_PHASE_TABLES=auto). The cap step used to count
// ms_lookout up 50, 60, ... 110: that quest stops at 40 then 100, so release sweep 5 failed
// "stage 50: B should be paid 60, got 0" with the server doing exactly what it should. The cap
// is now walked on a second real quest neither helper is on. server/test/s198-stage-plan.test.ts
// replays the exports below against the retail stage lists.
//
// Supersedes s111-loot-the-kill, whose "first take wins, the corpse empties for everyone" is
// exactly what OT3-82 removed (RETIRED.md).
// RETAIL DATA + a simulating sim peer required.
import assert from 'node:assert/strict';
import { focus, armMelee, swingUntil, probeOf as probeRec } from './_realfight.mjs';
import { headingAway, flatDist } from '../harness-walk.mjs';

const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000; // three retail clients, a real fight and thirteen quest stages
const SPOT = '-12500,-53100,512'; // inside -2,-7 (s111); C waits in Seyda Neen (-2,-9), not visible from it
// OT3-997: C joins 160 u east of the mark, never on it. A and B already stand there (snapto lands
// onGround, onto whatever stands on the spot), and an actor overlapping another is stopped dead
// (hit fraction 0) on every step it takes TOWARDS that body (actorconvexcallback.cpp, vanilla's
// rule): C landing a few units north of B made each of B's six walks north go nowhere (gate g40b).
export const C_SPOT = '-12340,-53100,512';
// OT3-1026: the presence walk heads away from a member standing close, not always north. Gate
// 88b3e8a1's first try: A's fight (swingUntil's approach) ended 58 u north of B, B still faced
// north (yaw 0) from its snap, and all six of B's walk:0,1 went into A's body ("blocked-by-body").
// Where A ends depends on the fight, so no fixed spot avoids it: the heading is chosen from the
// live poses. Nobody within NEAR_U: north, the heading these walks have always passed with.
export const NEAR_U = 128;
export function presenceHeading(me, others) {
  const close = (others || []).filter((o) => o && flatDist(me, o) < NEAR_U);
  return (close.length && headingAway(me, close)) || { dx: 0, dy: 1 };
}
export const QUEST = 'ms_lookout'; // Fargoth's Hiding Place: stages 10 20 30 40 100
export const HELPED_STAGES = [20, 40]; // sections 3 and 4: what A writes on QUEST with the party beside it
// Section 5. The Drunken Bounty Hunter: 10 20 30 40 50 60 65 70 80 90 100 110 120 130 140. B has
// 120 from sections 3-4, so eight stages take it to the cap exactly; the ninth is the capped one.
export const CAP_QUEST = 'mv_bountyhunter';
export const CAP_STAGES = [10, 20, 30, 40, 50, 60, 65, 70, 80];
const GOLD = 'gold_001';
const HELPER_GOLD = 40, MENTOR_BONUS = 20, DAILY_CAP = 600; // core/helperrewards.ts
const MENTOR_LEVEL = 10; // core/chat.ts MENTOR_MIN_LEVEL

const netObjs = async (c) => JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'));
const containerOf = async (c, netId) => (JSON.parse(await c.eval('window.omw.state.containerItems||"{}"'))[`n:${netId}`]) || null;
const stageExpr = (stage, quest = QUEST) =>
  `Object.entries(JSON.parse(window.omw.state.journalEngine||"{}")).some(([k,v])=>k.toLowerCase()===${JSON.stringify(quest)}&&v===${stage})`;
const stageOf = async (c, quest = QUEST) => {
  for (const [k, v] of Object.entries(JSON.parse(await c.eval('window.omw.state.journalEngine||"{}"')))) if (k.toLowerCase() === quest) return v;
  return undefined;
};
// "<record>=<n>": the character's own server tally for the last record it was told about.
const tallyOf = async (c, rec) => {
  const m = String(await c.eval('window.omw.state.killCountOf||""')).match(/^(.*)=(\d+)$/);
  return m && m[1].toLowerCase() === rec.toLowerCase() ? Number(m[2]) : 0;
};
async function countOf(c, id) {
  await c.eval("if (window.omw.state) window.omw.state.count = null; 'cleared';");
  await c.cmd(`count:${id}`);
  await c.waitFor("typeof window.omw.state.count === 'string'", 10_000, `${c.name} reported its count of ${id}`);
  return Number(await c.eval('window.omw.state.count'));
}
async function goldAfter(ctx, c, before, expectDelta) {
  let now = before;
  for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) {
    now = await countOf(c, GOLD);
    if (now - before >= expectDelta) break;
  }
  return now;
}

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-7');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('kc-a', '', BOOT);
  const b = await ctx.launchClient('kc-b', '', BOOT);
  const c = await ctx.launchClient('kc-c', '', BOOT);
  const nameOf = (x) => `${x}-${ctx.runId}`;
  for (const x of [a, b, c]) await x.waitFor('window.omw.state.journalSynced === "true"', STEP, `${x.name} synced`);

  // --- setup: B is a mentor-level veteran (one level at a time: the server refuses a jump, #369).
  for (let lvl = 2; lvl <= MENTOR_LEVEL; lvl++) { await b.cmd(`setlevel:${lvl}`); await ctx.sleep(1_500); }
  // Quest stages BEFORE the party exists, so these writes pay and credit nobody.
  await a.cmd(`quest:${QUEST}:10`);
  await c.cmd(`quest:${QUEST}:30`);
  await a.waitFor(stageExpr(10), STEP, 'A on the quest at 10');
  await c.waitFor(stageExpr(30), STEP, 'C on the quest at 30');
  assert.equal(await stageOf(b), undefined, 'B must not be on the quest');

  // --- the party: A leads, invites B and C by name; they accept by account.
  for (const [x, label] of [[b, 'kc-b'], [c, 'kc-c']]) {
    await a.eval("window.omw.state.socialResult = ''; 'cleared'");
    await a.cmd(`social:PartyInvite:${nameOf(label)}`);
    await a.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'PartyInvite'`, STEP, `the invite to ${label} was answered`);
    const res = JSON.parse(await a.eval('window.omw.state.socialResult'));
    assert.ok(res.ok, `PartyInvite ${label} refused: ${res.detail}`);
    await x.waitFor(`JSON.parse(window.omw.state.partyInvites||'[]').length > 0`, STEP, `${label} got the invite`);
    const from = JSON.parse(await x.eval("window.omw.state.partyInvites||'[]'"))[0].acct;
    await x.cmd(`social:PartyAccept:${from}`);
  }
  for (const x of [a, b, c]) {
    await x.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length === 3`, STEP, `${x.name} sees a party of three`);
  }
  ctx.log('ok: party of three (A L1 writer, B L10 not on the quest, C L1 past the stage)');

  // --- 1. the kill: A and B at the spot, C left in Seyda Neen.
  await a.cmd('snapto:' + SPOT);
  await b.cmd('snapto:' + SPOT);
  for (const x of [a, b]) await x.waitFor('Object.keys(JSON.parse(window.omw.state.netObjects||"{}")).length > 0', 120_000, `${x.name} built a named creature`);
  const oa = await netObjs(a), ob = await netObjs(b);
  const netId = Object.keys(oa).find((id) => ob[id] === oa[id]);
  assert.ok(netId, 'no creature both A and B agree on');
  const victim = oa[netId];
  for (const x of [a, b]) await x.waitFor('Number(window.omw.state.puppetedActors||0) > 0', STEP, `${x.name} puppeted the cell actors`);
  const before = { a: await tallyOf(a, victim), b: await tallyOf(b, victim), c: await tallyOf(c, victim) };
  const deadExpr = `((JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(victim)}]||{}).dead === true)`;
  await focus(a); await armMelee(a);
  const fight = await swingUntil(ctx, a, () => probeRec(a, victim), async () => (await a.eval(deadExpr)) === true, { budgetMs: 240_000 });
  assert.ok(fight.done, `the ${victim} never died from ${fight.swings} real swings (s109 covers the fight itself)`);
  await b.waitFor(deadExpr, STEP, 'B sees it dead');
  for (const [x, k] of [[a, 'a'], [b, 'b']]) {
    await x.waitFor(`(function(){var m=String(window.omw.state.killCountOf||"").match(/^(.*)=(\\d+)$/);return !!m&&m[1].toLowerCase()===${JSON.stringify(victim.toLowerCase())}&&Number(m[2])===${before[k] + 1};})()`,
      STEP, `${x.name}'s own kill tally for ${victim} went to ${before[k] + 1}`);
  }
  await ctx.sleep(3_000);
  const cTally = await tallyOf(c, victim);
  ctx.log(`kill tallies: A ${before.a}->${await tallyOf(a, victim)}, B ${before.b}->${await tallyOf(b, victim)}, C (two cells away) ${before.c}->${cTally}`);
  assert.equal(cTally, before.c, 'C never saw the kill and must not be credited (witnesses are cellsVisible)');
  ctx.log('ok: everyone present got their own kill credit; the absent member did not');

  // --- 2. own loot: A's put stays in A's copy of the corpse.
  await a.cmd('equiptest');
  await a.waitFor('(window.omw.state.equippedIds||"") !== ""', 12_000, 'A holds the test item');
  const itemId = (await a.eval('window.omw.state.equippedIds')).split(',')[0];
  await a.cmd(`chest:open:${netId}`);
  await a.waitFor(`Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.containerItems||"{}"), "n:${netId}")`, STEP, 'A opened the corpse');
  await a.cmd(`chest:put:${itemId}`);
  await a.waitFor(`((JSON.parse(window.omw.state.containerItems||"{}")["n:${netId}"]||{})[${JSON.stringify(itemId)}]||0) === 1`, STEP, "A's copy of the corpse holds A's item");
  await b.cmd(`chest:open:${netId}`);
  await b.waitFor(`Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.containerItems||"{}"), "n:${netId}")`, STEP, 'B opened the corpse');
  await ctx.sleep(3_000);
  const viewB = (await containerOf(b, netId)) ?? {};
  ctx.log(`corpse on A: ${JSON.stringify(await containerOf(a, netId))}; on B: ${JSON.stringify(viewB)}`);
  assert.ok(!viewB[itemId], "A's put showed up in B's copy of the corpse (loot is per character, OT3-82)");
  const rolled = Object.keys(viewB).find((id) => id !== itemId && viewB[id] > 0);
  if (!rolled) {
    // note:, not SKIP -- the rest of the scenario runs and asserts (backlog 244).
    ctx.log(`note: the ${victim}'s roll was empty; the both-take-the-same-loot branch was not exercised`);
  } else {
    const had = { a: await countOf(a, rolled), b: await countOf(b, rolled) };
    // OT3-602: the take a player makes. The plain chesttake:<net>:<id> only ASKS the server for a
    // unit (s31's race) and moves nothing, so no pack could ever rise (sweeps 3 and 4: 0->0 for
    // both, though the server granted both takes). The '*' form is the window's click: a native
    // move out of the corpse with the container watch armed, reported as a take, and undone if the
    // server refuses it. Re-open first: the watch chest:open armed lasts 15 s (objects.lua).
    for (const x of [a, b]) await x.cmd(`chest:open:${netId}`);
    await ctx.sleep(2_000);
    for (const x of [a, b]) await x.eval("window.omw.state.chestTakeAll = ''; 'cleared'");
    await Promise.all([a.cmd(`chesttake:${netId}:${rolled}*`), b.cmd(`chesttake:${netId}:${rolled}*`)]);
    for (const x of [a, b]) {
      await x.waitFor(`String(window.omw.state.chestTakeAll||'') !== ''`, STEP, `${x.name}'s take of ${rolled} answered`);
      const res = String(await x.eval('window.omw.state.chestTakeAll'));
      assert.ok(/=[1-9]/.test(res), `${x.name}'s copy of the corpse had no ${rolled} to take (chestTakeAll "${res}")`);
    }
    let now = had;
    for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) {
      now = { a: await countOf(a, rolled), b: await countOf(b, rolled) };
      if (now.a > had.a && now.b > had.b) break;
    }
    // A refused take is undone a round trip later (MP_ContainerOpResult): it must still be there.
    await ctx.sleep(4_000);
    now = { a: await countOf(a, rolled), b: await countOf(b, rolled) };
    ctx.log(`both took ${rolled}: A ${had.a}->${now.a}, B ${had.b}->${now.b}`);
    assert.ok(now.a > had.a && now.b > had.b, `each looter must get their own ${rolled} (A ${had.a}->${now.a}, B ${had.b}->${now.b})`);
  }
  ctx.log('ok: each character looted their own copy of the kill');

  // --- 3. helper gold: everyone co-present and active (creditParty skips a member idle > 5 min).
  await c.cmd('snapto:' + C_SPOT);
  await c.waitFor('String(window.omw.state.cell||"") === "-2,-7"', STEP, 'C joined the others');
  const pose = async (x) => JSON.parse(await x.eval('window.omw.state.pose||"null"'));
  for (const x of [b, c]) {
    const h = presenceHeading(await pose(x), await Promise.all([a, b, c].filter((o) => o !== x).map(pose)));
    ctx.log(`${x.name} walks walk:${h.dx},${h.dy} (away from a member within ${NEAR_U} u, else north)`);
    await x.walk(h.dx, h.dy, 800, 10);
  }
  await ctx.sleep(4_000); // B's level 10 has long reached the server; poses settle
  let goldB = await countOf(b, GOLD), goldC = await countOf(c, GOLD);
  await a.cmd(`quest:${QUEST}:20`);
  await a.waitFor(stageExpr(20), STEP, 'A reached 20');
  const goldB1 = await goldAfter(ctx, b, goldB, HELPER_GOLD + MENTOR_BONUS);
  const goldC1 = await goldAfter(ctx, c, goldC, HELPER_GOLD);
  ctx.log(`stage 20: B +${goldB1 - goldB} (not on the quest, mentor), C +${goldC1 - goldC} (past the stage)`);
  assert.equal(goldB1 - goldB, HELPER_GOLD + MENTOR_BONUS, 'B (L10, not on the quest, helping a L1) must get helper gold + the mentor bonus');
  assert.equal(goldC1 - goldC, HELPER_GOLD, 'C (past the stage, no mentor) must get the plain helper gold');
  assert.equal(await stageOf(b), undefined, 'party credit put a quest B never started into B\'s journal');
  assert.equal(await stageOf(c), 30, 'C was past the stage and must keep 30');
  let paidB = goldB1 - goldB;
  goldB = goldB1; goldC = goldC1;

  // --- 4. A passes C: C is behind on a quest it is on, so it is CREDITED (journal), not paid.
  await a.cmd(`quest:${QUEST}:40`);
  await c.waitFor(stageExpr(40), STEP, "C's own journal advanced to 40 by party credit");
  const goldB2 = await goldAfter(ctx, b, goldB, HELPER_GOLD + MENTOR_BONUS);
  assert.equal(goldB2 - goldB, HELPER_GOLD + MENTOR_BONUS, 'B is still a helper (not on the quest) at stage 40');
  paidB += goldB2 - goldB; goldB = goldB2;
  await ctx.sleep(2_000);
  assert.equal(await countOf(c, GOLD), goldC, 'C was credited the stage and must not also be paid for it');
  ctx.log(`ok: C credited to 40 by the party; B paid ${paidB} so far`);

  // --- 5. the daily cap: keep paying B 60 a stage until 600, then nothing. On CAP_QUEST, which
  // neither helper is on, so each is a helper at every stage (B 60 as a mentor, C 40) and nobody
  // is credited a journal entry. Real stages only (OT3-659, the header).
  const capStages = [...CAP_STAGES];
  const writeCap = async () => {
    const stage = capStages.shift();
    await a.cmd(`quest:${CAP_QUEST}:${stage}`);
    await a.waitFor(stageExpr(stage, CAP_QUEST), STEP, `A reached ${CAP_QUEST} ${stage}`);
    return stage;
  };
  while (paidB + HELPER_GOLD + MENTOR_BONUS <= DAILY_CAP) {
    assert.ok(capStages.length > 1, `CAP_STAGES ran out before the cap (B paid ${paidB}); one more is needed for the capped stage`);
    const stage = await writeCap();
    const g = await goldAfter(ctx, b, goldB, HELPER_GOLD + MENTOR_BONUS);
    assert.equal(g - goldB, HELPER_GOLD + MENTOR_BONUS, `${CAP_QUEST} ${stage}: B should be paid ${HELPER_GOLD + MENTOR_BONUS}, got ${g - goldB}`);
    const gc = await goldAfter(ctx, c, goldC, HELPER_GOLD);
    assert.equal(gc - goldC, HELPER_GOLD, `${CAP_QUEST} ${stage}: C should be paid ${HELPER_GOLD}, got ${gc - goldC}`);
    paidB += g - goldB; goldB = g; goldC = gc;
  }
  ctx.log(`B has been paid ${paidB} today (cap ${DAILY_CAP})`);
  const over = await writeCap();
  // C is far under its own cap, so its 40 shows the party pass ran for this stage too.
  const gcOver = await goldAfter(ctx, c, goldC, HELPER_GOLD);
  assert.equal(gcOver - goldC, HELPER_GOLD, `${CAP_QUEST} ${over}: C (under its cap) should still be paid ${HELPER_GOLD}, got ${gcOver - goldC}`);
  await ctx.sleep(4_000);
  assert.equal(await countOf(b, GOLD), goldB, `the daily cap (${DAILY_CAP}) must stop the helper gold`);
  for (const [x, label] of [[b, 'B'], [c, 'C']]) {
    assert.equal(await stageOf(x, CAP_QUEST), undefined, `helper gold put a quest ${label} never started into ${label}'s journal`);
  }
  ctx.log('ok: the daily cap held');

  const errs = a.luaErrors().concat(b.luaErrors(), c.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: per-character kill credit and loot, helper and mentor gold, party credit, daily cap');
}
