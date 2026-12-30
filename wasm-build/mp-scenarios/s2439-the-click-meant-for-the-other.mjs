// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2439: THE CLICK THAT WAS MEANT FOR THE OTHER ONE, AND THE SIGN-IN THAT RAN OUT (findings 1710, OT3-2842; 1711, OT3-2859). Two faults of the page that so far were only tried on it without the game or without
// a browser. One verdict line each.
//   1711  Signed in, on the character screen, and the sign-in runs out (a tab left open overnight). WANTED: Play leads to the sign-in page, which is told why. And a new player who loads the username screen
//         again is asked for the username on the way back. Before the mend: "sign_in_first", and straight to the characters, nameless.
//   1710  A has the Players tab open and is about to click "mute" beside Y (the place is measured, the pointer goes there with the click) when B comes into the world, whose name comes before Y's. WANTED: the click mutes Y. B leaves again: Y's row has not moved, B's is
//         still there and says so, and the same place still takes Y ("block"). The keyboard focus stays on Y's button all the while. Before the mend: B was muted.
// RED (by reading; no such build has been played): 1711 on 8d1a97871^, 1710 on 25c47475f^ and 0cddca93d^. The mends are in the release (40fbfa0f6), so NO BUILD OF TODAY HAS TO BE RED.
// NOT JUDGED (a FAIL is only what the player would see): the tab cannot be brought to that point, B's row never comes, A's window was closed before a click, or Y's button was not under the pointer to begin with.
// SEAMS (logged): in 1711 a stand-in answers for the server, one account with one character, and its 401 is the sign-in that ran out. In 1710 the window is opened with O and everything is clicked with the mouse.
// No simulator, no retail data needed for 1711; 1710 plays in the harness's own village. About 5 minutes, a guess. Unrun at commit time. Pinned by server/test/s2439plan.test.ts.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { acctName } from './_phase.mjs';
import { verdicts } from './_verdicts.mjs';

class Shut extends Error {}

export const timeoutMs = 16 * 60_000;
export const retailWorld = false; // the pages boot the example village (scenario-content.mjs would take _phase.mjs for a retail boot)
export const windowSize = '1280,720'; // the whole panel and the list are on the screen
export const CLAIMS = {
  1710: 'a click in the Players list takes the person it was aimed at, whoever comes or goes',
  1711: 'a sign-in that ran out leads to the sign-in page, and the username is asked on every way in',
};
const STEP = 60_000, O = { key: 'o', code: 'KeyO', keyCode: 79 };

/** What the stand-in answers. `S`: { over: the sign-in has run out, nameless: no username yet }. */
export function answer(S, method, path, bearer) {
  const json = (code, x) => [code, 'application/json', JSON.stringify(x)];
  if (path === '/play') return [200, 'text/html', '<title>sign in</title>'];
  if (method === 'GET' && path === '/worlds') return json(200, { worlds: [] });
  if (path === '/auth/providers' || path === '/auth/signout') return json(200, {});
  if (S.over || bearer !== 'k1') return json(401, { error: 'sign_in_first' });
  return json(200, { '/worlds': { wsPath: '/w/vvardenfell' }, '/auth/ticket': { ticket: 'once' }, '/auth/profile': { username: S.nameless ? '' : 'Anna', hasEmail: true, needsProfile: S.nameless },
    '/auth/characters': { max: 8, characters: [{ id: 'c-1', name: 'Anna', level: 2, lastPlayedAt: 1 }] } }[path] ?? {});
}
/** Runs in the page: the rows of the Players tab: [{ name, note, mute: [x, y], block: [x, y] }], the middle of each button. */
export function rowsOf(d) {
  const mid = (b) => { if (!b) return null; const r = b.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; };
  return [...d.querySelectorAll('#omw-social .row')].map((r) => {
    const by = (t) => mid([...r.querySelectorAll('button')].find((b) => b.textContent.trim().toLowerCase() === t));
    return { name: ((r.querySelector('.nm') || {}).textContent || '').trim(), note: ((r.querySelector('.st') || {}).textContent || '').trim(), mute: by('mute'), block: by('block') };
  });
}
/** Runs in the page: whose button of the Players tab is under the point, "name|word", or ''. */
export function under(d, x, y) {
  const b = (d.elementFromPoint(x, y) || { closest: () => null }).closest('button'), r = b && b.closest('.row');
  return r ? `${((r.querySelector('.nm') || {}).textContent || '').trim()}|${b.textContent.trim().toLowerCase()}` : '';
}
/** `list`: the page's mirror of who is muted or blocked, as text. What is wrong when the click was aimed at `aim` and `other` had come, or null. */
export function wrongPerson(list, aim, other, word) {
  const has = (n) => String(list).toLowerCase().includes(n.toLowerCase());
  return has(other) ? `${other} was ${word}, and the click was aimed at ${aim}` : has(aim) ? null : `nobody was ${word}: the click aimed at ${aim} did nothing`;
}

