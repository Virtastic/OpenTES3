// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 830: the WebGPU pipelines a release prepares for a browser that has no list of its own (play/gpu-pipelines.txt,
// docs/WEBGPU.md). s2096 records what a tour of the world draws with, one file per variant; this puts them together.
//
//   node wasm-build/webgpu/pipeline-list.mjs write [recorded dir] [--wgsl dir] [--out file]
//   node wasm-build/webgpu/pipeline-list.mjs check [file] [--wgsl dir]
//
// `write` reads wasm-build/harness-out/gpu-pipelines/*.txt. `check` says how much of the list this shader bake can use: it
// never fails a build (exit 0) for an empty or old list, only for a file that is no list (exit 1). A variant without a record in
// the recorded files keeps the part the list already has: recording one tier again does not throw the others away.
//
// The file: "omw-pipelines <format>", comment lines ("# ..."), then per variant "= maps=2 pbr=1 hdr=1" and its records, the
// first drawn first: "<vertex module>\t<fragment module>\t<PipelineKey bytes, hex>\t<session>" (scene_logic.cpp
// formatPrewarmLine). A module's name is the hash of its GLSL, so a record of another bake names a module that is not there,
// and the engine leaves it out.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
export const FORMAT = 2; // scene_logic.hpp kPrewarmFormat
export const MAX_ENTRIES = 256; // scene_logic.hpp kPrewarmMaxEntries: more of one variant are never read
export const VARIANT_RE = /^maps=\d pbr=[01] hdr=[01]$/;
/** Every variant a player's settings can lead to (pipeline-tour.mjs VARIANTS records them): a part that is missing is said. */
export const VARIANT_NAMES = ['maps=1 pbr=0 hdr=0', 'maps=2 pbr=0 hdr=0', 'maps=2 pbr=1 hdr=0', 'maps=2 pbr=1 hdr=1'];
export const LIST = join(ROOT, 'play', 'gpu-pipelines.txt');

export function fnv1a64(text) {
  let h = 0xcbf29ce484222325n;
  for (const b of Buffer.from(text, 'utf8')) h = BigInt.asUintN(64, (h ^ BigInt(b)) * 0x100000001b3n);
  return h;
}
/** The little-endian 64-bit word at byte `at` of a hex string. */
const word = (hex, at) => BigInt(`0x${(hex.slice(at * 2, at * 2 + 16).match(/../g) ?? ['0']).reverse().join('')}`);

/** One record, or null when the engine would not take it either (parsePrewarmList). */
export function parseRecord(line) {
  const m = /^([^\t]+\.wgsl)\t([^\t]+\.wgsl)\t((?:[0-9a-f]{2}){17,})\t(\d+)$/.exec(line);
  if (!m || word(m[3], 0) !== fnv1a64(m[1]) || word(m[3], 8) !== fnv1a64(m[2])) return null;
  return { vertex: m[1], fragment: m[2], key: m[3] };
}

/** { format, variants: Map(name -> records), bad } of a list file or of one recorded file (no first line). */
export function parseList(text) {
  const out = { format: 0, variants: new Map(), bad: 0 };
  let into = null;
  for (const line of String(text).split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const head = /^omw-pipelines (\d+)$/.exec(line);
    if (head) { out.format = Number(head[1]); continue; }
    if (line.startsWith('= ')) {
      into = null;
      if (!VARIANT_RE.test(line.slice(2))) { out.bad++; continue; }
      if (!out.variants.has(line.slice(2))) out.variants.set(line.slice(2), []);
      into = out.variants.get(line.slice(2));
      continue;
    }
    const r = parseRecord(line);
    if (!r || !into) { out.bad++; continue; }
    if (!into.some((x) => x.key === r.key)) into.push(r);
  }
  return out;
}

/** The recorded files (their texts) as one list. A variant recorded twice keeps the first order; what is new goes behind it. */
export function mergeRecorded(texts) {
  const variants = new Map();
  let bad = 0;
  for (const t of texts) {
    const l = parseList(t);
    bad += l.bad;
    for (const [name, records] of l.variants) {
      const into = variants.get(name) ?? variants.set(name, []).get(name);
      for (const r of records) if (!into.some((x) => x.key === r.key)) into.push(r);
    }
  }
  return { format: FORMAT, variants, bad };
}

/** The parts of `old` (the list as it is) for which `list` has no record, taken over. Returns their names. */
export function keepParts(list, old) {
  if (old.format !== FORMAT) return [];
  const kept = [...old.variants].filter(([name, records]) => records.length && !list.variants.get(name)?.length);
  for (const [name, records] of kept) list.variants.set(name, records);
  return kept.map(([name]) => name);
}

