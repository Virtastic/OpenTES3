// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s170: A STRANGER CAN HOST THIS. The whole first evening, end to end, on an EMPTY data dir:
// the container's own entrypoint brings the multiplayer server up with nothing in /data, the
// operator claims it and finishes the setup wizard through the routes the dashboard page
// calls (owner, game files, a friend's account, the answers, the restart), the server comes
// back through the entrypoint (always the gateway: no .mode marker, OT3-299), and then two people play a
// session through the LAUNCHER -- the chooser's Morrowind Online card, a sign-in, the door
// (/join), the onboarding handle, the character tiles -- not the harness's ?mp= shortcut. The
// one shortcut: the sign-in is the password route (POST /auth/password, loopback only), not
// the SSO buttons on /play; it mints the same ticket + locker /play hands to /join (OT3-637). Everything the other
// scenarios get pre-seeded (config.toml, harness auth, a locker session minted by hand) is
// absent here on purpose: what this proves is the shipped defaults.
//
// Runs only where ci/jenkins/run-fresh-install.sh put it: the play server must proxy the
// launcher's same-origin /auth, /worlds and /w/ paths to THIS scenario's gateway
// (OPENMW_MP_UPSTREAM), exactly as Caddy does in front of a real deployment, and a peer
// binary plus retail data must exist for the worlds to simulate anything.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { adminApi, withRunConfig, withScriptClasses } from './_gateway.mjs';
import { drown } from './_death.mjs';
import { focus, swingUntil } from './_realfight.mjs';
import { avatarRules, settledAfterRespawn, snapAcross } from './_probe.mjs';
import { waitClasses } from './_phase.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** The gate plays the game as it ships (HARNESS_SCRIPT_CLASSES=1). The harness never writes this scenario's config, so the switch is set here. */
const CLASSES = /^(1|true|on|yes)$/i.test(process.env.HARNESS_SCRIPT_CLASSES ?? '');
const GW_PORT = 18700; // below the 18860..19150 band the other gateway scenarios use
const PLAY = 'http://127.0.0.1:8910';
const STEP = 30_000;
// FIVE ENGINE BOOTS (host, guest twice, the guest's relog, and the peer-held cells around
// each) on a SwiftShader box, plus a real upload of the game files. The 20-minute default
// ceiling is for a scenario that boots twice.
export const timeoutMs = 50 * 60_000;
// Not part of the suite run: this brings its own gateway and needs the play server proxied at
// it (ci/jenkins/run-fresh-install.sh sets OPENMW_MP_UPSTREAM). The Jenkins job runs that
// script as its own stage; named explicitly, mp-harness.mjs still runs (or explains) it.
export const standalone = true;

const OWNER = { name: 'owner@example.com', password: 'a-long-enough-passphrase' };
// Inside -2,-7, where the peer names scrib / kwama forager (s109/s164). z is the LAND height at
// that vertex (872, read from Morrowind.esm), not the 512 the sibling scenarios carry: snapto is
// onGround now (backlog 482), so a low z is lifted onto the terrain either way, but hopTo
// measures its last leg in 3D against this constant and would never close on a z 360 u under
// the ground. fresh14/15 read the host at z=-121/-135 (swimming in the sea under the hill,
// the creatures at 960-1370) because 512 was BELOW the heightfield and the body fell through.
const SPOT = '-12500,-53100,880';
const WEAPON = 'iron longsword';
const REACH = 110;
const NEW_DOC_SCRIPT = `(function(){
  // MORROWIND'S OWN CHARACTER CREATION CANNOT BE DRIVEN HEADLESSLY: the launcher boots a fresh
  // slot with #mpnew=1 (--new-game: the intro, the ship, the census office's MyGUI dialogs on
  // the canvas), and nothing in CDP clicks a MyGUI button. ?start= is the engine's own QA aid
  // for exactly this (index.html: OPENMW_QA_AUTOCHARGEN) -- the boot it produces is still the
  // launcher's: same ticket, character id, mphome, locker; only the opening is skipped.
  if (!/index\\.html$/.test(location.pathname)) return;
  if (!/[#&]mpnew=1/.test(location.hash || '')) return;
  if (/[?&]start=/.test(location.search)) return;
  location.replace(location.pathname + '?novid&skipintro=1&start=Seyda%20Neen' + location.hash);
})();`;

const shown = (id) => `(function(){ var e = document.getElementById('${id}'); return !!e && e.classList.contains('show'); })()`;
const onGamePage = "/index\\.html$/.test(location.pathname)";
const poseOf = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"{}"'));
// A LEGAL approach on a real server. This server is production-shaped (no [limits] harness),
// so a same-cell jump past SAME_CELL_JUMP (1024 u, connection.ts) is refused as a teleport
// hack -- fresh7: `conn.cell_change_refused dist 1110` and the avatar never followed. The
// suite's testhost waves those through, which is why s164 may snap beside its mark and this
// may not. Hop in 600 u legs, each settled on the snapper before the next.
// A walk in whichever direction is open: now that snapto lands ON the ground (482) the spot is
// real terrain -- a slope, a rock -- and one fixed heading can be blocked (fresh17: 0,1 never
// made 100 u in six tries, where the water plane it used to walk on was flat).
async function walkSomewhere(c, minDist = 80) {
  let last;
  for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
    // 6 s, not 2.5: a client at three seconds a frame sends one input frame in 2.5 s, the
    // avatar walks that one step (~40 u) and reconciliation drags the body back to it -- the
    // friend saw 41 u of a 197 u walk (f2). s151 learned the same (ten-second walks).
    try { return await c.walk(dx, dy, 6000, minDist, 2); } catch (e) { last = e; }
  }
  throw last;
}
async function hopTo(ctx, c, x, y, z, { tries = 1 } = {}) {
  for (let leg = 0; leg < 12; leg++) {
    const at = await poseOf(c);
    const dx = x - at.x, dy = y - at.y, dz = z - at.z, d = Math.hypot(dx, dy, dz); // 3D: so is the server's rule
    // ACROSS a cell border the server checks no distance (connection.ts: the same-cell rule
    // only), so a far target in another cell is ONE legal snap; legging it 400 u at a time
    // was 47 hops back from the seabed (fresh41).
    const cellOf = (x, y) => `${Math.floor(x / 8192)},${Math.floor(y / 8192)}`;
    if (cellOf(at.x, at.y) !== cellOf(x, y)) {
      ctx.log(`  ${c.name} hop ${leg + 1}: into cell ${cellOf(x, y)} from ${cellOf(at.x, at.y)}, one snap (${Math.round(d)} u)`);
      if (tries > 1) await snapAcross(ctx, c, { x, y, z }, `hop ${leg + 1}`, { tries }); // whoever is still in the old cell after the last snap fails below
      else await c.cmd(`snapto:${Math.round(x)},${Math.round(y)},${Math.round(z)}`);
      await avatarRules(ctx, c, 60_000, `${c.name} hop ${leg + 1}: the avatar came along (cell change)`, { at: { x, y, r: 200 }, divergence: 100 });
      continue;
    }
    if (Math.hypot(dx, dy) < 40) return; // HORIZONTAL: the snap lands on the ground (482), whose z is not the interpolated target's, and a 3D 43 never got under 40 (fresh58: six overshoots at the same spot). 40, not 100: the fight wants <= 90 from the mark and hops aim 60 beside it, so 100 left a dead zone where nothing moved (fresh39: one swing, five idle minutes)
    // A leg must be >= 256 u or the client never announces it (player.lua sends a
    // PlayerCellChange only for a same-cell jump past 256 u): fresh18 hopped 186 u, the server
    // never told the avatar, and reconciliation dragged the body back (SELF SNAP 392). A short
    // approach overshoots 300 u PAST the target first (at the target's height), then comes
    // back in. Not a step back at our own height: on a hillside that spot was inside the
    // terrain, the avatar never landed there and the body got dragged back -- SELF SNAP 290
    // -- five times running (fresh55/56).
    if (d < 300) {
      const h = Math.hypot(dx, dy) || 1;
      const bx = Math.round(x + (dx / h) * 300), by = Math.round(y + (dy / h) * 300);
      ctx.log(`  ${c.name} hop ${leg + 1}: only ${Math.round(d)} u to go, overshooting 300 past it first`);
      await c.cmd(`snapto:${bx},${by},${Math.round(z)}`);
      await avatarRules(ctx, c, 30_000, `${c.name} hop ${leg + 1}: the avatar came along (overshoot)`, { at: { x: bx, y: by, r: 120 }, divergence: 100, settleMs: 3_000 });
      continue;
    }
    // 400 a leg (not 900: the server measures from ITS last pose for us, which can lag a walk by 100+ u; fresh8: 900 + 123 read as 1071), but the LAST leg goes all the way: a 300 step back left ~450, a 400 leg landed 50 short, and that stepped back again (fresh47: eleven legs, never arrived).
    const f = d <= 700 ? 1 : 400 / d;
    const tx = Math.round(at.x + dx * f), ty = Math.round(at.y + dy * f), tz = Math.round(at.z + dz * f);
    ctx.log(`  ${c.name} hop ${leg + 1}: from (${Math.round(at.x)},${Math.round(at.y)},${Math.round(at.z)}) to (${tx},${ty},${tz}), ${Math.round(d)} u to go; divergence ${await c.eval("window.omw.state.selfDivergence")}`);
    await c.cmd(`snapto:${tx},${ty},${tz}`);
    // Landed means the AVATAR came along, not the local body: the client teleports itself
    // whatever the server says, so a refused leg reads as landed on the local pose and the
    // next leg compounds from a spot the server never accepted (fresh9: 1115 u refused).
    await avatarRules(ctx, c, 30_000, `${c.name} hop ${leg + 1}: the avatar came along`, { at: { x: tx, y: ty, r: 120 }, divergence: 100, settleMs: 3_000 });
  }
}
const probeOf = async (c, rec) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[rec];
const rowOf = (handle) => `(JSON.parse(window.omw.state.players || '[]').find(function (p) { return p.name === ${JSON.stringify(handle)}; }) || {})`;
const puppetOf = (id) => `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(id)}]||{})`;
const corpseHas = (netId, itemId, n) =>
  `(JSON.parse(window.omw.state.containerItems||"{}")["n:${netId}"]||{})[${JSON.stringify(itemId)}] === ${n}`
  + (n === 0 ? ` || !((JSON.parse(window.omw.state.containerItems||"{}")["n:${netId}"]||{})[${JSON.stringify(itemId)}])` : '');

