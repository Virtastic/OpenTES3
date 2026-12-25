// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2214: THE PAGE'S OWN WINDOWS BY KEYBOARD, IN THE RUNNING GAME, one verdict line for each of the findings 1940 to 1943. So far
// these keys were pressed only against a stand-in for the engine's key listener. A's page is a 1366x768 laptop at 150 %: 911 x 422, ratio 1.5.
//   1940  Enter opens the chat: its first line, its tabs, its field and its x are on the screen.
//   1943  O, Tab to Settings, Enter: the section opens and the chat does not. In a trade "Accept this trade?": Tab to Cancel, Enter: nothing is
//         accepted. Again with W held while the box comes up and let go under it, then Enter: A has accepted. No key is left down in the
//         engine, A stands still for 4 s, and then W (or S, at a wall) walks and stops: the keys are alive.
//   1941  Both buttons of that box are on the screen.
//   1942  A walks and is kicked with W held: "Disconnected" takes the focus and Enter presses its button; the chat stays shut, W is not left down.
// The keys are real (CDP, with the repeats of a held key). SEAMS: "Accept trade" on the card is clicked by script, the offers are
// commands, the button of "Disconnected" is stopped at its click (it would leave the page). RETAIL DATA + managed peer + TEST_HOOKS; the page
// needs ce489c3a4. Two clients, about 6 minutes, estimated. Unrun at commit time.
import assert from 'node:assert/strict';
import { GOLD, dist, give, poseOf, reloadPage, trade } from './_journey.mjs';
import { BOOT, RETAIL, STEP, acctName, ownerToken, staffCommand } from './_phase.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 18 * 60_000;
export const SCREEN = { width: 911, height: 422, dpr: 1.5 };
export const CLAIMS = {
  1940: 'the open chat is whole on a small screen',
  1941: 'both buttons of the trade question are on a small screen',
  1942: 'Enter answers "Disconnected", with W held as it came up',
  1943: 'Enter presses the button that has the focus, and no key stays down in the game',
};
export const KEYS = {
  O: { key: 'o', code: 'KeyO', keyCode: 79 }, TAB: { key: 'Tab', code: 'Tab', keyCode: 9 }, ENTER: { key: 'Enter', code: 'Enter', keyCode: 13 },
  ESC: { key: 'Escape', code: 'Escape', keyCode: 27, text: '' }, W: { key: 'w', code: 'KeyW', keyCode: 87 }, S: { key: 's', code: 'KeyS', keyCode: 83 },
};
const { O, TAB, ENTER, ESC, W, S } = KEYS;
const DAGGER = 'iron dagger';
/** Units of drift that are no walk (settling on a slope), and units that are one. */
const STILL = 20, WALK = 60;
const has = (id, cls) => `document.getElementById('${id}').classList.contains('${cls}')`;
const SOCIAL = has('omw-social', 'show'), CHAT = has('omw-chat', 'active'), ASK = has('omw-ask', 'show');
const BOX = `!!document.getElementById('mp-error-modal')`;
/** Every element of a list of selectors that sticks out of the page, by name. */
const OUTSIDE = (sels) => `(function(){ var bad = []; ${JSON.stringify(sels)}.forEach(function(s){ var n = document.querySelectorAll(s); if (!n.length) bad.push(s + ' is missing');
  n.forEach(function(x){ var r = x.getBoundingClientRect(); if (r.top < -1 || r.left < -1 || r.bottom > innerHeight + 1 || r.right > innerWidth + 1) bad.push(s + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round).join(',')); }); });
  return bad.join('; '); })()`;
/** The keys the engine still believes down. Registered after the engine's own listener on the same node, in both phases: a keyup kept from
 *  either one leaves the key in the list. */
const LISTEN = `(function(){ window.__heard = [{}, {}]; [true, false].forEach(function(cap, i){ ['keydown', 'keyup'].forEach(function(t){
  window.addEventListener(t, function(e){ if (t === 'keydown') window.__heard[i][e.code] = 1; else delete window.__heard[i][e.code]; }, cap); }); }); return 1; })()`;
