// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The WebGPU acceptance scenarios s1010-s1013 without a browser (wasm-build/webgpu-accept.mjs):
// the plans, the verdicts, the log patterns pinned to the lines the C++ really prints, and that
// each scenario wires them. Skips when wasm-build/ is absent (the server image).

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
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
  const { POST_PLAN, DEPTH_PLAN, CHAINS, TECHNIQUES, VIEWS, viewOf } = await lib();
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
  // OT3-1115: the default chain ends in adjustments, with the god rays before it on high; the live boot
  // turns them off (?godrays=0) so it starts from adjustments alone.
  // Row 35 (2026-12-10): bloom (mid/high, HDR on) sits between them; the live boot turns it off too.
  assert.ok(page.includes("if (__godrays) chain.push('godrays');"), 'god rays in the default chain');
  assert.ok(page.includes("if (__bloom) chain.push('bloomlinear');\n                   chain.push('adjustments');"), "the page's default chain ends in bloom, then adjustments");
  // Whatever the page puts in its default chain is switched off by the live boot's query.
  const key: Record<string, string> = { bloomlinear: 'bloom' };
  const pushed = [...page.matchAll(/chain\.push\('(\w+)'\)/g)].map((m) => m[1]!).filter((n) => n !== 'adjustments');
  assert.ok(pushed.length >= 3, pushed.join());
  for (const n of pushed) assert.match(POST_PLAN.live.query, new RegExp(`[?&]${key[n] ?? n}=0(?:&|$)`), `${n} is in the default chain`);
  for (const q of [POST_PLAN.live.query, POST_PLAN.msaa.query, DEPTH_PLAN.query]) assert.match(q, /[?&]hdr=0(?:&|$)/);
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
  srcMatch(toggleChanged({ ssim: 0.999, diffShare: 0.0001 }).reason, /did not change/);
  assert.equal(toggleChanged({ ssim: 0.4, diffShare: 0.6 }).changed, true, 'the depth view against the lit scene');
  assert.equal(toggleChanged({ ssim: 0.99, diffShare: 0.01 }).changed, true, 'bloom: a halo over a share of the frame');
  assert.equal(toggleChanged(null).changed, false);
  assert.equal(toggleSame({ ssim: 0.995, diffShare: 0.001, lumShift: 0 }).same, true);
  assert.equal(toggleSame({ ssim: 0.9, diffShare: 0.05, lumShift: 0 }).same, false);
  assert.equal(toggleSame({ error: 'missing' }).same, false);
  assert.equal(toggleSame({ ssim: 0.995, diffShare: 0.001 }).same, false, 'no tone measured: not compared');
  // webgpu-b7c6786 at the horizon: back on adjustments after an NPC walked through and the clouds
  // drifted (ssim 0.9637 / 0.9591, 0.05 / 0.25 % differ, tone 0 / +2.435) is the first picture...
  assert.equal(toggleSame({ ssim: 0.9637, diffShare: 0.0005, lumShift: 0 }).same, true);
  assert.equal(toggleSame({ ssim: 0.9591, diffShare: 0.0025, lumShift: 2.435 }).same, true);
  // ...and adjustments still off (none against back: tone +11.9 to +14.1, ssim 0.906-0.933) is not.
  for (const [ssim, diffShare, lumShift] of [[0.9333, 0.0031, 13.772], [0.9063, 0.0054, 11.886], [0.9325, 0.0049, 14.1242], [0.9069, 0.0061, 11.9253]]) {
    const r = toggleSame({ ssim, diffShare, lumShift });
    assert.equal(r.same, false, `${ssim}/${lumShift}`);
    srcMatch(r.reason, /the tone \+1\d/);
  }
});

test('OT3-252: image-diff lumShift moves with the picture\'s tone and not with a local change', opts, async () => {
  const { compareImages } = await import(join(WB, 'image-diff.mjs'));
  const W = 64, H = 32;
  const img = (f: (x: number, y: number) => number) => {
    const data = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = f(x, y), o = (y * W + x) * 4; data[o] = data[o + 1] = data[o + 2] = v; data[o + 3] = 255; }
    return { width: W, height: H, data };
  };
  const base = img((x, y) => 40 + ((x * 3 + y * 5) % 120));
  assert.equal(compareImages(base, base).lumShift, 0);
  assert.ok(Math.abs(compareImages(base, img((x, y) => 52 + ((x * 3 + y * 5) % 120))).lumShift - 12) < 0.01, 'a gamma-like lift of the whole frame');
  assert.ok(Math.abs(compareImages(img((x, y) => 52 + ((x * 3 + y * 5) % 120)), base).lumShift + 12) < 0.01, 'signed');
  const npc = img((x, y) => (x > 50 && y < 12 ? 250 : 40 + ((x * 3 + y * 5) % 120)));
  assert.equal(compareImages(base, npc).lumShift, 0, 'a figure walking through a corner');
});