// The pack's count of an item, read fresh (the count: hook answers into state.count; s198).
async function countOf(c, id) {
  await c.eval("if (window.omw.state) window.omw.state.count = null; 'cleared';");
  await c.cmd(`count:${id}`);
  await c.waitFor("typeof window.omw.state.count === 'string'", 10_000, `${c.name} reported its count of ${id}`);
  return Number(await c.eval('window.omw.state.count'));
}

async function waitHttp(url, timeoutMs) {
  const by = Date.now() + timeoutMs;
  while (Date.now() < by) {
    try { if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) return true; } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

/** THE IMAGE'S OWN ENTRYPOINT, on this tree's dist/: the same script docker runs as PID 1,
 *  with the tier2 image's environment. A restart is what docker's restart policy does -- run it
 *  again. It always starts the gateway (OT3-299: no single mode, no <data>/.mode). */
function bootGateway(ctx, dataDir) {
  const gw = spawn('sh', [join(ROOT, 'server', 'docker-entrypoint.sh')], {
    cwd: join(ROOT, 'server'),
    // OT3-684: the run's phase tables (ctx.phaseTablesEnv), as the production image bakes them:
    // without them the world logged content_table.phase_tables_missing and ran with phases off.
    env: { ...process.env, ...(ctx.phaseTablesEnv ?? {}), OMW_DATA: dataDir,
      OMW_PORT: String(GW_PORT), OMW_BASE_PORT: String(GW_PORT + 2000),
      // OT3-302: the harness engine is a TEST_HOOKS=1 bake, and this world is not a harness world.
      OMW_ALLOW_TEST_BUILDS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true, // its worlds and their peers go with it
  });
  ctx.watchChild('gateway', gw);
  return gw;
}

/** Sign in from the real chooser and take the onboarding handle if it is asked for. Leaves
 *  the page on the character screen -- or already on its way into the game, when the screen
 *  auto-creates a first character.
 *
 *  OT3-637: v1's launcher had a multiplayer tile (#card-mp) with a password form (#mp-pw-*).
 *  OT3-293 made "/" the chooser: Morrowind Online goes to the gateway's /play, which offers
 *  SSO only (password sign-in is never offered to a player, CL13), and /play's enterGame hands
 *  the ticket to /join (launcher.html in door mode). This server has no SSO, so the tab signs
 *  in with the loopback password route, same origin (the locker cookie lands in the browser as
 *  it would), and goes to /join with exactly what enterGame puts in the fragment. */
async function launcherSignIn(ctx, client, creds, handle) {
  await client.waitFor("(function(){ var t = document.getElementById('card-online'); return !!t && !document.getElementById('chooser').hidden; })()", STEP, 'the chooser offers Morrowind Online');
  // evalAsync, not eval: the expression is a promise, and eval returns it unawaited as an empty
  // object ("[object Object]" is not valid JSON, release sweep 2026-11-16).
  const res = JSON.parse(await client.evalAsync(`(async function(){
    var r = await fetch('/auth/password', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(${JSON.stringify({ name: creds.name, password: creds.password })}) });
    var b = {}; try { b = await r.json(); } catch (e) {}
    if (r.status !== 200 || !b.ticket) return JSON.stringify({ err: r.status + ' ' + JSON.stringify(b) });
    try { localStorage.setItem('omwmp:returning', '1'); } catch (e) {}
    location.href = '/join#mpticket=' + encodeURIComponent(b.ticket)
      + (b.account ? '&mpaccount=' + encodeURIComponent(b.account) : '')
      + (b.locker ? '&mplocker=' + encodeURIComponent(b.locker) : '');
    return JSON.stringify({ ok: true });
  })()`));
  assert.ok(res.ok, `the password sign-in was refused: ${res.err}`);
  await client.waitFor(`${shown('ob-bd')} || ${shown('cs-bd')} || ${onGamePage}`, 60_000, 'the door (/join) took the ticket');
  if (await client.eval(`(function(){ try { return ${shown('ob-bd')}; } catch (e) { return false; } })()`)) {
    // First sign-in: the public handle, and an address when the account has none.
    await client.eval(`document.getElementById('ob-username').value = ${JSON.stringify(handle)};`
      + `if (document.getElementById('ob-email-wrap').style.display !== 'none') document.getElementById('ob-email').value = ${JSON.stringify(handle + '@example.com')}; 'filled';`);
    await client.click('#ob-continue');
    await client.waitFor(`${shown('cs-bd')} || ${onGamePage}`, 60_000, 'the handle was accepted and the character screen followed');
    ctx.log(`${client.name}: signed in at the launcher, took the handle ${handle}`);
  } else {
    ctx.log(`${client.name}: signed in at the launcher (handle already set)`);
  }
}

/** JOINED, OR WHY NOT, WITHIN SECONDS OF KNOWING. A bare wait on state === "Joined" sat out the
 *  whole join budget (900 s on the sweep box) on a page that could never join: the release
 *  sweep's F5 booted a single-player game and the scenario watched it for fifteen minutes. One
 *  read a second; the page's road is logged as it changes; it ends at once on a page that left
 *  the game, on a boot with no multiplayer session, and on a refusal nothing retried for 45 s.
 *  Every failure carries the page's state, its last [mp] lines and its log tail. */
async function awaitJoined(ctx, client, what, budgetMs) {
  const SNAP = `JSON.stringify((function(){ var st = (window.omw && window.omw.state) || {};
    return { path: location.pathname, search: location.search,
      mp: typeof window.__omwBootParam === 'function' ? !!window.__omwBootParam('mp') : null,
      state: String(st.state || ''), err: String(st.lastError || ''), auth: String(st.authPath || '') }; })())`;
  const t0 = Date.now();
  let snap = null, road = '', away = 0, noMp = 0, failedAt = 0;
  const give = (why) => {
    const mpLines = String(client.logTail(600)).split('\n').filter((l) => l.includes('[mp]')).slice(-8);
    throw new Error(`[${client.name}] ${what}: ${why} (after ${((Date.now() - t0) / 1000).toFixed(0)} s)`
      + `\n  the page: ${JSON.stringify(snap)}`
      + `\n  its last [mp] lines: ${mpLines.length ? '\n    ' + mpLines.join('\n    ') : '(none: the multiplayer scripts never spoke)'}`
      + `\n--- last logs ---\n${client.logTail(25)}`);
  };
  for (;;) {
    let now = null;
    try { now = JSON.parse(await client.eval(SNAP)); } catch { /* a navigation in flight: read again */ }
    if (now) {
      snap = now;
      if (snap.state === 'Joined') return snap;
      const line = `${snap.state || '-'}/${snap.auth || '-'}/${snap.err || '-'}`;
      if (line !== road) { road = line; ctx.log(`  ${client.name}: ${line} (${((Date.now() - t0) / 1000).toFixed(0)} s)`); }
      away = /\/index\.html$/.test(snap.path) ? 0 : away + 1;
      if (away >= 5) give(`the page left the game for ${snap.path}`);
      // __omwBootParam exists only after the page's own reload-restore has run (it is defined
      // below it), so "no mp" here is the page's final word on what it is booting.
      noMp = snap.mp === false ? noMp + 1 : 0;
      if (noMp >= 2) give('the page booted with NO multiplayer session (a single-player boot): nothing in its fragment, saved fragment or query names a world');
      if (snap.state === 'Failed') { failedAt = failedAt || Date.now(); if (Date.now() - failedAt > 45_000) give(`refused, and nothing retried for 45 s: ${snap.err}`); } else failedAt = 0;
    }
    if (Date.now() - t0 > budgetMs) give(`not Joined within ${Math.round(budgetMs / 1000)} s`);
    await ctx.sleep(1_000);
  }
}

/** The page has navigated into the game: wait for the join, the loading screen and the
 *  character to settle -- what launchClient does for a ?mp= boot, for a launcher boot. */
async function awaitInWorld(ctx, client, what, joinBudgetMs = Number(process.env.JOIN_TIMEOUT_MS || 300_000)) {
  await client.waitFor(onGamePage, 60_000, `${what}: the launcher handed off to the game page`);
  const t0 = Date.now();
  const joined = await awaitJoined(ctx, client, `${what}: Joined`, joinBudgetMs);
  await client.waitFor("(function(){var el=document.getElementById('loading');return !el || el.classList.contains('hide') || el.style.display === 'none';})()",
    Number(process.env.LOADING_CLEAR_MS || 45_000), `${what}: the loading screen cleared`);
  await client.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, `${what}: the character settled (chargen done or record restored)`);
  // The proof is the table the client applied, not our own line in the config.
  ctx.log(`${client.name}: script classes ${CLASSES ? `ON: ${await waitClasses(client)}` : 'as shipped by default'}`);
  // THE QA AID LEAVES THE ADDRESS BAR. NEW_DOC_SCRIPT put ?novid&skipintro=1&start= on the first
  // boot to skip Morrowind's own character creation; the engine read it at boot and never again.
  // A player's game page has NO query string (launcher.html bootGame: "the address bar shows plain
  // index.html"), and index.html's F5 path depends on exactly that: it puts the saved fragment
  // back (sessionStorage omwmp:bootfrag) only when the reloaded URL has neither hash nor query.
  // Left in place, the query made the friend's F5 a single-player ?start= boot -- "Starting a new
  // game", state "boot" for ever, and that boot's scrub then removed the saved fragment and the
  // resume token (release sweep, 900 s on "the friend after F5: Joined"). Not a player's path:
  // nothing a player clicks produces a query on a multiplayer boot.
  const qa = String(await client.eval(`(function(){ var q = location.search; if (/[?&]start=/.test(q)) history.replaceState(null, '', location.pathname + location.hash); return q; })()`));
  ctx.log(`${client.name}: in the world (${what}) after ${((Date.now() - t0) / 1000).toFixed(0)} s, signed in by ${joined.auth || '?'}`
    + (/[?&]start=/.test(qa) ? `; the QA query ${qa} is off the address bar, as on a player's tab` : ''));
}

export default async function run(ctx) {
  const mwdata = join(ROOT, 'play', 'mwdata');
  if (!process.env.OMW_SIM_PEER_BIN || !existsSync(process.env.OMW_SIM_PEER_BIN)) { ctx.log('SKIP: no sim peer binary (OMW_SIM_PEER_BIN): a fresh install spawns its own peers'); return; }
  if (!existsSync(join(mwdata, 'Morrowind.esm'))) { ctx.log('SKIP: no retail data under play/mwdata to upload'); return; }
  if (process.env.OPENMW_MP_UPSTREAM !== `127.0.0.1:${GW_PORT}`) {
    ctx.log(`SKIP: OPENMW_MP_UPSTREAM must point the play server at this scenario's gateway (127.0.0.1:${GW_PORT}); run it through ci/jenkins/run-fresh-install.sh`);
    return;
  }
  // An EMPTY data dir. The shell script hands one over so the run's artefacts (setup-token,
  // .mode, logs, the uploaded game files) can be inspected afterwards; alone, a temp dir.
  const dataDir = process.env.OMW_FRESH_DATA || mkdtempSync(join(tmpdir(), 'omw-fresh-'));
  // A RETRY starts from the empty dir the rehearsal is about (#188: the harness's one retry died in 0.6 s on the first
  // attempt's leftovers). Only the dir the shell script handed over, only on the second attempt.
  if (process.env.HARNESS_ATTEMPT === '2' && process.env.OMW_FRESH_DATA) {
    for (const f of readdirSync(dataDir)) rmSync(join(dataDir, f), { recursive: true, force: true });
  }
  assert.ok(existsSync(dataDir) && readdirSync(dataDir).length === 0, `the fresh data dir must be EMPTY: ${dataDir} holds ${readdirSync(dataDir).join(', ')}`);
  ctx.syncPeerScripts(); // the worlds' peers run the scripts under test, not the image's baked copy
  const gwLog = () => ctx.childLogTail('gateway', 20_000);
  const gwBase = `http://127.0.0.1:${GW_PORT}`;
  const tag = String(ctx.runId).replace(/[^a-z0-9]/gi, '').slice(-6);
  const FRIEND = { name: `friend${tag}`, password: 'another-long-passphrase' };
  const HOST_HANDLE = `host${tag}`, GUEST_HANDLE = `pal${tag}`;
  const phase = (n, s) => ctx.log(`--- ${n}: ${s}`);

  // ===================================================================== 1. FIRST BOOT
  phase(1, 'the entrypoint boots the multiplayer server on an empty data dir');
  let gw = bootGateway(ctx, dataDir);
  assert.ok(await waitHttp(`${gwBase}/healthz`, 60_000), 'the gateway must come up on an empty data dir');
  assert.match(gwLog(), /"event":"entrypoint.mode","mode":"gateway"/, 'the entrypoint must announce the gateway branch');
  assert.ok(existsSync(join(dataDir, 'setup-token')), 'first run mints a setup token beside the data');
  assert.match(gwLog(), /FIRST-TIME SETUP/, 'the setup banner is printed at boot');
  const api = adminApi(GW_PORT);
  let state = (await api.get('/state')).body;
  assert.equal(state.firstRun, true, `a fresh server is a first run: ${JSON.stringify(state)}`);
  assert.equal(state.needsSetupKey, false, 'from this machine the key is not demanded');
  assert.equal(state.platform, true, 'the multiplayer server answers, not a single game');
  assert.equal(state.setupCompleted, false);
  let front = await fetch(`${gwBase}/`, { redirect: 'manual' });
  assert.equal(front.status, 302, 'before setup the front door sends everyone to /admin');
  assert.equal(front.headers.get('location'), '/admin');
  ctx.log('ok: empty dir -> gateway up, first run, front door parked on the wizard');

  // ===================================================================== 2. THE WIZARD
  phase(2, 'the wizard, through the routes app.js calls');
  // Step 1 (owner). The dashboard refuses a weak password before creating anything.
  const weak = await api.post('/setup/owner', { name: OWNER.name, password: 'short' });
  assert.equal(weak.status, 400, `a weak owner password is refused (${weak.status})`);
  const owner = await api.post('/setup/owner', OWNER);
  assert.equal(owner.status, 200, `the owner is created (${owner.status}: ${JSON.stringify(owner.body)})`);
  assert.equal(owner.body.role, 'owner');
  api.token = owner.body.token;
  assert.ok(!existsSync(join(dataDir, 'setup-token')), 'the setup token is spent the moment an owner exists');
  const again = await api.post('/setup/owner', { name: 'second@example.com', password: OWNER.password });
  assert.equal(again.status, 409, `a second owner claim is refused (${again.status})`);
  state = (await api.get('/state')).body;
  assert.equal(state.firstRun, false); assert.equal(state.role, 'owner'); assert.equal(state.name, OWNER.name);

  // Step 3 (content) + step 9 (files): the checklist is empty, then the upload fills it.
  const have = new Set(readdirSync(mwdata).map((f) => f.toLowerCase()));
  const profile = ['tribunal.esm', 'tribunal.bsa', 'bloodmoon.esm', 'bloodmoon.bsa'].every((f) => have.has(f)) ? 'expansions' : 'morrowind';
  let mods = (await api.get(`/mods?profile=${profile}`)).body;
  assert.equal(mods.writable, true, 'the game data folder is writable');
  const requires = mods.profiles[profile].requires;
  const present = () => new Set([...(mods.entries || []).map((e) => e.file.toLowerCase()), ...(mods.archives || []).map((a) => a.toLowerCase())]);
  assert.equal([...present()].length, 0, `an empty install lists no game files: ${[...present()].join(', ')}`);
  const realName = (f) => readdirSync(mwdata).find((e) => e.toLowerCase() === f.toLowerCase());
  const uploads = requires.map((f) => [f, realName(f)]);
  // One loose media file per directory the profile lists, so the subdirectory path (the
  // "Music/Explore/mx_explore_1.mp3" shape) is exercised without shipping the whole Sound tree.
  for (const dir of mods.profiles[profile].media) {
    const real = realName(dir);
    if (!real || !statSync(join(mwdata, real)).isDirectory()) continue;
    const walk = (d) => readdirSync(join(mwdata, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
    // The smallest file the upload route ACCEPTS (api-mods.ts MEDIA_EXT): a Data Files tree
    // also carries Sound/Vo/.../Warnings.txt and the like, which the dashboard skips as "not
    // game data, expected in bulk" -- picking one of those asserted a 200 on a by-design 400.
    const smallest = walk(real).filter((f) => /.(mp3|wav|bik|fnt|tex|dds|tga|bmp)$/i.test(f)).sort((a, b) => statSync(join(mwdata, a)).size - statSync(join(mwdata, b)).size)[0];
    if (smallest) uploads.push([smallest.replace(/\\/g, '/'), smallest]);
  }
  const notData = await api.upload('README.txt', Readable.toWeb(Readable.from(['not game data'])));
  assert.equal(notData.status, 400, `a file that is not game data is refused (${notData.status})`);
  let bytes = 0;
  const t0 = Date.now();
  for (const [rel, src] of uploads) {
    const size = statSync(join(mwdata, src)).size;
    const r = await api.upload(rel, Readable.toWeb(createReadStream(join(mwdata, src))));
    assert.equal(r.status, 200, `upload of ${rel} (${r.status}: ${JSON.stringify(r.body)})`);
    assert.equal(r.body.bytes, size, `${rel}: the server received every byte`);
    assert.equal(r.body.restartRequired, true);
    bytes += size;
  }
  ctx.log(`ok: uploaded ${uploads.length} files, ${Math.round(bytes / 1048576)} MB, in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  mods = (await api.get(`/mods?profile=${profile}`)).body;
  for (const f of requires) assert.ok(present().has(f.toLowerCase()), `${f} is on the checklist after the upload`);
  for (const dir of mods.profiles[profile].media) {
    if (uploads.some(([rel]) => rel.toLowerCase().startsWith(dir.toLowerCase() + '/'))) assert.ok((mods.media?.[dir] ?? 0) > 0, `${dir}/ counts its file`);
  }
  for (const [rel, src] of uploads) {
    const st = statSync(join(dataDir, 'gamedata', rel));
    assert.equal(st.size, statSync(join(mwdata, src)).size, `${rel} landed in <data>/gamedata byte-for-byte`);
  }

  // A friend's account: the accounts page, role '' = a player with no dashboard access.
  const friend = await api.post('/accounts/create', { ...FRIEND, role: '' });
  assert.equal(friend.status, 200, `the friend's account is created (${friend.status}: ${JSON.stringify(friend.body)})`);
  const listed = (await api.get('/accounts')).body.accounts;
  assert.ok(listed.some((a) => a.name === FRIEND.name && a.dashboardRole === null), 'the friend is listed as a plain player');
  assert.ok(listed.some((a) => a.name === OWNER.name && a.dashboardRole === 'owner'));

  // The review step: every answer at once, completed, then the restart the page asks for.
  const answers = {
    deploymentMode: 'multiplayer', loginMethods: ['password'], registration: 'closed',
    contentProfile: profile, deliveryModel: 'serve', hosting: 'internal', httpPort: 80, domain: '',
    serverName: `Fresh ${tag}`, storage: 'local', domainVerified: '',
    s3: { endpoint: '', bucket: '', region: 'auto', accessKeyId: '', secretAccessKey: '' },
    ssoCreds: {}, completed: true,
  };
  const applied = await api.post('/setup', answers);
  assert.equal(applied.status, 200, `the wizard answers are applied (${applied.status}: ${JSON.stringify(applied.body)})`);
  assert.equal(applied.body.restartRequired, true, 'the wizard says a restart is needed');
  assert.equal(existsSync(join(dataDir, '.mode')), false, 'the wizard writes no .mode marker (OT3-299: the container only runs the gateway)');
  state = (await api.get('/state')).body;
  assert.equal(state.setupCompleted, true, 'the page unlocks before the restart lands');
  assert.equal(state.setup.deploymentMode, 'multiplayer');
  assert.equal(state.setup.contentProfile, profile);
  assert.ok(existsSync(join(dataDir, 'caddy', 'Caddyfile')), 'the proxy config was written next to the data');
  ctx.log('ok: owner, files, a friend, the answers; no .mode marker');

  // ===================================================================== 3. THE RESTART
  phase(3, 'the restart the wizard asks for: the entrypoint starts the gateway again');
  const exited = new Promise((res) => gw.once('exit', res));
  const restart = await api.post('/restart');
  assert.equal(restart.status, 200);
  const code = await Promise.race([exited, new Promise((r) => setTimeout(() => r('hung'), 60_000))]);
  assert.equal(code, 0, `the gateway drains and exits cleanly on the restart request (exit ${code})`);
  assert.match(gwLog(), /gateway\.restart_requested/, 'the restart is in the log');
  // What the release night does: a line or two in config.toml while the server is stopped.
  if (CLASSES || process.env.HARNESS_EXTRA_CONFIG) {
    const file = join(dataDir, 'config.toml'), before = withRunConfig(existsSync(file) ? readFileSync(file, 'utf8') : '');
    writeFileSync(file, CLASSES ? withScriptClasses(before) : before);
  }
  gw = bootGateway(ctx, dataDir);
  assert.ok(await waitHttp(`${gwBase}/healthz`, 60_000), 'the gateway comes back');
  assert.equal((gwLog().match(/"event":"entrypoint.mode","mode":"gateway"/g) || []).length, 2, 'the second boot started the gateway again');
  assert.doesNotMatch(gwLog(), /FIRST-TIME SETUP[\s\S]*FIRST-TIME SETUP/, 'the setup banner is not printed twice');
  state = (await api.get('/state')).body;
  assert.equal(state.firstRun, false, 'setup does not reopen after the restart');
  assert.equal(state.setupCompleted, true);
  assert.equal(state.serverName, answers.serverName, 'the wizard answers were loaded');
  front = await fetch(`${gwBase}/`, { redirect: 'manual' });
  assert.equal(front.status, 200, 'after setup the front door is the sign-in landing page');
  // The old session died with the old process; the owner signs in with the password again.
  assert.equal((await api.get('/overview')).status, 401, 'sessions do not outlive the process');
  const login = await api.post('/login', OWNER);
  assert.equal(login.status, 200, `the owner signs in with the password after the restart (${login.status})`);
  api.token = login.body.token;
  const providers = await (await fetch(`${gwBase}/auth/providers`)).json();
  assert.equal(providers.allowPasswordLogin, true, 'players may sign in with a password');
  assert.equal(providers.allowRegistration, false, 'sign-ups are closed, as answered');
  // THE LIBRARY (v2, OT3-216/219, frontdoor mwdataGate): the gateway hands its game files only to
  // a signed-in account that PROVED it owns the game (the three ESMs, verified by hash through the
  // locker). To anyone else the paths do not exist -- a 404, not a 403 (s96). The v1 version of
  // this step fetched the manifest anonymously and died on JSON.parse("not found").
  const anon = await fetch(`${gwBase}/mwdata-manifest.json`);
  assert.equal(anon.status, 404, `the library is a 404 to an anonymous caller (${anon.status})`);
  // A player's sign-in (password, loopback) carries a locker session; prove ownership with the
  // very ESMs the operator uploaded (their hashes are what this server accepts: the vanilla
  // manifest is generated from its own copies at boot), as the launcher's locker wizard does.
  const pw = await fetch(`${gwBase}/auth/password`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(OWNER) });
  const pwBody = await pw.json().catch(() => ({}));
  assert.equal(pw.status, 200, `the owner signs in as a player with the password (${pw.status}: ${JSON.stringify(pwBody)})`);
  assert.ok(pwBody.locker, 'a password sign-in carries a locker session');
  const lockerApi = async (method, path, body) => {
    const r = await fetch(gwBase + path, { method, headers: { authorization: `Bearer ${pwBody.locker}`, 'content-type': 'application/json' }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const withLocker = { authorization: `Bearer ${pwBody.locker}` };
  const noProof = await fetch(`${gwBase}/mwdata-manifest.json`, { headers: withLocker });
  assert.equal(noProof.status, 404, `signed in without ownership proof the library is still a 404 (${noProof.status})`);
  const esms = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((n) => [n, realName(n)]);
  if (esms.some(([, src]) => !src)) {
    ctx.log(`ok: the library fails closed; ownership not provable here (play/mwdata lacks ${esms.filter(([, s]) => !s).map(([n]) => n).join(', ')})`);
  } else {
    const files = esms.map(([name, src]) => {
      const buf = readFileSync(join(mwdata, src));
      return { name, size: buf.length, sha256: createHash('sha256').update(buf).digest('hex'), buf };
    });
    const claim = (f) => ({ name: f.name, size: f.size, sha256: f.sha256 });
    assert.equal((await lockerApi('POST', '/locker/attest', { files: files.map(claim) })).status, 200, 'the ownership attestation is recorded');
    for (const f of files) {
      const auth = await lockerApi('POST', '/locker/authorize-upload', claim(f));
      assert.equal(auth.body?.ok, true, `${f.name}: upload authorized (${JSON.stringify(auth.body)})`);
      const put = await fetch(auth.body.url, { method: 'PUT', body: f.buf });
      assert.ok(put.ok, `${f.name}: the ownership upload landed (${put.status})`);
      const done = await lockerApi('POST', '/locker/uploaded', claim(f));
      assert.equal(done.body?.ok, true, `${f.name}: verified by hash (${JSON.stringify(done.body)})`);
    }
    assert.equal((await lockerApi('GET', '/locker/needed')).body?.owned, true, 'three verified ESMs make the account an owner');
    const mres = await fetch(`${gwBase}/mwdata-manifest.json`, { headers: withLocker });
    assert.equal(mres.status, 200, `an owner gets the library manifest (${mres.status})`);
    const manifest = await mres.json();
    for (const [rel, src] of uploads) {
      const entry = manifest.find((e) => e.p === rel);
      assert.ok(entry && entry.s === statSync(join(mwdata, src)).size, `the server hands out ${rel} at its real size`);
    }
    const head = await fetch(`${gwBase}/mwdata/Morrowind.esm`, { headers: { ...withLocker, range: 'bytes=0-3' } });
    assert.equal(head.status, 206, 'game files stream by range');
    assert.equal(Buffer.from(await head.arrayBuffer()).toString('latin1'), 'TES3', 'and the bytes are Morrowind');
  }
  ctx.log('ok: restarted, answers loaded, password sign-in on, the library served only to a proven owner');

  // ===================================================================== 4. THE HOST
  phase(4, 'the first player: chooser -> sign-in -> /join -> handle -> new character -> the world');
  // "/" is the chooser (play/server.py rewrites it to launcher.html, as Caddy does).
  const launcher = { url: `${PLAY}/`, waitExpr: "document.readyState === 'complete' && !!document.getElementById('card-online')", waitWhat: 'the chooser page', newDocScript: NEW_DOC_SCRIPT, joinTimeoutMs: 120_000 };
  const host = await ctx.launchClient('host', '', launcher);
  await launcherSignIn(ctx, host, OWNER, HOST_HANDLE);
  // No characters yet: the tile screen creates the first one itself and boots.
  await awaitInWorld(ctx, host, 'the host');
  assert.equal(await host.eval('String(window.omw.state.profileUsername||"")'), HOST_HANDLE, 'the handle from onboarding is what the world knows');
  const hostLocker = await host.eval("JSON.parse(sessionStorage.getItem('omw-mp-session')||'{}').lockerToken||''");
  assert.ok(hostLocker, 'the launcher parked a locker session for the tab');
  const hostChars = await (await fetch(`${gwBase}/auth/characters`, { headers: { authorization: `Bearer ${hostLocker}` } })).json();
  assert.equal(hostChars.characters.length, 1, `creation finished and the character exists: ${JSON.stringify(hostChars)}`);
  assert.equal(hostChars.characters[0].needsChargen, false, 'the character is finished, not a half-made slot');
  // The operator's dashboard shows the one world up with the host in it (OT3-64 removed GET
  // /games: the platform overview carries the world card and the roster, gateway/admin.ts
  // overview). The card's player count follows the gateway's 5 s world-status poll (s101).
  let ov = null;
  for (const until = Date.now() + 30_000; Date.now() < until; await ctx.sleep(1_000)) {
    ov = (await api.get('/overview')).body;
    if (ov?.world?.up && ov.world.playerCount > 0) break;
  }
  const hostWorld = ov?.world;
  assert.ok(hostWorld?.up && hostWorld.playerCount > 0, `the world is up with a player in it: ${JSON.stringify(ov?.world ?? ov).slice(0, 300)}`);
  // OT3-28/31: one world; a roster row never shows the account key as a name.
  assert.ok(!(ov.players ?? []).some((p) => String(p.name ?? '').toLowerCase() === OWNER.name.toLowerCase() && OWNER.name !== HOST_HANDLE),
    `the dashboard must not label a player with an account key: ${JSON.stringify(ov.players).slice(0, 300)}`);
  await host.waitFor('String(window.omw.state.simReady||"") === "1"', 300_000, "the world's own peer is up (spawned by the world, from the uploaded files)");
  ctx.log(`ok: the host is in ${hostWorld.id}, simulated by the world's own peer`);

  // ===================================================================== 5. THE FRIEND
  phase(5, 'the friend: chooser -> sign-in -> /join -> handle -> character -> the same world, then an invite brings them beside the host');
  const guest = await ctx.launchClient('guest', '', launcher);
  await launcherSignIn(ctx, guest, FRIEND, GUEST_HANDLE);
  await awaitInWorld(ctx, guest, "the world, as the friend");
  assert.equal(await guest.eval('String(window.omw.state.profileUsername||"")'), GUEST_HANDLE);
  await host.cmd(`social:FriendRequest:${GUEST_HANDLE}`);
  await guest.waitFor(`JSON.parse(window.omw.state.friendRequests||'[]').length > 0`, STEP, 'the request arrives');
  await guest.cmd(`social:FriendAccept:${HOST_HANDLE}`);
  await host.waitFor(`JSON.parse(window.omw.state.friends||'[]').length === 1`, STEP, 'they are friends');
  await host.waitFor(`${rowOf(GUEST_HANDLE)}.id !== undefined`, STEP, 'the host sees the friend in the world');
  // v1 listed the host under "Friends playing now" and joined into their party world; v2 has
  // one world, and the way to stand beside a friend is their invite (social.ts acceptInvite).
  const hostAcctForInvite = JSON.parse(await host.eval("window.omw.state.friends||'[]'"))[0].acct;
  await host.eval("window.omw.state.socialResult = ''; 'cleared'");
  await host.cmd(`social:InviteSend:${hostAcctForInvite}`);
  await host.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'InviteSend'`, STEP, 'the invite is answered');
  assert.equal(JSON.parse(await host.eval("window.omw.state.socialResult||'{}'")).ok, true, 'the invite to a friend was refused');
  await guest.waitFor(`JSON.parse(window.omw.state.invites||'[]').length > 0`, STEP, 'the invite reaches the friend');
  await guest.cmd(`social:InviteAccept:${JSON.parse(await guest.eval("window.omw.state.invites||'[]'"))[0].acct}`);
  // Both start in Seyda Neen, on one spot: standing close proves nothing, the server's own go-ahead does (s241
  // makes them meet from two rooms).
  await guest.waitFor('!!window.omw.state.invitedTo', STEP, 'the server let the accepted invite take the friend to the host (InviteAccepted)').catch(async (e) => {
    throw new Error(`${e.message}; its answer: ${await guest.eval("window.omw.state.socialResult||'none'")}`);
  });
  const hp0 = await poseOf(host);
  let gp0 = await poseOf(guest);
  for (const until = Date.now() + 30_000; Date.now() < until && Math.hypot(hp0.x - gp0.x, hp0.y - gp0.y) >= 600;) { await ctx.sleep(1000); gp0 = await poseOf(guest); }
  assert.ok(Math.hypot(hp0.x - gp0.x, hp0.y - gp0.y) < 600, `the friend landed beside the host (${Math.hypot(hp0.x - gp0.x, hp0.y - gp0.y).toFixed(0)} u)`);
  const hostId = String(await host.eval('window.omw.state.playerId'));
  const guestId = String(await guest.eval('window.omw.state.playerId'));
  ctx.log('ok: the friend joined from the launcher and the invite put them beside the host');

  // ===================================================================== 6. THE SESSION
  phase(6, 'ten minutes together: walk, fight, loot, die, relog, the host blips, both exit');
  // WALK TOGETHER: each sees the other's puppet cover the ground.
  await host.cmd('snapto:' + SPOT);
  await guest.cmd('snapto:-12300,-53100,950'); // LAND 944 there; onGround settles it
  // The puppet must have FOLLOWED the snap before the walk is measured, or the teleport
  // itself would count as the walk.
  const settled = (watcher, id, at) => watcher.waitFor(`Math.hypot(${puppetOf(id)}.x - ${at.x}, ${puppetOf(id)}.y - ${at.y}) < 250`, STEP, `${watcher.name} sees ${id}'s puppet where the snap put it`);
  // ...and the snap itself must have LANDED on the snapper first: fresh6 read the host's pose
  // before its teleport ran (a frame a second), matched the puppet at the OLD spot, and
  // measured a walk against a puppet nobody had told to move.
  const arrived = (c, at) => c.waitFor(`(function(){ var p = JSON.parse(window.omw.state.pose||"null"); return !!p && Math.hypot(p.x - (${at[0]}), p.y - (${at[1]})) < 250; })()`, STEP, `${c.name} arrived at the snap`);
  await arrived(host, SPOT.split(',').map(Number));
  await arrived(guest, [-12300, -53100]);
  await settled(guest, hostId, await poseOf(host));
  await settled(host, guestId, await poseOf(guest));
  const before = JSON.parse(await guest.eval(`JSON.stringify(${puppetOf(hostId)})`));
  const walked = await walkSomewhere(host, 100);
  // fresh5: the friend never saw the walk while their puppet of the host was distance-snapped
  // every ~3.5 s (under a concurrent engine bake, load 30). Say what each side holds.
  // fresh6 (quiet box) had the same shape: backlog 480 -- a despawn in the same frame as an
  // in-flight teleport could not remove the body (count 0), and the orphan's puppet.lua drove
  // the tracked successor to its stale target every 3 s; the successor itself had been spawned
  // by a lagging pose into the UNLOADED old cell, where its script never runs. Client Lua fix;
  // needs a bake before this phase is a verdict. `settled` above is the right wait either way.
  ctx.log(`host walked to ${JSON.stringify(walked)} on their own screen; avatar divergence ${await host.eval("window.omw.state.selfDivergence")}; friend's puppet of the host before ${JSON.stringify(before)} now ${await guest.eval(`JSON.stringify(${puppetOf(hostId)})`)}`);
  await guest.waitFor(`Math.hypot(${puppetOf(hostId)}.x - ${before.x}, ${puppetOf(hostId)}.y - ${before.y}) > 50`, 60_000, "the friend saw the host walk"); // 50 u in 60 s: fresh26 saw 64 of the host's 105 against 80
  const gb = JSON.parse(await host.eval(`JSON.stringify(${puppetOf(guestId)})`));
  await walkSomewhere(guest, 100);
  await host.waitFor(`Math.hypot(${puppetOf(guestId)}.x - ${gb.x}, ${puppetOf(guestId)}.y - ${gb.y}) > 50`, 60_000, 'the host saw the friend walk');
  ctx.log(`ok: walked together (host to ${walked.x.toFixed(0)},${walked.y.toFixed(0)})`);

  // SETTLED FIRST. The walk leaves the avatar a few hundred units ahead (it walks wall time, the
  // client integrates 0.2 s a frame: 445/465), and fresh20 picked its mark while reconciliation
  // was still snapping the body after the avatar (SELF SNAP 261, 399).
  // THE REPLAY MODEL ONLY. Under the WoW model ([limits] clientAuthority, the shipped default, so
  // this world's) the avatar is PLACED on the owner's accepted poses and the owner is sent no
  // self samples: selfDivergence is never written (_probe.mjs avatarRules), there is nothing to
  // settle, and this wait cost a minute to say "divergence undefined" twice (bake-9 sweep).
  await host.waitFor(`window.omw.state.clientAuthority === 'true' || window.omw.state.clientAuthority === 'false'`, STEP, 'the movement model is known');
  const wow = String(await host.eval("String(window.omw.state.clientAuthority||'')")) === 'true';
  if (!wow) for (const c of [host, guest]) {
    await c.waitFor('Number(window.omw.state.selfDivergence||999) < 10', 30_000, `${c.name} settled on its avatar after the walk`)
      .catch(async () => ctx.log(`  ${c.name} not settled: divergence ${await c.eval('window.omw.state.selfDivergence')}`));
  }
  // FIGHT: the s164 idiom -- a real sword, the stance, the use bit; the peer's avatar swings.
  await host.waitFor('Object.keys(JSON.parse(window.omw.state.netObjects||"{}")).length > 0', 120_000, 'the peer named a creature');
  await host.waitFor('Number(window.omw.state.puppetedActors||0) > 0', STEP, 'the cell is peer-held');
  const me = await poseOf(host);
  const probe = JSON.parse(await host.eval('window.omw.state.actorProbe||"{}"'));
  // On the GROUND: a cliff racer wheeling 1000 u overhead is the nearest mark in 2D and
  // unreachable in 3D (fresh10/11: the hop to it read as a 1254 u jump and the server, which
  // measures in three dimensions, refused it).
  const dist = (r) => { const p = probe[r]; return p && !p.dead && Math.abs(p.z - me.z) < 600 ? Math.hypot(p.x - me.x, p.y - me.y, p.z - me.z) : Infinity; }; // 3D, like the server; 600 keeps a rat on a rise and drops the racer
  // A STANDING mark. The client aims at its puppet of the mark, which lags the peer's real
  // position by a frame -- a scrib on the move at 43 u/s is ~130 u from where the avatar
  // swings (fresh30/31: 45 and 12 swings, not one landed; the two kills so far, fresh21 and
  // fresh25, were a forager and a rat that stood still). Read twice, prefer the mark that
  // moved least; it is a real kill either way, just an honest one.
  let netId, victim;
  for (let tryN = 0; tryN < 10; tryN++) {
    const first = JSON.parse(await host.eval('window.omw.state.actorProbe||"{}"'));
    await ctx.sleep(3_000);
    const second = JSON.parse(await host.eval('window.omw.state.actorProbe||"{}"'));
    for (const k of Object.keys(second)) probe[k] = second[k];
    const moved = (r) => first[r] && second[r] ? Math.hypot(second[r].x - first[r].x, second[r].y - first[r].y) : Infinity;
    const ranked = Object.entries(JSON.parse(await host.eval('window.omw.state.netObjects||"{}"')))
      .filter((e) => Number.isFinite(dist(e[1])) && e[1] !== 'scrib') // 487: 51 swings at 60 u never touched a scrib; every rat and forager died
      .sort((x, y) => ((dist(x[1]) > 800) - (dist(y[1]) > 800)) || (moved(x[1]) - moved(y[1])) || (dist(x[1]) - dist(y[1]))); // near first (fresh40: a standing forager 3000 u away won over the rat next door), then stillest
    // A FAR mark is not observed: its probe stops updating out of the client's view, so it
    // reads 'still' whatever it does (fresh47-49: a 3000 u 'standing' rat that wandered 400 u
    // between every hop). Come within 1200 u first, then judge it.
    // NOTHING BUT SCRIBS IN VIEW: go and look. Every mark the other runs found stood south of
    // the spawn (rats and foragers around y -53000..-55800); a scrib is never hittable (487)
    // and the fallback below took one after 24 s of waiting (fresh59).
    if (!ranked.length && tryN < 6) {
      ctx.log(`  no mark in view but scribs; roaming 1500 u south`);
      await hopTo(ctx, host, me.x, me.y - 1500, me.z);
      Object.assign(me, await poseOf(host));
      continue;
    }
    if (ranked.length && dist(ranked[0][1]) > 1200 && tryN < 6) {
      const q = probe[ranked[0][1]];
      ctx.log(`  nearest mark ${ranked[0][1]} is ${Math.round(dist(ranked[0][1]))} u away, too far to watch; coming to 800 u of it`);
      const k = 1 - 800 / dist(ranked[0][1]);
      await hopTo(ctx, host, me.x + (q.x - me.x) * k, me.y + (q.y - me.y) * k, me.z + (q.z - me.z) * k);
      Object.assign(me, await poseOf(host));
      continue;
    }
    if (ranked.length && moved(ranked[0][1]) < 30) { [netId, victim] = ranked[0]; ctx.log(`  mark: ${victim} ${Math.round(dist(victim))} u away, moved ${moved(victim).toFixed(0)} u in 3 s`); break; }
    ctx.log(`  no standing mark yet (${ranked.map((e) => `${e[1]} moved ${moved(e[1]).toFixed(0)}`).join(', ')}); waiting`);
    if (ranked.length && tryN === 9) [netId, victim] = ranked[0];
  }
  if (!victim) [netId, victim] = Object.entries(JSON.parse(await host.eval('window.omw.state.netObjects||"{}"'))).sort((x, y) => dist(x[1]) - dist(y[1]))[0] || [];
  assert.ok(Number.isFinite(dist(victim)), `no living named creature nearby (host at ${Math.round(me.x)},${Math.round(me.y)},${Math.round(me.z)}): ${JSON.stringify(Object.fromEntries(Object.entries(probe).map(([k, v]) => [k, { x: Math.round(v.x), y: Math.round(v.y), z: Math.round(v.z), dead: v.dead }])))}; netObjects ${await host.eval("window.omw.state.netObjects")}`);
  await guest.waitFor(`Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.actorProbe||"{}"), ${JSON.stringify(victim)})`, STEP, `the friend sees the ${victim} too`);
  await host.cmd(`equip:${WEAPON}:16`);
  await host.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(WEAPON)}) >= 0`, 15_000, 'the sword is in hand');
  // TRAIN, WITHIN THE LADDER. A production-shaped server refuses a +95 skill raise (playerstate.ts
  // stat_raise, #369) and the avatar then swings at the auto-chargen's skill 5: one hit in
  // twelve on a rat, none in forty on one that wanders (fresh46-63). The ladder allows +5 per
  // 10 s -- a trainer's session -- so raise Long Blade to 35, what a level-1 character with
  // it as a major skill starts with, one accepted step at a time.
  for (let v = 10; v <= 35; v += 5) { await host.cmd(`setskill:longblade:${v}`); await ctx.sleep(10_500); }
  await host.cmd('skillof:longblade');
  ctx.log(`  Long Blade trained to ${await host.eval('window.omw.state.skillOf')} within the raise ladder (server refusals so far: ${(gwLog().match(/stat_raise/g) || []).length})`);
  await ctx.sleep(3_000);
  await host.cmd('stance:weapon');
  await host.waitFor('window.omw.state.stance === "weapon"', 10_000, 'the sword is drawn');
  const p0 = await probeOf(host, victim);
  // A standing mark, so the legal hop approach (announced jumps of at most 700 u: this server
  // refuses a same-cell jump past 1024) is the reliable one.
  await hopTo(ctx, host, p0.x + 60, p0.y, p0.z + 8);
  // The replay model only: there the avatar walks to us and has to arrive before a swing counts.
  // Under the WoW model it is placed on our accepted poses, and hopTo waited on each leg.
  if (!wow) await avatarRules(ctx, host, 60_000, 'the avatar rules our pose beside the mark'); // _probe.mjs
  // NO STING (a production-shaped server refuses a relay hit anyway: combat_hit_refused): the
  // fight is REAL swings -- the pointer taken like a player takes it, W held to step up, the mouse
  // button held (_realfight.mjs swingUntil, the fight s109/s164/s198 have) -- and none is forwarded.
  await focus(host);
  const fwdBefore = String(await host.eval('String(window.omw.state.hitFwdCount||0)'));
  const deadExpr = `((JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(victim)}]||{}).dead === true)`;
  // THE FAR SIDE OF THE FIGHT, read where this world writes it. The world and its peer were
  // spawned by the gateway, not by the harness, so their lines are in the gateway's output
  // (ctx.peerLogTail and ctx.serverLogTail are the harness's own idle server here): the
  // peer's '[mp] avatar use press:' (avatar.lua: the avatar's use control rose, i.e. the
  // host's press reached the body that fights) and the server's world.kill for the record.
  // OT3-637: this step used to hold every swing until selfDivergence -- the owner's mirror of
  // its avatar's distance -- read under 60 u. Under the WoW model that mirror is never written
  // (the owner gets a self sample only for a refused move, OT3-300/OT3-635), the `|| 999`
  // default stood in for it, and the loop said "body 999 u from its avatar; waiting" for
  // eight minutes without one swing (bake-9 sweep, both attempts) while the avatar stood
  // where the host was and the forager bit it.
  const worldLog = () => String(ctx.childLogTail('gateway', 1_000_000)).split('\n');
  const killsOf = () => worldLog().filter((l) => l.includes('"event":"world.kill"')
    && l.toLowerCase().includes(`"refid":${JSON.stringify(String(victim).toLowerCase())}`)).length;
  const pressesOf = () => worldLog().filter((l) => l.includes('[mp] avatar use press:')).length;
  const kills0 = killsOf(), presses0 = pressesOf();
  // Dead on the host's screen, or dead by the server's word: the probe is keyed by RECORD and
  // shows one body of it, which with two foragers in view need not be the one that fell.
  const dead = async () => (await host.eval(deadExpr)) === true || killsOf() > kills0;
  let swings = 0, snaps = 0, rounds = 0, died = false, hostFell = false;
  for (const by = Date.now() + 480_000; Date.now() < by && !died && !hostFell;) {
    // A mark that wandered far is approached in LEGAL hops first: swingUntil's own snap goes
    // straight beside the mark, and past 1024 u this server refuses that as a teleport.
    const [t, at] = [await probeOf(host, victim), await poseOf(host)];
    const off = t ? Math.hypot(t.x - at.x, t.y - at.y, t.z - at.z) : 0;
    if (off > 700) {
      ctx.log(`  the ${victim} is ${Math.round(off)} u off; hopping to it`);
      await hopTo(ctx, host, t.x + 60, t.y, t.z + 8);
      continue;
    }
    const round = await swingUntil(ctx, host, async () => (await probeOf(host, victim)) || null, dead,
      { reach: REACH, budgetMs: Math.max(10_000, Math.min(120_000, by - Date.now())) });
    swings += round.swings; snaps += round.snaps; died = round.done; hostFell = round.died === true;
    // Two minutes of swings and it stands: come in again at ANOTHER range. The melee test is a
    // cone from the head along the aim, and a low creature can sit outside it up close (fresh50:
    // fifty dry swings at a forager from 60 u; the hits of fresh32/34 came at 101-111 u).
    if (!died && !hostFell && round.swings > 0 && Date.now() < by) {
      const q = await probeOf(host, victim);
      const range = [110, 90, 130][rounds++ % 3];
      ctx.log(`  ${round.swings} swings and the ${victim} stands (hp ${q?.hp ?? '?'}); coming in again at ${range} u`);
      if (q) await hopTo(ctx, host, q.x + range, q.y, q.z + 8).catch((e) => ctx.log(`  (that approach did not land: ${String(e.message).split('\n')[0]})`));
    }
  }
  const presses = pressesOf() - presses0;
  ctx.log(`  ${swings} real swing(s), ${snaps} snap(s) beside the mark; ${presses} press(es) reached the host's avatar on the peer; dead=${died}`);
  assert.ok(died, `the ${victim} never died after ${swings} real swings (${presses} of the presses reached the host's avatar on the peer${hostFell ? '; the host itself died in the fight' : ''})`);
  // THE SERVER'S WORD for it, and the peer's for how: the avatar swung (the owner's copy sent
  // no hit of its own), the peer reported the death, the world recorded it.
  for (const until = Date.now() + STEP; killsOf() <= kills0 && Date.now() < until;) await ctx.sleep(500);
  assert.ok(killsOf() > kills0, `the ${victim} reads dead on the host's screen but the world recorded no death of it (no world.kill in the world's log)`);
  assert.ok(presses > 0, `the ${victim} died, but no press of the host's reached its avatar on the peer (no '[mp] avatar use press:' in the world's log during ${swings} swings): something else killed it`);
  assert.equal(String(await host.eval('String(window.omw.state.hitFwdCount||0)')), fwdBefore, 'the owner sent no hit of its own during the fight');
  // ON THE FRIEND'S SCREEN TOO. With one body of the record in view the probe row is that body.
  // With several, each client's row is whichever it listed first (actors.lua: first wins by
  // record), which may be a living twin: then the friend's proof is the corpse itself, which
  // only a dead body opens as (the loot step below).
  const friendSaw = await guest.waitFor(deadExpr, STEP, "the creature is dead on the friend's screen too").then(() => true, (e) => e);
  if (friendSaw !== true) {
    const row = JSON.parse(await guest.eval('window.omw.state.actorProbe||"{}"'))[victim];
    if (!(row && row.n > 1)) throw friendSaw;
    ctx.log(`  the friend's probe shows another of the ${row.n} ${victim}s in view (alive); the corpse it opens below is the proof`);
  }
  ctx.log(`ok: the peer's ${victim} killed with ${swings} real swing(s)`);

  // LOOT, PER CHARACTER (OT3-82, worldstate.ts containerView): every corpse is looted from the
  // character's own copy of it. Both open the same corpse and find the same roll; what one puts
  // in or takes out never shows in the other's. This step used to have the friend take what the
  // host put in -- a wait that can only time out now (s198 asserts the opposite, and passes).
  // THE HOST'S OWN CLOTHES, a content record. The equiptest helmet is a local `Generated:` record
  // the server never registers, and in a retail world the peer reads that id as one of ITS
  // generated records -- an avatar NPC: "Object Generated:0x10 of type NPC can not be placed into
  // a container", the put never lands (Jenkins #225). Player-made items do register and travel by
  // net id (s31, s153); s175 moves clothes for the same reason.
  await host.waitFor(`(window.omw.state.equippedIds||"").split(",").some(function(id){ return id && id !== ${JSON.stringify(WEAPON)} && !/^Generated:/.test(id); })`, 30_000, 'the host wears something of its own');
  const itemId = (await host.eval('window.omw.state.equippedIds')).split(',').find((id) => id && id !== WEAPON && !/^Generated:/.test(id));
  // WHICH net object is the corpse: the kill is tracked by RECORD ('rat'), and the world holds several of a kind
  // (#191: four rats, netId was the first ranked one, the swings killed another -- containers [] on a live rat).
  // Ask each net object of that record to open; only the dead one registers as a container.
  const sameKind = Object.entries(JSON.parse(await host.eval('window.omw.state.netObjects||"{}"'))).filter((e) => e[1] === victim).map((e) => e[0]);
  let opened = false; // opened ONCE: a second chest:open of the same corpse re-arms its watch and the put never lands
  for (const id of [netId, ...sameKind.filter((k) => k !== netId)]) {
    await host.cmd(`chest:open:${id}`);
    const got = await host.waitFor(`Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.containerItems||"{}"), "n:${id}")`, sameKind.length > 1 ? 6_000 : STEP, 'a corpse registered').then(() => true).catch(() => false);
    if (got) { netId = id; opened = true; break; }
  }
  if (!opened) await host.cmd(`chest:open:${netId}`);
  try {
    await host.waitFor(`Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.containerItems||"{}"), "n:${netId}")`, STEP, 'the corpse registered as a container');
  } catch (e) {
    // WHAT THE HOST SAW (#188: red here, s111 loots the same way and passed): the net objects it knows, the
    // containers it holds, and the container/chest lines of its own log -- the last 25 log lines were weather.
    const NL = String.fromCharCode(10);
    ctx.log(`  net ${netId} objects: ${await host.eval('window.omw.state.netObjects')}`);
    ctx.log(`  containers: ${await host.eval('window.omw.state.containerItems')}`);
    const cl = (host.logTail ? host.logTail(2000) : '').split(NL).filter((l) => /\[mp\].*(ontainer|hest|OpenContainer|ObjectContainer|corpse)/i.test(l)).slice(-10);
    ctx.log('  host [mp] container lines: ' + (cl.length ? cl.join(' || ') : '(none)'));
    throw e;
  }
  await host.cmd(`chest:put:${itemId}`);
  await host.waitFor(corpseHas(netId, itemId, 1), STEP, "the host's copy of the corpse holds the host's item");
  const registered = `Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.containerItems||"{}"), "n:${netId}")`;
  await guest.cmd(`chest:open:${netId}`);
  await guest.waitFor(registered, STEP, 'the friend opened the same corpse (so it is dead on the friend\'s screen too)');
  await ctx.sleep(3_000); // a put that WAS relayed would have arrived by now
  const corpseOf = async (c) => JSON.parse(await c.eval('window.omw.state.containerItems||"{}"'))[`n:${netId}`] || {};
  const friendView = await corpseOf(guest);
  ctx.log(`  the corpse on the host: ${JSON.stringify(await corpseOf(host))}; on the friend: ${JSON.stringify(friendView)}`);
  assert.ok(!friendView[itemId], `the host's put showed up in the friend's copy of the corpse (loot is per character, OT3-82): ${JSON.stringify(friendView)}`);
  const rolled = Object.keys(friendView).find((id) => id !== itemId && friendView[id] > 0);
  if (!rolled) {
    // note:, not SKIP -- everything else here ran and asserted.
    ctx.log(`  note: the ${victim}'s roll was empty; the both-take-the-same-loot branch was not exercised (s198 covers it)`);
  } else {
    // The take a player makes (OT3-602): the '*' form is the window's click -- a native move out
    // of the corpse with the container watch armed, reported as a take and undone if the server
    // refuses it. Re-open first: the watch chest:open armed lasts 15 s (objects.lua).
    const had = { host: await countOf(host, rolled), friend: await countOf(guest, rolled) };
    for (const c of [host, guest]) await c.cmd(`chest:open:${netId}`);
    await ctx.sleep(2_000);
    for (const c of [host, guest]) await c.eval("window.omw.state.chestTakeAll = ''; 'cleared'");
    await Promise.all([host.cmd(`chesttake:${netId}:${rolled}*`), guest.cmd(`chesttake:${netId}:${rolled}*`)]);
    for (const c of [host, guest]) {
      await c.waitFor(`String(window.omw.state.chestTakeAll||'') !== ''`, STEP, `${c.name}'s take of ${rolled} answered`);
      const res = String(await c.eval('window.omw.state.chestTakeAll'));
      assert.ok(/=[1-9]/.test(res), `${c.name}'s copy of the corpse had no ${rolled} to take (chestTakeAll "${res}")`);
    }
    let now = had;
    for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) {
      now = { host: await countOf(host, rolled), friend: await countOf(guest, rolled) };
      if (now.host > had.host && now.friend > had.friend) break;
    }
    // A refused take is undone a round trip later (MP_ContainerOpResult): it must still be there.
    await ctx.sleep(4_000);
    now = { host: await countOf(host, rolled), friend: await countOf(guest, rolled) };
    ctx.log(`  both took ${rolled}: the host ${had.host}->${now.host}, the friend ${had.friend}->${now.friend}`);
    assert.ok(now.host > had.host && now.friend > had.friend, `each looter must get their own ${rolled} (the host ${had.host}->${now.host}, the friend ${had.friend}->${now.friend})`);
  }
  ctx.log('ok: looted the kill, each from their own copy of the corpse');

  // DIE AND RESPAWN. Stock rules: where you fell, health restored (no respawn point set).
  // WHO IS TOLD (OT3-176, ccd77309): '<name> has fallen.' goes to the victim, the victim's party and
  // the victim's cell -- never server-wide, and a friend is not a party. The seabed is two cells from
  // the host, so the host is told only as a party member (OT3-524: s131 waited 300 s on a line the
  // server never sends a friends-only host). Two friends playing together form a party first, the
  // way a player asks to hear of a friend's death; the party also holds the body downed for 30 s
  // (respawn.ts DOWNED_MS) before the respawn.
  await host.eval("window.omw.state.socialResult = ''; 'cleared'");
  await host.cmd(`social:PartyInvite:${GUEST_HANDLE}`);
  await host.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'PartyInvite'`, STEP, 'the party invite is answered');
  const partyRes = JSON.parse(await host.eval('window.omw.state.socialResult'));
  assert.ok(partyRes.ok, `PartyInvite refused: ${partyRes.detail}`);
  await guest.waitFor(`JSON.parse(window.omw.state.partyInvites||'[]').length > 0`, STEP, 'the friend gets the party invite');
  await guest.cmd(`social:PartyAccept:${JSON.parse(await guest.eval("window.omw.state.partyInvites||'[]'"))[0].acct}`);
  for (const c of [host, guest]) await c.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length === 2`, STEP, `${c.name} sees a party of two`);
  ctx.log('ok: host and friend are a party');
  await guest.waitFor('Number(window.omw.state.hp||"0") > 0', STEP, 'the friend has health');
  // LATCH the death on the host: stock rules respawn where you fell with health restored, so
  // a body held under drowns again every ~25 s (fresh25: six player.death in three minutes)
  // and the puppet's dead flag is true only for a moment between them -- a poll misses it.
  // A JS watcher on the host's page catches the moment; the guest lets go of the hold as
  // soon as it has died once.
  // A NEW '<name> has fallen.', counted from here: a creature can kill the friend during the fight
  // above (bake-9 sweep: the forager did, twice, while the host stood waiting), and that line --
  // told to the friend and to the host as someone in the same cell -- is still in both chat logs.
  const fallenN = `(String(window.omw.state.chatLog||"").split(${JSON.stringify(GUEST_HANDLE + ' has fallen')}).length - 1)`;
  const fellBefore = { host: Number(await host.eval(fallenN)), guest: Number(await guest.eval(fallenN)) };
  await host.eval(`window.__guestDied = false; clearInterval(window.__guestDiedTimer); window.__guestDiedTimer = setInterval(function(){ try { if (${puppetOf(guestId)}.dead === true) window.__guestDied = true; } catch (e) {} }, 200); 'armed'`);
  await guest.eval(`window.__iDied = false; clearInterval(window.__iDiedTimer); window.__iDiedTimer = setInterval(function(){ try { if (Number(window.omw.state.hp||'1') <= 0) window.__iDied = true; } catch (e) {} }, 200); 'armed'`);
  const under = new Date().toISOString();
  await drown(guest, ctx, 180_000);
  const fell = await poseOf(guest);
  await guest.waitFor('window.__iDied === true', 240_000, 'the friend drowned (own bar hit 0)');
  await guest.cmd('walk:0,0,1'); // stop holding the body under
  // ...IF the host can see it: the seabed is two cells from the host, outside its interest
  // radius, so the host holds no puppet of the friend and nothing announces a death out of
  // view (fresh32: five player.death on the server, the host none the wiser; backlog 486).
  const hostHasPuppet = await host.eval(`Number.isFinite(${puppetOf(guestId)}.x)`);
  if (hostHasPuppet) await host.waitFor('window.__guestDied === true', 120_000, 'the host sees the friend drown');
  else ctx.log('  the host holds no puppet of the friend at the seabed (two cells away): the death is out of view, by design; verified on the friend\'s own screen');
  // OUT OF VIEW OR NOT, THE HOST IS TOLD (486): the respawn plugin says '<name> has fallen.' to the
  // victim, the party and the cell (OT3-176); the host is in the party. The chat log, not the last
  // line: anything said since overwrites it.
  await guest.waitFor(`${fallenN} > ${fellBefore.guest}`, 60_000, 'the friend is told it fell');
  await host.waitFor(`${fallenN} > ${fellBefore.host}`, 60_000, 'the host (party) is told the friend died');
  ctx.log('ok: the friend and the host (party) were told the friend fell, in chat');
  await guest.waitFor('Number(window.omw.state.hp||"0") > 0', 90_000, 'health restored by the respawn (after the 30 s downed window)');
  await settledAfterRespawn(ctx, guest, { ms: 8_000 }); // not longer: a body that sinks is under water
  ctx.log(`  this death got ${String(ctx.childLogTail('gateway', 200_000)).split('\n').filter((l) => l.includes('"respawn.sent"') && (/"ts":"([^"]+)"/.exec(l)?.[1] ?? '') > under).length} respawn(s) from the server (one is right, finding 2807)`);
  { const [sx, sy, sz] = SPOT.split(',').map(Number); await hopTo(ctx, guest, sx, sy, sz, { tries: 3 }); } // out of the water before it drowns again (stock rules respawn in place)
  assert.equal(await guest.eval('window.omw.state.state'), 'Joined', 'dying keeps the friend connected');
  await host.waitFor(`${puppetOf(guestId)}.dead !== true`, STEP, 'the host sees the friend get up');
  assert.match(gwLog(), /respawn.sent.*"via":"surfaced"/, 'the world logged the respawn under the stock rule for a drowning: surfaced (485), not the seabed'); // where-you-fell below an exterior's water comes back at the surface
  ctx.log(`ok: the friend drowned at z=${fell.z.toFixed(0)} and respawned`);

  // RELOG (F5): the page reloads and rejoins the same world as the same character, from what a
  // player's tab holds and nothing else: the boot fragment minus its single-use ticket
  // (sessionStorage omwmp:bootfrag, put back by index.html when the reloaded URL is bare), the
  // parked resume token (omwmp:resume), and the locker session in that fragment, from which the
  // page mints a fresh ticket in case the resume is refused. SAID BEFORE THE RELOAD, so a tab
  // that cannot come back fails here in a second and names what it lacks.
  const tab = JSON.parse(await guest.eval(`JSON.stringify({ path: location.pathname, search: location.search, hash: (location.hash || '').length,
    frag: String(sessionStorage.getItem('omwmp:bootfrag') || '').split('&').filter(Boolean).map(function(kv){ return kv.split('=')[0]; }),
    hashNew: /[#&]mpnew=1/.test(location.hash || ''), resume: !!sessionStorage.getItem('omwmp:resume') })`));
  ctx.log(`  the friend's tab before F5: ${tab.path}${tab.search}, hash ${tab.hash} chars, saved fragment [${tab.frag.join(' ')}], resume token ${tab.resume ? 'parked' : 'none'}`);
  assert.equal(tab.search, '', `the friend's tab still carries a query (${tab.search}): index.html restores the saved fragment only on a bare URL, so this reload would boot single player`);
  assert.ok(tab.hash > 0 || (tab.frag.includes('mp') && tab.frag.includes('mpchar')), `the friend's tab holds no saved boot fragment naming the world and the character (omwmp:bootfrag: [${tab.frag.join(' ')}]): a reload has nothing to rejoin with`);
  assert.ok(!tab.frag.includes('mpnew') && !tab.hashNew, `the tab still says mpnew (saved fragment: ${tab.frag.includes('mpnew')}, address bar: ${tab.hashNew}): a reload would run character creation again on a finished character (index.html drops it when chargenDone is mirrored)`);
  assert.ok(tab.resume || tab.frag.includes('mplocker'), 'the tab holds neither a resume token nor a locker session: a reload cannot sign in');
  await guest.reload(); // the harness's F5: Page.reload, back once the new document has loaded (fresh46/51: an eval sent into the re-fetch was never answered and waitFor sat on it for 300 s)
  // 300 s at most, whatever the box's join budget: the game data is cached in this tab's store
  // (the first join took under half a minute), and awaitJoined ends at once on a boot that
  // cannot join.
  await awaitInWorld(ctx, guest, 'the friend after F5', Math.min(300_000, Number(process.env.JOIN_TIMEOUT_MS || 300_000)));
  assert.equal(await guest.eval('String(window.omw.state.profileUsername||"")'), GUEST_HANDLE, 'the reload came back as the same account');
  await host.waitFor(`${rowOf(GUEST_HANDLE)}.id !== undefined`, STEP, 'the host sees the friend back');
  const guestId2 = String(await guest.eval('window.omw.state.playerId'));
  ctx.log(`ok: F5 relog (player id ${guestId} -> ${guestId2}, by ${await guest.eval('String(window.omw.state.authPath||"?")')})`);

  // THE FIRST PLAYER BLIPS AND RETURNS. The transport drops (a wifi blip); the
  // client's own redial brings them back in seconds and the friend plays on undisturbed
  // (v1 armed an owner grace here, 90 s, after which the friend was sent home; gone, OT3-31). A full page reload cannot fit inside the grace on a
  // SwiftShader box, which is why the blip is the transport and not the tab.
  // The friend has just rebooted: its first minute is cell streaming in frames that run for
  // tens of seconds, and a chat line broadcast into that reads late (fresh53: told nothing in
  // 30 s while its console showed the cells still loading). Let its frames flow first.
  // Under the WoW model selfDivergence is never written (avatarRules, _probe.mjs); a re-written
  // pose mirror (player.lua, every POSE_MIRROR_INTERVAL) is the friend's frames flowing.
  if (String(await guest.eval("String(window.omw.state.clientAuthority||'')")) === 'true') {
    await guest.eval("if (window.omw.state) window.omw.state.pose = null; 'cleared';");
    await guest.waitFor('typeof window.omw.state.pose === "string"', 120_000, "the friend's frames flow again after the F5");
  } else {
    await guest.eval("if (window.omw.state) window.omw.state.selfDivergence = null; 'cleared';");
    await guest.waitFor('typeof window.omw.state.selfDivergence === "string" && Number(window.omw.state.selfDivergence) < 100', 120_000, "the friend's frames flow again after the F5");
  }
  const dropped = Date.now();
  await host.cmd('netdrop');
  // Back inside the grace, by whichever road: the in-place redial on the parked resume token
  // (reconnectTotal > 0, the 3 s road) or the page's fresh-ticket rescue (a reboot; fresh64
  // took it and was back in 25 s as a new player id). The outcome is what the friend feels;
  // which road the client took is logged and tracked (backlog 491).
  const hostId0 = String(await host.eval('window.omw.state.playerId'));
  const road = [];
  for (const by = Date.now() + 120_000; Date.now() < by;) {
    let st = null; try { st = JSON.parse(await host.eval('JSON.stringify({ s: window.omw.state.state, a: window.omw.state.authPath, e: window.omw.state.lastError, r: window.omw.state.reconnectTotal, id: window.omw.state.playerId })')); } catch (e) { st = { s: 'navigating' }; }
    const line = `${st.s}/${st.a || '-'}/${st.e || '-'}/r${st.r || 0}/id${st.id || '-'}`;
    if (road[road.length - 1] !== line) road.push(line);
    if (st.s === 'Joined' && (Number(st.r || 0) > 0 || String(st.id) !== hostId0)) break;
    await ctx.sleep(1_000);
  }
  ctx.log(`  the host's road back: ${road.join(' -> ')}`);
  await host.waitFor('window.omw.state.state === "Joined"', 30_000, 'the host is back in the world');
  assert.ok(Date.now() - dropped < 90_000, `the host came back inside the grace (${((Date.now() - dropped) / 1000).toFixed(0)} s)`);
  assert.equal(await guest.eval('window.omw.state.state'), 'Joined', 'the friend stayed in the world through the blip');
  await guest.waitFor(`${rowOf(HOST_HANDLE)}.id !== undefined`, STEP, 'the friend sees the host again');
  ctx.log(`ok: the host dropped and was back in ${((Date.now() - dropped) / 1000).toFixed(0)} s`);

  // BOTH EXIT, the friend first (a deliberate leave), then the host.
  await guest.eval('window.__omwExitToLauncher(); "bye"');
  await guest.waitFor(`/^\\/(join|launcher\\.html)$/.test(location.pathname) && ${shown('cs-bd')}`, 60_000, 'the friend is back on the tiles');
  await host.waitFor(`${rowOf(GUEST_HANDLE)}.id === undefined`, STEP, 'the host sees the friend leave');
  await host.eval('window.__omwExitToLauncher(); "bye"');
  await host.waitFor(`/^\\/(join|launcher\\.html)$/.test(location.pathname) && ${shown('cs-bd')}`, 60_000, 'the host is back on the tiles');
  await host.waitFor("document.querySelectorAll('.cs-tile:not(.new)').length === 1", STEP, "the host's character is on the tiles for next time");
  const by = Date.now() + STEP;
  let empty = false;
  while (Date.now() < by && !empty) {
    const w = (await api.get('/overview')).body?.world; // OT3-64: one world card, no /games
    empty = !w || !w.up || w.playerCount === 0;
    if (!empty) await ctx.sleep(1_000);
  }
  assert.ok(empty, 'every world is empty after both exits');

  // ===================================================================== 7. THE LOG
  phase(7, 'nothing in the server log a stranger would have to google');
  const log = gwLog() + '\n' + (existsSync(join(dataDir, 'logs', 'server.log')) ? readFileSync(join(dataDir, 'logs', 'server.log'), 'utf8') : '');
  for (const bad of [/BAD_[A-Z_]+/, /conn\.cell_change_refused/, /simpeer\.crashed/, /players\.flush_failed/, /gateway\.crash/, /world\.crashloop/]) {
    const m = log.match(bad);
    assert.ok(!m, `the server log carries ${bad}: ${log.split('\n').find((l) => bad.test(l))}`);
  }
  // SETUP MODE IS THE FIRST BOOT'S, AND ONLY ITS. v2's gateway starts the one world at boot, and on
  // the empty data dir that world says what it is missing (server.setup_mode: "game data directory
  // is empty", the line the wizard's files step answers) -- by design, once. This list used to
  // refuse the line anywhere in the log, which fails every v2 run that gets this far (bake-9
  // sweep: it is in the first boot's output both times). What must hold: the world the RESTART
  // started is not in setup mode.
  const live = gwLog().split('\n');
  const restartAt = live.findIndex((l) => l.includes('"event":"gateway.restart_requested"'));
  assert.ok(restartAt >= 0, 'the restart is in the log');
  const stillSetup = live.slice(restartAt).find((l) => l.includes('"event":"server.setup_mode"'));
  assert.ok(!stillSetup, `after the wizard and the restart the world is still in setup mode: ${stillSetup}`);
  for (const c of [host, guest]) assert.equal(c.luaErrors().length, 0, `${c.name}: Lua errors:\n${c.luaErrors().slice(0, 5).join('\n')}`);
  ctx.log('PASS: a stranger can host this -- empty dir, wizard, restart, launcher sign-in, a session with a friend, clean logs');
}
