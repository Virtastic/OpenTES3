// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-695: the engine Caddy's year-long "immutable" header is for content-addressed files only.
// Caddy's `header` applies to every response the matcher selects, 404s included, so a matcher that
// names a stable-named file type (*.js) stamped the 404 for a missing script immutable and the CDN
// kept it (2026-11-16, deploy attempt 3). Content-hashed engine files live under /e/<hash>/, where
// a name never changes meaning, so a 404 there is as permanent as the file would have been.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const caddyfile = join(import.meta.dirname, '..', '..', 'deploy', 'Caddyfile');

/** The `path` globs of the @immutable matcher, and its `not path` exclusions. */
export function immutableMatcher(text: string): { paths: string[]; nots: string[] } {
  const m = /@immutable\s*\{([\s\S]*?)\n\s*\}/.exec(text);
  assert.ok(m, '@immutable matcher present');
  const paths: string[] = []; const nots: string[] = [];
  for (const raw of (m[1] ?? '').split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    if (line.startsWith('not path ')) nots.push(...line.slice(9).trim().split(/\s+/));
    else if (line.startsWith('path ')) paths.push(...line.slice(5).trim().split(/\s+/));
  }
  return { paths, nots };
}

/** Whether a request path would get the immutable header (Caddy path globs: * spans '/'). */
export function stampedImmutable(text: string, reqPath: string): boolean {
  const { paths, nots } = immutableMatcher(text);
  const hit = (g: string) => new RegExp('^' + g.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(reqPath);
  return paths.some(hit) && !nots.some(hit);
}

const STABLE = ['/play.js', '/l10n.js', '/admin/static/l10n.js', '/spsaves.js', '/spmods.js', '/waitoverlay.js', '/modlib.mjs', '/missing.js',
  '/index.html', '/launcher.html', '/ui/omw-theme.css', '/admin/static/play.js', '/mwdata/Morrowind.esm'];

test('no stable-named page file (or its 404) is stamped immutable', { skip: !existsSync(caddyfile) && 'deploy/ not in this tree' }, () => {
  const text = readFileSync(caddyfile, 'utf8');
  for (const p of STABLE) assert.equal(stampedImmutable(text, p), false, `${p} must not be immutable`);
});

test('content-hashed engine files keep the year-long cache', { skip: !existsSync(caddyfile) && 'deploy/ not in this tree' }, () => {
  const text = readFileSync(caddyfile, 'utf8');
  for (const p of ['/e/0123abcd/openmw.js', '/e/0123abcd/openmw.wasm', '/e/0123abcd/openmw.data'])
    assert.equal(stampedImmutable(text, p), true, `${p} should stay immutable`);
});

/** The `path` globs of the @html (no-cache) matcher, and its `not path` exclusions. */
function htmlMatcher(text: string): { paths: string[]; nots: string[] } {
  const m = /@html\s*\{([\s\S]*?)\n\s*\}/.exec(text);
  assert.ok(m, '@html matcher present');
  const paths: string[] = []; const nots: string[] = [];
  for (const raw of (m[1] ?? '').split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    if (line.startsWith('not path ')) nots.push(...line.slice(9).trim().split(/\s+/));
    else if (line.startsWith('path ')) paths.push(...line.slice(5).trim().split(/\s+/));
  }
  return { paths, nots };
}
const glob = (g: string, p: string) => new RegExp('^' + g.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(p);

// OT3-1072: the free ?nomw demo is its own package, openmw-demo.{js,data}, at /demo/<its own
// hash>/ (wasm-build/version-engine.sh). It must cache like the engine, and its loader script
// must not fall into @html's *.js no-cache rule, which would make a demo player revalidate it
// on every boot (and, as the later header, override the immutable one).
test('OT3-1072: the demo package under /demo/<hash>/ keeps the year-long cache, its .js too', { skip: !existsSync(caddyfile) && 'deploy/ not in this tree' }, () => {
  const text = readFileSync(caddyfile, 'utf8');
  for (const p of ['/demo/0123abcd4567/openmw-demo.data', '/demo/0123abcd4567/openmw-demo.js', '/demo/0123abcd4567/openmw-demo.data.br']) {
    assert.equal(stampedImmutable(text, p), true, `${p} should be immutable`);
    const h = htmlMatcher(text);
    assert.equal(h.paths.some((g) => glob(g, p)) && !h.nots.some((g) => glob(g, p)), false, `${p} must not get @html's no-cache`);
  }
  // .data answers keep their content type (the single-player gate checks it).
  srcMatch(text, /@data path \*\.data \*\.data\.br\n\s*header @data Content-Type application\/octet-stream/);
});

test('the check catches the pre-2026-11-12 rule (path *.wasm *.data *.js ...)', () => {
  const old = '@immutable {\n\t\tpath *.wasm *.data *.js *.br *.bsa *.esm *.tar\n\t\tnot path /admin/*\n\t\tnot path /mwdata/*\n\t}';
  assert.equal(stampedImmutable(old, '/missing.js'), true);
  assert.equal(stampedImmutable(old, '/spsaves.js'), true);
});
