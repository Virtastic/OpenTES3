// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2073: THE FAST QUEST MATRIX. The plans of s710 (every quest, rank-up and readmission of
// Morrowind, Tribunal and Bloodmoon), played with s710's own steps through the same real clicks, by
// several characters at once in one world:
//   - a character plays about ten plans that cannot feel each other (server/tools/quest-foot.mjs
//     judges every pair from the game data) instead of one; a plan that blocks for a character that
//     has played others is played again by a new one, and only that verdict counts
//   - six browsers are in the world at once (three pairs with QUEST_MODE=pair), and no two of them
//     need the same shared victim at the same time
//   - what never ran and what changed most since 2026-12-04 comes first (docs/quest-audit); a pair
//     begins with what only two can break (_qmfast.mjs PAIR_BLOCKS)
//   - every plan writes its own file as it ends, so a run stops at its time and the next goes on
// QUEST_MODE=party: two friends in one party, who go to every step together (never run in a browser yet).
// In pair mode (two strangers, NOT a party: no invitation is sent, so party credit is not played here)
// the second character plays every step after the first, as in s710, and each leads
// one plan while it follows the other's. Checked on every step: the other's journal for that quest
// does not move, the same step moves both purses alike, and no quest of another character arrives.
//
// A MEASUREMENT, like s710: it SKIPs unless QUEST_MATRIX=1. It fails when nothing could be played
// or when one character moved another's state; the defects are in the report.
//   ci/jenkins/run-quest-matrix.sh --fast [--minutes 110] [--modes "solo pair"]    (the way to run it)
//   QUEST_MATRIX=1 QUEST_MODE=solo|pair|party [QUEST_PRESET=] [QUEST_FILTER=] [QUEST_KINDS=] SCENARIOS=s2073
//     [S2073_DIR=quest-matrix/fast-<head>] results, plans.json, foot.json, report-<mode>.md|.json
//     [S2073_MINUTES=110] stop taking new work then    [S2073_SEATS=6] browsers in the world
//     [S2073_SIZE=10] plans to a character             [S2073_TIERS=1,2] only these tiers (_qmfast.mjs priorityOf)
//     [S2073_PARAMS='&tier=low'] the page's picture settings (on WebGL2 also &noshadow=1): not a graphics test
//     [S2073_HEAD=<sha>] written into the results      [S2073_PRESETS="main guilds"] several slices at once
//     [S2073_CLIENT_GB=2.5 (WebGPU), 1.5] memory another browser needs   [S2073_MIN_FPS=8] fewer browsers under it
//     [S2073_SOFTWARE=1] allow a software renderer (else the run stops before the first plan)
//     [S2073_FREE_GB=8] memory to leave alone          [S2073_MODEL=<dir>] questmodel's results, to
//                                                      tell a defect from a fault of the plan
// First played in browsers 2026-12-22 (WebGL2).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { RENDERER_EXPR, rendererVerdict, requiredVendor, webgpuMode } from '../gpu-modes.mjs';
import { lowGfx, offBake } from './_bakeswitch.mjs';
import { BOOT, RETAIL, ROOT, partyUp } from './_phase.mjs';
import { runCrew } from './_qmcrew.mjs';
import { partyOrder } from './_qmorder.mjs';
import { classOf, estimateFast, pack, pairBlock, parseAudit, priorityOf, readResults, report } from './_qmfast.mjs';
import { NAMED_FILTERS, expandPresets, presetFilter, questFilter } from './_qmrun.mjs';
import { PACE, loadPlans, serverRules as rules } from './s710-quest-matrix.mjs';

export const managedPeer = true;
export const serverRules = rules;
export const bootTimeoutMs = 420_000;
export const windowSize = '480,270';
const MINUTES = Number(process.env.S2073_MINUTES ?? 110);
export const timeoutMs = (MINUTES + 40) * 60_000; // the plans under way, the last starts, the report
const ON = /^(1|true|on|yes)$/i.test(process.env.QUEST_MATRIX ?? '');
const MODE = ['pair', 'party'].includes(process.env.QUEST_MODE) ? process.env.QUEST_MODE : 'solo';

