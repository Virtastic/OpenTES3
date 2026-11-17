// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s650: A SCRIPT'S YES/NO BOX DOES NOT STOP THE WORLD ON THE PLAYER'S SCREEN (OT3-483).
//
// Single player pauses the game while a script message box with buttons is up
// (DateTimeManager::updateIsPaused: an interactive message box or the post-processor HUD). In
// multiplayer the world goes on without the player, so the pause only froze the local copy:
// puppets stood still, then jumped, while the peer's avatar kept taking hits. Now an online boot
// (OPENMW_MP_URL) never pauses for them, and the box flags the player busy instead (player.lua's
// uiMode mirror reads 'MessageBox'), like any other window.
//   1. A, in Seyda Neen, runs a one-line dialogue result with a two-button MessageBox on Fargoth
//      (mwscript: hook): the box is on screen (bot:msgbox reads it) and uiMode says MessageBox;
//   2. while it stays up, A's own game clock keeps moving (a paused engine stops the clock and
//      its Lua mirror with it), and the server holds A busy: B's duel challenge is refused;
//   3. A answers the box by its second button (bot:msgbox:1): the box is gone, A is not busy, and
//      the same challenge reaches A.
// RETAIL DATA REQUIRED. Unrun at commit time (needs an engine bake with the OT3-483 C++).
import assert from 'node:assert/strict';
import { RETAIL, STEP, seydaPair } from './_phase.mjs';
import { bot } from './_dialogue.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
const NPC = 'fargoth';
const TEXT = 'S650 a question with two answers';
const nameOf = async (c) => String(await c.eval('window.__omwSelfName || ""'));
const chatHas = (text) => `String(window.omw.state.chatLog||"").indexOf(${JSON.stringify(text)}) >= 0`;
const clockOf = async (c) => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"')) || '{}').abs ?? NaN);
const boxOf = (c) => bot(c, 'msgbox', { what: 'the message box on screen' });

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const [a, b] = await seydaPair(ctx, ['mb-a', 'mb-b']);
  const aName = await nameOf(a);
  assert.ok(aName, 'A knows its own name');
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}]`, 60_000, `A sees ${NPC}`);
  const stale = await boxOf(a);
  assert.ok(!stale.msgbox, `a box is already up before the test: ${JSON.stringify(stale.msgboxText)}`);

  // 1. The box: what a quest's yes/no question puts on screen.
  await a.cmd(`mwscript:${NPC}:MessageBox "${TEXT}" "Yes" "No"`);
  let r = null;
  for (const until = Date.now() + 20_000; Date.now() < until;) {
    r = await boxOf(a);
    if (r.msgbox) break;
    await ctx.sleep(500);
  }
  assert.ok(r && r.msgbox, `no message box came up (uiMode ${await a.eval('window.omw.state.uiMode||""')})`);
  assert.ok(String(r.msgboxText).includes('S650'), `another box is on screen: ${JSON.stringify(r.msgboxText)}`);
  assert.equal(r.msgboxButtons.length, 2, `the box has ${JSON.stringify(r.msgboxButtons)} for buttons`);
  await a.waitFor('String(window.omw.state.uiMode||"") === "MessageBox"', STEP, 'the uiMode mirror names the box');

  // 2. The world goes on: A's clock moves while the box stays up, and A is busy on the server.
  const t0 = await clockOf(a);
  await ctx.sleep(12_000);
  const t1 = await clockOf(a);
  ctx.log(`A's game clock with the box up: ${t0} -> ${t1} h`);
  assert.ok(Number.isFinite(t0) && Number.isFinite(t1), `no gameTime mirror on A (${t0}, ${t1})`);
  assert.ok(t1 > t0, `A's game clock stood still for 12 s behind the box (${t0} -> ${t1}): the engine paused for it`);
  assert.ok((await boxOf(a)).msgbox, 'the box went away by itself');
  await b.eval(`window.omw.send('social:DuelRequest:' + ${JSON.stringify(aName)})`);
  await b.waitFor(chatHas(aName + ' is busy right now.'), STEP, 'a player answering a box is busy (no duel challenge reaches them)');
  ctx.log('ok: the box left the clock running and held A busy');

  // 3. Answered: the box is gone and A is reachable again.
  await bot(a, 'msgbox:1', { what: 'the "No" button' });
  for (const until = Date.now() + 15_000; Date.now() < until && (await boxOf(a)).msgbox;) await ctx.sleep(500);
  assert.ok(!(await boxOf(a)).msgbox, 'the box stayed up after its button was pressed');
  await a.waitFor('String(window.omw.state.uiMode||"") !== "MessageBox"', STEP, 'the uiMode mirror let go of the box');
  await ctx.sleep(2_000); // the busy edge reaches the server
  await b.eval(`window.omw.send('social:DuelRequest:' + ${JSON.stringify(aName)})`);
  await a.waitFor(chatHas('challenges you to a duel'), STEP, 'once the box is answered the challenge reaches A');
  for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  ctx.log('PASS: a script message box keeps the world running on the player\'s screen and marks them busy until answered');
}
