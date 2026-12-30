// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2485 (OT3-3799, OT3-3800, OT3-3798; findings 2793 to 2795): A LONG WALK ALONE, AND WHAT IT LEAVES IN THE TAB. Single player with the full game, tier high, no server and no simulator in it.
// 60 cells of Vvardenfell, each beside the one before, 20 s in each (a runner needs about 27), so what is loaded and dropped is what a walker loads and drops.
// He is set down in the middle of each cell and never on the way between, and paths are built outward from where he stands: MB a cell is a LOWER bound for somebody who walks. Every five cells F5 and a reading:
//   - the paths kept in the engine's cache (count and tiles; the count is 1 MB for about 2.4 really held, finding 1040) and the limit the page wrote,
//   - the engine's memory in use (a high-water mark: it cannot fall), the page's own, cells and things known, the time of a frame,
//   - the size of the quick save and of openmw.log in the folder that is stored on the device.
// Then F9 ten times, with a reading after each: a load is what a death is, alone.
// A MEASUREMENT, NOT A TEST of either side: it FAILS only when nothing could be judged (cells did not come, no save, no census). Played on two trees it is the before and after of OT3-3799:
// the release keeps the engine's 256 MB on high, a tree with the mend writes 64 (the line LIMIT says it).
//   MEASURE_ON=1 HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS=s2485 ... run-harness.sh     about 30 minutes, idle machine; S2485_CELLS=60, S2485_LOADS=10
// SEAMS (logged): the browser is made to report 8 GB (S2485_GB), as on the laptop this is about: a newer Chrome says 32 on the big machine it is played on, and both trees would keep 256; omw_debug_coe sets the hero down in the next cell, so a TEST image (TEST_HOOKS=1); `tgm` in the console, or a cliff racer ends the walk.
// NOT HERE: online (s2414, s2069, s1921); rooms and towns' people walked among for long; the size of a save after forty hours of play: this one has seen 60 cells and no more.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: that F5 is taken 20 s after the jump, that F9 asks nothing, that the console takes tgm.
import assert from 'node:assert/strict';
import { measuring, num, writeResult } from './_measure.mjs';
import { RETAIL } from './_phase.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;
const CELLS = num('S2485_CELLS', 60), LOADS = num('S2485_LOADS', 10), GB = num('S2485_GB', 8), STAY_S = 20, EVERY = 5, STEP = 60_000;
const MB = 1048576;
/** What the cache really holds for each MB it counts (finding 1040, measured on the host). */
export const REAL = 2.4, ENGINE_LIMIT = 256 * MB;
/** n cells, each beside the one before: up and down in columns of ten from Seyda Neen's row to the foot of the Ghostfence. */
export function walk(n) {
  const out = [];
  for (let i = 0; i < n; i++) { const col = Math.floor(i / 10), up = i % 10; out.push([-2 + col, col % 2 ? 1 - up : -8 + up]); }
  return out;
}
/** The limit in a settings.cfg, or the engine's own. */
export function limitOf(cfg) {
  const m = /^\[Navigator\][^[]*?^max nav mesh tiles cache size *= *(\d+)/m.exec(cfg);
  return m ? Number(m[1]) : ENGINE_LIMIT;
}
/** rows of the walk [{ cells: walked so far, known, nav, used, save, log, min }] -> what is said about them. Throws when they say nothing. */
export function judge(rows, limit) {
  assert.ok(rows.length >= 3, `only ${rows.length} readings`);
  const a = rows[0], b = rows.at(-1), n = b.cells - a.cells;
  assert.ok(rows.every((r) => r.nav > 0), 'a reading has no paths in it: the census is missing, or nothing was built');
  assert.ok(b.known - a.known >= n, `${n} cells further on the engine knows only ${b.known - a.known} more: the walk did not happen`);
  assert.ok(rows.every((r) => r.save > 0), 'a reading has no save');
  const full = b.nav >= limit * 0.9, perCell = (b.nav - a.nav) / n;
  return { full, limitMb: Math.round(limit / MB), navMb: +(b.nav / MB).toFixed(1), navRealMb: Math.round((b.nav / MB) * REAL), navMbPerCell: +(perCell / MB).toFixed(2),
    cellsToFull: full ? rows.find((r) => r.nav >= limit * 0.9).cells : perCell > 0 ? Math.round(b.cells + (limit - b.nav) / perCell) : null,
    usedMb: [a.used, b.used], usedMbPerCell: +((b.used - a.used) / n).toFixed(2), saveKb: [Math.round(a.save / 1024), Math.round(b.save / 1024)], logKb: [Math.round(a.log / 1024), Math.round(b.log / 1024)] };
}

const key = (k, code, keyCode, text = k) => ({ key: k, code, keyCode, text });
const F5 = key('F5', 'F5', 116, ''), F9 = key('F9', 'F9', 120, ''), TILDE = key('`', 'Backquote', 192), ENTER = key('Enter', 'Enter', 13, '\r');
const running = '!!(window.Module && Module.__omwRunning)';
const READ = `(() => { const M = window.__omwMem, r = M && M.sample ? (M.sample(), M.report()) : {}, c = globalThis.__omwCensus || {}; let save = null, log = 0;
  const files = (d) => { for (const e of FS.readdir(d)) { if (e === '.' || e === '..') continue; const p = d + '/' + e, s = FS.stat(p); if (FS.isDir(s.mode)) files(p); else if (/\\.omwsave$/.test(e) && (!save || s.mtime > save.t)) save = { t: +s.mtime, size: s.size }; } };
  try { files('/omwsp/mw/saves'); } catch (e) {}
  try { log = FS.stat('/omwsp/mw/config/openmw/openmw.log').size; } catch (e) {}
  return JSON.stringify({ nav: c['NavMesh CacheSize'] || 0, kept: c['NavMesh CachedTiles'] || 0, known: c['Cell Count'] || 0, refs: c['Ref Count'] || 0, used: r.usedMb, js: r.jsMb, heap: r.heapMb, frame: Number(window.__frameMs), save: save && save.size, at: save && save.t, log }); })()`;

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement of 30 minutes: MEASURE_ON=1 runs it'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const c = await ctx.launchClient('alone', '', { rawPath: `/index.html?skipintro=1&novid&tier=high&dynres=0&start=${encodeURIComponent('Seyda Neen')}`, noAuto: true, noJoin: true,
    newDocScript: `Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => ${GB}, configurable: true });` });
  await c.waitFor('window.__omwBoot && window.__omwBoot.firstFrame !== undefined', bootTimeoutMs, 'first frame');
  await c.waitFor(running, STEP, 'the game runs');
  await ctx.sleep(8_000);
  assert.equal(await c.eval('typeof Module._omw_debug_coe'), 'function', 'NOT JUDGED: a build without test hooks');
  const limit = limitOf(await c.eval("FS.readFile('/settings.cfg', { encoding: 'utf8' })"));
  ctx.log(`LIMIT of the paths kept: ${limit / MB} MB by the engine's count, about ${Math.round((limit / MB) * REAL)} really; SEAM: the browser reports ${await c.eval('navigator.deviceMemory')} GB`);
  await c.eval("document.getElementById('canvas').focus(); 1");
  await c.key(TILDE); await ctx.sleep(1_500);
  for (const ch of 'tgm') await c.key(key(ch, `Key${ch.toUpperCase()}`, ch.toUpperCase().charCodeAt(0)));
  await c.key(ENTER); await ctx.sleep(500); await c.key(TILDE); await ctx.sleep(1_000);
  ctx.log('SEAM: tgm in the console; omw_debug_coe from cell to cell');

  const t0 = Date.now(), read = async () => ({ ...JSON.parse(await c.eval(READ)), min: +((Date.now() - t0) / 60_000).toFixed(1) });
  const say = (what, r) => ctx.log(`${what} (${r.min} min): paths ${(r.nav / MB).toFixed(1)} MB counted in ${r.kept} kept tiles, in use ${r.used} of ${r.heap} MB, page ${r.js} MB, cells ${r.known}, things ${r.refs}, frame ${r.frame.toFixed(1)} ms, save ${Math.round(r.save / 1024)} KB, log ${Math.round(r.log / 1024)} KB`);
  const rows = [], loads = [];
  let last = (await read()).at ?? 0, done = 0;
  for (const [x, y] of walk(CELLS)) {
    await c.eval(`Module._omw_debug_coe(${x}, ${y}); 1`);
    await ctx.sleep(STAY_S * 1000);
    if (++done % EVERY) continue;
    let r;
    for (const by = Date.now() + STEP; ;) {
      await c.key(F5);
      await ctx.sleep(4_000);
      r = await read();
      if (r.at > last) break;
      if (Date.now() > by) throw new Error(`NOT JUDGED: F5 wrote no save in cell ${x},${y}`);
    }
    last = r.at;
    rows.push({ cells: done, ...r });
    say(`after ${done} cells`, r);
  }
  for (let i = 1; i <= LOADS; i++) {
    await c.key(F9);
    await ctx.sleep(25_000); // the load, and a census (every 10 s) made after it
    await c.waitFor(running, STEP, `the game runs after load ${i}`);
    const r = await read();
    loads.push(r);
    say(`after load ${i}`, r);
  }
  const v = judge(rows, limit), file = writeResult('long-walk-alone', { measure: 'long-walk-alone', limit, verdict: v, rows, loads });
  ctx.log(`WALK: paths ${v.navMb} MB counted (about ${v.navRealMb} really) after ${CELLS} cells, ${v.navMbPerCell} a cell, ${v.full ? 'full' : 'would be full'} at ${v.cellsToFull} cells of a limit of ${v.limitMb}; `
    + `in use ${v.usedMb.join(' to ')} MB, ${v.usedMbPerCell} a cell; save ${v.saveKb.join(' to ')} KB; log ${v.logKb.join(' to ')} KB`);
  if (loads.length) ctx.log(`LOADS: in use ${rows.at(-1).used} MB before, ${loads[0].used} after the first, ${loads.at(-1).used} after ${loads.length}; page ${loads[0].js} to ${loads.at(-1).js} MB`);
  ctx.log(`RESULT: measured -> ${file}`);
}