test('OT3-252/OT3-962: bloomlinear must light the sky band (median, not mean: clouds drift between shots)', opts, async () => {
  const { BLOOM, bandShift, bloomSkyLift, POST_PLAN, viewOf } = await lib();
  const W = 40, H = 20;
  const img = (f: (x: number, y: number) => number) => {
    const data = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = f(x, y), o = (y * W + x) * 4; data[o] = data[o + 1] = data[o + 2] = v; data[o + 3] = 255; }
    return { width: W, height: H, data };
  };
  const base = img((x, y) => (y < 8 ? 170 : 60));
  const lit = img((x, y) => (y < 8 ? 176 : 60)); // webgl2 on b7c6786: +6.65
  const cloud = img((x, y) => (y < 8 ? (x < 10 ? 120 : 170) : 60)); // a cloud passes, no bloom
  assert.equal(bandShift(base, lit, 0, 4), 6);
  assert.equal(bandShift(base, lit, 10, 20), 0);
  assert.ok(Number.isNaN(bandShift(base, img(() => 1), 0, 4)) === false);
  assert.ok(Number.isNaN(bandShift(base, { width: 1, height: 1, data: new Uint8Array(4) }, 0, 4)));
  assert.deepEqual(bloomSkyLift(base, lit), { lift: 6, ok: true, reason: null });
  const none = bloomSkyLift(base, base);
  assert.equal(none.ok, false, 'webgpu on b7c6786: lift 0');
  srcMatch(none.reason, /the bloom adds no light/);
  assert.equal(bloomSkyLift(base, cloud).ok, false, 'a darker cloud is not bloom');
  assert.equal(bloomSkyLift(base, cloud).lift, 0, 'the median ignores the quarter the cloud covers');
  assert.equal(bloomSkyLift(null, lit).ok, false);
  assert.ok(BLOOM.minSkyLift > 1.4, 'above the drift measured between two shots on b7c6786');
  assert.equal(POST_PLAN.bloomView, 'inland');
  srcMatch(viewOf(POST_PLAN.bloomView).what, /horizon|sky/i);
});

test('OT3-2522: s1010 wants a plain noon sky left alone by bloom, and still catches a bloom that adds nothing', opts, async () => {
  const { BLOOM, bloomVerdict } = await lib();
  const img = (sky: number, ground: number) => {
    const W = 20, H = 20, data = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.fill(y < 8 ? sky : ground, (y * W + x) * 4, (y * W + x) * 4 + 4);
    return { width: W, height: H, data };
  };
  const off = img(170, 85);
  assert.equal(bloomVerdict(off, img(169, 86), img(170, 102)).ok, true, 'as shipped: the sky as it was, the ground lit when bloom is strong');
  srcMatch(bloomVerdict(off, img(177, 86), img(177, 102)).reason, /grey veil/, 'the sky glowing as before OT3-2522 (+6.65)');
  srcMatch(bloomVerdict(off, off, off).reason, /adds no light/, 'webgpu-b7c6786: the chain ran and added nothing');
  assert.equal(bloomVerdict(off, off, null).ok, false, 'a missing shot is not green');
  // The values put back are the shader's own defaults, and a flat surface at full strength rises by a fifth.
  if (existsSync(join(ROOT, 'openmw/files/data/shaders/bloomlinear.omwfx'))) {
    const fx = read('openmw/files/data/shaders/bloomlinear.omwfx');
    for (const [k, v] of Object.entries(BLOOM.shipped)) srcMatch(fx, new RegExp(`uniform_float ${k} \\{\\s*default = ${v};`));
  }
});

test('OT3-252: the WebGPU post lines are the ones wg_post.cpp and the bridge print', opts, async () => {
  const { POST_TARGETS_RE, POST_NO_MODULE_RE, POST_SCENE_RE, postTargets, postProblems } = await lib();
  const fmt = cString('wasm-build/webgpu/wg_post.cpp', '[gpu] post targets');
  const one = printed(fmt, [1280, 720, 1, 0, 0]);
  const four = printed(fmt, [1280, 720, 4, 0, 1]);
  srcMatch(one, POST_TARGETS_RE);
  const scene = cString('wasm-build/webgpu/osg/osg_wgpu_bridge.cpp', 'the scene renders into the post targets');
  const miss = cString('wasm-build/webgpu/osg/osg_wgpu_bridge.cpp', 'an omwfx pass has no WGSL module');
  srcMatch(scene, POST_SCENE_RE);
  srcMatch(miss, POST_NO_MODULE_RE);
  assert.deepEqual(postTargets([one, 'x', four]), { w: 1280, h: 720, samples: 4, normals: 0, depthResolve: 1 }, 'the newest line wins');
  assert.equal(postTargets(['nothing']), null);
  assert.deepEqual(postProblems([scene, one], { samples: 1 }), []);
  assert.deepEqual(postProblems([scene, four], { samples: 4 }), []);
  srcMatch(postProblems([scene, one], { samples: 4 }).join(), /samples=1, wanted samples=4/);
  srcMatch(postProblems([one]).join(), /never recorded/);
  srcMatch(postProblems([scene]).join(), /no "\[gpu\] post targets" line/);
  srcMatch(postProblems([scene, one, miss]).join(), /fell back to a copy/);
});

