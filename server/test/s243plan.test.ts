// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s243 (wasm-build/mp-scenarios/s243-open-beta-hosted-files.mjs, OT3-1011) runs only through
// ci/jenkins/run-fresh-install.sh, standalone, on a fresh bake: a mistake of its own costs a whole
// fresh-install run. This pins, in a second, what it reads:
//   - THE OWNER SIGNS IN AGAIN AFTER A GATEWAY RESTART. The dashboard's sessions live in the
//     gateway process (s170 asserts the 401), and s243 as written read /admin/api/accounts after
//     the wizard's restart with the token of the first process: a 401, so the "server's view"
//     found no newcomer at all. A lint over every scenario that restarts a gateway;
//   - the page elements and words it waits for are the ones the pages draw (play.html/play.js,
//     the launcher's arrivals notice at "/"), and the fields it reads are the ones the server sends;
//   - THE SIM PEER IS AN ACCOUNT. On the real gateway + world + peer stack it registers itself
//     ('simpeer-' + its key, core/simpeer.ts peerAccountName), so /admin/api/accounts lists
//     'simpeer-world' beside the people. The first run of s243 (88b3e8a1) filtered out only the
//     owner and failed "exactly the newcomer signed up", 2 !== 1, with the newcomer listed
//     correctly. s243's filter is checked against the server's own naming, and every standalone
//     scenario that asserts an exact accounts list must leave the peer's accounts out.
// Skips when the wasm-build/ or play/ trees are absent (the peer image's server/-only copy).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { peerAccountName } from '../src/core/simpeer';

const ROOT = join(import.meta.dirname, '..', '..');
const SCEN = join(ROOT, 'wasm-build', 'mp-scenarios');
const S243 = join(SCEN, 's243-open-beta-hosted-files.mjs');
const noScen = !existsSync(S243) && 'wasm-build/ is not part of the server image';
const noPages = (!existsSync(join(ROOT, 'play', 'launcher.html')) || !existsSync(join(ROOT, 'server', 'web', 'play.js'))) && 'play/ pages are not part of the server image';

/** Admin API paths a scenario may call with no session (the public state, the sign-in itself). */
const PUBLIC = new Set(['/state', '/login', '/setup/owner']);

/** Admin API calls (`api.get|post|put|call(...'/path'...)`) made after an `api.post('/restart')`
 *  and before the next `api.post('/login'`: [{ line, path }]. A call on a line that asserts the
 *  401 (s170 proves the session died) is the point of that line, not a mistake. */
