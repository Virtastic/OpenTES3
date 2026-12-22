// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1334: A FRIEND'S STRAY BLOWS ON YOUR COMPANION ARE FRIENDLY HITS, COUNTED FOR THE FRIEND
// (OT3-1063, finding 018, 14bac4e45).
//
// Vanilla forgives a follower its leader's first three blows (MWMechanics::friendlyHit: it
// complains and fights only from the 4th). With friends the other members of the leader's party
// fight beside it too, and before 14bac4e45 one stray swing of theirs was an assault or a fork:
// the companion fought them (a peaceful unique: a forked copy, whose death was permanent for the
// whole party), and they got a bounty. Now a blow by a member of the leader's party is friendly,
// counted PER ATTACKER: the friend's own 4th turns the companion on the friend, never on its
// leader, and the friend's blows do not use up the leader's grace.
//   1. A and B form a party in Seyda Neen (s198's handshake), and A recruits a peaceful NPC
//      (dlg: + follow:, s114/s593's path; the server admits the claim, the holder aims it at A);
//   2. B stands beside it and strikes it three times (hitn:, small blows, each waited for on the
//      peer's "hit on peer" line): no fork of it, it is not fighting (A's probe), it still
//      follows A (no actor.follow_turned), and B has no bounty;
//   3. B's 4th blow turns it on B: the server forks it with B as the attacker (forkrule's
//      FRIENDLY_HITS, per attacker), and the follow of A is not dropped (the fork is not A's);
//   4. A's own next blow is still forgiven: no fork with A as the attacker, no follow_turned, and
//      A has no bounty.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM (as s561/s593):
//   - the party table reaches the peer before the blows (PvpPairs `pt`, pushed on every party
//     change; the scenario waits PARTY_SETTLE_MS after the party forms);
//   - the hitn: hook's blow goes through the peer's friendlyHit (s561), one counted blow per
//     command, and a blow that leaves no peer line within 15 s is logged and not counted;
//   - the picked NPC is a peaceful unique content actor, so a turn is a fork (phase.fork); a
//     non-unique one would be an assault and a fight instead, which this scenario reads as "no fork"
//     and fails on step 3 with the peer's lines.
// RETAIL DATA + the managed sim peer + TEST_HOOKS (dlg, follow, hitn, followprobe, social).
// Engine rebake (C++ and client Lua) and peer image with 14bac4e45. Unrun at commit time.
import assert from 'node:assert/strict';
import { aiProbe, goToCompanion } from './_companion.mjs';
import { PEACEFUL, RETAIL, STEP, partyUp, peerLines, pickShared, rowOf, seydaPair, srvEvents, waitSrv } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
const FRIENDLY_HITS = 4; // forkrule.lua: an attacker's 4th blow turns a companion
const PARTY_SETTLE_MS = 5_000;
const LABELS = ['fhc-a', 'fhc-b'];

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const [a, b] = await seydaPair(ctx, LABELS);
  const idOf = async (c) => Number(await c.eval('window.omw.state.playerId||0'));
  const aId = await idOf(a), bId = await idOf(b);
  assert.ok(aId > 0 && bId > 0, `no player ids (A ${aId}, B ${bId})`);
  await partyUp(ctx, a, [[b, LABELS[1]]]);
  await ctx.sleep(PARTY_SETTLE_MS);

  // --- 1. A recruits a peaceful NPC.
  const rec = await pickShared(ctx, [a, b], PEACEFUL);
  const start = await rowOf(a, rec);
  ctx.log(`A recruits "${rec}"`);
  const peerSays = (needle) => peerLines(ctx).filter((l) => l.toLowerCase().includes(needle));
  await a.cmd(`snapto:${Math.round(start.x + 80)},${Math.round(start.y)},${Math.round(start.z + 8)}`);
  await a.waitFor(`Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.actorProbe||"{}"), ${JSON.stringify(rec)})`, 60_000, `"${rec}" is an active actor on A's client`);
  for (let attempt = 1; ; attempt++) {
    await a.cmd(`dlg:${rec}`);
    const granted = await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, `the dialogue lock on "${rec}"`).then(() => true).catch(() => false);
    if (granted) break;
    if (attempt >= 3) throw new Error(`the dialogue lock on "${rec}" was never granted (${await a.eval('window.omw.state.dialogueLock')})`);
    await ctx.sleep(3_000);
  }
  const claimsBefore = srvEvents(ctx, 'actor.follow_claim').length;
  await a.cmd(`follow:${rec}`);
  await a.cmd('dlg:release');
  const claim = await waitSrv(ctx, 'actor.follow_claim', (ev) => ev.slice(claimsBefore).find((e) => e.from === a.name && e.follow !== null && e.follow !== undefined), STEP,
    `the server admitted A's claim on "${rec}"`);
  ctx.log(`claim: ${claim.key} follows player ${claim.follow} in ${claim.cellKey}`);
  const at = await goToCompanion(ctx, a, rec, start);
  await b.cmd(`snapto:${Math.round(at.x - 80)},${Math.round(at.y)},${Math.round(at.z + 8)}`);
  await ctx.sleep(8_000); // B's avatar on the peer, beside the companion

  const forks = () => srvEvents(ctx, 'phase.fork').filter((e) => e.refId === rec || e.refKey === claim.key);
  const turned = () => srvEvents(ctx, 'actor.follow_turned').filter((e) => e.key === claim.key);
  const hitLines = () => peerSays(`hit on peer: ${rec}`).length;
  const bountyOf = async (c) => Number(await c.eval('window.omw.state.bounty||"0"') || 0);
  const peerTail = () => peerLines(ctx).filter((l) => l.toLowerCase().includes(rec)).slice(-10).join('\n    ') || 'none';
  /** One small blow from `c`, waited for on the peer (or the fork it caused). */
  const blow = async (c, n) => {
    const lines = hitLines(), f0 = forks().length;
    await c.cmd(`hitn:${rec}:2`);
    for (const until = Date.now() + 15_000; Date.now() < until; await ctx.sleep(300)) {
      if (forks().length > f0 || hitLines() > lines) break;
    }
    if (hitLines() === lines && forks().length === f0) ctx.log(`  (${c.name}'s blow ${n} left no line on the peer within 15 s)`);
    await ctx.sleep(2_000); // the verdict and its relays
  };
  assert.equal(forks().length, 0, `"${rec}" was already forked before anyone struck`);

  // --- 2. B's first three blows: friendly.
  for (let n = 1; n < FRIENDLY_HITS; n++) {
    await blow(b, n);
    const f = forks();
    if (f.length) throw new Error(`B's blow ${n} on A's companion forked it (a friend's blow is friendly): ${JSON.stringify(f.at(-1))}\n  peer:\n    ${peerTail()}`);
    const said = await aiProbe(a, rec).catch((e) => `ERR:${e.message}`);
    assert.ok(!/combat/i.test(said), `A's companion is fighting after B's blow ${n}: ${said}`);
    assert.equal(turned().length, 0, `A's companion stopped following A after B's blow ${n}`);
    assert.equal(await bountyOf(b), 0, `B got a bounty for a friendly blow ${n} on A's companion`);
  }
  assert.ok(hitLines() >= 1, 'no blow of B ever reached the companion on the peer (nothing was tested)');
  ctx.log(`B's three blows forgiven: no fork, not fighting, still following A, no bounty (${hitLines()} peer hit lines)`);

  // --- 3. B's 4th turns it on B, not on A.
  await blow(b, FRIENDLY_HITS);
  let fork = forks().find((e) => e.attacker === bId);
  if (!fork) fork = await waitSrv(ctx, 'phase.fork', () => forks().find((e) => e.attacker === bId), 8_000, 'the fork of B\'s 4th blow').catch(() => undefined);
  if (!fork) throw new Error(`B's 4th blow did not turn A's companion on B (no phase.fork with attacker ${bId}); forks: ${JSON.stringify(forks())}\n  peer:\n    ${peerTail()}`);
  assert.ok(!forks().some((e) => e.attacker === aId), 'a fork names A as the attacker: B\'s blows turned the companion on its leader');
  assert.equal(turned().length, 0, 'the follow of A was dropped for a fight A never started');
  ctx.log(`B's 4th blow forked "${rec}" against B: fork ${fork.id} (${fork.members} member(s))`);

  // --- 4. A's own next blow: still forgiven (A's count is A's own).
  const f0 = forks().length;
  await blow(a, 1);
  const afterA = forks().slice(f0);
  assert.ok(!afterA.some((e) => e.attacker === aId), `A's first blow on its own companion was not forgiven: ${JSON.stringify(afterA)}\n  peer:\n    ${peerTail()}`);
  assert.equal(turned().length, 0, 'A\'s own first blow dropped its companion\'s follow');
  assert.equal(await bountyOf(a), 0, 'A got a bounty for a friendly blow on its own companion');
  for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  ctx.log(`PASS: B's blows 1-3 forgiven, B's 4th turned "${rec}" on B, A's own blow still forgiven`);
}