const DOWN = `Object.keys(Object.assign({}, window.__heard[0], window.__heard[1])).join(' ')`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const v = verdicts(ctx, CLAIMS);
  let a, b, aName, bName;
  const raw = (type, def, repeat = false) => a.cdp('Input.dispatchKeyEvent', { type, key: def.key, code: def.code, autoRepeat: repeat,
    windowsVirtualKeyCode: def.keyCode, nativeVirtualKeyCode: def.keyCode });
  /** W held on: the repeats a keyboard sends. */
  const held = async (ms) => { for (const end = Date.now() + ms; Date.now() < end; await ctx.sleep(60)) await raw('rawKeyDown', W, true); };
  const down = async () => String(await a.eval(DOWN));
  const free = () => a.waitFor(`String(window.omw.state.uiMode||'none') === 'none' && !${SOCIAL} && !${CHAT} && !${ASK}`, STEP, 'no window owns the keys');
  const settle = async () => {
    for (let i = 0; i < 4 && await a.eval(`${ASK} || ${CHAT} || ${SOCIAL}`); i++) { await a.key(ESC); await ctx.sleep(700); }
    await free();
    await ctx.sleep(1_200); // the page takes no echo of a window's own key in the first 0.8 s
    await a.eval(`document.getElementById('canvas').focus()`);
  };
  /** A check that depends on when a window comes up gets a second try, from a clean start. */
  const twice = async (fn) => { try { return await fn(); } catch (e) { ctx.log(`  once more after: ${String(e?.message ?? e).split('\n')[0]}`); await settle(); return await fn(); } };
  const still = async (ms, what) => {
    const from = await poseOf(a); await ctx.sleep(ms); const far = dist(from, await poseOf(a));
    assert.ok(far < STILL, `${what}: A walked ${Math.round(far)} units with no key pressed`);
  };
  const tabTo = async (expr, what) => {
    for (let i = 0; i < 16; i++) { if (await a.eval(expr)) return; await a.key(TAB); await ctx.sleep(150); }
    throw new Error(`Tab never reached ${what}; the focus is on "${await a.eval('String(document.activeElement.id||document.activeElement.textContent||document.activeElement.tagName).slice(0,40)')}"`);
  };
  /** 0 nothing, 1 locked, 2 accepted, 3 the trade is over. */
  const stage = async () => { const t = JSON.parse(await a.eval(`window.omw.state.trade||'{}'`)); return t.phase === 'end' ? 3 : Number(t.myStage || 0); };
  const ask = async () => {
    await a.waitFor(`(function(){ if (${ASK}) return true; var x = [...document.querySelectorAll('#omw-social button')].find(function(n){ return n.textContent.trim() === OMW_L10N.t('page.trade.accept'); }); if (x) x.click(); return ${ASK}; })()`,
      STEP, 'the card has Accept trade, and it asks');
  };

  await v.play(async () => {
    await v.need('both in the world, A on a small screen', async () => {
      a = await ctx.launchClient('box-a', '', BOOT);
      await a.dismissTour(20_000);
      await a.cdp('Emulation.setDeviceMetricsOverride', { width: SCREEN.width, height: SCREEN.height, deviceScaleFactor: SCREEN.dpr, mobile: false, screenWidth: SCREEN.width, screenHeight: SCREEN.height });
      await reloadPage(a);
      b = await ctx.launchClient('box-b', '', BOOT);
      aName = acctName(ctx, 'box-a'); bName = acctName(ctx, 'box-b');
      for (const c of [a, b]) {
        await c.dismissTour(8_000);
        await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: JournalSync consumed`);
      }
      assert.equal(await a.eval('[innerWidth, innerHeight, devicePixelRatio].join(" x ")'), `${SCREEN.width} x ${SCREEN.height} x ${SCREEN.dpr}`, "A's page");
      await a.eval(LISTEN);
      await settle();
    });

    await v.beat([1940], 'the chat, opened by Enter', () => twice(async () => {
      await a.key(ENTER);
      await a.waitFor(CHAT, 10_000, 'Enter opened the chat');
      await ctx.sleep(500);
      assert.equal(await a.eval(OUTSIDE(['#omw-chat', '#omw-feed', '#omw-chans > *', '#omw-tx', '#omw-chat-close'])), '', 'outside the screen');
      await settle();
    }));

    await v.beat([1943], 'a section of Social by Tab and Enter', () => twice(async () => {
      await a.key(O);
      await a.waitFor(SOCIAL, 10_000, 'O opened Social');
      const section = `document.querySelector('#omw-nav [data-t="settings"]')`;
      await tabTo(`document.activeElement === ${section}`, 'Settings');
      await a.key(ENTER);
      await a.waitFor(`${section}.classList.contains('on')`, 5_000, 'Enter opened Settings');
      await ctx.sleep(1_500);
      assert.equal(await a.eval(CHAT), false, 'Enter opened the chat over Social');
      await settle();
    }));
    await settle();

    await v.need('a trade of a dagger for five gold', async () => {
      await give(ctx, a, DAGGER, 1); await give(ctx, b, GOLD, 5);
      for (const c of [a, b]) await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', 60_000, `the server acknowledged ${c.name}'s stock`);
      await ctx.sleep(6_000);
      await trade(ctx, a, b, aName, bName, [{ id: DAGGER, n: 1 }], [{ id: GOLD, n: 5 }], { between: async () => {
        await v.beat([1941], '"Accept this trade?" on a small screen', async () => {
          await ask();
          assert.equal(await a.eval(OUTSIDE(['#omw-ask-no', '#omw-ask-yes'])), '', 'outside the screen');
        });
        await v.beat([1943], 'Enter on Cancel', async () => {
          await ask();
          await tabTo(`document.activeElement.id === 'omw-ask-no'`, 'Cancel');
          await a.key(ENTER);
          await a.waitFor(`!${ASK}`, 5_000, 'the box closed');
          await ctx.sleep(2_500);
          assert.equal(await stage(), 1, 'Enter on Cancel accepted the trade (1 = locked, 2 = accepted, 3 = over)');
        });
        await v.beat([1943], 'Enter accepts, with W held as the box came up', async () => {
          if (await a.eval(ASK)) { await a.key(ESC); await a.waitFor(`!${ASK}`, 5_000, 'the box is shut'); }
          await raw('rawKeyDown', W);
          try {
            await held(300);
            assert.equal(await down(), 'KeyW', 'the engine was given W under Social');
            await ask();
            await held(800);
          } finally { await raw('keyUp', W); }
          assert.equal(await down(), '', 'let go under the box, but still down in the engine');
          await a.key(ENTER);
          await a.waitFor(`!${ASK}`, 5_000, 'Enter answered the box');
          for (const end = Date.now() + STEP; Date.now() < end && await stage() < 2;) await ctx.sleep(300);
          assert.ok(await stage() >= 2, 'Enter did not accept the trade');
        });
      } });
    });

    await v.beat([1943], 'A stands still after the windows, and the keys walk again', async () => {
      await settle();
      assert.equal(await down(), '', 'still down in the engine');
      await still(4_000, 'after the trade');
      let walked = 0;
      for (const def of [W, S]) {
        const from = await poseOf(a);
        await a.keyHold(def, 2_500); await ctx.sleep(1_500);
        walked = Math.max(walked, dist(from, await poseOf(a)));
        if (walked > WALK) break;
      }
      assert.ok(walked > WALK, `W and S moved A ${Math.round(walked)} units only`);
      await still(3_000, 'after walking');
    });

    const token = await v.need('the staff account', () => ownerToken(ctx));
    await v.beat([1942], 'kicked while walking', async () => {
      await settle();
      await raw('rawKeyDown', W);
      try {
        await held(500);
        assert.equal(await down(), 'KeyW', 'the engine was given W');
        const said = await staffCommand(ctx, token, `/kick ${aName} a test`);
        assert.equal(said.status, 200, `the kick: ${JSON.stringify(said)}`);
        for (const end = Date.now() + STEP; Date.now() < end && !await a.eval(BOX);) await held(200);
        assert.equal(await a.eval(BOX), true, '"Disconnected" never came up');
        await held(400);
      } finally { await raw('keyUp', W); }
      assert.equal(await down(), '', 'let go under the box, but still down in the engine');
      await a.eval(`(function(){ window.__pressed = ''; document.getElementById('mp-error-modal').addEventListener('click', function(e){
        window.__pressed = e.target.textContent.trim(); e.preventDefault(); e.stopImmediatePropagation(); }, true); return 1; })()`);
      await ctx.sleep(1_500); // it takes no answer in its first second
      assert.equal(await a.eval(`document.getElementById('mp-error-modal').contains(document.activeElement)`), true, 'the box does not have the focus');
      assert.equal(await a.eval(OUTSIDE(['#mp-error-modal button'])), '', 'outside the screen');
      await a.key(ENTER);
      await ctx.sleep(700);
      assert.notEqual(await a.eval('window.__pressed'), '', 'Enter pressed nothing');
      assert.equal(await a.eval(CHAT), false, 'Enter opened the chat behind the box');
      ctx.log(`Enter pressed "${await a.eval('window.__pressed')}"`);
    });
  });
}
