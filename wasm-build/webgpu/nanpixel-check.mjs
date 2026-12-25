#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-3421: one pixel of the scene that is no number, through the real passes that read their neighbours (god rays, bloom,
// eye adaptation), on WebGL2 and on WebGPU, in a browser of its own. For each: with the shader as it is and with its guard
// taken out again (the control: a black band across the picture). A picture without such a pixel has to come out the same,
// bit for bit, with and without the guard. No game; a few seconds.
//
//   node wasm-build/webgpu/nanpixel-check.mjs [--software] [--browser /path/to/chromium]
//
// Needs the shader tools (fetch-shader-tools.sh). --software: Chrome's software adapters instead of the graphics card.
// Exit 1 when a pixel spreads, a clean picture changes, or the control shows no band; 2 without an answer.
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { assembleTechnique, buildExpander, OMWFX_DIR } from './permutations.mjs';
import { findTools, hashSource, translate } from './wgsl-bake.mjs';
import { WEBGPU_MODES } from '../gpu-modes.mjs';

const argv = process.argv.slice(2);
const software = argv.includes('--software');
const at = argv.indexOf('--browser');
const browser = at >= 0 ? argv[at + 1] : process.env.CHROME || '/snap/bin/chromium';

/** The guard of each pass and what stood there before. */
export const GUARDS = {
  'godrays.omwfx': [/omw_FragColor = vec4\(sky \? c \* w : vec3\(0\.0\), 1\.0\);/, 'omw_FragColor = vec4(c * ((dist > omw_far * 0.999 ? 1.0 : 0.0) * w), 1.0);'],
  'bloomlinear.omwfx': [/texel = \(floatBitsToUint\([^;]*;/, ''],
  'eyeadapt.omwfx': [/max\(\(floatBitsToUint\(lum\)[^:]*: 0\.0, 0\.0001\)/, 'max(lum, 0.0001)'],
};

async function techniques() {
  const flat = spawnSync(buildExpander(), ['--fx-flat'], { encoding: 'utf8' }).stdout;
  const tools = findTools(), work = mkdtempSync(join(tmpdir(), 'nanpixel-')), out = [];
  if (!tools.glslang || !tools.naga) throw new Error('no glslang or naga: run wasm-build/webgpu/fetch-shader-tools.sh');
  for (const [file, [guard, before]] of Object.entries(GUARDS)) {
    const text = readFileSync(join(OMWFX_DIR, file), 'utf8').replace(/\/\/.*$/gm, '');
    const targets = {}, defaults = {};
    for (const m of text.matchAll(/render_target (\w+) \{([^}]*)\}/g)) {
      const v = (k) => { const x = new RegExp(`\\b${k} = ([\\w.]+);`).exec(m[2]); return x && x[1]; };
      targets[m[1]] = { ratio: Number(v('width_ratio') ?? 0), size: Number(v('width') ?? 0), linear: v('mag_filter') === 'linear' };
    }
    for (const m of text.matchAll(/uniform_float (\w+) \{([^}]*)\}/g)) defaults[m[1]] = Number(/\bdefault = ([^;]+);/.exec(m[2])?.[1] ?? 0);
    const passes = [...text.matchAll(/fragment (\w+)(?:\(([^)]*)\))?/g)].map((m) => ({ name: m[1], target: /target=(\w+)/.exec(m[2] ?? '')?.[1] ?? '' }));
    const order = /passes = ([^;]*);/.exec(text)[1].split(',').map((x) => x.trim());
    const built = assembleTechnique(file, flat).passes;
    for (const guarded of [true, false]) {
      let taken = 0;
      const list = [];
      for (const name of order) {
        const p = built.find((x) => x.name === name);
        const frag = guarded ? p.frag : p.frag.replace(guard, () => { taken++; return before; });
        const e = { name, target: passes.find((x) => x.name === name).target, glsl: [p.vert, frag], wgsl: [] };
        for (const [stage, source] of [['vert', p.vert], ['frag', frag]]) {
          const r = await translate({ hash: hashSource(source), stage, source, template: `omwfx/${file}:${name}.${stage}` }, tools, work, { locations: new Map([['omw_TexCoord', 0]]) });
          if (!r.wgsl) throw new Error(`${file}:${name}.${stage}: ${r.step}: ${r.error}`);
          e.wgsl.push({ code: r.wgsl, reflect: r.reflect });
        }
        list.push(e);
      }
      if (!guarded && taken !== 1) throw new Error(`${file}: the guard was found ${taken} times`);
      out.push({ file, guarded, targets, defaults, passes: list });
    }
  }
  rmSync(work, { recursive: true, force: true });
  return out;
}

