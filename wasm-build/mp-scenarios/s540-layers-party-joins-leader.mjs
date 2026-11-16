// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s540: TWO LAYERS, ONE PARTY (OT3-503 Stage 4, [gateway.layers] on at softCap 1).
//   1. A is placed in layer 0; B, placed while layer 0 is at its soft cap, opens layer 1;
//   2. A whispers B across the layers (the shared-dir relay, persist/layerrelay.ts): B reads it;
//   3. A invites B to a party and B accepts: B is handed to the leader's layer (flush, lease
//      moved, SessionRedirect, the page reboots with a fresh ticket) and both play in layer 0,
//      party of two on both screens.
// Unrun at commit time: needs the tier2 server and an engine bake with net.lua's redirect and
// index.html's watchLayerRedirect (838b707f). Free data is enough (no retail).
import assert from 'node:assert/strict';
import { startGatewayAndClient } from './_gateway.mjs';
import { L0, L1, LAYER_RULES, STEP, addPlacedClient, befriend, waitInLayer, waitPlayers } from './_layers.mjs';

const GW_PORT = 19260;
export const bootTimeoutMs = 420_000;
export const serverRules = LAYER_RULES;

export default async function run(ctx) {
  const a = await startGatewayAndClient(ctx, { gwPort: GW_PORT, name: 'lay-a' });
  try {
    await a.client.waitFor('window.omw.state.state === "Joined"', 300_000, 'A is joined');
    await waitPlayers(ctx, GW_PORT, L0, 1, 'A plays in layer 0');
    const b = await addPlacedClient(ctx, GW_PORT, 'lay-b');
    assert.equal(b.layer, L1, `layer 0 is at its soft cap: B opens layer 1 (placed in ${b.layer})`);
    await b.client.waitFor('window.omw.state.state === "Joined"', 300_000, 'B is joined in layer 1');
    await waitPlayers(ctx, GW_PORT, L1, 1, 'B plays in layer 1');
    ctx.log('ok: A in layer 0, B in layer 1');

    const { ha, hb } = await befriend(ctx, a, b, 'laya', 'layb');

    // 2. A whisper by account key crosses the layers.
    const nonce = 'w' + Math.random().toString(36).slice(2, 10);
    await a.client.eval(`window.omw.send('chatx:whisper:' + ${JSON.stringify(b.account.toLowerCase())} + ':' + ${JSON.stringify('across ' + nonce)})`);
    await b.client.waitFor(`(window.omw.state.lastChat||"").includes(${JSON.stringify(nonce)})`, 15_000, 'the whisper reached B in layer 1');
    ctx.log('ok: a whisper crossed from layer 0 to layer 1');

    // 3. The party: B accepts A's invite and is moved to A's layer.
    await a.client.eval("window.omw.state.socialResult = ''; 'cleared'");
    await a.client.cmd(`social:PartyInvite:${hb}`);
    await a.client.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'PartyInvite'`, STEP, 'the invite was answered');
    const inv = JSON.parse(await a.client.eval('window.omw.state.socialResult'));
    assert.ok(inv.ok, `PartyInvite refused: ${inv.detail}`);
    await b.client.waitFor(`JSON.parse(window.omw.state.partyInvites||'[]').length > 0`, 60_000, 'B got the invite in layer 1');
    const inviter = JSON.parse(await b.client.eval("window.omw.state.partyInvites||'[]'"))[0].acct;
    await b.client.cmd(`social:PartyAccept:${inviter}`);
    await waitInLayer(ctx, GW_PORT, b.client, L0, 2, 'B joins the leader\'s layer');
    await waitPlayers(ctx, GW_PORT, L1, 0, 'layer 1 is empty after the move');
    for (const [who, cli] of [['A', a.client], ['B', b.client]]) {
      await cli.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length === 2`, 60_000, `${who} sees a party of two`);
    }
    ctx.log(`ok: ${hb} accepted ${ha}'s party in another layer and now plays in layer 0 with them`);
  } finally {
    await a.stop();
  }
}