test('OT3-252: a pair passes within PAIR and with the two clients on one spot; the sheet escapes', opts, async () => {
  const { PAIR, pairVerdict, acceptSheet, shotFile } = await lib();
  assert.equal(pairVerdict({ ssim: 0.9, diffShare: 0.02 }).pass, true);
  srcMatch(pairVerdict({ ssim: 0.7, diffShare: 0.02 }).reasons.join(), new RegExp(`ssim 0.7 < ${PAIR.minSsim}`));
  srcMatch(pairVerdict({ ssim: 0.9, diffShare: 0.3 }).reasons.join(), /30% of pixels differ/);
  srcMatch(pairVerdict({ ssim: 0.9, diffShare: 0.02 }, { poseApart: 200 }).reasons.join(), /200 u apart/);
  srcMatch(pairVerdict({ error: 'a screenshot is missing' }).reasons.join(), /not compared/);
  assert.equal(shotFile('webgpu', 'live', 'bloom', 'inland'), 'webgpu-live-bloom-inland.png');
  const html = acceptSheet('t<', 'i&', [{ name: 'a"b', what: '<w>', webgl2: 'x.png', webgpu: 'y.png', diff: null, ssim: 0.9, diffShare: 0.01, pass: true, reasons: [] }]);
  assert.ok(html.includes('t&lt;') && html.includes('i&amp;') && html.includes('a&quot;b') && html.includes('&lt;w&gt;'));
  assert.ok(html.includes('<img src="x.png"') && html.includes('<img src="y.png"'));
});

test('OT3-252: s1010 is wired: skips off WebGPU, both renderers, the live chain through pp:, the post lines', opts, async () => {
  const { POST_PLAN: POST } = await lib();
  const s = read('wasm-build/mp-scenarios/s1010-webgpu-post.mjs');
  const run = read('wasm-build/mp-scenarios/_abrun.mjs');
  assert.ok(s.includes('const skip = acceptSkip(ctx);') && run.includes('if (!webgpuMode(process.env.SMOKE_GL))'), 'a webgl2-only container skips it');
  assert.ok(run.includes("export const RENDERERS = ['webgl2', 'webgpu'];") && run.includes('{ ...BOOT, ...(startCell ? { startCell } : {}), renderer, chromeArgs, newDocScript }'), 'one client per renderer, launchClient opts.renderer');
  assert.ok(run.includes("assert.equal(c.renderer?.chosen, renderer"), 'a client on the other renderer fails');
  assert.ok(run.includes("await c.cmd('pp:chain');") && run.includes('const commands = chainCommands(from, want);'), 'the chain is toggled through pp: and read back');
  assert.ok(s.includes("boot.query);"), 'the boot has the plan\'s query');
  assert.ok(s.includes('postProblems(lines, { samples: boot.samples ?? 1 })') && s.includes('out.problems.push(...faultLines(c));'), 'the WebGPU post lines and faults are judged');
  assert.ok(s.includes('toggleChanged(cmp)') && s.includes('toggleSame(back)'), 'the toggles are judged per renderer');
  // OT3-252 on b7c6786: the depth view is judged as a depth view (a grey ramp is no lit scene), and
  // bloomlinear must light the sky on each renderer.
  assert.ok(s.includes('if (step.depthView) {') && s.includes('depthViewProblems(shot.depth)'), 'the debug step is judged by depthViewProblems');
  assert.ok(POST.live.steps.find((x: Any) => x.shot === 'debug').depthView, 'the debug step is a depth view');
  assert.equal(POST.live.steps.filter((x: Any) => x.depthView).length, 1);
  assert.ok(s.includes("bloomVerdict(img('adjustments'), img('bloom'), img('bloom-strong'))"), 'the bloom is judged on each renderer');
  assert.ok(run.includes('lumShift: cmp.lumShift'), 'comparePngs hands toggleSame the tone');
  assert.ok(s.includes('ENGINE_TAG=morrowind:webgpu-<tag>') && s.includes('HARNESS_RENDERER=webgpu') && s.includes('SCENARIOS="s1010"'), 'the run command is in the header');
  const doc = read('docs/WEBGPU.md');
  assert.ok(doc.includes('s1010-webgpu-post'), 'docs/WEBGPU.md lists s1010');
});

