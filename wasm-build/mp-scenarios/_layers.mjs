// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Shared setup for the OT3-503 LAYER scenarios (s540-s542): a real gateway with
// [gateway.layers] on and a soft cap of ONE, so the first player packs into layer 0
// (`vvardenfell`) and the second opens layer 1 (`vvardenfell-l1`). docs/PEER-CLUSTER-STAGE4.md.
//
// The gateway reads the shared dir's config, which is the harness world's (ctx.serverDataDir):
// so a layer scenario exports LAYER_RULES as its serverRules. The harness's own world (id
// "default") then also runs with layers on; it is not a layer of the world and nobody joins it.
//
// Library, not a scenario (the leading underscore keeps the harness's scan off it).
import assert from 'node:assert/strict';
import { grantLockerSession, harnessSession } from './_gateway.mjs';

export const L0 = 'vvardenfell';
export const L1 = 'vvardenfell-l1';
export const STEP = 30_000;

/** softCap 1: the second player opens layer 1. hardCap 4: a party may still join (s540).
 *  relayPollMs 250: cross-layer chat within a quarter second plus a beat. */
export const LAYER_RULES = '[gateway.layers]\nenabled = true\nmaxLayers = 2\nsoftCap = 1\nhardCap = 4\nleaseSec = 120\nrelayPollMs = 250\n';

const pub = async (gwPort, id) => {
  try { return await (await fetch(`http://127.0.0.1:${gwPort}/worlds/${id}`)).json(); } catch { return {}; }
};

/** Poll the gateway's public listing until `id` reports `n` players (its 5 s status poll). */
export async function waitPlayers(ctx, gwPort, id, n, what) {
  const by = Date.now() + 120_000;
  let last = {};
  while (Date.now() < by) {
    last = await pub(gwPort, id);
    if (last.up && last.playerCount === n) return;
    await ctx.sleep(1000);
  }
  throw new Error(`${what}: ${id} never reported ${n} player(s) (last: ${JSON.stringify(last)})`);
}

/**
 * A player PLACED by the gateway: POST /worlds answers the layer the router chose (held,
 * party, friends, pack, open, overflow), and the client dials THAT layer through the gateway.
 * (_gateway.mjs addClient always dials layer 0, which a placed account is redirected away
 * from: right, but a race with the locker grant this helper avoids.) Returns
 * { client, account, layer }.
 */
export async function addPlacedClient(ctx, gwPort, name, boot = {}) {
  const account = `${name}-${ctx.runId}`;
  const token = await harnessSession(gwPort, account);
  const mk = await fetch(`http://127.0.0.1:${gwPort}/worlds`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ id: L0 }),
  });
  assert.equal(mk.status, 200, `${name} must be placed in a layer (${mk.status})`);
  const layer = (await mk.json()).id;
  const by = Date.now() + 120_000;
  while (Date.now() < by && !(await pub(gwPort, layer)).up) await ctx.sleep(1000);
  assert.ok((await pub(gwPort, layer)).up, `${name}'s layer ${layer} must come up`);
  const url = `ws://127.0.0.1:${gwPort}/w/${layer}`;
  const client = await ctx.launchClient(name, '', { mpUrl: url, homeUrl: url, ...boot });
  await grantLockerSession(client, gwPort, account);
  return { client, account, layer };
}

/** A client the server redirected to another layer reboots into it (index.html
 *  watchLayerRedirect, a fresh ticket from the locker session granted before the move). The
 *  page reloads, so its state is not where to look: the gateway's listing of `layer` reaching
 *  `n` players is, then the client joined again. */
export async function waitInLayer(ctx, gwPort, client, layer, n, what) {
  await waitPlayers(ctx, gwPort, layer, n, what);
  await client.waitFor('window.omw && window.omw.state && window.omw.state.state === "Joined"', 300_000, `${what}: joined again after the move`);
}

/** Friends with handles (party invites between strangers need co-presence or the finder). */
export async function befriend(ctx, a, b, tagA, tagB) {
  const tag = String(ctx.runId).replace(/[^a-z0-9]/gi, '').slice(-6);
  const ha = `${tagA}${tag}`, hb = `${tagB}${tag}`;
  await a.client.cmd(`profile:${a.account}@example.com:${ha}`);
  await b.client.cmd(`profile:${b.account}@example.com:${hb}`);
  for (const c of [a.client, b.client]) {
    await c.waitFor('window.omw.state.profileOk !== undefined', STEP, 'profile answered');
    assert.equal(await c.eval('window.omw.state.profileOk'), 'true', 'a handle is needed');
  }
  await a.client.cmd(`social:FriendRequest:${hb}`);
  // Carried to the other layer by the shared store and its 10 s social heartbeat.
  await b.client.waitFor(`JSON.parse(window.omw.state.friendRequests||'[]').length > 0`, 60_000, 'the friend request crosses layers');
  await b.client.cmd(`social:FriendAccept:${ha}`);
  await a.client.waitFor(`JSON.parse(window.omw.state.friends||'[]').length === 1`, 60_000, 'they are friends');
  return { ha, hb };
}

/** The dashboard owner on this gateway; returns the JSON headers for /admin/api calls. */
export async function ownerAuth(gwPort) {
  const base = `http://127.0.0.1:${gwPort}/admin/api`;
  const owner = await fetch(`${base}/setup/owner`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'layers-owner@example.com', password: 'a-long-enough-passphrase' }),
  });
  assert.equal(owner.status, 200, `owner creation (${owner.status})`);
  return { authorization: `Bearer ${(await owner.json()).token}`, 'content-type': 'application/json' };
}
