// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1413 (2026-12-01, maintainer): "do not serve single player WHO do not sign in the files; if
// you do sign in with invite code its fine." The retail game data leaves this server only for a
// signed-in session that owns the game or holds the hosted-files grant (an invited account under
// [content] serveToInvited). This drives every route mwdata-routes answers (/mwdata-manifest.json,
// /mwdata-mods.json, /mwdata/<file>, GET and HEAD, whole and ranged) through the real gate the
// gateway and the world wire (esmOwnerGate + hostedFilesGrant), with every way of not being
// signed in, and checks a signed-in invited session gets the data.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer, type Server } from 'node:http';

import { mwDataRoutes } from '../src/net/mwdata-routes';
import { esmOwnerGate, hostedFilesGrant, MWDATA_COOKIE } from '../src/data/locker-routes';
import type { Locker } from '../src/data/locker';

const TOKENS: Record<string, string> = { 'tok-invited': 'invited', 'tok-plain': 'plain', 'tok-owner': 'owner', 'tok-banned': 'banned' };
const ACCOUNTS: Record<string, { invitedAt?: string; banned?: boolean }> = {
  invited: { invitedAt: '2026-11-01T00:00:00Z' },
  plain: {},
  owner: {},
  banned: { invitedAt: '2026-11-01T00:00:00Z', banned: true },
};

async function boot(switches: { serveToInvited: boolean; serveToAll: boolean }) {
  const dir = tmpDir('mwdata-signin-');
  writeFileSync(join(dir, 'Morrowind.esm'), 'ABCDEFGHIJ');
  mkdirSync(join(dir, 'Music', 'Explore'), { recursive: true });
  writeFileSync(join(dir, 'Music', 'Explore', 'track.mp3'), 'xyz');
  const locker = { ownsGame: async (k: string) => k === 'owner' } as unknown as Locker;
  const sessions = { resolve: (t: string) => TOKENS[t] };
  const grant = hostedFilesGrant({ get: async (k: string) => ACCOUNTS[k] }, () => switches);
  const route = mwDataRoutes({ gameDataDir: dir,
    modDoc: () => ({ version: 2 as const, entries: [{ file: 'Morrowind.esm', enabled: true }, { file: 'Tribunal.esm', enabled: false }], mods: [] }),
    mayServe: esmOwnerGate(locker, sessions as never, grant) });
  const srv: Server = createServer((req, res) => {
    void (async () => {
      if (!(await route(req, res, new URL(req.url ?? '/', 'http://x')))) { res.writeHead(404); res.end(); }
    })();
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  return { base, stop: () => new Promise<void>((r) => srv.close(() => r())) };
}

const PATHS = ['/mwdata-manifest.json', '/mwdata-mods.json', '/mwdata/Morrowind.esm', '/mwdata/Music/Explore/track.mp3'];

/** Every request shape StreamFS and the page make: GET, HEAD, a Range read. */
async function statuses(base: string, headers: Record<string, string>): Promise<string[]> {
  const out: string[] = [];
  for (const p of PATHS) {
    for (const [method, extra] of [['GET', {}], ['HEAD', {}], ['GET', { range: 'bytes=0-3' }]] as const) {
      const r = await fetch(base + p, { method, headers: { ...headers, ...extra } });
      await r.arrayBuffer();
      out.push(`${method}${'range' in extra ? '+range' : ''} ${p} ${r.status}${r.status === 404 ? ' ' + r.headers.get('cache-control') : ''}`);
    }
  }
  return out;
}

const NOT_SIGNED_IN: [string, Record<string, string>][] = [
  ['no credential at all', {}],
  ['an unknown Bearer token', { authorization: 'Bearer nope' }],
  ['an empty Bearer', { authorization: 'Bearer ' }],
  ['a Basic credential', { authorization: 'Basic dG9rLWludml0ZWQ=' }],
  ['an unknown cookie', { cookie: `${MWDATA_COOKIE}=nope` }],
  ['a valid token in some other cookie', { cookie: 'session=tok-invited' }],
];

test('OT3-1413: nothing is served to a request that is not signed in (every route, every method)', async () => {
  const h = await boot({ serveToInvited: true, serveToAll: true }); // the most open switches there are
  try {
    for (const [why, headers] of NOT_SIGNED_IN) {
      for (const line of await statuses(h.base, headers))
        srcMatch(line, / 404 no-store$/, `${why}: ${line}`);
    }
  } finally { await h.stop(); }
});

test('OT3-1413: a signed-in invited session gets the data (Bearer and the omw_mw cookie)', async () => {
  const h = await boot({ serveToInvited: true, serveToAll: false });
  try {
    for (const headers of [{ authorization: 'Bearer tok-invited' }, { cookie: `${MWDATA_COOKIE}=tok-invited` }] as Record<string, string>[]) {
      for (const line of await statuses(h.base, headers))
        srcMatch(line, / (200|206)$/, `invited ${JSON.stringify(headers)}: ${line}`);
    }
    const r = await fetch(h.base + '/mwdata/Morrowind.esm', { headers: { authorization: 'Bearer tok-invited', range: 'bytes=2-4' } });
    assert.equal(r.status, 206);
    assert.equal(await r.text(), 'CDE');
  } finally { await h.stop(); }
});

test('OT3-1413: signed in is not enough on its own: not invited, not an owner, or banned = nothing', async () => {
  const h = await boot({ serveToInvited: true, serveToAll: false });
  try {
    for (const tok of ['tok-plain', 'tok-banned']) {
      for (const line of await statuses(h.base, { authorization: `Bearer ${tok}` }))
        srcMatch(line, / 404 no-store$/, `${tok}: ${line}`);
    }
    // A verified owner still reads it (the upload path the online game uses).
    for (const line of await statuses(h.base, { authorization: 'Bearer tok-owner' }))
      srcMatch(line, / (200|206)$/, `owner: ${line}`);
  } finally { await h.stop(); }
});

test('OT3-1413: serveToInvited off stops the invited session at the next request', async () => {
  const sw = { serveToInvited: true, serveToAll: false };
  const h = await boot(sw);
  try {
    assert.equal((await fetch(h.base + '/mwdata-manifest.json', { headers: { authorization: 'Bearer tok-invited' } })).status, 200);
    sw.serveToInvited = false;
    assert.equal((await fetch(h.base + '/mwdata-manifest.json', { headers: { authorization: 'Bearer tok-invited' } })).status, 404);
  } finally { await h.stop(); }
});