test('OT3-253: the GUI tour opens every window the acceptance names through hooks that exist', opts, async () => {
  const { GUI_STEPS, GUI_CELL, GUI_NPC, GUI_POSE } = await lib();
  const names = GUI_STEPS.map((s: Any) => s.name);
  assert.equal(new Set(names).size, names.length, 'step names are unique');
  for (const want of ['inventory', 'journal', 'chargen-race', 'chargen-class', 'chargen-birth', 'spellmaking', 'local-map', 'global-map', 'main-menu', 'dialogue']) assert.ok(names.includes(want), want);
  const ui = read('openmw/apps/openmw/mwlua/uibindings.cpp');
  const pl = read('openmw/files/data/scripts/mp/player.lua');
  for (const s of GUI_STEPS) {
    assert.ok(ui.includes(`, "${s.mode}" }`), `${s.name}: uiMode ${s.mode} is a Lua UI mode name (uibindings.cpp)`);
    assert.ok(s.what.length > 10, `${s.name} says what it shows`);
    if (s.open?.startsWith('ui:')) assert.equal(s.open, `ui:${s.mode}`, `${s.name}: ui:<Mode> opens that mode`);
    if (s.open?.startsWith('svc:open:')) assert.ok(new RegExp(`SERVICE_MODES = \\{[^}]*${s.open.split(':')[2]} = true`).test(pl), `${s.name}: ${s.open} is a service window player.lua opens`);
    if (s.close?.startsWith('svc:close:')) srcMatch(s.close, /^svc:close:[A-Za-z]+$/, 'player.lua matches ^svc:close:(%a+)$');
    const how = [s.open, s.click, s.key, s.talk].filter(Boolean);
    assert.equal(how.length >= 1, true, `${s.name} opens somehow`);
  }
  assert.ok(pl.includes("local uiMode = cmd:match('^ui:(%a+)$')") && pl.includes("if ui_mode == 'map' then I.UI.addMode('Interface', { windows = { 'Map' } }) end"), 'ui: and uimode:map exist');
  assert.ok(pl.includes("local closeMode = cmd == 'barter:close' and 'Barter' or cmd:match('^svc:close:(%a+)$')"), 'svc:close: exists');
  const world = GUI_STEPS.findIndex((s: Any) => s.click === 'world');
  assert.ok(world > 0 && GUI_STEPS[world - 1].keep && GUI_STEPS[world - 1].open === 'uimode:map', 'the World click follows the map window, left open');
  assert.equal(GUI_STEPS.find((s: Any) => s.key === 'Escape').click, 'menu', 'the main menu is closed by a click');
  assert.equal(GUI_STEPS.at(-1).talk, GUI_NPC, 'the dialogue (it moves the player) comes last');
  assert.equal(GUI_STEPS.find((s: Any) => s.name === 'spellmaking').open, `svc:open:SpellCreation:${GUI_NPC}`);
  srcMatch(GUI_CELL, /^Seyda Neen, /);
  for (const k of ['x', 'y', 'z', 'yaw', 'pitch']) assert.ok(Number.isFinite(GUI_POSE[k]), `GUI_POSE.${k}`);
});

test('OT3-253: the World button is found from the layout and the window settings, inside the map window', opts, async () => {
  const { MAP_WINDOW, WORLD_BUTTON, worldButtonPoints, mapBox, menuScanPoints, MENU_SCAN } = await lib();
  const cfg = read('openmw/files/settings-default.cfg');
  for (const k of ['x', 'y', 'w', 'h']) assert.equal(Number(new RegExp(`^map ${k} = ([0-9.]+)$`, 'm').exec(cfg)![1]), MAP_WINDOW[k], `[Windows] map ${k}`);
  const lay = read('openmw/files/data/mygui/openmw_map_window.layout');
  assert.ok(/name="_Main"/.test(lay));
  const win = /layer="Windows" position="0 0 (\d+) (\d+)"/.exec(lay)!;
  const client = /position="0 0 (\d+) (\d+)" align="Stretch" name="LocalMap"/.exec(lay)!;
  const btn = /position="(\d+) (\d+) (\d+) (\d+)" align="Bottom Right" name="WorldButton"/.exec(lay)!;
  const border = (Number(win[1]) - Number(client[1])) / 2;
  assert.equal(WORLD_BUTTON.fromRight, border + Number(client[1]) - (Number(btn[1]) + Number(btn[3]) / 2));
  assert.equal(WORLD_BUTTON.fromBottom, border + Number(client[2]) - (Number(btn[2]) + Number(btn[4]) / 2));
  for (const guiScale of [1, 1.5, 2]) {
    const pts = worldButtonPoints({ w: 1280, h: 720, guiScale });
    assert.ok(pts.length >= 4, `${pts.length} points at scale ${guiScale}`);
    const box = mapBox(1280, 720);
    for (const p of pts) assert.ok(p.fx * 1280 > box.x && p.fx * 1280 < box.x + box.w + 1 && p.fy * 720 > box.y && p.fy * 720 < box.y + box.h + 1, `${JSON.stringify(p)} inside the map window`);
    assert.ok(Math.abs(pts[0].fx * 1280 - ((MAP_WINDOW.x + MAP_WINDOW.w) * 1280 - 48.5 * guiScale)) < 0.1, 'the first point is the centre');
  }
  const m = menuScanPoints();
  assert.equal(m[0].fy, MENU_SCAN.from);
  assert.ok(m.every((p: Any, i: number) => i === 0 || p.fy > m[i - 1].fy), 'from the top down: Return (the top button) is met first');
  assert.ok(m.at(-1).fy <= MENU_SCAN.to && m.every((p: Any) => p.fx === 0.5));
});

test('OT3-253: cropImage and mapToggled read the map window only', opts, async () => {
  const { cropImage, mapToggled } = await lib();
  const img = { width: 4, height: 3, data: new Uint8Array(4 * 3 * 4).map((_, i) => i % 256) };
  const c = cropImage(img, { x: 1, y: 1, w: 2, h: 2 });
  assert.equal(c.width, 2); assert.equal(c.height, 2);
  assert.deepEqual([...c.data.slice(0, 4)], [...img.data.slice((1 * 4 + 1) * 4, (1 * 4 + 1) * 4 + 4)]);
  assert.deepEqual([...c.data.slice(8, 12)], [...img.data.slice((2 * 4 + 1) * 4, (2 * 4 + 1) * 4 + 4)]);
  const clamped = cropImage(img, { x: 3, y: 2, w: 10, h: 10 });
  assert.equal(clamped.width, 1); assert.equal(clamped.height, 1);
  assert.equal(mapToggled({ ssim: 0.5, diffShare: 0.4 }).toggled, true);
  srcMatch(mapToggled({ ssim: 0.99, diffShare: 0.001 }).reason, /did not reach the World button/);
});

