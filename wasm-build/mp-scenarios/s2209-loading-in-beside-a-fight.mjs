// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2209: LOADING IN BESIDE A FIGHT, ON A SLOW COMPUTER (findings 1900, 1901, 1902 and 580). The players: "when we load in we get crazy
// noises, people yelling or getting attacked, then there is nothing and it loads in fine".
// Addamasartus, the cave beside Seyda Neen: Tanisie Verethi (Fight 90, level 1, a chitin dagger) comes at whoever enters. Two clients.
//   1. A and B go in. A stands beside her and is attacked all the time; A strikes her twice for 2 with hitn:, so she is wounded.
//   2. "reload", up to TRIES times: B reloads the page near the entrance, as a returning player (no ?start). As soon as it has joined, its
//      CPU is throttled to about FPS_WANTED frames a second (Emulation.setCPUThrottlingRate, as s2166).
//      580   nothing is heard while the loading screen covers the game (s1831's meter and judge);
//      1901  B's page began no fight of its own;
//      1902  she has the dagger in her hand on B's page and did not draw it there;
//      1900  her first bars on B's page are lower than the ones she was made with, and made no sound.
//            Then A strikes her once more, and B hears that.
//   3. "door", with verdicts of its own (19011, 19001): B, still slow, goes out; A strikes her twice; B comes in again. A door's screen is not
//      silent, so this is where the page's own fights were loudest. 1902 has no line here: the page keeps the body it left, dagger and all.
//   4. "line", finding 1904: A goes out, she fights B. B's line is cut and stays away for AWAY_MS: B's page is attacked by nobody meanwhile
//      (its own health does not fall), and she strikes B again when the line is back.
// THE LINES, only in a build with test hooks: "[mp] page fight <record>" (MWMP::noteOwnFight), "[mp] weapon ready|drawn <record>"
// (CharacterController::updateWeaponState), "[mp] first bars <record> <old> -> <new> heard|silent by hit|us|death|nothing" (puppet.lua).
// ALSO PRINTED, no verdict: how many sounds B started in the first second after the screen, and the most of them within 100 ms; and for
// each of the first ten seconds after the screen, after the door, without the line and with it again.
// NOT JUDGED (red as well): she is dead or does not fight A, B ran too fast or never drew her, the first bars came with a blow of that moment
// in every try, or no such line at all (an engine older than this scenario).
// SEAMS (logged): netdrop with new sockets sent to a closed port, hitn:, snapto:, door:enter, more health for both, sethp: all through.
// IMAGES: engine with this commit, TEST_HOOKS=1. Retail data, managed peer. 10 to 12 minutes. Played 28 December 2026: 6 of 7, the seventh (580) silent in all 33 samples of three loads, 11 each, too few by the old count.
import assert from 'node:assert/strict';
import { CAVE, enterCave, toughen } from './_journey.mjs';
import { keepFull, maxHp } from './_bm2.mjs';
import { snapTo } from './_dayone.mjs';
import { BOOT, RETAIL, SEYDA } from './_phase.mjs';
import { probeOf } from './_realfight.mjs';
import { LOADING_CLEAR, reloadJoined } from './_wgproof.mjs';
import { METER, SILENT, judge } from './s1831-silent-load-in.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
// Whom she fights is not under test, and it has to be A: with B in the cave she went for B at 10 threat to 9.8, though A had struck her twice
// (r-s2209, 28 December 2026). As in s1310 and s1933 a health point is worth ten.
export const serverRules = '\n[aggro]\ndamage = 10.0\nmagic = 10.0\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const ENEMY = 'tanisie verethi', TRIES = 3, FPS_WANTED = 4, FPS_MAX = 8, LOOK_MS = 20_000, AWAY_MS = 15_000;
export const CLAIMS = {
  580: 'nothing is heard behind the loading screen, on a slow page beside a fight',
  1900: 'after a reload an old wound makes no sound, and a blow that lands is heard',
  1901: 'after a reload the page begins no fight of its own',
  1902: 'who had a weapon out has it in the hand',
  19001: 'after a door an old wound makes no sound',
  19011: 'after a door the page begins no fight of its own',
  1904: 'nobody attacks a player whose line is away, and the fight goes on when it is back',
};
/** Beside s1831's meter: when each sound was started. */
export const STARTS = `(function(){
  var start = AudioBufferSourceNode.prototype.start; window.__starts = [];
  AudioBufferSourceNode.prototype.start = function(){ if (window.__starts.length < 50000) window.__starts.push(performance.now()); return start.apply(this, arguments); };
})();`;

