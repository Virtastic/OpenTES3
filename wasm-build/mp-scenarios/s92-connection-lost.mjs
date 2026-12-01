// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s92: the server dies mid-session (SIGKILL — no SessionDisconnect, no clean shutdown).
// OT3-1034 (maintainer, 2026-12-01: "chat is getting spammed with reconnects ... remove that"):
// the loss puts NOTHING in chat, and nothing at all for its first 5 s (NET_QUIET_MS in
// play/index.html); a redial that takes longer brings up ONE screen, the page's loading screen
// saying "Reconnecting". The DOM banner is reserved for never-joined failures, so it must NOT
// appear. (Before OT3-1034 this asserted a "connection lost" chat line.)
//
// CONTRACT CHANGE (Phase A1): a mid-session loss now lands in `Reconnecting`, not
// `Offline` — the client redials itself with backoff+jitter and, because the resume ticket
// is still parked, a short outage rejoins in place. `Offline` is now reserved for a
// terminal disconnect. Backoff mechanics are asserted separately in s81-reconnect.
import assert from 'node:assert/strict';

const CONN_WORDS = /connection|reconnect|connected/i;
const screen = (c) => c.eval('JSON.stringify({ up: !!(window.__omwLoading && window.__omwLoading.up()), '
  + 'label: String((document.getElementById("ld-status") || {}).textContent || "") })');

export default async function run(ctx) {
  const a = await ctx.launchClient('bot-lost');
  const chat0 = String(await a.eval('window.omw.state.lastChatLine || ""'));

  ctx.serverKill();

  await a.waitFor('window.omw.state.reconnecting === "true"', 15000,
    'entered the reconnect cycle after server death');
  const t0 = Date.now();
  // The quiet period: no screen, no chat line. Sampled for 3.5 s (well inside 5 s of the drop).
  while (Date.now() - t0 < 3500) {
    const s = JSON.parse(await screen(a));
    assert.ok(!(s.up && s.label === 'Reconnecting'), `the Reconnecting screen came up inside the quiet period (${Date.now() - t0} ms)`);
    await ctx.sleep(250);
  }
  // Then ONE screen, once the redial has taken longer than 5 s (the server is still dead).
  await a.waitFor('!!(window.__omwLoading && window.__omwLoading.up()) && String((document.getElementById("ld-status") || {}).textContent || "") === "Reconnecting"',
    15000, 'the Reconnecting screen after 5 s of redials');
  ctx.log(`Reconnecting screen up ${Date.now() - t0} ms after the reconnect cycle began`);

  const chat = String(await a.eval('window.omw.state.lastChatLine || ""'));
  assert.ok(chat === chat0 || !CONN_WORDS.test(chat), `a connection-state line reached chat: "${chat}"`);

  const banner = await a.eval('!!document.getElementById("mp-banner")');
  assert.equal(banner, false, 'mid-session loss shows the page screen, not the boot banner');
  ctx.log('ok: reconnect cycle started, nothing in chat, one Reconnecting screen after the quiet period, no banner');
}
