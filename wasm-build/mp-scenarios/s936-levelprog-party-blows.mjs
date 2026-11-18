// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s936: LONG BLADE RAISED BY REAL BLOWS WITH A FRIEND IN THE PARTY ADVANCES THE LEVEL BAR (OT3-776).
// Reported on v1: "after hosting a game and inviting a friend (Social, O), levelling Long Blade by
// fighting doesn't advance the level progress bar in multiplayer; in solo it does."
// In OpenTES3 the player's swing hits an AI-off puppet and is cancelled; the peer's avatar lands
// the blow and forwards the successful hit (AvatarSkillUse -> SelfSkillUse); the owner's client
// feeds it to its own I.SkillProgression (player.lua MP_SelfSkillUse, OT3-447 weapon gate,
// OT3-91 party gain), whose vanilla handler raises the skill AND counts the rise into the level
// progress and the Strength / combat skill-up counters (playerskillhandlers.lua).
//   1. A and B form a party (A invites B by name, B accepts).
//   2. A becomes a Warrior (Long Blade major, combat specialization: setclass:warrior) and draws an
//      iron longsword at Long Blade 40.
//   3. Twice: A's Long Blade progress is set just short of a point (skillprog:longblade:0.97) and
//      A swings for real at a creature near Seyda Neen (_realfight.mjs) until Long Blade rises.
//      After each rise A's level progress, Strength and combat counters (levelprog:) are one
//      higher than before it.
//   4. Relog: A comes back with the same counters (the server stores what PlayerLevel declared).
// RETAIL DATA + a simulating sim peer required.
import assert from 'node:assert/strict';
import { focus, armMelee, swingUntil, probeOf } from './_realfight.mjs';

const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
const SPOT = '-12500,-53100,512'; // inside -2,-7 (s198's fight spot)
const RISES = 2;

const netObjs = async (c) => JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'));
async function levelProg(c) {
  await c.eval("if (window.omw.state) window.omw.state.levelProg = null; 'cleared';");
  await c.cmd('levelprog');
  await c.waitFor("typeof window.omw.state.levelProg === 'string'", 10_000, `${c.name} reported its level progress`);
  const s = String(await c.eval('window.omw.state.levelProg'));
  const out = {};
  for (const kv of s.split(';')) { const [k, v] = kv.split('='); out[k] = Number(v); }
  assert.ok(Number.isFinite(out.p), `levelprog answered "${s}"`);
  return out;
}
async function skillOf(c) {
  await c.eval("if (window.omw.state) window.omw.state.skillOf = null; 'cleared';");
  await c.cmd('skillof:longblade');
  await c.waitFor("typeof window.omw.state.skillOf === 'string'", 10_000, `${c.name} reported Long Blade`);
  return Number(await c.eval('window.omw.state.skillOf'));
}

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-7');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let a = await ctx.launchClient('lp-a', '', BOOT);
  const b = await ctx.launchClient('lp-b', '', BOOT);
  const nameOf = (x) => `${x}-${ctx.runId}`;
  for (const x of [a, b]) await x.waitFor('window.omw.state.journalSynced === "true"', STEP, `${x.name} synced`);

  // --- 1. the party (s198's steps).
  await a.eval("window.omw.state.socialResult = ''; 'cleared'");
  await a.cmd(`social:PartyInvite:${nameOf('lp-b')}`);
  await a.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'PartyInvite'`, STEP, 'the invite was answered');
  const res = JSON.parse(await a.eval('window.omw.state.socialResult'));
  assert.ok(res.ok, `PartyInvite refused: ${res.detail}`);
  await b.waitFor(`JSON.parse(window.omw.state.partyInvites||'[]').length > 0`, STEP, 'B got the invite');
  const from = JSON.parse(await b.eval("window.omw.state.partyInvites||'[]'"))[0].acct;
  await b.cmd(`social:PartyAccept:${from}`);
  for (const x of [a, b]) {
    await x.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length === 2`, STEP, `${x.name} sees a party of two`);
  }
  ctx.log('ok: A and B are partied');

  // --- 2. a Warrior with a sword.
  await a.cmd('setclass:warrior');
  await ctx.sleep(2_000);
  await armMelee(a, undefined, 40);
  const lp0 = await levelProg(a);
  assert.equal(lp0.counts, 1, `Long Blade must be a major or minor skill of A's class for its rise to count (setclass:warrior did not take: ${JSON.stringify(lp0)})`);
  ctx.log(`A before: Long Blade ${await skillOf(a)}, level progress ${JSON.stringify(lp0)}`);

  // --- 3. real blows, B beside A.
  await a.cmd('snapto:' + SPOT);
  await b.cmd('snapto:' + SPOT);
  await a.waitFor('Object.keys(JSON.parse(window.omw.state.netObjects||"{}")).length > 0', 120_000, 'A built a named creature');
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', STEP, 'A puppeted the cell actors');
  await focus(a);
  let lp = lp0;
  for (let i = 1; i <= RISES; i++) {
    const before = await skillOf(a);
    await a.cmd('skillprog:longblade:0.97');
    let rose = false;
    for (let tries = 0; tries < 4 && !rose; tries++) {
      // A living creature A sees (a fresh one when the last one died).
      const objs = await netObjs(a);
      let victim = null;
      for (const rec of Object.values(objs)) {
        const p = await probeOf(a, rec);
        if (p && p.dead !== true) { victim = rec; break; }
      }
      assert.ok(victim, `rise ${i}: no living creature near A to train on`);
      const fight = await swingUntil(ctx, a, () => probeOf(a, victim), async () => (await skillOf(a)) > before
        || ((await probeOf(a, victim)) || {}).dead === true, { budgetMs: 180_000 });
      rose = (await skillOf(a)) > before;
      ctx.log(`rise ${i}: ${fight.swings} real swings at ${victim}, Long Blade ${before} -> ${await skillOf(a)}`);
    }
    assert.ok(rose, `rise ${i}: Long Blade never rose from the avatar's blows (the forwarded hit did not reach SkillProgression)`);
    await ctx.sleep(1_000);
    const now = await levelProg(a);
    ctx.log(`rise ${i}: level progress ${JSON.stringify(now)}`);
    assert.equal(now.p, lp.p + 1, `rise ${i}: the level bar did not advance (progress ${lp.p} -> ${now.p})`);
    assert.equal(now.strength, lp.strength + 1, `rise ${i}: the Strength skill-up counter did not advance`);
    assert.equal(now.combat, lp.combat + 1, `rise ${i}: the combat specialization counter did not advance`);
    lp = now;
  }
  ctx.log(`ok: ${RISES} Long Blade rises by real blows in a party advanced the level bar ${lp0.p} -> ${lp.p}`);

  // --- 4. relog: the counters come back.
  await ctx.sleep(3_000); // the 1 s progression diff has declared PlayerLevel
  a.close();
  await ctx.sleep(3_000);
  a = await ctx.launchClient('lp-a', '', BOOT);
  await a.waitFor('window.omw.state.restored === "1"', 180_000, 'relog: rejoin restore applied');
  await ctx.sleep(2_000);
  const back = await levelProg(a);
  ctx.log(`relog: level progress ${JSON.stringify(back)}`);
  assert.equal(back.p, lp.p, `relog: level progress ${lp.p} came back as ${back.p}`);
  assert.equal(back.strength, lp.strength, 'relog: the Strength counter did not survive');
  assert.equal(back.combat, lp.combat, 'relog: the combat counter did not survive');
  ctx.log('PASS: Long Blade rises from real blows with a friend in the party advance the level bar, and it survives a relog');
}
