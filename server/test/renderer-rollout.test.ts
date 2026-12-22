// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-258 (WG16): the WebGPU rollout as the server states it. [renderer] in config (webgpu =
// off | opt-in | default, webgpuFor = browser families) is published on GET /worlds as
// `renderer`, and a `webgpu-off` file in the shared dir is the live kill switch. WebGL2 stays
// everyone's default: the shipped config is opt-in with no family. The page side (cache,
// re-read before an opted-in boot, the settings row) is in renderer-select.test.ts.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig, RENDERER_FAMILIES } from '../src/config';
import { productKeys } from '../src/configcheck';
import { WorldSupervisor } from '../src/gateway/worlds';
import { rendererPolicy, startDirectory, WEBGPU_OFF_FILE } from '../src/gateway/directory';

test('[renderer] ships opt-in with no family, and a config without the table loads the same', () => {
  const cfg = loadConfig(tmpDir('omw-rr-'));
  assert.deepEqual(cfg.renderer, { webgpu: 'opt-in', webgpuFor: [] });
  for (const d of productKeys(cfg).filter((k) => k.key.startsWith('[renderer]'))) assert.deepEqual(d.value, d.ships, d.key);
  const dflt = readFileSync(new URL('../config.default.toml', import.meta.url), 'utf8');
  srcMatch(dflt, /\[renderer\][\s\S]*?\nwebgpu = "opt-in"\n[\s\S]*?\nwebgpuFor = \[\]\n/);
  // An operator file written before [renderer] existed.
  const old = tmpDir('omw-rr-old-');
  writeFileSync(join(old, 'config.toml'), '[server]\nname = "x"\n');
  assert.deepEqual(loadConfig(old).renderer, { webgpu: 'opt-in', webgpuFor: [] });
});

test('[renderer] parses the rollout stages and refuses what the page could not act on', () => {
  const dir = tmpDir('omw-rr-');
  assert.deepEqual(loadConfig(dir, { renderer: { webgpu: 'default', webgpuFor: ['chrome-desktop', 'edge'] } }).renderer,
    { webgpu: 'default', webgpuFor: ['chrome-desktop', 'edge'] });
  assert.equal(loadConfig(dir, { renderer: { webgpu: 'off' } as never }).renderer.webgpu, 'off');
  assert.throws(() => loadConfig(dir, { renderer: { webgpu: 'on' } as never }), /\[renderer\]\.webgpu/);
  assert.throws(() => loadConfig(dir, { renderer: { webgpuFor: ['chrome'] } as never }), /\[renderer\]\.webgpuFor/,
    'a family the page never reports would flip nobody, silently');
  // The page's omwBrowserFamily returns exactly these.
  const page = new URL('../../play/index.html', import.meta.url);
  let html = '';
  try { html = readFileSync(page, 'utf8'); } catch { /* server image: no play/ */ }
  if (html) {
    const fam = /function omwBrowserFamily\(ua\)\{([\s\S]*?)\n \}/.exec(html)![1]!;
    const returned = [...fam.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]).filter((f) => (RENDERER_FAMILIES as readonly string[]).includes(f!));
    assert.deepEqual([...new Set(returned)].sort(), [...RENDERER_FAMILIES].sort());
  }
});

test('the kill switch: a webgpu-off file turns every browser to "off" at once, and back', () => {
  const dir = tmpDir('omw-rr-shared-');
  const get = rendererPolicy({ webgpu: 'default', webgpuFor: ['chrome-desktop'] }, dir);
  assert.deepEqual(get(), { webgpu: 'default', webgpuFor: ['chrome-desktop'] });
  writeFileSync(join(dir, WEBGPU_OFF_FILE), '');
  assert.deepEqual(get(), { webgpu: 'off', webgpuFor: [] }, 'no restart, no rebake');
  rmSync(join(dir, WEBGPU_OFF_FILE));
  assert.deepEqual(get(), { webgpu: 'default', webgpuFor: ['chrome-desktop'] });
  const a = get(); a.webgpuFor.push('firefox');
  assert.deepEqual(get().webgpuFor, ['chrome-desktop'], 'a caller cannot edit the config through the answer');
});

test('GET /worlds publishes the rollout beside maintenance and singlePlayer', async (t) => {
  const shared = tmpDir('omw-rr-shared-');
  const worlds = new WorldSupervisor({
    settings: {
      worldsDir: tmpDir('omw-rr-w-'), gatewayPort: 8080, serverEntry: '/fake/server.mjs', nodeBin: '/fake/node',
      basePort: 42000, maxWorlds: 1, startTimeoutMs: 1000, restartBackoffMs: 1000, sharedDir: shared,
    },
    spawner: () => { throw new Error('no worlds here'); },
    fetchStatus: async () => ({ playerCount: 0, connectedCount: 0, maxPlayers: 1, name: 'x' }),
  });
  const dir = await startDirectory({ worlds, host: '127.0.0.1', port: 0, renderer: rendererPolicy({ webgpu: 'opt-in', webgpuFor: [] }, shared) });
  const bare = await startDirectory({ worlds, host: '127.0.0.1', port: 0 });
  t.after(async () => { await dir.close(); await bare.close(); worlds.stopAll(); });
  const list = async (port: number) => (await (await fetch(`http://127.0.0.1:${port}/worlds`)).json()) as Record<string, unknown>;
  assert.deepEqual((await list(dir.port)).renderer, { webgpu: 'opt-in', webgpuFor: [] });
  writeFileSync(join(shared, WEBGPU_OFF_FILE), '');
  assert.deepEqual((await list(dir.port)).renderer, { webgpu: 'off', webgpuFor: [] });
  assert.equal('renderer' in (await list(bare.port)), false, 'nothing published without the dep: the page keeps its baked default');
});

test('the gateway wires [renderer] and the shared dir into the directory', () => {
  const main = readFileSync(new URL('../src/gateway/main.ts', import.meta.url), 'utf8');
  srcMatch(main, /renderer: rendererPolicy\(config\.renderer, sharedDir\),/);
});
