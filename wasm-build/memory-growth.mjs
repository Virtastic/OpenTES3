// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// WHAT GREW, per five minutes, and which of it never falls again (goal E: an hour on the low tier). Reads any log that has
//   - the stops of the grand tours (s2069, s2070; _grandtour.mjs), or their result files (harness-out/grand-tour-*.json),
//   - the page's [telemetry] lines (a server log, clientlog),
//   - the harness's [census] lines (census-log.mjs; one every five minutes, so two of them are the least that says anything).
//   node wasm-build/memory-growth.mjs <log or json> [...] [--min=5]
// "sounds decoded" counts those made since the tour began; "JS byte arrays" is Chrome's word for what lies outside its own heap.
// Of every five minutes the LOWEST reading counts: garbage waiting for the collector is no growth. A tour is read at home
// only: the same place every time. "never falls": no later five minutes were below an earlier one by more than 2 %.
// The rate is that of the second half: the first half also fills caches that have an end.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// key: [name, unit, by nature]. "high-water mark": the figure cannot fall whatever is freed, so level is the good news and a rise is new use.
export const MEASURES = {
  heap: ['wasm heap (reserved)', 'MB', 'high-water mark'], used: ['wasm heap in use', 'MB', 'high-water mark'], js: ['JS heap', 'MB'],
  back: ['JS byte arrays', 'MB'], lua: ['Lua', 'MB'], gpu: ['graphics memory', 'MB'], tex: ['textures on the card', 'MB'], buf: ['buffers on the card', 'MB'],
  pic: ['decoded pictures', 'MB'], sound: ['sounds decoded', 'MB'], sfs: ['streaming cache', 'pieces'], files: ['open files', ''], state: ['page state', 'kB'],
  cells: ['cells known', ''], refs: ['objects known', ''], pics: ['pictures', ''], models: ['models', ''], shapes: ['collision shapes', ''],
  ground: ['ground pieces', ''], solid: ['solid objects', ''], left: ['waiting to be deleted', ''],
};
const CENSUS = { cells: 'cells', refs: 'refs', luaMb: 'lua', pics: 'pics', picMb: 'pic', models: 'models', shapes: 'shapes', ground: 'ground', solid: 'solid', left: 'left' };
const num = (x) => (x === undefined || x === null || x === '' || !Number.isFinite(Number(x)) || Number(x) < 0 ? undefined : Number(x));

function census(text, v) {
  const m = /census=([\w:,.-]+)/.exec(text ?? '');
  for (const part of m ? m[1].split(',') : []) { const [k, x] = part.split(':'); if (CENSUS[k]) v[CENSUS[k]] = num(x); }
  return v;
}
const more = (text, v) => { // the tour's own figures: " | tex 120, buf 40, sound 12 ..."
  for (const m of (/ \| holds ([^|]*)/.exec(text)?.[1] ?? '').matchAll(/(\w+) ([\d.]+)/g)) if (MEASURES[m[1]]) v[m[1]] = num(m[2]);
  return v;
};

