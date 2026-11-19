// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s128: TWO PLAYERS FIGHT IN A GATEWAY-SPAWNED WORLD. The whole point of playing together: take
// on the world's NPCs side by side, simulated by the world's own peer. Most fight scenarios run
// in the harness's own world; this one goes through the real gateway (retail data, the world
// spawns its own peer from the shared config via managedPeer) and both players hit the same
// mark: a land creature first (OT3-838: a townsperson in a guarded town is a crime, and the guard's
// arrest window ends the fight), each killing their own copy only when the mark is a townsperson (OT3-270).
import assert from 'node:assert/strict';
import { focus, armMelee, swingUntil, poseOf, probeOf as probeRec } from './_realfight.mjs';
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

    // THE MARK: a land creature both see, a named townsperson only when there is none (OT3-838).
    // A named NPC in a guarded town makes the fight a crime: full sweep on 75690b46, try 1, the pick
    // was eldafire, both players took a 40 bounty and a guard's arrest dialogue (no use bit while a
    // menu is open) ended both fights at 10 and 15 swings. s120 met the same thing (#175-#184) and
    // picks a creature first; the server admits a bounty drop only out of a conversation (#366), so
    // the bounty cannot simply be zeroed mid-fight. Never a fish (the swinger drowns), never Fargoth
    // (a story actor: an unlicensed blow is spared).
    const creatureRe = /^(mudcrab|scrib|rat|kwama .*|guar|alit|cliff racer|kagouti|nix-hound|shalk)$/i;
    const ma = await poseOf(host.client).catch(() => null);
    const near = (q) => (r1, r2) => (ma ? Math.hypot(q[r1].x - ma.x, q[r1].y - ma.y) - Math.hypot(q[r2].x - ma.x, q[r2].y - ma.y) : 0);
    let pa, pb, victim;
    ({ found: victim, probes: [pa, pb] } = await pickUntil(ctx, () => Promise.all([probeOf(host.client), probeOf(guest.client)]), (pa, pb) => {
      const both = (r) => r !== 'player' && pb[r] && !pa[r].dead && !pb[r].dead && !pa[r].guard;
      const creatures = Object.keys(pa).filter((r) => both(r) && (pa[r].n ?? 1) === 1 && (pb[r].n ?? 1) === 1 && creatureRe.test(r)).sort(near(pa));
      return creatures.find((r) => Number(pa[r].z) > 0) ?? creatures[0]
        ?? Object.keys(pa).find((r) => both(r) && !/mudcrab|scrib|rat|slaughterfish|kwama|fargoth|vodunius nuccius/.test(r));
    }));
    assert.ok(victim, `need a living mark both see: host=${JSON.stringify(Object.keys(pa))} guest=${JSON.stringify(Object.keys(pb))}`);
    const creature = creatureRe.test(victim);
    ctx.log(`the mark: "${victim}" (${creature ? 'a creature: one shared death' : 'a townsperson: each player kills their own copy (OT3-270)'})`);
    // FOR REAL: W to walk up, the mouse button to swing (_realfight.mjs).
    const pair = [host.client, guest.client];
    for (const c of pair) { await focus(c); await armMelee(c); }
    const isDeadOn = (c) => async () => (await c.eval(deadOrGoneExpr(victim))) === true;
    let fights;
    if (creature) {
      // ONE SHARED DEATH: the guest's own blow must reach the world's peer first (the creature's
      // health, mirrored from the peer onto the guest's puppet, drops), then the host kills it.
      const hp0 = Number((await probeOf(guest.client))[victim]?.hp);
      const hurtOnGuest = async () => { const r = (await probeOf(guest.client))[victim]; return !r || r.dead === true || Number(r.hp) < hp0; };
      const g = await swingUntil(ctx, guest.client, () => probeRec(guest.client, victim), hurtOnGuest, { budgetMs: 240_000 });
      assert.ok(await hurtOnGuest(), `"${victim}" never lost health on the guest's screen after ${g.swings} swing(s): the guest's hits are not reaching the world's peer`);
      ctx.log(`ok: the guest's blow reached the peer ("${victim}" hp ${hp0} -> ${(await probeOf(guest.client))[victim]?.hp ?? 'gone'})`);
      // A blow can kill a small creature outright: then the host proves its own blows on the next one.
      let hostMark = victim;
      if (await isDeadOn(guest.client)()) {
        const qa = await probeOf(host.client), qb = await probeOf(guest.client);
        hostMark = Object.keys(qa).filter((r) => r !== victim && r !== 'player' && qb[r] && !qa[r].dead && !qa[r].guard && creatureRe.test(r)).sort(near(qa))[0] ?? victim;
        ctx.log(`  (the guest's blow killed "${victim}" outright; the host fights "${hostMark}")`);
      }
      const h = await swingUntil(ctx, host.client, () => probeRec(host.client, hostMark), async () => (await host.client.eval(deadOrGoneExpr(hostMark))) === true, { budgetMs: 240_000 });
      assert.ok((await host.client.eval(deadOrGoneExpr(hostMark))) === true, `"${hostMark}" never died on the host's screen after ${h.swings} swing(s): the host's hits are not reaching the world's peer`);
      await guest.client.waitFor(deadOrGoneExpr(hostMark), STEP, `"${hostMark}" died on the guest's screen too (a creature's death is shared)`);
      fights = [h, g];
    } else {
      fights = await Promise.all(pair.map((c, i) => swingUntil(ctx, c, () => probeRec(c, victim), isDeadOn(c), { budgetMs: 240_000, side: i * Math.PI })));
    }
    ctx.log(`real swings: host ${fights[0].swings}, guest ${fights[1].swings}`);
    ctx.log(`hitFwd host=${await host.client.eval('window.omw.state.hitFwd')} guest=${await guest.client.eval('window.omw.state.hitFwd')}`);
    if (!creature) {
      assert.ok(await isDeadOn(host.client)(), `"${victim}" never died on the host's screen: the host's hits are not reaching the world's peer`);
      assert.ok(await isDeadOn(guest.client)(), `"${victim}" never died on the guest's screen: the guest's hits are not reaching the world's peer`);
    }
    ctx.log(`PASS: both players' real blows reached the world's peer ("${victim}")`);
  } finally {
    host.stop();
  }
}
