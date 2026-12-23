// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-44: publish the hosted /mwdata library to an S3-compatible bucket (OVH Object Storage), the
// bulk-bytes origin behind `[content] dataOrigin` (docs/MWDATA-DATA-ORIGIN.md).
//
//   node tools/mwdata-upload.mjs --dir '<Data Files>' --bucket NAME --endpoint https://s3.<region>.io.cloud.ovh.net
//        [--region gra] [--prefix mwdata] [--concurrency 4] [--json plan.json] [--yes]
//   node tools/mwdata-upload.mjs --print-cors https://play.example.com[,https://other]
//
// DRY RUN BY DEFAULT: without --yes nothing is sent, not even a HEAD; the plan (every key, its size
// and the bytes that would go up) is printed. With --yes each file is HEADed first and skipped when
// the bucket already holds the same size and the same version tag, so a re-run uploads only what
// changed. Credentials come from the environment (S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY), never
// from an argument and never from a file in the repo.
//
// Key layout: `<prefix>/<path under Data Files>`, the same paths as the manifest; the page adds the
// per-file ?v= (size.mtime in base 36) to every read, so a changed file is a new URL. The folder
// walk matches the manifest's (dot-folders, __pycache__, node_modules and the mods/ folder are
// skipped: mods are mutable and stay on the origin). Path-style addressing (endpoint/bucket/key).
// Signing is SigV4 with an unsigned payload (https only), streamed, so a 300 MB BSA is not buffered.
//
// What the retail files mean for hosting is docs/LEGAL.md's question, not this tool's. A public-read
// bucket is readable by anyone who guesses a URL; see the doc for what that does to the account gate.

