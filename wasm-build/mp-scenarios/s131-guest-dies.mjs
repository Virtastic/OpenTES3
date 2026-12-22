// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s131: ONE OF TWO PLAYERS DIES. Death and respawn (s22) in a gateway-spawned, peer-ruled world:
// the dead player must come back to life in that world -- moved to its respawn point, health
// restored -- and not be bounced out or left on a dead socket, while the other player sees them
// again. Dying is the most ordinary thing that happens to a helper.
import assert from 'node:assert/strict';
import { startGatewayAndClient, addClient, grantLockerSession } from './_gateway.mjs';
import { drown } from './_death.mjs';
import { watchViews } from './_viewwatch.mjs';

// The world spawns its own peer (the gateway config carries simPeer under
// managedPeer, s128/s143): a peer-ruled world where the guest's body can actually drown.
export const managedPeer = true;
const STEP = 30_000;
const GW_PORT = 19010; // ten apart from its neighbours (see s102)
export const bootTimeoutMs = 420_000;
const poseOf = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"null"'));

export default async function run(ctx) {
  const BOOT = { retail: true, joinTimeoutMs: 420_000 }; // retail: the sea bed is in Morrowind.esm, and so is the peer's world
  const host = await startGatewayAndClient(ctx, { gwPort: GW_PORT, name: 'die-host', boot: BOOT });
  let views;
  try {
    const guest = await addClient(ctx, GW_PORT, { name: 'die-guest', boot: BOOT });
    views = watchViews([host.client, guest.client], ctx); // finding 1398: the host's view broke here as the guest went under
    const tag = String(ctx.runId).replace(/[^a-z0-9]/gi, '').slice(-6);
    const hostHandle = `dhost${tag}`, guestHandle = `dguest${tag}`;
    await host.client.cmd(`profile:die-host@example.com:${hostHandle}`);
    await guest.client.cmd(`profile:die-guest@example.com:${guestHandle}`);
    for (const [who, cli] of [['host', host.client], ['guest', guest.client]]) {
      await cli.waitFor('window.omw.state.profileOk !== undefined', STEP, `${who} profile answered`);
      assert.equal(await cli.eval('window.omw.state.profileOk'), 'true', `${who} needs a handle`);
    }
    await host.client.cmd(`social:FriendRequest:${guestHandle}`);
    await guest.client.waitFor(`JSON.parse(window.omw.state.friendRequests||'[]').length > 0`, STEP, 'the request arrives');
    await guest.client.cmd(`social:FriendAccept:${hostHandle}`);
    await host.client.waitFor(`JSON.parse(window.omw.state.friends||'[]').length === 1`, STEP, 'they are friends');
    // ...AND A PARTY (OT3-524). Since OT3-176 (ccd77309) '<name> has fallen.' goes to the victim's
    // cell and party only, never to the whole server: a friend is not told. The guest drowns on the
    // seabed in -3,-9 while the host stands in Seyda Neen (-2,-9), so a friends-only pair waited
    // the full 300 s on a line the server never sends to the host (the guest had died, respawned at
    // the harness point in 26,25 and was being bitten there). A helper who should hear of your
    // death is a party member; the party also gets the 30 s downed window before the respawn.
    await host.client.eval("window.omw.state.socialResult = ''; 'cleared'");
    await host.client.cmd(`social:PartyInvite:${guestHandle}`);
    await host.client.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'PartyInvite'`, STEP, 'the party invite was answered');
    const inv = JSON.parse(await host.client.eval('window.omw.state.socialResult'));
    assert.ok(inv.ok, `PartyInvite refused: ${inv.detail}`);
    await guest.client.waitFor(`JSON.parse(window.omw.state.partyInvites||'[]').length > 0`, STEP, 'the guest got the party invite');
    const inviter = JSON.parse(await guest.client.eval("window.omw.state.partyInvites||'[]'"))[0].acct;
    await guest.client.cmd(`social:PartyAccept:${inviter}`);
    for (const [who, cli] of [['host', host.client], ['guest', guest.client]]) {
      await cli.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length === 2`, STEP, `${who} sees a party of two`);
    }
    // ONE WORLD (a10d277c; s128 d670c8c5): the host's roster row for the guest may still carry the
    // guest's login name rather than the handle set since, so the guest is found by connection id,
    // the identity both sides agree on (global.lua mirrorRoster, selfId). s102 covers the rename.
    await guest.client.waitFor('window.omw.state.state === "Joined" && String(window.omw.state.selfId||"") !== ""', 300_000, 'guest is joined and knows its id');
    const guestId = String(await guest.client.eval('window.omw.state.selfId'));
    const guestRow = `(JSON.parse(window.omw.state.players || '[]').find(function (p) { return String(p.id) === ${JSON.stringify(guestId)}; }) || {})`;
    await host.client.waitFor(`${guestRow}.id !== undefined`, 120_000, "the guest is inside the world");
    await guest.client.waitFor('window.omw.state.state === "Joined"', 60_000, 'the guest is joined');
    await grantLockerSession(guest.client, GW_PORT, guest.account);
    ctx.log("ok: the guest is in the world");

    // The guest dies BY DAMAGE, on the world's own peer (backlog 241; sethp:0 was a client
    // claim, and a peer-ruled world with no peer in the scenario proved nothing): drowned on
    // the sea bed west of town -- which is also far from the spawn point, so the respawn is
    // a visible move (s22's lesson).
    await guest.client.waitFor('Number(window.omw.state.hp||"0") > 0', STEP, 'the guest has health');
    await guest.client.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, "the world is peer-held around the guest");
    const at = await poseOf(guest.client);
    await drown(guest.client, ctx);
    const before = await poseOf(guest.client);
    assert.ok(Math.hypot(before.x - at.x, before.y - at.y) > 500, 'the guest did not move away from the spawn point');
    // THE HOST SEES IT: the puppet falls (the relayed bars hit zero) and gets up again with
    // the revive. Nobody asserted this before; a death that only the dying player saw is
    // half a death.
    // OUT OF VIEW OR NOT, THE HOST IS TOLD (486): the respawn plugin says '<name> has fallen.' to the
    // victim's cell and party (OT3-176), and the host is in the party. The puppet is not the witness -- the sea bed is a cell from the host (the
    // respawn then brings the guest back to Seyda Neen's spawn point, OT3-524), so the host's puppet of the guest is despawned by view
    // culling before, during or after the fall, and 'puppet.dead' / a counter of it passed one run in two
    // (#179, #181, #183, #186). The server's line reaches the host whatever the geometry.
    await host.client.waitFor(`String(window.omw.state.chatLog||"").indexOf(${JSON.stringify(guestHandle + ' has fallen')}) >= 0`, 300_000, 'the host is told the guest died (20 s of breath, then 3 hp/s on the peer)');
    // Respawn: moved, alive again, and STILL in the world with the host watching. In a party the
    // body lies downed for DOWNED_MS (30 s, respawn.ts) before it goes home, inside this window.
    let pose = before;
    const by = Date.now() + 90_000;
    while (Date.now() < by) {
      pose = await poseOf(guest.client);
      if (pose && Math.hypot(pose.x - before.x, pose.y - before.y) > 300) break;
      await ctx.sleep(500);
    }
    assert.ok(pose && Math.hypot(pose.x - before.x, pose.y - before.y) > 300, 'the guest never respawned (no move to the respawn point)');
    await guest.client.waitFor('Number(window.omw.state.hp||"0") > 0', 15_000, 'health restored after the respawn');
    assert.equal(await guest.client.eval('window.omw.state.state'), 'Joined', 'the guest must still be connected after dying');
    await host.client.waitFor(`${guestRow}.id !== undefined`, STEP, "the host still sees the guest after the respawn");
    ctx.log(`PASS: the guest died and respawned inside the world (${Math.round(Math.hypot(pose.x - before.x, pose.y - before.y))} units away), still a guest the host can see`);
  } finally {
    await views?.stop().catch((e) => ctx.log(`the views could not be told: ${e}`));
    host.stop();
  }
}
