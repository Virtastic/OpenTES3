// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// HOW FAST DOES THIS COMPUTER'S GRAPHICS CHIP DRAW, TWO WAYS?  (OT3-2573, OT3-2590)
//
//   1. Install Node 22 or newer, and Chrome, Edge or Chromium (and Firefox). Plug the laptop in and close other programs.
//   2. In this folder:   node measure.mjs --decide
//   3. Chrome's window opens for about 3 minutes, then Firefox's. Leave them in front. It ends within ten minutes, with one line of
//      verdict per browser. Then send the files it names.
//
// Works on Linux, Windows and macOS. It needs only the files of this folder: draws.html, draws-host.mjs, indirect-draws.mjs.
// The result file holds the times, the graphics chip, the processor, the system and the browser: no names, no addresses.
//   --decide             the cases that decide, twice, on the page's own thread, in both browsers: verdict() below has the rule
//   (without it)         every case once, on the page's thread and in a worker, one browser, about 7 minutes, no verdict
//   --why                what the price of a recorded draw is made of: whyLine() below has the rule; about 2 minutes a browser
//   --decide --chrome    only Chrome, or --decide --firefox only Firefox
//   --low-power          the chip built into the processor, when the computer has two
//   --browser=<path>     another browser;  --firefox --name="<graphics chip>": Firefox, which does not name the chip itself
//   --quick              a few cases, about a minute (a look, not a result)
//   --software           does it run at all: software adapter, no times
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

