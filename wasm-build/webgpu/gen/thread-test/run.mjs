// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Opens a page of this folder in an installed browser and prints what it says (OT3-2573).
//   node run.mjs chromium|firefox [page.html|draws.html|pthread.html] [--card]
// Without --card it runs on the browser's software adapter only: the page asks for no other. Results go to stdout.
// In Chromium the pictures the compositor hands out (Page.startScreencast) are counted too: they show which frame the
// screen had while the page's main thread was blocked.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { WEBGPU_MODES } from '../../../gpu-modes.mjs';

const [browser = 'chromium', page = 'page.html'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const card = process.argv.includes('--card'), HERE = process.env.THREAD_TEST_DIR || dirname(fileURLToPath(import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm' };
const shots = [], marks = {}; let done;
const finished = new Promise((r) => { done = r; });
const HZ = 100, LIMIT = Number(process.env.THREAD_TEST_LIMIT) || (page === 'draws.html' ? 720 : 240);

// CPU seconds of the browser's GPU process so far (Chromium names it; Firefox's is "GPU Process" when it has one).
function gpuCpu() {
  let s = 0;
  for (const p of readdirSync('/proc')) {
    if (!/^\d+$/.test(p)) continue;
    try {
      const cmd = readFileSync(`/proc/${p}/cmdline`, 'utf8');
      if (!cmd.includes(profile) || !/type=gpu-process|\0gpu\0?$/.test(cmd)) continue;
      const f = readFileSync(`/proc/${p}/stat`, 'utf8').split(') ')[1].split(' '); s += (Number(f[11]) + Number(f[12])) / HZ;
    } catch { /* gone */ }
  }
  return s;
}
const server = createServer((req, res) => {
  const head = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cache-Control': 'no-store' };
  if (req.method === 'POST') {
    let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => {
      res.writeHead(200, head).end(); const { k, v } = JSON.parse(b);
      if (k === 'mark') { const [what, on] = [v.replace(/ (on|off)$/, ''), v.endsWith(' on')]; if (on) marks[what] = [gpuCpu(), Date.now()]; else console.log(`${what}: GPU process ${(100 * (gpuCpu() - marks[what][0]) / ((Date.now() - marks[what][1]) / 1000)).toFixed(0)}% of a core`); return; }
      if (/Starts$/.test(k)) marks[k] = v;
      console.log(k.padEnd(26), JSON.stringify(v));
      if (k === 'end') setTimeout(done, 300);
    });
    return;
  }
  const f = join(HERE, normalize(new URL(req.url, 'http://x').pathname));
  if (!f.startsWith(HERE) || !existsSync(f)) { res.writeHead(404, head).end(); return; }
  res.writeHead(200, { ...head, 'Content-Type': TYPES[extname(f)] || 'text/plain' }).end(readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/${page}?${card ? '' : 'soft=1'}&${process.env.THREAD_TEST_QUERY || ''}`;
// Snap browsers read only their own folder.
const profile = join(homedir(), 'snap', browser, 'common', `omw-thread-test-${process.pid}`);
mkdirSync(profile, { recursive: true });

/** The first pixel of a PNG (8 bit RGB or RGBA; the canvas is at the page's corner). */
function pixel(png) {
  let at = 8, idat = [];
  while (at < png.length) { const n = png.readUInt32BE(at), t = png.toString('latin1', at + 4, at + 8); if (t === 'IDAT') idat.push(png.subarray(at + 8, at + 8 + n)); at += 12 + n; }
  const raw = inflateSync(Buffer.concat(idat)); return [raw[1], raw[2], raw[3]]; // every filter leaves the first pixel as it is
}
let child;
if (browser === 'chromium') {
  child = spawn('chromium', ['--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--window-size=1300,760',
    ...WEBGPU_MODES[card ? 'webgpu-gpu' : 'webgpu-swiftshader'].filter((a) => !a.startsWith('--headless')), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], detached: true });
  const ws = await new Promise((r, no) => { let e = ''; child.stderr.on('data', (d) => { e += d; const m = /ws:\/\/[^\s]+/.exec(e); if (m) r(m[0]); }); child.on('exit', () => no(new Error(e.slice(-600)))); });
  if (process.env.THREAD_TEST_LOG) child.stderr.on('data', (d) => process.stderr.write(d));
  const port = new URL(ws).port, tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
  const s = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => { s.onopen = r; });
  let n = 0; const cdp = (method, params = {}) => s.send(JSON.stringify({ id: ++n, method, params }));
  s.onmessage = (e) => { const m = JSON.parse(e.data); if (m.method === 'Page.screencastFrame') { cdp('Page.screencastFrameAck', { sessionId: m.params.sessionId }); shots.push([m.params.metadata.timestamp * 1000, m.params.data]); } };
  cdp('Page.enable'); if (page !== 'draws.html') cdp('Page.startScreencast', { format: 'png' });
  cdp('Page.navigate', { url });
} else {
  writeFileSync(join(profile, 'user.js'), ['dom.webgpu.enabled', 'dom.webgpu.workers.enabled', 'gfx.webgpu.ignore-blocklist'].map((p) => `user_pref("${p}", true);`).join('\n') + '\nuser_pref("browser.shell.checkDefaultBrowser", false);\nuser_pref("datareporting.policy.dataSubmissionEnabled", false);\n');
  child = spawn('firefox', ['--headless', '--no-remote', '--profile', profile, url], { stdio: 'ignore', detached: true });
}
const late = await Promise.race([finished.then(() => false), new Promise((r) => setTimeout(() => r(true), LIMIT * 1000))]);
if (late) console.log(`TIME: no end in ${LIMIT} s`);
// What the screen showed during the two stretches in which no main thread, or no event loop, ran.
for (const [k, ms] of [['blockStarts', 4000], ['neverYieldStarts', 960]]) if (marks[k] && browser === 'chromium') {
  const seen = shots.filter(([t]) => t >= marks[k] + 100 && t <= marks[k] + ms - 100).map(([, d]) => pixel(Buffer.from(d, 'base64')).join());
  console.log(`screen after ${k}`.padEnd(26), `${seen.length} pictures, ${new Set(seen).size} different`);
}
if (process.env.THREAD_TEST_LOG && shots.length) { // every second: how many pictures came, how many different
  const t0 = shots[0][0], by = {}; for (const [t, d] of shots) (by[Math.floor((t - t0) / 1000)] ??= []).push(pixel(Buffer.from(d, 'base64')).join());
  for (const [k, a] of Object.entries(by)) console.log(`second ${k}: ${a.length} pictures, ${new Set(a).size} different, last ${a.at(-1)}`);
  if (marks.blockStarts) console.log(`the block began at second ${((marks.blockStarts - t0) / 1000).toFixed(1)}`);
}
for (const sig of ['SIGTERM', 'SIGKILL']) { try { process.kill(-child.pid, sig); } catch { /* all gone */ } await new Promise((r) => setTimeout(r, 1500)); } // the browser and what it started
await new Promise((r) => setTimeout(r, 500)); rmSync(profile, { recursive: true, force: true });
server.close(); process.exit(late ? 1 : 0);