import { createHash, createHmac } from 'node:crypto';
import { createReadStream, writeFileSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const SKIP_DIR = /^(\.|__pycache__$|node_modules$)/;
/** OT3-2657: the operator's Morrowind.ini never goes into a bucket nobody signs in to (src/data/ini-texts.ts INI_FILE). */
const INI_FILE = /^morrowind[^/\\]*\.ini/i;
const hex = (b) => createHash('sha256').update(b).digest('hex');
const hmac = (k, d) => createHmac('sha256', k).update(d).digest();
const encodeRfc3986 = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

/** The per-file version tag the page puts in ?v= (play/index.html): size.mtime, base 36. */
export const versionTag = (size, mtimeMs) => `${size.toString(36)}.${Math.floor(mtimeMs || 0).toString(36)}`;

/** `<prefix>/<path>`; refuses '..' and empty segments. */
export function objectKey(prefix, path) {
  const p = prefix.replace(/^\/+|\/+$/g, '');
  const rel = path.replace(/^\/+/, '');
  if (rel === '' || rel.split('/').some((seg) => seg === '..' || seg === '')) throw new Error(`bad object path "${path}"`);
  return p === '' ? rel : `${p}/${rel}`;
}

/** The Data Files walk, the manifest's rules: forward slashes, skip dot-folders and the mods dir. */
export async function walk(root, dir = root, out = []) {
  let names;
  try { names = await readdir(dir); } catch { return out; }
  for (const name of names.sort()) {
    if (SKIP_DIR.test(name) || INI_FILE.test(name)) continue;
    const full = join(dir, name);
    if (dir === root && name === 'mods') continue;
    let st;
    try { st = await stat(full); } catch { continue; }
    if (st.isDirectory()) await walk(root, full, out);
    else if (st.isFile()) out.push({ p: relative(root, full).split(sep).join('/'), s: st.size, m: Math.floor(st.mtimeMs), full });
  }
  return out;
}

export const contentType = (p) => (/\.json$/i.test(p) ? 'application/json' : 'application/octet-stream');

/** The upload plan: every file with its key, version and headers. Pure given the file list. */
export function plan(files, prefix) {
  return files.map((f) => ({ ...f, key: objectKey(prefix, f.p), v: versionTag(f.s, f.m) }));
}

/** AWS Signature V4 for one request. `headers` are the ones to sign (lower-case names; host is
 *  derived from the URL). Returns the headers to send, including Authorization. */
export function signV4({ method, url, headers = {}, region, service = 's3', accessKey, secretKey, payloadHash, now = new Date() }) {
  const u = new URL(url);
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);
  const h = { ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim()])), host: u.host, 'x-amz-date': amzDate };
  if (payloadHash !== undefined && h['x-amz-content-sha256'] === undefined && service === 's3') h['x-amz-content-sha256'] = payloadHash;
  const names = Object.keys(h).sort();
  const canonQuery = [...u.searchParams.entries()].map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1)).map((e) => e.join('=')).join('&');
  const canonPath = u.pathname.split('/').map((seg) => encodeRfc3986(decodeURIComponent(seg))).join('/');
  const canon = [method, canonPath, canonQuery, names.map((n) => `${n}:${h[n]}\n`).join(''), names.join(';'), payloadHash ?? hex('')].join('\n');
  const scope = `${day}/${region}/${service}/aws4_request`;
  const sts = ['AWS4-HMAC-SHA256', amzDate, scope, hex(canon)].join('\n');
  const key = hmac(hmac(hmac(hmac('AWS4' + secretKey, day), region), service), 'aws4_request');
  const signature = createHmac('sha256', key).update(sts).digest('hex');
  h.authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`;
  return h;
}

const keyUrl = (o, key) => `${o.endpoint.replace(/\/$/, '')}/${encodeRfc3986(o.bucket)}/${key.split('/').map(encodeRfc3986).join('/')}`;

/** HEAD then (if needed) PUT one planned file. Returns 'skipped' | 'uploaded'. `fetchImpl` is injectable for tests. */
export async function putIfChanged(o, f, fetchImpl = fetch) {
  const url = keyUrl(o, f.key);
  const sign = (method, extra, payloadHash) => signV4({ method, url, headers: extra, region: o.region, accessKey: o.accessKey, secretKey: o.secretKey, payloadHash });
  const head = await fetchImpl(url, { method: 'HEAD', headers: sign('HEAD', {}, hex('')) });
  if (head.ok && Number(head.headers.get('content-length')) === f.s && head.headers.get('x-amz-meta-v') === f.v) return 'skipped';
  if (head.status !== 404 && !head.ok) throw new Error(`HEAD ${f.key}: HTTP ${head.status}`);
  const extra = { 'content-length': f.s, 'content-type': contentType(f.p), 'cache-control': 'public, max-age=31536000, immutable', 'x-amz-meta-v': f.v };
  const r = await fetchImpl(url, { method: 'PUT', headers: sign('PUT', extra, 'UNSIGNED-PAYLOAD'), body: createReadStream(f.full), duplex: 'half' });
  if (!r.ok) throw new Error(`PUT ${f.key}: HTTP ${r.status}`);
  return 'uploaded';
}

/** The PutBucketCors rules the bucket needs (mirrors net/data-origin.ts bucketCors, which the server tests pin). */
export function corsDocument(pageOrigins) {
  const origins = [...new Set(pageOrigins.map((s) => s.trim().replace(/\/$/, '')).filter(Boolean))];
  if (origins.length === 0 || origins.some((x) => !/^https?:\/\/[^/]+$/.test(x))) throw new Error('--print-cors wants one or more page origins (https://host)');
  return { CORSRules: [{ AllowedOrigins: origins, AllowedMethods: ['GET', 'HEAD'], AllowedHeaders: ['Range', 'If-Range', 'If-None-Match', 'If-Modified-Since'],
    ExposeHeaders: ['Content-Range', 'Content-Length', 'Accept-Ranges', 'ETag'], MaxAgeSeconds: 86400 }] };
}

export function parseArgs(argv) {
  const o = { prefix: 'mwdata', region: 'gra', concurrency: 4, yes: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--yes') { o.yes = true; continue; }
    const v = argv[++i];
    if (v === undefined) throw new Error(`${a} needs a value`);
    if (a === '--dir') o.dir = v; else if (a === '--bucket') o.bucket = v; else if (a === '--endpoint') o.endpoint = v;
    else if (a === '--region') o.region = v; else if (a === '--prefix') o.prefix = v; else if (a === '--json') o.json = v;
    else if (a === '--print-cors') o.printCors = v;
    else if (a === '--concurrency') { o.concurrency = Number(v); if (!Number.isInteger(o.concurrency) || o.concurrency < 1) throw new Error('--concurrency must be a whole number >= 1'); }
    else throw new Error(`unknown option ${a}`);
  }
  if (o.printCors !== undefined) return o;
  for (const k of ['dir', 'bucket', 'endpoint']) if (!o[k]) throw new Error(`--${k} is required`);
  if (!/^https?:\/\//.test(o.endpoint)) throw new Error('--endpoint must be http(s)://host');
  return o;
}

async function main() {
  let o;
  try { o = parseArgs(process.argv.slice(2)); } catch (e) { console.error(`mwdata-upload: ${e.message}`); process.exit(2); }
  if (o.printCors !== undefined) { console.log(JSON.stringify(corsDocument(o.printCors.split(',')), null, 2)); return; }
  const files = plan(await walk(o.dir), o.prefix);
  if (files.length === 0) { console.error(`mwdata-upload: no files under ${o.dir}`); process.exit(2); }
  const total = files.reduce((n, f) => n + f.s, 0);
  console.log(`${files.length} files, ${(total / 1048576).toFixed(0)} MB -> ${o.endpoint}/${o.bucket}/${o.prefix}/`);
  if (!o.yes) {
    for (const f of files.slice(0, 20)) console.log(`  ${f.key}  ${f.s} B  v=${f.v}`);
    if (files.length > 20) console.log(`  ... and ${files.length - 20} more`);
    console.log('DRY RUN: nothing was sent. Re-run with --yes (and S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY set) to upload.');
    if (o.json) writeFileSync(o.json, JSON.stringify({ dryRun: true, files: files.map(({ full, ...f }) => f) }, null, 2) + '\n');
    return;
  }
  o.accessKey = process.env.S3_ACCESS_KEY_ID ?? '';
  o.secretKey = process.env.S3_SECRET_ACCESS_KEY ?? '';
  if (!o.accessKey || !o.secretKey) { console.error('mwdata-upload: set S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY in the environment'); process.exit(2); }
  const counts = { uploaded: 0, skipped: 0, failed: 0 };
  const errors = [];
  let next = 0;
  await Promise.all(Array.from({ length: o.concurrency }, async () => {
    for (;;) {
      const f = files[next++];
      if (!f) return;
      try { counts[await putIfChanged(o, f)]++; } catch (e) { counts.failed++; errors.push(e.message); }
      if ((counts.uploaded + counts.skipped + counts.failed) % 25 === 0) console.log(`  ${counts.uploaded + counts.skipped + counts.failed}/${files.length}`);
    }
  }));
  for (const e of errors.slice(0, 10)) console.log(`FAIL ${e}`);
  console.log(`uploaded ${counts.uploaded}, already current ${counts.skipped}, failed ${counts.failed}`);
  if (o.json) writeFileSync(o.json, JSON.stringify({ ...counts, errors, files: files.length, bytes: total }, null, 2) + '\n');
  process.exitCode = counts.failed === 0 ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
