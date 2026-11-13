// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-44: the data-origin half. URL/config logic, the manifest header, the S3 upload tool against a
// local fake bucket (nothing leaves the machine, no real credential), and the page wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { parseDataOrigin, objectKey, dataUrl, versionTag, bucketCors, edgeHeaders } from '../src/net/data-origin';
import { mwDataRoutes } from '../src/net/mwdata-routes';

test('parseDataOrigin: empty is same-origin, https origins normalise, paths and plain http are refused', () => {
  assert.equal(parseDataOrigin(''), '');
  assert.equal(parseDataOrigin('  '), '');
  assert.equal(parseDataOrigin('https://data.example.com/'), 'https://data.example.com');
  assert.equal(parseDataOrigin('https://data.example.com:8443'), 'https://data.example.com:8443');
  assert.equal(parseDataOrigin('http://localhost:9000'), 'http://localhost:9000');
  assert.throws(() => parseDataOrigin('http://data.example.com'), /https/);
  assert.throws(() => parseDataOrigin('https://data.example.com/mwdata'), /origin only/);
  assert.throws(() => parseDataOrigin('https://data.example.com/?a=1'), /origin only/);
  assert.throws(() => parseDataOrigin('https://u:p@data.example.com'), /credentials/);
  assert.throws(() => parseDataOrigin('not a url'), /not a URL/);
});

test('objectKey and dataUrl: prefix, encoding, version tag, same-origin fallback', () => {
  assert.equal(objectKey('mwdata', 'Data Files/a b.bsa'), 'mwdata/Data Files/a b.bsa');
  assert.equal(objectKey('/mwdata/', 'Morrowind.esm'), 'mwdata/Morrowind.esm');
  assert.equal(objectKey('', 'x.esm'), 'x.esm');
  assert.throws(() => objectKey('mwdata', '../etc/passwd'));
  assert.throws(() => objectKey('mwdata', 'a//b'));
  assert.equal(versionTag(35, 36), 'z.10');
  assert.equal(dataUrl('', 'mwdata', 'Music/a b.mp3', 35, 36), 'mwdata/Music/a%20b.mp3?v=z.10');
  assert.equal(dataUrl('https://d.example.com', 'mwdata', 'Music/a b.mp3', 35, 36), 'https://d.example.com/mwdata/Music/a%20b.mp3?v=z.10');
  assert.equal(dataUrl('https://d.example.com', '', 'x.esm', 1, 0), 'https://d.example.com/x.esm?v=1.0');
});

test('bucketCors and edgeHeaders: exact origins, Range allowed in, Content-Range out, Vary: Origin, CORP', () => {
  const c = bucketCors(['https://play.example.com/', 'https://play.example.com', 'https://b.example.com']).CORSRules[0] as Record<string, string[]>;
  assert.deepEqual(c.AllowedOrigins, ['https://play.example.com', 'https://b.example.com']);
  assert.deepEqual(c.AllowedMethods, ['GET', 'HEAD']);
  assert.ok(c.AllowedHeaders!.includes('Range') && c.ExposeHeaders!.includes('Content-Range'));
  assert.ok(!c.AllowedOrigins.includes('*'));
  assert.throws(() => bucketCors([]));
  assert.throws(() => bucketCors(['https://x.example.com/path']));
  const h = edgeHeaders('https://play.example.com');
  assert.equal(h.vary, 'Origin');
  assert.equal(h['cross-origin-resource-policy'], 'cross-origin');
  assert.equal(h['access-control-allow-origin'], 'https://play.example.com');
  assert.match(String(h['cache-control']), /immutable/);
});

test('the manifest carries X-Mwdata-Origin only when a data origin is configured, and 304s keep it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mwo-'));
  writeFileSync(join(dir, 'Morrowind.esm'), 'ABCDEFGHIJ');
  let origin = '';
  const route = mwDataRoutes({ gameDataDir: dir, mayServe: () => true, dataOrigin: () => origin });
  const srv = createServer((req, res) => { void (async () => { if (!(await route(req, res, new URL(req.url ?? '/', 'http://x')))) { res.writeHead(404); res.end(); } })(); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try {
    const a = await fetch(`${base}/mwdata-manifest.json`);
    assert.equal(a.headers.get('x-mwdata-origin'), null);
    origin = 'https://data.example.com';
    const b = await fetch(`${base}/mwdata-manifest.json`);
    assert.equal(b.headers.get('x-mwdata-origin'), 'https://data.example.com');
    const c = await fetch(`${base}/mwdata-manifest.json`, { headers: { 'if-none-match': String(b.headers.get('etag')) } });
    assert.equal(c.status, 304);
    assert.equal(c.headers.get('x-mwdata-origin'), 'https://data.example.com');
    // the file itself is still served by the origin (the fallback path)
    const f = await fetch(`${base}/mwdata/Morrowind.esm`, { headers: { range: 'bytes=2-4' } });
    assert.equal(f.status, 206);
    assert.equal(await f.text(), 'CDE');
  } finally { await new Promise<void>((r) => srv.close(() => r())); }
});

test('config: [content] dataOrigin defaults to empty, is normalised, and a bad value names the key', async () => {
  const { loadConfig } = await import('../src/config');
  const dir = mkdtempSync(join(tmpdir(), 'mwo-cfg-'));
  assert.equal(loadConfig(dir).content.dataOrigin, '');
  writeFileSync(join(dir, 'config.toml'), '[content]\ndataOrigin = "https://data.example.com/"\n');
  assert.equal(loadConfig(dir).content.dataOrigin, 'https://data.example.com');
  writeFileSync(join(dir, 'config.toml'), '[content]\ndataOrigin = "https://data.example.com/x"\n');
  assert.throws(() => loadConfig(dir), /dataOrigin/);
});

