// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-304: deploy/ops/uptime-probe.sh is the off-box probe for release night. Against the public
// site it used to probe only /healthz, which the engine Caddy never proxies, so it failed on
// every run. It now takes PROBE_PATHS and WORLD (/worlds/<id> must be up and not recovering).
// deploy/ is outside server/, so this skips in the peer image build.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const probe = join(import.meta.dirname, '..', '..', 'deploy', 'ops', 'uptime-probe.sh');
const skip = !existsSync(probe) && 'deploy/ absent';

// A stand-in for the public site: "/" and "/worlds" answer, "/healthz" is 404 as behind Caddy.
function site(world: { up: boolean; recovering: boolean }): Promise<{ server: Server; base: string }> {
  const server = createServer((req, res) => {
    if (req.url === '/' || req.url === '/worlds') { res.writeHead(200); res.end('{}'); return; }
    if (req.url === '/worlds/vvardenfell') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ id: 'vvardenfell', up: world.up, recovering: world.recovering }));
      return;
    }
    res.writeHead(404); res.end();
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    const a = server.address();
    resolve({ server, base: `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}` });
  }));
}

async function run(world: { up: boolean; recovering: boolean }, env: Record<string, string>): Promise<{ code: number | null; out: string }> {
  const { server, base } = await site(world);
  const state = tmpDir('probe-');
  try {
    // spawnSync would block the loop the stand-in server answers on: run it async.
    return await new Promise((resolve) => {
      const p = spawn('bash', [probe, base], { env: { ...process.env, STATE_DIR: state, FAILS_BEFORE_ALERT: '1', ALERT_WEBHOOK: '', ...env } });
      let out = '';
      p.stdout.on('data', (d) => { out += d; });
      p.stderr.on('data', (d) => { out += d; });
      p.on('close', (code) => resolve({ code, out }));
    });
  } finally {
    server.close();
    rmSync(state, { recursive: true, force: true });
  }
}

const hasCurl = spawnSync('curl', ['--version']).status === 0;

test('default /healthz fails against a site that does not proxy it (the old behaviour, kept as the default)', { skip: skip || (!hasCurl && 'no curl') }, async () => {
  const r = await run({ up: true, recovering: false }, {});
  assert.equal(r.code, 1);
  srcMatch(r.out, /\/healthz did not answer 2xx/);
});

test('PROBE_PATHS="/ /worlds" + WORLD passes on a healthy site', { skip: skip || (!hasCurl && 'no curl') }, async () => {
  const r = await run({ up: true, recovering: false }, { PROBE_PATHS: '/ /worlds', WORLD: 'vvardenfell' });
  assert.equal(r.code, 0, r.out);
});

test('WORLD fails when the world is down, and when it has no sim peer', { skip: skip || (!hasCurl && 'no curl') }, async () => {
  const down = await run({ up: false, recovering: false }, { PROBE_PATHS: '/', WORLD: 'vvardenfell' });
  assert.equal(down.code, 1);
  srcMatch(down.out, /world vvardenfell is not up/);
  const rec = await run({ up: true, recovering: true }, { PROBE_PATHS: '/', WORLD: 'vvardenfell' });
  assert.equal(rec.code, 1);
  srcMatch(rec.out, /recovering/);
});