// ---- in the page -----------------------------------------------------------------------------------
function inPage() {
  const W = 480, H = 248, NEAR = 1, FAR = 1000, SPOT = [146, 99]; // where the eye adaptation's 64 x 64 samples hit it
  const half = (v) => { // a number to 16-bit float; the three that are none by name
    if (Number.isNaN(v)) return 0x7e00;
    if (v === Infinity) return 0x7c00;
    if (v <= 0) return 0;
    const e = Math.floor(Math.log2(v));
    return e < -14 ? Math.round(v * 2 ** 24) : ((e + 15) << 10) + Math.min(1023, Math.round((v / 2 ** e - 1) * 1024));
  };
  const unhalf = (h) => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023; return e === 31 ? (m ? NaN : s * Infinity) : e ? s * (1 + m / 1024) * 2 ** (e - 15) : s * m * 2 ** -24; };
  const HORIZON = 130; // rows above it are sky
  function picture(bad, inSky) {
    const colour = new Uint16Array(W * H * 4), depth = new Uint16Array(W * H * 4), spot = [SPOT[0], inSky ? 180 : SPOT[1]];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, sky = y >= HORIZON;
      const v = sky ? 0.75 + 0.8 * Math.exp(-(((x - 240) / 60) ** 2 + ((y - 190) / 30) ** 2)) : 0.12 + 0.1 * ((x * 7 + y * 13) % 17) / 17;
      const none = bad !== null && Math.abs(x - spot[0]) < 2 && Math.abs(y - spot[1]) < 2;
      for (let k = 0; k < 3; k++) colour[i + k] = half(none ? bad : v * (1 - 0.1 * k));
      colour[i + 3] = half(1);
      depth[i] = half(sky ? 0 : 0.004); depth[i + 3] = half(1);
    }
    return { colour, depth, spot };
  }
  // A plain perspective camera; column major. The view turns the sun in front of it or behind.
  const P = [1, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, -1, 0, 0, NEAR, 0], I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const inv = [1, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0, 1 / NEAR, 0, 0, -1, 0];
  const uniforms = (t, front) => ({ ...t.defaults, omw_projectionMatrix: P, omw_invProjectionMatrix: inv, omw_viewMatrix: I, omw_invViewMatrix: I, omw_prevViewMatrix: I,
    omw_resolution: [W, H], omw_rcpResolution: [1 / W, 1 / H], omw_near: [NEAR], omw_far: [FAR], omw_gameHour: [12], omw_sunVis: [1], omw_deltaSimulationTime: [0.016],
    omw_sunPos: [0, 0.27, front ? -1 : 1, 0], omw_sunColor: [1, 1, 1, 1], omw_ambientColor: [0.4, 0.4, 0.4, 1], omw_skyColor: [0.5, 0.6, 0.7, 1], omw_fogColor: [0.5, 0.6, 0.7, 1],
    omw_fogNear: [100], omw_fogFar: [FAR], omw_simulationTime: [0.25], omw_wgFlipY: [-1] });
  const sizeOf = (t, name) => { const r = t.targets[name]; return !r ? [W, H] : r.size ? [r.size, r.size] : [Math.floor(W * r.ratio), Math.floor(H * r.ratio)]; };
  const TRI = new Float32Array([-1, -1, 3, -1, -1, 3]);

  function webgl2() {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) return null;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const tex = (w, h, data, linear) => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, data);
      for (const [k, v] of [['MIN_FILTER', linear ? 'LINEAR' : 'NEAREST'], ['MAG_FILTER', linear ? 'LINEAR' : 'NEAREST'], ['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE']]) gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${k}`], gl[v]);
      return t;
    };
    const run = async (t, pic, front) => {
      const have = { omw_SamplerLastShader: tex(W, H, pic.colour, true), omw_SamplerDepth: tex(W, H, pic.depth, false), '': tex(W, H, null, false), omw_SamplerNormals: tex(1, 1, null, false), omw_SamplerDistortion: tex(1, 1, null, false), omw_EyeAdaptation: tex(1, 1, null, false) }; // the last three: named, never read
      for (const n of Object.keys(t.targets)) { const [w, h] = sizeOf(t, n); have[n] = tex(w, h, new Uint16Array(w * h * 4), t.targets[n].linear); }
      const vals = uniforms(t, front), fb = gl.createFramebuffer(), vb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, TRI, gl.STATIC_DRAW);
      for (const [i, p] of t.passes.entries()) {
        have.omw_SamplerLastPass = i ? have[t.passes[i - 1].target] : have.omw_SamplerLastShader;
        const pr = gl.createProgram();
        p.glsl.forEach((src, k) => { const s = gl.createShader(k ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`${t.file}:${p.name}: ${gl.getShaderInfoLog(s)}`); gl.attachShader(pr, s); });
        gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
        gl.useProgram(pr);
        let unit = 0;
        for (let k = 0; k < gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS); k++) {
          const u = gl.getActiveUniform(pr, k), l = gl.getUniformLocation(pr, u.name), v = [vals[u.name] ?? 0].flat();
          if (u.type === gl.SAMPLER_2D) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, have[u.name] ?? (() => { throw new Error(`no texture ${u.name}`); })()); gl.uniform1i(l, unit++); }
          else if (u.type === gl.FLOAT_MAT4) gl.uniformMatrix4fv(l, false, v);
          else if (u.type === gl.FLOAT) gl.uniform1f(l, v[0]);
          else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(l, v);
          else if (u.type === gl.FLOAT_VEC4) gl.uniform4fv(l, v);
          else gl.uniform1i(l, v[0]);
        }
        const [w, h] = sizeOf(t, p.target);
        gl.activeTexture(gl.TEXTURE15);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, have[p.target], 0);
        const a = gl.getAttribLocation(pr, '_omw_Vertex');
        gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
        gl.viewport(0, 0, w, h); gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      const px = new Float32Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, px);
      if (gl.getError()) throw new Error('WebGL error');
      return px;
    };
    return { name: `WebGL2, ${dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '?'}`, run };
  }

  async function webgpu() {
    const ad = await navigator.gpu?.requestAdapter(); if (!ad) return null;
    const dev = await ad.requestDevice(), U = GPUTextureUsage;
    const tex = (w, h, data) => {
      const t = dev.createTexture({ size: [w, h], format: 'rgba16float', usage: U.TEXTURE_BINDING | U.COPY_DST | U.COPY_SRC | U.RENDER_ATTACHMENT });
      if (data) dev.queue.writeTexture({ texture: t }, data, { bytesPerRow: w * 8 }, [w, h]);
      return t;
    };
    const run = async (t, pic, front) => {
      dev.pushErrorScope('validation');
      const have = { omw_SamplerLastShader: tex(W, H, pic.colour), omw_SamplerDepth: tex(W, H, pic.depth), '': tex(W, H, null), omw_SamplerNormals: tex(1, 1, null), omw_SamplerDistortion: tex(1, 1, null), omw_EyeAdaptation: tex(1, 1, null) };
      for (const n of Object.keys(t.targets)) have[n] = tex(...sizeOf(t, n), null);
      const vals = uniforms(t, front), vb = dev.createBuffer({ size: 32, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      dev.queue.writeBuffer(vb, 0, TRI);
      const enc = dev.createCommandEncoder();
      for (const [i, p] of t.passes.entries()) {
        have.omw_SamplerLastPass = i ? have[t.passes[i - 1].target] : have.omw_SamplerLastShader;
        const mod = p.wgsl.map((m) => dev.createShaderModule({ code: m.code }));
        const groups = {}, blocks = {};
        for (const line of p.wgsl.map((m) => m.reflect).join('\n').split('\n')) {
          const [kind, g, b, a1, a2, , a4] = line.split(' ');
          if (kind === 'block') { blocks[`${g} ${b}`] = blocks[`${g} ${b}`] ?? new ArrayBuffer(Math.ceil(Number(a1) / 16) * 16); (groups[g] ??= {})[b] = blocks[`${g} ${b}`]; }
          else if (kind === 'uniform') {
            const v = [vals[a4] ?? 0].flat();
            if (/^(int|bool|uint)/.test(a2)) new Int32Array(blocks[`${g} ${b}`], Number(a1), v.length).set(v); else new Float32Array(blocks[`${g} ${b}`], Number(a1), v.length).set(v);
          } else if (kind === 'texture') { const n = line.split(' ')[6]; if (!have[n]) throw new Error(`no texture ${n}`); (groups[g] ??= {})[b] = have[n].createView(); }
          else if (kind === 'sampler') { const n = line.split(' ')[5], f = n === 'omw_SamplerLastShader' || t.targets[n]?.linear ? 'linear' : 'nearest'; (groups[g] ??= {})[b] = dev.createSampler({ magFilter: f, minFilter: f }); }
        }
        // The layout as the engine makes it, from the sidecar: a module names more than its main() reads.
        const S = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, layouts = [0, 1, 2].map((g) => dev.createBindGroupLayout({ entries: Object.entries(groups[g] ?? {}).map(([b, x]) => ({ binding: Number(b), visibility: S,
          ...(x instanceof ArrayBuffer ? { buffer: {} } : x instanceof GPUSampler ? { sampler: {} } : { texture: {} }) })) }));
        const pipe = dev.createRenderPipeline({ layout: dev.createPipelineLayout({ bindGroupLayouts: layouts }), vertex: { module: mod[0], entryPoint: 'main', buffers: [{ arrayStride: 8, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }] }] },
          fragment: { module: mod[1], entryPoint: 'main', targets: [{ format: 'rgba16float' }] } });
        const rp = enc.beginRenderPass({ colorAttachments: [{ view: have[p.target].createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
        rp.setPipeline(pipe); rp.setVertexBuffer(0, vb);
        for (const [g, layout] of layouts.entries()) rp.setBindGroup(g, dev.createBindGroup({ layout, entries: Object.entries(groups[g] ?? {}).map(([b, r]) => {
          if (!(r instanceof ArrayBuffer)) return { binding: Number(b), resource: r };
          const buf = dev.createBuffer({ size: r.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); dev.queue.writeBuffer(buf, 0, r);
          return { binding: Number(b), resource: { buffer: buf } };
        }) }));
        rp.draw(3); rp.end();
      }
      const back = dev.createBuffer({ size: W * H * 8, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      enc.copyTextureToBuffer({ texture: have[''] }, { buffer: back, bytesPerRow: W * 8 }, [W, H]);
      dev.queue.submit([enc.finish()]);
      const err = await dev.popErrorScope(); if (err) throw new Error(`${t.file}: ${err.message}`);
      await back.mapAsync(GPUMapMode.READ);
      return Float32Array.from(new Uint16Array(back.getMappedRange()), unhalf);
    };
    return { name: `WebGPU, ${ad.info.vendor} ${ad.info.architecture} ${ad.info.description || ad.info.device || ''}`.trim(), run };
  }

  (async () => {
    const post = (o) => fetch('/done', { method: 'POST', body: JSON.stringify(o) });
    try {
      const techs = await (await fetch('/techs')).json(), rows = [];
      for (const make of [webgl2, webgpu]) {
        const api = await make(); if (!api) { rows.push({ api: make.name, missing: true }); continue; }
        for (const t of techs) for (const front of [true, false]) {
          const clean = await api.run(t, picture(null, false), front);
          const plain = picture(null, false).colour;
          let sum = 0, changed = 0; // changed: the pass did something at all
          for (let i = 0; i < clean.length; i++) { sum = (Math.imul(sum, 31) + (new Uint32Array(clean.buffer, i * 4, 1)[0] >>> 13)) >>> 0; if (i % 4 < 3 && Math.abs(clean[i] - unhalf(plain[i])) > 0.004) changed++; }
          rows.push({ api: api.name, file: t.file, guarded: t.guarded, front, spot: 'none', sum, changed });
          for (const [spot, bad, inSky] of [['NaN on the land', NaN, false], ['infinite on the land', Infinity, false], ['NaN in the sky', NaN, true]]) {
            const pic = picture(bad, inSky), px = await api.run(t, pic, front);
            let none = 0, black = 0, other = 0, reach = 0;
            for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
              const i = (y * W + x) * 4, d = Math.max(Math.abs(x - pic.spot[0]), Math.abs(y - pic.spot[1]));
              if (d <= 4) continue;
              const v = [px[i], px[i + 1], px[i + 2]], c = [clean[i], clean[i + 1], clean[i + 2]];
              if (v.some((q) => !Number.isFinite(q))) { none++; reach = Math.max(reach, d); } else if (v.every((q) => q === 0)) black++;
              else if (v.some((q, k) => Math.abs(q - c[k]) > 0.02 * Math.max(c[k], 0.05))) { other++; reach = Math.max(reach, d); }
            }
            rows.push({ api: api.name, file: t.file, guarded: t.guarded, front, spot, none, black, other, reach });
          }
        }
      }
      await post({ rows, ua: navigator.userAgent });
    } catch (e) { await post({ fatal: String(e && e.stack || e) }); }
  })();
}

const techs = await techniques();
let chrome = null, profile = '';
function finish(code) {
  if (chrome?.pid) try { process.kill(-chrome.pid, 'SIGKILL'); } catch { /* gone */ } // its own process group, no other browser
  setTimeout(() => { try { rmSync(profile, { recursive: true, force: true }); } catch { /* still going */ } process.exit(code); }, 1000);
}
function verdict(o) {
  if (o.fatal) { console.error(`nanpixel: ${o.fatal}`); return 2; }
  const bad = [];
  let api = '';
  console.log(/Chrome\/[\d.]+/.exec(o.ua)?.[0]);
  for (const r of o.rows) {
    if (r.missing) { bad.push(`${r.api} did not start`); continue; }
    if (r.api !== api) console.log(api = r.api);
    const who = `${r.api.slice(0, 6)} | ${r.file} | ${r.guarded ? 'as it is' : 'guard out'} | light ${r.front ? 'ahead' : 'behind'} | ${r.spot}`;
    if (r.spot === 'none') {
      const was = o.rows.find((x) => x.api === r.api && x.file === r.file && x.front === r.front && x.spot === 'none' && !x.guarded);
      console.log(`${who}: picture ${r.sum.toString(16)}, ${r.changed} values moved by the effect`);
      if (r.sum !== was.sum) bad.push(`${who}: a clean picture changes`);
      continue;
    }
    console.log(`${who}: ${r.none} pixels no number, ${r.black} black, ${r.other} others off, up to ${r.reach} away`);
    if (r.guarded && (r.none || r.black)) bad.push(`${who}: it spreads`);
    if (r.guarded && r.other && !/sky/.test(r.spot)) bad.push(`${who}: the picture beside it changes`);
    if (!r.guarded && r.file === 'godrays.omwfx' && r.none + r.black < 100) bad.push(`${who}: no band in the control: this run says nothing`);
  }
  for (const b of bad) console.log(`BAD ${b}`);
  console.log(bad.length ? `nanpixel: ${bad.length} bad` : 'nanpixel: ok');
  return bad.length ? 1 : 0;
}
const server = http.createServer((q, s) => {
  if (q.method === 'POST') {
    const parts = [];
    q.on('data', (c) => parts.push(c));
    q.on('end', () => { s.end('ok'); finish(verdict(JSON.parse(Buffer.concat(parts).toString('utf8')))); });
    return;
  }
  if (q.url === '/techs') return void s.end(JSON.stringify(techs));
  s.setHeader('content-type', 'text/html');
  s.end(q.url === '/' ? `<!doctype html><script>(${inPage})()</script>` : '');
}).listen(0, '127.0.0.1', () => {
  const root = join(homedir(), 'snap', 'chromium', 'common'); // where a snap's browser may write
  mkdirSync(root, { recursive: true });
  profile = mkdtempSync(join(root, 'nanpixel-'));
  chrome = spawn(browser, ['--headless=new', '--no-first-run', `--user-data-dir=${profile}`, ...WEBGPU_MODES[software ? 'webgpu-swiftshader' : 'webgpu-gpu'],
    `http://127.0.0.1:${server.address().port}/`], { stdio: 'ignore', detached: true });
  chrome.on('error', (e) => { console.error(`nanpixel: ${browser}: ${e.message}`); finish(2); });
  setTimeout(() => { console.error('nanpixel: no answer from the browser in 2 minutes'); finish(2); }, 120_000);
});
