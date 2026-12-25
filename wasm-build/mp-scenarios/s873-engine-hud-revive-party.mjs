// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s873 (OT3-296): THE IN-PLAY HUD IS DRAWN BY THE ENGINE'S GUI, by default. The game draws the
// party frame and the compass (partyui.lua) and the revive HUD (reviveui.lua: the downed panel,
// the reviver's prompt and hold, protection); the page's HTML versions are gone. player.lua
// mirrors what each piece draws (hudPartyDrawn, hudCompassDrawn, hudReviveDrawn: the texts, '[]'
// when hidden) and each switch (hud_party / hud_compass / hud_revive, 'on' from the start). The
// page keeps the screen-reader live regions, the keys and, on touch screens, the controls.
//   1. A and B, partied, touch no setting: each engine says hud_<what> = on, and the page has no
//      #omw-party / #omw-compass / #omw-protect, but has its party live region (that Settings
//      has no HUD switch any more is server/test/hud296.test.ts's).
//   2. PARTY FRAME + COMPASS. A's engine draws B's name in the frame, and B on the compass.
//   2b. UNDER A GAME WINDOW. A opens the Journal (ui:Journal): the frame and the compass hide
//      (hudMenu 'hidden', both '[]'), as the page's HTML ones did; closed (svc:close:Journal),
//      both are drawn again. The page's chat (its own Interface hold) leaves them up.
//   3. DOWNED. B downs A (a duel, then the blow: _downed.mjs). A's engine draws "You are down"
//      and "<n> s until you bleed out" with "Hold G to give up"; the page's panel is on (its
//      class: the vignette) but visually hidden on a desktop (its controls are for touch), and
//      the live region has spoken. B's party live region says A is down.
//   4. PROMPT. B at the body: B's engine draws "Hold Activate to revive <A>".
//   5. HOLD. B holds Space (a real key): A's engine draws "<B> is reviving you", B's "Reviving <A>".
//   6. UP. A is revived: A's engine draws "Protected <n> s" (or nothing once that ran out), never
//      "You are down" again.
//   7. G STILL GIVES UP (the page reads the key, the HUD is display only): A is downed again and
//      a held G respawns A (downed.end reason giveup on the server).
// Screenshots of A down and B prompted go to /tmp/omw-s873-*.png.
// RETAIL DATA, the managed peer, an engine baked with TEST_HOOKS=1.
import assert from 'node:assert/strict';
import { DOWNED_RULES, SPACE, G, twoPlayers, downA, bToBody, downedOf, serverEvents, reviverState } from './_downed.mjs';
import { partyUp } from './_phase.mjs';

export const serverRules = DOWNED_RULES;
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

const drawn = async (c, what) => JSON.parse(String(await c.eval(`window.omw.state.${what}||'[]'`)) || '[]');
const drawsExpr = (what, re) => `(JSON.parse(window.omw.state.${what}||'[]')).some(function(t){ return ${re}.test(t); })`;
// The engine pieces are on with no setting touched, and the page has no HTML twin or switch.
async function engineByDefault(c) {
  await c.waitFor("['party','compass','revive'].every(function(w){ return window.omw.state['hud_' + w] === 'on'; })", 15_000, `${c.name}: the engine HUD pieces are on by default`);
  const gone = JSON.parse(String(await c.eval(`JSON.stringify(['omw-party','omw-compass','omw-protect','omw-rv-msg','omw-dn-why'].filter(function(id){ return !!document.getElementById(id); }))`)));
  assert.deepEqual(gone, [], `${c.name}: the page still has its HTML HUD`);
  assert.equal(String(await c.eval("String(!!document.getElementById('omw-party-live'))")), 'true', `${c.name}: no party live region`);
}

/** An outdoor cell as the server says it. */
export const CELL_KEY = /(^|\s)-?\d+,-?\d+(\s|$)/;

