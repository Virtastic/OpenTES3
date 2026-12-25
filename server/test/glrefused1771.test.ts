// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1771: a draw that WebGL2 refuses was heard by nobody. The page's half (index.html GLREFUSED over a context that keeps an
// error until it is read, as the browser does) and the harness's (gpu-modes.mjs refusedDraws, pictureVerdict, flatRun).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..'), PAGE = join(ROOT, 'play', 'index.html'), MODES = join(ROOT, 'wasm-build', 'gpu-modes.mjs');
const html = existsSync(PAGE) ? readFileSync(PAGE, 'utf8') : '';
const page = { skip: !html && 'play/ is not in this build context' }, harness = { skip: !existsSync(MODES) && 'wasm-build/ is not in this build context' };
type Any = any;

function game() {
  const m = /\/\*GLREFUSED\*\/([\s\S]*?)\/\*END GLREFUSED\*\//.exec(html);
  assert.ok(m, 'the GLREFUSED block is gone');
  let now = 1000;
  const set = new Set<number>(), said: string[] = [], c = { asks: 0, draws: 0, drawn: 0, wait: 0 };
  const ctx: Any = {
    CURRENT_PROGRAM: 1, ACTIVE_UNIFORMS: 2, refuses: (_n: number) => false,
    getError() { c.asks++; now += c.wait; const e = [...set][0] ?? 0; set.delete(e); return e; },
    drawElements() { c.draws++; if (ctx.refuses(c.draws)) set.add(0x502); else c.drawn++; },
    getParameter: () => ({}), getProgramParameter: () => 2, getActiveUniform: (_p: unknown, i: number) => ({ type: i ? 0x8B62 : 0x8B5E }),
  };
  const g = (new Function(m[1]! + '; return omwGlRefusedNew;')() as Any)((t: string) => said.push(t), () => now);
  const own = ctx.drawElements;
  g.install(ctx);
  const frame = (n = 100) => { const end = g.frame(c.draws); for (let i = 0; i < n; i++) ctx.drawElements(); if (end) end(); now += 16; };
  return { g, ctx, c, set, said, own, frame, run: (s: number, n?: number) => { for (const till = now + s * 1000; now < till;) frame(n); } };
}

test('1771: a healthy game is asked once each 5 s and nothing is said', page, () => {
  const p = game();
  p.run(60);
  assert.ok(p.c.asks >= 11 && p.c.asks <= 13, `${p.c.asks} asks in a minute`);
  assert.equal(p.g.count(), 0);
  p.set.add(0x500); p.run(6); // INVALID_ENUM: a call that changed nothing
  assert.equal(p.g.count(), 0);
  assert.deepEqual(p.said, []);
});

test('1771: a machine whose GPU process is behind is asked every 30 s, and nothing is missed for it', page, () => {
  const p = game();
  p.c.wait = 40;
  p.run(1);
  p.ctx.refuses = () => true; p.frame(1); p.ctx.refuses = () => false;
  p.run(120);
  assert.ok(p.c.asks <= 60, `${p.c.asks} asks in two minutes, the close look included`);
  assert.equal(p.g.count(), 1);
});

test('1771: refused draws are heard at the next look, counted, and told once with their share', page, () => {
  const p = game();
  p.run(7);
  p.ctx.refuses = (n: number) => n % 4 !== 0;
  p.run(6);
  assert.equal(p.g.count(), 1);
  assert.equal(p.said.length, 1);
  assert.match(p.said[0]!, /^\[gl\] refused: 0x502, \d+ of 2[45] draws looked at, first drawElements 0x502 shadow=1, 100 draws a frame, look \d+$|^\[gl\] refused: 0x502, \d+ of 24 draws/);
  assert.equal(p.ctx.drawElements, p.own, 'the draws are the context\'s own again');
  const asks = p.c.asks;
  p.run(60);
  assert.equal(p.said.length, 1, 'once');
  assert.ok(p.g.count() >= 12, 'every look counts');
  assert.ok(p.c.asks - asks <= 30, `${p.c.asks - asks} asks in the minute after it`);
  p.run(600);
  assert.equal(p.said.length, 2, 'and once more after ten minutes');
});

test('1771: one refused draw between two looks is enough, and the engine\'s own question does not take it away', page, () => {
  const p = game();
  p.run(1);
  p.ctx.refuses = (n: number) => n === p.c.draws; p.frame(1); p.ctx.refuses = () => false;
  assert.equal(p.ctx.getError(), 0x502, 'the engine still gets its answer');
  p.run(6);
  assert.equal(p.g.count(), 1);
});

test('1771: the page asks before a frame, counts it in gpuErr, and tells it from every kind of start', page, () => {
  srcMatch(html, /if \(this\.id === 'canvas'\) window\.__omwGlRefused\.install\(ctx\)/);
  assert.ok(html.indexOf('glr && glr.frame(') < html.indexOf('Module._omw_pump_frame) Module._omw_pump_frame()'));
  srcMatch(html, /chosen !== 'webgpu'\) window\.__omwRenderer\.gpuErr = glr\.count\(\)/);
  srcMatch(html, /\(renderer\|compressed texture formats\|refused\): /);
  const fn = /\n function omwRendererTelemetry\(r\)\{[\s\S]*?\n \}\n/.exec(html)![0];
  const tel = new Function('omwToken', fn + 'return omwRendererTelemetry;')((x: string) => x) as (r: Any) => string;
  assert.equal(tel({ chosen: 'webgl2', source: 'default', gpuErr: 0 }), '');
  assert.equal(tel({ chosen: 'webgl2', source: 'default', gpuErr: 3 }), ' renderer=webgl2 rAsk=default gpuErr=3');
});

