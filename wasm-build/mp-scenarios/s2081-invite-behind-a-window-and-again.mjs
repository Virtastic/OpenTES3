// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2081: TWO FRIENDS FIND EACH OTHER THOUGH ONE IS BUSY (findings 1108, 1100, 1105, 1101).
//   1. B has a window up for 15 s; A invites B in that time. After the window the line about it is on B's screen.
//      Before: its 10 s had run out behind the window.
//   2. B does not answer. After the invite's two minutes its card is gone. Before: it stayed for the session.
//   3. A invites again: B is told again and Accept works. Before: nothing was said.
//   4. B reloads: World lines from before stand in the chat once. Before: twice.
//   5. B's visibility "private", chosen before the reload, is the one shown after it. Before: "friends".
// The window is the page's Interface hold (uimode:on), which counts like any game window (s370).
// Demo world, no retail data. About 5 minutes, most of it the invite's own two. Unrun at commit time.
import assert from 'node:assert/strict';
import { STEP } from './_journey.mjs';

export const timeoutMs = 15 * 60_000;
const nameOf = async (c) => String(await c.eval('window.__omwSelfName || ""'));
const json = async (c, key, dflt) => JSON.parse(String(await c.eval(`window.omw.state.${key} || ${JSON.stringify(dflt)}`)));
const JOINED = 'window.omw.state.state === "Joined" && window.omw.state.chargenDone === "1"';
const ENTER = { key: 'Enter', code: 'Enter', keyCode: 13 };
/** Invites in the closed chat that a player can read now. */
const ONSCREEN = `[...document.querySelectorAll('#omw-chat .feed .ln.c-server')].filter(function(e){
  return e.textContent.indexOf('invited you to their party') >= 0 && !e.classList.contains('gone') && !e.classList.contains('shut')
    && !document.body.classList.contains('omw-engine-window'); }).length`;
const toldOf = async (c) => (await json(c, 'chatLog', '[]')).filter((l) => l.channel === 'server' && l.text.includes('invited you to their party')).length;
const linesOf = (text) => `[...document.querySelectorAll('#omw-chat .feed .ln')].filter(function(e){ return e.textContent.indexOf(${JSON.stringify(text)}) >= 0; }).length`;

export default async function run(ctx) {
  const [a, b] = await Promise.all([ctx.launchClient('inv-a'), ctx.launchClient('inv-b')]);
  for (const c of [a, b]) await c.dismissTour().catch(() => {});
  const bName = await nameOf(b);
  assert.ok(bName, 'the second client knows its own name');
  await a.waitFor(`(window.omw.state.players||'').includes(${JSON.stringify(bName)})`, STEP, "B is in A's roster");

  // --- 1. invited behind a window.
  await b.cmd('uimode:on');
  await b.waitFor('document.body.classList.contains("omw-engine-window")', 30_000, 'a window hides the closed chat');
  await a.cmd(`social:PartyInvite:${bName}`);
  await b.waitFor("JSON.parse(window.omw.state.partyInvites||'[]').length === 1", STEP, 'the invite reached B');
  const t0 = Date.now();
  const told = await toldOf(b);
  assert.equal(told, 1, `B was told once in the chat, not ${told} times`);
  await ctx.sleep(15_000);
  await b.cmd('uimode:off');
  await b.waitFor('!document.body.classList.contains("omw-engine-window")', 30_000, 'the window is gone');
  await ctx.sleep(1_500);
  assert.ok(Number(await b.eval(ONSCREEN)) >= 1, '1108: the invite is not on screen after the window it came behind');
  ctx.log('ok: the invite that came behind a window is on screen after it');

  // --- 2. nobody answers.
  await b.waitFor("JSON.parse(window.omw.state.partyInvites||'[]').length === 0", 160_000, '1100: the card of an invite that ran out goes');
  const lived = Math.round((Date.now() - t0) / 1000);
  assert.ok(lived >= 110, `the invite's card went after ${lived} s, before its two minutes`);
  ctx.log(`ok: the card went after ${lived} s`);

  // --- 3. asked again.
  await a.cmd(`social:PartyInvite:${bName}`);
  await b.waitFor("JSON.parse(window.omw.state.partyInvites||'[]').length === 1", STEP, 'the second invite reached B');
  assert.equal(await toldOf(b), told + 1, '1100: the second invite was not told');
  const [card] = await json(b, 'partyInvites', '[]');
  await b.cmd(`social:PartyAccept:${card.acct}`);
  for (const c of [a, b]) await c.waitFor("(JSON.parse(window.omw.state.party||'{}').members||[]).length === 2", STEP, `${c.name}: a party of two`);
  ctx.log('ok: invited again, told again, in one party');

  // --- 4 and 5. the reload.
  const mark = `once-${Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 6)}`;
  await a.cmd(`chatx:world::${mark}`);
  await b.waitFor(`String(window.omw.state.chatLog||'').includes(${JSON.stringify(mark)})`, STEP, 'the World line reached B');
  await b.cmd('social:PresenceMode:private');
  await b.waitFor("window.omw.state.presenceMode === 'private'", STEP, 'the visibility was taken');
  await b.eval('window.__omwAllowLeave = true');
  await b.reload();
  await b.waitFor(JOINED, 300_000, 'B is back in the world');
  await b.waitFor(`String(window.omw.state.chatLog||'').includes(${JSON.stringify(mark)}) || ${linesOf(mark)} > 0`, 60_000, 'the line is back');
  await b.waitFor("window.omw.state.presenceMode === 'private'", 30_000, '1101: the visibility in force is shown after a login');
  await ctx.sleep(12_000); // past the next snapshot
  // The open chat shows every line, the closed one only the newest few.
  for (let i = 0; i < 5 && !(await b.eval("document.getElementById('omw-chat').classList.contains('active')")); i++) { await b.key(ENTER); await ctx.sleep(1_500); }
  assert.ok(await b.eval("document.getElementById('omw-chat').classList.contains('active')"), 'Enter opens the chat');
  const shown = Number(await b.eval(linesOf(mark)));
  assert.equal(shown, 1, `1105: the line said once stands ${shown} times in the chat after a reload`);
  ctx.log('ok: after the reload the conversation stands there once, and the visibility is the chosen one');
}
