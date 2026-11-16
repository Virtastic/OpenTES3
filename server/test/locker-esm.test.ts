// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// [setup] deliveryModel = "esm": a player proves ownership with the three master files and the
// server streams its own copy of everything else. What must hold: only an EXACT accepted hash
// counts (never name+size), the server hashes what actually landed rather than trusting the
// claim, and the hosted files are refused to anybody without verified ownership.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { ESM_MAX_BYTES, Locker } from '../src/data/locker';
import { esmOwnerGate, invitedGrant, lockerRoutes, MWDATA_COOKIE } from '../src/data/locker-routes';
import { mwDataRoutes } from '../src/net/mwdata-routes';
import { tmpDataDir } from './helpers';

const BYTES = { 'Morrowind.esm': 'TES3 morrowind', 'Tribunal.esm': 'TES3 tribunal', 'Bloodmoon.esm': 'TES3 bloodmoon' };
type EsmName = keyof typeof BYTES;
const sha = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
const rec = (name: string, body = BYTES[name as EsmName] ?? 'x') => ({ name, size: Buffer.byteLength(body), sha256: sha(body) });

/** Storage whose presigned GETs are real URLs on a local server, so recordUploaded's read-back
 *  is the same fetch it does against S3. `oversize` keys stream past ESM_MAX_BYTES lazily. */
