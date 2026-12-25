// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1837: "Back to sign-in" took the key out of the browser, but the key itself went on
// opening the account at the server for a day.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { buildFrontDoor } from '../src/gateway/frontdoor';
import { LockerSessionStore } from '../src/auth/identities';
import { esmOwnerGate, MWDATA_COOKIE } from '../src/data/locker-routes';
import { tmpDataDir } from './helpers';

test('the key that signs out ends; the same account on another device stays signed in', async (t) => {
  const fd = await buildFrontDoor(tmpDataDir(), 8080, undefined, () => []);
  t.after(() => fd.close());
  const server: Server = createServer((req, res) => {
    void Promise.resolve(fd.route(req, res, new URL(req.url ?? '/', 'http://x'))).then((c: boolean) => { if (!c) { res.writeHead(404); res.end(); } });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  await fd.accounts.createSso('Alice');
  const here = fd.mintSession('alice'), phone = fd.mintSession('alice');
  const ask = async (path: string, key: string, method = 'POST') => (await fetch(base + path, { method, headers: { authorization: `Bearer ${key}` } })).status;
  assert.equal(await ask('/auth/ticket', here), 200);
  assert.equal(await ask('/auth/signout', here), 204);
  assert.equal(await ask('/auth/ticket', here), 401, 'the key is dead');
  assert.equal(await ask('/auth/characters', here, 'GET'), 401);
  assert.equal(await ask('/auth/ticket', phone), 200, 'the other device is not signed out');
  assert.equal(await ask('/auth/signout', 'nobody'), 204, 'an unknown key learns nothing');
});

test('it stays dead after a restart; another tab\'s game keeps its files until then', async () => {
  const dir = tmpDataDir();
  const s = new LockerSessionStore(60_000, dir);
  const key = s.mint('alice');
  s.signOut(key);
  assert.equal(s.resolve(key), undefined);
  assert.equal(new LockerSessionStore(60_000, dir).resolve(key), undefined);
  const gate = esmOwnerGate({ ownsGame: async () => true } as never, s);
  const req = { headers: { cookie: `${MWDATA_COOKIE}=${key}` } } as never;
  assert.equal(await gate(req), true, 'one cookie serves every tab of the browser');
  s.revokeAccount('alice');
  assert.equal(await gate(req), false, 'a deleted or banned account reads nothing');
});

const page = new URL('../../play/launcher.html', import.meta.url);
test('the page tells the server, does not wait for it, and only when the key goes', { skip: !existsSync(page) }, () => {
  const src = /function forgetOnline\(account\)\{[\s\S]*?\n \}/.exec(readFileSync(page, 'utf8'))![0];
  const run = (stored: Record<string, string>, account?: string) => {
    const calls: { url: string; o: { method: string; keepalive: boolean; headers: Record<string, string> } }[] = [];
    const ss = { getItem: (k: string) => stored[k] ?? null, removeItem: (k: string) => { delete stored[k]; } };
    new Function('sessionStorage', 'fetch', 'httpBaseOf', 'mpServerUrl', `${src}; forgetOnline(${JSON.stringify(account)});`)(
      ss, (url: string, o: never) => { calls.push({ url, o }); return Promise.reject(new Error('offline')); }, (u: string) => u, () => 'https://x');
    return calls;
  };
  const sess = () => ({ 'opentes3-mp-session': JSON.stringify({ account: 'alice', lockerToken: 'k1' }) });
  const out = run(sess());
  assert.equal(out.length, 1);
  assert.match(out[0]!.url, /\/auth\/signout$/);
  assert.equal(out[0]!.o.method, 'POST');
  assert.equal(out[0]!.o.keepalive, true, 'the page is leaving');
  assert.equal(out[0]!.o.headers.authorization, 'Bearer k1');
  assert.equal(run(sess(), 'alice').length, 0, 'the same account signing in again');
  assert.equal(run(sess(), 'bob').length, 1, 'somebody else signs in: the last one\'s key ends');
  assert.equal(run({}).length, 0);
});
