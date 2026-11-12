// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s157: THE DEAD STAY DEAD ACROSS A PEER RESTART. The server records every death in the cell
// doc and sends the list with the cell state -- and two things swallowed it. The client
// indexed its puppets by the WIRE key ("c:<idx>:<file>") while the table is keyed by the
// local object id, so the replay matched nothing; and the simulator never received the cell
// record at all (relays were gated on where its avatar stood, and nothing asked at anchor),
// so after a restart it loaded the smuggler alive and streamed him standing. The holder now
// asks for the record when it takes a cell and kills the body for real; a late human resolves
// the wire key first. Kill an NPC (s109), restart the peer, and expect the corpse to
// stay a corpse.
//
// OT3-270: A TOWNSPERSON'S DEATH IS THE KILLER'S. A peaceful unique NPC (Fight < 80, a content
// ref without the Respawn flag) forks on the first blow: A fights a private copy, the death
// becomes A's `dead` fact (phase/fork.ts onDeath) and B, beside A, keeps the original standing.
// So the claim is now per screen: on A's the NPC stays dead (or, once a cell state is re-sent,
// hidden: applyViewerFacts turns a `dead` fact into a hidden ref) across the peer restart -- the
// fact lives on A's character, the restart only loses the variant -- and on B's he never died.
import assert from 'node:assert/strict';
import { focus, armMelee, swingUntil, probeOf as probeRec } from './_realfight.mjs';
import { pickUntil } from './_probe.mjs';
import { PEACEFUL, srvEvents, waitSrv } from './_phase.mjs';

// WHERE YOU FELL, not the harness's Example Suite village (26,25): that point is open sea in
// retail, and a player the mark killed respawned among slaughterfish and swung at nothing for
// the rest of the fight (#159 s118: the mark 52 -> 32, then 'none within 400').
export const serverRules = 'respawnCellKey = ""';

const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));