test('mwdata-upload: AWS SigV4 test vector, then a dry run sends nothing and an upload against a fake bucket skips what is current', async () => {
  // @ts-ignore untyped .mjs tool
  const { signV4, plan, walk, putIfChanged, parseArgs, corsDocument } = await import('../tools/mwdata-upload.mjs');
  // AWS SigV4 test suite "get-vanilla" (public example credentials)
  const h = signV4({ method: 'GET', url: 'https://example.amazonaws.com/', region: 'us-east-1', service: 'service',
    accessKey: 'AKIDEXAMPLE', secretKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY', now: new Date('2015-08-30T12:36:00Z') });
  assert.match(h.authorization, /Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31$/);

  const dir = mkdtempSync(join(tmpdir(), 'mwu-'));
  writeFileSync(join(dir, 'Morrowind.bsa'), 'x'.repeat(100));
  mkdirSync(join(dir, 'Music'), { recursive: true });
  writeFileSync(join(dir, 'Music', 'a b.mp3'), 'yy');
  mkdirSync(join(dir, 'mods', 'm'), { recursive: true });
  writeFileSync(join(dir, 'mods', 'm', 'mod.esp'), 'z');
  mkdirSync(join(dir, '.secret'));
  writeFileSync(join(dir, '.secret', 'k'), 'k');
  const files = plan(await walk(dir), 'mwdata');
  assert.deepEqual(files.map((f: { key: string }) => f.key), ['mwdata/Morrowind.bsa', 'mwdata/Music/a b.mp3']);

  // a fake bucket that records requests, keeps objects, and checks the signature header is present
  const store = new Map<string, { len: number; v: string; cc: string }>();
  const seen: string[] = [];
  const srv = createServer((req: IncomingMessage, res) => {
    const key = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    seen.push(`${req.method} ${key}`);
    assert.match(String(req.headers.authorization), /^AWS4-HMAC-SHA256 Credential=TESTKEY\//);
    if (req.method === 'HEAD') {
      const o = store.get(key);
      if (!o) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-length': String(o.len), 'x-amz-meta-v': o.v }); res.end(); return;
    }
    let n = 0;
    req.on('data', (c: Buffer) => { n += c.length; });
    req.on('end', () => { store.set(key, { len: n, v: String(req.headers['x-amz-meta-v']), cc: String(req.headers['cache-control']) }); res.writeHead(200); res.end(); });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const o = { endpoint: `http://127.0.0.1:${(srv.address() as { port: number }).port}`, bucket: 'bkt', region: 'gra', accessKey: 'TESTKEY', secretKey: 'not-a-real-secret' };
  try {
    assert.equal(await putIfChanged(o, files[0]), 'uploaded');
    assert.equal(await putIfChanged(o, files[1]), 'uploaded');
    assert.equal(store.get('/bkt/mwdata/Morrowind.bsa')?.len, 100);
    assert.match(store.get('/bkt/mwdata/Morrowind.bsa')!.cc, /immutable/);
    assert.equal(await putIfChanged(o, files[0]), 'skipped');
    // a changed file (new version tag) is uploaded again
    assert.equal(await putIfChanged(o, { ...files[0], v: 'new' }), 'uploaded');
  } finally { await new Promise<void>((r) => srv.close(() => r())); }
  assert.ok(seen.includes('PUT /bkt/mwdata/Music/a b.mp3'));

  // the CLI is a dry run without --yes: it must not even open a socket (no credentials needed)
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, [join(process.cwd(), 'tools', 'mwdata-upload.mjs'), '--dir', dir, '--bucket', 'b', '--endpoint', 'http://127.0.0.1:1'],
    { encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /DRY RUN: nothing was sent/);
  const y = spawnSync(process.execPath, [join(process.cwd(), 'tools', 'mwdata-upload.mjs'), '--dir', dir, '--bucket', 'b', '--endpoint', 'http://127.0.0.1:1', '--yes'],
    { encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } });
  assert.equal(y.status, 2);
  assert.match(y.stderr, /S3_ACCESS_KEY_ID/);

  assert.throws(() => parseArgs(['--dir', 'x']), /--bucket/);
  assert.deepEqual(corsDocument(['https://p.example.com/']).CORSRules[0].AllowedOrigins, ['https://p.example.com']);
});

test('page wiring: the manifest header, a probe with fallback, and a same-origin cache key', () => {
  const html = join(process.cwd(), '..', 'play', 'index.html');
  const sfs = join(process.cwd(), '..', 'play', 'streamfs.js');
  if (!existsSync(html) || !existsSync(sfs)) return; // not part of the server image
  const h = readFileSync(html, 'utf8');
  assert.match(h, /x-mwdata-origin/);
  assert.match(h, /Range: 'bytes=0-0'/);
  assert.match(h, /r\.status !== 206/);
  assert.match(h, /using this origin/);
  assert.match(h, /StreamFS\.mount\('\/mwdata\/' \+ f\.p, window\.__mwDataOrigin \?/);
  const s = readFileSync(sfs, 'utf8');
  assert.match(s, /mount\(path, url, size, mtime, canon\)/);
  assert.match(s, /const u = canon \? new URL\(canon, location\.href\) : new URL\(abs\)/);
});
