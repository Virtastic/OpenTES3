// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// v2 is hosted-only (CL12): the updater agent and the setup scripts are gone. What is left of
// the update path spans the compose file, the dashboard and the server; these pins hold it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(process.cwd(), '..');
// The Docker test stage carries server/ only; these contracts span repo-root files, so the
// whole suite is environment-gated rather than crashing the gate on a missing file. The
// laptop/CI checkout still runs every pin.
const rootPresent = existsSync(join(root, 'docker-compose.yml'));
const read = (p: string): string => (rootPresent ? readFileSync(join(root, p), 'utf8') : '');

const compose = read('docker-compose.yml');
const app = read('server/web/app.js');

// OT3-507: the root compose file is a LOCAL EXAMPLE of the v2 two-container layout (engine +
// gateway/peer), not a deploy recipe; production is deploy/build-prod.sh + deploy-compose.sh.
test('compose: every bind source honours REPO_DIR, and game data is mounted read-only', (t) => {
  if (!rootPresent) { t.skip('repo root not in this build context'); return; }
  const sources = [...compose.matchAll(/^\s+- (\.[^:\n]*):/gm)].map((m) => m[1]);
  assert.deepEqual(sources, [], `relative bind sources left: ${sources.join(', ')}`);
  assert.ok(compose.includes('${REPO_DIR:-.}/data:/data'));
  assert.ok(compose.includes(':/data/gamedata:ro'), 'retail data is read-only, as in production');
});

test('compose: the two v2 containers from locally built images, no published image or wizard', (t) => {
  if (!rootPresent) { t.skip('repo root not in this build context'); return; }
  srcMatch(compose, /^ {2}opentes3:$/m, 'the engine container');
  srcMatch(compose, /^ {2}opentes3-mp:$/m, 'the gateway + sim peer container');
  assert.ok(compose.includes('MP_UPSTREAM=opentes3-mp:8080'), 'the engine proxies to the gateway by name');
  // OT3-713: and without the variable, the engine image falls back to v2's gateway, never to
  // openmw-mp (v1's gateway container, on the same shared host).
  const caddy = read('deploy/Caddyfile');
  srcMatch(caddy, /reverse_proxy @gateway \{\$MP_UPSTREAM:opentes3-mp:8080\}/);
  assert.ok(!caddy.includes('openmw-mp:8080'), 'no fallback to v1');
  assert.ok(compose.includes('image: ${ENGINE_TAG:-'), 'engine image by local tag');
  assert.ok(compose.includes('image: ${PEER_TAG:-'), 'peer image by local tag');
  assert.ok(compose.includes('LOCAL EXAMPLE ONLY'), 'labelled as an example, not the deploy');
  assert.ok(compose.includes('deploy/deploy-compose.sh'), 'points at the real deploy');
  // v1 leftovers: the GHCR release image (no release.yml on this branch), the wizard's .mode
  // entrypoint, and the dashboard-written Caddyfile.
  assert.ok(!compose.includes('ghcr.io'), 'no published image');
  assert.ok(!/\.mode\b/.test(compose), 'no wizard mode marker');
  assert.ok(!compose.includes('data/caddy'), 'no dashboard-written Caddy config');
  // No build block, and nothing holds the docker socket (the updater that did is gone).
  assert.equal([...compose.matchAll(/^\s+build:/gm)].length, 0, 'no build: block');
  assert.ok(!compose.includes('docker.sock'), 'no container holds the docker socket');
  // Production publishes no host port; the example binds loopback only.
  const ports = [...compose.matchAll(/^\s+- "([^"]*:\d+)"$/gm)].map((m) => m[1] ?? '');
  for (const p of ports) assert.ok(p.startsWith('127.0.0.1:'), `port ${p} is published beyond loopback`);
});

test('the dashboard drives the client update through the real routes', (t) => {
  if (!rootPresent) { t.skip('repo root not in this build context'); return; }
  for (const needle of [
    "api('/updates')", "api('/update/engine', { method: 'POST' })",
    '/mods/install/progress?token=',
    // The terminal-frame contract with startEngineUpdate, pinned from the consuming side
    // (update-engine.test.ts pins the producing side).
    "note.startsWith('done:')", "note.startsWith('error:')",
  ] as const) {
    assert.ok(app.includes(needle), `app.js is missing: ${needle}`);
  }
  assert.ok(app.includes('confirmAction'), 'updates confirm before acting');
  srcMatch(app, /never touches your data/i, 'the data-safety promise is stated to the operator');
});

test('there is no server updater (OT3-228, follows CL12)', (t) => {
  if (!rootPresent) { t.skip('repo root not in this build context'); return; }
  // No agent exists to act on a request, so neither the route nor the button may remain.
  assert.ok(!existsSync(join(root, 'server/src/net/admin/update-server.ts')));
  const routes = read('server/src/net/admin/routes.ts');
  assert.ok(!routes.includes("'/admin/api/update/server'") && !routes.includes("'/admin/api/update/status'"));
  assert.ok(!app.includes("api('/update/server'") && !app.includes("api('/update/status')"));
  assert.ok(!app.includes('setup.sh'), 'no pointer at the removed setup script');
});
