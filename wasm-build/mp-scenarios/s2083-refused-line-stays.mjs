// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2083: A CHAT LINE THE SERVER REFUSES IS STILL IN THE FIELD (finding 1111).
//   1. A whispers to a name with a typing mistake: the reason is said, and the words are in the field again.
//   2. A corrects the name and presses Enter: B has the whisper, and the field is empty.
//   3. After ten quick World lines the eleventh is refused: it is in the field again, whole.
//   4. What A types after that is not touched by a refusal that comes late.
// The field is used as a player does (its own Enter); no retail data needed. About 1 minute. Unrun at commit time.
import assert from 'node:assert/strict';

const TX = `document.getElementById('omw-tx')`;
const ENTER = { key: 'Enter', code: 'Enter', keyCode: 13 };
const has = (code) => `JSON.parse(window.omw.state.chatLog||'[]').some(function(l){ return l.channel === 'server' && l.refused === ${JSON.stringify(code)}; })`;

export default async function run(ctx) {
  const [a, b] = await Promise.all([ctx.launchClient('bot-a'), ctx.launchClient('bot-b')]);
  for (const c of [a, b]) await c.dismissTour().catch(() => {});
  await a.eval(`document.getElementById('canvas').focus()`);
  await a.key(ENTER);
  await a.waitFor(`document.activeElement === ${TX}`, 10_000, 'the chat field is open');
  const put = (text) => a.eval(`(function(){ ${TX}.value = ${JSON.stringify(text)}; ${TX}.focus(); })()`);
  const enter = () => a.key({ ...ENTER, text: '\r' });
  const wto = (name) => a.eval(`(function(){ var w = document.getElementById('omw-wto'); w.value = ${JSON.stringify(name)}; w.dispatchEvent(new Event('input')); })()`);
  const tab = (chan) => a.eval(`document.querySelector('#omw-chans [data-c="${chan}"]').click()`);

  // --- 1. a mistyped name.
  await tab('whisper');
  await wto('nobody-of-this-name');
  await put('meet me at the bridge');
  await enter();
  await a.waitFor(has('meet me at the bridge'), 10_000, 'the server refused the whisper and brought the line back');
  await a.waitFor(`${TX}.value === 'meet me at the bridge'`, 5_000, '1111: the words are in the field again');

  // --- 2. the right name.
  const bName = String(await b.eval('window.omw.state.profileUsername || window.__omwSelfName || ""'));
  assert.ok(bName !== '', 'B has a name to whisper to');
  await wto(bName);
  await a.eval(`${TX}.focus()`);
  await enter();
  await b.waitFor(`(window.omw.state.chatLog||'').includes('meet me at the bridge')`, 10_000, 'B has the whisper');
  await ctx.sleep(1_000);
  assert.equal(await a.eval(`${TX}.value`), '', 'a delivered line leaves the field empty');

  // --- 3. too fast on World.
  await tab('world');
  for (let i = 0; i < 10; i++) { await a.cmd(`chatx:world::filler ${i}`); await ctx.sleep(150); }
  await put('does anybody sell a grand soul gem');
  await enter();
  await a.waitFor(has('does anybody sell a grand soul gem'), 10_000, 'the server refused the line for its rate');
  await a.waitFor(`${TX}.value === 'does anybody sell a grand soul gem'`, 5_000, '1111: and it is in the field again');

  // --- 4. typed since.
  await a.eval(`(function(){ ${TX}.focus(); })()`);
  await enter(); // refused again, most likely
  await put('something new');
  await ctx.sleep(1_500);
  assert.equal(await a.eval(`${TX}.value`), 'something new', 'what is typed now stays');
  ctx.log('ok: a refused line is never lost, and never in the way');
}
