// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s135: A REST IS PERSONAL. v2 (OT3-108): rest and wait move a personal clock offset and the
// shared sky never skips. Player B sleeping eight hours is not refused (healing and level-up
// land), the server files the hours as B's own offset, and player A's clock does not move; A
// resting later moves only A's offset, never B's clock. OT3-278: under the default [rules]
// restSky = "shared" only whole days of an offset reach the rester's clock, so after an 8 h rest
// the rester sits back on the shared sky (restSky = "personal": 8 h ahead of it). (v1 refused a guest's rest unless they owned the world, and
// rolled them back to the host's clock; `[rules] timeSkip = owner` is gone.)
import assert from 'node:assert/strict';
import { startGatewayAndClient, addClient } from './_gateway.mjs';

const STEP = 30_000;
const GW_PORT = 19050; // ten apart from its neighbours (see s102)
export const bootTimeoutMs = 420_000;
const REST_HOURS = 8;
const timeOf = async (c) => JSON.parse(await c.eval('window.omw.state.gameTime||"{}"'));
const num = async (c, key) => Number(await c.eval(`window.omw.state.${key}||"0"`));
// The world's time.personal lines (m7.ts personalRest), relayed through the gateway's stdout.
// Counted rather than matched by name: the roster name may be the login or the handle set here.
const personalRests = (ctx) => String(ctx.childLogTail('gateway', 20_000)).split(String.fromCharCode(10))
  .filter((l) => l.includes('"event":"time.personal"'))
  .map((l) => { try { return JSON.parse(l.slice(l.indexOf('{'))); } catch { return null; } }).filter(Boolean);
// OT3-278: the rester's clock sits on the shared sky (restSky "shared") or the whole offset ahead.
const onSkyOrAhead = (ahead) => Math.abs(ahead) < 1 || Math.abs(ahead - REST_HOURS) < 1;

async function converged(ctx, a, b, timeoutMs, what) {
  const by = Date.now() + timeoutMs;
  let ta, tb;
  while (Date.now() < by) {
    [ta, tb] = await Promise.all([timeOf(a), timeOf(b)]);
    if (Number.isFinite(ta.abs) && Number.isFinite(tb.abs) && Math.abs(ta.abs - tb.abs) < 0.5) return [ta, tb];
    await ctx.sleep(500);
  }
  assert.fail(`${what}: clocks disagree by ${(ta.abs - tb.abs).toFixed(2)} h (host ${ta.abs}, guest ${tb.abs})`);
}