/** 1711: the page's own ways in, against the stand-in. */
async function ranOut(ctx, v) {
  ctx.log('SEAM: a stand-in answers for the server: one account, one character');
  const [host, port] = String(process.env.OPENMW_MP_UPSTREAM || '127.0.0.1:8080').split(':'), S = { over: false, nameless: false };
  const gate = createServer((q, r) => { const [code, type, body] = answer(S, q.method, q.url.split('?')[0], String(q.headers.authorization || '').replace(/^Bearer /, '')); q.resume(); r.writeHead(code, { 'content-type': type }); r.end(q.method === 'HEAD' ? '' : body); });
  gate.on('upgrade', (q, sock) => sock.destroy());
  let c = null;
  const username = "(function(){ var e = document.getElementById('ob-username'); return !!e && e.getClientRects().length > 0; })()", tiles = "document.querySelectorAll('#cs-grid .cs-tile .nm').length > 0";
  const signIn = () => c.eval("window.__omwAllowLeave = true; location.href = '/join#mpticket=t1&mpaccount=anna&mplocker=k1'; 1");
  try {
    try {
      await new Promise((res, rej) => { gate.once('error', rej); gate.listen(Number(port), host, res); });
      c = await ctx.launchClient('over', '', { rawPath: '/play', anyRenderer: true, noAuto: true, noJoin: true });
      await signIn();
      await c.waitFor(`location.pathname === '/join' && ${tiles}`, 20_000, 'the characters');
    } catch (e) { v.skip(1711, `the character screen did not come up: ${String(e.message).split('\n')[0]}`); return; }
    await v.beat([1711], 'Play after the sign-in ran out', async () => {
      S.over = true;
      ctx.log('SEAM: from now on the stand-in answers 401: the sign-in has run out');
      await c.click('#cs-play');
      await c.waitFor("location.pathname === '/play'", 15_000, 'the sign-in page').catch(() => {});
      const at = await c.eval('location.pathname + location.hash'), said = await c.eval("(document.body && document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 300)");
      assert.equal(at, '/play#mperror=not_signed_in', `Play led to ${at}, which says "${said}"`);
    }, { ms: 60_000 });
    await v.beat([1711], 'the username screen, loaded again', async () => {
      Object.assign(S, { over: false, nameless: true });
      await signIn();
      await c.waitFor(username, 20_000, 'a new player is asked for the username');
      await c.eval('window.__s1711 = 1; window.__omwAllowLeave = true; location.reload(); 1');
      await c.waitFor('window.__s1711 === undefined && document.readyState === "complete"', STEP, 'the page is loaded again');
      await ctx.sleep(3_000);
      if (await c.eval("location.pathname === '/' && !!document.getElementById('chooser') && !document.getElementById('chooser').hidden")) await c.click('#card-online');
      await c.waitFor(`${username} || ${tiles}`, 20_000, 'the page goes on').catch(() => {});
      assert.ok(await c.eval(username), `after the reload the username is not asked (${await c.eval('location.pathname')}, characters shown: ${await c.eval(tiles)}): others would see a name nobody chose`);
    }, { ms: 120_000 });
  } finally { await c?.close(); gate.closeAllConnections?.(); gate.close(); }
}

