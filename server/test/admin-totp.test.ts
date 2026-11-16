// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-638: the TOTP second factor of /admin. /admin answers from the internet behind the owner
// sign-in (DECISIONS-V2, OT3-535 decision 1), so this is the only thing between a leaked
// password and the dashboard: the arithmetic (RFC 6238 vectors, the +-1 step window), the
// store (replay, recovery codes spent once, 0600, nothing in the clear but the secret), the
// attempt limits, and the sign-in itself over HTTP.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, statSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { startServer } from '../src/server';
import { tmpDataDir } from './helpers';
import { AccountStore } from '../src/core/accounts';
import { AdminSessionStore } from '../src/auth/identities';
import { IpRateLimiter } from '../src/net/ratelimit';
import { TOTP_STEP_MS, generateSecret, matchTotpStep, totpCode, totpUri, verifyTotp } from '../src/net/admin/totp';
import { AdminTotpStore, FailureWindow, RECOVERY_CODE_COUNT, TOTP_FILE, ownersWithoutTotp } from '../src/net/admin/totp-store';
import { passwordLogin, totpFailureWindows, type LoginDeps } from '../src/net/admin/auth';
import { checkConfig } from '../src/configcheck';
import { loadConfig } from '../src/config';
import { deleteAccount } from '../src/persist/erase';

// ---------------------------------------------------------------------------------------
// the arithmetic
// ---------------------------------------------------------------------------------------

// RFC 6238 appendix B, the SHA-1 rows. Its secret is the ASCII string "12345678901234567890";
// the RFC prints 8 digits, and a 6-digit code is the last six of the same truncation.
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const RFC_VECTORS: [number, string][] = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130'],
];

test('RFC 6238 test vectors (SHA-1, 30 s, six digits)', () => {
  for (const [seconds, eight] of RFC_VECTORS) {
    const step = Math.floor(seconds / 30);
    assert.equal(totpCode(RFC_SECRET, step), eight.slice(2), `T = ${seconds}`);
    assert.equal(matchTotpStep(RFC_SECRET, eight.slice(2), seconds * 1000), step, `T = ${seconds} matches its own step`);
  }
});

test('a code is good one step either side of now and no further', () => {
  const secret = generateSecret();
  const step = 60_000_000;
  const code = totpCode(secret, step);
  const at = (s: number): number => s * TOTP_STEP_MS + 1_000;
  for (const d of [-1, 0, 1]) assert.equal(matchTotpStep(secret, code, at(step + d)), step, `drift ${d}`);
  for (const d of [-2, 2, 40]) assert.equal(matchTotpStep(secret, code, at(step + d)), null, `drift ${d}`);
  assert.equal(verifyTotp(secret, code, at(step)), true);
  assert.equal(verifyTotp(secret, '12345', at(step)), false, 'five digits');
  assert.equal(verifyTotp('', code, at(step)), false, 'an empty secret never verifies');
  assert.match(totpUri(secret, 'owner@example.com', 'A Server'),
    /^otpauth:\/\/totp\/A%20Server%3Aowner%40example\.com\?secret=[A-Z2-7]{32}&issuer=A%20Server&algorithm=SHA1&digits=6&period=30$/);
});

// ---------------------------------------------------------------------------------------
// the store
// ---------------------------------------------------------------------------------------

const NOW = 1_800_000_000_000; // a fixed clock for the store tests
const stepAt = (ms: number): number => Math.floor(ms / TOTP_STEP_MS);

test('replay: a step is accepted once, and never a step before the last accepted one', () => {
  const dir = tmpDataDir();
  const store = new AdminTotpStore(dir);
  const secret = generateSecret();
  store.enrol('Owner', secret, stepAt(NOW) - 5);
  const s = stepAt(NOW);

  assert.equal(store.verify('owner', totpCode(secret, s), NOW), 'ok');
  assert.equal(store.verify('owner', totpCode(secret, s), NOW), 'replay', 'the same code twice');
  assert.equal(store.verify('owner', totpCode(secret, s - 1), NOW), 'replay', 'the previous step, still inside the window');
  assert.equal(store.verify('owner', totpCode(secret, s + 1), NOW), 'ok', 'the next step is new');
  assert.equal(store.verify('owner', totpCode(secret, s), NOW), 'replay', 'and now the current one is behind it');
  // Another store object over the same dir (the gateway and a world both serve /admin).
  assert.equal(new AdminTotpStore(dir).verify('OWNER', totpCode(secret, s + 1), NOW), 'replay', 'the last step is on disk, not in memory');
  assert.equal(store.verify('owner', '000000', NOW) === 'ok', false);
  assert.equal(store.verify('nobody', totpCode(secret, s + 2), NOW + 2 * TOTP_STEP_MS), 'none');
});