/** The browser's program on this system, or null. */
export function findBrowser(firefox, platform = process.platform, env = process.env, exists = existsSync) {
  const win = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
  const places = firefox ? {
    linux: ['/snap/bin/firefox', '/usr/bin/firefox'], darwin: ['/Applications/Firefox.app/Contents/MacOS/firefox'], win32: win.map((d) => `${d}\\Mozilla Firefox\\firefox.exe`),
  } : {
    linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/microsoft-edge', '/usr/bin/chromium', '/snap/bin/chromium', '/usr/bin/chromium-browser'],
    darwin: ['Google Chrome', 'Microsoft Edge', 'Chromium'].map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`),
    win32: ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe'].flatMap((p) => win.map((d) => `${d}\\${p}`)),
  };
  return (places[platform] || []).find((p) => exists(p)) || null;
}

/** What the rows say, the empty pass taken off: main thread, GPU process and GPU, ms a frame. */
export function table(rows) {
  const mhz = (r) => String(r.gpuMhz ?? '-').padStart(7);
  const out = [], sub = (a, b) => (a == null || b == null ? null : Math.max(0, a - b)), f = (x) => (x == null ? '-' : x.toFixed(2)).padStart(9);
  for (const where of ['page', 'worker']) for (const round of [...new Set(rows.map((r) => r.round))]) for (const x of [1, 4]) {
    const mine = rows.filter((r) => r.where === where && r.round === round && r.samples === x), zero = mine.find((r) => r.variant.startsWith('nothing')) || {};
    if (!mine.length) continue;
    out.push('', `${round ? `Round ${round}. ` : ''}${where === 'page' ? "On the page's own thread" : 'On a thread of its own'}, ${x === 1 ? 'no antialiasing' : '4x MSAA'} (ms a frame, the empty pass taken off)`, `${''.padEnd(52)}${'thread'.padStart(9)}${'GPU proc.'.padStart(10)}${'GPU'.padStart(9)}${'MHz'.padStart(7)}`);
    for (const r of mine) out.push(r.wrong ? `${r.variant.padEnd(52)}  WRONG PICTURE: ${r.wrong}` : r === zero ? `${'nothing (not taken off)'.padEnd(52)}${f(r.cpuEncodeMs)} ${f(r.gpuProcessMs)}${f(r.gpuMs)}${mhz(r)}`
      : `${r.variant.padEnd(52)}${f(sub(r.cpuEncodeMs, zero.cpuEncodeMs))} ${f(sub(r.gpuProcessMs, zero.gpuProcessMs))}${f(sub(r.gpuMs, zero.gpuMs))}${mhz(r)}`);
  }
  return out.join('\n');
}

// ---- the verdict. The rule was written down before there was any time from a graphics chip (2026-12-23).
// The case is Balmora on high as computed: 1764 recorded draws round the player, 431 in view (25%), against the same triangles in one
// compacted draw per material (249; the 29 of texture arrays are not in step 1).
//   RECORDED DRAWS HOLD   they cost at most LIMIT ms a frame more than the compacted ones, in each of: the page's thread, the browser's GPU
//                         process, the GPU; without and with 4x MSAA; in both rounds
//   COMPACTED IS NEEDED   somewhere they cost more than that, and the compacted ones nowhere cost more than LIMIT ms more than they
//   NEITHER               each is dearer than the other by more than LIMIT ms somewhere: people decide
//   NO VERDICT            a wrong picture, a software adapter, a missing number, a run cut short, or two rounds that disagree
export const LIMIT = 1, RECORDED = 'recorded 1764 25% on 285k', ONE_DRAW = 'compacted 249 25% on 285k';
const PARTS = [['cpuEncodeMs', 'thread'], ['gpuProcessMs', 'GPU process'], ['gpuMs', 'GPU']];
export function verdict(rows, { who = 'this browser', refused, whole = true, trouble = [] } = {}) {
  const none = (why) => `VERDICT ${who}: NO VERDICT, ${why}`;
  if (refused) return none(refused);
  const bad = rows.find((r) => r.wrong); if (bad) return none(`wrong picture in "${bad.variant}": ${bad.wrong}`);
  if (trouble.length) return none(trouble[0]);
  if (!whole) return none('the run was cut short');
  const rounds = [...new Set(rows.map((r) => r.round))], words = [], cost = { [RECORDED]: {}, [ONE_DRAW]: {} };
  if (rounds.length < 2) return none('it needs two rounds');
  for (const round of rounds) {
    let more = -Infinity, less = Infinity;
    for (const x of [1, 4]) {
      const at = (v) => rows.find((r) => r.where === 'page' && r.round === round && r.samples === x && r.variant === `${v} x${x}`), zero = at('nothing');
      for (const [key, name] of PARTS) {
        const [r, c] = [RECORDED, ONE_DRAW].map((v) => { const row = at(v); return row?.[key] == null || zero?.[key] == null ? null : Math.max(0, row[key] - zero[key]); });
        if (r == null || c == null) return none(`no time for the ${name} (round ${round}, ${x} samples)`);
        more = Math.max(more, r - c); less = Math.min(less, r - c);
        (cost[RECORDED][`${name}${x}`] ??= []).push(r); (cost[ONE_DRAW][`${name}${x}`] ??= []).push(c);
      }
    }
    words.push(more <= LIMIT ? 'RECORDED DRAWS HOLD' : less >= -LIMIT ? 'COMPACTED IS NEEDED' : 'NEITHER');
  }
  const list = (v) => PARTS.map(([, name]) => `${name} ${[1, 4].map((x) => { const a = cost[v][`${name}${x}`]; return (a.reduce((p, q) => p + q, 0) / a.length).toFixed(2); }).join('/')}`).join(', ');
  const numbers = `recorded ${list(RECORDED)}; compacted ${list(ONE_DRAW)} (ms a frame, 1/4 samples; limit ${LIMIT.toFixed(1)} more)`;
  return new Set(words).size > 1 ? none(`the rounds disagree (${words.join(', then ')}): ${numbers}`) : `VERDICT ${who}: ${words[0]}. ${numbers}`;
}

// ---- --why. The rule was written down before the run (2026-12-23). 1764 recorded draws cost 5.09 ms on the Arc A750, visible or not. Each
// was an INDIRECT draw with a change of MATERIAL before it. GPU time only, the empty pass taken off; "half" is half of that case measured again:
//   THE INDIRECT DRAW IS DEAR     plain draws cost at most half, whatever the material does
//   THE MATERIAL CHANGE IS DEAR   one material costs at most half, and plain draws alone do not
//   EITHER IS DEAR                plain draws alone and one material alone both cost at most half
//   ONLY BOTH TOGETHER            neither alone does, but plain draws with one material do
//   EVERY DRAW IS DEAR            not even that: only fewer draws help
// And what to build: DIRECT BUNDLES WILL DO if 891 plain draws of whole chunks (687k triangles, the most in view in Balmora on high) cost at
// most LIMIT ms more than 127 copied ones (the most materials in view there), else COPIED DRAWS ARE NEEDED. Direct bundles are a small change of gen_record and need no arguments.
// Copied draws need a number beside each vertex, compute, and the vertex and index arenas readable by it.
const FULL = 'recorded 1764 100% on 285k', WHOLE = 'recorded 891 100% on 687k direct', COPIED = 'copied 127 25% on 285k direct';
export function whyLine(rows, { who = 'this browser', refused, whole = true, trouble = [] } = {}) {
  const none = (why) => `WHY ${who}: NO ANSWER, ${why}`;
  if (refused) return none(refused);
  const bad = rows.find((r) => r.wrong); if (bad) return none(`wrong picture in "${bad.variant}": ${bad.wrong}`);
  if (trouble.length) return none(trouble[0]);
  if (!whole) return none('the run was cut short');
  const rounds = [...new Set(rows.map((r) => r.round))], said = [], cost = {};
  if (rounds.length < 2) return none('it needs two rounds');
  for (const round of rounds) {
    const gpu = (v) => rows.find((r) => r.where === 'page' && r.round === round && r.variant === `${v} x1`)?.gpuMs, zero = gpu('nothing'), ms = {};
    for (const v of [FULL, `${FULL} direct`, `${FULL} one material`, `${FULL} direct one material`, WHOLE, COPIED]) {
      if (gpu(v) == null || zero == null) return none(`no time for "${v}" (round ${round})`);
      ms[v] = Math.max(0, gpu(v) - zero); (cost[v] ??= []).push(ms[v]);
    }
    const cheap = (v) => ms[v] <= ms[FULL] / 2, direct = cheap(`${FULL} direct`), material = cheap(`${FULL} one material`);
    said.push(`${direct && material ? 'EITHER IS DEAR' : direct ? 'THE INDIRECT DRAW IS DEAR' : material ? 'THE MATERIAL CHANGE IS DEAR' : cheap(`${FULL} direct one material`) ? 'ONLY BOTH TOGETHER' : 'EVERY DRAW IS DEAR'}; ${ms[WHOLE] <= ms[COPIED] + LIMIT ? 'DIRECT BUNDLES WILL DO' : 'COPIED DRAWS ARE NEEDED'}`);
  }
  const f = (v) => cost[v].map((x) => x.toFixed(2)).join('/');
  const numbers = `1764 indirect ${f(FULL)}, direct ${f(`${FULL} direct`)}, one material ${f(`${FULL} one material`)}, both ${f(`${FULL} direct one material`)}; 891 direct ${f(WHOLE)}, 127 copied ${f(COPIED)} (GPU, ms a frame, round 1/2)`;
  return new Set(said).size > 1 ? none(`the rounds disagree (${said.join(', then ')}): ${numbers}`) : `WHY ${who}: ${said[0]}. ${numbers}`;
}

// ---- Linux: what no page can see. The browser's processes are found by who started whom, never by name.
export const procStat = (text) => { const f = text.slice(text.lastIndexOf(')') + 2).split(' '); return { parent: +f[1], cpuS: (+f[11] + +f[12]) / 100, start: f[19] }; };
/** ns (or cycles) the graphics card worked for one open file of a process, or null if the file is not a card's. */
export const cardWork = (text) => {
  const id = /^drm-client-id:\s*(\d+)/m.exec(text); if (!id) return null;
  return { id: `${/^drm-pdev:\s*(\S+)/m.exec(text)?.[1]} ${id[1]}`, work: [...text.matchAll(/^drm-(?:engine|cycles)-(?!capacity)\S+:\s*(\d+)/gm)].reduce((s, m) => s + +m[1], 0) };
};
const quietly = (f, other = null) => { try { return f(); } catch { return other; } };
function family(root) {
  const all = new Map();
  for (const d of quietly(() => readdirSync('/proc'), [])) if (/^\d+$/.test(d)) { const s = quietly(() => procStat(readFileSync(`/proc/${d}/stat`, 'latin1'))); if (s) all.set(+d, s); }
  const mine = new Map(); let grew = all.has(root); if (grew) mine.set(root, all.get(root));
  while (grew) { grew = false; for (const [pid, s] of all) if (!mine.has(pid) && mine.has(s.parent)) { mine.set(pid, s); grew = true; } }
  return mine;
}
/** Firefox: the parent process and, where there is one, the GPU process. Its pages are not counted. */
export const firefoxDraws = (words) => (words.includes('-contentproc') ? words.at(-1) === 'gpu' : words.includes('--profile'));
const commandOf = (pid) => quietly(() => readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').filter(Boolean), []);
function cardUsedBy(pids) { // null: no process has a graphics card open
  const seen = new Map();
  for (const pid of pids) for (const fd of quietly(() => readdirSync(`/proc/${pid}/fdinfo`), [])) { const c = quietly(() => cardWork(readFileSync(`/proc/${pid}/fdinfo/${fd}`, 'latin1'))); if (c) seen.set(c.id, c.work); }
  return seen.size ? [...seen.values()].reduce((a, b) => a + b, 0) : null;
}
const cards = () => quietly(() => readdirSync('/sys/class/drm').filter((n) => /^card\d+$/.test(n)), []);
const cardMhz = () => { const v = cards().map((c) => quietly(() => +readFileSync(`/sys/class/drm/${c}/gt_act_freq_mhz`, 'latin1'))).filter((n) => n > 0); return v.length === 1 ? v[0] : null; };
const tellsItsWork = () => cards().some((c) => /\/(i915|xe|amdgpu)$/.test(quietly(() => readlinkSync(`/sys/class/drm/${c}/device/driver`), '')));
/** Share of the processors at work, over two seconds. */
async function busyNow() {
  const sum = () => os.cpus().reduce((a, c) => { const t = Object.values(c.times).reduce((x, y) => x + y, 0); return [a[0] + t, a[1] + c.times.idle]; }, [0, 0]);
  const a = sum(); await new Promise((r) => setTimeout(r, 2000)); const b = sum(); return b[0] > a[0] ? 1 - (b[1] - a[1]) / (b[0] - a[0]) : null;
}

/** One browser, measured. Says what it does, writes its file, and gives { code, line, adapter }. */
async function measure({ firefox, decide, why, soft, forced, quick, program, named, lowPower, limitS }) {
  const judge = why ? whyLine : verdict;
  const no = (why) => { console.error(`\nNO RESULT: ${why}`); return { code: 2, line: judge([], { who: firefox ? 'Firefox' : 'Chromium', refused: why }) }; };
  const linux = process.platform === 'linux', wait = (ms) => new Promise((r) => setTimeout(r, ms));
  if (!program || !existsSync(program)) return no(`${firefox ? 'Firefox' : 'Chrome, Edge or Chromium'} was not found. Install it, or name one: --browser=<path>`);
  if (firefox && !named && !soft) return no('Firefox does not name the graphics chip. Name it yourself: --name="Intel Iris Xe"');
  const screen = !linux || !!(process.env.DISPLAY || process.env.WAYLAND_DISPLAY), busy = await busyNow();
  if (busy > 0.1 && !soft) console.log(`NOTE: this computer is busy (${Math.round(busy * 100)}% of its processors). The times will be too long; close other programs and run it again.`);

  // Snap browsers may write only in a folder of their own.
  const snap = linux && (program.startsWith('/snap/') || (firefox && existsSync('/snap/bin/firefox'))) && join(os.homedir(), 'snap', firefox ? 'firefox' : 'chromium', 'common');
  if (snap) mkdirSync(snap, { recursive: true });
  const profile = mkdtempSync(join(snap || os.tmpdir(), 'draws-test-'));
  const q = new URLSearchParams({ ...(soft ? { soft: 1 } : {}), ...(lowPower ? { power: 'low-power' } : {}), ...(decide ? { plan: 'decide', where: 'page', ...(soft ? {} : { seconds: 6 }) } : why ? { plan: 'why', where: 'page' } : quick ? { only: '25%' } : {}), ...(named ? { name: named } : {}) });

  const rows = [], notes = [], errors = [], cpu = {}; let adapter = null, refused = null, failed = null, page = null, child = null, finish, gpuSeconds = async () => null, card, mhz = [];
  const clock = setInterval(() => { const m = linux && cardMhz(); if (m) mhz.push(m); }, 250);
  const finished = new Promise((r) => { finish = r; });
  const FILES = { '/draws.html': 'text/html', '/draws-host.mjs': 'text/javascript', '/indirect-draws.mjs': 'text/javascript' };
  const said = async ({ k, v }) => {
    if (k === 'mark') { // the GPU process's CPU between the marks: no page can see it
      const on = v.endsWith(' on'), name = v.replace(/ (on|off)$/, ''), s = await gpuSeconds().catch(() => null);
      if (on) { cpu[name] = { from: s }; mhz = []; } else if (cpu[name]) { if (s != null && cpu[name].from != null) cpu[name].s = s - cpu[name].from; cpu[name].mhz = mhz.sort((a, b) => a - b)[mhz.length >> 1]; }
      if (!on) process.stdout.write('.');
    } else if (/ row$/.test(k)) { if (v.errors) { notes.push(...v.errors); errors.push(...v.errors); } else rows.push({ where: k.split(' ')[0], ...v }); }
    else if (/ adapter$/.test(k)) { if (!adapter) console.log(`Graphics adapter: ${[v.vendor, v.architecture, v.description].filter(Boolean).join(' ') || named || 'unnamed'}${v.fallback ? ' (software)' : ''}`); adapter = v; }
    else if (k === 'refused') refused = v;
    else if (k === 'about') page = v;
    else if (/failed$/.test(k)) failed = v;
    else if (k === 'end') { if (v !== 'done') failed ??= v; if (linux && child) card = cardUsedBy(family(child.pid).keys()); finish(); }
  };
  const server = createServer((req, res) => {
    const head = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cache-Control': 'no-store' }, path = new URL(req.url, 'http://x').pathname;
    if (req.method === 'POST' && path === '/say') { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', async () => { await said(JSON.parse(b)); res.writeHead(200, head).end(); }); return; }
    if (!FILES[path]) { res.writeHead(404, head).end(); return; }
    res.writeHead(200, { ...head, 'Content-Type': FILES[path] }).end(readFileSync(join(HERE, path)));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/draws.html?${q}`;

  // Our browser and what it started, by number; a number that was given to another program since is left alone.
  const signal = (sig) => { if (child?.pid) quietly(() => (process.platform === 'win32' ? child.kill() : process.kill(-child.pid, sig))); };
  const lastResort = () => signal('SIGKILL'), interrupted = () => { quietly(() => rmSync(profile, { recursive: true, force: true })); process.exit(130); };
  process.once('exit', lastResort); process.once('SIGINT', interrupted); process.once('SIGTERM', interrupted);
  const close = async () => {
    clearInterval(clock);
    const ours = linux && child?.pid ? family(child.pid) : new Map();
    signal('SIGTERM'); await wait(1500); signal('SIGKILL');
    for (const [pid, s] of ours) if (quietly(() => procStat(readFileSync(`/proc/${pid}/stat`, 'latin1')))?.start === s.start) quietly(() => process.kill(pid, 'SIGKILL'));
    for (let i = 0; i < 5; ++i) try { rmSync(profile, { recursive: true, force: true }); break; } catch { await wait(1000); }
    server.closeAllConnections(); server.close(); process.off('exit', lastResort); process.off('SIGINT', interrupted); process.off('SIGTERM', interrupted);
  };

  let version = '';
  if (firefox) {
    writeFileSync(join(profile, 'user.js'), ['dom.webgpu.enabled', 'dom.webgpu.workers.enabled', 'gfx.webgpu.ignore-blocklist'].map((p) => `user_pref("${p}", true);`).join('\n') + '\nuser_pref("browser.shell.checkDefaultBrowser", false);\nuser_pref("datareporting.policy.dataSubmissionEnabled", false);\n');
    child = spawn(program, [...(screen && !soft ? [] : ['--headless']), '--no-remote', '--profile', profile, url], { stdio: 'ignore', detached: process.platform !== 'win32' });
    if (linux) gpuSeconds = async () => { const its = [...family(child.pid)].filter(([pid]) => firefoxDraws(commandOf(pid))); return its.length ? its.reduce((s, [, p]) => s + p.cpuS, 0) : null; };
  } else {
    const args = [`--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--window-size=1320,820', '--enable-unsafe-webgpu', '--enable-webgpu-developer-features',
      '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', ...(screen && !forced ? [] : ['--headless=new']),
      ...(forced ? ['--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
        : linux ? ['--enable-features=Vulkan', '--ignore-gpu-blocklist', ...(screen ? [] : ['--use-gl=angle', '--use-angle=gl-egl'])] : [])];
    child = spawn(program, [...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], detached: process.platform !== 'win32' });
    const address = await Promise.race([new Promise((r) => { let e = ''; child.stderr.on('data', (d) => { e += d; const m = /ws:\/\/\S+/.exec(e); if (m) r(m[0]); }); }), wait(40_000)]);
    if (!address) { await close(); return no('the browser did not start. Close all its windows and try again.'); }
    const ws = new WebSocket(address); await new Promise((r) => { ws.onopen = r; });
    let n = 0; const waiting = new Map(), cdp = (method, params = {}) => new Promise((r, bad) => { waiting.set(++n, [r, bad]); ws.send(JSON.stringify({ id: n, method, params })); });
    ws.onmessage = (e) => { const m = JSON.parse(e.data), w = waiting.get(m.id); if (w) { waiting.delete(m.id); if (m.error) w[1](new Error(m.error.message)); else w[0](m.result); } };
    version = (await cdp('Browser.getVersion')).product;
    gpuSeconds = async () => (await cdp('SystemInfo.getProcessInfo')).processInfo.filter((p) => p.type === 'GPU').reduce((s, p) => s + p.cpuTime, 0);
    await cdp('Target.createTarget', { url });
  }
  console.log(`${basename(program)} ${version}: about ${decide ? '3 minutes' : why ? '2 minutes' : quick ? 'a minute' : '7 minutes'}. Please leave the window in front.`);
  const t0 = Date.now(), late = await Promise.race([finished.then(() => false), wait(limitS * 1000).then(() => true), new Promise((r) => child.on('exit', () => setTimeout(() => r(!firefox), 1000)))]);
  const tookS = Math.round((Date.now() - t0) / 1000);
  console.log(''); await close();

  if (firefox && page) version = /Firefox\/[\d.]+/.exec(page.agent)?.[0] || '';
  for (const r of rows) { const c = cpu[`${r.where}${r.round ? ` ${r.round}` : ''} ${r.variant}`]; if (!r.software && c && r.frames) { if (c.s != null) r.gpuProcessMs = +(1000 * c.s / r.frames).toFixed(3); if (c.mhz) r.gpuMhz = c.mhz; } }
  const chip = [adapter?.vendor, adapter?.architecture, adapter?.description].filter(Boolean).join(' ') || named || 'unnamed', who = `${version || (firefox ? 'Firefox' : 'Chromium')} on ${chip}`;
  // Firefox gives the chip no name, so on Linux the kernel is asked whether the chip did any work for it.
  if (firefox && !soft && !refused && rows.length && linux) { if (!card && tellsItsWork()) refused = { adapter: 'none: the graphics chip did no work for Firefox' }; else if (card == null) notes.push('nobody could check that Firefox used the graphics chip'); }
  if (soft) {
    const wrong = rows.filter((r) => r.wrong).length;
    console.log(`It runs: ${rows.length} cases in ${tookS} s, ${wrong} with a wrong picture, ${errors.length ? `WebGPU ERRORS: ${errors[0]}` : 'no WebGPU error'}${failed ? `, then: ${failed}` : ''}${late ? ', and was cut short' : ''}. Software adapter, so no times.\nThe browser's GPU work could be read in ${Object.values(cpu).filter((c) => c.s != null).length} cases (${Object.values(cpu).reduce((a, c) => a + (c.s || 0), 0).toFixed(1)} s of processor time); the graphics chip's work for it: ${card ?? 'none open'}.`);
    return { code: wrong || errors.length || failed || late || !rows.length ? 1 : 0, line: judge(rows, { who, refused: wrong ? undefined : 'a software adapter has no times' }) };
  }
  if (refused) return { ...no(`the browser offers only a software graphics adapter (${refused.adapter}). Its times would say nothing about a graphics chip. Update the graphics driver or try another browser.`), adapter: null };
  if (failed && !rows.length) return no(failed);
  const whole = !late && !failed && !quick;
  if (page && page.hidden) notes.push('the window was hidden for a while: times are doubtful');
  if (busy > 0.1) notes.push(`the computer was busy before the run (${Math.round(busy * 100)}% of its processors): times are too long`);
  const name = [adapter?.vendor, adapter?.architecture].filter(Boolean).join('-') || named || 'unnamed', line = decide || why ? judge(rows, { who, whole, trouble: errors }) + (busy > 0.1 ? ' [the computer was busy]' : '') : null;
  const out = join(process.cwd(), `draws-${name}-${firefox ? 'firefox' : 'chromium'}${decide ? '-decide' : why ? '-why' : ''}${lowPower ? '-lowpower' : ''}${whole ? '' : '-PARTIAL'}.json`.replace(/[^\w.-]+/g, '_'));
  writeFileSync(out, JSON.stringify({ test: 'indirect-draws', whole, line, tookS, at: new Date().toISOString().slice(0, 10), adapter, named: named || undefined, cardWork: card, browser: version || page?.agent, headless: !screen, system: `${os.platform()} ${os.release()} ${os.arch()}`,
    processor: os.cpus()[0]?.model, cores: os.cpus().length, busyBefore: busy, battery: page?.battery, notes, failed, rows }, null, 1));
  console.log(table(rows)); for (const n of notes) console.log(`NOTE: ${n}`);
  console.log(`\n${whole ? 'Done' : 'NOT COMPLETE'} after ${tookS} s. Please send this file: ${out}`);
  return { code: whole ? 0 : 1, line, adapter: chip };
}

async function main() {
  const has = (n) => process.argv.includes(`--${n}`), opt = (n) => (process.argv.find((a) => a.startsWith(`--${n}=`)) || '').slice(n.length + 3);
  const decide = has('decide'), why = !decide && has('why'), soft = has('software'), quick = !decide && !why && (has('quick') || soft), given = opt('browser');
  if (Number(process.versions.node.split('.')[0]) < 22) { console.error(`This needs Node 22 or newer; this is ${process.version}.`); process.exit(2); }
  const common = { decide, why, soft, quick, forced: soft || has('swiftshader'), lowPower: has('low-power'), limitS: decide || why ? (soft ? 540 : 240) : quick ? 240 : 1200 }; // --swiftshader: a test of the refusal
  const which = (decide || why) && !given ? (has('firefox') ? [true] : has('chrome') ? [false] : [false, true]) : [has('firefox')], lines = [];
  let code = 0, chip = '';
  for (const firefox of which) {
    // In one go Firefox is told the name the browser before it gave; on Linux the kernel then says whether that is true.
    const r = await measure({ ...common, firefox, program: given || findBrowser(firefox), named: opt('name') || (firefox && chip) || (firefox && (decide || why) ? 'unnamed chip' : '') });
    code = Math.max(code, r.code); chip = r.adapter || ''; if (r.line && (decide || why)) lines.push(r.line);
  }
  if (lines.length) console.log(`\n${lines.join('\n')}`);
  process.exit(code);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