export function staleSessionCalls(src: string): { line: number; path: string }[] {
  const out: { line: number; path: string }[] = [];
  let restarted = false;
  src.split('\n').forEach((text, i) => {
    if (/api\.post\(\s*'\/restart'/.test(text)) { restarted = true; return; }
    if (/api\.post\(\s*'\/login'/.test(text)) { restarted = false; return; }
    if (!restarted || /\.status,\s*401\b/.test(text)) return;
    for (const m of text.matchAll(/api\.(?:get|post|put|call)\(\s*(?:'[A-Z]+',\s*)?'([^']+)'/g)) {
      const path = m[1]!.split('?')[0]!;
      if (!PUBLIC.has(path)) out.push({ line: i + 1, path });
    }
  });
  return out;
}

test('staleSessionCalls flags s243\'s old /accounts read and passes a sign-in after the restart', () => {
  const old = "assert.equal((await api.post('/restart')).status, 200);\n"
    + "gw = bootGateway(ctx, dataDir);\n"
    + "const listed = ((await api.get('/accounts')).body?.accounts ?? []);\n";
  assert.deepEqual(staleSessionCalls(old), [{ line: 3, path: '/accounts' }]);
  const fixed = "assert.equal((await api.post('/restart')).status, 200);\n"
    + "const login = await api.post('/login', OWNER);\napi.token = login.body.token;\n"
    + "const accounts = await api.get('/accounts');\n";
  assert.deepEqual(staleSessionCalls(fixed), []);
  // s170's shape: the public state, then the 401 it asserts, then the sign-in.
  const s170 = "const restart = await api.post('/restart');\nstate = (await api.get('/state')).body;\n"
    + "assert.equal((await api.get('/overview')).status, 401, 'sessions do not outlive the process');\n"
    + "const login = await api.post('/login', OWNER);\nov = (await api.get('/overview')).body;\n";
  assert.deepEqual(staleSessionCalls(s170), []);
  assert.deepEqual(staleSessionCalls("await api.get('/accounts');\n"), [], 'no restart, no stale session');
});

test('no scenario calls the dashboard API with a session from before a gateway restart', { skip: noScen }, () => {
  const bad: string[] = [];
  let restarting = 0;
  for (const f of readdirSync(SCEN).filter((n) => n.endsWith('.mjs'))) {
    const src = readFileSync(join(SCEN, f), 'utf8');
    if (/api\.post\(\s*'\/restart'/.test(src)) restarting++;
    for (const c of staleSessionCalls(src)) bad.push(`${f}:${c.line} calls ${c.path} after the restart without signing in again`);
  }
  assert.ok(restarting >= 3, `only ${restarting} scenarios restart a gateway (s170, s241, s243): the scan is broken`);
  assert.deepEqual(bad, []);
});

test('s243: standalone through run-fresh-install.sh, on s241\'s helpers, documented', { skip: noScen }, () => {
  const src = readFileSync(S243, 'utf8');
  srcMatch(src, /^export const standalone = true;/m);
  srcMatch(src, /OPENMW_MP_UPSTREAM !== `127\.0\.0\.1:\$\{GW_PORT\}`/, 'it skips unless the play server is proxied at its gateway');
  srcMatch(src, /'\[content\]', 'serveToAll = true'/, 'the open beta switch is in its config');
  srcNoMatch(src, /esmHashes = \[/, 'no [locker] esmHashes written: a newcomer cannot have got in by an upload');
  srcMatch(readFileSync(join(ROOT, 'ci', 'jenkins', 'run-fresh-install.sh'), 'utf8'), /FRESH_SCENARIO=s243/);
  const row = readFileSync(join(SCEN, 'JOURNEY.md'), 'utf8').split('\n').find((l) => l.startsWith('| s243 | s243-open-beta-hosted-files.mjs |'));
  assert.ok(row?.includes('OT3-1011'), 'JOURNEY.md documents s243');
});

test('s243 waits for what the pages draw and reads what the server sends', { skip: noScen || noPages }, () => {
  const src = readFileSync(S243, 'utf8');
  const playHtml = readFileSync(join(ROOT, 'server', 'web', 'play.html'), 'utf8');
  const playJs = readFileSync(join(ROOT, 'server', 'web', 'play.js'), 'utf8');
  const launcher = readFileSync(join(ROOT, 'play', 'launcher.html'), 'utf8');
  const index = readFileSync(join(ROOT, 'play', 'index.html'), 'utf8');
  const server = readFileSync(join(ROOT, 'play', 'server.py'), 'utf8');
  const auth = readFileSync(join(ROOT, 'server', 'src', 'auth', 'routes.ts'), 'utf8');
  const locker = readFileSync(join(ROOT, 'server', 'src', 'data', 'locker-routes.ts'), 'utf8');
  const admin = readFileSync(join(ROOT, 'server', 'src', 'net', 'admin', 'routes.ts'), 'utf8');
  // The /play front door (gateway): its buttons, "What you need", the note, the age line.
  for (const id of ['needPapers', 'note', 'age']) {
    assert.ok(src.includes(`getElementById('${id}')`), `s243 reads #${id}`);
    assert.ok(playHtml.includes(`id="${id}"`), `play.html has no #${id}`);
  }
  srcMatch(playHtml, /id="age">[^<]*13 or older/);
  assert.ok(src.includes("document.querySelector('a.prov')") && playJs.includes('<a class="prov '), 'the provider buttons are a.prov');
  assert.ok(playJs.includes('No invite code and no upload') && src.includes('/No invite code and no upload/'));
  assert.ok(playJs.includes('no invite code, nothing to upload') && src.includes('/no invite code, nothing to upload/'));
  // The chooser's arrivals notice is the LAUNCHER, which play/server.py serves at the bare "/".
  assert.ok(src.includes("location.pathname === '/'") && src.includes("getElementById('nt-papers')"));
  srcMatch(server, /LAUNCHER = os\.environ\.get\('OPENMW_LAUNCHER', '1'\)/, 'the play server serves the launcher at "/" by default');
  assert.ok(launcher.includes('id="nt-papers"') && /\$\('nt-papers'\)\.innerHTML = t/.test(launcher), 'the launcher fills #nt-papers from /auth/providers');
  srcMatch(launcher, /hostedFiles === 'all'\)\s*\n\s*return '[^']*nothing to upload/);
  // The server's answers it reads.
  for (const k of ['allowRegistration', 'inviteRequired', 'hostedFiles']) assert.ok(auth.includes(`${k}:`), `/auth/providers sends no ${k}`);
  assert.ok(/owned: ownsGame \|\| grant !== false/.test(locker) && locker.includes('{ grant }'), '/locker/needed sends owned and grant');
  assert.ok(admin.includes('invited: a.invitedAt !== undefined'), '/admin/api/accounts lists invited');
  assert.ok(index.includes('window.__omwLockerToken = decodeURIComponent('), 'the game page keeps its locker session');
  // The upload wizard and the onboarding sheets it watches are the page's own.
  assert.ok(index.includes("'lkwiz'") || index.includes('id="lkwiz"'), 'index.html has the upload wizard #lkwiz');
});

/** Names bound to an /admin/api/accounts read (`const x = ...'/accounts'...` or derived from such
 *  a name, as `listed = peopleSignedUp(all, ...)`) whose size or exact contents the scenario
 *  asserts. A standalone scenario runs the real sim peer, which is an account too. */
export function exactAccountAsserts(src: string): string[] {
  const bound = new Set<string>();
  for (const line of src.split('\n')) {
    const m = /\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    const [, name, rhs] = m;
    if (/'\/accounts'|\/admin\/api\/accounts/.test(rhs!) || [...bound].some((b) => new RegExp(`\\b${b.replace('$', '\\$')}\\b`).test(rhs!))) bound.add(name!);
  }
  return [...bound].filter((b) => new RegExp(`assert\\.(?:equal|deepEqual|strictEqual)\\(\\s*${b.replace('$', '\\$')}(?:\\.length|\\.map\\(|\\s*,)`).test(src));
}

test('s243 counts the people who signed up, never the sim peer\'s system account', { skip: noScen }, async () => {
  const { peopleSignedUp, PEER_ACCOUNT } = await import(pathToFileURL(S243).href);
  // What /admin/api/accounts answered in the 88b3e8a1 run, plus a cluster's and a spare's peers.
  const owner = 'owner@example.com';
  const accounts = [
    { name: 'Outlander-2ad8bb', username: 'open3qckg1', invited: false },
    { name: peerAccountName('world'), username: null, invited: false },
    { name: peerAccountName('c0'), username: null, invited: false },
    { name: peerAccountName('spare-2'), username: null, invited: false },
    { name: 'Owner@Example.com', username: null, invited: false },
  ];
  assert.equal(accounts[1]!.name, 'simpeer-world', 'the server still names its world peer simpeer-world');
  for (const key of ['world', 'c0', '-2,-9', 'Balmora, Guild of Mages']) srcMatch(peerAccountName(key), PEER_ACCOUNT, `peer ${key}`);
  assert.deepEqual(peopleSignedUp(accounts, owner).map((a: { username: string }) => a.username), ['open3qckg1']);
  srcNoMatch('Outlander-2ad8bb', PEER_ACCOUNT);
  // The old filter (the owner alone) counted the peer: the 2 !== 1 of the first run.
  assert.equal(accounts.filter((a) => a.name.toLowerCase() !== owner).length, 4);
});

test('exactAccountAsserts flags s243\'s first accounts count and follows a derived list', () => {
  const old = "const accounts = await api.get('/accounts');\n"
    + "const listed = (accounts.body?.accounts ?? []).filter((a) => a.name.toLowerCase() !== OWNER.name);\n"
    + "assert.equal(listed.length, 1, 'exactly the newcomer signed up');\n";
  assert.deepEqual(exactAccountAsserts(old), ['listed']);
  const some = "const listed = (await api.get('/accounts')).body.accounts;\nassert.ok(listed.some((a) => a.name === 'x'));\n";
  assert.deepEqual(exactAccountAsserts(some), [], 'a membership check is not a count');
});

test('a standalone scenario that asserts an exact accounts list leaves the sim peer\'s accounts out', { skip: noScen }, () => {
  const bad: string[] = [];
  let counted = 0;
  for (const f of readdirSync(SCEN).filter((n) => n.endsWith('.mjs'))) {
    const src = readFileSync(join(SCEN, f), 'utf8');
    if (!/^export const standalone = true;/m.test(src)) continue;
    const exact = exactAccountAsserts(src);
    if (!exact.length) continue;
    counted++;
    if (!/PEER_ACCOUNT|peopleSignedUp|simpeer-/.test(src)) bad.push(`${f}: asserts ${exact.join(', ')} exactly but never leaves out the sim peer's account`);
  }
  assert.ok(counted >= 1, 'the scan found no exact accounts assertion at all (s243 has one): the scan is broken');
  assert.deepEqual(bad, []);
});
