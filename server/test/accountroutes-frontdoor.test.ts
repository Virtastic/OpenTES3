// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-624: GET /auth/account/export through the REAL front door (buildFrontDoor, the route the
// gateway mounts). createAuthRoutes read every three-segment GET /auth/<x>/<y> as an SSO
// /auth/<provider>/start|callback; "account" is not a provider, so it answered a 302 to the
// return page (?mperror=unknown_provider) and accountRoutes never ran: the export was
// unreachable for everyone, signed in or not (s449: fetch followed the redirect and saw 200).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { createServer, type Server } from 'node:http';
import { buildFrontDoor } from '../src/gateway/frontdoor';
import { resetAccountRouteLimit } from '../src/gateway/frontdoor';
import { tmpDataDir } from './helpers';

async function boot(t: { after(fn: () => unknown): void }) {
  resetAccountRouteLimit();
  const dir = tmpDataDir();
  const fd = await buildFrontDoor(dir, 8080, undefined, () => []);
  t.after(() => fd.close());
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    void Promise.resolve(fd.route(req, res, url)).then((claimed: boolean) => { if (!claimed) { res.writeHead(404); res.end(); } });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const alice = await fd.accounts.createSso('Alice'); assert.ok(typeof alice === 'object');
  return { base, auth: `Bearer ${fd.mintSession('alice')}`, accounts: fd.accounts, alice };
}

const send = (url: string, method: string, auth = '', body?: unknown) => fetch(url, {
  method, redirect: 'manual',
  headers: { ...(auth ? { authorization: auth } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});

test('no token: export and delete answer 401 sign_in_first, never a redirect or data', async (t) => {
  const { base } = await boot(t);
  for (const [m, p, body] of [['GET', '/auth/account/export', undefined], ['POST', '/auth/account/delete', { confirm: 'DELETE' }]] as const) {
    for (const auth of ['', 'Bearer nope']) {
      const r = await send(base + p, m, auth, body);
      const text = await r.text();
      assert.equal(r.status, 401, `${m} ${p} (${auth || 'no header'}) answered ${r.status} ${r.headers.get('location') ?? ''}`);
      assert.equal(JSON.parse(text).error, 'sign_in_first');
      assert.ok(!/alice/i.test(text), 'a refusal must not name the account');
    }
  }
});

test('with the token: the export is the account download, through the front door', async (t) => {
  const { base, auth } = await boot(t);
  const r = await send(base + '/auth/account/export', 'GET', auth);
  assert.equal(r.status, 200, `export answered ${r.status} ${r.headers.get('location') ?? ''}`);
  srcMatch(String(r.headers.get('content-disposition')), /attachment/);
  const j = await r.json() as { account?: { name?: string }; characters?: unknown[] };
  assert.equal(j.account?.name, 'Alice');
  assert.ok(Array.isArray(j.characters));
});

test('an unknown three-segment /auth path is still refused as unknown_provider', async (t) => {
  const { base } = await boot(t);
  const r = await send(base + '/auth/nosuch/start', 'GET');
  assert.ok(r.status === 302 || r.status === 400, `answered ${r.status}`);
  if (r.status === 302) srcMatch(String(r.headers.get('location')), /unknown_provider/);
});

// Finding 2070: a newcomer may start the first character's creation, leave and start again, any number of times.
test('2070: a half-made character is on no list and takes no place; a finished one is there once', async (t) => {
  const { base, auth, accounts, alice } = await boot(t);
  const list = async () => (await (await send(base + '/auth/characters', 'GET', auth)).json() as { characters: { id: string }[] }).characters.map((c) => c.id);
  const make = async () => (await (await send(base + '/auth/characters', 'POST', auth, {})).json() as { ok: boolean; character: { id: string } });
  let last = '';
  for (let i = 0; i < 10; i++) { const m = await make(); assert.equal(m.ok, true, `start ${i + 1} (eight characters is the most)`); last = m.character.id; }
  assert.deepEqual(await list(), []);
  assert.ok(accounts.isProvisionalFor('alice', last), 'the one under way can be finished');
  accounts.adoptCharacter(alice, last, 'Nerevar'); accounts.adoptCharacter(alice, last, 'Nerevar');
  assert.deepEqual(await list(), [last]);
});