const REAL = '[log] [.WebGL-0x10740038bc00] GL_INVALID_OPERATION: glDrawElements: Mismatch between texture format and sampler type (signed/unsigned/float/shadow).';
test('1771: the harness fails a run for a refused draw on either renderer, and for nothing else', harness, async () => {
  const m: Any = await import(pathToFileURL(MODES).href);
  const of = (...logs: string[]) => m.refusedDraws([{ name: 'a', logs }]);
  assert.equal(of(REAL, REAL.replace('10740038bc00', '1'), 'x'), 'a: GL_INVALID_OPERATION: glDrawElements: Mismatch between texture format and sampler type (signed/unsigned/float/shadow). (x2)');
  assert.match(of('[warning] [gl] refused: 0x502, 20 of 24 draws looked at'), /^a: \[gl\] refused: /);
  assert.match(of('[log] WebGL: INVALID_OPERATION: drawElements: no valid shader program in use'), /drawElements/);
  assert.match(of('[log] [gpu] error type=2: bad bind group'), /bad bind group/);
  assert.equal(of('[log] [gpu] error type=2: [Buffer "omw-gpu-time-read"] used in submit while mapped.'), '', 'known, with a ticket');
  // OT3-3276: the four draws of each page load on the hidden WebGL2 context of a WebGPU page.
  const arr = REAL.replace('glDrawElements', 'glDrawArrays');
  const on = (chosen: string, l: string[]) => m.refusedDraws([{ name: 'a', renderer: { asked: 'webgpu', chosen }, logs: l }]);
  assert.equal(on('webgpu', Array(8).fill(arr)), '');
  assert.match(on('webgpu', Array(m.HIDDEN_GL_DRAWS + 1).fill(arr)), /glDrawArrays/, 'too many');
  assert.match(on('webgl2', [arr]), /glDrawArrays/, 'a client that fell back to WebGL2');
  assert.match(on('webgpu', [REAL]), /glDrawElements/, 'any other draw');
  assert.match(on('webgpu', [arr, '[log] [gpu] error type=2: bad bind group']), /^a: \[gpu\] error type=2: bad bind group \(x1\)$/);
  assert.equal(of('[log] WebGL: INVALID_OPERATION: texImage2D: a buffer is bound to PIXEL_UNPACK_BUFFER', '[log] WebGL: INVALID_ENUM: enable: invalid capability', '[log] [gl] renderer: x'), '');
});

test('1771: three flat outdoor pictures in a row, and the honest flat ones do not count', harness, async () => {
  const m: Any = await import(pathToFileURL(MODES).href);
  const pose = (z: number, pitch: number) => JSON.stringify({ z, cam: { pitch } });
  const v = (o: Any = {}, s: Any = {}) => m.pictureVerdict({ range: 12, lum: 93, up: true, ...o, state: { cell: '-2,-9', uiMode: 'none', skyWeather: '{"current":4}', pose: pose(200, 0.1), ...s } });
  // s1481's own six pictures on WebGL2 in the rain (range, brightness), and the same six on WebGPU.
  const gl = [[6, 105], [9, 100], [184, 64], [12, 93], [20, 88], [2, 89]].map(([range, lum]) => v({ range, lum }));
  assert.deepEqual(gl, ['flat', 'flat', 'ok', 'flat', 'flat', 'flat']);
  assert.equal(m.flatRun(gl), 3);
  assert.equal(m.flatRun([191, 194, 192, 207, 130, 121].map((range) => v({ range }))), 0);
  assert.equal(v({ range: 27, lum: 20 }), 'ok', 'a moonless night');
  assert.equal(v({ range: 0, lum: 0 }), 'flat', 'a black screen');
  assert.equal(v({ up: false }), 'loading');
  assert.equal(v({}, { cell: 'Addamasartus' }), 'indoors');
  assert.equal(v({}, { uiMode: 'Travel' }), 'menu');
  for (const w of [6, 7, 9]) assert.equal(v({}, { skyWeather: `{"current":${w}}` }), 'storm');
  assert.equal(v({}, { pose: pose(-300, 0) }), 'water');
  assert.equal(v({}, { pose: pose(200, -0.9) }), 'looks up or down');
  assert.equal(m.flatRun(['flat', 'menu', 'flat', 'storm']), 2);
  const h = readFileSync(join(ROOT, 'wasm-build', 'mp-harness.mjs'), 'utf8');
  srcMatch(h, /if \(refused && !gpuErrorsAllowed\) err = new Error/);
  srcMatch(h, /else if \(flat && !flatAllowed\) err = new Error/);
  assert.equal(h.match(/ judgePicture\(shot\.data\);/g)?.length, 2, 'every picture of a client is judged');
});