/** The plans a run of these settings plays, with their tier (the driver's estimate uses it too). */
export function choose(plans, env, audit) {
  const kinds = new Set((env.QUEST_KINDS ?? 'quest,rank,readmit').split(',').map((s) => s.trim()));
  const some = String(env.S2073_PRESETS ?? '').trim() ? expandPresets(env.S2073_PRESETS).map((n) => presetFilter({ QUEST_PRESET: n })) : null;
  const preset = some ? (p) => some.some((t) => !t || t(p)) : presetFilter(env), filter = questFilter(env), limit = Number(env.QUEST_LIMIT ?? 0) || Infinity;
  const tiers = String(env.S2073_TIERS ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
  const ran = new RegExp(NAMED_FILTERS.phase1, 'i'); // the one selection every kept matrix run played
  const tier = new Map(plans.map((p) => [p.id, priorityOf(p, audit, ran.test(p.id)).tier]));
  const mine = plans.filter((p) => kinds.has(p.kind) && (!preset || preset(p)) && (!filter || filter.test(p.id)) && (!tiers.length || tiers.includes(tier.get(p.id)))).slice(0, limit);
  return { plans: mine, tierOf: (p) => tier.get(p.id) };
}
/** The order a mode plays its plans in. A pair begins with what only two can break (pairBlock), and plain talk (6, 7)
 *  fills up the bundles before it; a party plays by worth (_qmorder.mjs), plain talk last and in no earlier bundle; what `solo` (readResults of the same folder) says stopped alone comes last. */
export function orderFor(mode, foot, tierOf, solo = new Map()) {
  if (mode === 'solo') return { orderOf: tierOf, fill: [] };
  const stopped = (p) => ['defect', 'plan'].includes(classOf(p, solo.get(p.id)?.attempts).cls);
  if (mode === 'party') return { orderOf: (p) => partyOrder(p, foot, stopped(p)), fill: [] };
  return { orderOf: (p) => pairBlock(p, foot, stopped(p)), fill: [6, 7] };
}
/** 'on' or 'off': what the server of this run is started with (mp-harness.mjs reads the same variable). */
export const classesOf = (env) => (/^(1|true|on|yes)$/i.test(env.HARNESS_SCRIPT_CLASSES ?? '') ? 'on' : 'off');
export const auditOf = (root) => {
  const d = join(root, 'docs', 'quest-audit');
  return parseAudit(fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith('.md')).map((f) => fs.readFileSync(join(d, f), 'utf8')) : []);
};
/** questmodel's rows by plan id ({} when it has not run). */
export function modelRows(dir, mode) {
  const rows = new Map();
  if (dir) for (const [id, r] of readResults(dir, mode, { ...fs, join })) if (r.attempts.length) rows.set(id, r.attempts.at(-1).row);
  return rows;
}

