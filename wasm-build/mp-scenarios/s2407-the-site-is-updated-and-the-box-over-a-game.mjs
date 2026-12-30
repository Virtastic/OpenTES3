// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2407: TWO THINGS THE PAGE DOES BEHIND ITS BOX FOR A FATAL ERROR. One browser, the free demo (?nomw), no second player, no simulator, no game files.
//   352501 (OT3-3525)  the site is updated while the page is loading: its engine file is gone, "Could not download the game". Wanted: the page sees that the site has another version, loads itself again once, and the
//                      game starts, with nobody touching anything.
//   352601 (OT3-3526)  the graphics card is lost in a game that runs, and a request is under way. Wanted: the request behind the box is answered; before, the browser cut it.
// THIS SHOWS MORE THAN newgamewhileloading.test.ts, where window.stop(), fetch() and location.reload() are stand-ins: that a real browser lets the question for the new version out after window.stop(), that the
//   file which is gone brings that box, that the page comes back by itself and starts, and that window.stop() really cuts a request that is under way.
// WHAT IS FAKED. The site is a small server of this file before the harness's play server. It puts a version into index.html, as version-engine.sh does (the harness serves the page without one), and has the engine
//   files at e/<version>/. "The update": as the page asks for openmw.js the site changes to the other version, and the old address says 404. Both versions are the same engine under two names; the
//   minute in which nobody answers (502) is not played. 352601: the slow request is this file's own fetch(), held by that server; it stands for whatever the page had under way. NOT for the crash report
//   itself: that one is sent with keepalive, and a browser does not cut those. The card is taken by WEBGL_lose_context, as in s2077, so both parts ask for WebGL2 in the address.
//   Less than a release: streamfs.js and the demo package keep their addresses (a release moves streamfs.js into e/<version>/ too), index.html goes out uncompressed and without its etag, over plain HTTP/1.1, not a CDN.
// CONTROL on the page before the two mends (play/index.html of the Christmas tree; the engine image does not matter): both red. 352501: "the box stands and the page did not load again"; 352601: "the browser cut the request".
// NOT JUDGED: the page never asked for its engine under the version's address; it loaded again, but the game showed no picture under the faked address; no game was running before the loss, or no box came; the
//   page was loaded again before the request was answered, or before it said what came of it (it writes a save in that moment).
// READ THE VERDICT LINES: with both VERDICTs PASS and the run red for "uncaught JS exception(s)", it is the harness that counted what window.stop() threw on the page (not known whether it does), and no red of these two.
// Engine with TEST_HOOKS (the harness wants one). Parts by S2407_ONLY. About 3 minutes, a guess from s2077. Unrun at commit time. Pinned by server/test/s2407plan.test.ts.
import { createServer, request } from 'node:http';
import { Unjudged, playParts, until, wantedOf } from './_parts.mjs';

export const allowGpuErrors = 'the graphics card is taken away on purpose';
export const bootTimeoutMs = 300_000;
export const timeoutMs = 20 * 60_000;
export const CLAIMS = { 352501: 'a page whose site was updated while it loaded comes back by itself, and the game starts', 352601: 'a request under way when the box comes over a running game is answered' };
export const ORDER = [352501, 352601];
export const LIMIT_MS = { 352501: 10 * 60_000, 352601: 8 * 60_000 };
export const LOOKS = { 352501: [[], [], /$^/], 352601: [[], [], /$^/] };
export const OLD = '0123456789ab', NEW = 'ba9876543210';
export const LINE = 'var __ENGINE_VER = "__ENGINE_VERSION__";';
const GAME = '/index.html?nomw&skipintro=1&start=Village&renderer=webgl2', SLOW = '/s2407-slow';
const DREW = '!!(window.__omwBoot && window.__omwBoot.firstFrame !== undefined)', BOX = `(function(){var b=document.getElementById('omw-fatal');return b?b.textContent.slice(0,160):'';})()`;

