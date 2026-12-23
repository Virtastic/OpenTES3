// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1346: a browser that has WebGPU and no WebGL 2 (Firefox with webgl.disabled, as hardened profiles have it) was
// told "Graphics are turned off in this browser". The engine needs a WebGL context only to exist: OSG makes one, asks
// its limits and links programs on it, and WebGPU draws everything. So the page gives it a stand-in there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { observeClientRenderer } from '../src/net/http';
import { boot, gpu, html, HW, indexUrl, rendererBlock } from './rendererboot';

const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const DEF = { webgpu: 'default', webgpuFor: ['firefox', 'chrome-desktop'] };
const noGl = (extra: Any = {}) => { const refused: string[] = []; return { refused, globals: { __omwNoGl: true, omwGlRefused: (why?: string) => refused.push(why ?? ''), ...extra } }; };
const settled = async (p: Any) => Promise.race([Promise.resolve(p), new Promise((r) => setTimeout(() => r('waits'), 30))]);

test('WebGPU and no WebGL 2: the game starts on WebGPU, and nothing is refused', opts, async () => {
  const n = noGl(), b = boot('', { gpu: HW(), policy: DEF, globals: n.globals });
  const d: Any = await settled(b.g.omwSelectRenderer());
  assert.equal(d.chosen, 'webgpu');
  assert.deepEqual(n.refused, []);
});

test('no WebGL 2: WebGPU is taken even where WebGL 2 was asked for, but not past the server\'s switch', opts, async () => {
  for (const o of [{ policy: { webgpu: 'opt-in', webgpuFor: [] } }, { stored: 'webgl2', policy: DEF }]) {
    const n = noGl(), b = boot('', { gpu: HW(), globals: n.globals, ...o });
    assert.equal(((await settled(b.g.omwSelectRenderer())) as Any).chosen, 'webgpu', JSON.stringify(o));
    assert.equal(observeClientRenderer(b.counted[0]!), 'boot webgpu no-webgl2', 'the server knows the reason');
  }
  const n = noGl(), b = boot('', { gpu: HW(), globals: n.globals, policy: { webgpu: 'off', webgpuFor: [] } });
  assert.equal(await settled(b.g.omwSelectRenderer()), 'waits', 'the engine is not loaded');
  assert.equal(n.refused.length, 1);
});

test('neither WebGPU nor WebGL 2: the panel, and the engine is never loaded', opts, async () => {
  const n = noGl(), b = boot('', { gpu: gpu(null), policy: DEF, globals: n.globals });
  assert.equal(await settled(b.g.omwSelectRenderer()), 'waits');
  assert.deepEqual(n.refused, ['']);
  assert.ok(b.counted.some((l) => /boot to=panel why=no-adapter/.test(l)), b.counted.join());
});

test('WebGPU failed in this tab and there is no WebGL 2: the panel says so, and the next try is WebGPU again', opts, async () => {
  const n = noGl(), a = boot('', { gpu: HW(), policy: DEF, failed: 'gpu-errors', globals: n.globals });
  assert.equal(await settled(a.g.omwSelectRenderer()), 'waits');
  assert.equal(n.refused.length, 1);
  assert.match(n.refused[0]!, /failed-this-tab/);
  const m = noGl(), b = boot('', { gpu: HW(), ls: a.ls, ss: a.ss, globals: m.globals });
  assert.equal(((await settled(b.g.omwSelectRenderer())) as Any).chosen, 'webgpu');
});

test('a failure kept for 14 days does not shut out a browser that has no other way to draw', opts, async () => {
  const ls = new Map([['opentes3.gpuFailed', JSON.stringify({ why: 'device-lost', at: Date.now() - 1000, ver: '' })]]);
  const n = noGl(), b = boot('', { gpu: HW(), policy: DEF, ls, globals: n.globals });
  assert.equal(((await settled(b.g.omwSelectRenderer())) as Any).chosen, 'webgpu');
});

const standIn = (): Any => new Function(`${rendererBlock('GLSTANDIN')}; return omwGlStandIn;`)()({ width: 640, height: 360 });
test('the hidden canvas gives the stand-in only where the browser gives nothing', opts, () => {
  const fns = new Function('append', `${rendererBlock('RENDERER')}; return omwRouteGlContext;`)(() => {}) as Any;
  const real = { getExtension: () => ({}) }, main: Any = {}, a: Any = { getContext: () => real };
  fns(main, a);
  assert.equal(main.getContext('webgl2'), real);
  const other: Any = {};
  fns(other, { width: 640, height: 360, getContext: () => null });
  const g = other.getContext('webgl2');
  assert.equal(g.getParameter(0x1F02), 'WebGL 2.0');
  assert.ok(g.getExtension('EXT_clip_control'), 'reverse Z, a define of every scene shader');
  assert.equal(other.getContext('webgl'), null, 'WebGL 2 only');
});

