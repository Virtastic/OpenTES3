// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2495 (OT3-3828, finding 2910; OT3-2405, finding 1214): A FIRST VISIT ON A SLOW LINE: OFF THE SHIP AND THROUGH CHARACTER
// CREATION, AND NOBODY STANDS STILL. Live on 2026-12-25 a new player stood for 7.6 s in the census office (the three pictures of
// the book The Firmament, which lies there) and for 19.8 s at the ship's hatch (the moons, downloaded a second time).
//
// One new character with an empty browser store on one line of 10 Mbit/s and 40 ms for everything (S2495_KBPS). SHIP_S (60) on the ship
// after the controls are given, then the hatch; then Jiub's name window, the race, class and birthsign windows with every row a player
// sees clicked, and the book opened and leafed through.
//
//   VERDICT 1214  behind the hatch no read stood still for READ_S (1) or more, all of them together under LOAD_S (3). How long the
//                 whole step took and its longest picture are logged: the renderer's part of it is another matter (s905).
//   VERDICT 2910  from the first creation window to the closed book no picture took a second, and no read stopped the game
//                 for that long; none of the windows' pictures and none of the book's three was among the slow ones.
// SEAMS: the hatch by door:enter, the windows by ui:, the book by give: and use: (the clicks in the windows are real).
// S2495_NAMED=1: tells besides which list had named each slow read, and what the lists held (no verdict hangs on it).
//   HARNESS_LANES=1 SCENARIOS=s2495 ... ci/jenkins/run-harness.sh     about 6 minutes. RETAIL, managed peer, TEST_HOOKS. Not run.
import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, openSync, readSync } from 'node:fs';
import { BOOT, RETAIL } from './_phase.mjs';
import { RECORDER, TAKE, analyse, markExpr } from './_hitch.mjs';
import { chargenNameOwn, leaveShip } from './_dayone.mjs';
import { closeAll } from './_dialogue.mjs';
import { verdicts } from './_verdicts.mjs';
import { num } from './_measure.mjs';

export const timeoutMs = 25 * 60_000;
export const windowSize = '1280,720'; // the race window alone is 640x433: at 640x360 its OK button lies outside the page
export const LINE = { latencyMs: 40, kbps: num('S2495_KBPS', 10_000), line: true };
export const SHIP_S = num('S2495_SHIP_S', 60);
export const READ_S = 1, LOAD_S = 3, FRAME_S = 1;
const BOOK = 'bk_firmament';
const PICTURES = / in=(bookart|textures\/(birthsigns|levelup))\//; // the first name is the file that was read, the others lie beside it
/** The lists of openmw_chargen_{race,class,birth}.layout: the window's size, the middle of the first row, rows in sight (18 apart). */
export const LISTS = [['ChargenRace', 640, 433, 344, 49, 8], ['ChargenClassPick', 491, 316, 100, 17, 7], ['ChargenBirth', 527, 378, 120, 17, 7]];

const s1 = (ms) => Math.round(ms / 100) / 10;
/** missLog rows [t0, ms, file, start, bytes, named, pos] of a segment: how many s in all, the longest, and where. */
export function waits(seg) {
  const l = [...(seg.miss || [])].sort((a, b) => b[1] - a[1]);
  return { n: l.length, s: s1(l.reduce((n, m) => n + m[1], 0)), most: s1(l[0]?.[1] ?? 0),
    top: l.slice(0, 6).map((m) => `${decodeURIComponent(String(m[2]).split('/').pop()).replace(/\?.*$/, '')}@${m[6] ?? m[3]} ${Math.round(m[1])} ms${m[5] ? ' named' : ''}`) };
}
/** What is wrong with the hatch, from its segment. */
export function judgeHatch(seg) {
  const w = waits(seg), bad = [];
  if (w.most >= READ_S) bad.push(`a read stood still for ${w.most} s`);
  if (w.s >= LOAD_S) bad.push(`the reads together ${w.s} s`);
  return bad.length ? `${bad.join(', ')}: ${w.top.join('; ')}` : null;
}
/** What is wrong with creation, from its segment and the page's [sfs] lines of it. */
export function judgeWindows(seg, slow) {
  const w = waits(seg), a = analyse(seg), bad = [];
  if (a.all.frames < 100) return `only ${a.all.frames} pictures: the recorder never ran`;
  if (w.most >= FRAME_S) bad.push(`a read stood still for ${w.most} s: ${w.top.join('; ')}`);
  if (a.all.max >= FRAME_S * 1000) bad.push(`one picture took ${s1(a.all.max)} s (${a.hitches[0]?.causes.join(', ')})`);
  const art = slow.filter((l) => PICTURES.test(l));
  if (art.length) bad.push(`a picture of the windows was waited for: ${art.slice(0, 3).join(' | ').slice(0, 300)}`);
  return bad.length ? bad.join('; ') : null;
}

