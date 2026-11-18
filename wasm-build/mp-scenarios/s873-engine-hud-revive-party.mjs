// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s873 (OT3-296): THE IN-PLAY HUD DRAWN BY THE ENGINE'S GUI. Behind three page settings (off by
// default during the switch), the game draws the party frame and the compass (partyui.lua) and
// the revive HUD (reviveui.lua: the downed panel, the reviver's prompt and hold, protection)
// instead of the page. player.lua mirrors what each piece draws (hudPartyDrawn, hudCompassDrawn,
// hudReviveDrawn: the texts, '[]' when hidden) and each switch (hud_party / hud_compass /
// hud_revive). The page keeps its own text visually hidden for screen readers.
//   1. A and B, partied, switch all three on from Social > Settings (the buttons, not commands):
//      each page carries the body classes and each engine says hud_<what> = on.
//   2. PARTY FRAME + COMPASS. A's engine draws B's name in the frame, and B on the compass.
//   3. DOWNED. B downs A (a duel, then the blow: _downed.mjs). A's engine draws "You are down"
//      and "<n> s until you bleed out" with "Hold G to give up"; the page's panel is on (its
//      class) but its title is visually hidden (1 px), and the live region has spoken.
//   4. PROMPT. B at the body: B's engine draws "Hold Activate to revive <A>".
//   5. HOLD. B holds Space (a real key): A's engine draws "<B> is reviving you", B's "Reviving <A>".
//   6. UP. A is revived: A's engine draws "Protected <n> s" (or nothing once that ran out), never
//      "You are down" again.
//   7. G STILL GIVES UP with the engine HUD on (the page reads the key, the HUD is display only):
//      A is downed again and a held G respawns A (downed.end reason giveup on the server).
// Screenshots of A down and B prompted go to /tmp/omw-s873-*.png for the human look the ticket
// asks before the HTML versions are removed (they are not removed here).
// RETAIL DATA, the managed peer, an engine baked with TEST_HOOKS=1 from a tree with reviveui.lua
// and the hud*Drawn mirrors. WRITTEN WITHOUT A HARNESS RUN.
import assert from 'node:assert/strict';
import { DOWNED_RULES, SPACE, G, STEP, twoPlayers, downA, bToBody, downedOf, serverEvents, reviverState } from './_downed.mjs';
import { partyUp } from './_phase.mjs';

export const serverRules = DOWNED_RULES;
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

const drawn = async (c, what) => JSON.parse(String(await c.eval(`window.omw.state.${what}||'[]'`)) || '[]');
const drawsExpr = (what, re) => `(JSON.parse(window.omw.state.${what}||'[]')).some(function(t){ return ${re}.test(t); })`;
async function switchOn(c, what) {
  await c.eval("window.omw.send('openui:social')");
  await c.waitFor("document.getElementById('omw-social').classList.contains('show')", STEP, `${c.name}: the social panel opened`);
  await c.eval(`(function(){ var t = document.querySelector('#omw-social [data-t="settings"]'); if (t) t.click(); return !!t; })()`);
  const sel = `#omw-social [data-t="hud-${what}-toggle"]`;
  await c.waitFor(`document.querySelector('${sel}') !== null`, STEP, `${c.name}: Settings shows the ${what} switch`);
  if (String(await c.eval(`document.querySelector('${sel}').getAttribute('aria-pressed')`)) !== 'true') {
    await c.eval(`document.querySelector('${sel}').click()`);
  }
  await c.waitFor(`document.body.classList.contains('omw-hud-${what}') && window.omw.state.hud_${what} === 'on'`, 15_000, `${c.name}: the page and the engine switched ${what} to the game`);
  // Close the panel the way it was opened (openui:social toggles it, index.html openSocial/closeSocial).
  // An open panel holds the engine in an interface mode, which the server counts as BUSY, and a busy
  // player cannot be challenged to a duel: s873 on 468af73c never got pvp.duel_start because the
  // Escape this used to press did not close the panel.
  await c.eval("window.omw.send('openui:social')");
  await c.waitFor("!document.getElementById('omw-social').classList.contains('show') && String(window.omw.state.uiMode||'none') === 'none'", STEP, `${c.name}: the social panel closed and the engine left its window`);
}

export default async function run(ctx) {
  const p = await twoPlayers(ctx, 's873a', 's873b');
  const { a, b, idA } = p;
  await partyUp(ctx, a, [[b, 's873b']]);
  const nA = 's873a', nB = 's873b'; // the characters are named <label>-<run id>

  // 1. Switch all three on, from the page.
  for (const c of [a, b]) for (const what of ['party', 'compass', 'revive']) await switchOn(c, what);

  // 2. Party frame and compass, drawn by the engine.
  await a.waitFor(drawsExpr('hudPartyDrawn', `/^${nB.slice(0, 5)}/i`), 20_000, "A's engine frame names B")
    .catch(async (e) => { throw new Error(`${e.message}: ${JSON.stringify(await drawn(a, 'hudPartyDrawn'))}`); });
  await a.waitFor(drawsExpr('hudCompassDrawn', `/${nB.slice(0, 5)}/i`), 20_000, "A's engine compass marks B")
    .catch(async (e) => { throw new Error(`${e.message}: ${JSON.stringify(await drawn(a, 'hudCompassDrawn'))}`); });
  ctx.log(`A frame ${JSON.stringify(await drawn(a, 'hudPartyDrawn'))} compass ${JSON.stringify(await drawn(a, 'hudCompassDrawn'))}`);

  // 3. Downed.
  await downA(ctx, p);
  await a.waitFor(drawsExpr('hudReviveDrawn', '/^You are down$/'), 10_000, "A's engine draws the downed panel");
  const downTexts = await drawn(a, 'hudReviveDrawn');
  ctx.log(`A down, engine: ${JSON.stringify(downTexts)}`);
  assert.ok(downTexts.some((t) => /^\d+ s until you bleed out/.test(t)), `no bleed-out seconds: ${JSON.stringify(downTexts)}`);
  assert.ok(downTexts.includes('Hold G to give up'), `no give-up line: ${JSON.stringify(downTexts)}`);
  const title = JSON.parse(String(await a.eval(`JSON.stringify(document.getElementById('omw-downed-title').getBoundingClientRect())`)));
  assert.ok(title.width <= 2 && title.height <= 2, `the page's own "You are down" is still on screen with the engine HUD on: ${JSON.stringify(title)}`);
  assert.ok(String(await a.eval("document.getElementById('omw-dn-live').textContent")).length > 0, 'the screen-reader live region said nothing');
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
  ctx.log('PASS: the engine draws the party frame, the compass and the revive HUD; keys still work; the page text stays for screen readers');
}