/** One line of a log -> { who, min, home, v } or null. */
export function readLine(line) {
  let m = /([\d.]+) min, ([^:]+): wasm heap (\S+), used (\S+), js (\S+), gpu (\S+) MB; /.exec(line);
  if (m) {
    const who = /\b(s\d+)\b/.exec(line.slice(0, m.index))?.[1] ?? 'tour';
    return { who, min: +m[1], home: m[2] === 'Seyda Neen', tour: true, v: more(line, census(line, { heap: num(m[3]), used: num(m[4]), js: num(m[5]), gpu: num(m[6]) })) };
  }
  m = /\[census\] (\S+) (\S+) (?:so far|at the end): ([\d.]+) min, Lua ([\d.]+) MB, (\d+) cells, (\d+) refs, pictures (\d+) MB/.exec(line);
  if (m) return { who: `${m[1].split('-')[0]} ${m[2]}`, min: +m[3], v: { lua: +m[4], cells: +m[5], refs: +m[6], pic: +m[7] } };
  const at = line.indexOf('[telemetry] ');
  if (at < 0) return null;
  let text = line.slice(at), ts = NaN, who = 'page';
  if (line[0] === '{') try { const o = JSON.parse(line); text = o.text ?? text; ts = Date.parse(o.ts); who = o.session ?? who; } catch { /* cut short */ }
  const f = (k) => num(new RegExp(` ${k}=([\\d.-]+)(?= |$)`).exec(text)?.[1]);
  const v = census(text, { heap: f('heapMb'), used: f('usedMb'), js: f('jsMb'), gpu: f('gpuMb'), buf: f('gpuBufMb'), sfs: num(/ sfsLru=(\d+)\//.exec(text)?.[1]) });
  if (v.gpu !== undefined && v.buf !== undefined) v.tex = v.gpu - v.buf;
  if (v.used > 17000) v.used = undefined; // finding 424: a reading below zero on builds before OT3-1819
  return { who, ts, v };
}

/** All readings of a file, per client: Map(who -> [{ min, v }]). A page that loads again starts anew ("#2"). */
export function readLog(text) {
  const all = new Map(), add = (who, r) => { if (!all.has(who)) all.set(who, []); all.get(who).push(r); };
  if (text[0] === '{' && /"measure": ?"grand-tour"/.test(text.slice(0, 200))) {
    const o = JSON.parse(text);
    for (const r of o.rows) add(`${o.renderer} ${o.tier}`, { min: r.min, home: r.stop === 'Seyda Neen', tour: true, v: { heap: num(r.heap), used: num(r.used), js: num(r.js), gpu: num(r.gpu), ...census(r.census, {}), ...(r.holds ?? {}) } });
    return all;
  }
  const lines = new Map();
  for (const line of text.split('\n')) {
    const r = readLine(line);
    if (!r) continue;
    let s = lines.get(r.who);
    if (!s) lines.set(r.who, s = { n: 1, t0: r.ts, last: -1, i: 0 });
    if (r.min === undefined) r.min = Number.isFinite(r.ts) ? (r.ts - s.t0) / 60_000 : s.i++ / 12; // without a clock: a line every 5 s
    if (r.min < s.last - 0.5) s.n++;
    s.last = r.min;
    add(s.n > 1 ? `${r.who} #${s.n}` : r.who, r);
  }
  return all;
}

/** readings -> { slots: [minute], rows: [{ key, name, unit, low: [per slot], from, to, falls, perHour }] } */
export function growth(readings, slotMin = 5) {
  const home = readings.some((r) => r.tour) ? readings.filter((r) => r.home) : readings;
  const nums = [...new Set(home.map((r) => Math.floor(r.min / slotMin)))].sort((a, b) => a - b), rows = [];
  for (const [key, [name, unit, nature]] of Object.entries(MEASURES)) {
    const low = nums.map((n) => { const xs = home.filter((r) => Math.floor(r.min / slotMin) === n).map((r) => r.v[key]).filter((x) => x !== undefined); return xs.length ? Math.min(...xs) : undefined; });
    const seen = low.map((x, i) => [nums[i] * slotMin, x]).filter(([, x]) => x !== undefined);
    if (!seen.length) continue;
    const own = home.map((r) => r.v[key]).filter((x) => x !== undefined);
    let top = 0, falls = false;
    for (const [, x] of seen) { if (x < top * 0.98 - 0.5) falls = true; top = Math.max(top, x); }
    const from = seen[0][1], to = seen.at(-1)[1], mid = seen[Math.floor((seen.length - 1) / 2)], hours = (seen.at(-1)[0] - mid[0]) / 60;
    rows.push({ key, name, unit, nature, low, from, to, first: own[0], last: own.at(-1), grew: to > from * 1.02 + 0.5, falls, perHour: hours > 0 ? (to - mid[1]) / hours : undefined });
  }
  return { slots: nums.map((n) => n * slotMin), rows, home: home !== readings };
}

export function report(who, readings, slotMin = 5) {
  const g = growth(readings, slotMin), r1 = (x) => (x === undefined ? '-' : Math.abs(x) >= 100 || Number.isInteger(x) ? String(Math.round(x)) : x.toFixed(1));
  if (!g.slots.length) return `${who}: never at home, nothing to compare`;
  const out = [`${who}: ${readings.length} readings, ${r1(readings.at(-1).min)} min${g.home ? ', read at home' : ''}`,
    `${'from minute'.padEnd(24)}${g.slots.map((s) => String(s).padStart(8)).join('')}`];
  for (const r of g.rows) out.push(`${(r.name + (r.unit ? `, ${r.unit}` : '')).padEnd(24)}${r.low.map((x) => r1(x).padStart(8)).join('')}  ${
    g.slots.length < 2 ? (r.first === r.last ? 'one reading' : `${r1(r.first)} -> ${r1(r.last)}, too short to say`) : !r.grew ? 'level' : r.falls ? 'grew, falls again' : g.slots.length < 4 ? `${r1(r.from)} -> ${r1(r.to)}, too short to say` : `NEVER FALLS${r.nature ? ` (a ${r.nature})` : ''}${r.perHour === undefined ? '' : `, ${r1(r.perHour)} an hour in the second half`}`}`);
  const none = Object.entries(MEASURES).filter(([k]) => !g.rows.some((r) => r.key === k)).map(([, [n]]) => n);
  if (none.length) out.push(`not in this log: ${none.join(', ')}`);
  return out.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), slot = +(args.find((a) => a.startsWith('--min='))?.slice(6) ?? 5), files = args.filter((a) => !a.startsWith('--'));
  if (!files.length) { console.error('usage: node wasm-build/memory-growth.mjs <log or grand-tour json> [...] [--min=5]'); process.exit(2); }
  for (const f of files) {
    const all = readLog(readFileSync(f, 'utf8'));
    console.log(`== ${f}${all.size ? '' : ': no memory figures in it'}`);
    for (const [who, readings] of [...all].sort((a, b) => b[1].length - a[1].length)) console.log(report(who, readings, slot) + '\n');
  }
}
