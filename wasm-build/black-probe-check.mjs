#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Does black-probe.mjs name the right cause? A small WebGL2 page draws a right thing and six that are black, each by another
// fault, through a float picture as the game does; the probe looks at one of its frames. No game, a few seconds, no graphics card
// (Chrome's software drawing; --card takes the card).
//
//   node wasm-build/black-probe-check.mjs [--card] [--browser /path/to/chromium]
//
// Exit 1 when a cause is missed or a wrong one is named, a right draw is called black, or the page draws otherwise afterwards.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { BLACK_PROBE_DOC, BLACK_WATCH_DOC, blackReport, probeExpr } from './black-probe.mjs';

const argv = process.argv.slice(2), at = argv.indexOf('--browser');
const browser = at >= 0 ? argv[at + 1] : process.env.CHROME || '/snap/bin/chromium';

/** draw number -> what has to cure it (null: a right one) */
export const EXPECT = [null, /^texture normalMap$/, /^texture normalMap$/, /^vertex input aNormal$/, /^(no lamps|only lamp 0)$/, /^uniform farPlane$/, /^vertex input aNormal$/];

function page() {
  const cv = document.getElementById('canvas'), gl = cv.getContext('webgl2');
  gl.getExtension('EXT_color_buffer_float');
  const vs = `#version 300 es
    in vec4 aVertex; in vec3 aNormal; uniform vec2 offset; out vec3 n; out vec2 uv;
    void main() { gl_Position = vec4(aVertex.xy * 0.12 + offset, 0.0, 1.0); n = aNormal; uv = aVertex.xy * 0.5 + 0.5; }`;
  const fs = `#version 300 es
    precision highp float; in vec3 n; in vec2 uv; out vec4 c; uniform sampler2D normalMap; uniform sampler2D diffuseMap;
    uniform mat4 LightBuffer[8]; uniform int PointLightCount; uniform float farPlane;
    void main() {
      vec2 q = texture(normalMap, uv).xy * 2.0 - 1.0;
      vec3 v = normalize(normalize(n) + vec3(q, sqrt(1.0 - dot(q, q))));
      vec3 light = vec3(0.2) + v.z * 0.3; // (no max(): on most cards max(NaN, 0) is 0)
      for (int i = 0; i < PointLightCount; ++i) { vec3 d = LightBuffer[i][0].xyz - vec3(uv, 0.0); float l = length(d); if (l > LightBuffer[i][3].w) continue; light += LightBuffer[i][2].xyz * dot(v, d / l); }
      c = vec4(texture(diffuseMap, uv).rgb * light * (farPlane / farPlane), 1.0);
    }`;
  const pr = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); gl.attachShader(pr, x); }
  gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
  const loc = (n) => gl.getUniformLocation(pr, n);
  const chain = (fmt, src, n, byte, levels) => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST);
    for (let l = 0, s = 8; l < levels; l++, s >>= 1) gl.texImage2D(gl.TEXTURE_2D, l, fmt, s, s, 0, src, gl.UNSIGNED_BYTE, new Uint8Array(s * s * n).fill(byte));
    return t;
  };
  const good = chain(gl.RG8, gl.RG, 2, 128, 4), empty = chain(gl.RG8, gl.RG, 2, 0, 4), cut = chain(gl.RG8, gl.RG, 2, 128, 2), diffuse = chain(gl.RGBA8, gl.RGBA, 4, 200, 4);
  const P = [-1, -1, 1, -1, 1, 1, -1, 1], grid = (nz) => { // position, normal
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    const d = []; for (let i = 0; i < 4; i++) d.push(P[2 * i], P[2 * i + 1], 0, 0, nz);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3, 0, 1, 3, 1, 2, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(pr, 'aVertex'), b = gl.getAttribLocation(pr, 'aNormal');
    gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(b); gl.vertexAttribPointer(b, 3, gl.FLOAT, false, 20, 8);
    gl.bindVertexArray(null);
    return vao;
  };
  const up = grid(1), none = grid(0), stub = grid(1); // stub: normals from a buffer of one byte (what was found in the game)
  gl.bindVertexArray(stub); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, 1, gl.DYNAMIC_DRAW);
  gl.vertexAttribPointer(gl.getAttribLocation(pr, 'aNormal'), 3, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
  const lamp = (x) => [x, 0.5, 1, 1, 0, 0, 0, 0, 0.5, 0.4, 0.3, 0, 0, 0, 0, 9];
  const scene = gl.createFramebuffer(), pic = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, pic); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, cv.width, cv.height);
  gl.bindFramebuffer(gl.FRAMEBUFFER, scene); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pic, 0);
  //           normal map, shape, lamps, far
  const things = [[good, up, [0.5, 0.2], 100], [empty, up, [0.5], 100], [cut, up, [0.5], 100], [good, none, [0.5], 100], [good, up, [0.5, NaN], 100], [good, up, [0.5], 0], [good, stub, [0.5], 100]];
  window.sums = [];
  const frame = () => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene); gl.viewport(0, 0, cv.width, cv.height); gl.enable(gl.BLEND); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, cv.width, cv.height);
    gl.clearColor(0.1, 0.1, 0.2, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(pr); gl.uniform1i(loc('normalMap'), 3); gl.uniform1i(loc('diffuseMap'), 0);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, diffuse);
    things.forEach(([map, shape, lamps, far], i) => {
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, map); gl.activeTexture(gl.TEXTURE0);
      gl.uniform2f(loc('offset'), -0.84 + i * 0.28, 0); gl.uniform1f(loc('farPlane'), far); gl.uniform1i(loc('PointLightCount'), lamps.length);
      lamps.forEach((x, k) => gl.uniformMatrix4fv(loc(`LightBuffer[${k}]`), false, lamp(x)));
      gl.bindVertexArray(shape); gl.drawElements(gl.TRIANGLES, 12, gl.UNSIGNED_SHORT, 0); gl.bindVertexArray(null);
    });
    const px = new Float32Array(cv.width * cv.height * 4); gl.readPixels(0, 0, cv.width, cv.height, gl.RGBA, gl.FLOAT, px);
    let s = 0; for (let i = 0; i < px.length; i++) s = (Math.imul(s, 31) + (Number.isNaN(px[i]) ? 7 : Math.round(px[i] * 1000))) >>> 0;
    window.sums.push(s);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

