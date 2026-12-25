// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The fast quest matrix from outside a scenario: what a result folder still lacks, how long the rest
// takes, and its report. ci/jenkins/run-quest-matrix.sh --fast calls it (not a scenario: leading
// underscore). QUEST_* and S2073_TIERS / _SEATS / _SIZE select the plans as in s2073 itself.
//
//   node wasm-build/mp-scenarios/_qmfastrun.mjs left|estimate|report --dir <results> --mode solo|pair [--minutes 110] [--model <dir>]
//     left      prints the number of plans still to play (0: the mode is done)
//     estimate  a Markdown table: per tier the plans, the browser starts, the hours and the slices
//     report    writes report-<mode>.md and prints the totals line
import * as fs from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PAIR_BLOCKS, estimateFast, leftOf, measuredPace, pack, readResults, report } from './_qmfast.mjs';
import { partyOrderName } from './_qmorder.mjs';
import { auditOf, choose, modelRows, orderFor } from './s2073-quest-matrix-fast.mjs';

const TIER = { 1: 'never played, and its code changed since 2026-12-04', 2: 'never played', 3: 'played before, its code changed', 4: 'played before', 5: 'another way through a quest: its other endings' };

const PAIR = Object.fromEntries(PAIR_BLOCKS);

/** The rows of the estimate for one mode, and their sum. */
export function estimateMode({ plans, foot, tierOf, results, solo, mode, seats, size, minutes }) {
  const open = leftOf(plans, results), pair = mode !== 'solo', pace = measuredPace(plans, results) ?? (pair && solo ? measuredPace(plans, solo) : null);
  const { orderOf, fill } = orderFor(mode, foot, tierOf, solo), bundles = pack(open, foot, { size, tierOf: orderOf, fill });
  const est = (bs) => estimateFast(bs, { seats, pair, ...(pace ? { s: pace.s } : {}) });
  const rows = [...new Set(bundles.map((b) => b.tier))].map((tier) => { const mine = bundles.filter((b) => b.tier === tier); return { tier, n: mine.reduce((a, b) => a + b.plans.length, 0), ...est(mine), by: est(bundles.filter((b) => b.tier <= tier)).hours }; });
  const all = open.length ? est(bundles) : { hours: 0, boots: 0 };
  return { rows, n: open.length, hours: all.hours, boots: all.boots, slices: Math.ceil(all.hours * 60 / minutes), pace };
}
export function estimateText(mode, e, seats) {
  const h = (x) => x.toFixed(1);
  return [`${mode}, ${seats} browsers, ${e.pace ? `at the pace of ${e.pace.plans} plans played here (${e.pace.ratio.toFixed(2)} of the assumed step times)` : 'step times assumed, nothing measured yet'}`, '',
    `| ${mode === 'solo' ? 'tier' : 'block, in the order of play'} | plans | browser starts | done after, h |`, '|---|---|---|---|',
    ...e.rows.map((r) => `| ${r.tier} ${mode === 'party' ? partyOrderName(r.tier) : (mode === 'solo' ? TIER : PAIR)[r.tier]} | ${r.n} | ${r.boots} | ${r.by.toFixed(2)} |`),
    `| all still to play | ${e.n} | ${e.boots} | ${h(e.hours)} (${e.slices} slices) |`, ''].join('\n');
}

function main(argv, env) {
  const what = argv[0], opt = (k, d) => { const i = argv.indexOf(k); return i === -1 ? d : argv[i + 1]; };
  const dir = opt('--dir'), mode = opt('--mode', 'solo'), minutes = Number(opt('--minutes', 110));
  if (!['left', 'estimate', 'report'].includes(what) || !dir || !['solo', 'pair', 'party'].includes(mode)) throw new Error('usage: _qmfastrun.mjs left|estimate|report --dir <results> --mode solo|pair|party');
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const { plans: all } = JSON.parse(fs.readFileSync(join(dir, 'plans.json'), 'utf8')), foot = JSON.parse(fs.readFileSync(join(dir, 'foot.json'), 'utf8'));
  const { plans, tierOf } = choose(all, env, auditOf(root)), results = readResults(dir, mode, { ...fs, join });
  if (what === 'left') return String(leftOf(plans, results).length);
  const seats = Number(env.S2073_SEATS ?? 6), size = Number(env.S2073_SIZE ?? 10);
  if (what === 'estimate') return estimateText(mode, estimateMode({ plans, foot, tierOf, results, solo: mode !== 'solo' ? readResults(dir, 'solo', { ...fs, join }) : undefined, mode, seats, size, minutes }), seats);
  const rep = report(plans, results, { mode, models: modelRows(opt('--model', null), mode) });
  fs.writeFileSync(join(dir, `report-${mode}.md`), rep.text);
  return `MATRIX ${mode} fast: ${JSON.stringify(rep.totals)}; leaks ${rep.leaks.length}; shader gap: ${rep.gaps.length} plans; drawn without a map: ${rep.maps.length}; ${join(dir, `report-${mode}.md`)}` + rep.gaps.map((g) => `\nSHADER GAP ${g.id}: ${g.lines.join(' | ')}`).join('') + rep.webgpu.map((l) => `\nLEFT WEBGPU ${l}`).join('');
}
// By its real path: a checkout reached through a link must not make this print nothing.
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  try { console.log(main(process.argv.slice(2), process.env)); } catch (e) { console.error(`_qmfastrun.mjs: ${e.message}`); process.exit(2); }
}