export default async function run(ctx) {
  const host = await startGatewayAndClient(ctx, { gwPort: GW_PORT, name: 'clock-host' });
  try {
    const guest = await addClient(ctx, GW_PORT, { name: 'clock-guest' });
    const tag = String(ctx.runId).replace(/[^a-z0-9]/gi, '').slice(-6);
    const hostHandle = `chost${tag}`, guestHandle = `cguest${tag}`;
    await host.client.cmd(`profile:clock-host@example.com:${hostHandle}`);
    await guest.client.cmd(`profile:clock-guest@example.com:${guestHandle}`);
    for (const [who, cli] of [['host', host.client], ['guest', guest.client]]) {
      await cli.waitFor('window.omw.state.profileOk !== undefined', STEP, `${who} profile answered`);
      assert.equal(await cli.eval('window.omw.state.profileOk'), 'true', `${who} needs a handle`);
    }
    await host.client.cmd(`social:FriendRequest:${guestHandle}`);
    await guest.client.waitFor(`JSON.parse(window.omw.state.friendRequests||'[]').length > 0`, STEP, 'the request arrives');
    await guest.client.cmd(`social:FriendAccept:${hostHandle}`);
    await host.client.waitFor(`JSON.parse(window.omw.state.friends||'[]').length === 1`, STEP, 'they are friends');
    // ONE WORLD (a10d277c; s128 d670c8c5): the host's roster row for the guest may still carry the
    // guest's login name rather than the handle set since, so the guest is found by connection id,
    // the identity both sides agree on (global.lua mirrorRoster, selfId). s102 covers the rename.
    await guest.client.waitFor('window.omw.state.state === "Joined" && String(window.omw.state.selfId||"") !== ""', 300_000, 'guest is joined and knows its id');
    const guestId = String(await guest.client.eval('window.omw.state.selfId'));
    const guestRow = `(JSON.parse(window.omw.state.players || '[]').find(function (p) { return String(p.id) === ${JSON.stringify(guestId)}; }) || {})`;
    await host.client.waitFor(`${guestRow}.id !== undefined`, 120_000, 'the host sees the other player');
    await guest.client.waitFor('window.omw.state.state === "Joined"', 60_000, 'the other player is joined');
    const [h0, g0] = await converged(ctx, host.client, guest.client, STEP, 'at join');
    ctx.log(`ok: both on the host's clock (host ${h0.abs}, guest ${g0.abs})`);
    assert.equal(await num(guest.client, 'timeRequests'), 0, 'the guest has not asked for time');

    // B SLEEPS. v2 (OT3-108): a rest is PERSONAL. It is not refused (so its healing and level-up
    // land), the server files the hours as B's character's clock offset, and the shared sky never
    // skips: A's clock does not move. OT3-278: under the default restSky = "shared" B's clock
    // shows only whole days of the offset, so after 8 h B sits back on the shared sky with A.
    const rests0 = personalRests(ctx).length;
    await guest.client.cmd(`rest:${REST_HOURS}`);
    await guest.client.waitFor('Number(window.omw.state.timeRequests||"0") === 1', STEP, "B's rest became a WorldTimeRequest");
    await ctx.sleep(12_000); // past the slew and the next periodic WorldTime
    const h1 = await timeOf(host.client);
    const g1 = await timeOf(guest.client);
    const filedB = personalRests(ctx).slice(rests0);
    assert.equal(await num(guest.client, 'timeRefused'), 0, "B's rest was refused; v2 rests are personal, not refused");
    assert.ok(filedB.length === 1 && Number(filedB[0].total) >= REST_HOURS - 0.5,
      `the world did not file B's ${REST_HOURS} h rest as one personal offset (time.personal: ${JSON.stringify(filedB)})`);
    assert.ok(Math.abs(h1.abs - h0.abs) < 0.5, `A's clock moved ${(h1.abs - h0.abs).toFixed(2)} h on B's personal rest`);
    assert.ok(onSkyOrAhead(g1.abs - h1.abs), `B's clock is ${(g1.abs - h1.abs).toFixed(2)} h off the shared sky (B ${g1.abs}, shared ${h1.abs}): neither the shared sky nor the whole ${REST_HOURS} h offset`);
    ctx.log(`ok: B rested ${REST_HOURS} h, filed as offset ${filedB[0].total} h (B ${g1.abs}); A stayed on the shared clock (${h1.abs})`);

    // A SLEEPS TOO: A's offset is A's own, so B does not move again.
    const gBefore = (await timeOf(guest.client)).abs;
    const rests1 = personalRests(ctx).length;
    await host.client.cmd(`rest:${REST_HOURS}`);
    await host.client.waitFor('Number(window.omw.state.timeRequests||"0") === 1', STEP, "A's rest became a WorldTimeRequest");
    await ctx.sleep(12_000);
    const h2 = await timeOf(host.client);
    const g2 = await timeOf(guest.client);
    const filedA = personalRests(ctx).slice(rests1);
    assert.equal(await num(host.client, 'timeRefused'), 0, "A's rest was refused");
    // A's FIRST rest: its own total is the 8 h, not B's 8 h added on (a shared offset would read 16).
    assert.ok(filedA.length === 1 && Math.abs(Number(filedA[0].total) - REST_HOURS) < 0.5,
      `the world did not file A's ${REST_HOURS} h rest as A's own offset (time.personal: ${JSON.stringify(filedA)})`);
    assert.ok(Math.abs(g2.abs - gBefore) < 1, `B's clock moved ${(g2.abs - gBefore).toFixed(2)} h on A's personal rest`);
    // Both have rested 8 h, so under either restSky they show the same sky.
    assert.ok(Math.abs(h2.abs - g2.abs) < 1, `A and B rested the same ${REST_HOURS} h but their clocks differ by ${(h2.abs - g2.abs).toFixed(2)} h`);
    ctx.log("PASS: a rest moves only the sleeper's own clock; the shared sky never skips");
  } finally {
    host.stop();
  }
}
