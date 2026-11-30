// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The WebGPU acceptance scenarios s1010-s1013 without a browser (wasm-build/webgpu-accept.mjs):
// the plans, the verdicts, the log patterns pinned to the lines the C++ really prints, and that
// each scenario wires them. Skips when wasm-build/ is absent (the server image).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const WB = join(ROOT, 'wasm-build');
const LIB = join(WB, 'webgpu-accept.mjs');
const opts = existsSync(LIB) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = async (): Promise<Any> => import(LIB);

/** A printf format string from the C++ turned into the line it prints (%d/%u/%llu -> numbers, %s -> word). */
function printed(fmt: string, nums: number[], words: string[] = []): string {
  let i = 0, j = 0;
  return fmt.replace(/%(?:ll)?[du]|%s/g, (m) => (m === '%s' ? String(words[j++]) : String(nums[i++]))).replace(/\\n$/, '');
}
/** The first printf / logOnce string literal in `file` that contains `needle`. */
function cString(file: string, needle: string): string {
  const src = read(file);
  for (const m of src.matchAll(/"((?:[^"\\]|\\.)*)"/g)) if (m[1]!.includes(needle)) return m[1]!;
  throw new Error(`no string containing ${needle} in ${file}`);
}

test('OT3-252: s1010 toggles every shipped technique live at fixed views and boots MSAA with post', opts, async () => {
  const { POST_PLAN, CHAINS, TECHNIQUES, VIEWS, viewOf } = await lib();
  // The shipped techniques are the files in the VFS.
  for (const t of TECHNIQUES) assert.ok(existsSync(join(ROOT, 'fsroot', 'resources', 'vfs', 'shaders', `${t}.omwfx`)), `${t}.omwfx is shipped`);
  const drawn = new Set(Object.values(CHAINS).flat());
  for (const t of TECHNIQUES.filter((x: string) => x !== 'internal_distortion')) assert.ok(drawn.has(t), `${t} is drawn by some chain`);
  assert.deepEqual(CHAINS.none, [], 'internal_distortion alone is the empty user chain (it is internal, never in getChain)');
  for (const name of POST_PLAN.views) {
    const v = viewOf(name);
    for (const k of ['x', 'y', 'z', 'yaw', 'pitch']) assert.ok(Number.isFinite(v[k]), `${name}.${k} is an absolute number`);
  }
  assert.throws(() => viewOf('nowhere'), /no view "nowhere"/);
  assert.ok(Object.keys(VIEWS).length >= 2);
  const steps = POST_PLAN.live.steps;
  assert.equal(steps[0].chain, POST_PLAN.live.start, 'the live boot starts on the chain the page boots with');
  assert.equal(steps.at(-1).same, steps[0].shot, 'the last toggle goes back to the first picture');
  assert.equal(steps.at(-1).chain, steps[0].chain);
  for (const s of steps) assert.ok(CHAINS[s.chain], `${s.shot}: chain ${s.chain} exists`);
  for (let i = 1; i < steps.length; i++) assert.notEqual(steps[i].chain, steps[i - 1].chain, `step ${steps[i].shot} changes the chain`);
  assert.equal(new Set(steps.map((s: Any) => s.shot)).size, steps.length, 'shot names are unique');
  // The msaa boot: the URL writes aa=4 and the chain bloom (play/index.html's switches).
  const q = POST_PLAN.msaa.query;
  assert.equal(/[?&]aa=(\d+)/.exec(q)?.[1], '4');
  assert.deepEqual(decodeURIComponent(/[?&]ppchain=([^&]*)/.exec(q)![1]!).split(','), CHAINS[POST_PLAN.msaa.start]);
  assert.equal(POST_PLAN.msaa.samples, 4);
  const page = read('play/index.html');
  assert.ok(page.includes("(/[?&]aa=(\\d+)/.test(location.search) ? 'antialiasing = ' + RegExp.$1 + '\\n' : '')"), 'the page writes ?aa= as [Video] antialiasing');
  assert.ok(page.includes("return m ? decodeURIComponent(m[1]) : 'adjustments';"), "the page's default chain is adjustments (the live boot's start)");
});

