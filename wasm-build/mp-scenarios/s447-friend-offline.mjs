// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s447: A FRIEND WHO IS OFFLINE. Player journey: you friend someone, they close the tab, you
// open your friends list, you try to bring them to you, and they come back. Ticket OT3-439
// (umbrella, "friend offline"); social.ts presenceGraceMs (15 s), invite(), setAvailability().
// s100 covers the invite between two players who are both online; nothing covered what the
// list and the invite do when one of them is not.
//
// What it proves:
//   1. Two friends (handles by the profile: hook, then FriendRequest / FriendAccept) both show
//      each other as online.
//   2. B closes the tab. After the 15 s grace A's friends list still holds B, by name and
//      account, with online=false (the row is not dropped and not stuck online).
//   3. A invites the offline friend: the server ACCEPTS it (an invite is stored for an account,
//      "come to my world", and is delivered when they are next in a world) -- ok:true.
//   4. B logs in again with the same account: A's list shows B online again, and the stored
//      invite reaches B as a card that names A by handle.
//   5. B sets availability to offline while in the game: A's row for B reads online=false at
//      once, and A's invite is refused `not_online`; back to online, A's row is online again.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the harness label maps to the account `<label>-<runId>`, so a second launchClient with the
//     same label and the same gateway url is the same account (addClient builds it that way).
//   - the friends mirror (window.omw.state.friends) is re-pushed on the PresenceUpdate that
//     follows the grace, not only on the next FriendList.
// GATEWAY, no peer, no retail data. Unrun at commit time.
import assert from 'node:assert/strict';
import { startGatewayAndClient, addClient, grantLockerSession, WORLD_ID } from './_gateway.mjs';
import { befriend } from './_social.mjs';

const STEP = 30_000;
const GW_PORT = 19230; // ten apart from its neighbours
export const bootTimeoutMs = 420_000;

const friendsOf = async (c) => JSON.parse(await c.eval("window.omw.state.friends||'[]'"));
const rowOnline = (acct, on) => `(JSON.parse(window.omw.state.friends||'[]').find(function(f){return f.acct===${JSON.stringify(acct)};})||{}).online === ${on}`;
async function inviteResult(c, acct) {
  await c.eval("window.omw.state.socialResult = ''; 'cleared'");
  await c.cmd(`social:InviteSend:${acct}`);
  await c.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'InviteSend'`, STEP, 'the invite was answered');
  return JSON.parse(await c.eval("window.omw.state.socialResult||'{}'"));
}

export default async function run(ctx) {
  const host = await startGatewayAndClient(ctx, { gwPort: GW_PORT, name: 'off-host' });
  try {
    const guest = await addClient(ctx, GW_PORT, { name: 'off-guest' });
    const a = host.client;
    let b = guest.client;
    const tag = String(ctx.runId).replace(/[^a-z0-9]/gi, '').slice(-6);
    const hostHandle = `ohost${tag}`, guestHandle = `oguest${tag}`;
    await a.cmd(`profile:off-host@example.com:${hostHandle}`);
    await b.cmd(`profile:off-guest@example.com:${guestHandle}`);
    for (const [who, cli] of [['host', a], ['guest', b]]) {
      await cli.waitFor('window.omw.state.profileOk !== undefined', STEP, `${who} profile answered`);
      assert.equal(await cli.eval('window.omw.state.profileOk'), 'true', `${who} needs a handle`);
    }
    await befriend(a, b, hostHandle, guestHandle, STEP);
    const row0 = (await friendsOf(a))[0];
    const acctB = row0.acct;
    await a.waitFor(rowOnline(acctB, true), STEP, 'A sees the friend online');
    ctx.log(`ok: friends, B online (${JSON.stringify(row0)})`);

    // --- 2. B closes the tab; the row stays, marked offline, after the grace.
    b.close();
    await a.waitFor(rowOnline(acctB, false), 60_000, 'A sees the friend go offline (15 s grace)');
    const row1 = (await friendsOf(a)).find((f) => f.acct === acctB);
    assert.ok(row1, 'the offline friend was dropped from the list');
    assert.equal(row1.name, guestHandle, `the offline row lost the friend's name: ${JSON.stringify(row1)}`);
    assert.ok(!row1.playerId, `an offline friend still carries a player id (a stale click target): ${JSON.stringify(row1)}`);
    ctx.log('ok: the offline friend stays on the list, by name, offline');

    // --- 3. inviting an offline friend is accepted (it waits for them).
    const sent = await inviteResult(a, acctB);
    assert.equal(sent.ok, true, `inviting an offline friend was refused: ${JSON.stringify(sent)}`);

    // --- 4. B comes back: online again, and the invite is waiting.
    const url = `ws://127.0.0.1:${GW_PORT}/w/${WORLD_ID}`;
    b = await ctx.launchClient('off-guest', '', { mpUrl: url, homeUrl: url });
    await grantLockerSession(b, GW_PORT, guest.account);
    await a.waitFor(rowOnline(acctB, true), 90_000, 'A sees the friend online again');
    await b.waitFor(`JSON.parse(window.omw.state.invites||'[]').length > 0`, STEP, 'the invite that was sent while B was away is delivered');
    const card = JSON.parse(await b.eval("window.omw.state.invites||'[]'"))[0];
    assert.equal(card.name, hostHandle, `the waiting invite does not name the inviter by handle: ${JSON.stringify(card)}`);
    ctx.log('ok: B is back and the invite sent while they were away is on their screen');

    // --- 5. availability offline: in the game, but hidden and not invitable.
    await b.cmd('social:SetAvailability:offline');
    await a.waitFor(rowOnline(acctB, false), STEP, "A's row for B reads offline when B sets availability offline");
    const refused = await inviteResult(a, acctB);
    assert.equal(refused.ok, false, `an invite to a friend who is set offline was accepted: ${JSON.stringify(refused)}`);
    assert.equal(refused.detail, 'not_online', `the refusal is not "not_online": ${JSON.stringify(refused)}`);
    await b.cmd('social:SetAvailability:online');
    await a.waitFor(rowOnline(acctB, true), STEP, "A's row for B is online again");
    for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
    ctx.log('PASS: an offline friend stays listed, an invite waits for them, and an availability-offline friend is hidden and refused');
  } finally {
    host.stop();
  }
}
