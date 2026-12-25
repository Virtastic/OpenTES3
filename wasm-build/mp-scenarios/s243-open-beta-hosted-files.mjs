// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s243: THE OPEN BETA. NO INVITE, NO UPLOAD: A NEVER-INVITED ACCOUNT BOOTS ON THE HOSTED FILES
// AND REACHES THE WORLD (OT3-1011; maintainer 2026-11-30, the uncapped beta of OT3-161).
//
// With [login] requireInvite = false a new account is never marked invited, so [content]
// serveToInvited never reached it and every newcomer met the ESM upload wizard. [content]
// serveToAll hands the hosted files to every signed-in account. This drives the real path:
//
//   SERVER   -> s241's server (its own gateway on 18700, the stub Discord on 18791, the setup
//               wizard with registration "open"), plus [content] serveToAll = true. NO
//               [locker] esmHashes: an upload could only be accepted with genuine retail hashes,
//               so a newcomer who reaches the world got there without one.
//   ADVERT   -> /auth/providers: inviteRequired false, hostedFiles "all".
//   TEXT     -> the /play front door says "No invite code and no upload" under "What you need"
//               and beside the buttons, with no invite field; the chooser's arrivals notice ("/")
//               says no invite and nothing to upload. Neither says "bring your invite".
//   NEWCOMER -> "Continue with Discord" and the onboarding handle (s241's signUp, which also
//               answers the launcher's HEAD probe 404 so the game page runs the locker gate a real
//               newcomer meets); the game page gets /locker/needed owned + grant "all", never
//               shows the upload wizard (#lkwiz), reboots onto mwdata=1 and JOINS the world.
//   SERVER'S VIEW -> the account is NOT invited, /locker/needed says grant "all" for its
//               session, and the hosted manifest answers 200 for it.
//
// STANDALONE, like s170 and s241: run it through ci/jenkins/run-fresh-install.sh with
// FRESH_SCENARIO=s243 (same port, 18700, and OPENMW_MP_UPSTREAM). Written without a run.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { adminApi, withRunConfig } from './_gateway.mjs';
import { GW_PORT, OWNER, PLAY, bootGateway, onGamePage, shown, signUp, startIdp, waitHttp } from './s241-new-player-to-friend.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const IDP_PORT = 18791; // s241's stub Discord (startIdp listens there)
const STEP = 30_000;
export const standalone = true;
export const timeoutMs = 30 * 60_000;
export const windowSize = '1280,720';

/** The sim peer signs in as a real account (core/simpeer.ts peerAccountName: 'simpeer-' + its key;
 *  connection.ts handleRegister lets it register on any server), so on this production-shaped
 *  stack the dashboard lists 'simpeer-world' beside the people. The first run (88b3e8a1) counted
 *  it: "exactly the newcomer signed up", 2 !== 1, with the newcomer correctly listed. */
export const PEER_ACCOUNT = /^simpeer-/i;

/** The accounts a PERSON made: neither the wizard's owner nor a sim peer's system account. */
export function peopleSignedUp(accounts, ownerName) {
  return (accounts ?? []).filter((a) => a.name.toLowerCase() !== ownerName.toLowerCase() && !PEER_ACCOUNT.test(a.name));
}