test('OT3-252: chainCommands takes any chain to any other with the HUD\'s two calls', opts, async () => {
  const { chainCommands, chainIs, chainOfMirror } = await lib();
  assert.deepEqual(chainCommands(['adjustments'], ['adjustments']), []);
  assert.deepEqual(chainCommands(['adjustments'], ['bloomlinear', 'adjustments']), ['pp:on:bloomlinear:0', 'pp:on:adjustments:1']);
  assert.deepEqual(chainCommands(['bloomlinear', 'adjustments'], ['debug']), ['pp:off:bloomlinear', 'pp:off:adjustments', 'pp:on:debug:0']);
  assert.deepEqual(chainCommands(['debug'], []), ['pp:off:debug']);
  assert.deepEqual(chainCommands([], ['adjustments']), ['pp:on:adjustments:0']);
  assert.throws(() => chainCommands([], ['internal_distortion']), /not a user technique/);
  assert.throws(() => chainCommands([], ['nosuch']), /not a user technique/);
  // Applied to a model of enableTechnique (re-insert at pos) / disableTechnique, every pair lands.
  const apply = (from: string[], cmds: string[]) => {
    const c = [...from];
    for (const cmd of cmds) {
      const [, op, name, pos] = /^pp:(on|off):(\w+):?(\d*)$/.exec(cmd)!;
      const i = c.indexOf(name!); if (i >= 0) c.splice(i, 1);
      if (op === 'on') c.splice(Math.min(Number(pos), c.length), 0, name!);
    }
    return c;
  };
  const chains = [[], ['adjustments'], ['bloomlinear', 'adjustments'], ['adjustments', 'bloomlinear'], ['debug'], ['debug', 'adjustments']];
  for (const a of chains) for (const b of chains) assert.deepEqual(apply(a, chainCommands(a, b)), b, `${a} -> ${b}`);
  assert.deepEqual(chainOfMirror('Bloomlinear, adjustments'), ['bloomlinear', 'adjustments']);
  assert.deepEqual(chainOfMirror(''), []);
  assert.deepEqual(chainOfMirror(undefined), []);
  assert.ok(chainIs('bloomlinear,adjustments', ['bloomlinear', 'adjustments']));
  assert.ok(!chainIs('adjustments,bloomlinear', ['bloomlinear', 'adjustments']), 'order matters');
  assert.ok(chainIs('', []));
});

test('OT3-252: a toggle must change the picture, and going back must give the first picture', opts, async () => {
  const { toggleChanged, toggleSame } = await lib();
  assert.equal(toggleChanged({ ssim: 1, diffShare: 0 }).changed, false);
  assert.match(toggleChanged({ ssim: 0.999, diffShare: 0.0001 }).reason, /did not change/);
  assert.equal(toggleChanged({ ssim: 0.4, diffShare: 0.6 }).changed, true, 'the depth view against the lit scene');
  assert.equal(toggleChanged({ ssim: 0.99, diffShare: 0.01 }).changed, true, 'bloom: a halo over a share of the frame');
  assert.equal(toggleChanged(null).changed, false);
  assert.equal(toggleSame({ ssim: 0.995, diffShare: 0.001 }).same, true);
  assert.equal(toggleSame({ ssim: 0.9, diffShare: 0.05 }).same, false);
  assert.equal(toggleSame({ error: 'missing' }).same, false);
});

