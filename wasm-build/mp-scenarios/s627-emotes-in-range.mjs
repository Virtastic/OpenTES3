// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s627: "/me" AND THE CANNED EMOTES ARE ACTION LINES FOR THE PLAYERS WHO CAN SEE YOU, AND
// NOBODY ELSE (OT3-103).
//
// core/chat.ts: a say/world/global line starting /me (or /em) or one of the canned emotes
// (/wave /bow /laugh /cheer /shrug /salute /dance) becomes ChatMessage {channel:'say', emote:true,
// text, anim?} delivered by the interest bubble (sayNear), whatever [chat] sayScope says: an emote
// is a thing you SEE. player.lua keeps it in chatLog with emote=true and shows it as
// "* <name> <text>" (lastChatLine); global.lua hands `anim` to the speaker's puppet (MP_Emote).
//
//   1. A and B stand in Seyda Neen; C is sent to Balmora (-2,-2), seven cells north, far outside
//      A's bubble.
//   2. A types "/me waves hello <nonce>": B's chat log holds it as an emote line from A and B's
//      chat shows "* <A> waves hello <nonce>"; the server logged chat.emote from A; C never gets it.
//   3. A types "/wave": B gets "<A> waves." as an emote line; C does not.
// NOT ASSERTED: the puppet's animation (MP_Emote plays idle2..idle8 when the body has the group);
// no harness mirror reads a remote puppet's animation group.
// ASSUMPTIONS ONLY A RUN CAN CONFIRM (written without a harness run): snapto: reaches Balmora from
// Seyda Neen's exterior (s444).
// RETAIL DATA + the managed sim peer.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SEYDA, STEP, seydaPair, srvEvents, waitSrv } from './_phase.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 12 * 60_000;
const BALMORA = { x: -15263, y: -12790, z: 900, cell: '-2,-2' };
const emoteIn = (needle) => `(function(){try{return JSON.parse(window.omw.state.chatLog||"[]").some(function(m){`
  + `return m && m.emote === true && String(m.text||"").indexOf(${JSON.stringify(needle)})>=0;});}catch(e){return false;}})()`;
const anyIn = (needle) => `(function(){try{return JSON.parse(window.omw.state.chatLog||"[]").some(function(m){`
  + `return m && String(m.text||"").indexOf(${JSON.stringify(needle)})>=0;});}catch(e){return false;}})()`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['em-a', 'em-b']);
  const c = await ctx.launchClient('em-c', '', BOOT);
  await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'C settled');
  await c.cmd(`snapto:${BALMORA.x},${BALMORA.y},${BALMORA.z}`);
  await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(BALMORA.cell)}`, 2 * STEP, `C reached Balmora (${BALMORA.cell})`);
  await ctx.sleep(4_000); // C's cell change reaches the server before A speaks
  const nameA = `em-a-${ctx.runId}`.toLowerCase();

  // --- 2. /me
  const nonce = 'n' + Math.random().toString(36).slice(2, 10);
  await a.eval(`window.omw.send('chatx:say::' + ${JSON.stringify(`/me waves hello ${nonce}`)})`);
  await b.waitFor(emoteIn(`waves hello ${nonce}`), STEP, 'B (beside A) got A\'s /me as an emote line');
  await b.waitFor(`(window.omw.state.lastChatLine||"").indexOf("* ")===0 && (window.omw.state.lastChatLine||"").toLowerCase().indexOf(${JSON.stringify(nameA)})>=0`
    + ` && (window.omw.state.lastChatLine||"").indexOf(${JSON.stringify(nonce)})>=0`, STEP, 'B\'s chat shows "* <A> waves hello ..."');
  await waitSrv(ctx, 'chat.emote', (es) => es.find((e) => String(e.from).toLowerCase() === nameA), STEP, 'the server logged A\'s emote');
  await ctx.sleep(6_000);
  assert.equal(await c.eval(anyIn(nonce)), false, 'C, in Balmora, got A\'s /me from Seyda Neen');
  ctx.log('ok: /me reached B in range and not C far away');

  // --- 3. a canned emote
  const n0 = srvEvents(ctx, 'chat.emote').filter((e) => String(e.from).toLowerCase() === nameA).length;
  await a.eval("window.omw.send('chatx:say::/wave')");
  await waitSrv(ctx, 'chat.emote', (es) => es.filter((e) => String(e.from).toLowerCase() === nameA).length > n0, STEP, 'the server logged A\'s /wave');
  await b.waitFor(`(function(){try{return JSON.parse(window.omw.state.chatLog||"[]").some(function(m){return m&&m.emote===true`
    + `&&String(m.from||"").toLowerCase().indexOf(${JSON.stringify(nameA)})>=0&&m.text==="waves.";});}catch(e){return false;}})()`,
    STEP, 'B got A\'s /wave as "<A> waves."');
  await ctx.sleep(6_000);
  assert.equal(await c.eval(emoteIn('waves.')), false, 'C, in Balmora, got A\'s /wave');
  ctx.log('PASS: /me and /wave are action lines for the players in range and for nobody far away');
}