// ------------------------------------------------------------------ S2495_NAMED=1: a measurement, judged by nobody
/** Runs before the page's own scripts: every list of files the page or the engine names ahead stays in __s2495: [ms, tag, urgent, paths]. */
export const NAMER = `(function(){ if (window.top !== window || window.__s2495) return; var L = window.__s2495 = [], S;
  function keep(tag, urgent, paths){ try { L.push([Math.round(performance.now()), tag, urgent ? 1 : 0, Array.from(paths || [], function(p){ return String(p).toLowerCase().replace(/\\\\/g, '/'); })]); } catch (e) {} }
  Object.defineProperty(window, 'StreamFS', { configurable: true, enumerable: true, get: function(){ return S; }, set: function(v){ S = v; if (!v || v.__s2495) return; v.__s2495 = 1;
    var p = v.prefetchPaths, i = v.prefetchIdle, a = v.readAhead;
    if (p) v.prefetchPaths = function(paths, meshes, urgent, tag){ keep(tag === undefined ? 'none' : String(tag), urgent, paths); return p.apply(this, arguments); };
    if (i) v.prefetchIdle = function(paths, first, last){ keep('idle' + (first ? ':first' : last ? ':last' : ''), 0, paths); return i.apply(this, arguments); };
    if (a) v.readAhead = function(paths){ keep('readahead', 0, paths); return a.apply(this, arguments); }; } }); })()`;
