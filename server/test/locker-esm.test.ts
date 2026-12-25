// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// [setup] deliveryModel = "esm": a player proves ownership with the three master files and the
// server streams its own copy of everything else. What must hold: only an EXACT accepted hash
// counts (never name+size), the server hashes what actually landed rather than trusting the
// claim, and the hosted files are refused to anybody without verified ownership.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { ESM_MAX_BYTES, Locker } from '../src/data/locker';
import { KNOWN_EDITIONS } from '../src/core/editions';
import { esmOwnerGate, hostedFilesGrant, lockerRoutes, MWDATA_COOKIE } from '../src/data/locker-routes';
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
    srcMatch(String(!wrong.ok && wrong.detail), /^Morrowind\.esm: yours is a \d+-byte copy .*accepts English Game of the Year .*79837557 bytes/);
    // A genuine hash is genuine for ITS file only.
    const swapped = await locker.authorizeUpload('alice', { ...rec('Morrowind.esm'), name: 'Tribunal.esm' });
    assert.equal(!swapped.ok && swapped.reason, 'not-recognized');
    srcMatch(String(!swapped.ok && swapped.detail), /^Tribunal\.esm: .*4554200 bytes/);
    // Not one of the three, even when the server knows the file: esm mode asks for nothing else.
    assert.deepEqual(await locker.authorizeUpload('alice', { name: 'Morrowind.bsa', size: 5, sha256: sha('bsa') }),
      { ok: false, reason: 'not-recognized' });
    assert.deepEqual(await locker.authorizeUpload('alice', { ...rec('Morrowind.esm'), name: 'Evil.esm' }),
      { ok: false, reason: 'not-recognized' });
    const big = await locker.authorizeUpload('alice', { ...rec('Morrowind.esm'), size: ESM_MAX_BYTES + 1 });
    assert.equal(!big.ok && big.reason, 'too-large');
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
    srcMatch(String((r as { detail?: string }).detail), /^Morrowind\.esm: yours is a 12-byte copy/);
    assert.deepEqual(await locker.filesOf('mallory'), []);
    assert.equal(storage.blobs.size, 0, 'refused bytes are deleted');
    // Confirming an upload that never happened is refused too.
    const none = await locker.recordUploaded('mallory', rec('Tribunal.esm'));
    assert.equal(!none.ok && none.reason, 'incomplete');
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
    srcMatch(owner.headers.get('cache-control') ?? '', /^private,/);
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
  const grant = hostedFilesGrant(accounts, () => ({ serveToInvited, serveToAll: false }));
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

// OT3-1011: the open beta. With [content] serveToAll on, EVERY signed-in account reads the hosted
// copy with no invite and no upload; off, the same account is refused and sent to the upload
// (owned: false). Anonymous stays 404; a deleted account (no document) and a banned one hold no
// grant; the switch is read per request; an uploader is unaffected either way.
test('esm: serveToAll hands the hosted copy to a never-invited account, and only while it is on', async () => {
  const { locker, storage } = await mk();
  const dir = tmpDir('mwdata-all-');
  writeFileSync(join(dir, 'Morrowind.esm'), 'ABCDEFGHIJ');
  const tokens: Record<string, string> = { 'tok-alice': 'alice', 'tok-carol': 'carol', 'tok-dave': 'dave', 'tok-gone': 'gone', 'tok-ban': 'ban' };
  const sessions = { resolve: (t: string) => tokens[t] };
  const docs: Record<string, { invitedAt?: string; banned?: boolean }> = {
    alice: {}, carol: { invitedAt: '2026-11-16T00:00:00Z' }, dave: {}, ban: { banned: true } };
  const accounts = { get: async (k: string) => docs[k] };
  const sw = { serveToInvited: false, serveToAll: true };
  const grant = hostedFilesGrant(accounts, () => sw);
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
  const get = (path: string, tok?: string) => fetch(`${base}${path}`, { headers: tok ? { cookie: `${MWDATA_COOKIE}=${tok}` } : {} });
  const needed = async (tok: string) =>
    (await (await fetch(`${base}/locker/needed`, { headers: { authorization: `Bearer ${tok}` } })).json()) as { owned: boolean; grant?: string };
  try {
    await locker.attest('alice', [], 'ip');
    for (const n of Object.keys(BYTES) as EsmName[]) await upload(locker, storage, 'alice', n);

    assert.equal((await get('/mwdata/Morrowind.esm')).status, 404, 'anonymous: 404 even with serveToAll on');
    // dave: signed in, never invited, never uploaded.
    assert.equal((await get('/mwdata/Morrowind.esm', 'tok-dave')).status, 200, 'serveToAll: a never-invited account reads the hosted copy');
    assert.equal((await get('/mwdata-manifest.json', 'tok-dave')).status, 200);
    const dave = await needed('tok-dave');
    assert.equal(dave.owned, true, 'the page is told to skip the upload wizard');
    assert.equal(dave.grant, 'all');
    assert.equal((await needed('tok-carol')).grant, 'all', 'an invited account is covered too (serveToInvited is off here)');
    assert.equal((await needed('tok-alice')).grant, undefined, 'an uploader is owned on their own proof');
    assert.equal((await get('/mwdata/Morrowind.esm', 'tok-gone')).status, 404, 'a session with no account document holds no grant');
    assert.equal((await get('/mwdata/Morrowind.esm', 'tok-ban')).status, 404, 'a banned account holds no grant');

    // Both switches on: the invited account is named by its invite, the rest by serveToAll.
    sw.serveToInvited = true;
    assert.equal((await needed('tok-carol')).grant, 'invited');
    assert.equal((await needed('tok-dave')).grant, 'all');

    // Off: the next request is refused and the page is sent to the upload; the uploader keeps playing.
    sw.serveToAll = false; sw.serveToInvited = false;
    assert.equal((await get('/mwdata/Morrowind.esm', 'tok-dave')).status, 404, 'serveToAll off: refused');
    const off = await needed('tok-dave');
    assert.equal(off.owned, false, 'serveToAll off: sent to the upload');
    assert.equal(off.grant, undefined);
    assert.equal((await get('/mwdata/Morrowind.esm', 'tok-alice')).status, 200, 'owner-by-upload unchanged');
  } finally {
    await new Promise<void>((r) => { srv.closeAllConnections(); srv.close(() => r()); });
    await storage.stop();
  }
});