export default async function run(ctx) {
  const mwdata = join(ROOT, 'play', 'mwdata');
  if (!process.env.OMW_SIM_PEER_BIN || !existsSync(process.env.OMW_SIM_PEER_BIN)) { ctx.log('SKIP: no sim peer binary (OMW_SIM_PEER_BIN)'); return; }
  if (!existsSync(join(mwdata, 'Morrowind.esm'))) { ctx.log('SKIP: no retail data under play/mwdata'); return; }
  if (process.env.OPENMW_MP_UPSTREAM !== `127.0.0.1:${GW_PORT}`) {
    ctx.log(`SKIP: OPENMW_MP_UPSTREAM must point the play server at this scenario's gateway (127.0.0.1:${GW_PORT}); run it through ci/jenkins/run-fresh-install.sh with FRESH_SCENARIO=s243`);
    return;
  }
  const dataDir = process.env.OMW_FRESH_DATA || mkdtempSync(join(tmpdir(), 'omw-s243-'));
  if (process.env.HARNESS_ATTEMPT === '2' && process.env.OMW_FRESH_DATA) {
    for (const f of readdirSync(dataDir)) rmSync(join(dataDir, f), { recursive: true, force: true });
  }
  ctx.syncPeerScripts();
  const gwBase = `http://127.0.0.1:${GW_PORT}`;
  const tag = String(ctx.runId).replace(/[^a-z0-9]/gi, '').slice(-6);
  const idp = startIdp(ctx);
  try {
    // --- the server: the operator's game files in place, the stub Discord, open sign-up with
    // the grant. No esmHashes (see the header).
    symlinkSync(mwdata, join(dataDir, 'gamedata'));
    writeFileSync(join(dataDir, 'config.toml'), withRunConfig([
      '[auth.discord]', 'enabled = true', 'clientId = "s241-client"', 'clientSecret = "s241-secret"',
      `redirectUri = "${PLAY}/auth/discord/callback"`, `issuer = "http://127.0.0.1:${IDP_PORT}"`, '',
      '[locker]', `publicBase = "${PLAY}"`, '',
      '[content]', 'serveToAll = true', '',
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
      serverName: `Open beta ${tag}`, storage: 'local', domainVerified: '',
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
    // The owner's session died with the old process (s170: "sessions do not outlive the
    // process"): sign in again, or the server's-view read of /accounts below answers 401.
    const login = await api.post('/login', OWNER);
    assert.equal(login.status, 200, `the owner signs in again after the restart (${login.status}: ${JSON.stringify(login.body)})`);
    api.token = login.body.token;

    // --- ADVERT: what the pages read.
    const prov = await (await fetch(`${gwBase}/auth/providers`)).json();
    ctx.log(`/auth/providers: ${JSON.stringify(prov)}`);
    assert.ok((prov.providers || []).includes('discord'), `Discord is offered: ${JSON.stringify(prov)}`);
    assert.equal(prov.allowRegistration, true, 'open sign-up');
    assert.equal(prov.inviteRequired, false, 'no invite code');
    assert.equal(prov.hostedFiles, 'all', `every signed-in account gets the hosted files: ${JSON.stringify(prov)}`);

    // --- TEXT: the front door (/play, the gateway's page) and the chooser's arrivals notice.
    const door = await ctx.launchClient('door', '', {
      url: `${gwBase}/play`, noAuto: true, expectStuckLoading: true,
      waitExpr: `!!document.querySelector('a.prov') && /No invite code/.test((document.getElementById('needPapers')||{}).textContent||'')`,
      waitWhat: 'the front door drew its buttons and its "What you need"' });
    const d = JSON.parse(await door.eval(`JSON.stringify({
      need: (document.getElementById('needPapers')||{}).textContent || '',
      note: (document.getElementById('note')||{}).hidden ? '' : ((document.getElementById('note')||{}).textContent || ''),
      inputs: [...document.querySelectorAll('input')].map((i) => i.id + '|' + i.name),
      age: (document.getElementById('age')||{}).textContent || '' })`));
    ctx.log(`front door: ${JSON.stringify(d)}`);
    assert.match(d.need, /No invite code and no upload/, `"What you need" must say no invite and no upload: ${d.need}`);
    assert.match(d.note, /no invite code, nothing to upload/, `the note beside the buttons: "${d.note}"`);
    assert.deepEqual(d.inputs.filter((i) => /invite/i.test(i)), [], 'an open server asks for no invite code');
    assert.match(d.age, /13 or older/, 'the stated minimum age is unchanged (DECISIONS-V2 OT3-425)');
    await door.eval(`location.href = ${JSON.stringify(`${PLAY}/`)}; 'nav'`);
    await door.waitFor(`location.pathname === '/' && /nothing to upload/.test((document.getElementById('nt-papers')||{}).textContent||'')`,
      STEP, 'the chooser\'s arrivals notice read /auth/providers');
    const papers = String(await door.eval(`(document.getElementById('nt-papers')||{}).textContent||''`));
    ctx.log(`arrivals notice: ${papers}`);
    assert.doesNotMatch(papers, /bring your invite/i, `the notice still asks for an invite: ${papers}`);
    ctx.log('ok: the front door and the arrivals notice say no invite and no upload');

    // --- NEWCOMER: sign up, never see the upload wizard, boot the hosted copy, join the world.
    const NEWBIE = `open${tag}`;
    const newbie = await signUp(ctx, idp, 'newbie', { id: `s243${tag}1`, username: `open_${tag}` }, NEWBIE);
    await newbie.waitFor(onGamePage, 120_000, 'the launcher handed off to the game page');
    await newbie.waitFor(`/mwdata=1/.test(location.hash + ' ' + (window.__omwBootFrag || '')) || ${shown('lkwiz')}`, 120_000,
      'the locker gate answered (the hosted copy, or the upload wizard)');
    assert.equal(await newbie.eval(shown('lkwiz')), false, 'a never-invited account on an open beta must not be asked to upload');
    await newbie.waitFor(`/mwdata=1/.test(location.hash + ' ' + (window.__omwBootFrag || ''))`, 120_000, 'the game reboots onto the server\'s copy');
    ctx.log('ok: no upload wizard; the game rebooted onto the hosted copy (mwdata=1)');
    await newbie.waitFor('window.omw.state.state === "Joined"', 420_000, 'newbie: Joined the world on the hosted files');
    await newbie.waitFor("(function(){var el=document.getElementById('loading');return !el || el.classList.contains('hide') || el.style.display === 'none';})()",
      120_000, 'newbie: the loading screen cleared');
    const pose = JSON.parse(String(await newbie.eval('window.omw.state.pose||"{}"')) || '{}');
    ctx.log(`newbie: joined at ${JSON.stringify(pose)}`);
    assert.ok(Number.isFinite(pose.x) && Number.isFinite(pose.y), `the newcomer stands in the world: ${JSON.stringify(pose)}`);

    // --- SERVER'S VIEW: not invited, granted by serveToAll, the hosted manifest served.
    const accounts = await api.get('/accounts');
    assert.equal(accounts.status, 200, `the dashboard lists the accounts (${accounts.status}: ${JSON.stringify(accounts.body).slice(0, 300)})`);
    const all = accounts.body?.accounts ?? [];
    ctx.log(`accounts: ${JSON.stringify(all.map((a) => ({ name: a.name, username: a.username, invited: a.invited })))}`);
    const listed = peopleSignedUp(all, OWNER.name);
    assert.deepEqual(listed.map((a) => String(a.username ?? '').toLowerCase()), [NEWBIE.toLowerCase()],
      `exactly the newcomer signed up, under the handle it took: ${JSON.stringify(listed.map((a) => [a.name, a.username]))}`);
    assert.equal(listed[0].invited, false, 'the newcomer never redeemed an invite');
    // The page keeps its locker session in memory (index.html __omwLockerToken); the address bar
    // may already be scrubbed of it.
    const token = String(await newbie.eval(
      `window.__omwLockerToken || decodeURIComponent((/[#&]mplocker=([^&]+)/.exec(location.hash)||[])[1]||'')`));
    assert.ok(token, 'the game page holds its locker session');
    const needed = await (await fetch(`${gwBase}/locker/needed`, { headers: { authorization: `Bearer ${token}` } })).json();
    assert.equal(needed.owned, true, `/locker/needed: ${JSON.stringify(needed)}`);
    assert.equal(needed.grant, 'all', `the grant is serveToAll's: ${JSON.stringify(needed)}`);
    assert.equal((await fetch(`${gwBase}/mwdata-manifest.json`, { headers: { authorization: `Bearer ${token}` } })).status, 200,
      'the hosted manifest is served to the never-invited account');
    assert.equal((await fetch(`${gwBase}/mwdata-manifest.json`)).status, 404, 'and still to nobody anonymous');

    const errs = newbie.luaErrors();
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
    ctx.log('PASS: open beta: no invite, no upload; a never-invited account booted on the hosted files and joined the world');
  } finally {
    idp.close();
  }
}
