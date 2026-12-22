// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2009 (OT3-1065): THE OUTDOOR LOOKS, BEFORE AND AFTER, for the maintainer to choose from. A measurement,
// not a gate: it SKIPS unless MEASURE_ON=1. Retail, the managed sim peer, one client at a time.
//
// The plan is wasm-build/outdoor-looks.mjs (exact places, views, hours, weathers), pinned by
// server/test/outdoorplan.test.ts. The first three looks are off by default until the maintainer says yes:
//   seastate (?seastate=)    the sea follows the wind
//   grasstint (?grasstint=)  grass as dark as its ground (with ?grass=1)
// then what ships on: shore, stars, distland, ownstage (and what the plan lists after them). A look is two boots,
// ?look=0 and ?look=1, over the same scenes: the clock frozen and rested to the scene's hour, the weather
// forced, first person, the view distance pinned at the tier's ceiling, each pose read back.
//
// FAILS when a switch did not reach the engine (its settings.cfg line), a pose was not reached, a frame is
// no rendered scene, the console has a shader error or a WebGPU fault, or an hour or a weather did not take.
// NOT judged: which picture is better. Out, in wasm-build/harness-out/outdoor-looks/: index.html (the page to
// show), <look>-<tier>-<scene>-<before|after>.png, -diff.png, index.json (frame p50/p95, engine ms, draws).
//
//   MEASURE_ON=1 HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS="s2009" ENGINE_TAG=... PEER_TAG=... \
//     bash ci/jenkins/run-harness.sh
//   OUTDOOR_LOOKS=seastate,grasstint   only these; OUTDOOR_TIERS=high,mid,low (default high)
//   OUTDOOR_RENDERER=webgl2            the same pairs on WebGL2 (HARNESS_RENDERER=webgl2)
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measuring, num } from './_measure.mjs';
import { RETAIL } from './_phase.mjs';
import { atPose, bootClient, comparePngs, errMsg, faultLines, poseHolds, sameWorld, shoot, WEATHER_S } from './_abrun.mjs';
import { snapToSpot } from './_fixedpose.mjs';
import { SERVER_RULES, SHADER_ERROR_RE, WEATHER, shaderErrors } from '../look-ab.mjs';
import { frameSummary } from '../renderer-ab.mjs';
import { LOOKS, SPAWN, outdoorMinutes, outdoorPlan, outdoorSheet, shotName } from '../outdoor-looks.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 'outdoor-looks');
const list = (name) => (process.env[name] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const RENDERER = process.env.OUTDOOR_RENDERER === 'webgl2' ? 'webgl2' : 'webgpu';
const SAMPLE_S = num('MEASURE_SAMPLE_S', 5);
let PLAN = [], PLAN_ERROR = null;
try { PLAN = outdoorPlan({ looks: list('OUTDOOR_LOOKS'), tiers: list('OUTDOOR_TIERS').length ? list('OUTDOOR_TIERS') : ['high'] }); } catch (e) { PLAN_ERROR = String(e?.message ?? e); }

export const windowSize = process.env.MEASURE_WINDOW || '1920,1080';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = outdoorMinutes(PLAN) * 60_000;
export const serverRules = SERVER_RULES;

const READ_CFG = "(function(){try{var fs=(typeof FS!=='undefined')?FS:(window.Module&&Module.FS);return fs?fs.readFile('/settings.cfg',{encoding:'utf8'}):''}catch(e){return ''}})()";
const sampleFrames = (ms) => `new Promise(function(r){var d=[],last=null,end=performance.now()+${ms};`
  + 'function f(t){if(last!==null)d.push(+(t-last).toFixed(3));last=t;if(t<end)requestAnimationFrame(f);else r(JSON.stringify(d));}requestAnimationFrame(f);})';

async function cost(c) {
  const f = frameSummary(JSON.parse(await c.evalAsync(sampleFrames(SAMPLE_S * 1000))));
  const perf = JSON.parse(String(await c.eval(RENDERER === 'webgpu' ? 'JSON.stringify(globalThis.__omwWgpuPerf||null)' : 'JSON.stringify(window.__omwGlPerf||null)').catch(() => 'null')) || 'null');
  return { p50: f.p50, p95: f.p95, engineMs: Number(await c.eval('window.__frameMs||0').catch(() => 0)) || null, draws: Math.round(perf?.draws ?? 0) || null, perf };
}

async function shootBoot(ctx, b, n) {
  const out = { ...b, groups: undefined, problems: [], shots: {} };
  let c = null;
  try {
    c = await bootClient(ctx, RENDERER, `outdoor${String(n).padStart(2, '0')}`, b.query, { chromeArgs: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] });
    const cfg = String(await c.eval(READ_CFG).catch(() => ''));
    if (cfg.split('\n').includes(b.line) !== b.wants) out.problems.push(`the switch did not reach the engine: settings.cfg ${b.wants ? 'lacks' : 'has'} "${b.line}"`);
    for (const g of b.groups) {
      await snapToSpot(ctx, c, SPAWN); // Fargoth, whose script line sets the weather, stands here
      out.problems.push(...await sameWorld(ctx, c, { hour: g.hour, regions: [...new Set(g.scenes.map((s) => s.region))], weather: WEATHER[g.weather] }));
      let region = await c.eval('window.omw.state.region||""');
      for (const s of g.scenes) {
        try {
          await snapToSpot(ctx, c, s);
          const now = await c.eval('window.omw.state.region||""');
          if (now !== region) await ctx.sleep(WEATHER_S * 1000); // the sky of another region takes over slowly
          region = now;
          const at = await atPose(ctx, c, s);
          const files = [];
          let scene = null;
          for (let i = 0; i < (s.frames ?? 1); i++) {
            if (i) await ctx.sleep(700);
            files.push(shotName(b, s, i));
            const st = await shoot(c, join(OUT, files[i]), { maxDominant: s.sky ? 0.98 : 0.85 });
            scene ??= st;
          }
          const drift = await poseHolds(c, s);
          if (drift) out.problems.push(`${s.name}: ${drift}`);
          // a night sky is dark and of few colours by itself: there the frame only must not be empty
          if (!(s.sky ? scene.colours > 60 : scene.scene)) out.problems.push(`${s.name}: not a rendered scene (${scene.colours} colours, ${Math.round(scene.dominant * 100)}% one colour)`);
          out.shots[s.name] = { files, file: files[0], pose: at.pose, settled: at.settled, scene, ...await cost(c) };
          const o = out.shots[s.name];
          ctx.log(`  ${b.look} ${b.side} ${b.tier} ${s.name}: ${o.p50} ms p50, ${o.p95} p95, engine ${o.engineMs} ms, draws ${o.draws ?? '?'}${at.settled ? '' : ` NOT SETTLED ${at.reason}`} -> ${files.join(', ')}`);
        } catch (e) {
          out.problems.push(`${s.name}: ${errMsg(e)}`);
          ctx.log(`  ${b.look} ${b.side} ${s.name}: FAILED ${errMsg(e)}`);
        }
      }
    }
    out.problems.push(...shaderErrors(c.logMatches(SHADER_ERROR_RE)).slice(0, 5).map((l) => `shader: ${l.slice(0, 200)}`));
    if (RENDERER === 'webgpu') out.problems.push(...faultLines(c));
    out.memory = JSON.parse(String(await c.eval('JSON.stringify(window.__omwMem||null)').catch(() => 'null')) || 'null');
  } catch (e) {
    out.problems.push(`ERROR ${errMsg(e)}`);
  } finally {
    await c?.close?.();
  }
  for (const p of out.problems) ctx.log(`  ${b.look} ${b.side} ${b.tier}: PROBLEM ${p}`);
  return out;
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1)'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  assert.equal(PLAN_ERROR, null, `the plan: ${PLAN_ERROR}`);
  mkdirSync(OUT, { recursive: true });
  ctx.log(`${PLAN.length} boots on ${RENDERER}: ${PLAN.map((b) => `${b.look}/${b.tier}/${b.side}`).join(', ')}; at most ${outdoorMinutes(PLAN)} min`);
  const boots = [];
  const report = () => {
    const rows = [];
    for (const b of boots.filter((x) => x.side === 'after')) {
      const a = boots.find((x) => x.look === b.look && x.tier === b.tier && x.side === 'before');
      for (const s of LOOKS[b.look].scenes) {
        const before = a?.shots[s.name] ?? null, after = b.shots[s.name] ?? null, diff = shotName(b, s).replace(/-after\.png$/, '-diff.png');
        const cmp = before && after ? comparePngs(join(OUT, before.file), join(OUT, after.file), join(OUT, diff)) : { error: 'a picture is missing' };
        rows.push({ look: b.look, ticket: LOOKS[b.look].ticket, decides: LOOKS[b.look].decides ?? false, lookWhat: LOOKS[b.look].what, scene: s.name, what: s.what, tier: b.tier, hour: s.hour, weather: s.weather,
          before, after, diff: existsSync(join(OUT, diff)) ? diff : null, ssim: cmp.ssim ?? null, diffShare: cmp.diffShare ?? null, problem: cmp.error ?? null });
      }
    }
    writeFileSync(join(OUT, 'index.json'), JSON.stringify({ renderer: RENDERER, window: windowSize, rows, boots }, null, 1) + '\n');
    writeFileSync(join(OUT, 'index.html'), outdoorSheet(rows, RENDERER));
    return rows;
  };
  let rows = [];
  for (const [i, b] of PLAN.entries()) {
    boots.push(await shootBoot(ctx, b, i + 1));
    if (b.side === 'after') rows = report(); // a run cut short keeps the pairs it has
  }
  for (const r of rows) ctx.log(`${r.look} ${r.tier} ${r.scene}: ${r.problem ?? `ssim ${r.ssim}, ${Math.round(r.diffShare * 1000) / 10}% differ; ${r.before.p50} -> ${r.after.p50} ms, draws ${r.before.draws ?? '?'} -> ${r.after.draws ?? '?'}`}`);
  const failures = boots.flatMap((b) => b.problems.map((p) => `${b.look} ${b.tier} ${b.side}: ${p}`));
  ctx.log(`the page to show: ${join(OUT, 'index.html')}`);
  assert.equal(failures.length, 0, failures.join('; ').slice(0, 2000));
}