/** While window.__noLine is set, a new socket goes to a port where nobody listens. */
export const LINE = `(function(){
  window.WebSocket = new Proxy(window.WebSocket, { construct: function(N, a){
    return window.__noLine ? new N((location.protocol === 'https:' ? 'wss' : 'ws') + '://127.0.0.1:9/') : Reflect.construct(N, a); } });
})();`;

const ID = `"?${ENEMY}"?`;
const FIGHT = /\[mp\] page fight (.+)/i;
const WEAPON = new RegExp(`\\[mp\\] weapon (ready|drawn) ${ID}`, 'i');
const BARS = new RegExp(`\\[mp\\] first bars ${ID} (-?[\\d.]+) -> (-?[\\d.]+) (heard|silent) by (hit|us|death|nothing)`, 'i');
const ANY = /\[mp\] first bars /i;

/** All three take B's lines since it came. Null: judged and good; a text: not judged; a throw: bad. */
export function judgeFights(lines) {
  const own = lines.map((l) => FIGHT.exec(l)?.[1].trim()).filter(Boolean);
  assert.equal(own.length, 0, `the page began ${own.length} fight(s) of its own: ${[...new Set(own)].join(', ')}`);
  return lines.some((l) => ANY.test(l)) ? null : 'no "first bars" line at all: nobody was seen, or the engine is older than this scenario';
}
export function judgeWeapon(lines) {
  const first = lines.map((l) => WEAPON.exec(l)?.[1].toLowerCase()).find(Boolean);
  if (!first) return `${ENEMY} never had a weapon out on this page`;
  assert.equal(first, 'ready', `${ENEMY} drew her weapon anew before who arrives`);
  return null;
}
export function judgeWound(lines) {
  const m = lines.map((l) => BARS.exec(l)).find(Boolean);
  if (!m) return `the page heard no bars of ${ENEMY}`;
  const [, was, now, how, by] = m;
  if (!(Number(now) < Number(was))) return `her first bars were no lower than the ones she was made with (${was} -> ${now})`;
  if (by.toLowerCase() !== 'nothing') return `her first bars came with a blow of that moment (${by})`;
  assert.equal(how.toLowerCase(), 'silent', `an old wound (${was} -> ${now}) was heard as a blow`);
  return null;
}
/** `was` and `now`: B's own health as the line broke and after the time without it, `ran`: the seconds B's game went on meanwhile.
 *  Null: good; a text: not judged; a throw: bad. */
export function judgeLine({ was, now, away, ran }) {
  if (!away) return 'the line was back too early';
  if (!(was > 0 && now >= 0)) return `B's own health is not known (${was}, ${now})`;
  assert.ok(now >= was - 0.5, `B lost ${(was - now).toFixed(1)} health to a fight on its own page while the line was away`);
  return ran >= AWAY_MS / 2_000 ? null : `B's game stood still without the line (${ran} s of ${AWAY_MS / 1_000})`;
}
/** Sounds started in each of the first ten seconds after `at`. */
export const perSecond = (starts, at) => Array.from({ length: 10 }, (_, i) => starts.filter((t) => t >= at + i * 1_000 && t < at + (i + 1) * 1_000).length);
/** Sounds started in the second after `at`: { all, most }, most = the most within 100 ms. */
export function burst(starts, at) {
  const s = starts.filter((t) => t >= at && t < at + 1_000).sort((x, y) => x - y);
  return { all: s.length, most: Math.max(0, ...s.map((t) => s.filter((u) => u >= t && u < t + 100).length)) };
}

