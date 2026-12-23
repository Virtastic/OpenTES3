// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The film of a client's page (wasm-build/film.mjs): which frames are kept, where the picture stood still, names in the order of time, the sheet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from './esmfacts';

const FILE = join(ROOT, 'wasm-build', 'film.mjs');
const opts = { skip: !existsSync(FILE) };

test('one picture per step is kept, a late one does not cost the next', opts, async () => {
  const { keeps, stills, frameName } = await import(FILE);
  const kept: number[] = [];
  for (let t = 0; t <= 1010; t += 16.7) if (keeps(t, kept.at(-1) ?? null, 200)) kept.push(t);
  assert.equal(kept.length, 6, kept.join(' '));
  assert.deepEqual(stills([0, 200, 1700, 1900]), [{ from: 200, ms: 1500 }]);
  assert.deepEqual([frameName('a', -120), frameName('a', 80.4), frameName('a', 12000)], ['a-m00120.jpg', 'a-00080.jpg', 'a-12000.jpg']);
});

test('a film: every frame is acknowledged, the pictures are written and shown with their times', opts, async () => {
  const { film, filmSheet } = await import(FILE);
  const dir = mkdtempSync(join(tmpdir(), 'film-')), sent: string[] = [];
  let frame: (p: object) => void = () => {}, on = true;
  const c = { onCdp: (_: string, fn: typeof frame) => { frame = fn; return () => { on = false; }; }, cdp: async (m: string) => { sent.push(m); } };
  try {
    const f = await film(c, dir, { name: 'door', what: 'in <there>', everyMs: 200, fromMs: -1000 });
    frame({ sessionId: 1, metadata: { timestamp: Date.now() / 1000 - 5 }, data: 'AAAA' }); // long before the door
    f.zero();
    const t0 = Date.now() / 1000;
    for (const s of [0, 0.05, 0.25, 2]) frame({ sessionId: 1, metadata: { timestamp: t0 + s }, data: 'AAAA' });
    const got = await f.stop();
    assert.equal(got.frames.length, 3);
    assert.equal(sent.filter((m) => m === 'Page.screencastFrameAck').length, 5, 'also the frames that are not kept, or the browser stops sending');
    assert.equal(on, false);
    assert.equal(readdirSync(dir).length, 3);
    const html = filmSheet('t', [got]);
    assert.match(html, /in &lt;there&gt;/);
    assert.match(html, /stood still for 1750 ms/);
    for (const x of got.frames) assert.ok(html.includes(`src="${x.file}"`));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