/** 1710: three players, the list open while one comes and goes. */
async function theList(ctx, v) {
  const [Y, B] = ['row-y', 'row-b'].map((l) => acctName(ctx, l)), low = (s) => String(s).toLowerCase();
  let a = null, y = null, b = null;
  const rows = async () => JSON.parse(await a.eval(`JSON.stringify((${rowsOf})(document))`)), row = async (n) => (await rows()).find((r) => low(r.name) === low(n));
  const at = (p) => a.eval(`(${under})(document, ${p[0]}, ${p[1]})`), focus = () => a.eval("(function(){ var e = document.activeElement, r = e && e.closest('.row'); return r ? ((r.querySelector('.nm') || {}).textContent || '').trim() + '|' + e.textContent.trim().toLowerCase() : ''; })()");
  const seen = async (n, want, what) => { for (const end = Date.now() + STEP; ; await ctx.sleep(500)) { const r = await row(n); if (want(r)) return r; if (Date.now() > end) throw new Error(`${what} (${JSON.stringify(await rows())})`); } };
  let mute, block;
  try {
    try {
      [a, y] = await Promise.all([ctx.launchClient('row-a'), ctx.launchClient('row-y')]);
      await a.dismissTour(15_000).catch(() => {});
      await a.key(O);
      await a.waitFor("document.getElementById('omw-social').classList.contains('show')", STEP, 'O opens the window');
      await a.click('#omw-nav [data-t="players"]');
      ({ mute, block } = await seen(Y, (r) => r?.mute && r.block, `${Y} is not in the list`));
      await a.eval(`[...document.querySelectorAll('#omw-social .row')].find((r) => r.querySelector('.nm')?.textContent.trim().toLowerCase() === ${JSON.stringify(low(Y))}).querySelectorAll('button').forEach((x) => { if (x.textContent.trim().toLowerCase() === 'mute') x.focus(); }); 1`);
      for (const [p, w] of [[mute, 'mute'], [block, 'block']]) if (low(await at(p)) !== `${low(Y)}|${w}`) throw new Error(`"${w}" beside ${Y} cannot be clicked where it is: ${await at(p) || 'nothing'} lies there`);
      b = await ctx.launchClient('row-b');
      await seen(B, (r) => !!r, `${B} never came into the list`);
      await ctx.sleep(1_500); // past the half second in which a click after a change is not taken
    } catch (e) { v.skip(1710, String(e.message).split('\n')[0]); return; }
    ctx.log(`   the list with ${B}: ${JSON.stringify((await rows()).map((r) => [r.name, r.note, r.mute]))}; focus on "${await focus()}"`);
    let faults = 0, shut = '';
    const step = async (what, fn) => { try { await fn(); } catch (e) { if (e instanceof Shut) shut ||= `${what}: ${e.message}`; else { faults++; v.fail(1710, `${what}: ${String(e.message ?? e).split('\n')[0]}`); } } };
    /** A click into a window that is no longer there would read as "nobody was muted". */
    const click = async (p) => { if (!await a.eval("document.getElementById('omw-social').classList.contains('show')")) throw new Shut("A's window was closed before the click"); await a.clickAt(...p); };
    await step('somebody comes', async () => {
      const f = await focus();
      await click(mute);
      await a.waitFor('String(window.omw.state.muted||"[]").length > 4', 15_000, 'somebody is muted').catch(() => {});
      const wrong = wrongPerson(await a.eval('window.omw.state.muted||"[]"'), Y, B, 'muted');
      assert.equal(wrong, null, wrong);
      assert.equal(low(f), `${low(Y)}|mute`, `the keyboard focus went to "${f || 'nothing'}" as ${B} came`);
    });
    await step('and goes', async () => {
      await b.close();
      b = null;
      const gone = await seen(B, (r) => !r || /offline/i.test(r.note), `${B} left and the list never said so`);
      assert.ok(gone, `the row of ${B} is gone from the open list: whoever stood below moved up`);
      await ctx.sleep(1_500);
      await click(block);
      await a.waitFor('String(window.omw.state.blocked||"[]").length > 4', 15_000, 'somebody is blocked').catch(() => {});
      const wrong = wrongPerson(await a.eval('window.omw.state.blocked||"[]"'), Y, B, 'blocked');
      assert.equal(wrong, null, wrong);
    });
    if (shut) v.skip(1710, shut); else if (!faults) v.ok(1710, 'somebody comes and goes');
    const errs = a.luaErrors();
    if (errs.length) ctx.log(`   Lua errors on A's page: ${errs.join(' | ').slice(0, 600)}`);
  } finally { for (const c of [a, y, b]) await c?.close(); }
}

export default async function run(ctx) {
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => { await ranOut(ctx, v); await theList(ctx, v); });
}