test('OT3-253: no vertex ring grown, no chained buffer and no pipeline in the second tour, from the lines the C++ prints', opts, async () => {
  const { guiBufferProblems, RING_GROWN_RE, RING_CHAINED_RE, GUI_RING_LATE_RE, PIPELINES_LATE_RE, MYGUI_RE } = await lib();
  const grown = cString('wasm-build/webgpu/wgpu_scene.cpp', 'ring grown to');
  const chained = cString('wasm-build/webgpu/wgpu_scene.cpp', 'ring full: chained buffer');
  const gui = cString('wasm-build/webgpu/wg_api.hpp', 'gui ring buffer grown after warm-up');
  const pipes = cString('wasm-build/webgpu/scene_logic.cpp', 'pipelines created after warm-up: ');
  const mygui = cString('wasm-build/webgpu/osg/osg_wgpu_bridge.cpp', 'MyGUI batches recorded through the scene');
  const vGrown = printed(grown, [2097152], ['vertex', ' after warm-up']);
  const uGrown = printed(grown, [65536], ['uniform', ' after warm-up']);
  const vChained = printed(chained, [1, 1048576, 2097152], ['vertex', ' after warm-up']);
  const late = printed(gui, [4194304, 1]);
  const pipe = `${pipes}2 (total 40)`;
  srcMatch(vGrown, RING_GROWN_RE); srcMatch(vChained, RING_CHAINED_RE); srcMatch(late, GUI_RING_LATE_RE);
  srcMatch(pipe, PIPELINES_LATE_RE); srcMatch(mygui, MYGUI_RE);
  assert.equal(vGrown, '[gpu] vertex ring grown to 2097152 bytes (one buffer) after warm-up');
  assert.deepEqual(guiBufferProblems(['[gpu] frame 900: draws=10 skipped=0', uGrown]), [], 'a uniform ring is not the GUI\'s vertex ring');
  const p = guiBufferProblems([vGrown, vGrown, vChained, late, pipe]);
  assert.equal(p.length, 4);
  srcMatch(p[0], /vertex ring grew during the second tour \(1 line/);
  srcMatch(p[1], /chained a buffer/); srcMatch(p[2], /GUI ring grew/); srcMatch(p[3], /pipelines were created/);
});

test('OT3-253: s1011 is wired: an interior, both renderers, two tours, the buffer lines judged on the second', opts, async () => {
  const s = read('wasm-build/mp-scenarios/s1011-webgpu-gui.mjs');
  assert.ok(s.includes("bootClient(ctx, renderer, `gui-${renderer === 'webgpu' ? 'gpu' : 'gl2'}`, GUI_BOOT_QUERY, { startCell: GUI_CELL })"));
  assert.ok(s.includes('for (const pass of [0, 1])') && s.includes('if (pass === 1) out.problems.push(...guiBufferProblems(lines));'), 'the second tour is judged');
  assert.ok(s.includes('await c.clickCanvas(p.fx, p.fy);') && s.includes('worldButtonPoints({ w, h, guiScale })') && s.includes('menuScanPoints()'), 'real clicks');
  assert.ok(s.includes('MYGUI_RE.test(l)') && s.includes('faultLines(c)'));
  assert.ok(s.includes('SCENARIOS="s1011"') && s.includes('HARNESS_RENDERER=webgpu'));
  assert.ok(read('docs/WEBGPU.md').includes('s1011-webgpu-gui'));
});

test('OT3-962: s1012 shoots the depth view, the bloom and the chimney smoke at fixed views', opts, async () => {
  const { DEPTH_PLAN, CHAINS, VIEWS, viewOf } = await lib();
  const walk = await import(join(WB, 'webgpu-walk.mjs'));
  for (const s of DEPTH_PLAN.shots) {
    assert.ok(CHAINS[s.chain], `${s.shot}: chain ${s.chain}`);
    assert.ok(viewOf(s.view), `${s.shot}: view ${s.view}`);
    if (s.depthView) assert.deepEqual(CHAINS[s.chain], ['debug'], `${s.shot}: a depth view is debug alone`);
  }
  assert.ok(DEPTH_PLAN.shots.some((s: Any) => s.shot === 'bloom' && CHAINS[s.chain].includes('bloomlinear')));
  assert.ok(DEPTH_PLAN.shots.some((s: Any) => s.view === 'chimney' && s.chain === 'adjustments'), 'the soft particles under the default chain');
  // The chimney view looks from the walk's street spot at the chimney smoke ref (Morrowind.esm).
  const ch = VIEWS.chimney;
  assert.equal(ch.x, walk.SPOTS.street.x); assert.equal(ch.y, walk.SPOTS.street.y);
  assert.equal(ch.yaw, walk.yawTo(ch, { x: -11000.8, y: -69713.2 }));
  assert.ok(ch.pitch < 0, 'it looks up at the smoke');
  const page = read('play/index.html');
  assert.ok(page.includes("(/[?&]nosoft=1\\b/.test(location.search) ? '' : 'soft particles = true\\n')"), 'soft particles are on by default');
  const debug = read('fsroot/resources/vfs/shaders/debug.omwfx');
  srcMatch(debug, /uniform_bool uDisplayDepth \{\s*header = [^\n]*\n\s*default = true;/, "debug's depth view is on by default");
  assert.ok(debug.includes('omw_GetLinearDepth(omw_TexCoord) / omw.far * uDepthFactor'));
  assert.ok(read('fsroot/resources/vfs/shaders/bloomlinear.omwfx').includes('bool is_sky = (omw_GetLinearDepth(omw_TexCoord) > omw.far*0.999);'), 'bloomlinear reads the same depth');
});

test('OT3-962: a depth view must separate sky from geometry, and agree across the renderers', opts, async () => {
  const { depthViewStats, depthViewProblems, skyAgree, bandLum } = await lib();
  const img = (w: number, h: number, f: (x: number, y: number) => number) => {
    const data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = f(x, y), o = (y * w + x) * 4; data[o] = data[o + 1] = data[o + 2] = v; data[o + 3] = 255; }
    return { width: w, height: h, data };
  };
  const horizon = img(20, 10, (_x, y) => (y < 4 ? 255 : Math.round(((9 - y) / 9) * 120)));
  const st = depthViewStats(horizon);
  assert.equal(st.farShare, 0.4); assert.equal(st.topLum, 255); assert.ok(st.bottomLum < 20);
  assert.deepEqual(depthViewProblems(st), []);
  srcMatch(depthViewProblems(depthViewStats(img(20, 10, () => 255))).join(), /pre-OT3-962/, 'all far: the old WebGL2 picture');
  srcMatch(depthViewProblems(depthViewStats(img(20, 10, () => 30))).join(), /no sky in view/);
  srcMatch(depthViewProblems(depthViewStats(img(20, 10, (_x, y) => (y < 4 || y >= 8 ? 255 : 40)))).join(), /taken for sky/);
  assert.equal(bandLum(horizon, 0, 2), 255);
  assert.equal(skyAgree({ farShare: 0.4 }, { farShare: 0.43 }).agree, true);
  srcMatch(skyAgree({ farShare: 0.4 }, { farShare: 0.99 }).reason, /apart/);
  assert.equal(skyAgree(null, { farShare: 0.4 }).agree, false);
});

test('OT3-962: the WebGL2 opaque-depth line is the one transparentpass.cpp logs', opts, async () => {
  const { glDepthProblems, GL_DEPTH_OK_RE, GL_DEPTH_FAIL_RE } = await lib();
  const src = read('openmw/apps/openmw/mwrender/transparentpass.cpp');
  assert.ok(src.includes('Log(Debug::Info) << "Opaque depth copy: WebGL2 depth blit "') && src.includes('<< tex->getTextureWidth() << "x" << tex->getTextureHeight() << " ok"'));
  assert.ok(src.includes('Log(Debug::Warning) << "Opaque depth copy: WebGL2 depth blit raised 0x"'));
  const ok = '[12:00:01.123 I] Opaque depth copy: WebGL2 depth blit 1280x720 ok';
  const bad = '[12:00:01.123 W] Opaque depth copy: WebGL2 depth blit raised 0x502; soft particles and the distortion mask read no depth';
  srcMatch(ok, GL_DEPTH_OK_RE); srcMatch(bad, GL_DEPTH_FAIL_RE);
  assert.deepEqual(glDepthProblems([ok]), []);
  srcMatch(glDepthProblems([ok, bad]).join(), /copy failed/);
  srcMatch(glDepthProblems([]).join(), /never ran/);
});

test('OT3-962: s1012 is wired: depth views judged per renderer, the sky shares compared, the WebGL2 copy line', opts, async () => {
  const s = read('wasm-build/mp-scenarios/s1012-webgpu-depth.mjs');
  assert.ok(s.includes('depthViewProblems(shot.depth)') && s.includes('skyAgree(a?.depth, b?.depth)'));
  assert.ok(s.includes("if (renderer === 'webgl2') out.problems.push(...glDepthProblems(c.logMatches(/Opaque depth copy/)));"));
  // webgpu-b7c6786: the WebGPU chain fell back to a copy (no debug module) and the depth views read
  // "0 % far, the sky has a depth"; the post lines are judged now, so a fallback says what it is.
  assert.ok(s.includes("else out.problems.push(...postProblems(c.logMatches(/\\[gpu\\]/), { samples: 1 }), ...faultLines(c));"), 'the WebGPU post lines are judged');
  const { postProblems } = await lib();
  const fallback = postProblems(['[gpu] post: the scene renders into the post targets', '[gpu] post targets 1280x633 samples=1 normals=0 depthResolve=0',
    '[gpu] post: an omwfx pass has no WGSL module: the scene is shown without post-processing'], { samples: 1 });
  srcMatch(fallback.join(), /fell back to a copy/, 'the b7c6786 WebGPU client fails on the fallback itself');
  // The bloom is judged on each renderer, not only reported.
  assert.ok(s.includes('const sky = bloomSkyLift(a.img, b.img);') && s.includes('if (!sky.ok) failures.push(`${r.renderer}: bloom: ${sky.reason}`);'), 'the bloom lift is judged');
  assert.ok(s.includes('shots.map(({ stats, img, ...x })'), 'the decoded images stay out of index.json');
  assert.ok(s.includes('const skip = acceptSkip(ctx);') && s.includes('SCENARIOS="s1012"'));
  assert.ok(read('docs/WEBGPU.md').includes('s1012-webgpu-depth'));
});

test('OT3-984: s1013 shoots smoke single-sample and under MSAA, and an interior fire, at fixed views', opts, async () => {
  const { SOFT_PLAN, softView, FIRE_VIEW, FIRE_CELL, VIEWS } = await lib();
  assert.deepEqual(SOFT_PLAN.map((b: Any) => b.name), ['smoke', 'smoke-msaa', 'fire']);
  for (const b of SOFT_PLAN) {
    const v = softView(b);
    for (const k of ['x', 'y', 'z', 'yaw', 'pitch']) assert.ok(Number.isFinite(v[k]), `${b.name}: ${k}`);
    assert.ok(b.samples === 1 || b.samples === 4);
    assert.equal(/[?&]aa=(\d+)/.exec(b.query)?.[1] ?? '1', String(b.samples), `${b.name}: the URL asks the samples it is judged at`);
  }
  assert.equal(softView(SOFT_PLAN[0]), VIEWS.chimney);
  assert.equal(SOFT_PLAN.find((b: Any) => b.name === 'fire').cell, FIRE_CELL);
  // The fire view looks west at the fire (Morrowind.esm light_fire_nosmoke at -348.4,-60.1).
  const walk = await import(join(WB, 'webgpu-walk.mjs'));
  assert.ok(Math.abs(walk.yawTo(FIRE_VIEW, { x: -348.4, y: -60.1 }) - FIRE_VIEW.yaw) < 1, 'facing the hearth');
  assert.ok(FIRE_VIEW.pitch > 0, 'looking down at the flames');
});

test('OT3-984: the opaque-depth lines are the ones wg_post.cpp, the bridge and wgpu_scene.cpp print', opts, async () => {
  const { opaqueDepthProblems, OPAQUE_MADE_RE, OPAQUE_WRITTEN_RE, OPAQUE_REFUSED_RE } = await lib();
  const made = cString('wasm-build/webgpu/wg_post.cpp', '[gpu] opaque depth %dx%d');
  const written = cString('wasm-build/webgpu/osg/osg_wgpu_bridge.cpp', 'opaque depth written before the transparent bin');
  const outside = cString('wasm-build/webgpu/wgpu_scene.cpp', 'opaque depth wanted outside the scene pass');
  const nope = cString('wasm-build/webgpu/wgpu_scene.cpp', 'opaque depth could not be written');
  const copy = printed(made, [1280, 720], ['copy']), resolve = printed(made, [1280, 720], ['msaa resolve']);
  assert.ok(read('wasm-build/webgpu/wg_post.cpp').includes('how == OpaqueDepthWrite::Copy ? "copy" : "msaa resolve"'), 'the two words the line carries');
  srcMatch(copy, OPAQUE_MADE_RE); srcMatch(resolve, OPAQUE_MADE_RE);
  srcMatch(written, OPAQUE_WRITTEN_RE); srcMatch(outside, OPAQUE_REFUSED_RE); srcMatch(nope, OPAQUE_REFUSED_RE);
  assert.ok(read('wasm-build/webgpu/wgpu_scene.cpp').includes('globalThis.__omwWgpuPerf.opaqueDepth = $0;'), 'the perf field s1013 reads');
  assert.deepEqual(opaqueDepthProblems([copy, written], { samples: 1, perf: { opaqueDepth: 1 } }), []);
  assert.deepEqual(opaqueDepthProblems([resolve, written], { samples: 4, perf: { opaqueDepth: 1 } }), []);
  srcMatch(opaqueDepthProblems([copy, written], { samples: 4 }).join(), /made by copy, wanted msaa resolve/);
  srcMatch(opaqueDepthProblems([written]).join(), /never made/);
  srcMatch(opaqueDepthProblems([copy]).join(), /no draw sampled it/);
  srcMatch(opaqueDepthProblems([copy, written, outside]).join(), /refused/);
  srcMatch(opaqueDepthProblems([copy, written], { perf: { opaqueDepth: 0 } }).join(), /is 0 at the view/);
  srcMatch(opaqueDepthProblems([copy, written], { perf: {} }).join(), /before OT3-984/);
});

test('OT3-984: s1013 is wired: the opaque depth judged on WebGPU, the copy line on WebGL2, MSAA post targets', opts, async () => {
  const s = read('wasm-build/mp-scenarios/s1013-webgpu-soft.mjs');
  assert.ok(s.includes('opaqueDepthProblems(lines, { samples: boot.samples, perf: out.perf ?? {} })'));
  assert.ok(s.includes("JSON.stringify(globalThis.__omwWgpuPerf || null)"));
  assert.ok(s.includes('glDepthProblems(c.logMatches(/Opaque depth copy/))'));
  assert.ok(s.includes('if (boot.samples > 1 && t?.samples !== boot.samples)'));
  assert.ok(s.includes('const skip = acceptSkip(ctx);') && s.includes('SCENARIOS="s1013"'));
  assert.ok(read('docs/WEBGPU.md').includes('s1013-webgpu-soft'));
});

test('OT3-1450: a failing WebGL2/WebGPU pair keeps both frames, the heat map and its row out of the retry\'s way', opts, async () => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const run: Any = await import(join(WB, 'mp-scenarios', '_abrun.mjs'));
  const { encodePng }: Any = await import(join(WB, 'image-diff.mjs'));
  const tmp = mkdtempSync(join(tmpdir(), 'ot3-1450-'));
  try {
    const dir = join(tmp, 'harness-out', 's1010');
    const { mkdirSync } = await import('node:fs');
    mkdirSync(dir, { recursive: true });
    const img = (v: number) => { const data = new Uint8Array(32 * 32 * 4); for (let i = 0; i < data.length; i++) data[i] = (i % 4 === 3) ? 255 : (v + (i % 97)) & 255; return encodePng({ width: 32, height: 32, data }); };
    writeFileSync(join(dir, 'gl.png'), img(0));
    writeFileSync(join(dir, 'gpu.png'), img(128));
    writeFileSync(join(dir, 'same.png'), img(0));
    const t = { minSsim: 0.9, maxDiffShare: 0.05 };
    const bad = run.pairRow(dir, 'live-bloom-inland', 'w', 'gl.png', 'gpu.png', { t });
    assert.equal(bad.pass, false);
    assert.ok(bad.kept && bad.kept.startsWith(join(tmp, 'harness-out', 'kept-pairs', 's1010-')), `kept under kept-pairs: ${bad.kept}`);
    for (const f of ['gl.png', 'gpu.png', 'diff-live-bloom-inland.png', 'row.json']) assert.ok(existsSync(join(bad.kept, f)), `${f} kept`);
    assert.equal(JSON.parse(readFileSync(join(bad.kept, 'row.json'), 'utf8')).name, 'live-bloom-inland');
    const good = run.pairRow(dir, 'ok', 'w', 'gl.png', 'same.png', { t });
    assert.equal(good.pass, true);
    assert.equal(good.kept, undefined, 'a passing pair keeps nothing');
    assert.equal(run.pairRow(dir, 'off', 'w', 'gl.png', 'gpu.png', { t, keep: false }).kept, undefined);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('OT3-1450: _webgpuab.mjs writeSheet keeps a failing pair\'s frames, heat map and row (s989, s992, s1000, s1001)', opts, async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const ab: Any = await import(join(WB, 'mp-scenarios', '_webgpuab.mjs'));
  const { encodePng }: Any = await import(join(WB, 'image-diff.mjs'));
  const tmp = mkdtempSync(join(tmpdir(), 'ot3-1450-ab-'));
  try {
    const out = join(tmp, 'harness-out', 's992-webgpu-walk');
    mkdirSync(out, { recursive: true });
    const img = (v: number) => { const data = new Uint8Array(32 * 32 * 4); for (let i = 0; i < data.length; i++) data[i] = (i % 4 === 3) ? 255 : (v + (i % 97)) & 255; return encodePng({ width: 32, height: 32, data }); };
    for (const f of ['gl-bad.png', 'gpu-bad.png', 'gl-ok.png', 'gpu-ok.png']) writeFileSync(join(out, f), img(f.includes('gpu-bad') ? 128 : 0));
    const views = (r: string) => [
      { name: 'bad', file: `${r === 'webgl2' ? 'gl' : 'gpu'}-bad.png`, viewDist: r === 'webgl2' ? 24576 : 8192 },
      { name: 'ok', file: `${r === 'webgl2' ? 'gl' : 'gpu'}-ok.png`, viewDist: 24576 },
    ];
    for (const r of ['webgl2', 'webgpu']) writeFileSync(join(out, `${r}.json`), JSON.stringify({ renderer: r, engine: 'e1', at: 't', views: views(r) }));
    const lines: string[] = [];
    const ctx = { log: (l: string) => lines.push(l) };
    const problems = ab.writeSheet(ctx, out, { title: 't', intro: '' });
    assert.ok(problems.some((p: string) => p.startsWith('pair bad:')), 'the pair with two view distances fails');
    assert.ok(!problems.some((p: string) => p.startsWith('pair ok:')));
    const rows = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8')).rows;
    const bad = rows.find((r: Any) => r.view === 'bad'), ok = rows.find((r: Any) => r.view === 'ok');
    assert.ok(bad.kept && bad.kept.startsWith(join(tmp, 'harness-out', 'kept-pairs', 's992-webgpu-walk-')), `kept under kept-pairs: ${bad.kept}`);
    for (const f of ['gl-bad.png', 'gpu-bad.png', 'diff-bad.png', 'row.json']) assert.ok(existsSync(join(bad.kept, f)), `${f} kept`);
    assert.equal(JSON.parse(readFileSync(join(bad.kept, 'row.json'), 'utf8')).view, 'bad');
    assert.equal(ok.kept, undefined, 'a passing pair keeps nothing');
    const again = ab.writeSheet(ctx, out, { title: 't', intro: '', keep: false });
    assert.deepEqual(again, problems, 'keeping never changes the verdict');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
