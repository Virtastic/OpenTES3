// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2147 (OT3-2375): THE WAYS A PLAYER WAS KEPT OUT, or thrown out, one after the other. Findings 407, 582, 584, 883, 1084,
// 1210, 1393, 1717, 1831 and 1832, one VERDICT line each (_verdicts.mjs). What the build before each fix shows:
//   1084  The server is away: "Morrowind Online" on the front page says so and the page stays; with the server back the
//         next press opens the sign-in page. Before: the proxy's bare 502 page.
//   883   The browser never answers for one stored file of the boot: the player is in within a minute or so all the
//         same. Before: the loading screen stood for three minutes.
//   407   The character is opened in a second browser at the moment the first one's link dies. The first finds out 12 s
//         later and dials again: it is told and stays out, the second plays on. Before: the second was thrown out.
//   584   The server is updated and takes the new version only. The open page fetches it by itself, once, and the player
//         is back in the world. Before: "Can't join multiplayer" and one button, back to the characters.
//   1210  Exit from the menu: the game is out of the tab's history and has handed back the game files it held. Before:
//         the browser kept the whole game, a gigabyte, beside the next one.
//   582   A new player skips the opening movie: the loading screen stays away. Before: it came back for 1.4 to 5.8 s, over
//         Jiub's first words.
//   1831  After Exit nothing of the chat is left in the tab. Before: the page wrote it again as it went, and the next
//         character read it, whispers and all.
//   1717  The server fails at the question whether this player gets its game files, and answers the second time: the player
//         goes on into the game with these files. Before: to the ownership check, "add your Morrowind files".
//   1832  "Back to sign-in" signs out: "Morrowind Online" leads to the sign-in again, and another account that signs in
//         finds its own characters and nothing of the first one's game in the tab. Before: the first one's characters.
//   1393  One of the engine's workers never comes up: its script fails as it is made. The page makes it again and the player is in, in
//         the same start. Before: the loading screen stood at 100% for ever.
// THE FAULTS: the first worker of a start gets a script that is gone (1393); a file the store's worker asks for is never answered (883); the "logged in elsewhere" frame, and all after
// it, never reaches the first page (407). Each says that it struck; one that did not is a FAIL ("nothing was tested").
// (1717, 1832: the browser's own pages, the character screen and the sign-in, against a stand-in server with two accounts;
// the game page is opened and not waited for.)
// SEAMS (logged): the harness's page server has no gateway behind it, which is the server away of 1084; "back" is a small
// answerer in this process. The update of 584 is the server's setting turned on, and off again once the page has reloaded
// itself: a harness page has no version, so the reload cannot bring a new one. No sim peer: nobody is met here.
// NOT HERE: 668 (the harness shapes each request by itself, so nothing competes for the line), 821, and 660 and 661: no
// scenario judges those two; s905 measures the way off the ship where they were seen.
// NEEDS retail data, TEST_HOOKS not used; engine, page and server with OT3-1805. Window 640x360. About 8 minutes, 6 starts.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { RETAIL } from './_phase.mjs';
import { verdicts } from './_verdicts.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 26 * 60_000;
export const CLAIMS = {
  407: 'a page replaced on a dead link stays out and leaves the newer one alone',
  582: 'the loading screen does not come back over the first words of a new game',
  584: 'an update brings the open page the new game and the player back into the world',
  883: 'one stored file the browser never answers for does not hold the start',
  1084: 'the front page says that the server is away, and lets the player in when it is back',
  1210: 'the game a player left is not kept beside the next one',
  1717: 'a server that fails at one question does not send an invited player to the ownership check',
  1831: 'after Exit the tab keeps nothing of the chat',
  1832: '"Back to sign-in" signs out, and the next account finds nothing of the last one',
  1393: 'an engine worker that never comes up is made again, and the player is in with the same start',
};
const STEP = 60_000, BOOT = { retail: true, joinTimeoutMs: 420_000, startCell: 'Seyda Neen, Census and Excise Warehouse' };
export const CAP_MS = 180_000, IN_TIME_MS = 150_000, SILENT_NTH = 10, HOLD_MS = 45_000, COVER_MS = 700;
const ESC = { key: 'Escape', code: 'Escape', keyCode: 27, text: '' };
const EXIT_BUTTON = [0.49, 0.68], CONFIRM_YES = [0.455, 0.54]; // s174: the menu's own widgets at 640x360