export default async function run(ctx) {
  if (!ON) { ctx.log('SKIP: a measurement run (set QUEST_MATRIX=1; QUESTBOT.md "The fast matrix")'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const env = process.env;
  const inTree = (p) => (isAbsolute(p) ? p : join(ROOT, p));
  const dir = inTree(env.S2073_DIR ?? join('quest-matrix', `fast-${ctx.runId}`));
  fs.mkdirSync(dir, { recursive: true });
  // The plans and who clashes with whom, once per result folder: a run that goes on plays the same.
  const plansFile = join(dir, 'plans.json'), footFile = join(dir, 'foot.json');
  if (!fs.existsSync(plansFile)) fs.writeFileSync(plansFile, JSON.stringify(loadPlans(ctx)) + '\n');
  if (!fs.existsSync(footFile)) execFileSync(process.execPath, [join(ROOT, 'server', 'tools', 'quest-foot.mjs'), '--plans', plansFile, '--out', footFile, '--data-dir', join(ROOT, 'play', 'mwdata')], { stdio: 'inherit' });
  const { plans: all, cells } = JSON.parse(fs.readFileSync(plansFile, 'utf8'));
  const foot = JSON.parse(fs.readFileSync(footFile, 'utf8'));
  const { plans, tierOf } = choose(all, env, auditOf(ROOT));
  const seats = Number(env.S2073_SEATS ?? 6), size = Number(env.S2073_SIZE ?? 10);
  const { orderOf, fill } = orderFor(MODE, foot, tierOf, MODE !== 'solo' ? readResults(dir, 'solo', { ...fs, join }) : undefined);
  const est = estimateFast(pack(plans.filter((p) => p.steps.length), foot, { size, tierOf: orderOf, fill }), { seats, pair: MODE !== 'solo' });
  ctx.log(`${plans.length} plans (${MODE}): about ${est.hours.toFixed(1)} h from nothing with ${seats} browsers, ${est.boots} browser starts`);
  Object.assign(PACE, { states: true, seam: 100, global: 500, poll: 150 });
  // The renderer players have, on the box's GPU: 772 plans on a software one would take days and prove
  // nothing. What is wrong for all of them stops the run and is told to run-quest-matrix.sh.
  const gpu = webgpuMode(env.SMOKE_GL), stopFile = join(dir, 'STOPPED');
  const halt = (why) => { fs.writeFileSync(stopFile, why + '\n'); throw new Error(`the run stops: ${why}`); };
  if (!/^(1|true|on)$/i.test(env.S2073_SOFTWARE ?? '') && (!env.SMOKE_GL || /swiftshader/i.test(env.SMOKE_GL))) halt(`software GL (SMOKE_GL=${env.SMOKE_GL || 'unset'}): no GPU for the browsers (HARNESS_GPU; S2073_SOFTWARE=1 to play all the same)`);
  const check = async (c) => {
    let d = null;
    try { d = JSON.parse(String(await c.eval(RENDERER_EXPR)) || 'null'); } catch { return null; }
    return d ? rendererVerdict(gpu, d, { vendor: requiredVendor(env) }) : null;
  };
  const params = env.S2073_PARAMS ?? lowGfx(env), lacks = gpu ? offBake(params) : [];
  if (lacks.length) halt(`the page setting ${lacks.join(' ')} asks WebGPU for shaders the bake does not hold: every browser would end on WebGL2 (S2073_PARAMS)`);
  const launch = async (label) => {
    const c = await ctx.launchClient(label, params, { ...BOOT, stallLookMs: 12_000 });
    // The page's word on its renderer goes to its own log only; in the console it outlives the reload.
    await c.eval('(() => { const f = window.__omwShipLog; window.__omwShipLog = function (t, k) { if (String(t).indexOf("[renderer]") === 0) console.log(t); return f && f(t, k); }; return 1; })()');
    await c.waitFor('window.omw.state.journalSynced === "true"', 60_000, `${c.name}: journal synced`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: the peer holds the start cell`);
    return c;
  };
  const got = await runCrew(ctx, { plans, cells, foot, mode: MODE, seats, size, minutes: MINUTES, dir, launch, tierOf, orderOf, fill, classes: classesOf(env), together: ([a, b]) => partyUp(ctx, a, [[b, b.name.replace(`-${ctx.runId}`, '')]]), head: env.S2073_HEAD ?? '', freeGB: Number(env.S2073_FREE_GB ?? 8), clientGB: Number(env.S2073_CLIENT_GB ?? (gpu ? 2.5 : 1.5)), minFps: Number(env.S2073_MIN_FPS ?? 8), check });
  const rep = report(plans, readResults(dir, MODE, { ...fs, join }), { mode: MODE, models: modelRows(env.S2073_MODEL ? inTree(env.S2073_MODEL) : null, MODE) });
  fs.writeFileSync(join(dir, `report-${MODE}.md`), rep.text);
  fs.writeFileSync(join(dir, `report-${MODE}.json`), JSON.stringify({ mode: MODE, totals: rep.totals, leaks: rep.leaks, rows: rep.rows.map(({ attempts, ...r }) => ({ ...r, tries: attempts.length })) }, null, 1) + '\n');
  ctx.log(`MATRIX TOTALS ${JSON.stringify(rep.totals)}; leaks ${rep.leaks.length}; shader gap: ${rep.gaps.length} plans; drawn without a map: ${rep.maps.length}; ${got.played} attempts in ${Math.round(got.seconds / 60)} min; ${join(dir, `report-${MODE}.md`)}`);
  for (const g of rep.gaps) for (const l of g.lines) ctx.log(`SHADER GAP ${g.id}: ${l}`);
  for (const l of rep.webgpu) ctx.log(`LEFT WEBGPU ${l}`);
  if (got.halt) halt(got.halt);
  for (const l of got.leaks) ctx.log(`LEAK ${l}`);
  for (const f of got.failed) ctx.log(`RUNNER ${f}`);
  assert.ok(got.played > 0 || !plans.some((p) => p.steps.length) || rep.totals.open === 0, `nothing could be played: ${got.failed.join('; ') || 'no browser came up'}`);
  assert.equal(got.leaks.length, 0, `one character moved another's state:\n${got.leaks.slice(0, 20).join('\n')}`);
  ctx.log(`PASS: ${got.played} attempts, ${JSON.stringify(rep.totals)}`);
}