/** index.html as a release serves it: with its version. */
export function stamped(html, ver) {
  if (html.split(LINE).length !== 2) throw new Unjudged(`index.html has not one line ${LINE}`);
  return html.replace(LINE, LINE.replace('__ENGINE_VERSION__', ver));
}
/** What the site does with an address: { page } index.html, { gone } a file of a version it does not serve any more, else { path } at the play server. */
export function route(url, ver) {
  const [path] = url.split('?'), e = /^\/e\/([0-9a-f]{12})(\/.*)$/.exec(path);
  if (path === '/index.html') return { page: true };
  return e ? e[1] === ver ? { path: e[2] } : { gone: true } : { path: url };
}
/** 352501, once the page has had its time: null = right. `docs`: the version of each page the browser loaded. */
export function judgeUpdate({ docs, box, asked }) {
  if (docs.length < 2) return `${box ? `the box stands ("${box}")` : 'there is no box'} and the page did not load again (it asked the site ${asked} times)`;
  if (docs[1] !== NEW) return `the page loaded again, and it is the old version (${docs.join(', ')})`;
  return docs.length > 2 ? `the page loaded ${docs.length - 1} times again, not once` : null;
}
/** 352601: null = right. `cut`: the browser closed the request before it had an answer; `page`: what the page's own fetch() said. */
export function judgeSlow({ cut, page }) {
  if (cut) return `the browser cut the request as the box came (the page: ${page || 'nothing'})`;
  return page === 'answered' ? null : `the request was answered and the page did not get it (${page || 'nothing'})`;
}

/** The site: `up` = the play server's origin. */
export async function site(up) {
  const s = { ver: OLD, docs: [], asked: 0, updated: false, slow: null, log: [] }, sockets = new Set();
  const srv = createServer((q, r) => {
    const to = route(q.url, s.ver), quiet = (e) => { s.log.push(`${q.url}: ${e.message}`); r.destroy(); };
    r.on('error', () => {});
    if (q.url === '/quiet') { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<!doctype html><title>s2407</title>'); return; }
    if (q.url === SLOW) {
      const it = s.slow = { cut: null, answer: () => { r.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }); r.end('here'); it.done = Date.now(); }, done: null };
      r.on('close', () => { if (!it.done) it.cut = Date.now(); });
      return;
    }
    if (s.ver === OLD && s.docs.length && /^\/e\/[0-9a-f]{12}\/openmw\.js$/.test(q.url)) { s.ver = NEW; s.updated = true; to.path = undefined; to.gone = true; } // the update, in this moment
    if (to.gone) { s.log.push(`${q.url}: 404`); r.writeHead(404, { 'content-type': 'text/plain', 'cache-control': 'no-store', 'cross-origin-resource-policy': 'cross-origin' }); r.end('gone'); return; }
    const headers = { ...q.headers, host: new URL(up).host };
    const page = to.page && q.method === 'GET';
    if (page) for (const h of ['accept-encoding', 'range', 'if-none-match', 'if-modified-since']) delete headers[h];
    const on = request(up + (to.path ?? q.url), { method: q.method, headers }, (a) => {
      a.on('error', quiet);
      if (!page) { r.writeHead(a.statusCode, a.headers); a.pipe(r); return; }
      const ver = s.ver, parts = [];
      if (q.headers['sec-fetch-dest'] === 'document') s.docs.push(ver); else s.asked++;
      a.on('data', (d) => parts.push(d));
      a.on('end', () => {
        const { 'content-length': _, 'transfer-encoding': __, etag: ___, ...h } = a.headers;
        try { r.writeHead(a.statusCode, h); r.end(a.statusCode === 200 ? stamped(Buffer.concat(parts).toString('utf8'), ver) : Buffer.concat(parts)); } catch (e) { quiet(e); }
      });
    });
    on.on('error', quiet);
    r.on('close', () => on.destroy());
    q.pipe(on);
  });
  srv.on('connection', (c) => { sockets.add(c); c.on('close', () => sockets.delete(c)); });
  await new Promise((ok, no) => { srv.on('error', no); srv.listen(0, '127.0.0.1', ok); });
  s.origin = `http://127.0.0.1:${srv.address().port}`;
  s.close = async () => { for (const c of sockets) c.destroy(); srv.close(); };
  return s;
}