test('the code that confirmed the enrolment is not also the first sign-in', () => {
  const store = new AdminTotpStore(tmpDataDir());
  const secret = generateSecret();
  const s = stepAt(NOW);
  store.enrol('owner', secret, s);
  assert.equal(store.verify('owner', totpCode(secret, s), NOW), 'replay');
  assert.equal(store.verify('owner', totpCode(secret, s + 1), NOW + TOTP_STEP_MS), 'ok');
});

test('recovery codes: eight, each good once, hashed at rest; the file is owner-only', () => {
  const dir = tmpDataDir();
  const store = new AdminTotpStore(dir);
  const secret = generateSecret();
  const codes = store.enrol('owner', secret, 0);
  assert.equal(codes.length, RECOVERY_CODE_COUNT);
  assert.equal(RECOVERY_CODE_COUNT, 8);
  assert.equal(new Set(codes).size, 8, 'all different');
  for (const c of codes) assert.match(c, /^[a-z0-9]{4}(-[a-z0-9]{4}){3}$/);

  const file = join(dir, TOTP_FILE);
  assert.equal(statSync(file).mode & 0o777, 0o600, 'readable by the server user only');
  const text = readFileSync(file, 'utf8');
  for (const c of codes) {
    assert.equal(text.includes(c), false, 'a recovery code is on disk in the clear');
    assert.equal(text.toUpperCase().includes(c.replace(/-/g, '').toUpperCase()), false, 'a recovery code is on disk in the clear');
  }

  assert.equal(store.verify('owner', codes[0]!, NOW), 'recovery');
  assert.equal(store.verify('owner', codes[0]!, NOW), 'bad', 'a recovery code worked twice');
  assert.equal(store.recoveryLeft('owner'), 7);
  // Typed the way people type: upper case, spaces, no hyphens.
  assert.equal(store.verify('owner', ` ${codes[1]!.toUpperCase().replace(/-/g, ' ')} `, NOW), 'recovery');
  assert.equal(store.verify('owner', 'aaaa-bbbb-cccc-dddd', NOW), 'bad');
  assert.equal(store.recoveryLeft('owner'), 6);
  assert.equal(statSync(file).mode & 0o777, 0o600, 'still owner-only after a rewrite');

  // Enrolling again replaces the secret and every old recovery code.
  const fresh = store.enrol('owner', generateSecret(), 0);
  assert.equal(store.verify('owner', codes[2]!, NOW), 'bad', 'an old recovery code survived a new enrolment');
  assert.equal(store.verify('owner', fresh[0]!, NOW), 'recovery');
});

test('removing the last enrolment removes the file; an unreadable file is an error, not "nobody enrolled"', async () => {
  const dir = tmpDataDir();
  const store = new AdminTotpStore(dir);
  store.enrol('a', generateSecret(), 0);
  store.enrol('b', generateSecret(), 0);
  assert.deepEqual([...store.enrolledKeys()].sort(), ['a', 'b']);
  assert.equal(store.remove('A'), true);
  assert.equal(store.enrolled('a'), false);
  assert.equal(store.remove('a'), false);
  // Erasing an account takes its second factor with it (the file is keyed by account name).
  await deleteAccount(dir, 'b', false);
  assert.equal(existsSync(join(dir, TOTP_FILE)), false);
  assert.equal(store.enrolled('b'), false, 'a missing file is nobody enrolled');

  writeFileSync(join(dir, TOTP_FILE), '{"v":1,"accounts":{"a":{"secr');
  assert.throws(() => store.enrolled('a'), /unreadable/);
  assert.throws(() => store.verify('a', '123456'), /unreadable/);
});

test('FailureWindow: max failures inside the window, per key, then it ages out', () => {
  const w = new FailureWindow(3, 60_000);
  assert.equal(w.blocked('k', 0), false);
  w.fail('k', 0); w.fail('k', 10_000);
  assert.equal(w.blocked('k', 10_001), false, 'two of three');
  w.fail('k', 20_000);
  assert.equal(w.blocked('k', 20_001), true);
  assert.equal(w.blocked('other', 20_001), false, 'another key is not charged');
  assert.equal(w.blocked('k', 59_999), true);
  assert.equal(w.blocked('k', 60_000), false, 'the first failure left the window');
  w.fail('k', 60_001);
  assert.equal(w.blocked('k', 60_002), true);
  assert.equal(w.blocked('k', 200_000), false);
});

