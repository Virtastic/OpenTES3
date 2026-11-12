// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s128: TWO PLAYERS FIGHT IN A GATEWAY-SPAWNED WORLD. The whole point of playing together: take
// on the world's NPCs side by side, simulated by the world's own peer. Most fight scenarios run
// in the harness's own world; this one goes through the real gateway (retail data, the world
// spawns its own peer from the shared config via managedPeer) and both players hit the same
// peaceful NPC, each killing their own copy (OT3-270). (v1: a guest joined the host's party world; one world now.)
import assert from 'node:assert/strict';
import { focus, armMelee, swingUntil, probeOf as probeRec } from './_realfight.mjs';
import { startGatewayAndClient, addClient, grantLockerSession } from './_gateway.mjs';
import { pickUntil } from './_probe.mjs';
import { deadOrGoneExpr } from './_phase.mjs';

// WHERE YOU FELL, not the harness's Example Suite village (26,25): that point is open sea in
// retail, and a player the mark killed respawned among slaughterfish and swung at nothing for
// the rest of the fight (#159 s118: the mark 52 -> 32, then 'none within 400').
export const serverRules = 'respawnCellKey = ""';

export const managedPeer = true;
const STEP = 30_000;
const GW_PORT = 18980; // ten apart from its neighbours (see s102)
export const bootTimeoutMs = 420_000;
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));

export default async function run(ctx) {
  const BOOT = { retail: true, joinTimeoutMs: 420_000 };
  const host = await startGatewayAndClient(ctx, { gwPort: GW_PORT, name: 'fight-host', boot: BOOT });
  try {
    const guest = await addClient(ctx, GW_PORT, { name: 'fight-guest', boot: BOOT });
    const tag = String(ctx.runId).replace(/[^a-z0-9]/gi, '').slice(-6);
    const hostHandle = `fhost${tag}`, guestHandle = `fguest${tag}`;
    await host.client.cmd(`profile:fight-host@example.com:${hostHandle}`);
    await guest.client.cmd(`profile:fight-guest@example.com:${guestHandle}`);
    for (const [who, cli] of [['host', host.client], ['guest', guest.client]]) {
      await cli.waitFor('window.omw.state.profileOk !== undefined', STEP, `${who} profile answered`);
      assert.equal(await cli.eval('window.omw.state.profileOk'), 'true', `${who} needs a handle`);
    }
    await host.client.cmd(`social:FriendRequest:${guestHandle}`);
    await guest.client.waitFor(`JSON.parse(window.omw.state.friendRequests||'[]').length > 0`, STEP, 'the request arrives');
    await guest.client.cmd(`social:FriendAccept:${hostHandle}`);
    await host.client.waitFor(`JSON.parse(window.omw.state.friends||'[]').length === 1`, STEP, 'they are friends');
    // ONE WORLD (a10d277c): no joinfriend redial any more, so the host's roster is the one it got
    // when the guest first joined -- under the guest's login name, not the handle set since (a
    // ProfileSetup renames the session on the server, roster.rename, and tells no other client).
    // The connection id is the identity both sides agree on (global.lua mirrorRoster, selfId).
    await guest.client.waitFor('window.omw.state.state === "Joined" && String(window.omw.state.selfId||"") !== ""', 60_000, 'the guest is joined');
    const guestId = String(await guest.client.eval('window.omw.state.selfId'));
    const guestRow = `(JSON.parse(window.omw.state.players || '[]').find(function (p) { return String(p.id) === ${JSON.stringify(guestId)}; }) || {})`;
    await host.client.waitFor(`${guestRow}.id !== undefined`, 300_000, "the guest is inside the world");
    await grantLockerSession(guest.client, GW_PORT, guest.account);
    ctx.log("ok: the guest is in the world");

    // The world is simulated by its own peer: a holder that is neither of them.
    for (const [who, cli] of [['host', host.client], ['guest', guest.client]]) {
      await cli.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 300_000, `${who}: the world has a peer holding the cell`);
      await cli.waitFor('window.omw.state.isHolder === "false"', STEP, `${who} does not hold it`);
      await cli.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 120_000, `${who} puppets the cell actors`);
    }
    ctx.log(`ok: the world's peer holds the cell (holder=${await host.client.eval('window.omw.state.authorityHolder')})`);

    // Both hit the same NPC in the world; each kills their own copy (below).
    let pa, pb, victim;
    ({ found: victim, probes: [pa, pb] } = await pickUntil(ctx, () => Promise.all([probeOf(host.client), probeOf(guest.client)]), (pa, pb) => Object.keys(pa).find((r) => r !== 'player' && pb[r] && !pa[r].dead && !pa[r].guard && !/mudcrab|scrib|rat|slaughterfish|kwama|fargoth/.test(r))));
    assert.ok(victim, `need a living NPC both see: host=${JSON.stringify(Object.keys(pa))} guest=${JSON.stringify(Object.keys(pb))}`);
    const deadExpr = `((JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(victim)}]||{}).dead === true)`;
    // FOR REAL, host and guest at once: W to walk up, the mouse button to swing (_realfight.mjs).
    const pair = [host.client, guest.client];
    for (const c of pair) { await focus(c); await armMelee(c); }
    // EACH PLAYER'S OWN FIGHT (OT3-270): the mark is a peaceful unique NPC, so each player's first
    // blow forks the fight into their own phase and each kills their own copy. The claim kept is
    // the one this scenario exists for: the gateway world's own peer simulates the cell and BOTH
    // players' real blows reach it (s207 proves the privacy, s51 a shared death).
    // Dead on that screen, or already hidden there by the killer's own `dead` fact: the fork's
    // end writes it and applyViewerFacts can take the body away before a probe tick sees the
    // corpse (s157; _phase.mjs deadOrGoneExpr). The victim was in both probes when picked.
    const isDeadOn = (c) => async () => (await c.eval(deadOrGoneExpr(victim))) === true;
    const fights = await Promise.all(pair.map((c, i) => swingUntil(ctx, c, () => probeRec(c, victim), isDeadOn(c), { budgetMs: 240_000, side: i * Math.PI })));
    ctx.log(`real swings: host ${fights[0].swings}, guest ${fights[1].swings}`);
    ctx.log(`hitFwd host=${await host.client.eval('window.omw.state.hitFwd')} guest=${await guest.client.eval('window.omw.state.hitFwd')}`);
    assert.ok(await isDeadOn(host.client)(), `"${victim}" never died on the host's screen: the host's hits are not reaching the world's peer`);
    assert.ok(await isDeadOn(guest.client)(), `"${victim}" never died on the guest's screen: the guest's hits are not reaching the world's peer`);
    ctx.log(`PASS: host and guest each killed their own "${victim}" in the world`);
  } finally {
    host.stop();
  }
}