// ---------------------------------------------------------------- the judges: what was seen, in; an error, out
export const JUDGE = {
  1084({ away, back }) {
    assert.equal(away.path, '/', `with the server away the press led to ${away.path}`);
    assert.match(away.said, /reach the server/, `the card says "${away.said}"`);
    assert.equal(back, '/play', `with the server back the press led to ${back}`);
  },
  883({ silent, ms }) {
    assert.ok(silent, 'nothing was tested: every stored file was answered for');
    assert.ok(ms < IN_TIME_MS, `the start took ${Math.round(ms / 1000)} s with one stored file unanswered (the boot's own cap is ${CAP_MS / 1000} s)`);
  },
  407({ swallowed, dials, told, b }) {
    assert.ok(swallowed > 0, 'nothing was tested: the server never replaced the first page');
    assert.ok(dials > 1, 'nothing was tested: the first page never dialled again');
    assert.ok(!b.out, `the newer page was thrown out: ${b.out}`);
    assert.equal(b.now, b.was, `the newer page lost its session (player ${b.was}, now ${b.now})`);
    assert.match(told, /^Failed .*SUPERSEDED/, `the replaced page is not told so: "${told}"`);
  },
  584({ refused, reloads, joined, box }) {
    assert.ok(refused, 'nothing was tested: the server never refused the old version');
    assert.equal(reloads, 1, reloads ? `the page reloaded itself ${reloads} times` : `the page did not fetch the new game; it says "${box}"`);
    assert.ok(joined, `the player is not back in the world; the page says "${box}"`);
  },
  1210({ left, history, held, kept }) {
    assert.ok(left, 'nothing was tested: Exit never left the game');
    assert.ok(held > 0, 'nothing was tested: the game held no files');
    assert.ok(!history.some((u) => /\/index\.html/.test(u)), `the game is still in the tab's history: ${history.join(' , ')}`);
    assert.equal(kept, 0, `the page went with ${kept} of its ${held} pieces of game files`);
  },
  582({ skipped, watchedMs, covered }) {
    assert.ok(skipped, 'nothing was tested: the movie never ended');
    assert.ok(watchedMs > 8_000, `nothing was tested: only ${watchedMs} ms were watched after the movie`);
    const ms = covered.reduce((n, x) => n + x.ms, 0);
    assert.ok(ms <= COVER_MS, `the loading screen came back for ${ms} ms after the movie: ${[...new Set(covered.map((x) => x.said))].join(', ')}`);
  },
  1831({ left, had, kept }) {
    assert.ok(left && had, `nothing was tested: ${left ? 'the line never stood in the chat' : 'Exit never left the game'}`);
    assert.equal(kept, null, `the tab still holds the chat after Exit: ${String(kept).slice(0, 160)}`);
  },
  1717({ failed, path, frag }) {
    assert.equal(failed, 1, `nothing was tested: the question failed ${failed} times`);
    assert.match(path, /\/index\.html$/, `Play led to ${path}`);
    assert.match(frag, /(^|[#&])mwdata=1(&|$)/, 'the game page was opened for the ownership check, not with the files of the server');
  },
  1832({ first, out, press, second, left }) {
    assert.deepEqual(first, ['Anna'], `nothing was tested: the first account saw ${first.join(', ') || 'no characters'}`);
    assert.equal(out, '/play', `"Back to sign-in" led to ${out}`);
    assert.equal(press, '/play', `signed out, "Morrowind Online" led to ${press}`);
    assert.deepEqual(second, ['Berta'], `the second account saw ${second.join(', ') || 'no characters'}`);
    assert.deepEqual(left, [], `the first one's things are still in the tab: ${left.join(', ')}`);
  },
};

JUDGE[1393] = ({ failed, joined, starts, ms }) => {
  assert.ok(failed, 'nothing was tested: no worker of the engine failed');
  assert.ok(joined, `the player was not in after ${Math.round(ms / 1000)} s`);
  assert.equal(starts, 1, `the page had to start the game ${starts} times`);
};

// ---------------------------------------------------------------- in the page
/** Before every page of the tab: the first engine worker of its first start is given a script that is gone. `starts` counts the pages that made one. */
export const DEAD_WORKER = `(() => {
  const S = window.__s2147w = { made: 0, failed: false, starts: 0 }, W = window.Worker, K = 's2147.starts';
  window.Worker = function (url, o) {
    if (!o || o.name !== 'em-pthread') return new W(url, o);
    if (++S.made === 1) { S.starts = 1 + Number(sessionStorage.getItem(K) || 0); sessionStorage.setItem(K, String(S.starts)); }
    if (S.made > 1 || S.starts > 1) return new W(url, o);
    const gone = URL.createObjectURL(new Blob(['']));
    URL.revokeObjectURL(gone);
    const w = new W(gone, o);
    w.addEventListener('error', () => { S.failed = true; });
    return w;
  };
  window.Worker.prototype = W.prototype;
})();`;

/** Before every page of the tab. `silent`: the worker's nth new stored file is never answered for. `dies`: the link does, once. */
export const WATCH = ({ silent = false, dies = false } = {}) => `(() => {
  const S = window.__s2147 = { silent: '', swallowed: 0, dials: 0, movie: 0, covered: [], watchedMs: 0 };
  const nth = ${silent ? SILENT_NTH : 0};
  if (nth) {
    new BroadcastChannel('s2147').onmessage = (e) => { S.silent = e.data; };
    const mute = '(() => { let n = 0; const get = FileSystemDirectoryHandle.prototype.getFileHandle; FileSystemDirectoryHandle.prototype.getFileHandle = function (name) {'
      + ' if (/\\\\.map$/.test(name) && ++n === ' + nth + ') { new BroadcastChannel("s2147").postMessage(name); return new Promise(() => {}); } return get.apply(this, arguments); }; })();\\n';
    const B = window.Blob;
    window.Blob = class Blob extends B { constructor(p, o) { super(Array.isArray(p) && typeof p[0] === 'string' && p[0].includes('sfs-chunks-v1') ? [mute, ...p] : p, o); } };
  }
  // A link that dies as the server says "logged in from somewhere else": that frame and all after it are lost, the end of
  // the connection too, until the page itself gives it up.
  const W = window.WebSocket, dead = new WeakSet(), text = (d) => typeof d === 'string' ? d : d instanceof ArrayBuffer ? new TextDecoder().decode(d) : '';
  window.WebSocket = class WebSocket extends W {
    constructor(...a) {
      super(...a); S.dials++;
      this.addEventListener('message', (e) => { if (${dies} && !S.swallowed && /SUPERSEDED/.test(text(e.data))) { dead.add(this); S.swallowed++; } if (dead.has(this)) e.stopImmediatePropagation(); });
      for (const t of ['close', 'error']) this.addEventListener(t, (e) => { if (dead.has(this) && e.isTrusted) e.stopImmediatePropagation(); });
    }
    send(d) { if (!dead.has(this)) super.send(d); }
    close(...a) { super.close(...a); if (dead.has(this)) setTimeout(() => this.dispatchEvent(new CloseEvent('close', { code: 1006, wasClean: false })), 300); }
  };
  // The loading screen after the opening movie, five times a second for 15 s.
  setInterval(() => {
    const B = window.__omwBoot || {}, el = document.getElementById('loading');
    if (B.videoEnd === undefined || S.watchedMs >= 15000) return;
    const now = performance.now(), ms = S.at ? Math.round(now - S.at) : 0; S.at = now; S.watchedMs += ms;
    if (el && !el.classList.contains('hide') && getComputedStyle(el).display !== 'none') S.covered.push({ ms, said: (document.getElementById('ld-status') || {}).textContent || '' });
  }, 200);
  // Registered after the page's own: what is still held as the page goes.
  addEventListener('load', () => setTimeout(() => addEventListener('pagehide', () => { try { localStorage.setItem('s2147.kept', String(window.__streamfsStats.cached)); } catch (e) {} }), 0));
})();`;

/** Before the pages of 1717 and 1832: the question whether this player gets the game files (a HEAD) fails once on the character
 *  screen, as behind a proxy whose server is away, and is answered yes the next time. The harness's page server has no answer to it. */
export const NO_FILES_ONCE = `(() => { const get = window.fetch; window.fetch = function (u, o) {
  if (location.pathname === '/join' && String(u).startsWith('/mwdata-manifest.json') && o && o.method === 'HEAD') {
    const again = sessionStorage.getItem('s2147.failed'); sessionStorage.setItem('s2147.failed', '1');
    return Promise.resolve(new Response(null, { status: again ? 200 : 502 }));
  }
  return get.apply(this, arguments); }; })();`;
/** A gateway of two accounts, one character each: what the character screen asks. */
export const TWO_ACCOUNTS = (method, path, bearer) => {
  const who = { k1: 'Anna', k2: 'Berta' }[bearer];
  if (path === '/play') return [200, 'text/html', '<title>sign in</title>'];
  if (method === 'GET' && path === '/worlds') return [200, 'application/json', '{"worlds":[]}'];
  if (path === '/auth/providers' || path === '/auth/signout') return [200, 'application/json', '{}'];
  if (!who) return [401, 'application/json', '{"error":"no session"}'];
  return [200, 'application/json', JSON.stringify({ '/worlds': { wsPath: '/w/vvardenfell' }, '/auth/ticket': { ticket: 'once' }, '/auth/profile': { username: who, hasEmail: true, needsProfile: false },
    '/auth/characters': { max: 8, characters: [{ id: `c-${bearer}`, name: who, level: 2, lastPlayedAt: 1 }] } }[path] ?? {})];
};

/** 1717 and 1832: two accounts in one tab. No game server is asked, and the game page is not waited for. */
export async function twoAccounts(ctx, v) {
  ctx.log('SEAM: a stand-in answers for the server: two accounts, one character each');
  const [host, port] = String(process.env.OPENMW_MP_UPSTREAM || '127.0.0.1:8080').split(':');
  const gate = createServer((q, r) => { const [code, type, body] = TWO_ACCOUNTS(q.method, q.url.split('?')[0], String(q.headers.authorization || '').replace(/^Bearer /, '')); q.resume(); r.writeHead(code, { 'content-type': type }); r.end(q.method === 'HEAD' ? '' : body); });
  gate.on('upgrade', (q, sock) => sock.destroy());
  let c = null;
  try {
    await new Promise((res, rej) => { gate.once('error', rej); gate.listen(Number(port), host, res); });
    c = await ctx.launchClient('two', '', { rawPath: '/play', anyRenderer: true, noAuto: true, noJoin: true, newDocScript: NO_FILES_ONCE });
    const path = () => c.eval('location.pathname'), go = (to) => c.eval(`location.href = ${JSON.stringify(to)}; 1`);
    const names = async () => { await c.waitFor("location.pathname === '/join' && document.querySelectorAll('#cs-grid .cs-tile .nm').length > 0", 20_000, 'the characters').catch(() => {}); return JSON.parse(await c.eval("JSON.stringify([...document.querySelectorAll('#cs-grid .cs-tile .nm')].map((x) => x.textContent))")).filter((x) => x === 'Anna' || x === 'Berta'); };
    const signIn = (n, key) => go(`/join#mpticket=t${n}&mpaccount=account${n}&mplocker=${key}`);
    let first = [];
    await v.beat([1717], 'the server fails once', async () => {
      await signIn(1, 'k1');
      first = await names();
      await c.click('#cs-play');
      // The page takes the fragment out of the address once the engine starts: either place says how it was opened.
      await c.waitFor("/index\\.html/.test(location.pathname) && !!(window.__omwBootFrag || location.hash)", 45_000, 'the game page').catch(() => {});
      JUDGE[1717]({ failed: Number(await c.eval("sessionStorage.getItem('s2147.failed') || 0")), path: await path(), frag: String(await c.eval("window.__omwBootFrag || location.hash")) });
    }, { ms: 90_000 });
    await v.beat([1832], 'the next account', async () => {
      await c.eval('window.__omwAllowLeave = true; 1');
      await go('/join#characters');
      first = await names();
      await c.click('#cs-back');
      await c.waitFor("location.pathname === '/play'", 15_000, 'the sign-in page').catch(() => {});
      const out = await path();
      await go('/');
      await c.waitFor("location.pathname === '/' && !!document.getElementById('chooser') && !document.getElementById('chooser').hidden", STEP, 'the front page');
      await c.click('#card-online');
      await c.waitFor("location.pathname !== '/'", 15_000, 'the press leads on').catch(() => {});
      const press = await path();
      await signIn(2, 'k2');
      await c.waitFor("[...document.querySelectorAll('#cs-grid .nm')].some((x) => x.textContent === 'Berta')", 20_000, "the second account's characters").catch(() => {});
      const second = await names();
      const left = JSON.parse(await c.eval("JSON.stringify(Object.entries({ ...sessionStorage }).filter(([k, x]) => k.startsWith('opentes3') && /k1|account1|Anna/.test(x)).map(([k]) => k))"));
      JUDGE[1832]({ first, out, press, second, left });
    }, { ms: 150_000 });
  } finally { await c?.close(); gate.closeAllConnections?.(); gate.close(); }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const v = verdicts(ctx, CLAIMS), t0 = Date.now(), clock = (what) => ctx.log(`${what} (${Math.round((Date.now() - t0) / 1000)} s)`);
  const S = async (c) => JSON.parse(await c.eval('JSON.stringify(window.__s2147)'));
  const state = (c, k) => c.eval(`String((window.omw && window.omw.state && window.omw.state[${JSON.stringify(k)}]) || "")`);
  const box = (c) => c.eval("((document.querySelector('#mp-error-modal .omw-box') || document.getElementById('omw-fatal') || {}).textContent || '').trim()");
  const settled = (c) => c.waitFor('window.omw.state.state === "Joined" && Number(window.omw.state.playerId || 0) > 0 && window.__omwBoot.released !== undefined', 120_000, `${c.name} is in the world`);

  await v.play(async () => {
    // ---- 1084: the front page while the server is away
    await v.beat([1084], 'the front page', async () => {
      const c = await ctx.launchClient('door', '', { rawPath: '/', anyRenderer: true, noAuto: true, noJoin: true });
      let back = null;
      try {
        await c.waitFor("!document.getElementById('chooser').hidden", STEP, 'the chooser');
        assert.ok(await c.evalAsync("fetch('/worlds').then((r) => r.status >= 500, () => true)"), 'nothing was tested: something answers for the server already');
        await c.click('#card-online');
        await ctx.sleep(6_000);
        const away = { path: await c.eval('location.pathname'), said: await c.eval("(document.getElementById('online-st') || {}).textContent || ''") };
        ctx.log('SEAM: the server is back: a stand-in answers /worlds and /play');
        const [host, port] = String(process.env.OPENMW_MP_UPSTREAM || '127.0.0.1:8080').split(':');
        back = createServer((q, r) => { r.writeHead(200, { 'content-type': q.url === '/play' ? 'text/html' : 'application/json' }); r.end(q.url === '/play' ? '<title>sign in</title>' : '{"worlds":[]}'); });
        await new Promise((res, rej) => { back.once('error', rej); back.listen(Number(port), host, res); });
        if (away.path === '/') { await c.click('#card-online'); await c.waitFor("location.pathname !== '/'", 15_000, 'the press leads on').catch(() => {}); }
        JUDGE[1084]({ away, back: await c.eval('location.pathname') });
      } finally { back?.closeAllConnections?.(); back?.close(); await c.close(); }
    }, { ms: 120_000 });
    clock('the front page is done');

    // ---- 883: a start with one stored file that is never answered for
    let a = null;
    await v.beat([883], 'the first start', async () => {
      const at = Date.now();
      a = await ctx.launchClient('mover', '', { ...BOOT, newDocScript: WATCH({ silent: true, dies: true }) });
      const ms = Date.now() - at;
      const s = await S(a);
      ctx.log(`in after ${ms} ms; unanswered: ${s.silent || 'none'}; ${await a.eval('JSON.stringify(window.__omwBoot)')}`);
      JUDGE[883]({ silent: s.silent, ms });
    });
    if (!a) a = await v.need('a plain start', () => ctx.launchClient('mover', '', { ...BOOT, newDocScript: WATCH({ dies: true }) }));
    await v.need('A is in', () => settled(a));

    // ---- 407: the same character in a second browser
    const second = async () => { const c = await ctx.launchClient('mover', '', { ...BOOT, newDocScript: WATCH() }); await settled(c); return c; };
    let b = null;
    await v.beat([407], 'two pages, one character', async () => {
      b = await second();
      const was = await state(b, 'playerId');
      let out = '';
      for (const by = Date.now() + HOLD_MS; Date.now() < by && !out; await ctx.sleep(1_000)) {
        const [s, e] = [await state(b, 'state'), await state(b, 'lastError')];
        if (s !== 'Joined') out = `${s} ${e}`.trim();
      }
      const s = await S(a);
      ctx.log(`the first page: ${JSON.stringify({ swallowed: s.swallowed, dials: s.dials })}; the server refused ${(ctx.serverLogTail(400_000).match(/conn\.resume_superseded/g) || []).length} resume(s)`);
      JUDGE[407]({ swallowed: s.swallowed, dials: s.dials, told: `${await state(a, 'state')} ${await state(a, 'lastError')}`, b: { out, was, now: await state(b, 'playerId') } });
    });
    await a.close();
    if (!b) b = await v.need('the second browser', second);
    clock('two pages are done');
    if (await state(b, 'state') !== 'Joined') await v.need('B again, for the rest', async () => { await b.reload(); await settled(b); });

    // ---- 584: an update under an open page
    const conf = join(ctx.serverDataDir, 'config.toml'), plain = readFileSync(conf, 'utf8');
    await v.beat([584], 'the update', async () => {
      assert.ok(!/^\[engine\]/m.test(plain), 'the run sets [engine] itself: this step cannot');
      const refusals = () => (ctx.serverLogTail(400_000).match(/BAD_ENGINE/g) || []).length;
      const before = refusals();
      ctx.log('SEAM: the server takes another version only, and restarts');
      writeFileSync(conf, `${plain}\n[engine]\nenforce = "refuse"\npin = "0123456789ab"\n`);
      await b.eval('window.__s2147old = 1; 1');
      let reloads = 0, joined = false;
      try {
        await ctx.serverRestart();
        await b.waitFor('!window.__s2147old && !!window.__s2147', 90_000, 'the page reloads itself').then(() => { reloads = 1; }, () => {});
      } finally { writeFileSync(conf, plain); }
      const refused = refusals() > before, said = reloads ? '' : await box(b);
      ctx.log('SEAM: the version that page brought is the one the server takes');
      await b.eval('window.__s2147old = 1; 1').catch(() => {});
      await ctx.serverRestart();
      if (reloads) {
        joined = await settled(b).then(() => true, () => false);
        if (!await b.eval('window.__s2147old === 1')) reloads++;
      }
      JUDGE[584]({ refused, reloads, joined, box: said || await box(b) });
    });
    if (await state(b, 'state').catch(() => '') !== 'Joined') await v.need('B again, after the update', async () => { await b.reload(); await settled(b); });
    clock('the update is done');

    // ---- 1210: Exit (and 1831: a line stands in the chat before it)
    const LINE = `for one pair of eyes ${randomBytes(3).toString('hex')}`;
    const had = await (async () => { await b.cmd(`chat:${LINE}`); await b.waitFor(`(document.getElementById('omw-feed') || {}).textContent.includes(${JSON.stringify(LINE)})`, 15_000, 'the line in the chat'); return true; })().catch(() => false);
    await v.beat([1210], 'Exit from the menu', async () => {
      await b.dismissTour(4_000).catch(() => {});
      await b.eval("localStorage.removeItem('s2147.kept'); document.getElementById('canvas').focus(); 1");
      const held = Number(await b.eval('window.__streamfsStats.cached'));
      for (let i = 0; i < 4 && await state(b, 'uiMode') !== 'MainMenu'; i++) { await b.key(ESC); await ctx.sleep(2_500); }
      await ctx.sleep(1_500);
      // 65b8c54f, 12-23: Escape opened the menu and nothing left the game, and no picture said why.
      const shot = (n) => b.screenshot(`/repo/wasm-build/harness-out/s2147-exit-${n}.png`).catch(() => {});
      ctx.log(`the menu: uiMode ${await state(b, 'uiMode').catch(() => '?')}`);
      await shot('menu');
      ctx.log(`Exit at ${JSON.stringify(await b.clickCanvas(...EXIT_BUTTON))}`);
      await ctx.sleep(1_500);
      await shot('asked');
      const gone = () => b.eval("!/index\\.html/.test(location.pathname)").catch(() => false);
      for (let i = 0; i < 4 && !await gone(); i++) { await b.clickCanvas(...CONFIRM_YES).catch(() => {}); await ctx.sleep(4_000); }
      await b.waitFor("!/index\\.html/.test(location.pathname) && document.readyState === 'complete'", 30_000, 'the character screen').catch(() => {});
      if (!await gone()) await shot('stayed');
      const h = await b.cdp('Page.getNavigationHistory'), kept = await b.eval("localStorage.getItem('s2147.kept')");
      JUDGE[1210]({ left: await gone(), history: h.entries.map((e) => e.url), held, kept: kept === null ? held : Number(kept) });
    }, { ms: 120_000 });
    await v.beat([1831], 'the tab after Exit', async () => JUDGE[1831]({ left: await b.eval("!/index\\.html/.test(location.pathname)"), had, kept: await b.eval("sessionStorage.getItem('opentes3:chatlog')") }), { ms: 20_000 });
    await b.close();
    clock('Exit is done');

    // ---- 582: a new player skips the movie
    await v.beat([582], 'the movie skipped', async () => {
      const n = await ctx.launchClient('newcomer', '', { retail: true, newGame: true, intro: true, joinTimeoutMs: 300_000, charId: `c${randomBytes(12).toString('hex')}`,
        newDocScript: WATCH(), expectStuckLoading: true, waitExpr: 'window.__omwBoot && window.__omwBoot.videoStart !== undefined', waitWhat: 'the opening movie' });
      try {
        await n.eval("document.getElementById('canvas').focus(); 1");
        for (const by = Date.now() + 40_000; Date.now() < by && !await n.eval('window.__omwBoot.videoEnd !== undefined');) { await n.key(ESC); await ctx.sleep(1_000); }
        await ctx.sleep(16_000);
        const s = await S(n);
        ctx.log(`after the movie: ${JSON.stringify({ watched: s.watchedMs, covered: s.covered.slice(0, 5) })}; ${await n.eval('JSON.stringify(window.__omwBoot)')}`);
        JUDGE[582]({ skipped: await n.eval('window.__omwBoot.videoEnd !== undefined'), watchedMs: s.watchedMs, covered: s.covered });
      } finally { await n.close(); }
    });
    clock('the movie is done');

    // ---- 1393: a worker of the engine that never comes up
    await v.beat([1393], 'the dead worker', async () => {
      const at = Date.now();
      let c = null, why = '';
      try { c = await ctx.launchClient('mover', '', { ...BOOT, joinTimeoutMs: 240_000, newDocScript: DEAD_WORKER }); } catch (e) { why = String(e?.message ?? e).split('\n')[0]; }
      const ms = Date.now() - at;
      if (!c) throw new Error(`the player was not in after ${Math.round(ms / 1000)} s with one worker dead: ${why}`);
      try {
        const w = JSON.parse(await c.eval('JSON.stringify(window.__s2147w)'));
        ctx.log(`in after ${ms} ms with one worker dead: ${JSON.stringify(w)}`);
        JUDGE[1393]({ failed: w.failed, joined: await state(c, 'state') === 'Joined', starts: w.starts, ms });
      } finally { await c.close(); }
    });
    clock('the dead worker is done');

    await twoAccounts(ctx, v); // 1717 and 1832
  });
}
