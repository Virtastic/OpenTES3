// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1030: how long a quest-matrix selection takes, before anyone starts it. Reads a plans file
// (server/tools/quest-plans.mjs --out-dir <dir>: <dir>/plans.json) and prints, per slice of the
// selection, the plans, the plans with a step, the steps and the solo and pair hours by the
// f8a771dc fit (_qmrun.mjs soloSeconds, PAIR_FACTOR), as a Markdown table. Not a scenario
// (leading underscore). ci/jenkins/run-quest-matrix.sh --estimate generates the plans and calls it.
//
//   node wasm-build/mp-scenarios/_qmestimate.mjs --plans <plans.json or its dir> [--presets "fullgame"] [--json]

import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { estimatePresets, estimateTable } from './_qmrun.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i === -1 ? d : args[i + 1]; };
let file = opt('--plans');
if (!file) {
  console.error('usage: _qmestimate.mjs --plans <plans.json or its dir> [--presets "fullgame"] [--json]');
  process.exit(2);
}
if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'plans.json');
const plans = JSON.parse(readFileSync(file, 'utf8')).plans ?? [];
let est;
try {
  est = estimatePresets(plans, String(opt('--presets', 'fullgame')).split(/[\s,]+/).filter(Boolean));
} catch (e) {
  console.error(`_qmestimate.mjs: ${e.message}`);
  process.exit(2);
}
if (args.includes('--json')) console.log(JSON.stringify(est, null, 1));
else console.log(estimateTable(est));