// OT3-700 / OT3-1011: the game page boots the hosted copy for that answer instead of opening the
// upload wizard, for ANY grant the server names ('invited' or 'all'). play/ is outside server/:
// skipped in the peer image build, where it is absent.
test('the game page skips the upload wizard for any hosted-files grant', (t) => {
  const page = join(process.cwd(), '..', 'play', 'index.html');
  if (!existsSync(page)) { t.skip('play/index.html is not in this tree'); return; }
  const html = readFileSync(page, 'utf8');
  srcMatch(html, /lkInvited = nj\.owned === true && typeof nj\.grant === 'string' && nj\.grant !== '';/);
  srcNoMatch(html, /nj\.grant === 'invited'/, "a grant of 'all' must not fall through to the upload wizard");
  const at = html.indexOf('if (lkInvited){');
  assert.ok(at > 0 && at < html.indexOf("append('[locker] first visit"), 'checked before the first-visit wizard');
});

// OT3-643: the owner of a French or German (or GOG English) copy proves ownership too. The
// catalogue (core/editions.ts) knows those masters by the MD5 in GOG's public depot manifests;
// the browser hashes SHA-256 only, so the claim is let through on the catalogued SIZE and the
// server's own read-back decides by MD5. A localized master is a proof, never the world's data.
const md5 = (s: string | Buffer) => createHash('md5').update(s).digest('hex');
const LOCALIZED = 'TES3 Morrowind, version francaise';