export function formatList(list, notes = []) {
  const lines = [`omw-pipelines ${FORMAT}`, ...notes.map((n) => `# ${n}`)];
  for (const [name, records] of [...list.variants].sort(([a], [b]) => (a < b ? -1 : 1))) {
    lines.push(`= ${name}`, ...records.map((r) => `${r.vertex}\t${r.fragment}\t${r.key}\t1`));
  }
  return `${lines.join('\n')}\n`;
}

/** Whether both modules of a record are in the bake (templates/ are the hand-written ones beside it). */
export function inBake(record, wgslDir) {
  const at = (rel) => existsSync(rel.startsWith('templates/') ? join(wgslDir, '..', rel) : join(wgslDir, rel));
  return at(record.vertex) && at(record.fragment);
}

/** What to say about a list: { lines, warn } (warn: worth recording again before a release). */
export function report(list, wgslDir) {
  const lines = [];
  let warn = false;
  if (list.format !== FORMAT) return { lines: [`the list has format ${list.format}, this engine reads ${FORMAT}: nothing of it is used`], warn: true };
  if (!list.variants.size) return { lines: ['the list is empty: a first visit prepares nothing, as before finding 830'], warn: true };
  const bake = !!wgslDir && existsSync(wgslDir);
  for (const [name, records] of list.variants) {
    const ok = bake ? records.filter((r) => inBake(r, wgslDir)).length : records.length;
    lines.push(`${name}: ${records.length} pipelines${bake ? `, ${ok} of them in this shader bake` : ''}${records.length >= MAX_ENTRIES ? ` (full: only ${MAX_ENTRIES} are read)` : ''}`);
    if (bake && ok < records.length * 0.9) warn = true;
  }
  if (!bake) lines.push('not compared with a shader bake: there is none here');
  if (warn) lines.push('many of them name shaders this bake does not have: record the list again (s2096)');
  const none = VARIANT_NAMES.filter((n) => !list.variants.get(n)?.length);
  if (none.length) { warn = true; lines.push(`nothing for ${none.join(', ')}: there a first visit prepares nothing`); }
  if (list.bad) { warn = true; lines.push(`${list.bad} line(s) are no records and were left out`); }
  return { lines, warn };
}

function main(argv) {
  const opt = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 ? argv.splice(i, 2)[1] : dflt; };
  const wgsl = opt('--wgsl', join(HERE, 'wgsl', 'out')), out = opt('--out', LIST);
  const [what, where] = argv;
  if (what === 'write') {
    const dir = where ?? join(ROOT, 'wasm-build', 'harness-out', 'gpu-pipelines');
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.txt')).sort() : [];
    if (!files.length) { console.error(`pipeline-list: nothing recorded in ${dir} (run s2096)`); return 1; }
    const list = mergeRecorded(files.map((f) => readFileSync(join(dir, f), 'utf8')));
    if (![...list.variants.values()].some((r) => r.length)) { console.error(`pipeline-list: no record in ${files.join(', ')}`); return 1; }
    for (const name of existsSync(out) ? keepParts(list, parseList(readFileSync(out, 'utf8'))) : [])
      console.log(`pipeline-list: ${name}: not recorded this time, kept as it was`);
    const text = formatList(list, ['The WebGPU pipelines a browser without a list of its own prepares (finding 830, docs/WEBGPU.md).',
      'Written by wasm-build/webgpu/pipeline-list.mjs from a run of s2096. Do not edit.']);
    writeFileSync(out, text);
    const r = report(list, wgsl);
    for (const l of r.lines) console.log(`pipeline-list: ${r.warn ? 'WARN ' : ''}${l}`);
    console.log(`pipeline-list: ${text.length} bytes -> ${relative(process.cwd(), out)}`);
    return 0;
  }
  if (what === 'check') {
    const file = where ?? LIST;
    if (!existsSync(file)) { console.log(`pipeline-list: WARN no ${relative(process.cwd(), file)}: a first visit prepares nothing`); return 0; }
    const list = parseList(readFileSync(file, 'utf8'));
    if (!list.format) { console.error(`pipeline-list: ${file} is no pipeline list`); return 1; }
    const r = report(list, wgsl);
    for (const l of r.lines) console.log(`pipeline-list: ${r.warn ? 'WARN ' : ''}${l}`);
    return 0;
  }
  console.error('usage: pipeline-list.mjs write [recorded dir] [--wgsl dir] [--out file] | check [file] [--wgsl dir]');
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main(process.argv.slice(2)));