/** Archive -> [[position, bytes, path]], by the archive's own directory. */
export function directory(file) {
  const fd = openSync(file, 'r'), at = (pos, n) => { const b = Buffer.alloc(n); readSync(fd, b, 0, n, pos); return b; };
  try {
    const h = at(0, 12), hash = h.readUInt32LE(4), n = h.readUInt32LE(8), d = at(12, hash), base = 12 + hash + 8 * n, out = [];
    for (let i = 0; i < n; i++) { const s = 12 * n + d.readUInt32LE(8 * n + 4 * i); out.push([base + d.readUInt32LE(8 * i + 4), d.readUInt32LE(8 * i), d.toString('latin1', s, d.indexOf(0, s)).toLowerCase().replaceAll('\\', '/')]); }
    return out.sort((x, y) => x[0] - y[0]);
  } finally { closeSync(fd); }
}
const ARCHIVES = ['mwdata/Morrowind.bsa', 'mwdata/Tribunal.bsa', 'mwdata/Bloodmoon.bsa', 'moddata/openmw-web-assets.bsa']; // the later one wins
/** What was named, and who had named each read of over SLOW_MS in `segs` ({ when: segment }), `hatch` = the page's ms at the hatch. */
export const SLOW_MS = 300;
export function namedLines(calls, segs, hatch, dirs) {
  const size = new Map(), out = [], tags = new Map();
  for (const l of Object.values(dirs)) for (const [, n, p] of l) size.set(p, n);
  for (const [t, tag, urgent, paths] of calls) {
    const k = `${t < hatch ? 'before' : 'after'} the hatch, tag ${tag}${urgent ? ', urgent' : ''}`, g = tags.get(k) ?? { calls: 0, first: t, last: t, paths: new Set() };
    g.calls++; g.last = t; for (const p of paths) g.paths.add(p);
    tags.set(k, g);
  }
  for (const [k, g] of tags) {
    const known = [...g.paths].filter((p) => size.has(p));
    out.push(`NAMED ${k}: ${g.calls} calls from ${g.first - hatch} to ${g.last - hatch} ms, ${g.paths.size} different paths, ${known.length} of them in an archive, ${(known.reduce((n, p) => n + size.get(p), 0) / 1048576).toFixed(1)} MB`);
  }
  for (const [when, seg] of Object.entries(segs)) for (const m of (seg.miss ?? []).filter((x) => x[1] > SLOW_MS)) {
    const url = decodeURIComponent(String(m[2]).split('/').pop()).replace(/\?.*$/, '').replace(/[.][0-9a-z]{10}(?=[.]bsa$)/, ''), pos = m[6] ?? m[3];
    const own = (dirs[url.toLowerCase()] ?? []).findLast(([b]) => b <= pos), path = own && pos < own[0] + own[1] ? own[2] : null;
    const by = path ? calls.filter((x) => x[3].includes(path)) : [];
    out.push(`SLOW ${when}: ${Math.round(m[0] - hatch)} ms from the hatch, ${Math.round(m[1])} ms, ${url}@${pos}, ${m[4]} bytes, named flag ${m[5]}: ${path ?? 'no file of the archive\'s directory'}`
      + (path ? `; named by ${by.length ? by.map(([t, tag, u]) => `${tag}${u ? ' (urgent)' : ''} at ${t - hatch} ms`).join(', ') : 'NO CALL'}` : ''));
  }
  return out;
}
async function tellNamed(ctx, c, segs) {
  try {
    const dirs = Object.fromEntries(ARCHIVES.map((a) => [a.split('/')[1].toLowerCase(), new URL(`../../play/${a}`, import.meta.url)]).filter(([, u]) => existsSync(u)).map(([k, u]) => [k, directory(u)]));
    const door = segs.behind.ev.find((e) => e[1] === 'mark' && e[2] === 'door')[0], calls = JSON.parse(await c.eval('JSON.stringify(window.__s2495||[])'));
    ctx.log(`MEASURED tier ${await c.eval('String((window.__omwTier||{}).tier)')}, viewing distance ${await c.eval('String(window.omw.state.viewDistance)+" ("+String(window.omw.state.viewDistanceWhy)+")"')}, archives ${Object.entries(dirs).map(([k, l]) => `${k} ${l.length} files`).join(', ')}`);
    for (const l of namedLines(calls, segs, Math.round(door), dirs)) ctx.log(l);
  } catch (e) { ctx.log(`MEASURED nothing: ${e?.stack ?? e}`); }
}