export default async function run(ctx) {
  const p = await twoPlayers(ctx, 's873a', 's873b');
  const { a, b, idA } = p;
  await partyUp(ctx, a, [[b, 's873b']]);
  const nA = 's873a', nB = 's873b'; // the characters are named <label>-<run id>

  // 1. On by default, no HTML twin.
  for (const c of [a, b]) await engineByDefault(c);

  // 2. Party frame and compass, drawn by the engine.
  await a.waitFor(drawsExpr('hudPartyDrawn', `/^${nB.slice(0, 5)}/i`), 20_000, "A's engine frame names B")
    .catch(async (e) => { throw new Error(`${e.message}: ${JSON.stringify(await drawn(a, 'hudPartyDrawn'))}`); });
  await a.waitFor(drawsExpr('hudCompassDrawn', `/${nB.slice(0, 5)}/i`), 20_000, "A's engine compass marks B")
    .catch(async (e) => { throw new Error(`${e.message}: ${JSON.stringify(await drawn(a, 'hudCompassDrawn'))}`); });
  // OT3-3023: B's place by the name the map gives it, not by the server's key ("-2,-9").
  const frame = await drawn(a, 'hudPartyDrawn');
  await a.screenshot(new URL('../harness-out/s873-frame.png', import.meta.url).pathname).catch(() => null);
  assert.ok(!frame.some((s) => CELL_KEY.test(s)), `the frame names B's place by the server's key: ${JSON.stringify(frame)}`);
  assert.ok(frame.some((s) => /Seyda Neen/.test(s)), `the frame does not say Seyda Neen: ${JSON.stringify(frame)}`);
  ctx.log(`A frame ${JSON.stringify(await drawn(a, 'hudPartyDrawn'))} compass ${JSON.stringify(await drawn(a, 'hudCompassDrawn'))}`);

  // 2b. Hidden under a game window, back when it closes; the page's chat does not hide them.
  const bothDrawn = `${drawsExpr('hudPartyDrawn', `/^${nB.slice(0, 5)}/i`)} && ${drawsExpr('hudCompassDrawn', `/${nB.slice(0, 5)}/i`)}`;
  const menuState = async () => `uiMode ${await a.eval("String(window.omw.state.uiMode)")} hudMenu ${await a.eval("String(window.omw.state.hudMenu)")} frame ${JSON.stringify(await drawn(a, 'hudPartyDrawn'))} compass ${JSON.stringify(await drawn(a, 'hudCompassDrawn'))}`;
  await a.cmd('ui:Journal');
  await a.waitFor("window.omw.state.uiMode === 'Journal' && window.omw.state.hudMenu === 'hidden' && window.omw.state.hudPartyDrawn === '[]' && window.omw.state.hudCompassDrawn === '[]'",
    10_000, "A's Journal hides the engine frame and compass")
    .catch(async (e) => { throw new Error(`${e.message}: ${await menuState()}`); });
  await a.cmd('svc:close:Journal');
  await a.waitFor(`window.omw.state.uiMode === 'none' && window.omw.state.hudMenu === 'shown' && ${bothDrawn}`, 10_000, "A's frame and compass are back once the Journal closed")
    .catch(async (e) => { throw new Error(`${e.message}: ${await menuState()}`); });
  await a.cmd('uimode:on'); // what the page's chat and Social push (pageHold)
  await a.waitFor("window.omw.state.uiMode === 'Interface'", 10_000, "A's page overlay holds Interface");
  await ctx.sleep(1_500);
  assert.ok(String(await a.eval(`String(window.omw.state.hudMenu !== 'hidden' && ${bothDrawn})`)) === 'true',
    `the page's overlay hid the engine frame or compass: ${await menuState()}`);
  await a.cmd('uimode:off');
  await a.waitFor("window.omw.state.uiMode === 'none'", 10_000, "A's page overlay released Interface");
  ctx.log('A: hidden under the Journal, back after it, kept under the page overlay');

  // 3. Downed.
  await downA(ctx, p);
  await a.waitFor(drawsExpr('hudReviveDrawn', '/^You are down$/'), 10_000, "A's engine draws the downed panel");
  const downTexts = await drawn(a, 'hudReviveDrawn');
  ctx.log(`A down, engine: ${JSON.stringify(downTexts)}`);
  assert.ok(downTexts.some((t) => /^\d+ s until you bleed out/.test(t)), `no bleed-out seconds: ${JSON.stringify(downTexts)}`);
  assert.ok(downTexts.includes('Hold G to give up'), `no give-up line: ${JSON.stringify(downTexts)}`);
  const panel = JSON.parse(String(await a.eval(`JSON.stringify(document.querySelector('#omw-downed .panel').getBoundingClientRect())`)));
  assert.ok(panel.width <= 2 && panel.height <= 2, `the page's downed controls are on a desktop screen (touch only): ${JSON.stringify(panel)}`);
  assert.equal(String(await a.eval("String(document.getElementById('omw-downed').classList.contains('on'))")), 'true', 'the page vignette is off');
  assert.ok(String(await a.eval("document.getElementById('omw-dn-live').textContent")).length > 0, 'the screen-reader live region said nothing');
  await b.waitFor(`/ is down\\./.test(document.getElementById('omw-party-live').textContent)`, 10_000, "B's party live region says A is down")
    .catch(async (e) => { throw new Error(`${e.message}: ${await b.eval("document.getElementById('omw-party-live').textContent")}`); });
  await a.screenshot('/tmp/omw-s873-down.png').catch(() => null);

  // 4. The prompt.
  await bToBody(ctx, p);
  const promptRe = `/^(Hold|Press) Activate to revive ${nA.slice(0, 5)}/i`;
  await b.waitFor(drawsExpr('hudReviveDrawn', promptRe), 10_000, "B's engine draws the revive prompt")
    .catch(async (e) => { throw new Error(`${e.message}: ${JSON.stringify(await drawn(b, 'hudReviveDrawn'))}\n${await reviverState(b)}`); });
  await b.screenshot('/tmp/omw-s873-prompt.png').catch(() => null);

  // 5. The hold, then 6. up.
  const revived0 = serverEvents(ctx, 'downed.revived', idA).length;
  const hold = b.keyHold(SPACE, 25_000, { until: () => serverEvents(ctx, 'downed.revived', idA).length > revived0 });
  await a.waitFor(drawsExpr('hudReviveDrawn', '/ is reviving you$/'), 15_000, `A's engine says "${nB} is reviving you"`)
    .catch(async (e) => { throw new Error(`${e.message}: ${JSON.stringify(await drawn(a, 'hudReviveDrawn'))}\n${await reviverState(b)}`); });
  await b.waitFor(drawsExpr('hudReviveDrawn', '/^Reviving /'), 10_000, "B's engine draws its hold");
  await hold;
  await a.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return d.on&&!d.self;})()', 15_000, 'A is up');
  await a.waitFor(`!${drawsExpr('hudReviveDrawn', '/^You are down$/')}`, 5_000, "A's engine took the downed panel down");
  ctx.log(`A up, engine: ${JSON.stringify(await drawn(a, 'hudReviveDrawn'))}`);

  // 7. G still gives up with the engine HUD on.
  await ctx.sleep(4_000); // past the 3 s protection (DOWNED_RULES)
  await downA(ctx, p);
  const gaveUp = () => serverEvents(ctx, 'downed.end', idA).filter((e) => e.reason === 'giveup').length;
  const gaveUp0 = gaveUp();
  await a.eval("document.getElementById('canvas').focus()");
  await a.keyHold(G, 3_000);
  const until = Date.now() + 15_000;
  while (gaveUp() <= gaveUp0 && Date.now() < until) await ctx.sleep(250);
  assert.ok(gaveUp() > gaveUp0, `a held G did not give up with the engine HUD on (A: ${JSON.stringify((await downedOf(a)).self ?? null)})`);
  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
  ctx.log('PASS: the engine draws the party frame, the compass and the revive HUD by default; keys still work; the live regions speak');
}