test('editions: an MD5 entry proves ownership from the bytes read back, and revokes when dropped', async () => {
  const { locker, storage, vanilla } = await mk([`Bloodmoon.esm:${sha(BYTES['Bloodmoon.esm'])}`, `Morrowind.esm:md5:${md5(LOCALIZED)}:${Buffer.byteLength(LOCALIZED)}`]);
  try {
    await locker.attest('amelie', [], 'ip');
    // The entry's size gates the claim before any byte.
    assert.equal((await locker.authorizeUpload('amelie', { name: 'Morrowind.esm', size: 999, sha256: 'e'.repeat(64) })).ok, false);
    // Her browser claims her file's SHA-256, which no list holds: authorized on the MD5 entry.
    const claim = { name: 'Morrowind.esm', size: Buffer.byteLength(LOCALIZED), sha256: sha(LOCALIZED) };
    const auth = await locker.authorizeUpload('amelie', claim);
    assert.ok(auth.ok, JSON.stringify(auth));
    storage.blobs.set(auth.key, Buffer.from(LOCALIZED));
    assert.deepEqual(await locker.recordUploaded('amelie', claim), { ok: true });
    const kept = (await locker.filesOf('amelie')).find((f) => f.name === 'Morrowind.esm');
    assert.equal(kept?.md5, md5(LOCALIZED), 'the measured MD5 is kept for ownsGame');
    assert.equal(kept?.sha256, sha(LOCALIZED), 'and the measured SHA-256 (for the docs)');
    for (const n of ['Tribunal.esm', 'Bloodmoon.esm'] as EsmName[]) assert.deepEqual(await upload(locker, storage, 'amelie', n), { ok: true });
    assert.equal(await locker.ownsGame('amelie'), true, 'a localized Morrowind.esm with the other two genuine: an owner');
    // Other bytes under the same claim: the read-back refuses them.
    await locker.attest('mallory', [], 'ip');
    const a2 = await locker.authorizeUpload('mallory', claim);
    assert.ok(a2.ok);
    storage.blobs.set(a2.key, Buffer.from('TES3 Morrowind, version pirate'));
    assert.equal((await locker.recordUploaded('mallory', claim)).ok, false);
    // The operator drops the entry: ownership built on it goes.
    locker.configureAccepted(vanilla, { esmHashes: [`Bloodmoon.esm:${sha(BYTES['Bloodmoon.esm'])}`] });
    assert.equal(await locker.ownsGame('amelie'), false);
    // An entry without a size lets any claim through to the read-back, which still decides.
    locker.configureAccepted(vanilla, { esmHashes: [`Morrowind.esm:md5:${md5(LOCALIZED)}`] });
    assert.equal((await locker.authorizeUpload('amelie', { name: 'Morrowind.esm', size: 999, sha256: 'e'.repeat(64) })).ok, true);
  } finally { await storage.stop(); }
});

test('editions: the catalogued French and German masters are accepted by default, and only at their size', async () => {
  const { locker, storage, vanilla } = await mk();
  try {
    await locker.attest('jean', [], 'ip');
    const fr = { name: 'Morrowind.esm', size: 80681814, sha256: 'a'.repeat(64) }; // GOG fr-FR Morrowind.esm
    const de = { name: 'Tribunal.esm', size: 6069165, sha256: 'b'.repeat(64) }; // GOG de-DE Tribunal.esm
    const gogEn = { name: 'Tribunal.esm', size: 4565686, sha256: 'c'.repeat(64) }; // GOG en-US Tribunal.esm
    for (const c of [fr, de, gogEn]) assert.equal((await locker.authorizeUpload('jean', c)).ok, true, `${c.name} ${c.size}`);
    const off = await locker.authorizeUpload('jean', { ...fr, size: fr.size + 1 });
    assert.equal(off.ok, false, 'a size no catalogued edition has is refused before any byte');
    // The bytes still decide: a French-sized file that is not the French master is refused.
    const auth = await locker.authorizeUpload('jean', fr);
    assert.ok(auth.ok);
    storage.blobs.set(auth.key, Buffer.alloc(16, 1));
    assert.equal((await locker.recordUploaded('jean', fr)).ok, false);
    const names = locker.acceptedEditions().map((e) => e.name);
    assert.deepEqual(names.map((n) => n.split(' ')[0]), ['English', 'English', 'French', 'German'], names.join(' | '));
    srcMatch(locker.acceptedEditionsText(), /^Any genuine English, French or German Game of the Year copy proves you own the game\. .*in English/);
    // Switched off: only this server's own copies and esmHashes.
    locker.configureAccepted(vanilla, { esmHashes: [], acceptKnownEditions: false });
    assert.equal((await locker.authorizeUpload('jean', fr)).ok, false);
    assert.deepEqual(locker.acceptedEditions(), [], 'stand-in copies match no catalogued edition');
    assert.equal(locker.acceptedEditionsText(), '');
  } finally { await storage.stop(); }
});

test('editions: an unknown edition is refused with a message naming every accepted one', async () => {
  const { locker, storage } = await mk();
  try {
    await locker.attest('olaf', [], 'ip');
    const r = await locker.authorizeUpload('olaf', { name: 'Morrowind.esm', size: 78000000, sha256: 'd'.repeat(64) });
    assert.equal(r.ok, false);
    const detail = String(!r.ok && r.detail);
    srcMatch(detail, /^Morrowind\.esm: yours is a 78000000-byte copy \(an edition this server does not know\); this server accepts /);
    for (const want of [/English Game of the Year \(1\.6\.1820\), 79837557 bytes/, /French Game of the Year \(1\.6\.1820, GOG\), 80681814 bytes/,
      /German Game of the Year \(1\.6\.1820, GOG\), 80640776 bytes/]) srcMatch(detail, want);
    assert.ok(!/[0-9a-f]{32}/.test(detail), 'no hash in a refusal');
  } finally { await storage.stop(); }
});