const mode = async (c) => String(await c.eval("String(window.omw.state.uiMode||'none')"));
async function rows(ctx, c, [win, w, h, x, y, n]) {
  for (let i = 0; i < 3 && (await mode(c)) !== win; i++) {
    await c.cmd(`ui:${win}`);
    await c.waitFor(`window.omw.state.uiMode === ${JSON.stringify(win)}`, 15_000, `${win} opened`).catch(() => {});
  }
  if ((await mode(c)) !== win) throw new Error(`the ${win} window never opened (${await mode(c)})`);
  await ctx.sleep(1_000);
  for (let i = 0; i < n; i++) {
    const p = JSON.parse(await c.eval(`(function(){ var v = document.getElementById('canvas'), r = v.getBoundingClientRect();
      return JSON.stringify({ x: r.left + (Math.floor((v.width - ${w}) / 2) + ${x}) * r.width / v.width, y: r.top + (Math.floor((v.height - ${h}) / 2) + ${y + 18 * i}) * r.height / v.height }); })()`));
    await c.clickAt(p.x, p.y);
    await ctx.sleep(1_200);
  }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, { 1214: 'the first step off the ship waits for no file', 2910: 'the windows of character creation and the book in the office open at once' });
  let c = null;
  try {
    await v.play(async () => {
      await ctx.shapeStreamedData(LINE);
      c = await v.need('a new character on the ship', () => ctx.launchClient('new2495', '', { ...BOOT, joinTimeoutMs: 600_000, newGame: true, ...(process.env.S2495_NAMED ? { newDocScript: NAMER } : {}), charId: 'c' + randomBytes(12).toString('hex') }));
      await c.dismissTour(15_000).catch(() => {});
      await c.eval(RECORDER);
      await ctx.sleep(SHIP_S * 1000);
      const kept = JSON.parse(await c.eval('JSON.stringify(StreamFS.stats())'));
      ctx.log(`at the hatch: ${JSON.stringify({ startKept: kept.startKept, pfFetched: kept.pfFetched, idleFetched: kept.idleFetched, misses: kept.misses, pfArea: kept.pfArea })}`);
      const ship = JSON.parse(await c.eval(TAKE));
      await c.eval(markExpr('door', 'the hatch'));
      await v.need('off the ship', () => leaveShip(ctx, c));
      await ctx.sleep(8_000);
      const hatch = JSON.parse(await c.eval(TAKE)), load = analyse(hatch).doors.find((d) => d.kind === 'door'), w = waits(hatch);
      ctx.log(`RESULT hatch: ${load?.seconds ?? '?'} s, longest picture ${load?.worstMs ?? '?'} ms; ${w.n} reads, ${w.s} s, longest ${w.most} s; ${w.top.join('; ')}`);
      if (process.env.S2495_NAMED) await tellNamed(ctx, c, { 'on the ship': ship, behind: hatch });
      const bad = judgeHatch(hatch);
      if (bad) v.fail(1214, bad); else v.ok(1214, `${w.n} reads, ${w.s} s together`);

      await v.need('the name', () => chargenNameOwn(ctx, c, 'Slowline'));
      await c.eval(TAKE);
      const t0 = c.logMatches(/\[sfs\] slow read/).length;
      for (const l of LISTS) await v.need(l[0], () => rows(ctx, c, l));
      await v.need('the windows closed', async () => { // chargenPicks takes the way on from a window opened out of its turn for the way back
        for (let i = 0; i < 4 && /^Chargen/.test(await mode(c)); i++) { await closeAll(c); await ctx.sleep(1_500); }
        if (/^Chargen/.test(await mode(c))) throw new Error(`still ${await mode(c)}`);
      });
      await c.cmd(`give:${BOOK}`);
      await ctx.sleep(4_000);
      await c.cmd(`use:${BOOK}`);
      await v.need('the book is open', () => c.waitFor("String(window.omw.state.uiMode||'none') === 'Book'", 20_000, `use:${BOOK} opened no Book window`));
      for (let i = 0; i < 4; i++) { await ctx.sleep(1_500); await c.key({ key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, text: '' }); }
      await ctx.sleep(1_500);
      const seg = JSON.parse(await c.eval(TAKE)), all = analyse(seg), r = waits(seg);
      ctx.log(`RESULT creation: ${all.all.frames} pictures, longest ${all.all.max} ms, ${all.all.over500} over 500 ms; ${r.n} reads, ${r.s} s, longest ${r.most} s; ${r.top.join('; ')}`);
      const wrong = judgeWindows(seg, c.logMatches(/\[sfs\] slow read/).slice(t0));
      if (wrong) v.fail(2910, wrong); else v.ok(2910, `longest picture ${all.all.max} ms, longest read ${r.most} s`);
    });
  } finally {
    await ctx.shapeStreamedData({}).catch(() => {});
    try { c?.close(); } catch { /* gone */ }
  }
}