test('OT3-252: the WebGPU post lines are the ones wg_post.cpp and the bridge print', opts, async () => {
  const { POST_TARGETS_RE, POST_NO_MODULE_RE, POST_SCENE_RE, postTargets, postProblems } = await lib();
  const fmt = cString('wasm-build/webgpu/wg_post.cpp', '[gpu] post targets');
  const one = printed(fmt, [1280, 720, 1, 0, 0]);
  const four = printed(fmt, [1280, 720, 4, 0, 1]);
  assert.match(one, POST_TARGETS_RE);
  const scene = cString('wasm-build/webgpu/osg/osg_wgpu_bridge.cpp', 'the scene renders into the post targets');
  const miss = cString('wasm-build/webgpu/osg/osg_wgpu_bridge.cpp', 'an omwfx pass has no WGSL module');
  assert.match(scene, POST_SCENE_RE);
  assert.match(miss, POST_NO_MODULE_RE);
  assert.deepEqual(postTargets([one, 'x', four]), { w: 1280, h: 720, samples: 4, normals: 0, depthResolve: 1 }, 'the newest line wins');
  assert.equal(postTargets(['nothing']), null);
  assert.deepEqual(postProblems([scene, one], { samples: 1 }), []);
  assert.deepEqual(postProblems([scene, four], { samples: 4 }), []);
  assert.match(postProblems([scene, one], { samples: 4 }).join(), /samples=1, wanted samples=4/);
  assert.match(postProblems([one]).join(), /never recorded/);
  assert.match(postProblems([scene]).join(), /no "\[gpu\] post targets" line/);
  assert.match(postProblems([scene, one, miss]).join(), /fell back to a copy/);
});

test('OT3-252: a pair passes within PAIR and with the two clients on one spot; the sheet escapes', opts, async () => {
  const { PAIR, pairVerdict, acceptSheet, shotFile } = await lib();
  assert.equal(pairVerdict({ ssim: 0.9, diffShare: 0.02 }).pass, true);
  assert.match(pairVerdict({ ssim: 0.7, diffShare: 0.02 }).reasons.join(), new RegExp(`ssim 0.7 < ${PAIR.minSsim}`));
  assert.match(pairVerdict({ ssim: 0.9, diffShare: 0.3 }).reasons.join(), /30% of pixels differ/);
  assert.match(pairVerdict({ ssim: 0.9, diffShare: 0.02 }, { poseApart: 200 }).reasons.join(), /200 u apart/);
  assert.match(pairVerdict({ error: 'a screenshot is missing' }).reasons.join(), /not compared/);
  assert.equal(shotFile('webgpu', 'live', 'bloom', 'inland'), 'webgpu-live-bloom-inland.png');
  const html = acceptSheet('t<', 'i&', [{ name: 'a"b', what: '<w>', webgl2: 'x.png', webgpu: 'y.png', diff: null, ssim: 0.9, diffShare: 0.01, pass: true, reasons: [] }]);
  assert.ok(html.includes('t&lt;') && html.includes('i&amp;') && html.includes('a&quot;b') && html.includes('&lt;w&gt;'));
  assert.ok(html.includes('<img src="x.png"') && html.includes('<img src="y.png"'));
});

test('OT3-252: s1010 is wired: skips off WebGPU, both renderers, the live chain through pp:, the post lines', opts, async () => {
  const s = read('wasm-build/mp-scenarios/s1010-webgpu-post.mjs');
  const run = read('wasm-build/mp-scenarios/_abrun.mjs');
  assert.ok(s.includes('const skip = acceptSkip(ctx);') && run.includes('if (!webgpuMode(process.env.SMOKE_GL))'), 'a webgl2-only container skips it');
  assert.ok(run.includes("export const RENDERERS = ['webgl2', 'webgpu'];") && run.includes('{ ...BOOT, ...(startCell ? { startCell } : {}), renderer, chromeArgs }'), 'one client per renderer, launchClient opts.renderer');
  assert.ok(run.includes("assert.equal(c.renderer?.chosen, renderer"), 'a client on the other renderer fails');
  assert.ok(run.includes("await c.cmd('pp:chain');") && run.includes('const commands = chainCommands(from, want);'), 'the chain is toggled through pp: and read back');
  assert.ok(s.includes('postProblems(lines, { samples: boot.samples ?? 1 })') && s.includes('out.problems.push(...faultLines(c));'), 'the WebGPU post lines and faults are judged');
  assert.ok(s.includes('toggleChanged(cmp)') && s.includes('toggleSame(back)'), 'the toggles are judged per renderer');
  assert.ok(s.includes('ENGINE_TAG=morrowind:webgpu-<tag>') && s.includes('HARNESS_RENDERER=webgpu') && s.includes('SCENARIOS="s1010"'), 'the run command is in the header');
  const doc = read('docs/WEBGPU.md');
  assert.ok(doc.includes('s1010-webgpu-post'), 'docs/WEBGPU.md lists s1010');
});
