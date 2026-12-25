// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2221 (finding 1930): its judgement on made-up starts, the marks and counters it reads are the page's, and the play server's
// one line for everything keeps to its speed however many files are asked for at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..'), PLAY = join(ROOT, 'play');
const FILE = join(ROOT, 'wasm-build', 'mp-scenarios', 's2221-first-visit-waits-only-for-what-it-reads.mjs');
const skip = !existsSync(FILE) || !existsSync(join(PLAY, 'streamfs.js')) ? 'wasm-build/ and play/ are not part of the server image' : false;
type Got = Record<string, unknown> & { engineMB: number; firstS: number; lists: number; lost: string[]; load: { s: number; n: number }; after: { s: number; n: number; most: number }; files?: Record<string, string[]>; screen?: object };
type Scen = { judge(a: Got, b: Got, sooner: number): { skip?: string; bad?: string[] }; sumUp(x: object): Got; lostOf(l: string[]): string[]; mbAt(l: number[][], at: number): number };

const whole: Got = { engineS: 101, firstS: 120, worldS: 180, engineMB: 251, lists: 0, readErrors: 0, lost: ["Failed to load 'meshes/always.nif'"], load: { n: 90, s: 3 }, after: { n: 4, s: 0.5, most: 0.2 } };
const ours: Got = { ...whole, engineS: 31, firstS: 46, worldS: 106, engineMB: 74, lists: 300, load: { n: 0, s: 0 } };

test('s2221 passes the figures of the finding and names each thing that is wrong', { skip }, async () => {
  const s = await import(FILE) as Scen, bad = (o: Partial<Got>) => s.judge({ ...ours, ...o }, whole, 20).bad ?? [];
  assert.deepEqual(s.judge(ours, whole, 20), { bad: [] });
  assert.match(bad({ lists: 0 })[0]!, /did not use the byte lists/);
  assert.match(bad({ worldS: 170 })[0]!, /the world after 170 s/);
  assert.deepEqual(bad({ load: { n: 40, s: 9.8 }, screen: { n: 300, s: 12.9 } } as Partial<Got>), [], 'under the loading screen a wait is part of the time to the world');
  assert.match(bad({ after: { n: 9, s: 1.6, most: 0.3 } })[0]!, /stood still 1.6 s in 9 reads once the world was there/);
  assert.match(bad({ after: { n: 1, s: 0.9, most: 0.9 } })[0]!, /one read stopped the game for 0.9 s/);
  assert.match(bad({ lost: [...whole.lost, "Failed to load 'meshes/b.nif'"] })[0]!, /^1 files missing: .*b\.nif/);
  assert.match(s.judge(ours, { ...whole, lists: 5 }, 20).skip!, /used the lists all the same/);
  assert.match(s.judge(ours, { ...whole, engineMB: 12 }, 20).skip!, /only 12 MB/);
});

test('s2221 reads the megabytes at a moment, the waits by part and the missing files', { skip }, async () => {
  const s = await import(FILE) as Scen;
  const got = s.sumUp({ boot: { engineStart: 1000, firstFrame: 3000, released: 4000 }, origin: 50_000, log: [[50_500, 1e6], [50_900, 74e6], [52_000, 90e6]], sent: 340e6,
    miss: [[500, 900, 'a'], [1500, 400, 'a'], [2900, 300, 'a'], [3100, 1200, 'a'], [4100, 600, 'https://h/mwdata/Morrowind.bsa?v=1', 4 << 20, 9000, 1, 5 << 20], [99_000, 5000, 'a']], stats: { startBits: 7 }, lines: ["[12:00:01.123 E] Failed to load 'x.nif': gone", 'fine'], until: 20_000 });
  assert.deepEqual([got.engineMB, got.firstMB, got.allMB], [74, 90, 340]);
  assert.deepEqual([got.load, got.screen, got.after], [{ n: 2, s: 0.7, most: 0.4 }, { n: 1, s: 1.2, most: 1.2 }, { n: 1, s: 0.6, most: 0.6 }]);
  assert.deepEqual(got.files!.after, ['Morrowind.bsa@2 0.6 s in 1 (5242880)']);
  assert.deepEqual(got.lost, ["Failed to load 'x.nif': gone"]);
  const page = readFileSync(join(PLAY, 'index.html'), 'utf8'), sfs = readFileSync(join(PLAY, 'streamfs.js'), 'utf8');
  for (const m of ['engineStart', 'firstFrame', 'released', 'videoStart']) assert.ok(page.includes(`__omwMark('${m}')`), `the page marks ${m}`);
  assert.ok(page.includes('[?&]startbytes=0'));
  for (const n of ['ST.startBits', 'ST.readErrors', 'missLog(since)']) assert.ok(sfs.includes(n), `streamfs.js has ${n}`);
});

const python = spawnSync('python3', ['--version']).status === 0;
test('the play server\'s one line: three files at once take as long as their bytes', { skip: skip || (python ? false : 'no python3') }, async (t) => {
  const port = await new Promise<number>((r) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as AddressInfo).port; s.close(() => r(p)); }); });
  const srv = spawn('python3', ['server.py'], { cwd: PLAY, stdio: 'ignore', env: { ...process.env, PORT: String(port), OPENMW_TEST_SHAPING: '1', OPENMW_OPEN: '0' } });
  t.after(() => { srv.kill('SIGKILL'); });
  const get = async (path: string, headers = {}) => Buffer.from(await (await fetch(`http://127.0.0.1:${port}${path}`, { headers })).arrayBuffer()).length;
  for (let i = 0; ; i++) { try { await get('/__test/shape'); break; } catch (e) { if (i > 100) throw e; await new Promise((r) => setTimeout(r, 100)); } }
  await get('/__test/shape?latencyMs=10&kbps=8000&line=1'); // 1 MB a second
  const t0 = Date.now(), n = (await Promise.all([get('/streamfs.js', { 'accept-encoding': 'identity' }), get('/streamfs.js', { range: 'bytes=0-99999' }), get('/index.html', { range: 'bytes=0-299999' })])).reduce((a, b) => a + b, 0);
  const s = (Date.now() - t0) / 1000;
  assert.ok(s > n / 1e6 * 0.9, `${n} bytes in ${s} s: faster than the line`);
  const said = await (await fetch(`http://127.0.0.1:${port}/__test/shape`)).json() as { sent: number; line: number; log: number[][] };
  assert.equal(said.sent, n);
  assert.equal(said.line, 0, 'and off again');
  assert.ok(said.log.length >= 2 && said.log.every(([at]) => at! >= t0 - 1000));
});