const fpsOf = (c, ms = 3_000) => c.evalAsync(`new Promise(function(r){var n=0,t0=performance.now();function f(){n++; if(performance.now()-t0<${ms}) requestAnimationFrame(f); else r(n/((performance.now()-t0)/1000));} requestAnimationFrame(f);})`);
const lines = (c) => c.logMatches(/./);
const starts = async (c) => JSON.parse(String(await c.eval('JSON.stringify(window.__starts||[])')));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS);
  const say = (n, text) => (text === null ? v.ok(n) : v.skip(n, text));
  /** One judgement: true when it is settled, good or bad. */
  const settle = (n, fn, last) => {
    try { const text = fn(); if (text === null || last) say(n, text); else ctx.log(`  not yet ${n}: ${text}`); return text === null; } catch (e) { v.fail(n, e.message); return true; }
  };
  let clicks = null, fullA = null, rate = 1;
  const throttle = async (c, r) => { rate = r; await c.cdp('Emulation.setCPUThrottlingRate', { rate: r }); };
  await v.play(async () => {
    const [a, b] = await v.need('A and B in the cave', async () => {
      const one = await ctx.launchClient('fighter', '', BOOT), two = await ctx.launchClient('comer', '', { ...BOOT, newDocScript: METER + STARTS + LINE });
      for (const c of [one, two]) {
        await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);
        maxHp[c.name] = await toughen(ctx, c, 2);
        await enterCave(ctx, c);
        await c.waitFor(`((JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(ENEMY)}]||{}).dead === false)`, 120_000, `${c.name} sees ${ENEMY} alive`);
      }
      return [one, two];
    });
    // Chrome gives a page no sound before a click (s590, s1831).
    clicks = setInterval(() => { b.evalGesture('1').catch(() => {}); }, 1_000);
    try {
      fullA = keepFull(ctx, a);
      const strike = async (dmg = 2) => {
        const was = Number((await probeOf(a, ENEMY))?.hp);
        await a.cmd(`hitn:${ENEMY}:${dmg}`);
        await a.waitFor(`Number((JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(ENEMY)}]||{}).hp) < ${was}`, 20_000, `A's blow took health off ${ENEMY} (${was})`);
      };
      const beside = async () => { const t = await probeOf(a, ENEMY); assert.ok(t && !t.dead, `${ENEMY} is not there, alive`); await snapTo(ctx, a, { x: t.x + 70, y: t.y, z: t.z + 8 }, { what: `beside ${ENEMY}` }); };
      /** Does she strike A? A's bar dips below its full measure between two fillings. */
      const fights = async (ms = 12_000, c = a) => {
        for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(300)) {
          if (Number(String(await c.eval('window.omw.state.selfStats||""')).split('/')[0]) < maxHp[c.name] - 0.5) return true;
        }
        return false;
      };
      await v.need(`${ENEMY} fights A and is wounded`, async () => {
        await beside();
        ctx.log('seam: A strikes by hitn: and is kept at full health by sethp:');
        await strike(); await strike();
        assert.ok(await fights(60_000), `${ENEMY} never struck A`);
      });
      // How slow B's page has to be made, found while nothing depends on it.
      let slow = 1;
      for (const r of [4, 8, 12, 16, 24, 32, 48]) { await throttle(b, r); await ctx.sleep(1_500); slow = r; if (await fpsOf(b) <= FPS_WANTED * 1.3) break; }
      await throttle(b, 1);
      ctx.log(`B is throttled ${slow}x on its arrivals`);

      // --- 2. the reload.
      const open = new Set([580, 1900, 1901, 1902]);
      let fps = 0, under = 0; // under: at one frame a second a load gives 11 samples, so the loads count together (r-s2209b)
      for (let i = 1; i <= TRIES && open.size; i++) {
        const last = i === TRIES;
        if (!await fights()) { if (last) for (const n of open) v.skip(n, `${ENEMY} did not fight A before B came`); await beside().catch(() => {}); continue; }
        const mark = lines(b).length;
        const came = reloadJoined(ctx, b, { search: { start: null }, what: `B is back (try ${i})` });
        came.catch(() => {});
        await ctx.sleep(3_000);
        await b.waitFor('!window.__oldDoc && window.omw && window.omw.state && window.omw.state.state === "Joined"', 420_000, 'B joined again');
        await throttle(b, slow);
        await came.catch(() => b.waitFor(LOADING_CLEAR, 180_000, `reload ${i}: B's loading screen cleared`)); // reloadJoined waits 60 s, B is slow
        fps = Number(await fpsOf(b));
        await ctx.sleep(LOOK_MS);
        const rec = JSON.parse(String(await b.eval('JSON.stringify(window.__heard)'))), said = lines(b).slice(mark), j = judge(rec);
        const loud = burst(await starts(b), j.lifted ?? Infinity);
        ctx.log(`reload ${i}: B at ${fps.toFixed(1)} fps, ${JSON.stringify(j)}; sounds started in the first second after the screen: ${loud.all}, at most ${loud.most} within 100 ms; second by second ${perSecond(await starts(b), j.lifted ?? Infinity).join(' ')}`);
        for (const l of said.filter((x) => FIGHT.test(x) || WEAPON.test(x) || BARS.test(x)).slice(0, 12)) ctx.log(`    ${l.trim()}`);
        if (!(fps <= FPS_MAX)) { ctx.log('  B was not slow'); if (last) for (const n of open) v.skip(n, `B ran at ${fps.toFixed(1)} fps, not slow`); continue; }
        under += j.lifted === null ? 0 : j.under;
        const quiet = () => { assert.ok(j.loudUnder <= SILENT, `heard behind the loading screen (peak ${j.loudUnder})`);
          return j.lifted === null ? 'the loading screen never lifted' : under > 25 ? null : `only ${under} samples with running audio under the screen, over ${i} load(s)`; };
        for (const [n, fn] of [[580, quiet], [1901, () => judgeFights(said)], [1902, () => judgeWeapon(said)], [1900, () => judgeWound(said)]]) {
          if (open.has(n) && settle(n, fn, last)) open.delete(n);
        }
      }
      // The other side: a blow of now is heard.
      await v.beat([1900], "B hears A's next blow", async () => {
        const n = (await starts(b)).length, was = Number((await probeOf(b, ENEMY))?.hp);
        assert.ok(was > 0, `B does not see ${ENEMY} alive`);
        await strike();
        await b.waitFor(`Number((JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(ENEMY)}]||{}).hp) < ${was}`, 30_000, `B sees A's blow`);
        await ctx.sleep(1_500);
        assert.ok((await starts(b)).length > n, 'no sound was started on B while the blow landed');
      });

      // --- 3. the door.
      const shut = new Set([19001, 19011]);
      for (let i = 1; i <= 2 && shut.size; i++) {
        const last = i === 2;
        await throttle(b, 1); // the way out and back is not what is looked at
        await b.cmd('door:enter');
        await b.waitFor(`String(window.omw.state.cell||"").toLowerCase() !== ${JSON.stringify(CAVE.cell.toLowerCase())}`, 90_000, 'B went out');
        await ctx.sleep(3_000);
        await strike(); await strike();
        const fighting = await fights();
        await throttle(b, slow);
        const mark = lines(b).length;
        await b.cmd('door:enter');
        await b.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(CAVE.cell.toLowerCase())}`, 120_000, 'B came in again');
        const inAt = Number(await b.eval('performance.now()'));
        await ctx.sleep(LOOK_MS);
        fps = Number(await fpsOf(b));
        const said = lines(b).slice(mark);
        ctx.log(`door ${i}: B at ${fps.toFixed(1)} fps, ${ENEMY} ${fighting ? 'fights A' : 'does not fight A'}; sounds second by second ${perSecond(await starts(b), inAt).join(' ')}`);
        for (const l of said.filter((x) => FIGHT.test(x) || BARS.test(x)).slice(0, 12)) ctx.log(`    ${l.trim()}`);
        const why = !fighting ? `${ENEMY} did not fight A` : !(fps <= FPS_MAX) ? `B ran at ${fps.toFixed(1)} fps, not slow` : null;
        for (const [n, fn] of [[19011, () => judgeFights(said)], [19001, () => judgeWound(said)]]) if (shut.has(n) && settle(n, () => { const text = fn(); return why ?? text; }, last)) shut.delete(n);
      }

      // --- 4. the line.
      await throttle(b, 1);
      const own = async () => { await b.eval("window.omw.state.bars = ''; 1"); await b.cmd('bars'); await b.waitFor('!!window.omw.state.bars', 20_000, "B's own bars");
        const s = JSON.parse(String(await b.eval('window.omw.state.bars'))); return { hp: Number(s.hp?.c), t: Number(s.t) }; };
      if (await v.beat([1904], 'A goes out and she fights B', async () => {
        const home = await b.eval('window.omw.state.pose');
        await snapTo(ctx, a, JSON.parse(String(home)), { what: 'beside B, near the door' });
        await a.cmd('door:enter');
        await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() !== ${JSON.stringify(CAVE.cell.toLowerCase())}`, 90_000, 'A went out');
        await ctx.sleep(3_000); // she went after A: where is she now?
        const t = await probeOf(b, ENEMY);
        assert.ok(t && !t.dead, `B does not see ${ENEMY} alive once A is out`);
        await b.cmd(`sethp:${maxHp[b.name]}`);
        await snapTo(ctx, b, { x: t.x + 70, y: t.y, z: t.z + 8 }, { what: `beside ${ENEMY}` });
        assert.ok(await fights(60_000, b), `${ENEMY} never struck B`);
      })) {
        await v.beat([1904], 'the line away and back', async () => {
          await b.cmd(`sethp:${maxHp[b.name]}`);
          await b.eval('window.__noLine = true; 1');
          await b.cmd('netdrop');
          await b.waitFor('window.omw.state.state !== "Joined"', 20_000, "B's line is away");
          await ctx.sleep(700); // the blow in the air
          const was = await own(), at = Number(await b.eval('performance.now()'));
          await ctx.sleep(AWAY_MS);
          const now = await own();
          const line = { was: was.hp, now: now.hp, ran: Math.round((now.t - was.t) * 10) / 10, away: await b.eval('window.omw.state.state !== "Joined"') };
          ctx.log(`line away: ${JSON.stringify(line)}; sounds second by second ${perSecond(await starts(b), at).join(' ')}`);
          await b.eval('window.__noLine = false; 1');
          const said = judgeLine(line);
          if (said) { v.skip(1904, said); return; }
          await b.waitFor('window.omw.state.state === "Joined"', 120_000, 'B is back by itself');
          const back = Number(await b.eval('performance.now()'));
          await b.cmd(`sethp:${maxHp[b.name]}`);
          assert.ok(await fights(45_000, b), `${ENEMY} did not go on with the fight when the line was back`);
          await ctx.sleep(Math.max(0, 10_500 - (Number(await b.eval('performance.now()')) - back)));
          ctx.log(`line back: sounds second by second ${perSecond(await starts(b), back).join(' ')}`);
        });
      }
    } finally {
      clearInterval(clicks);
      if (rate !== 1) await throttle(b, 1).catch(() => {});
      await fullA?.();
    }
  });
}
