// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s370: PRESENT BUT NOT LOOKING (OT3-278). A player with a window open is busy on the server:
// a duel challenge to them is refused ("is busy right now"), and once the window closes the same
// challenge goes through. The window here is the page's own Interface hold (uimode:on), which
// counts like any engine window (player.lua uiModeMirrorTick sends and renews UiBusy).
import assert from 'node:assert/strict';

const nameOf = async (c) => String(await c.eval('window.__omwSelfName || ""'));
const chatHas = (text) => `String(window.omw.state.chatLog||"").indexOf(${JSON.stringify(text)}) >= 0`;

export default async function run(ctx) {
  const [a, b] = await Promise.all([ctx.launchClient('busy-a'), ctx.launchClient('busy-b')]);
  const bName = await nameOf(b);
  assert.ok(bName, 'the second client knows its own name');

  await b.cmd('uimode:on');
  await b.waitFor('String(window.omw.state.uiMode||"") !== "none"', 30_000, 'the hold is a UI mode');
  await ctx.sleep(1_500); // the UiBusy edge reaches the server
  await a.eval(`window.omw.send('social:DuelRequest:' + ${JSON.stringify(bName)})`);
  await a.waitFor(chatHas(bName + ' is busy right now.'), 30_000, 'a busy player cannot be challenged');
  ctx.log('ok: the challenge to a player in a window was refused');

  await b.cmd('uimode:off');
  await b.waitFor('String(window.omw.state.uiMode||"") === "none"', 30_000, 'the hold is gone');
  await ctx.sleep(1_500);
  await a.eval(`window.omw.send('social:DuelRequest:' + ${JSON.stringify(bName)})`);
  await b.waitFor(chatHas('challenges you to a duel'), 30_000, 'out of the window the challenge goes through');
  ctx.log('ok: out of the window the challenge reached them');
}