test('the stand-in answers what OSG and emscripten ask', opts, () => {
  const g = standIn();
  assert.equal(g.getParameter(0x0D33), 16384);
  assert.equal(g.getParameter(0x8B4C), 16, 'vertex texture units');
  assert.ok(g.getExtension('WEBGL_compressed_texture_s3tc'), 'WebGPU starts only with BC textures');
  assert.equal(g.getExtension('EXT_disjoint_timer_query_webgl2'), null);
  assert.equal(g.checkFramebufferStatus(0x8D40), 0x8CD5);
  assert.deepEqual([g.getError(), g.isContextLost(), g.drawingBufferWidth, g.drawingBufferHeight], [0, false, 640, 360]);
  for (const k of ['__omwGlQuiet', '__omwDBI', 'webglPolygonMode', 'currentProgram', 'extClipControl']) assert.equal(g[k], undefined, k + ' is the engine\'s to set');
  g.activeTexture(0x84C3);
  assert.equal(g.getParameter(0x84E0), 0x84C3);
  const vs = g.createShader(0x8B31), fs = g.createShader(0x8B30), p = g.createProgram();
  g.shaderSource(vs, '#define N 4\nuniform highp mat4 osg_ModelViewMatrix; // uniform vec2 no;\nuniform vec4 lights[N], more[2];\nin vec4 osg_Vertex;\nin vec3 osg_Normal;\nuniform float never;\nvoid main(){ gl_Position = osg_ModelViewMatrix * osg_Vertex + lights[0] + more[1] + osg_Normal.xyzz; }');
  g.shaderSource(fs, 'uniform sampler2D diffuseMap;\nuniform sampler2D reflectionMap;\nvec4 sampleReflection(vec2 uv);\nvec4 sampleReflection(vec2 uv){ if (uv.x > 0.0) { uv *= 2.0; }\n return texture(reflectionMap, uv); }\nvec4 outer(vec2 uv){ return sampleReflection(uv); }\nuniform highp mat4 osg_ModelViewMatrix;\nlayout(location=0) out vec4 c;\nvoid main(){ c = texture(diffuseMap, vec2(0)); }');
  for (const s of [vs, fs]) { g.compileShader(s); assert.equal(g.getShaderParameter(s, 0x8B81), true); g.attachShader(p, s); }
  g.bindAttribLocation(p, 2, 'osg_Normal');
  g.linkProgram(p);
  assert.equal(g.getProgramParameter(p, 0x8B82), true);
  const names = Array.from({ length: g.getProgramParameter(p, 0x8B86) }, (_, i) => g.getActiveUniform(p, i)).map((u: Any) => `${u.name}:${u.size}`);
  assert.deepEqual(names, ['osg_ModelViewMatrix:1', 'lights[0]:4', 'more[0]:2', 'diffuseMap:1']);
  assert.ok(g.getUniformLocation(p, 'lights') && g.getUniformLocation(p, 'lights[3]') && g.getUniformLocation(p, 'diffuseMap'));
  for (const k of ['no', 'never', 'reflectionMap']) assert.equal(g.getUniformLocation(p, k), null, k);
  assert.deepEqual([g.getAttribLocation(p, 'osg_Vertex'), g.getAttribLocation(p, 'osg_Normal'), g.getAttribLocation(p, 'x')], [0, 2, -1]);
});

test('a shader text is read once, and what one program is told is not handed to another', opts, () => {
  const g = standIn(), vert = 'uniform mat4 m;\nuniform float x;\nuniform float y;\nin vec4 pos;\nin vec2 uv;\nfloat inner(float a){ return a * y; }\nfloat outer(float a){\n  if (a > 1.0) { return inner(a); }\n  return 0.0;\n}\nvoid main(){ gl_Position = m * pos * uv.x * x; }\n';
  const link = (binds: Record<string, number>, frag: string) => {
    const p = g.createProgram();
    for (const [type, src] of [[0x8B31, vert], [0x8B30, frag]] as const) { const s = g.createShader(type); g.shaderSource(s, src); g.attachShader(p, s); }
    for (const [k, v] of Object.entries(binds)) g.bindAttribLocation(p, v, k);
    g.linkProgram(p);
    return p;
  };
  const a = link({ pos: 3 }, 'uniform sampler2D one;\nvoid main(){ c = texture(one, p); }'), b = link({ uv: 0 }, 'uniform sampler2D two;\nuniform float x;\nvoid main(){ c = texture(two, p) * x; }');
  const names = (p: Any) => Array.from({ length: g.getProgramParameter(p, 0x8B86) }, (_, i) => g.getActiveUniform(p, i).name);
  assert.deepEqual([names(a), names(b)], [['m', 'x', 'one'], ['m', 'x', 'two']], 'y is read only by a function that only an uncalled one calls');
  assert.deepEqual([a, b].map((p) => [g.getAttribLocation(p, 'pos'), g.getAttribLocation(p, 'uv')]), [[3, 0], [1, 0]], 'the places are each program\'s own');
  assert.notEqual(g.getUniformLocation(a, 'm'), g.getUniformLocation(b, 'm'));
  assert.equal(g.getActiveUniform(a, 0), g.getActiveUniform(b, 0), 'the same text was read once');
});

const BUILT = process.env.OMW_OPENMW_JS || new URL('../../play/openmw.js', import.meta.url);
test('the engine calls nothing the stand-in does not have', { skip: opts.skip ?? (existsSync(BUILT) ? false : 'no built engine here (OMW_OPENMW_JS)') }, async () => {
  const { readFileSync } = await import('node:fs');
  const js = readFileSync(BUILT, 'latin1'), g = standIn();
  const missing = [...new Set([...js.matchAll(/GLctx\.([a-z]\w+)\(/g)].map((m) => m[1]!))].filter((k) => typeof g[k] !== 'function');
  assert.deepEqual(missing.filter((k) => !/^(webgl|ext|omw|disjoint)/.test(k)), []);
});

test('the page asks for WebGL 2 first, and refuses at once only where there is no WebGPU either', opts, () => {
  assert.match(html, /if \(!omwGl\.ok\) \{\s*(\/\/[^\n]*\n\s*)*if \(navigator\.gpu\) window\.__omwNoGl = true; else omwGlRefused\(\);/);
});
