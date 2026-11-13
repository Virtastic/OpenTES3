// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-44: a configurable DATA ORIGIN for the hosted /mwdata bytes.
//
// `[content] dataOrigin = "https://data.example.com"` points the page at an S3-compatible bucket
// (OVH Object Storage behind its own host or a pull-through CDN) for the BULK reads of the hosted
// library, so a new player's 0.3-0.95 GB does not leave through the origin. Empty (the default)
// = every byte stays same-origin, exactly as before. The manifest, the mod sidecar and every mod
// file always stay on the origin: they are gated per account, small, and mods revalidate.
//
// The page learns the origin from an `X-Mwdata-Origin` header on the manifest response, probes it
// with a one-byte Range read, and falls back to same-origin when the probe fails (play/index.html).
// Browser cache keys (OPFS/Cache API) are computed from the SAME-ORIGIN URL either way, so moving a
// library to or from the bucket never re-downloads it.
//
// This module is the pure half: parse and validate the setting, build object keys and URLs, and say
// what CORS the bucket (or the CDN in front of it) must answer. The upload is tools/mwdata-upload.mjs.

export const DATA_ORIGIN_HEADER = 'x-mwdata-origin';

/** Normalise `[content] dataOrigin`. '' = same-origin. Throws on anything but a bare https origin
 *  (http only for a loopback host, so a local MinIO works): a path, query or credentials would be
 *  ignored by the browser's origin checks and are almost certainly a typo. */
export function parseDataOrigin(raw: string): string {
  const s = raw.trim();
  if (s === '') return '';
  let u: URL;
  try { u = new URL(s); } catch { throw new Error(`dataOrigin "${s}" is not a URL`); }
  const loopback = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]';
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback)) {
    throw new Error(`dataOrigin must be https (got ${u.protocol}//): the page is cross-origin isolated and refuses mixed content`);
  }
  if (u.username || u.password) throw new Error('dataOrigin must not carry credentials');
  if (u.search || u.hash || (u.pathname !== '/' && u.pathname !== '')) {
    throw new Error('dataOrigin is an origin only (scheme://host[:port]), with no path, query or fragment; the bucket prefix is --prefix on the upload tool');
  }
  return u.origin;
}

/** The object key of a manifest path: `<prefix>/<path>`, forward slashes, no leading slash. The
 *  path is NOT percent-encoded here (S3 keys are raw); dataUrl encodes it for the URL. */
export function objectKey(prefix: string, path: string): string {
  const p = prefix.replace(/^\/+|\/+$/g, '');
  const rel = path.replace(/^\/+/, '');
  if (rel === '' || rel.split('/').some((seg) => seg === '..' || seg === '' )) throw new Error(`bad object path "${path}"`);
  return p === '' ? rel : `${p}/${rel}`;
}

/** The per-file version the page puts in `?v=` (size and mtime in base 36), the same pair as the
 *  same-origin URL and the server's ETag, so a changed file is a changed URL. */
export function versionTag(size: number, mtimeMs: number): string {
  return `${size.toString(36)}.${Math.floor(mtimeMs || 0).toString(36)}`;
}

/** The URL the page reads a file from: the data origin when one is set and healthy, else the
 *  same-origin /mwdata path. Mirrors the inline code in play/index.html (pinned by a static test). */
export function dataUrl(origin: string, prefix: string, path: string, size: number, mtimeMs: number): string {
  const enc = path.split('/').map(encodeURIComponent).join('/');
  const v = `?v=${versionTag(size, mtimeMs)}`;
  if (origin === '') return `mwdata/${enc}${v}`;
  const pre = prefix.replace(/^\/+|\/+$/g, '');
  return `${origin}/${pre === '' ? '' : pre.split('/').map(encodeURIComponent).join('/') + '/'}${enc}${v}`;
}

/** The CORS rules the bucket needs, as an S3 PutBucketCors document. The page is cross-origin
 *  isolated (COEP require-corp), so a cross-origin read works only as a CORS request: the origin
 *  must be listed exactly (no `*` with credentials, and a CDN must send `Vary: Origin`). Range and
 *  the validators must be allowed in and Content-Range readable out, or a 2 MB chunk read fails. */
export function bucketCors(pageOrigins: string[], maxAgeSeconds = 86400): { CORSRules: Array<Record<string, unknown>> } {
  const origins = [...new Set(pageOrigins.map((o) => o.trim().replace(/\/$/, '')).filter(Boolean))];
  if (origins.length === 0) throw new Error('bucketCors needs at least one page origin');
  for (const o of origins) if (!/^https?:\/\/[^/]+$/.test(o)) throw new Error(`page origin "${o}" is not an origin`);
  return { CORSRules: [{
    AllowedOrigins: origins,
    AllowedMethods: ['GET', 'HEAD'],
    AllowedHeaders: ['Range', 'If-Range', 'If-None-Match', 'If-Modified-Since'],
    ExposeHeaders: ['Content-Range', 'Content-Length', 'Accept-Ranges', 'ETag'],
    MaxAgeSeconds: maxAgeSeconds,
  }] };
}

/** The response headers a CDN or proxy in front of the bucket must add (a bucket alone cannot set
 *  Cache-Control or CORP after the fact; the upload tool sets Cache-Control per object). */
export function edgeHeaders(pageOrigin: string): Record<string, string> {
  return {
    'access-control-allow-origin': pageOrigin,
    vary: 'Origin',
    'cross-origin-resource-policy': 'cross-origin',
    'access-control-expose-headers': 'Content-Range, Content-Length, Accept-Ranges, ETag',
    'cache-control': 'public, max-age=31536000, immutable',
    'accept-ranges': 'bytes',
  };
}
