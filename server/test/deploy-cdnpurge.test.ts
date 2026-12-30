// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-694: deploy-compose.sh purges the CDN copy of the stable-named page files after the swap.
// The step lives in deploy/lib/cdn-purge.sh; these tests source it with a fake `docker` on PATH
// (it lists the engine image's page files) and check what it would do: never a network call.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const deployDir = join(import.meta.dirname, '..', '..', 'deploy');
const deploy = join(deployDir, 'deploy-compose.sh');
const lib = join(deployDir, 'lib', 'cdn-purge.sh');
const skip = (!existsSync(deploy) || !existsSync(lib)) && 'deploy/ not in this tree';
const hasPython = spawnSync('python3', ['--version']).status === 0;

// Run cdn_purge with a scratch HOME (no token file) and a fake docker; env adds to a minimal env.
// Under `set -euo pipefail`, as deploy-compose.sh runs it. `python3`: a fake one to put first on
// PATH (the purge's API call); the real one otherwise.
function purge(env: Record<string, string>, python3?: string, image = 'printf "index.html\\nlauncher.html\\nui/menu.css\\n"'): { code: number; out: string; err: string } {
  const dir = mkdtempSync(join(tmpdir(), 'cdnpurge-'));
  try {
    const bin = join(dir, 'bin');
    spawnSync('mkdir', ['-p', bin, join(dir, 'home')]);
    // What the image-side listing prints for an engine image's /srv (the .br filter runs in it).
    writeFileSync(join(bin, 'docker'), `#!/bin/sh\n${image}\n`);
    chmodSync(join(bin, 'docker'), 0o755);
    if (python3 !== undefined) { writeFileSync(join(bin, 'python3'), python3); chmodSync(join(bin, 'python3'), 0o755); }
    const r = spawnSync('bash', ['-c', `set -euo pipefail; say() { echo "==> $*"; }; . "${lib}"; cdn_purge || echo "CALLER-WARN"; echo "AFTER-PURGE"`], {
      env: { PATH: `${bin}:/usr/bin:/bin`, HOME: join(dir, 'home'), ENGINE_IMAGE: 'opentes3:prod',
             PUBLIC_HOST: 'play.example.test', ...env },
      encoding: 'utf8', timeout: 20_000,
    });
    return { code: r.status ?? -1, out: r.stdout, err: r.stderr };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('the CDN purge runs after the health wait and before the gates', { skip }, () => {
  const s = readFileSync(deploy, 'utf8');
  const health = s.indexOf('wait_healthy || rollback');
  const purge = s.search(/^cdn_purge \|\| echo /m);
  const gates = s.indexOf('say "8/8 gates');
  assert.ok(health > 0 && purge > 0 && gates > 0, 'all three steps present');
  assert.ok(health < purge && purge < gates, `order health ${health} < purge ${purge} < gates ${gates}`);
  srcMatch(s, /^\. "\$REPO\/deploy\/lib\/cdn-purge\.sh"$/m, 'the step is the shared lib');
  srcMatch(s, /--no-cdn-purge\) CDN_PURGE=0/);
});

test('the purge names stable page files only and carries no secret', { skip }, () => {
  const s = readFileSync(lib, 'utf8');
  srcMatch(s, /"files": urls\[i:i\+30\]/, 'purges by URL in batches of 30');
  srcNoMatch(s, /purge_everything|"hosts"|"prefixes"/);
  srcNoMatch(s, /\/e\//, 'content-hashed engine files stay cached');
  srcMatch(s, /grep -v "\\\.br\$"/, 'precompressed siblings are not page URLs');
  srcMatch(s, /CF_API_TOKEN_FILE:-\$HOME\/\.config\/opentes3\/cf-purge-token/, 'token comes from outside the repo');
  for (const f of [s, readFileSync(deploy, 'utf8')]) srcNoMatch(f, /Bearer [A-Za-z0-9_-]{20,}/, 'no literal token');
});

test('no token: warns, lists the URLs to purge by hand, and the deploy goes on', { skip }, () => {
  const r = purge({ DRY: '0' });
  assert.equal(r.code, 0);
  srcMatch(r.out, /7b\/8 CDN purge of 8 stable-named page URLs on play\.example\.test/);
  srcMatch(r.err, /WARN: no CDN purge token \(CF_API_TOKEN \/ CLOUDFLARE_API_TOKEN/);
  srcMatch(r.err, /must purge these by hand/);
  for (const u of ['/', '/index.html', '/launcher.html', '/ui/menu.css', '/play', '/play.js', '/join', '/import-save'])
    assert.ok(r.err.includes(`https://play.example.test${u}\n`), `lists ${u}`);
});

test('--no-cdn-purge and no --public-host skip the step', { skip }, () => {
  srcMatch(purge({ CDN_PURGE: '0', CLOUDFLARE_API_TOKEN: 'x' }).out, /CDN purge: skipped \(--no-cdn-purge\)/);
  srcMatch(purge({ PUBLIC_HOST: '' }).out, /no --public-host, nothing to purge/);
});

test('dry run with CLOUDFLARE_API_TOKEN and a zone id: prints the exact request, sends nothing, hides the token', { skip: skip || (!hasPython && 'no python3') }, () => {
  const token = 'tok_SECRET_value_never_printed_1234567890';
  const r = purge({ DRY: '1', CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ZONE_ID: 'zone123' });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.err, '');
  const lines = r.out.split('\n').filter((l) => l.includes('+ POST'));
  assert.equal(lines.length, 1, 'one batch of 8 URLs');
  const post = lines[0] ?? '';
  assert.ok(post.includes('https://api.cloudflare.com/client/v4/zones/zone123/purge_cache'));
  assert.ok(post.includes('Authorization: Bearer <token>'));
  const body = JSON.parse(post.slice(post.indexOf('{')));
  assert.deepEqual(body.files, ['https://play.example.test/', 'https://play.example.test/index.html',
    'https://play.example.test/launcher.html', 'https://play.example.test/ui/menu.css',
    'https://play.example.test/play', 'https://play.example.test/play.js',
    'https://play.example.test/join', 'https://play.example.test/import-save']);
  srcMatch(r.out, /dry run: would purge 8 URLs/);
  assert.ok(!r.out.includes(token) && !r.err.includes(token), 'the token is never printed');
  srcNoMatch(r.out, /GET/, 'a given zone id needs no lookup');
});

test('dry run with CF_API_TOKEN and no zone id: prints the zone lookup by registrable name', { skip: skip || (!hasPython && 'no python3') }, () => {
  const r = purge({ DRY: '1', CF_API_TOKEN: 'abc' });
  assert.equal(r.code, 0, r.err);
  srcMatch(r.out, /\+ GET https:\/\/api\.cloudflare\.com\/client\/v4\/zones\?name=example\.test/);
  srcMatch(r.out, /\+ POST \S+\/zones\/<zone id of example\.test>\/purge_cache/);
});

test('a failing purge (API unreachable, refused, no python3) is a WARN and the deploy goes on', { skip }, () => {
  const token = 'tok_SECRET_value_never_printed_1234567890';
  for (const [why, py] of [
    ['the API call fails', '#!/bin/sh\ncat >/dev/null; echo "POST /zones/z/purge_cache: HTTP Error 403: Forbidden" >&2; exit 1\n'],
    ['python3 is missing', '#!/bin/sh\nexit 127\n'],
  ] as const) {
    const r = purge({ DRY: '0', CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ZONE_ID: 'zone123' }, py);
    assert.equal(r.code, 0, `${why}: ${r.err}`);
    srcMatch(r.err, /WARN: CDN purge failed/, why);
    srcMatch(r.out, /AFTER-PURGE/, `${why}: the caller carries on under set -e`);
    srcNoMatch(r.out, /CALLER-WARN/, `${why}: cdn_purge itself returns 0`);
    assert.ok(!r.out.includes(token) && !r.err.includes(token), 'the token is never printed');
  }
  // The API errors are caught in the purge's own code: one line, never a traceback.
  srcMatch(readFileSync(lib, 'utf8'), /except Exception as e:.*\n\s+sys\.exit\(/);
});

test('OT3-3656: an image that does not name its pages is said, instead of a purge that looks complete without index.html', { skip }, () => {
  const bad = purge({}, undefined, 'exit 1'); assert.equal(bad.code, 0); srcMatch(bad.err, /WARN: the engine image did not name its page files: index\.html is NOT in this list/); srcMatch(bad.out, /AFTER-PURGE/);
  srcNoMatch(purge({}).err, /did not name its page files/);
});
