// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s101: AN OPERATOR ACTUALLY ADMINISTERS THE PLATFORM — against a real game with a real
// player in it.
//
// s93 proves the dashboard PAGE loads and can reach one game's console. What nothing covered
// is the platform surface an operator uses to run a box: see the world and who is in it,
// reach into it through the proxy (OT3-64: one world; OT3-37: no stop). Those are the actions that either
// work or leave an operator with a browser and no way to act.
//
// Two of today's bugs live on this path and both were invisible from the server suite:
//   - a game was labelled with its owner's ACCOUNT KEY (the login identifier, and a real name
//     for an SSO account) because the gateway resolved names from a cache that, being a
//     different process, had never seen them.
//   - the proxy is the only way one sign-in reaches a game's own admin API; if it stops
//     working every per-game page goes with it.
import assert from 'node:assert/strict';
import { startGatewayAndClient } from './_gateway.mjs';

const OWNER = { name: 'ops@example.com', password: 'a-long-enough-passphrase' };
const STEP = 30_000;
// Spaced ten apart from its neighbours on purpose: the gateway puts each world it
// spawns on GW_PORT + 200 upward, one per client, so adjacent scenarios were handing
// each other a port the previous run had not finished draining — which surfaces as
// "the player own world must come up" and looks exactly like a broken product.
const GW_PORT = 18910;

export const bootTimeoutMs = 420_000;

export default async function run(ctx) {
  const host = await startGatewayAndClient(ctx, {
    gwPort: GW_PORT, name: 'ops-player',
  });
  const base = `http://127.0.0.1:${GW_PORT}/admin/api`;
  try {
    // The player takes a handle, so the games list has something to show that is NOT their
    // account key — which is the whole point of the assertion below.
    const tag = String(ctx.runId).replace(/[^a-z0-9]/gi, '').slice(-6);
    const handle = `opsplayer${tag}`;
    await host.client.cmd(`profile:ops-player@example.com:${handle}`);
    await host.client.waitFor('window.omw.state.profileOk !== undefined', STEP, 'profile answered');
    assert.equal(await host.client.eval('window.omw.state.profileOk'), 'true', 'the player needs a handle');

    // The operator claims the server (loopback needs no setup key) and finishes the wizard.
    const owner = await fetch(`${base}/setup/owner`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(OWNER),
    });
    assert.equal(owner.status, 200, `owner creation (${owner.status})`);
    const token = (await owner.json()).token;
    const auth = { authorization: `Bearer ${token}` };
    const setup = await fetch(`${base}/setup`, {
      method: 'POST', headers: { 'content-type': 'application/json', ...auth },
      body: JSON.stringify({ deploymentMode: 'multiplayer', completed: true }),
    });
    assert.equal(setup.status, 200, 'the wizard answer is accepted');

    // 1. THE WORLD AND WHO IS IN IT. OT3-64 (3cf26250) removed GET /games: there is one world,
    // so the platform overview carries its health card plus the roster (people first).
    // The gateway's roster is the world's /status as of its last poll (WorldSupervisor polls
    // every 5 s), so the rename from the handle above reaches it on the next poll, not at
    // once. Poll for the handle; a roster that keeps showing the account key past a few poll
    // intervals is the leak this checks for.
    let o; let roster = []; let row;
    for (let i = 0; i < 20; i++) {
      o = await (await fetch(`${base}/overview`, { headers: auth })).json();
      roster = Array.isArray(o.players) ? o.players : [];
      row = roster.find((p) => String(p.name ?? '').toLowerCase() === handle.toLowerCase());
      if (row) break;
      await ctx.sleep(1000);
    }
    assert.equal(o.platform, true, `the platform answers its own overview: ${JSON.stringify(o).slice(0, 200)}`);
    assert.ok(o.world && o.world.id === host.ownId && o.world.up === true,
      `the running world must be reported up: ${JSON.stringify(o.world).slice(0, 300)}`);
    // The operator sees the player by the handle they took, and the ACCOUNT KEY (the login
    // identifier) never appears as a player's name.
    assert.ok(row, `the roster must show the player by their handle ${handle}: ${JSON.stringify(roster).slice(0, 300)}`);
    assert.ok(!roster.some((p) => String(p.name ?? '').toLowerCase() === String(host.account).toLowerCase()),
      `a player must never be labelled with their account key: ${JSON.stringify(roster).slice(0, 300)}`);
    ctx.log(`ok: the platform reports world ${o.world.id} up with ${roster.length} player(s), no account key shown`);

    // 2. THE PROXY — one sign-in reaching into the running world's own admin API (OT3-64: the
    // single /admin/api/world/* proxy). Every world page in the dashboard is this call with a
    // different tail. /overview, which the world really serves.
    const proxied = await fetch(`${base}/world/overview`, { headers: auth });
    assert.equal(proxied.status, 200,
      `the operator must reach the world's own API through the gateway (${proxied.status})`);
    const view = await proxied.json();
    assert.ok(view && typeof view === 'object',
      `the world must answer through the proxy: ${JSON.stringify(view).slice(0, 200)}`);
    // It must be the WORLD answering, not the platform: the platform's own overview says so.
    assert.notEqual(view.platform, true,
      'the proxy returned the PLATFORM overview the world overview — the hop never reached the world');
    ctx.log('ok: the proxy reaches the running world, authenticated as the operator');

    // 3. NOTHING STOPS THE SHARED WORLD. OT3-37 (215690a0) removed /games/:id/stop on purpose;
    // the old "operator stops a game" step is gone with it. What must hold instead is that no
    // leftover route takes the world down.
    const stop = await fetch(`${base}/games/${host.ownId}/stop`, { method: 'POST', headers: auth });
    assert.equal(stop.status, 404, `no API route stops the world (OT3-37), got ${stop.status}`);
    const after = await (await fetch(`${base}/overview`, { headers: auth })).json();
    assert.ok(after.world && after.world.up === true, 'the world is still up after the refused stop');
    ctx.log('ok: the removed stop route stays removed and the world stays up');
    ctx.log('PASS: an operator can see the world and its players, and reach into it');
  } finally {
    host.stop();
  }
}
