// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1638: after a restart each visitor started their own walk over all the game files, and nobody got an answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { mwDataRoutes } from '../src/net/mwdata-routes';
import { onLog } from '../src/log';
import { tmpDir } from './tmpdirs';

test('finding 1638: many who ask for the list of game files at once share one walk', async (t) => {
  const dir = tmpDir('once-');
  mkdirSync(join(dir, 'Sound'));
  for (let i = 0; i < 300; i++) writeFileSync(join(dir, 'Sound', `${i}.wav`), 'x');
  let walks = 0;
  t.after(onLog((e) => { if (e.event === 'mwdata.manifest_built') walks++; }));
  const route = mwDataRoutes({ gameDataDir: dir, mayServe: () => true });
  const srv = createServer((q, r) => { void route(q, r, new URL(q.url!, 'http://x')); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => { srv.close(); srv.closeAllConnections(); });
  const ask = async (method = 'GET') => { const r = await fetch(`http://127.0.0.1:${(srv.address() as { port: number }).port}/mwdata-manifest.json`, { method }); assert.equal(r.status, 200); return method === 'HEAD' ? 300 : (await r.json() as unknown[]).length; };
  const n = await Promise.all(Array.from({ length: 30 }, (_, i) => ask(i % 2 ? 'HEAD' : 'GET')));
  assert.deepEqual([...new Set(n)], [300]);
  assert.equal(walks, 1);
  await new Promise((r) => setTimeout(r, 20));
  writeFileSync(join(dir, 'New.esp'), 'x');
  assert.equal(await ask(), 301, 'a new file is seen');
  assert.equal(walks, 2);
});