// ---------------------------------------------------------------------------------------
// the sign-in (auth.ts passwordLogin), with its own clock and addresses
// ---------------------------------------------------------------------------------------

const PASS = 'a-long-enough-passphrase';

async function loginRig(names: string[], requireTotp = false) {
  const dir = tmpDataDir();
  const accounts = new AccountStore(dir);
  for (const n of names) {
    assert.notEqual(await accounts.register(n, PASS), 'badname');
    await accounts.setDashboardRole(n, 'owner');
  }
  const totp = new AdminTotpStore(dir);
  const deps: LoginDeps = {
    sharedToken: '', accounts, sessions: new AdminSessionStore(),
    loginLimiter: new IpRateLimiter(100_000), apiLimiter: new IpRateLimiter(100_000),
    totp, totpFails: totpFailureWindows(), requireTotp: () => requireTotp,
  };
  const secrets = new Map<string, string>();
  for (const n of names) { const s = generateSecret(); secrets.set(n, s); totp.enrol(n, s, 0); }
  let now = NOW;
  return {
    dir, accounts, totp, deps, secrets,
    /** A code nobody has used yet: the clock moves one step per call. */
    fresh(name: string): string { now += TOTP_STEP_MS; return totpCode(secrets.get(name)!, stepAt(now)); },
    login: (name: string, code: string, ip = '198.51.100.1', password = PASS) => passwordLogin(deps, ip, name, password, code, now),
    close: () => accounts.close(),
  };
}

test('sign-in: an enrolled account needs its code; no code, a wrong one and a replayed one are refused', async (t) => {
  const rig = await loginRig(['owner']);
  t.after(rig.close);

  const none = await rig.login('owner', '');
  assert.equal(none.ok, false);
  assert.deepEqual(!none.ok && [none.status, none.totpRequired], [401, true], 'the password alone signed in');

  const wrong = await rig.login('owner', '000000');
  assert.deepEqual(!wrong.ok && [wrong.status, wrong.totpRequired], [401, true]);

  const code = rig.fresh('owner');
  assert.equal((await rig.login('owner', code)).ok, true);
  const again = await rig.login('owner', code);
  assert.equal(again.ok, false, 'the same code signed in twice');
  assert.match(!again.ok ? again.error : '', /already used/);

  // The second factor is not a substitute for the first.
  const badPass = await rig.login('owner', rig.fresh('owner'), '198.51.100.1', 'not-the-passphrase-at-all');
  assert.deepEqual(!badPass.ok && [badPass.status, badPass.totpRequired ?? false], [401, false]);
});

test('sign-in: five wrong codes lock the account for every address; wrong passwords never do', async (t) => {
  const rig = await loginRig(['owner', 'other']);
  t.after(rig.close);

  // Without the password nothing is charged: the account name alone cannot lock an operator out.
  for (let i = 0; i < 12; i++) await rig.login('owner', '000000', `203.0.113.${i}`, 'not-the-passphrase-at-all');
  assert.equal((await rig.login('owner', rig.fresh('owner'), '203.0.113.99')).ok, true);

  // With it: five wrong codes, each from a different address.
  for (let i = 0; i < 5; i++) {
    const r = await rig.login('owner', '000000', `192.0.2.${i}`);
    assert.equal(!r.ok && r.status, 401, `wrong code ${i + 1}`);
  }
  const locked = await rig.login('owner', rig.fresh('owner'), '192.0.2.200');
  assert.equal(!locked.ok && locked.status, 429, 'a correct code from a new address got through the per-account lock');
  const recovery = await rig.login('owner', 'aaaa-bbbb-cccc-dddd', '192.0.2.201');
  assert.equal(!recovery.ok && recovery.status, 429, 'recovery codes are behind the same lock');
  // Another account, from one of those addresses (one failure each: under the per-address limit).
  assert.equal((await rig.login('other', rig.fresh('other'), '192.0.2.0')).ok, true);
});

test('sign-in: ten wrong codes from one address lock that address across accounts', async (t) => {
  const rig = await loginRig(['one', 'two', 'three', 'four']);
  t.after(rig.close);
  const ip = '198.51.100.77';
  // Four failures on each of three accounts: no account reaches its own five.
  for (const n of ['one', 'two', 'three']) {
    for (let i = 0; i < 4 && !(n === 'three' && i === 2); i++) {
      const r = await rig.login(n, '000000', ip);
      assert.equal(!r.ok && r.status, 401);
    }
  }
  const blocked = await rig.login('four', rig.fresh('four'), ip);
  assert.equal(!blocked.ok && blocked.status, 429, 'a correct code got through the per-address lock');
  assert.equal((await rig.login('four', rig.fresh('four'), '198.51.100.78')).ok, true, 'another address is not locked');
});