async function inPage(expr) {
  const post = (o) => fetch('/done', { method: 'POST', body: JSON.stringify(o) });
  try {
    await new Promise((r) => setTimeout(r, 500));
    const before = window.sums.at(-1), found = JSON.parse(await (0, eval)(expr));
    const n = window.sums.length;
    while (window.sums.length < n + 3) await new Promise((r) => setTimeout(r, 50));
    const gl = document.getElementById('canvas').getContext('webgl2');
    // a particle system without a particle, as the engine drew it: bound, its normal switched on, asked for a buffer, and the next thing
    const system = gl.createVertexArray();
    for (const bound of [5, 0]) { gl.currentArrayBufferBinding = bound; gl.bindVertexArray(system); gl.enableVertexAttribArray(1); void gl.currentArrayBufferBinding; gl.bindVertexArray(null); }
    gl.bindVertexArray(system); gl.enableVertexAttribArray(1); void gl.currentArrayBufferBinding; gl.disableVertexAttribArray(1); gl.bindVertexArray(null); // one with particles
    await post({ watch: globalThis.__blackWatch, found, before, after: window.sums.at(-1), during: window.sums.slice(n - 2, n + 1), gone: !Object.hasOwn(gl, 'drawElements'), error: gl.getError() });
  } catch (e) { await post({ failed: String(e?.stack ?? e) }); }
}

async function main() {
  let done;
  const answer = new Promise((r) => { done = r; });
  const html = `<!doctype html><canvas id="canvas" width="640" height="360"></canvas><script>${BLACK_PROBE_DOC}${BLACK_WATCH_DOC}</script><script>(${page})();(${inPage})(${JSON.stringify(probeExpr({ points: [[0.5 - 0.42, 0.5], [0.5 + 0.42, 0.5]] }))});</script>`;
  const server = http.createServer((q, s) => {
    if (q.url === '/done') { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { s.end(); done(JSON.parse(b)); }); return; }
    if (q.url === '/') { s.setHeader('content-type', 'text/html'); s.end(html); return; }
    s.statusCode = 404; s.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const room = join(homedir(), 'opentes3-work', 'tmp-black-probe'); // a snap's Chromium sees no hidden folder and no /tmp of ours
  mkdirSync(room, { recursive: true });
  const profile = mkdtempSync(join(room, 'p-'));
  const chrome = spawn(browser, ['--headless=new', '--no-first-run', `--user-data-dir=${profile}`,
    ...(argv.includes('--card') ? ['--use-angle=gl-egl', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']), `http://127.0.0.1:${server.address().port}/`], { stdio: 'ignore' });
  const r = await Promise.race([answer, new Promise((_, no) => setTimeout(() => no(new Error('no answer in 90 s')), 90_000))]).finally(() => { chrome.kill(); server.close(); });
  await new Promise((r2) => setTimeout(r2, 800));
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  if (r.failed) throw new Error(r.failed);
  console.log(blackReport(r.found).join('\n'));
  const wrong = [];
  const black = new Map(r.found.black.map((b) => [b.draw, b]));
  EXPECT.forEach((want, i) => {
    const b = black.get(i + 1), cures = b?.tried?.filter((t) => t.cures).map((t) => t.what) ?? [];
    if (!want) { if (b) wrong.push(`draw ${i + 1} is right and was called black`); return; }
    if (!b) wrong.push(`draw ${i + 1} is black and was not seen`);
    else if (!cures.length || !cures.every((c) => want.test(c))) wrong.push(`draw ${i + 1}: ${want} should cure it, found: ${cures.join(', ') || 'nothing'}`);
  });
  if (r.found.black.length !== 6) wrong.push(`${r.found.black.length} black draws, not 6`);
  const stub = black.get(7)?.full.vertices.find((v) => v.name === 'aNormal');
  if (stub?.bufferBytes !== 1 || !/BEYOND/.test(stub.problem ?? '')) wrong.push(`the one-byte buffer is not told: ${JSON.stringify(stub)}`);
  const wrote = r.found.writers.map((w) => w.filter((x) => x.now !== 'light').map((x) => x.draw).join());
  if (wrote[0] !== '' || wrote[1] !== '7') wrong.push(`from the picture's side: draws ${JSON.stringify(wrote)} made the two points black, not none and 7`);
  if (r.found.errors.length || r.found.glError || r.error) wrong.push(`errors: ${r.found.errors.join(' | ')} ${r.found.glError ?? ''} ${r.error}`);
  if (r.before !== r.after || r.during.some((s) => s !== r.before)) wrong.push(`the page draws otherwise during or after the look: ${r.before}, ${r.during}, ${r.after}`);
  if (JSON.stringify(r.watch) !== '{"fromMemory":3,"left":2,"leftBare":1,"tied":1}') wrong.push(`the watch counted ${JSON.stringify(r.watch)}`);
  if (!r.gone) wrong.push('the probe left its own draw calls behind');
  for (const w of wrong) console.log(`WRONG: ${w}`);
  console.log(wrong.length ? 'FAIL' : 'PASS');
  process.exitCode = wrong.length ? 1 : 0;
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
