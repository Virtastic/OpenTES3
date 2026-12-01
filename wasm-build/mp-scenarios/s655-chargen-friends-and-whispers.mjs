// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s655: A FRIEND IN CHARACTER CREATION GETS WHISPERS AND CAN ANSWER THEM (OT3-370, OT3-763).
//
// Chat and the friend list unlocked only after character creation, so the faster of two friends
// waited 5-10 minutes with no way to say where they were. The server never gated whispers; the
// page did. Now, during creation, a Friends button (no hotkey: O and Enter belong to the
// engine's creation screens) opens the social panel, whispers come and go, and World chat stays
// locked: the feed shows whispers only until creation ends.
//   1. A starts a NEW game (in creation, s313's boot); B is an established character in Seyda
//      Neen;
//   2. OT3-763 (maintainer, 2026-11-17): the page puts nothing in the top-right corner (then the
//      connection indicator's; that went in OT3-1036), so the Friends button is gone: no page button sits there during creation;
//   3. B whispers A by account key: A receives it (chat mirror, channel whisper) and A's feed
//      is on screen and shows it (Enter answers it); B's World line never shows in A's feed
//      while A is in creation;
//   4. A whispers B back by name: B receives it.
// RETAIL DATA REQUIRED. Unrun at commit time (needs an engine image with the OT3-370 page).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { BOOT, RETAIL, STEP, acctName } from './_phase.mjs';

export const bootTimeoutMs = 420_000;
const st = async (c, k) => String(await c.eval(`String(window.omw.state.${k}||'')`));
const nameOf = async (c) => String(await c.eval('window.__omwSelfName || ""'));
const say = (c, channel, to, text) => c.eval(`window.omw.send(${JSON.stringify(`chatx:${channel}:${to}:${text}`)})`);
const FRIENDS_BTN = `[...document.querySelectorAll('button')].find(function(b){return b.getAttribute('aria-label')==='Friends and whispers';})`;
// Any page button fixed in the top-right corner (OT3-763: there must be none).
const topRightButtons = `[...document.querySelectorAll('button')].filter(function(b){var r=b.getBoundingClientRect();return r.width>0&&r.top<80&&r.right>innerWidth-120;}).map(function(b){return b.id||b.textContent;}).join(',')`;
const feedOnScreen = `(function(){var c=document.getElementById('omw-chat');return !!c&&c.style.display!=='none';})()`;
const socialShown = `!!document.getElementById('omw-social')&&document.getElementById('omw-social').classList.contains('show')`;
const feedHas = (text) => `String((document.getElementById('omw-feed')||{}).textContent||'').indexOf(${JSON.stringify(text)}) >= 0`;
const heard = (text) => `String(window.omw.state.lastChat||'').indexOf(${JSON.stringify(text)}) >= 0`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  // 1. A in creation, B in the world.
  const charId = 'c' + randomBytes(12).toString('hex');
  const a = await ctx.launchClient('cg-a', '', { retail: true, newGame: true, joinTimeoutMs: 420_000, charId });
  await a.dismissTour(15_000);
  const b = await ctx.launchClient('cg-b', '', BOOT);
  await a.waitFor('window.omw.state.state === "Joined"', STEP, 'A joined the world (in creation)');
  assert.notEqual(await st(a, 'chargenDone'), '1', 'a fresh slot must start IN character creation');

  // 2. Nothing of the page's in the top-right corner (OT3-763).
  await ctx.sleep(2_000);
  assert.ok(!(await a.eval(`!!${FRIENDS_BTN}`)), 'the Friends button is still on the page');
  assert.equal(String(await a.eval(topRightButtons)), '', 'a page button sits in the top-right corner');
  assert.ok(!(await a.eval(socialShown)), 'the social panel is open in creation');
  ctx.log('ok: the top-right corner holds no page button during creation');

  // 3. B -> A: the whisper arrives; B's World line does not reach A's feed.
  const n1 = 'S655-W-' + randomBytes(3).toString('hex');
  const n2 = 'S655-WORLD-' + randomBytes(3).toString('hex');
  await say(b, 'world', '', n2);
  await say(b, 'whisper', acctName(ctx, 'cg-a'), n1);
  await a.waitFor(heard(n1), STEP, 'B\'s whisper reached A in creation')
    .catch(async (e) => { throw new Error(`${e.message}\n  B's chat: ${await st(b, 'lastChat')}`); });
  assert.match(await st(a, 'lastChat'), /whisper/, 'the line A got is not a whisper');
  await a.waitFor(feedHas(n1), 10_000, 'A\'s feed shows the whisper');
  await a.waitFor(feedOnScreen, 10_000, 'A\'s feed is on screen once a whisper arrived (OT3-763)');
  await ctx.sleep(3_000);
  assert.ok(!(await a.eval(feedHas(n2))), 'A\'s feed showed a World line during creation (World is locked until creation ends)');
  ctx.log('ok: whispers reach a player in creation, World lines stay out of the feed');

  // 4. A -> B by name.
  const bName = await nameOf(b);
  assert.ok(bName, 'B knows its own name');
  const n3 = 'S655-BACK-' + randomBytes(3).toString('hex');
  await say(a, 'whisper', bName, n3);
  await b.waitFor(heard(n3), STEP, 'A\'s whisper from creation reached B')
    .catch(async (e) => { throw new Error(`${e.message}\n  A's chat: ${await st(a, 'lastChat')}`); });
  assert.notEqual(await st(a, 'chargenDone'), '1', 'A left creation during the test; the checks above no longer prove it');
  for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  ctx.log('PASS: a player in character creation gets whispers on screen and whispers back, World stays locked, the top-right corner is clear');
}