test('sign-in: a recovery code works once and says how many are left', async (t) => {
  const rig = await loginRig([]);
  t.after(rig.close);
  await rig.accounts.register('owner', PASS);
  await rig.accounts.setDashboardRole('owner', 'owner');
  const codes = rig.totp.enrol('owner', generateSecret(), 0);

  const first = await rig.login('owner', codes[3]!);
  assert.equal(first.ok && first.recoveryCodesLeft, 7);
  const second = await rig.login('owner', codes[3]!);
  assert.equal(second.ok, false, 'a recovery code signed in twice');
});

test('sign-in under requireTotp: no second factor, no session; off, the password is enough', async (t) => {
  const strict = await loginRig([], true);
  t.after(strict.close);
  await strict.accounts.register('owner', PASS);
  await strict.accounts.setDashboardRole('owner', 'owner');
  const refused = await strict.login('owner', '');
  assert.equal(!refused.ok && refused.status, 403);
  assert.match(!refused.ok ? refused.error : '', /requireTotp/);

  const lax = await loginRig([], false);
  t.after(lax.close);
  await lax.accounts.register('owner', PASS);
  await lax.accounts.setDashboardRole('owner', 'owner');
  assert.equal((await lax.login('owner', '')).ok, true);
});

test('sign-in: a secret enrolled before OT3-638 (in the account document) still demands its code, and moves to the file', async (t) => {
  const rig = await loginRig([]);
  t.after(rig.close);
  await rig.accounts.register('owner', PASS);
  await rig.accounts.setDashboardRole('owner', 'owner');
  const secret = generateSecret();
  await rig.accounts.setTotpSecret('owner', secret);
  rig.secrets.set('owner', secret);
  assert.deepEqual(ownersWithoutTotp(rig.accounts, rig.dir), { owners: 1, unenrolled: 0 });

  const none = await rig.login('owner', '');
  assert.equal(!none.ok && none.totpRequired, true, 'the old enrolment was dropped');
  assert.equal((await rig.login('owner', rig.fresh('owner'))).ok, true);
  assert.equal(rig.totp.enrolled('owner'), true);
  assert.equal((await new AccountStore(rig.dir).get('owner'))?.totpSecret, undefined, 'the secret stayed in the account document');
});

test('sign-in: an unreadable second-factor file refuses the sign-in; deleting it is the escape hatch', async (t) => {
  const rig = await loginRig(['owner']);
  t.after(rig.close);
  const file = join(rig.dir, TOTP_FILE);
  writeFileSync(file, 'not json');
  const r = await rig.login('owner', rig.fresh('owner'));
  assert.equal(!r.ok && r.status, 503, 'a damaged file fell back to the password alone');

  rmSync(file);
  assert.equal((await rig.login('owner', '')).ok, true, 'with the file gone the password signs in again');
  assert.deepEqual(ownersWithoutTotp(rig.accounts, rig.dir), { owners: 1, unenrolled: 1 });
});

