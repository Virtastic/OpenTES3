// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s241: A NEW PLAYER GETS FROM "SIGN IN" TO STANDING BESIDE A FRIEND (OT3-427; player-journey #2,
// S1). Every other scenario boots with ?mpauto=1&start=, a password auto-login, a hand-minted
// locker session and the QA autochargen; s170 proves the operator's first evening with password
// accounts and skips chargen. This is the PLAYER's first evening, every step the real one:
//
//   SSO      -> the launcher's "Continue with Discord" round trip (/auth/discord/start -> the
//               provider -> /auth/discord/callback -> launcher.html#mpticket=...), against a
//               stub Discord this scenario runs on 127.0.0.1:18791 ([auth.discord] issuer moves
//               the whole API, the server suite's own mock does the same). Two identities.
//   HANDLE   -> the onboarding sheet (#ob-bd): the public handle, typed.
//   ESM      -> the in-game locker wizard (#lkwiz): the three ownership boxes ticked, the folder
//               picked, three ESMs uploaded and verified by hash. The files are TEST-SIZED (a few
//               bytes each, made here) and their sha256s are this server's [locker] esmHashes;
//               the folder pick is window.showDirectoryPicker answered with a real folder of the
//               browser's private storage (the dialog itself a headless Chrome cannot click).
//   CHARGEN  -> the real character windows (s183's clicks): name typed, race, class, birthsign,
//               then out of the ship's hatch (s405's way) and chargenstate -1 as the census
//               office's exit does.
//   FRIEND   -> a friend request by handle, accepted; the friend goes through a door into a
//               house; an invite, accepted; the newcomer lands in that room, within 600 u of the
//               friend. (Until 2026-12-22 both stood on the prison ship from start to end: an
//               invite is refused there, summonBlocked, and two people on the spot every new
//               game starts at are 0 u apart. "Landed beside the friend" passed without a landing.)
//
// THE LAUNCHER IS TOLD THE SERVER DOES NOT HOST THE DATA. On this harness the play server answers
// /mwdata-manifest.json itself (play/ carries the retail manifest), so the launcher would boot
// #mwdata=1 and skip the locker gate a real newcomer meets. The launcher's HEAD probe is answered
// 404 here; index.html then runs the ownership upload and reboots onto mwdata=1 by itself.
//
// s243 (OT3-1011) imports its stub Discord, gateway boot and sign-up from here (the exports).
//
// STANDALONE: like s170 it brings its own gateway (the image's entrypoint) and needs
// the play server proxied at it: run it through ci/jenkins/run-fresh-install.sh with
// FRESH_SCENARIO=s241 (same port, 18700, and OPENMW_MP_UPSTREAM). Written without a run.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { adminApi, withRunConfig } from './_gateway.mjs';
import { cellOf, leaveShip } from './_dayone.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const GW_PORT = 18700; // run-fresh-install.sh's port: the play server is proxied at it
const IDP_PORT = 18791;
export const PLAY = 'http://127.0.0.1:8910';
const STEP = 30_000;
export const standalone = true;
export const timeoutMs = 50 * 60_000;
export const windowSize = '1280,720'; // the chargen race window alone is 640x433 (s183)
export const OWNER = { name: 'owner@example.com', password: 'a-long-enough-passphrase' };
const ESC = { key: 'Escape', code: 'Escape', keyCode: 27, text: '' };
const ENTER = { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' };

// TEST-SIZED ESMs: the bytes the fake folder hands the wizard, and the hashes this server accepts.
const ESM_NAMES = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'];
const esmText = (name) => `TES3 s241 test-sized ${name} (OT3-427)`;
const esmSha = (name) => createHash('sha256').update(Buffer.from(esmText(name), 'utf8')).digest('hex');

// Runs at the top of every document the tab loads.
const NEW_DOC_SCRIPT = `(function(){
  var ESM = ${JSON.stringify(Object.fromEntries(ESM_NAMES.map((n) => [n, esmText(n)])))};
  if (/launcher\\.html$/.test(location.pathname)) {
    // The launcher's "does this server hand out the game?" probe: no (see the header).
    var f = window.fetch;
    window.fetch = function(u, o){
      if (String(u).indexOf('/mwdata-manifest.json') !== -1 && o && o.method === 'HEAD')
        return Promise.resolve(new Response('', { status: 404 }));
      return f.apply(this, arguments);
    };
  }
  if (/index\\.html$/.test(location.pathname)) {
    // A new game without the opening movie (s183's boot); chargen itself is NOT skipped.
    if (/[#&]mpnew=1/.test(location.hash || '') && !/[?&]novid/.test(location.search)) {
      location.replace(location.pathname + '?novid&skipintro=1' + location.hash);
      return;
    }
    // Firefox has no folder handles: there the page opens its own folder input (#lkwiz-dir) and gets a list of every file with
    // its path. That way is played there: the input's dialog is answered with such a list, with a file nobody asked for in it.
    if (!window.showDirectoryPicker) {
      var click = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function(){
        if (this.id !== 'lkwiz-dir') return click.apply(this, arguments);
        var list = Object.keys(ESM).concat('readme.txt').map(function(k){
          var f = new File([new TextEncoder().encode(ESM[k] || 'not asked for')], k);
          Object.defineProperty(f, 'webkitRelativePath', { value: 'Data Files/' + k }); return f; });
        Object.defineProperty(this, 'files', { configurable: true, value: list });
        this.dispatchEvent(new Event('change'));
      };
      return;
    }
    // The folder pick: a Data Files folder holding the three test-sized ESMs and nothing else.
    // A real folder of the browser's own (its private storage), so that the page's search runs on real handles: it lists the
    // folder since finding 2158, and a made-up one with an empty list hid from it (gate round of 2026-12-24, 18:21).
    window.showDirectoryPicker = async function(){
      var mine = await (await navigator.storage.getDirectory()).getDirectoryHandle('s241', { create: true });
      var data = await mine.getDirectoryHandle('Data Files', { create: true });
      for (var k of Object.keys(ESM)) {
        var w = await (await data.getFileHandle(k, { create: true })).createWritable();
        await w.write(new TextEncoder().encode(ESM[k])); await w.close();
      }
      return data;
    };
  }
})();`;

// ---------------------------------------------------------------- the stub Discord
/** Discord's three endpoints, as oidc.ts calls them under a configured issuer. Each /authorize
 *  hands out a code for the NEXT queued identity: sign-ins here are sequential. */
export function startIdp(ctx) {
  const queue = [];
  const codes = new Map(), tokens = new Map();
  const srv = createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${IDP_PORT}`);
    if (req.method === 'GET' && url.pathname === '/oauth2/authorize') {
      const who = queue.shift();
      if (!who) { res.writeHead(302, { location: `${url.searchParams.get('redirect_uri')}?error=access_denied&state=${encodeURIComponent(url.searchParams.get('state') ?? '')}` }); return res.end(); }
      const code = randomBytes(12).toString('hex');
      codes.set(code, { who, redirect: url.searchParams.get('redirect_uri') });
      ctx.log(`[idp] authorize ${who.username} -> ${url.searchParams.get('redirect_uri')}`);
      res.writeHead(302, { location: `${url.searchParams.get('redirect_uri')}?code=${code}&state=${encodeURIComponent(url.searchParams.get('state') ?? '')}` });
      return res.end();
    }
    if (req.method === 'POST' && url.pathname === '/api/oauth2/token') {
      let body = ''; for await (const ch of req) body += ch;
      const form = new URLSearchParams(body);
      const c = codes.get(form.get('code') ?? '');
      codes.delete(form.get('code') ?? '');
      if (!c || c.redirect !== form.get('redirect_uri') || !form.get('code_verifier')) { res.writeHead(400, { 'content-type': 'application/json' }); return res.end('{"error":"invalid_grant"}'); }
      const token = randomBytes(12).toString('hex');
      tokens.set(token, c.who);
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ access_token: token, token_type: 'Bearer', expires_in: 600, scope: 'identify email' }));
    }
    if (req.method === 'GET' && url.pathname === '/api/users/@me') {
      const who = tokens.get(String(req.headers.authorization ?? '').replace(/^Bearer /, ''));
      if (!who) { res.writeHead(401); return res.end(); }
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ id: who.id, username: who.username, global_name: who.username, email: `${who.username}@example.com`, verified: true }));
    }
    res.writeHead(404); res.end();
  });
  srv.listen(IDP_PORT, '127.0.0.1');
  return { next: (who) => queue.push(who), close: () => srv.close() };
}

// ---------------------------------------------------------------- the server
export async function waitHttp(url, timeoutMs) {
  const by = Date.now() + timeoutMs;
  while (Date.now() < by) {
    try { if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) return true; } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}
/** The image's own entrypoint on this tree's dist/, as s170 boots it. */
export function bootGateway(ctx, dataDir) {
  const gw = spawn('sh', [join(ROOT, 'server', 'docker-entrypoint.sh')], {
    cwd: join(ROOT, 'server'),
    // OT3-684: the run's phase tables, so the gateway's world runs module 18 as production does.
    env: { ...process.env, ...(ctx.phaseTablesEnv ?? {}), OMW_DATA: dataDir,
      OMW_PORT: String(GW_PORT), OMW_BASE_PORT: String(GW_PORT + 2000), OMW_ALLOW_TEST_BUILDS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  ctx.watchChild('gateway', gw);
  return gw;
}

// ---------------------------------------------------------------- the player's steps
export const shown = (id) => `(function(){ var e = document.getElementById('${id}'); return !!e && e.classList.contains('show'); })()`;
export const onGamePage = "/index\\.html$/.test(location.pathname)";
const poseOf = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"{}"'));
const modeOf = async (c) => String(await c.eval('window.omw.state.uiMode||"none"'));

/** SSO through the stub, then the handle. Leaves the tab on its way into the game. */
export async function signUp(ctx, idp, label, who, handle) {
  idp.next(who);
  const c = await ctx.launchClient(label, '', {
    // ?return=: in production the sign-in comes back to "/", which Caddy serves as the
    // launcher; this harness's play server serves index.html at "/", so name the launcher.
    url: `${PLAY}/auth/discord/start?return=${encodeURIComponent(`${PLAY}/launcher.html`)}`, newDocScript: NEW_DOC_SCRIPT, joinTimeoutMs: 120_000,
    waitExpr: `/launcher\\.html$/.test(location.pathname) && document.readyState === 'complete'`,
    waitWhat: 'the SSO round trip came back to the launcher',
  });
  await c.waitFor(`${shown('ob-bd')} || ${shown('cs-bd')} || ${onGamePage}`, 60_000, `${label}: the launcher took the SSO ticket`);
  assert.ok(await c.eval(`(function(){ try { return ${shown('ob-bd')}; } catch (e) { return false; } })()`), `${label}: a new account must be asked for a handle`);
  await c.eval(`document.getElementById('ob-username').value = ${JSON.stringify(handle)};`
    + `if (document.getElementById('ob-email-wrap').style.display !== 'none') document.getElementById('ob-email').value = ${JSON.stringify(handle + '@example.com')}; 'filled';`);
  await c.click('#ob-continue');
  await c.waitFor(`${shown('cs-bd')} || ${onGamePage}`, 60_000, `${label}: the handle was accepted`);
  ctx.log(`${label}: signed in with Discord (${who.username}), took the handle ${handle}`);
  return c;
}

/** The locker wizard: three boxes, the folder, the upload; then the reboot onto mwdata=1. */
async function uploadEsms(ctx, c) {
  await c.waitFor(onGamePage, 120_000, `${c.name}: the launcher handed off to the game page`);
  await c.waitFor(shown('lkwiz'), 120_000, `${c.name}: the locker wizard asks for the Morrowind files (a new account owns nothing yet)`);
  for (const id of ['eula-own', 'eula-legal', 'eula-understand']) await c.click(`#${id}`);
  await c.waitFor("!document.getElementById('lkwiz-pick').disabled", 10_000, `${c.name}: the three ownership boxes unlock the folder pick`);
  const way = await c.eval("window.showDirectoryPicker ? 'a real folder' : 'the list of the folder input'");
  await c.click('#lkwiz-pick');
  const note = "String((document.getElementById('lkwiz-note')||{}).textContent||'')";
  await c.waitFor(`/mwdata=1/.test(location.hash + ' ' + (window.__omwBootFrag || '')) || ${note}.length > 0 && /err/.test(document.getElementById('lkwiz-note').className)`, 120_000, `${c.name}: the upload finished or failed`);
  const err = await c.eval(`(/err/.test((document.getElementById('lkwiz-note')||{}).className||'') ? ${note} : '')`).catch(() => '');
  assert.equal(err, '', `${c.name}: the locker refused the test-sized ESMs: ${err}`);
  await c.waitFor(`/mwdata=1/.test(location.hash + ' ' + (window.__omwBootFrag || ''))`, 120_000, `${c.name}: ownership verified, the game reboots onto the server's copy`);
  // The folder goes again; everything else in that storage is the game's. The page may still be on its way to the reboot.
  let gone = '';
  for (let i = 0; i < 15 && gone !== 'gone'; i++) {
    if (i) await ctx.sleep(1_000);
    gone = await c.evalAsync("(async function(){ try { var r = await navigator.storage.getDirectory(); await r.removeEntry('s241', { recursive: true }).catch(function(e){ if (e.name !== 'NotFoundError') throw e; }); return 'gone'; } catch (e) { return String(e && e.message || e); } })()").catch((e) => String(e?.message ?? e));
  }
  ctx.log(`${c.name}: three ESMs picked from ${way}, uploaded and verified (the folder afterwards: ${gone})`);
}

// s183's helpers: a point inside a centred MyGUI window; open a chargen window by its UI mode;
// click the first row of a list, then OK.
const at = (c, winW, winH, x, y) => c.eval(`(function(){ var cv = document.getElementById('canvas'),
  r = cv.getBoundingClientRect(), sx = r.width / cv.width, sy = r.height / cv.height;
  var L = Math.floor((cv.width - ${winW}) / 2), T = Math.floor((cv.height - ${winH}) / 2);
  return { x: r.left + (L + ${x}) * sx, y: r.top + (T + ${y}) * sy }; })()`);
async function openMode(ctx, c, mode) {
  for (let i = 0; i < 3 && (await modeOf(c)) !== mode; i++) {
    await c.cmd(`ui:${mode}`);
    await c.waitFor(`window.omw.state.uiMode === ${JSON.stringify(mode)}`, 10_000, `${mode} opened`).catch(() => {});
  }
  assert.equal(await modeOf(c), mode, `the ${mode} window never opened`);
  await ctx.sleep(800);
}
async function pickAndOk(ctx, c, mode, win, row, okFixed) {
  await openMode(ctx, c, mode);
  const r = await at(c, win.w, win.h, row.x, row.y);
  await c.clickAt(r.x, r.y);
  await ctx.sleep(600);
  const tries = okFixed ? [okFixed, { x: okFixed.x, y: okFixed.y + 6 }, { x: okFixed.x - 8, y: okFixed.y }]
    : [14, 22, 30, 38].flatMap((dx) => [12, 18, 24].map((dy) => ({ x: win.w - dx, y: win.h - dy })));
  for (const p of tries) {
    const q = await at(c, win.w, win.h, p.x, p.y);
    await c.clickAt(q.x, q.y);
    await ctx.sleep(1000);
    if ((await modeOf(c)) !== mode) return;
  }
  throw new Error(`no click on ${mode}'s OK button closed it`);
}
async function realChargen(ctx, c, name) {
  await c.waitFor('window.omw.state.state === "Joined"', 420_000, `${c.name}: Joined`);
  await c.waitFor("(function(){var el=document.getElementById('loading');return !el || el.classList.contains('hide') || el.style.display === 'none';})()", 120_000, `${c.name}: the loading screen cleared`);
  await c.dismissTour(15_000);
  assert.notEqual(await c.eval('window.omw.state.chargenDone'), '1', `${c.name}: a new character must start IN character creation`);
  for (let i = 0; i < 4 && (await modeOf(c)) !== 'none'; i++) {
    await c.eval(`document.getElementById('canvas').focus()`);
    await c.key(ESC);
    await ctx.sleep(1000);
  }
  await openMode(ctx, c, 'ChargenName');
  for (const ch of name) await c.key({ key: ch, code: `Key${ch.toUpperCase()}`, keyCode: ch.toUpperCase().charCodeAt(0), text: ch });
  await c.key(ENTER);
  await c.waitFor(`window.omw.state.uiMode !== 'ChargenName'`, 10_000, 'the name was accepted').catch(async () => {
    const q = await at(c, 320, 97, 285, 71); await c.clickAt(q.x, q.y);
  });
  await pickAndOk(ctx, c, 'ChargenRace', { w: 640, h: 433 }, { x: 344, y: 49 }, { x: 557, y: 412 });
  await pickAndOk(ctx, c, 'ChargenClassPick', { w: 491, h: 316 }, { x: 100, y: 17 });
  await pickAndOk(ctx, c, 'ChargenBirth', { w: 527, h: 378 }, { x: 120, y: 17 });
  await c.eval("window.omw.state.whoami = ''; 'cleared'");
  await c.cmd('whoami');
  await c.waitFor('String(window.omw.state.whoami||"").startsWith("{")', 10_000, `${c.name}: whoami answered`);
  const made = JSON.parse(String(await c.eval('window.omw.state.whoami||"{}"')) || '{}');
  assert.equal(made.name, name, `${c.name}: the typed name is the character's`);
  assert.ok(made.race && made.class && made.sign, `${c.name}: race, class and birthsign are all set: ${JSON.stringify(made)}`);
  const out = await leaveShip(ctx, c); // nobody may be invited to or from the prison ship
  await c.cmd('gvar:chargenstate:-1'); // the census office's exit script
  await c.waitFor('window.omw.state.chargenDone === "1"', STEP, `${c.name}: chargen is over`);
  ctx.log(`${c.name}: made ${JSON.stringify(made)}, ashore in ${out}`);
}

export default async function run(ctx) {
  const mwdata = join(ROOT, 'play', 'mwdata');
  if (!process.env.OMW_SIM_PEER_BIN || !existsSync(process.env.OMW_SIM_PEER_BIN)) { ctx.log('SKIP: no sim peer binary (OMW_SIM_PEER_BIN)'); return; }
  if (!existsSync(join(mwdata, 'Morrowind.esm'))) { ctx.log('SKIP: no retail data under play/mwdata'); return; }
  if (process.env.OPENMW_MP_UPSTREAM !== `127.0.0.1:${GW_PORT}`) {
    ctx.log(`SKIP: OPENMW_MP_UPSTREAM must point the play server at this scenario's gateway (127.0.0.1:${GW_PORT}); run it through ci/jenkins/run-fresh-install.sh with FRESH_SCENARIO=s241`);
    return;
  }
  const dataDir = process.env.OMW_FRESH_DATA || mkdtempSync(join(tmpdir(), 'omw-s241-'));
  if (process.env.HARNESS_ATTEMPT === '2' && process.env.OMW_FRESH_DATA) {
    for (const f of readdirSync(dataDir)) rmSync(join(dataDir, f), { recursive: true, force: true });
  }
  ctx.syncPeerScripts();
  const gwBase = `http://127.0.0.1:${GW_PORT}`;
  const tag = String(ctx.runId).replace(/[^a-z0-9]/gi, '').slice(-6);
  const idp = startIdp(ctx);
  try {
    // --- the server: the operator's game files in place (s170 proves the upload), the stub
    // Discord, the test-sized ESM hashes; then the wizard and its restart, as s170 runs them.
    symlinkSync(mwdata, join(dataDir, 'gamedata'));
    writeFileSync(join(dataDir, 'config.toml'), withRunConfig([
      // No [auth] returnUrl: config refuses a loopback pin with SSO on (ac3ba2d4, it once sent
      // every public sign-in to 127.0.0.1) and the gateway never booted. The round trip names its
      // return per request instead (signUp's ?return=, same-origin, allowed by resolveReturn).
      '[auth.discord]', 'enabled = true', 'clientId = "s241-client"', 'clientSecret = "s241-secret"',
      `redirectUri = "${PLAY}/auth/discord/callback"`, `issuer = "http://127.0.0.1:${IDP_PORT}"`, '',
      '[locker]', `esmHashes = [${ESM_NAMES.map((n) => `"${n}:${esmSha(n)}"`).join(', ')}]`, `publicBase = "${PLAY}"`, '',
      // Finding 061: the scriptClasses proof run (HARNESS_SCRIPT_CLASSES=1) reaches this hand-written
      // config too, as production's would carry it (the wizard writes config.dashboard.toml only).
      ...(/^(1|true|on|yes)$/i.test(process.env.HARNESS_SCRIPT_CLASSES ?? '') ? ['[sharing]', 'scriptClasses = true', ''] : []),
    ].join('\n')));
    let gw = bootGateway(ctx, dataDir);
    assert.ok(await waitHttp(`${gwBase}/healthz`, 60_000), 'the gateway must come up');
    const api = adminApi(GW_PORT);
    const owner = await api.post('/setup/owner', OWNER);
    assert.equal(owner.status, 200, `the owner is created (${owner.status}: ${JSON.stringify(owner.body)})`);
    api.token = owner.body.token;
    const applied = await api.post('/setup', {
      deploymentMode: 'multiplayer', loginMethods: ['discord'], registration: 'open',
      contentProfile: 'expansions', deliveryModel: 'esm', hosting: 'internal', httpPort: 80, domain: '',
      serverName: `Newcomers ${tag}`, storage: 'local', domainVerified: '',
      s3: { endpoint: '', bucket: '', region: 'auto', accessKeyId: '', secretAccessKey: '' },
      ssoCreds: { discord: { clientId: 's241-client', clientSecret: 's241-secret', redirectUri: `${PLAY}/auth/discord/callback` } },
      completed: true,
    });
    assert.equal(applied.status, 200, `the wizard answers are applied (${applied.status}: ${JSON.stringify(applied.body)})`);
    const exited = new Promise((res) => gw.once('exit', res));
    assert.equal((await api.post('/restart')).status, 200);
    await Promise.race([exited, new Promise((r) => setTimeout(r, 60_000))]);
    gw = bootGateway(ctx, dataDir);
    assert.ok(await waitHttp(`${gwBase}/healthz`, 60_000), 'the gateway comes back after the wizard');
    const providers = await (await fetch(`${gwBase}/auth/providers`)).json();
    assert.ok((providers.providers || []).includes('discord'), `Discord is offered: ${JSON.stringify(providers)}`);
    ctx.log('ok: server up with Discord sign-in (stub) and test-sized ESM hashes');

    // --- the friend first: a player already in the world.
    const FRIEND = `pal${tag}`, NEWBIE = `new${tag}`;
    const friend = await signUp(ctx, idp, 'friend', { id: `s241${tag}1`, username: `pal_${tag}` }, FRIEND);
    await uploadEsms(ctx, friend);
    await realChargen(ctx, friend, 'Palla');

    // --- the newcomer: the whole journey, then find the friend.
    const t0 = Date.now();
    const newbie = await signUp(ctx, idp, 'newbie', { id: `s241${tag}2`, username: `new_${tag}` }, NEWBIE);
    await uploadEsms(ctx, newbie);
    await realChargen(ctx, newbie, 'Vivia');
    assert.equal(await newbie.eval('String(window.omw.state.profileUsername||"")'), NEWBIE, 'the handle from onboarding is what the world knows');
    await friend.cmd(`social:FriendRequest:${NEWBIE}`);
    await newbie.waitFor(`JSON.parse(window.omw.state.friendRequests||'[]').length > 0`, STEP, 'the request reaches the newcomer');
    await newbie.cmd(`social:FriendAccept:${FRIEND}`);
    await friend.waitFor(`JSON.parse(window.omw.state.friends||'[]').length === 1`, STEP, 'they are friends');
    const acct = JSON.parse(await friend.eval("window.omw.state.friends||'[]'"))[0].acct;
    // Apart first: the friend goes through the nearest door, so only the invite can bring them together.
    await friend.cmd('door:enter');
    await friend.waitFor(`!/^-?\\d+,-?\\d+$/.test(String(window.omw.state.cell||'')) && String(window.omw.state.cell||'') !== ''`, STEP, 'the friend is indoors');
    const room = await cellOf(friend);
    assert.notEqual(await cellOf(newbie), room, `the newcomer is in "${room}" before any invite`);
    ctx.log(`the friend is in "${room}" (${await friend.eval('window.omw.state.doorEnter||""')}), the newcomer in ${await cellOf(newbie)}`);
    await friend.eval("window.omw.state.socialResult = ''; 'cleared'");
    await friend.cmd(`social:InviteSend:${acct}`);
    await friend.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'InviteSend'`, STEP, 'the invite is answered');
    assert.equal(JSON.parse(await friend.eval("window.omw.state.socialResult||'{}'")).ok, true, 'the invite to a friend was refused');
    await newbie.waitFor(`JSON.parse(window.omw.state.invites||'[]').length > 0`, STEP, 'the invite reaches the newcomer');
    const card = JSON.parse(await newbie.eval("window.omw.state.invites||'[]'"))[0];
    assert.equal(card.name, FRIEND, `the invite card names the friend by handle: ${JSON.stringify(card)}`);
    await newbie.cmd(`social:InviteAccept:${card.acct}`);
    await newbie.waitFor(`String(window.omw.state.cell||'') === ${JSON.stringify(room)}`, 60_000, `the accepted invite takes the newcomer into "${room}"`).catch(async (e) => {
      throw new Error(`${e.message}; the server's answer: ${await newbie.eval("window.omw.state.socialResult||'none'")}, invitedTo=${await newbie.eval("window.omw.state.invitedTo||'none'")}, cell=${await cellOf(newbie)}`);
    });
    const fp = await poseOf(friend);
    let np = await poseOf(newbie);
    for (const until = Date.now() + 60_000; Date.now() < until && Math.hypot(fp.x - np.x, fp.y - np.y) >= 600;) { await ctx.sleep(1000); np = await poseOf(newbie); }
    const d = Math.hypot(fp.x - np.x, fp.y - np.y);
    assert.ok(d < 600, `the newcomer landed beside the friend (${d.toFixed(0)} u)`);
    ctx.log(`ok: sign-in to standing beside a friend in ${((Date.now() - t0) / 60_000).toFixed(1)} min (the newcomer's own steps)`);

    const errs = friend.luaErrors().concat(newbie.luaErrors());
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
    ctx.log('PASS: SSO, handle, ESM upload, real chargen, a friend found and joined');
  } finally {
    idp.close();
  }
}
