// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s340 (OT3-278, dialogue F5/F6): TWO PLAYERS START THE SAME ESCORT. A asks an NPC to escort
// them (s123's chain). B then talks to the same NPC -- granted, and NOT parked: it keeps walking
// for A -- and asks it too. The second claim is never silently dropped: a phase-relevant NPC
// forks a private copy for B (escort.ts), any other NPC refuses OUT LOUD (ScriptOrderRefused
// follower_owned, mirrored as scriptOrderRefused; a server line in B's chat) and B's client
// takes its local package back off. A's escort is untouched either way.
// OT3-749: since OT3-739 a phase-relevant NPC is forked for the FIRST recruiter too (server
// actor.follow_claim by:"fork"): A's guide is A's private copy and the shared original stays at
// its post, escorting nobody. B then talks to that original, and holding it for the talk is right
// (A's own talk got the same hold); the no-park checks are for the case where A's escort IS the
// shared original. Forked, the checks become: any hold B's talk made is on the original (no
// vphase), never on A's copy, and A's copy still walks.
import assert from 'node:assert/strict';
import { pickUntil } from './_probe.mjs';
import { srvEvents } from './_phase.mjs';

const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const DEST = { x: -12288, y: -69632, z: 87 }; // the spawn point: known dry land (s123)
// OT3-893: A POINT BEHIND THE GUIDE, never on its way: `k` u from `q` on the side away from
// DEST (2D). B was put 80 u WEST of the guide, which is toward DEST (west-north-west of the
// town), and A's stride was a fixed 540 u from where A stood, so from under 580 u away it landed
// PAST the guide: behind A's line of approach, which is in front of a guide walking away from A.
// On 2771453d teleri helvi walked 130 u once A caught up and then stood 45 s with A 81 u off (in
// escort range), B 133 u off almost dead on her straight line to DEST, peer "dest 1948 away"
// unchanged and no hold anywhere (the no-park checks passed). Where B and A stand is the
// scenario's choice, not what it tests (B's talk does not park A's escort), so neither is put
// between the guide and its destination. Why she stood is not proven by the logs; if a guide
// still stands with A beside it and nobody ahead, that is the engine's escort, not the scenario.
// OT3-1002 (0ed264dd): it was the peer. A's stride (a >256 u jump) is a follow-teleport on the
// peer, and that CARRIED A's followers onto A's landing: eldafire, waiting 527 u ahead, went 116 u
// back (peer "dest 1209" -> "1324") onto A's spot and stood 45 s with A 36 u off in her way. An
// open-world jump within 800 u no longer carries (shared.followersWalkTo); a failure says how far
// the guide went BACK between two of the peer's lines, which is what a carry looks like.
const behind = (q, k) => {
  const dx = q.x - DEST.x, dy = q.y - DEST.y, l = Math.hypot(dx, dy) || 1;
  return { x: q.x + dx * k / l, y: q.y + dy * k / l };
};

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('bot-a', '', BOOT), ctx.launchClient('bot-b', '', BOOT)]);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);

  let pa, pb, rec;
  ({ found: rec, probes: [pa, pb] } = await pickUntil(ctx, () => Promise.all([probeOf(a), probeOf(b)]), (pa, pb) => Object.keys(pa).find((r) => r !== 'player' && pb[r] && !pa[r].dead && !pa[r].guard
    && !/mudcrab|scrib|rat|slaughterfish|kwama|cliff/.test(r) && dist2(pa[r], DEST) > 800)));
  assert.ok(rec, 'need a living NPC visible to both, standing away from the spawn');
  const start = pa[rec];
  const escortCmd = `escort:${rec}:${DEST.x},${DEST.y},${DEST.z}`;
  const startEscort = async (c, label) => {
    await c.cmd(`dlg:${rec}`);
    await c.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, `${label}: the dialogue lock on "${rec}" was granted`)
      .catch(async (e) => { ctx.log(`${label} dialogueLock mirror: ${await c.eval('window.omw.state.dialogueLock')}`); throw e; });
    await ctx.sleep(500);
    await c.cmd(escortCmd);
    await c.waitFor('/^sent:/.test(window.omw.state.followClaim||"")', 30_000, `${label}: the escort claim went out while the lock was held`);
  };

  // A recruits first (the owner of the shared NPC).
  await a.cmd(`snapto:${Math.round(start.x + 80)},${Math.round(start.y)},${Math.round(start.z + 8)}`);
  await ctx.sleep(4_000);
  await startEscort(a, 'A');
  await a.cmd('dlg:release');
  await ctx.sleep(3_000);
  const aForked = srvEvents(ctx, 'actor.follow_claim', 1e9).some((e) => e.from === a.name && e.by === 'fork');
  ctx.log(`A's claim on "${rec}": ${aForked ? 'forked (A\'s guide is A\'s private copy, OT3-739)' : 'the shared original'}`);

  // B walks up and asks the same NPC.
  const now = (await probeOf(b))[rec] || start;
  const bAt = behind(now, 80);
  await b.cmd(`snapto:${Math.round(bAt.x)},${Math.round(bAt.y)},${Math.round(now.z + 8)}`);
  await ctx.sleep(4_000);
  await b.eval('window.omw.state.scriptOrderRefused = ""');
  // Evidence of a park, counted from here: the server's hold for a talk (quests.dialogue_hold
  // hold=true) and the peer's park of the body ('[mp] dialogue hold ON on <rec>').
  const recRe = rec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const holdsOn = () => String(ctx.serverLogTail(1e9)).split('\n').filter((l) => l.includes('"quests.dialogue_hold"') && l.includes('"hold":true'));
  const peerHoldsOn = () => (String(ctx.peerLogFull?.() ?? '').match(new RegExp(`\\[mp\\] dialogue hold ON on ${recRe}:`, 'g')) || []).length;
  const escortDests = () => [...String(ctx.peerLogFull?.() ?? '').matchAll(new RegExp(`\\[mp\\] Escort on peer: ${recRe} leader=\\S+ at \\S+; dest (\\d+) away`, 'g'))].map((m) => Number(m[1]));
  // OT3-893: the leader distance on the peer's last escort lines, so a failed walk says whether
  // the guide waited for A (out of range) or stood with A beside it.
  const escortLeaders = () => [...String(ctx.peerLogFull?.() ?? '').matchAll(new RegExp(`\\[mp\\] Escort on peer: ${recRe} leader=\\S+ at (\\S+); dest`, 'g'))].map((m) => m[1]);
  // OT3-894: the engine's own word on a guide that stands with its charge in range (aiescort.cpp,
  // sim peer only): its path, how it was built, and every stop pathTo makes without a word.
  const escortStalls = () => String(ctx.peerLogFull?.() ?? '').split('\n').filter((l) => l.includes('[mp] escort stall on peer: ') && l.toLowerCase().includes(rec.toLowerCase()));
  const holds0 = holdsOn().length, peerHolds0 = peerHoldsOn();
  await startEscort(b, 'B');
  // Not parked for A: while B talks, A's guide still walks. The server decides at the grant
  // (dialogue_not_parked why=follow) and the peer's body never gets the park; that is the
  // verdict. Walking is the other half, judged where it is simulated -- the peer's escort
  // line, every ~5 s, "dest N away" -- and on A's screen as a fallback. An escort walks only
  // while its charge is within ~450 (+ half extent) and, once it stopped, waits until the
  // charge is back within ~250 (aiescort.cpp): one fixed +300 snap left A outside that and
  // the guide waited for A on both sweep-4 attempts (the peer logged leader 526/376/2383 u
  // away, active=Escort, no hold). So A strides after it as in s123, for as long as it takes
  // at the harness's 1-2 fps, landing just short of it (strides of 512+ so the avatar follows).
  // OT3-893: the stride lands BEHIND the guide (away from DEST), 100-220 u off it, never past
  // it: a fixed 540 u stride from under 580 u away put A in front of the guide, on its way. Past
  // 256 u the peer teleports the avatar there; within it the pose stream walks it (global.lua).
  let before;
  for (const until = Date.now() + 20_000; !before && Date.now() < until;) {
    before = (await probeOf(a))[rec];
    if (!before) await ctx.sleep(1_000);
  }
  assert.ok(before, `"${rec}" is not on A's screen while B talks to it`);
  const pose0 = JSON.parse(await a.eval('window.omw.state.pose||"null"'));
  let stood = pose0 ? { x: pose0.x, y: pose0.y, z: pose0.z } : { x: before.x + 300, y: before.y, z: before.z + 8 };
  const dests0 = escortDests(), peerDest0 = dests0.length ? dests0[dests0.length - 1] : undefined, nDests0 = dests0.length;
  let after = before, peerGain = 0, screenGain = 0, strides = 0;
  for (const until = Date.now() + 45_000; Date.now() < until;) {
    const q = (await probeOf(a))[rec];
    if (q) {
      after = q;
      screenGain = dist2(before, DEST) - dist2(q, DEST);
      const gap = Math.hypot(q.x - stood.x, q.y - stood.y, q.z - stood.z);
      if (gap >= 330) {
        let land = behind(q, 100);
        for (let k = 100; k <= 220; k += 30) {
          land = behind(q, k);
          if (Math.hypot(land.x - stood.x, land.y - stood.y) >= 300) break;
        }
        stood = { x: land.x, y: land.y, z: q.z + 8 };
        await a.cmd(`snapto:${Math.round(stood.x)},${Math.round(stood.y)},${Math.round(stood.z)}`);
        strides++;
      }
    }
    const ds = escortDests();
    if (peerDest0 !== undefined && ds.length > nDests0) peerGain = peerDest0 - Math.min(...ds.slice(nDests0));
    if (peerGain > 40 || screenGain > 40) break;
    await ctx.sleep(2_000);
  }
  ctx.log(`while B talked, "${rec}" got ${Math.round(peerGain)} u closer to the destination on the peer (from ${peerDest0 ?? 'n/a'}), `
    + `${Math.round(screenGain)} u on A's screen (moved ${Math.round(dist2(before, after))}); A strode ${strides}x`);
  const newHolds = holdsOn().slice(holds0);
  const peerParks = peerHoldsOn() - peerHolds0;
  await b.cmd('dlg:release');

  // The second claim: a private copy, or a refusal B is told about. Never neither.
  let refused = '';
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    refused = String(await b.eval('window.omw.state.scriptOrderRefused||""'));
    if (refused) break;
    await ctx.sleep(1_000);
  }
  const phases = String(await b.eval('JSON.stringify(window.omw.state.phase||null)'));
  ctx.log(`B's second claim: refused=${JSON.stringify(refused)} phase=${phases}`);
  if (refused) {
    assert.match(refused, /^ai:(follower_owned|escort_capped)$/, `B was refused for an unexpected reason: ${refused}`);
  } else {
    // Forked: B's own copy is the one that follows B. The original keeps A's escort.
    const qb = (await probeOf(b))[rec];
    assert.ok(qb, `"${rec}" vanished from B's screen with neither a copy nor a refusal`);
  }
  if (aForked) {
    // The original B talked to escorts nobody: a hold on it is the normal talk. A's copy is never held.
    const onCopy = newHolds.filter((l) => { try { return JSON.parse(l.slice(l.indexOf('{'))).vphase; } catch { return false; } });
    assert.equal(onCopy.length, 0, `B's talk held A's private copy of "${rec}" on the server: ${onCopy.join(' | ')}`);
  } else {
    assert.equal(newHolds.length, 0, `B's talk parked "${rec}" on the server while it escorted A: ${newHolds.join(' | ')}`);
    assert.equal(peerParks, 0, `the peer parked "${rec}" (dialogue hold ON) while it escorted A and B talked to it`);
  }
  // OT3-1002: the largest step BACK from the destination between two of the peer's escort lines
  // since B's talk began: a guide that walks or waits never gains 100 u of distance in 5 s.
  const destsNow = escortDests().slice(Math.max(0, nDests0 - 1));
  let back = 0;
  for (let i = 1; i < destsNow.length; i++) back = Math.max(back, destsNow[i] - destsNow[i - 1]);
  assert.ok(peerGain > 40 || screenGain > 40, `"${rec}" did not walk toward A's destination while B talked to it (peer ${Math.round(peerGain)} u, A's screen ${Math.round(screenGain)} u) although A kept up with it (peer leader distance on its last escort lines: ${escortLeaders().slice(-4).join(', ') || 'n/a'}; largest step back on the peer: ${back} u${back >= 100 ? ', carried onto its leader?' : ''}; engine: ${escortStalls().slice(-1)[0]?.replace(/^.*\[mp\] escort stall on peer: /, '') || 'no stall line'})`);
  ctx.log(`ok: B's escort of "${rec}" was ${refused ? 'refused out loud' : 'given a private copy'}, and A's ${aForked ? 'private copy' : 'escort'} kept walking`);
}