test('--admin-totp-reset clears one account\'s second factor from the shell and nothing else', async () => {
  const rig = await loginRig(['owner', 'other']);
  await rig.close();
  const cli = (name: string) => spawnSync(process.execPath,
    ['--import', 'tsx', 'src/main.ts', '--data', rig.dir, '--shared', rig.dir, '--admin-totp-reset', name],
    { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' });

  const r = cli('Owner');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /two-factor cleared for "Owner"\. The password is unchanged\./);
  assert.equal(rig.totp.enrolled('owner'), false);
  assert.equal(rig.totp.enrolled('other'), true, 'another account lost its second factor');
  assert.equal(statSync(join(rig.dir, TOTP_FILE)).mode & 0o777, 0o600);
  assert.equal(r.stdout.includes(rig.secrets.get('owner')!) || r.stdout.includes(rig.secrets.get('other')!), false);

  const accounts = new AccountStore(rig.dir);
  assert.notEqual(await accounts.verifyLogin('owner', PASS), null, 'the password changed');
  await accounts.close();
  assert.equal(cli('owner').status, 1, 'nothing to clear is an error, not a silent success');
});

// ---------------------------------------------------------------------------------------
// over HTTP: enrolment, sign-in, and what never comes back
// ---------------------------------------------------------------------------------------

const OWNER = { name: 'owner@example.com', password: PASS };

async function boot(t: { after(fn: () => unknown): void }, override: Record<string, unknown> = {}) {
  const dataDir = tmpDataDir();
  const server = await startServer({
    requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    // Well above this file's sign-ins: the per-address login budget is not what is under test.
    configOverride: { limits: { loginPerMinPerIp: 1000 }, ...override },
  });
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.port}`;
  const call = async (path: string, opts: { method?: string; token?: string; body?: unknown } = {}) => {
    const r = await fetch(`${base}/admin/api${path}`, {
      method: opts.method ?? 'GET',
      headers: {
        ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
        ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    });
    const text = await r.text();
    return { status: r.status, text, json: JSON.parse(text || '{}') as Record<string, unknown> };
  };
  const created = await call('/setup/owner', { method: 'POST', body: OWNER });
  assert.equal(created.status, 200, 'first-run owner creation');
  return { dataDir, call, token: created.json['token'] as string };
}

type Booted = Awaited<ReturnType<typeof boot>>;
const liveStep = (): number => stepAt(Date.now());

/** Enrol the owner through the page's two calls. Returns the secret and the recovery codes. */
async function enrol(b: Booted, password?: string) {
  const start = await b.call('/totp/enroll', { method: 'POST', token: b.token, body: password === undefined ? {} : { password } });
  assert.equal(start.status, 200, start.text);
  const secret = start.json['secret'] as string;
  const step = liveStep();
  const done = await b.call('/totp/confirm', { method: 'POST', token: b.token, body: { code: totpCode(secret, step) } });
  assert.equal(done.status, 200, done.text);
  return { secret, step, uri: start.json['uri'] as string, recoveryCodes: done.json['recoveryCodes'] as string[] };
}

test('HTTP: enrol, then the password alone no longer signs in; code, replay and recovery code behave', async (t) => {
  const b = await boot(t);
  assert.equal((await b.call('/login', { method: 'POST', body: OWNER })).status, 200, 'before enrolment the password is enough');

  const e = await enrol(b);
  assert.match(e.uri, /^otpauth:\/\/totp\/.*secret=[A-Z2-7]{32}&/);
  assert.equal(e.recoveryCodes.length, 8);
  const file = join(b.dataDir, TOTP_FILE);
  assert.equal(statSync(file).mode & 0o777, 0o600);

  const noCode = await b.call('/login', { method: 'POST', body: OWNER });
  assert.equal(noCode.status, 401, 'the password alone signed in to an enrolled account');
  assert.equal(noCode.json['totpRequired'], true);
  assert.equal(noCode.json['token'], undefined);

  assert.equal((await b.call('/login', { method: 'POST', body: { ...OWNER, totp: '000000' } })).status, 401);

  // The code that confirmed the enrolment was accepted once already.
  const replay = await b.call('/login', { method: 'POST', body: { ...OWNER, totp: totpCode(e.secret, e.step) } });
  assert.equal(replay.status, 401, 'the enrolment code was replayed as a sign-in');

  // Steps ahead of the last accepted one: +1 is inside the window whenever the clock is.
  const good = await b.call('/login', { method: 'POST', body: { ...OWNER, totp: totpCode(e.secret, liveStep() + 1) } });
  assert.equal(good.status, 200, good.text);
  assert.equal(typeof good.json['token'], 'string');

  const rec = await b.call('/login', { method: 'POST', body: { ...OWNER, totp: e.recoveryCodes[0] } });
  assert.equal(rec.status, 200, rec.text);
  assert.equal(rec.json['recoveryCodesLeft'], 7);
  assert.equal((await b.call('/login', { method: 'POST', body: { ...OWNER, totp: e.recoveryCodes[0] } })).status, 401,
    'a recovery code signed in twice');

  // Nothing hands the secret or a recovery code back after enrolment.
  const state = await b.call('/state', { token: b.token });
  assert.equal(state.json['twoFactor'], true);
  const accounts = await b.call('/accounts', { token: b.token });
  assert.equal(accounts.status, 200);
  for (const page of [state.text, accounts.text]) {
    assert.equal(page.includes(e.secret), false, 'the TOTP secret came back from the API');
    assert.equal(page.includes(e.recoveryCodes[1]!), false);
  }
  assert.equal((await new AccountStore(b.dataDir).get(OWNER.name))?.totpSecret, undefined, 'the secret is in the account document');
});

test('HTTP: replacing or removing a second factor needs the password again', async (t) => {
  const b = await boot(t);
  const first = await enrol(b);

  assert.equal((await b.call('/totp/enroll', { method: 'POST', token: b.token, body: {} })).status, 401,
    'a signed-in browser replaced the second factor without the password');
  assert.equal((await b.call('/totp/disable', { method: 'POST', token: b.token, body: { password: 'wrong-wrong-wrong' } })).status, 401);

  const second = await enrol(b, OWNER.password);
  assert.notEqual(second.secret, first.secret);
  assert.equal((await b.call('/login', { method: 'POST', body: { ...OWNER, totp: first.recoveryCodes[0] } })).status, 401,
    'a recovery code of the replaced enrolment still works');

  assert.equal((await b.call('/totp/disable', { method: 'POST', token: b.token, body: { password: OWNER.password } })).status, 200);
  assert.equal(existsSync(join(b.dataDir, TOTP_FILE)), false);
  assert.equal((await b.call('/login', { method: 'POST', body: OWNER })).status, 200);
});

test('HTTP: [admin] requireTotp refuses an account with no second factor, and cannot be switched off from the dashboard', async (t) => {
  const b = await boot(t, { admin: { requireTotp: true } });
  const refused = await b.call('/login', { method: 'POST', body: OWNER });
  assert.equal(refused.status, 403, 'requireTotp let a password-only account in');
  assert.equal((await b.call('/state', { token: b.token })).json['twoFactorRequired'], true);

  // The first-run session (minted before any owner existed) is how the first owner enrols.
  const e = await enrol(b);
  assert.equal((await b.call('/login', { method: 'POST', body: { ...OWNER, totp: totpCode(e.secret, liveStep() + 1) } })).status, 200);

  assert.equal((await b.call('/totp/disable', { method: 'POST', token: b.token, body: { password: OWNER.password } })).status, 400,
    'two-factor was turned off on a server that requires it');
  const put = await b.call('/settings/admin', { method: 'PUT', token: b.token, body: { requireTotp: false } });
  assert.equal(put.status >= 400, true, 'requireTotp was changed from a browser');
  const view = await b.call('/settings', { token: b.token });
  assert.equal(view.text.includes('requireTotp'), false, 'requireTotp is offered on the settings page');
});

// ---------------------------------------------------------------------------------------
// the profile check
// ---------------------------------------------------------------------------------------

test('configcheck admin.totp: WARN for production while an owner has no TOTP; the flag alone is INFO', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omw-totp-cc-'));
  const cfg = loadConfig(dir);
  assert.equal(cfg.admin.requireTotp, false, 'the default must not lock the first deploy out');
  const sev = (profile: 'playtest' | 'production', requireTotp: boolean, adminTotp?: { owners: number; unenrolled: number }): string[] =>
    checkConfig({ ...cfg, admin: { ...cfg.admin, requireTotp } }, { profile, ...(adminTotp ? { adminTotp } : {}) })
      .filter((f) => f.rule === 'admin.totp').map((f) => f.severity);

  assert.deepEqual(sev('production', false, { owners: 2, unenrolled: 1 }), ['WARN']);
  assert.deepEqual(sev('production', true, { owners: 1, unenrolled: 1 }), ['WARN'], 'an owner who cannot sign in');
  assert.deepEqual(sev('playtest', true, { owners: 1, unenrolled: 1 }), ['WARN'], 'in any profile');
  assert.deepEqual(sev('playtest', false, { owners: 1, unenrolled: 1 }), ['INFO']);
  // The pre-deploy tool cannot count owners (it sees the config file alone): never a WARN, so
  // the first deploy, which nobody has enrolled on yet, is not told to lock itself out.
  assert.deepEqual(sev('production', false), ['INFO']);
  assert.deepEqual(sev('production', false, { owners: 1, unenrolled: 0 }), ['INFO'], 'everyone enrolled, nothing requires it');
  assert.deepEqual(sev('production', true, { owners: 1, unenrolled: 0 }), ['OK']);
  assert.deepEqual(sev('production', true), ['OK']);
  // A shared bearer is a way round the second factor.
  const token = checkConfig({ ...cfg, admin: { ...cfg.admin, requireTotp: true, dashboardToken: 'x'.repeat(40) } }, { profile: 'production' });
  assert.deepEqual(token.filter((f) => f.rule === 'admin.totp_token').map((f) => f.severity), ['WARN']);
});
