// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-645: merge the slice JSONs of one quest-matrix mode into one report (library helpers in
// _qmrun.mjs mergeMatrices; ci/jenkins/run-quest-matrix.sh calls this). Not a scenario (leading
// underscore).
//
//   node wasm-build/mp-scenarios/_qmmerge.mjs --mode solo|pair --dir <out dir> [--presets "main guilds ..."] [--out <file>]
//
// Reads <dir>/qm-<mode>-<preset>.json for each preset (default: every one, in PRESETS order),
// writes the merged matrix to --out (default <dir>/qm-<mode>-merged.json) and prints its
// mergedLine. A slice with no JSON is listed as missing, never silently left out.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mergeMatrices, mergedLine, PRESET_NAMES } from './_qmrun.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i === -1 ? d : args[i + 1]; };
const mode = opt('--mode');
const dir = opt('--dir');
if (!['solo', 'pair'].includes(mode) || !dir) {
  console.error('usage: _qmmerge.mjs --mode solo|pair --dir <out dir> [--presets "a b"] [--out <file>]');
  process.exit(2);
}
const presets = String(opt('--presets', PRESET_NAMES.join(' '))).split(/[\s,]+/).filter(Boolean);
const out = opt('--out', join(dir, `qm-${mode}-merged.json`));
const parts = presets.map((preset) => {
  const file = join(dir, `qm-${mode}-${preset}.json`);
  let json = null;
  if (existsSync(file)) {
    try { json = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { console.error(`(${file}: ${e.message}; counted as missing)`); }
  }
  return { preset, file, json };
});
const m = mergeMatrices(mode, parts);
writeFileSync(out, JSON.stringify({ generated: new Date().toISOString(), presets, ...m }, null, 1) + '\n');
console.log(mergedLine(m));
for (const [p, s] of Object.entries(m.slices)) {
  console.log(`  ${p.padEnd(10)} ${s.missing ? 'MISSING' : `${s.plans} plans ${JSON.stringify(s.totals)}${s.totalsB ? ` B ${JSON.stringify(s.totalsB)}` : ''}; leaks ${s.leaks}`}`);
}
for (const d of m.duplicates) console.log(`  DUPLICATE ${d}`);
for (const l of m.leaks) console.log(`  LEAK ${l}`);
console.log(`merged matrix written to ${out}`);