export default async function run(ctx) {
  let peer = ctx.startSimPeer('-2,-9');
  if (!peer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('bot-a', '', BOOT), ctx.launchClient('bot-b', '', BOOT)]);
  // OUTDOORS, in the cell the hand-started peer holds: a manual peer anchors nothing else
  // (that is the server-spawned peer's job, s118), and the restart below needs peer.stop().
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);
  const inside = await cellOf(a);
  for (const c of [a, b]) {
    await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 120_000, `${c.name}: the cell has a holder`);
  }

  // Not indrele rathryon (#175, #178: 92 real swings, hp stuck at 23 after the first two, while she
  // landed 105 fatigue-only blows -- a hand-to-hand NPC the swing loop cannot beat; the avatar's
  // attack state, stagger and input path were each ruled out from the log and character.cpp).
  let pa, pb, victim;
  ({ found: victim, probes: [pa, pb] } = await pickUntil(ctx, () => Promise.all([probeOf(a), probeOf(b)]), (pa, pb) =>
    // A PEACEFUL TOWNSPERSON nobody's quest names: never Fargoth (a story actor: an unlicensed
    // blow is spared, he would never die), never a guard (Respawn-flagged: a shared death), never a
    // creature (the mudcrab dies shared; a levelled one is re-rolled by the restart, #186).
    // Not indrele rathryon (#175, #178: a hand-to-hand NPC the swing loop cannot beat).
    PEACEFUL.find((r) => pa[r] && pb[r] && !pa[r].dead && !pb[r].dead && (pa[r].n ?? 1) === 1 && (pb[r].n ?? 1) === 1)));
  assert.ok(victim, `need a living peaceful townsperson visible to both: A=${JSON.stringify(Object.keys(pa))}`);
  const deadExpr = `((JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(victim)}]||{}).dead === true)`;
  // Dead on A's screen, or hidden there by A's `dead` fact (absent from the active actors).
  const goneOnA = `(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(victim)}];return !r||(r.dead===true&&!(r.hp>0));})()`;
  const hpB0 = (await probeOf(b))[victim].hp;
  // KILLED BY THE RELAY HOOK, not by real swings: this scenario is about the dead staying dead,
  // not about the fight (s118, s164 and s120 own that). The first blow is withheld on the peer and
  // forks the fight (the variant starts with it taken); the next ones land on A's copy.
  let died = false;
  for (let i = 0; i < 25 && !died; i++) {
    await a.cmd(`hitn:${victim}:500`);
    await ctx.sleep(1_500);
    died = (await a.eval(goneOnA)) === true;
  }
  ctx.log(`killed by the relay hook: died=${died}`);
  assert.ok(died, `"${victim}" never died on A's screen (s207 covers the private fight itself)`);
  const forks = srvEvents(ctx, 'phase.fork').filter((e) => e.refId === victim);
  assert.ok(forks.length >= 1, `A's blow on "${victim}" did not fork (no phase.fork for it): the peaceful-NPC rule (OT3-270) did not apply`);
  await waitSrv(ctx, 'phase.fork_end', (es) => es.find((e) => e.id === forks[0].id), STEP, 'the fork ended with the kill (A now holds the dead fact)');
  const rb = (await probeOf(b))[victim];
  assert.ok(rb && rb.dead !== true, `B saw "${victim}" die: a peaceful townsperson's death must be the killer's alone (OT3-270)`);
  assert.ok(!(rb.hp < hpB0), `"${victim}" lost health on B's screen (${hpB0} -> ${rb.hp}): the fight was not private`);
  ctx.log(`"${victim}" is dead on A's screen in "${inside}" and standing on B's; restarting the peer`);

  // The simulator dies and comes back cold: it loads the room from the content files.
  peer.stop();
  await ctx.sleep(3_000);
  await a.waitFor('String(window.omw.state.authorityHolder||"none") === "none"', 120_000, 'the cell lost its holder');
  peer = ctx.startSimPeer('-2,-9');
  assert.ok(peer, 'could not restart the peer');
  await a.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 300_000, 'the restarted peer re-took the cell');
  ctx.log('the peer holds the cell again; watching the corpse for 20 s');
  // Nothing may stand him up: not the fresh holder's stream, not a snapshot. Sampled over
  // time because a resurrection would arrive with the first actor batch, not at once.
  // Both signals: the local death state, and the HOLDER's hp as mirrored onto the puppet --
  // a corpse the fresh simulator reloaded alive keeps its death pose here while its mirrored
  // health climbs back above zero.
  const rowOf = (c) => c.eval(`JSON.stringify((JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(victim)}]||null))`).then(JSON.parse);
  const wordA = (r) => (!r ? 'gone' : (r.dead === true && !(r.hp > 0)) ? 'dead' : `ALIVE(dead=${r.dead},hp=${r.hp})`);
  const wordB = (r) => (!r ? 'MISSING' : r.dead !== true ? 'standing' : `DEAD(hp=${r.hp})`);
  const seen = [], stood = [], bLost = [];
  for (let i = 0; i < 10; i++) {
    await ctx.sleep(2_000);
    const [ra, rb2] = await Promise.all([rowOf(a), rowOf(b)]);
    seen.push(`${wordA(ra)}/${wordB(rb2)}`);
    stood.push(!!ra && ra.dead !== true);
    bLost.push(!rb2 || rb2.dead === true);
  }
  ctx.log(`over 20 s after the restart (A/B): ${seen.join(' ')}`);
  // Standing up is dead=false. The fresh peer's FIRST stats report can carry the record's live
  // health for a sample before the death record lands (#138), so hp is judged from the 3rd sample.
  assert.ok(!stood.some(Boolean), `"${victim}" stood up again on A's screen after the peer restart: A's death fact never reached the simulator`);
  assert.ok(seen.slice(2).every((s) => s.startsWith('dead/') || s.startsWith('gone/')), `"${victim}" is dead on A's screen but the peer keeps reporting health for it: ${seen.join(' ')}`);
  assert.ok(!bLost.some(Boolean), `B lost "${victim}" across the restart: A's private death leaked into the shared world: ${seen.join(' ')}`);
  ctx.log('PASS: a townsperson the killer killed stays dead for the killer across a peer restart, and alive for everyone else');
}
