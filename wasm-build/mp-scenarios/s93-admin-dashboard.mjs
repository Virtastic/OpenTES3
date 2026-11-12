// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s93: the multiplayer server's dashboard, in a real browser.
//
// Nothing else in CI loads server/web/app.js in a browser; the server suite asserts against its
// TEXT. A ReferenceError inside a page handler ships green that way, which is how three
// undeclared identifiers once killed chat (see the harness's jsErrors gate). So this drives the
// real page against a real gateway with a real game and a real player in it:
//
//   sign in -> the Live page lists the player and the one world
//           -> the Players page (#console) opens, proxied through the gateway
//           -> kicking them there removes the row.
//
// Asserting the page throws nothing is worth more than the clicks, and the harness does that
// for every client at teardown.
import assert from 'node:assert/strict';
import { startGatewayAndClient } from './_gateway.mjs';

const OWNER = { name: 'owner@example.com', password: 'a-long-enough-passphrase' };

export default async function run(ctx) {
  const gwPort = 18780 + (Number(String(ctx.runId).replace(/\D/g, '').slice(-2)) % 100);
  const { client: bot, ownId, stop } = await startGatewayAndClient(ctx, { gwPort, name: 'bot-dash' });
  const base = `http://127.0.0.1:${gwPort}/admin/api`;
  try {
    // The operator: first-run owner creation (loopback needs no setup key), then the wizard's
    // finished answer, which also writes the mode marker into the shared dir. Both through
    // the API, because the wizard's later steps are file uploads this harness has no files for.
    const owner = await fetch(`${base}/setup/owner`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(OWNER),
    });
    assert.equal(owner.status, 200, `owner creation on the multiplayer server (${owner.status})`);
    const token = (await owner.json()).token;
    const setup = await fetch(`${base}/setup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ deploymentMode: 'multiplayer', completed: true }),
    });
    assert.equal(setup.status, 200, 'the wizard answer is accepted with no environment flag');

    // The server side of the page, first: a failing overview would otherwise surface only as
    // a page that never finishes rendering.
    const auth = { authorization: `Bearer ${token}` };
    const ov = await fetch(`${base}/overview`, { headers: auth });
    const ovText = await ov.text();
    assert.equal(ov.status, 200, `overview answers (${ov.status}): ${ovText.slice(0, 300)}`);
    const ovJson = JSON.parse(ovText);
    assert.equal(ovJson.platform, true, 'the multiplayer server answers as the platform');
    ctx.log(`overview: ${ovJson.players?.length ?? '?'} player(s), ${ovJson.games?.length ?? '?'} game(s)`);

    // The page. A browser tab at /admin, signed in the way the page signs itself in.
    const page = await ctx.launchClient('admin', '', {
      url: `http://127.0.0.1:${gwPort}/admin`,
      waitExpr: `!!document.getElementById('mainNav')`,
      waitWhat: 'the dashboard shell loaded',
    });
    await page.eval(`sessionStorage.setItem('omwmp_admin_token', ${JSON.stringify(token)}); location.reload(); 'reloading'`);

    // PEOPLE FIRST (one world, OT3-31/OT3-64): the Live page leads with who is playing and the one
    // world's card (renderPlatformOverview). The v1 page ("in whose game", one row per game,
    // #game=<id>, "back to all games") is gone. On a miss, say what the page DID show.
    // innerText is what a person SEES, CSS text-transform included: table headers render in
    // capitals, so every text match below is case-insensitive.
    const shown = async () => page.eval(
      `location.hash + ' | ' + (document.getElementById('pageTitle')||{}).textContent + ' | ' + document.body.innerText.replace(/\\s+/g, ' ').slice(0, 400)`);
    try {
      await page.waitFor(`/playing now/i.test(document.body.innerText) && !!document.getElementById('worldCard')`, 30_000,
        'the people-first Live page rendered, with the world card');
    } catch (err) {
      throw new Error(`${err.message}\n--- page showed ---\n${await shown().catch((e) => String(e))}`);
    }
    const botName = (await bot.eval(`window.omw.state.name || ''`)) || '';
    await page.waitFor(`(document.getElementById('worldCard')||{}).innerText.includes(${JSON.stringify(ownId)})`, 15_000,
      `the world ${ownId} is shown`);
    // The overview is read on a poll; the player can take a beat to appear in it.
    await page.waitFor(`!/nobody is playing right now/i.test(document.body.innerText)`, 30_000,
      'the player in the world is listed, not "nobody"').catch(async (err) => {
      throw new Error(`${err.message}\n--- page showed ---\n${await shown().catch((e) => String(e))}`);
    });
    ctx.log(`ok: the Live page lists a player in ${ownId}${botName ? ` (${botName})` : ''}`);

    // CLICK THROUGH: the world's Players page, by proxy (/admin/api/world/*) under the same sign-in.
    await page.eval(`location.hash = '#console'; 'go'`);
    await page.waitFor(`location.hash === '#console' && /in the world/i.test(document.body.innerText)`,
      30_000, "the world's Players page opened through the proxy");
    await page.waitFor(`!!document.querySelector('[data-act="kick"]')`, 15_000,
      'the roster has the player, with a kick button');
    ctx.log('ok: the Players page opened by proxy');

    // ACT: kick from the Players page. The confirm modal is only for bans; kick is direct.
    await page.eval(`document.querySelector('[data-act="kick"]').click(); 'kicked'`);
    await page.waitFor(`!document.querySelector('[data-act="kick"]')`, 30_000,
      'the kicked player left the roster');
    await bot.waitFor(`window.omw.state.state !== "Joined"`, 30_000,
      'the bot was actually disconnected');
    ctx.log('ok: kicked through the proxy, and the row went');

    // BACK: the Live page again.
    await page.eval(`location.hash = '#overview'; 'back'`);
    await page.waitFor(`location.hash === '#overview' && /playing now/i.test(document.body.innerText)`,
      15_000, 'back to the Live page');
    ctx.log('PASS: the multiplayer dashboard works in a browser');
  } finally {
    stop();
  }
}
