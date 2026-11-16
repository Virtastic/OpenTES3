// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s542: A PARTY SPLIT ACROSS LAYERS STILL TALKS (OT3-503 Stage 4, [gateway.layers] on).
//   1. A (layer 0) and B (layer 1) befriend and form a party: B is moved to layer 0 (s540);
//   2. the operator moves B back to layer 1 by account (POST /admin/api/layers/move, run as
//      /layer move in layer 0 under the operator): the party now spans two layers;
//   3. party chat both ways reaches the other layer through the relay; a whisper too.
// Unrun at commit time: needs the tier2 server and an engine bake (net.lua redirect,
// index.html watchLayerRedirect). Free data is enough.
import assert from 'node:assert/strict';
import { startGatewayAndClient } from './_gateway.mjs';
import { L0, L1, LAYER_RULES, STEP, addPlacedClient, befriend, ownerAuth, waitInLayer, waitPlayers } from './_layers.mjs';
import { grantLockerSession } from './_gateway.mjs';

const GW_PORT = 19280;
export const bootTimeoutMs = 420_000;
export const serverRules = LAYER_RULES;

const say = (c, channel, to, text) => c.eval(`window.omw.send(${JSON.stringify(`chatx:${channel}:${to}:${text}`)})`);
const heard = (c, nonce, what) => c.waitFor(`(window.omw.state.lastChat||"").includes(${JSON.stringify(nonce)})`, 15_000, what);

export default async function run(ctx) {
  const a = await startGatewayAndClient(ctx, { gwPort: GW_PORT, name: 'pcx-a' });
  const base = `http://127.0.0.1:${GW_PORT}/admin/api`;
  try {
    await a.client.waitFor('window.omw.state.state === "Joined"', 300_000, 'A is joined');
    await waitPlayers(ctx, GW_PORT, L0, 1, 'A plays in layer 0');
    const b = await addPlacedClient(ctx, GW_PORT, 'pcx-b');
    assert.equal(b.layer, L1, `B opens layer 1 (placed in ${b.layer})`);
    await b.client.waitFor('window.omw.state.state === "Joined"', 300_000, 'B is joined in layer 1');
    const { hb } = await befriend(ctx, a, b, 'pcxa', 'pcxb');

    await a.client.cmd(`social:PartyInvite:${hb}`);
    await b.client.waitFor(`JSON.parse(window.omw.state.partyInvites||'[]').length > 0`, 60_000, 'B got the invite');
    await b.client.cmd(`social:PartyAccept:${JSON.parse(await b.client.eval("window.omw.state.partyInvites||'[]'"))[0].acct}`);
    await waitInLayer(ctx, GW_PORT, b.client, L0, 2, 'B joins the leader\'s layer');

    // 2. The operator splits them again (a rebalance). The reboot needs a fresh locker grant.
    await grantLockerSession(b.client, GW_PORT, b.account);
    const auth = await ownerAuth(GW_PORT);
    const mv = await fetch(`${base}/layers/move`, { method: 'POST', headers: auth,
      body: JSON.stringify({ account: b.account.toLowerCase(), to: L1, reason: 's542 rebalance' }) });
    const mvBody = await mv.json();
    assert.equal(mv.status, 200, JSON.stringify(mvBody));
    assert.equal(mvBody.ok, true, mvBody.message);
    await waitInLayer(ctx, GW_PORT, b.client, L1, 1, 'B is moved back to layer 1');
    await b.client.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length === 2`, STEP, 'B is still in the party');

    // 3. Party chat and a whisper, both directions, across the layers.
    const n1 = 'p' + Math.random().toString(36).slice(2, 10);
    await say(a.client, 'party', '', `regroup ${n1}`);
    await heard(b.client, n1, 'A\'s party line reached B in layer 1');
    const n2 = 'p' + Math.random().toString(36).slice(2, 10);
    await say(b.client, 'party', '', `on my way ${n2}`);
    await heard(a.client, n2, 'B\'s party line reached A in layer 0');
    const n3 = 'w' + Math.random().toString(36).slice(2, 10);
    await say(b.client, 'whisper', a.account.toLowerCase(), `psst ${n3}`);
    await heard(a.client, n3, 'B\'s whisper reached A in layer 0');
    ctx.log('ok: a party split across two layers hears each other (party chat and whispers)');
  } finally {
    await a.stop();
  }
}
