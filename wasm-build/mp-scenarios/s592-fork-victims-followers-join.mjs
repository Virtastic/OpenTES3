// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s592: A FORKED VICTIM'S FOLLOWERS COME TO ITS AID, IN THE ATTACKER'S PHASE ONLY (OT3-553).
//
// A player's blow on a peaceful content NPC is withheld on the shared original and forks the
// fight into the attacker's own copy (OT3-269/270, s207). Vanilla's actorAttacked also pulls
// every actor siding with the victim into the fight (getActorsSidingWith: who follows or
// escorts it, and whom it follows). A fork copied only the victim: its friends follow the
// ORIGINAL, outside the attacker's phase, so attacking a boss with bodyguards was one on one.
// Now the peer asks every actor near a forked victim whether it sides with it (companion.lua
// mpForkSider) and each one that would itself fork on that player's blow joins the RUNNING fork
// (ActorForkRequest allyOf=<victim>; server: phase.fork_joined with allyOf).
//
// THE PLACE: Balmora, Council Club (Morrowind.esm, read with server/tools/esm-reader.mjs).
//   vadusa sathryon   Fight 30, not Respawn, no AI_F of her own: the VICTIM (a blow forks her).
//   marasa aren       Fight 50, AI_F "vadusa sathryon" in her NPC record: a follower.
//   sovor trandel     Fight 30, AI_F "vadusa sathryon" in his NPC record: a follower.
// The follow packages are the game's own (no hook sets them), none of the three is a story
// actor, and all three are placed once in the cell. A and B both start in the room; B never
// lifts a hand.
//   1. A strikes Vadusa once (hitn: relay hook, a small blow): the server forks her
//      (phase.fork), and at least one of her followers joins THAT fork (phase.fork_joined with
//      the same id and phase and allyOf = her ref).
//   2. The joined follower's copy exists in the fork's phase and nowhere else: the server asked
//      the peer for a variant of it in that one phase (phase.variant_request), the peer stood
//      it up ("[mp] variant <ref>|<phase> ... ready"), and A alone holds a `forked` fact on it.
//   3. On A's screen the follower is fighting A (its AI stack holds Combat: the holder's fight,
//      relayed to the fork's members only).
//   4. On B's screen, sampled twice a second from before the blow, Vadusa and both followers
//      stand, lose no health and hold no Combat package: the originals are calm. B holds no
//      `forked` fact, and the shared world recorded no death.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - "Balmora, Council Club" is a valid ?start= cell and the managed peer anchors it.
//   - the followers' record AI_F resolves its target on the peer (AiFollow::getTarget by record
//     id), so I.AI.getTargets('Follow') on the follower lists Vadusa (companion.lua followsActor).
//   - the followprobe: hook on A reaches the body the fork's variant drives (one body per record
//     on a client), so the relayed Combat is readable there.
//   - a level-1 character with +60 health outlasts three level-9 copies for the few seconds
//     the assertions need; a death is reported in the failure text, not hidden.
// SERVER CONFIG: [phases] forkAllies = true (the default).
// RETAIL DATA + the managed sim peer + TEST_HOOKS. Unrun at commit time (needs the engine bake
// with OT3-553's client Lua and a peer build).
import assert from 'node:assert/strict';
import { aiProbe, aiProbeUntil } from './_companion.mjs';
import { raisePool } from './_dayone.mjs';
import { BOOT, RETAIL, STEP, acctName, factsOf, hasFact, ownerToken, peerLines, probeAll, srvEvents, waitSrv } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n[phases]\nforkAllies = true\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
const CELL = 'Balmora, Council Club';
const LEADER = 'vadusa sathryon';
const SIDERS = ['marasa aren', 'sovor trandel'];
const ALL = [LEADER, ...SIDERS];
const barsOf = async (c) => String(await c.eval('window.omw.state.selfStats||""'));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: CELL };
  const a = await ctx.launchClient('fs-a', '', boot);
  const b = await ctx.launchClient('fs-b', '', boot);
  for (const c of [a, b]) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets the Council Club (the managed peer anchors the room)`);
    for (const rec of ALL) {
      await c.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}];return !!r&&r.dead!==true&&(r.n||1)===1;})()`, 120_000,
        `${c.name} sees one living "${rec}" in "${await c.eval('String(window.omw.state.cell||"")')}"`);
    }
  }
  const token = await ownerToken(ctx);
  // The followers' own packages, as the holder runs them (companion.lua's 5 s diagnostic).
  const followLine = (rec) => peerLines(ctx).filter((l) => l.toLowerCase().includes(`follow on peer: ${rec}`)).at(-1);
  for (const until = Date.now() + 45_000; Date.now() < until && !SIDERS.some(followLine);) await ctx.sleep(1_000);
  for (const rec of SIDERS) ctx.log(`peer on ${rec}'s follow: ${followLine(rec) ?? '(no "Follow on peer" line yet: its active package is not Follow)'}`);

  await raisePool(a).catch((e) => ctx.log(`  (A's health was not raised: ${e.message})`));
  const before = await probeAll(b);
  const hp0 = Object.fromEntries(ALL.map((rec) => [rec, before[rec].hp]));
  for (const rec of ALL) assert.ok(!/combat/i.test(await aiProbe(b, rec)), `"${rec}" already holds a Combat package on B's screen before anyone struck`);
  // B watches the three originals from before the blow to the end, in its own page.
  await b.eval(`(function(){ window.__s592 = {}; var recs = ${JSON.stringify(ALL)}; window.__s592t = setInterval(function(){ var p = JSON.parse(window.omw.state.actorProbe||"{}");
    recs.forEach(function(r){ var x = p[r]; (window.__s592[r] = window.__s592[r] || []).push(x ? (x.dead ? 'dead' : Math.round(x.hp)) : 'gone'); }); }, 500); return 'ok'; })()`);

  // --- 1. one small blow on the leader: her fight forks, her followers join it.
  const forksBefore = srvEvents(ctx, 'phase.fork').length;
  await a.cmd(`hitn:${LEADER}:2`);
  let fork;
  try {
    fork = await waitSrv(ctx, 'phase.fork', (ev) => ev.slice(forksBefore).find((e) => e.refId === LEADER), STEP, `A's blow forked ${LEADER}`);
  } catch (e) {
    const capped = srvEvents(ctx, 'phase.fork_capped').map((x) => JSON.stringify(x)).join(' | ') || 'none';
    const peer = peerLines(ctx).filter((l) => l.toLowerCase().includes(LEADER)).slice(-6).join('\n    ') || 'none';
    throw new Error(`${e.message}\n  capped: ${capped}\n  peer on ${LEADER}:\n    ${peer}`);
  }
  ctx.log(`fork ${fork.id}: ${LEADER} (${fork.refKey}) in phase ${fork.phase}`);
  const joinedOf = () => srvEvents(ctx, 'phase.fork_joined').filter((e) => e.id === fork.id && SIDERS.includes(String(e.refId)));
  try {
    await waitSrv(ctx, 'phase.fork_joined', () => joinedOf().length > 0, STEP, `a follower of ${LEADER} joined fork ${fork.id}`);
  } catch (e) {
    const peer = peerLines(ctx).filter((l) => /fork|sider|variant/i.test(l)).slice(-12).join('\n    ') || 'none';
    const capped = srvEvents(ctx, 'phase.fork_capped').map((x) => JSON.stringify(x)).join(' | ') || 'none';
    throw new Error(`${e.message}\n  followers on the peer: ${SIDERS.map((r) => followLine(r) ?? `${r}: no Follow line`).join(' | ')}\n  capped: ${capped}\n  peer:\n    ${peer}\n`
      + '  (no join: the follower never answered mpForkSider (its Follow target did not resolve to the victim), an engine without OT3-553, or [phases] forkAllies off)');
  }
  // The second follower is asked in the same pass: give it the time the first took, no more.
  for (const until = Date.now() + 10_000; Date.now() < until && joinedOf().length < SIDERS.length;) await ctx.sleep(500);
  const joined = joinedOf();
  ctx.log(`joined: ${joined.map((j) => `${j.refId} (${j.refKey}) allyOf=${j.allyOf}`).join('; ')}`);
  for (const j of joined) {
    assert.equal(j.allyOf, fork.refKey, `${j.refId} joined as an ally of ${j.allyOf}, not of ${LEADER} (${fork.refKey})`);
    assert.equal(j.phase, fork.phase, `${j.refId} joined in phase ${j.phase}, the fork runs in ${fork.phase}`);
    assert.equal(j.cellKey, fork.cellKey, `${j.refId} joined in another cell`);
  }
  assert.equal(srvEvents(ctx, 'phase.fork').slice(forksBefore).filter((e) => SIDERS.includes(String(e.refId))).length, 0,
    'a follower started a fork of its own instead of joining its leader\'s');
  const sider = joined[0];
  const rec = String(sider.refId);

  // --- 2. the follower's copy: one variant, in the fork's phase, and the peer stood it up.
  const asked = () => srvEvents(ctx, 'phase.variant_request').filter((e) => e.key === sider.refKey && e.cellKey === fork.cellKey);
  await waitSrv(ctx, 'phase.variant_request', () => asked().length > 0, STEP, `the server asked the peer for a variant of ${rec}`);
  assert.deepEqual([...new Set(asked().map((e) => e.phase))], [fork.phase], `${rec} has a variant outside the attacker's phase ${fork.phase}`);
  const ready = `variant ${sider.refKey}|${fork.phase} ready`;
  for (const until = Date.now() + 60_000; !peerLines(ctx).some((l) => l.includes(ready));) {
    if (Date.now() > until) {
      throw new Error(`the peer never stood ${rec}'s copy up ("[mp] ${ready}"); it said:\n    ${peerLines(ctx).filter((l) => l.includes(`variant ${sider.refKey}`)).slice(-6).join('\n    ') || 'nothing about that variant'}`);
    }
    await ctx.sleep(500);
  }
  const [fa, fb] = [await factsOf(ctx, token, acctName(ctx, 'fs-a')), await factsOf(ctx, token, acctName(ctx, 'fs-b'))];
  for (const key of [fork.refKey, sider.refKey]) {
    assert.ok(hasFact(fa, fork.cellKey, key, 'forked'), `A holds no forked fact on ${key}: ${JSON.stringify(fa).slice(0, 500)}`);
    assert.ok(!hasFact(fb, fork.cellKey, key), `the bystander B holds a fact on ${key}: ${JSON.stringify(fb).slice(0, 500)}`);
  }

  // --- 3. on A's screen the follower fights A.
  const onA = await aiProbeUntil(ctx, a, rec, (s) => /pkg:Combat|active=Combat/.test(s), 60_000);
  assert.ok(onA.ok, `${rec}'s copy is not fighting A on A's screen (AI stack: ${onA.said}; A's bars ${await barsOf(a)}; `
    + `disengaged: ${JSON.stringify(srvEvents(ctx, 'phase.fork_disengaged').filter((e) => e.id === fork.id))}; ended: ${JSON.stringify(srvEvents(ctx, 'phase.fork_end').filter((e) => e.id === fork.id))})`);
  ctx.log(`on A: ${rec} ${onA.said}`);

  // --- 4. the bystander saw three calm townspeople the whole time.
  for (const r of ALL) {
    const said = await aiProbe(b, r);
    assert.ok(!/combat/i.test(said), `"${r}" holds a Combat package on the bystander's screen: ${said}`);
  }
  const seen = JSON.parse(await b.eval('(function(){ clearInterval(window.__s592t); return JSON.stringify(window.__s592); })()'));
  for (const r of ALL) {
    const s = seen[r] || [];
    ctx.log(`"${r}" on B's screen: ${s.join(' ')}`);
    assert.ok(s.length > 4 && s.every((v) => typeof v === 'number'), `"${r}" died or vanished on the bystander's screen: ${s.join(' ')}`);
    assert.ok(s.every((hp) => hp >= hp0[r] - 0.5), `"${r}" lost health on B's screen (${hp0[r]} -> min ${Math.min(...s)}): the fight was not private`);
  }
  assert.equal(srvEvents(ctx, 'world.kill').filter((e) => ALL.includes(String(e.refId).toLowerCase())).length, 0, 'the shared world recorded a death in the Council Club');
  for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  ctx.log(`PASS: A's blow on ${LEADER} brought ${joined.map((j) => j.refId).join(' and ')} into A's fork; B saw none of it`);
}