/** A browser at a page of the site that does nothing. The game's page is opened afterwards, so that nothing is asked of a page while it is being replaced (s2135). */
async function start(ctx, P, name) {
  return await P.setup('the browser and the site', async () => {
    const first = await ctx.launchClient(name, '', { rawPath: '/import-save.html', noAuto: true, noJoin: true, anyRenderer: true });
    P.on(first);
    const s = await site(await first.eval('location.origin'));
    P.stops.push(() => s.close());
    await first.cdp('Page.navigate', { url: `${s.origin}/quiet` });
    await first.waitFor('document.title === "s2407" && document.readyState === "complete"', 20_000, 'the site answers');
    return { c: first, s };
  });
}
const settled = (c, what) => c.waitFor(DREW, 240_000, what);

async function updated(ctx, P) {
  const { c, s } = await start(ctx, P, 'update');
  await P.setup('the site is updated while the page loads', async () => {
    await c.cdp('Page.navigate', { url: s.origin + GAME });
    if (!await until(ctx, () => s.updated, 90_000)) throw new Unjudged(`the page never asked for its engine under e/${OLD}/ (${s.log.join('; ') || `${s.docs.length} pages`})`);
  });
  await until(ctx, () => s.docs.length > 1, 60_000);
  await ctx.sleep(4_000);
  if (s.docs.length > 1) {
    await P.setup('the page loaded again, and the game', () => settled(c, 'the first picture after the page loaded again'));
    await ctx.sleep(8_000); // it would load again by now, if it did not stop
  }
  const seen = { docs: [...s.docs], asked: s.asked, box: await c.eval(BOX) };
  ctx.log(`   ${JSON.stringify(seen)}; ${s.log.join('; ')}`);
  const wrong = judgeUpdate(seen) ?? (seen.box ? `the game started, and a box stands over it ("${seen.box}")` : null);
  if (wrong) throw new Error(wrong);
}

async function slow(ctx, P) {
  const { c, s } = await start(ctx, P, 'slow');
  s.ver = NEW; // nothing is updated here
  await P.setup('a game runs', async () => {
    await c.cdp('Page.navigate', { url: s.origin + GAME });
    if (!await until(ctx, () => s.docs.length === 1, 30_000)) throw new Unjudged('the page was not asked for');
    await ctx.sleep(4_000);
    await settled(c, 'the first picture');
    await c.waitFor('!!(window.Module && Module.__omwRunning)', 60_000, 'in the game');
    await ctx.sleep(5_000);
  });
  const seen = await P.setup('the card is lost while a request is under way', async () => {
    await c.eval(`(function(){window.__s2407='';fetch(${JSON.stringify(SLOW)}).then(function(r){return r.text();}).then(function(){window.__s2407='answered';},function(e){window.__s2407=String(e&&e.name||e);});return 1;})()`);
    if (!await until(ctx, () => s.slow, 10_000, 50)) throw new Unjudged('the request did not reach the site');
    await ctx.sleep(500);
    if (s.slow.cut) throw new Unjudged('the request was cut before anything happened');
    await c.eval("document.getElementById('canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext(); 1");
    await c.waitFor(`${BOX} !== ''`, 2_000, 'the box'); // the page loads itself again 2.5 s after it
    await ctx.sleep(300);
    if (s.docs.length > 1) throw new Unjudged('the page was loaded again before the request was answered');
    const cut = !!s.slow.cut;
    if (!cut) s.slow.answer();
    const page = await until(ctx, () => s.docs.length > 1 ? 'left' : c.eval('window.__s2407'), 2_000, 100); // as long as it is the same page; it is busy with its save
    if (!cut && (!page || page === 'left')) throw new Unjudged('the page was loaded again before it said what came of the request');
    return { cut, page: page === 'left' ? '' : page };
  });
  ctx.log(`   ${JSON.stringify(seen)}`);
  const wrong = judgeSlow(seen);
  if (wrong) throw new Error(wrong);
}

export const PARTS = { 352501: updated, 352601: slow };

export default (ctx) => playParts(ctx, { id: 's2407', PARTS, CLAIMS, LIMIT_MS, LOOKS }, wantedOf(process.env.S2407_ONLY, ORDER));