async function liveStorage() {
  const blobs = new Map<string, Buffer>();
  const oversize = new Set<string>();
  const deletes: string[] = [];
  const srv: Server = createServer((req, res) => {
    const key = decodeURIComponent((req.url ?? '/').slice(1));
    if (oversize.has(key)) {
      res.writeHead(200);
      const chunk = Buffer.alloc(1 << 20);
      let left = ESM_MAX_BYTES / chunk.length + 2;
      const pump = (): void => { while (left-- > 0) if (!res.write(chunk)) { res.once('drain', pump); return; } res.end(); };
      pump();
      return;
    }
    const b = blobs.get(key);
    if (!b) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-length': b.length }); res.end(b);
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/`;
  return {
    blobs, oversize, deletes,
    stop: () => new Promise<void>((r) => { srv.closeAllConnections(); srv.close(() => r()); }),
    async presignPut(key: string) { return `${base}${encodeURIComponent(key)}?put`; },
    async presignGet(key: string) { return `${base}${encodeURIComponent(key)}`; },
    async delete(key: string) { deletes.push(key); blobs.delete(key); },
  };
}

async function mk(esmHashes: string[] = [`Bloodmoon.esm:${sha(BYTES['Bloodmoon.esm'])}`]) {
  const storage = await liveStorage();
  const locker = new Locker({ dataDir: tmpDataDir(), maxBytesPerAccount: 2 ** 30, storage });
  // The server's own copies (its vanilla manifest) hold two of the three; the third comes from
  // [locker] esmHashes, the "other genuine releases" list.
  const vanilla = { files: [rec('Morrowind.esm'), rec('Tribunal.esm'), { name: 'Morrowind.bsa', size: 5, sha256: sha('bsa') }] };
  locker.configureAccepted(vanilla, { esmHashes });
  return { locker, storage, vanilla };
}

/** authorize + "PUT" + confirm, the wizard's three calls. */
async function upload(locker: Locker, storage: Awaited<ReturnType<typeof liveStorage>>, acct: string, name: EsmName, body?: string) {
  const claim = rec(name);
  const auth = await locker.authorizeUpload(acct, claim);
  if (!auth.ok) return auth;
  storage.blobs.set(auth.key, Buffer.from(body ?? BYTES[name]));
  return locker.recordUploaded(acct, claim);
}

test('esm: the checklist is exactly the three ESMs, all required', async () => {
  const { locker, storage } = await mk();
  try {
    assert.deepEqual(locker.requiredManifest().map((n) => [n.name, n.required]),
      [['Morrowind.esm', true], ['Tribunal.esm', true], ['Bloodmoon.esm', true]]);
  } finally { await storage.stop(); }
});

test('esm: a genuine hash is authorized; wrong hash, wrong name and oversize are refused', async () => {
  const { locker, storage } = await mk();
  try {
    await locker.attest('alice', [rec('Morrowind.esm')], 'ip');
    const ok = await locker.authorizeUpload('alice', rec('Morrowind.esm'));
    assert.equal(ok.ok, true);
    // Case is canonicalized, so the key is the one recordUploaded reads.
    const lower = await locker.authorizeUpload('alice', { ...rec('Morrowind.esm'), name: 'morrowind.esm' });
    assert.ok(lower.ok && lower.key.endsWith('/Morrowind.esm'));
    // The extra-list hash counts too.
    assert.equal((await locker.authorizeUpload('alice', rec('Bloodmoon.esm'))).ok, true);

    // OT3-369: a refused master names the release this server accepts.
    const wrong = await locker.authorizeUpload('alice', { ...rec('Morrowind.esm'), sha256: 'f'.repeat(64) });
    assert.equal(wrong.ok, false);
    assert.equal(!wrong.ok && wrong.reason, 'not-recognized');
    assert.match(String(!wrong.ok && wrong.detail), /^Morrowind\.esm: yours is a \d+-byte copy .*accepts English Game of the Year .*79837557 bytes/);
    // A genuine hash is genuine for ITS file only.
    const swapped = await locker.authorizeUpload('alice', { ...rec('Morrowind.esm'), name: 'Tribunal.esm' });
    assert.equal(!swapped.ok && swapped.reason, 'not-recognized');
    assert.match(String(!swapped.ok && swapped.detail), /^Tribunal\.esm: .*4554200 bytes/);
    // Not one of the three, even when the server knows the file: esm mode asks for nothing else.
    assert.deepEqual(await locker.authorizeUpload('alice', { name: 'Morrowind.bsa', size: 5, sha256: sha('bsa') }),
      { ok: false, reason: 'not-recognized' });
    assert.deepEqual(await locker.authorizeUpload('alice', { ...rec('Morrowind.esm'), name: 'Evil.esm' }),
      { ok: false, reason: 'not-recognized' });
    assert.deepEqual(await locker.authorizeUpload('alice', { ...rec('Morrowind.esm'), size: ESM_MAX_BYTES + 1 }),
      { ok: false, reason: 'too-large' });
  } finally { await storage.stop(); }
});

test('esm: ownership needs all three verified by the server reading the bytes back', async () => {
  const { locker, storage } = await mk();
  try {
    await locker.attest('alice', [], 'ip');
    assert.deepEqual(await upload(locker, storage, 'alice', 'Morrowind.esm'), { ok: true });
    assert.deepEqual(await upload(locker, storage, 'alice', 'Tribunal.esm'), { ok: true });
    assert.equal(await locker.ownsGame('alice'), false, 'two of three is not ownership');
    assert.deepEqual(await upload(locker, storage, 'alice', 'Bloodmoon.esm'), { ok: true });
    assert.equal(await locker.ownsGame('alice'), true);
    assert.equal(await locker.ownsGame('bob'), false);
    // The bytes are not kept: the server hosts its own copy.
    assert.equal(storage.blobs.size, 0);
    assert.deepEqual(storage.deletes.sort(),
      ['gamedata/alice/Bloodmoon.esm', 'gamedata/alice/Morrowind.esm', 'gamedata/alice/Tribunal.esm']);
    assert.ok((await locker.filesOf('alice')).every((f) => f.verified === true));
  } finally { await storage.stop(); }
});

test('esm: a genuine claim over foreign bytes is refused and records nothing', async () => {
  const { locker, storage } = await mk();
  try {
    await locker.attest('mallory', [], 'ip');
    const r = await upload(locker, storage, 'mallory', 'Morrowind.esm', 'not the game');
    assert.equal(r.ok, false);
    assert.equal((r as { reason?: string }).reason, 'not-recognized');
    assert.match(String((r as { detail?: string }).detail), /^Morrowind\.esm: yours is a 12-byte copy/);
    assert.deepEqual(await locker.filesOf('mallory'), []);
    assert.equal(storage.blobs.size, 0, 'refused bytes are deleted');
    // Confirming an upload that never happened is refused the same way.
    const none = await locker.recordUploaded('mallory', rec('Tribunal.esm'));
    assert.equal(!none.ok && none.reason, 'not-recognized');
  } finally { await storage.stop(); }
});

test('esm: bytes past the cap are refused even when the declared size was small', async () => {
  const { locker, storage } = await mk();
  try {
    await locker.attest('mallory', [], 'ip');
    const auth = await locker.authorizeUpload('mallory', rec('Morrowind.esm'));
    assert.ok(auth.ok);
    storage.oversize.add(auth.key);
    assert.deepEqual(await locker.recordUploaded('mallory', rec('Morrowind.esm')), { ok: false, reason: 'too-large' });
    assert.deepEqual(await locker.filesOf('mallory'), []);
  } finally { await storage.stop(); }
});

test('esm: dropping a hash from the accepted set revokes ownership built on it', async () => {
  const { locker, storage, vanilla } = await mk();
  try {
    await locker.attest('alice', [], 'ip');
    for (const n of Object.keys(BYTES) as EsmName[]) await upload(locker, storage, 'alice', n);
    assert.equal(await locker.ownsGame('alice'), true);
    locker.configureAccepted(vanilla, { esmHashes: [] });
    assert.equal(await locker.ownsGame('alice'), false);
  } finally { await storage.stop(); }
});

test('esm: hosted files go only to a verified owner, never cached by a shared cache', async () => {
  const { locker, storage } = await mk();
  const dir = tmpDir('mwdata-esm-');
  writeFileSync(join(dir, 'Morrowind.esm'), 'ABCDEFGHIJ');
  const sessions = { resolve: (t: string) => ({ 'tok-alice': 'alice', 'tok-bob': 'bob' } as Record<string, string>)[t] };
  const gate = esmOwnerGate(locker, sessions);
  const routes = {
    gated: mwDataRoutes({ gameDataDir: dir, mayServe: gate }),
    // No gate wired fails closed.
    ungated: mwDataRoutes({ gameDataDir: dir }),
  };
  const srv: Server = createServer((req: IncomingMessage, res) => {
    const route = req.url?.startsWith('/ungated/') ? routes.ungated : routes.gated;
    const url = new URL((req.url ?? '/').replace(/^\/ungated/, ''), 'http://x');
    void (async () => { if (!(await route(req, res, url))) { res.writeHead(404); res.end(); } })();
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try {
    await locker.attest('alice', [], 'ip');
    for (const n of Object.keys(BYTES) as EsmName[]) await upload(locker, storage, 'alice', n);

    const anon = await fetch(`${base}/mwdata/Morrowind.esm`);
    assert.equal(anon.status, 404);
    assert.equal(anon.headers.get('cache-control'), 'no-store');
    const bob = await fetch(`${base}/mwdata/Morrowind.esm`, { headers: { cookie: `${MWDATA_COOKIE}=tok-bob` } });
    assert.equal(bob.status, 404, 'signed in is not enough: bob never proved ownership');

    // The engine's StreamFS reads carry the cookie, not a Bearer header.
    const owner = await fetch(`${base}/mwdata/Morrowind.esm`, { headers: { cookie: `${MWDATA_COOKIE}=tok-alice` } });
    assert.equal(owner.status, 200);
    assert.equal(await owner.text(), 'ABCDEFGHIJ');
    assert.match(owner.headers.get('cache-control') ?? '', /^private,/);
    const viaBearer = await fetch(`${base}/mwdata-manifest.json`, { headers: { authorization: 'Bearer tok-alice' } });
    assert.equal(viaBearer.status, 200);
    assert.equal(viaBearer.headers.get('cache-control'), 'private, no-cache');

    const ungated = await fetch(`${base}/ungated/mwdata/Morrowind.esm`, { headers: { cookie: `${MWDATA_COOKIE}=tok-alice` } });
    assert.equal(ungated.status, 404);
  } finally {
    await new Promise<void>((r) => { srv.closeAllConnections(); srv.close(() => r()); });
    await storage.stop();
  }
});

// OT3-700: with [content] serveToInvited on, an account that redeemed the invite code reads the
// hosted copy with no upload. The switch is read per request; uploaders are unaffected; an
// anonymous visitor still gets 404 (ci/jenkins/sp-gate.sh checks that on the live box).
test('esm: an invited account reads the hosted copy while serveToInvited is on, and only then', async () => {
  const { locker, storage } = await mk();
  const dir = tmpDir('mwdata-invited-');
  writeFileSync(join(dir, 'Morrowind.esm'), 'ABCDEFGHIJ');
  const tokens: Record<string, string> = { 'tok-alice': 'alice', 'tok-carol': 'carol', 'tok-dave': 'dave' };
  const sessions = { resolve: (t: string) => tokens[t] };
  const accounts = { get: async (k: string) => (k === 'carol' ? { invitedAt: '2026-11-16T00:00:00Z' } : {}) };
  let serveToInvited = true;
  const grant = invitedGrant(accounts, () => serveToInvited);
  const gate = esmOwnerGate(locker, sessions, grant);
  const files = mwDataRoutes({ gameDataDir: dir, mayServe: gate });
  const lockerApi = lockerRoutes({ locker, sessions, hostedGrant: grant });
  const srv: Server = createServer((req: IncomingMessage, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    void (async () => {
      if (!(await files(req, res, url)) && !(await lockerApi(req, res, url))) { res.writeHead(404); res.end(); }
    })();
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const get = (path: string, tok?: string, range?: string) => fetch(`${base}${path}`, {
    headers: { ...(tok ? { cookie: `${MWDATA_COOKIE}=${tok}` } : {}), ...(range ? { range } : {}) } });
  const needed = async (tok: string) =>
    (await (await fetch(`${base}/locker/needed`, { headers: { authorization: `Bearer ${tok}` } })).json()) as { owned: boolean; grant?: string };
  try {
    await locker.attest('alice', [], 'ip');
    for (const n of Object.keys(BYTES) as EsmName[]) await upload(locker, storage, 'alice', n);

    assert.equal((await get('/mwdata/Morrowind.esm')).status, 404, 'anonymous: 404');
    assert.equal((await get('/mwdata-manifest.json')).status, 404, 'anonymous manifest: 404');
    assert.equal((await get('/mwdata/Morrowind.esm', 'tok-dave')).status, 404, 'signed in, not invited, no upload: 404');

    const whole = await get('/mwdata/Morrowind.esm', 'tok-carol');
    assert.equal(whole.status, 200, 'invited + switch on');
    assert.equal(await whole.text(), 'ABCDEFGHIJ');
    const part = await get('/mwdata/Morrowind.esm', 'tok-carol', 'bytes=2-4');
    assert.equal(part.status, 206);
    assert.equal(await part.text(), 'CDE');
    assert.equal((await get('/mwdata-manifest.json', 'tok-carol')).status, 200);
    // The page skips the upload wizard on this answer.
    const carol = await needed('tok-carol');
    assert.equal(carol.owned, true);
    assert.equal(carol.grant, 'invited');
    const alice = await needed('tok-alice');
    assert.equal(alice.owned, true);
    assert.equal(alice.grant, undefined, 'an uploader is owned on their own proof');
    assert.equal((await needed('tok-dave')).owned, false);

    // Switched off: the very next request is refused (not cached), and the uploader is unaffected.
    serveToInvited = false;
    assert.equal((await get('/mwdata/Morrowind.esm', 'tok-carol', 'bytes=0-1')).status, 404);
    const off = await needed('tok-carol');
    assert.equal(off.owned, false);
    assert.equal(off.grant, undefined);
    assert.equal((await get('/mwdata/Morrowind.esm', 'tok-alice')).status, 200, 'owner-by-upload unchanged');
  } finally {
    await new Promise<void>((r) => { srv.closeAllConnections(); srv.close(() => r()); });
    await storage.stop();
  }
});

// OT3-700: the game page boots the hosted copy for that answer instead of opening the upload
// wizard. play/ is outside server/: skipped in the peer image build, where it is absent.
test('the game page skips the upload wizard for an invited grant', (t) => {
  const page = join(process.cwd(), '..', 'play', 'index.html');
  if (!existsSync(page)) { t.skip('play/index.html is not in this tree'); return; }
  const html = readFileSync(page, 'utf8');
  assert.match(html, /lkInvited = nj\.owned === true && nj\.grant === 'invited';/);
  const at = html.indexOf('if (lkInvited){');
  assert.ok(at > 0 && at < html.indexOf("append('[locker] first visit"), 'checked before the first-visit wizard');
});
