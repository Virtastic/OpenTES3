// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1635: "keep for a year" went out with the 404 of a missing engine file too. The file is read here; with a
// Caddy binary at hand (CADDY=/path/to/caddy) the real one answers. Not in the image build: it has neither.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';

const file = join(import.meta.dirname, '..', '..', 'deploy', 'Caddyfile');
const skip = !existsSync(file) && 'deploy/ not in this tree';

test('finding 1635: a year in the caches only for a file that is there', { skip }, () => {
  const text = readFileSync(file, 'utf8');
  const block = (name: string): string => new RegExp(`\\n\\t${name} \\{([\\s\\S]*?)\\n\\t\\}\\n`).exec(text)?.[1] ?? '';
  assert.ok(/^\t\tfile$/m.test(block('@immutable')), 'the long cache asks for the file');
  assert.ok(/^\t\tnot file$/m.test(block('@missing')) && block('@missing').includes('path /e/* /demo/*'));
  assert.ok(text.includes('\theader @missing Cache-Control "no-store"\n'));
});

const caddy = process.env.CADDY ?? '';
test('the real Caddy: engine files, a missing one, and the pages of a restart', { skip: skip || (!caddy && 'set CADDY to a caddy binary') }, async (t) => {
  const dir = tmpDir('caddy-');
  mkdirSync(join(dir, 'e', 'aaa'), { recursive: true });
  for (const f of ['launcher.html', join('e', 'aaa', 'openmw.js')]) writeFileSync(join(dir, f), f);
  const conf = join(dir, 'Caddyfile'), port = 18000 + process.pid % 2000;
  writeFileSync(conf, readFileSync(file, 'utf8').replace('root * /srv', `root * ${dir}`).replace(/^:8080 \{/m, `http://127.0.0.1:${port} {`).replace(/^\{$/m, '{\n\tadmin off'));
  const env = { ...process.env, MP_UPSTREAM: '127.0.0.1:1', XDG_DATA_HOME: dir, XDG_CONFIG_HOME: dir };
  assert.equal(spawnSync(caddy, ['validate', '--adapter', 'caddyfile', '--config', conf], { env }).status, 0, 'a valid file');
  const p = spawn(caddy, ['run', '--adapter', 'caddyfile', '--config', conf], { env, stdio: 'ignore' });
  t.after(() => { p.kill(); });
  const get = async (path: string): Promise<{ status: number; cache: string; body: string }> => {
    for (let i = 0; ; i++) {
      try { const r = await fetch(`http://127.0.0.1:${port}${path}`); return { status: r.status, cache: r.headers.get('cache-control') ?? '', body: await r.text() }; } catch (e) { if (i > 100) throw e; await new Promise((ok) => setTimeout(ok, 100)); }
    }
  };
  const there = await get('/e/aaa/openmw.js'), gone = await get('/e/bbb/openmw.js');
  assert.deepEqual([there.status, there.cache], [200, 'public, max-age=31536000, immutable']);
  assert.deepEqual([gone.status, gone.cache], [404, 'no-store']);
  assert.equal((await get('/')).status, 200, 'the front page stands without the gateway');
  for (const [path, to] of [['/play', 'content="10"'], ['/auth/google/callback?state=x', 'content="10;url=/play"']] as const) {
    const r = await get(path); // findings 1094, 1632
    assert.deepEqual([r.status, r.cache, r.body.includes(to)], [503, 'no-store', true], path);
  }
  assert.equal((await get('/worlds')).status, 502, 'the game reads this error itself');
});