test('editions: /locker/needed tells the wizard which copies count; the page shows it', async (t) => {
  const { locker, storage } = await mk();
  const api = lockerRoutes({ locker, sessions: { resolve: (k: string) => (k === 'tok' ? 'amelie' : undefined) } });
  const srv: Server = createServer((req, res) => {
    void (async () => { if (!(await api(req, res, new URL(req.url ?? '/', 'http://x')))) { res.writeHead(404); res.end(); } })();
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const body = await (await fetch(`http://127.0.0.1:${(srv.address() as { port: number }).port}/locker/needed`,
      { headers: { authorization: 'Bearer tok' } })).json() as { editions?: string };
    assert.equal(body.editions, locker.acceptedEditionsText());
    srcMatch(String(body.editions), /French/);
  } finally {
    await new Promise<void>((r) => { srv.closeAllConnections(); srv.close(() => r()); });
    await storage.stop();
  }
  const page = join(process.cwd(), '..', 'play', 'index.html');
  if (!existsSync(page)) { t.skip('play/index.html is not in this tree'); return; }
  const html = readFileSync(page, 'utf8');
  srcMatch(html, /<p class="wz-p" id="lkwiz-editions" hidden><\/p>/);
  srcMatch(html, /typeof nj\.editions === 'string' && nj\.editions\) \{ edEl\.textContent = nj\.editions; edEl\.hidden = false; \}/);
});

test('editions: the catalogue is consistent (three masters each, sizes match data-edition.json for the harness edition)', (t) => {
  for (const e of KNOWN_EDITIONS) {
    assert.deepEqual(Object.keys(e.sizes).sort(), ['bloodmoon.esm', 'morrowind.esm', 'tribunal.esm'], e.name);
    for (const [n, h] of Object.entries(e.hashes ?? {})) {
      assert.ok(e.sizes[n] !== undefined, `${e.name}: a hash for ${n} with no size`);
      if (h.md5) srcMatch(h.md5, /^[0-9a-f]{32}$/);
      if (h.sha256) srcMatch(h.sha256, /^[0-9a-f]{64}$/);
    }
  }
  const de = join(process.cwd(), '..', 'wasm-build', 'data-edition.json');
  if (!existsSync(de)) { t.skip('wasm-build/ is not in this tree'); return; }
  const harness = (JSON.parse(readFileSync(de, 'utf8')) as { editions: { name: string; sizes: Record<string, number> }[] }).editions;
  for (const h of harness) {
    const mine = KNOWN_EDITIONS.find((e) => e.name === h.name);
    assert.ok(mine, `data-edition.json names "${h.name}", editions.ts does not`);
    for (const [n, size] of Object.entries(h.sizes)) assert.equal(mine!.sizes[n.toLowerCase()], size, `${h.name} ${n}`);
  }
});

test('2160: a changed copy of an accepted edition is called changed, not refused as what the server accepts', async () => {
  const { locker, storage } = await mk();
  try {
    await locker.attest('nils', [], 'ip');
    // Edited by a mod tool or spoiled on the disk: the size is the same, so the bytes are sent and then refused.
    const changed = Buffer.alloc(9631798, 7), claim = { name: 'Bloodmoon.esm', size: changed.length, sha256: createHash('sha256').update(changed).digest('hex') };
    const auth = await locker.authorizeUpload('nils', claim);
    assert.ok(auth.ok, 'the size of a known edition');
    storage.blobs.set(auth.key, changed);
    const r = await locker.recordUploaded('nils', claim);
    const said = String(!r.ok && r.detail);
    srcMatch(said, /^Bloodmoon\.esm: .*English Game of the Year.*changed/);
    assert.ok(!/this server accepts/.test(said), `not "yours is A; this server accepts A": ${said}`);
  } finally { await storage.stop(); }
});

test('2160: an upload the server could not read back is no foreign file, and one that is far too big is named', async () => {
  const { locker, storage } = await mk();
  try {
    await locker.attest('nils', [], 'ip');
    assert.deepEqual(await locker.recordUploaded('nils', rec('Tribunal.esm')), { ok: false, reason: 'incomplete' });
    const big = await locker.authorizeUpload('nils', { ...rec('Tribunal.esm'), size: ESM_MAX_BYTES + 1 });
    assert.equal(!big.ok && big.reason, 'too-large');
    srcMatch(String(!big.ok && big.detail), /^Tribunal\.esm: .*bigger than any edition/);
  } finally { await storage.stop(); }
});
