// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-811: LAND DRAWN BLACK. s989 on b7c67860 (WebGL2 on ANGLE/Mesa, Arc A750, tier high, noon,
// Clear) drew stretches of land around Balmora pure (0,0,0), with lit rocks, trees and a bridge
// standing on them and the fog fading over their tops: 2.9% of the east-bank view, 2.4% of the
// rooftops view, 1.0% of the street view. 0ed264dd's s992 (night) drew the same black shape at the
// same street spot, so it is deterministic; the WebGPU pass drew that land lit. The client logs said
// nothing about terrain. Black before the fog means a diffuse texel of zero (a terrain composite map
// never rendered, rendered black, or with zero mips) or zero lighting (vertex colours or normals);
// the retail LAND around Balmora has neither dark colours (none under 45) nor zero normals, and its
// land textures are ordinary 256x256 DXT1 with six stored mips (the black hills and the lit ones use
// the same format), so data was ruled out offline.
//
// What this commit adds, pinned here without a browser:
//  1. the scenario check: image-diff.mjs blackLand (share of exact-black pixels above the HUD),
//     carried on every s989 shot and failed in abVerdict with the engine's composite-map counts;
//  2. the engine's composite-map checks (web only): counters published as
//     globalThis.__omwCompositeStats, a once-per-map "[terrain] composite map ..." line when a map a
//     chunk draws was never rendered, lost its texture, has no passes or an incomplete framebuffer,
//     and, behind [Terrain] web composite check (?terraindiag=1, which s989 sets on its WebGL2
//     client), a readback of each finished map (a row of level 0 and its 1x1 top mip) that logs a
//     black one with what its passes sampled and renders it once more;
//  3. a fix of an upstream hole: an immediate compile that could not finish (its framebuffer
//     incomplete) was dropped from the queue for good, so its chunk sampled an empty texture;
//  4. a chunk built with a quarter of its vertex colours black or its normals degenerate is logged.
// Skips the parts whose directories the peer image does not carry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const WB = join(ROOT, 'wasm-build');
const TERRAIN = join(ROOT, 'openmw', 'components', 'terrain');
const wb = existsSync(join(WB, 'image-diff.mjs')) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const engine = existsSync(join(TERRAIN, 'compositemaprenderer.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

/** A width x height RGBA frame filled with `fill`, then `paint(x, y)` -> [r, g, b] where it returns one. */
function frame(width: number, height: number, fill: number[], paint?: (x: number, y: number) => number[] | null) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = (paint && paint(x, y)) || fill;
      const o = (y * width + x) * 4;
      data[o] = c[0]!; data[o + 1] = c[1]!; data[o + 2] = c[2]!; data[o + 3] = 255;
    }
  }
  return { width, height, data };
}

test('OT3-811 blackLand: a black stretch of land above the HUD is flagged; a dark night or the HUD\'s black boxes are not', wb, async () => {
  const d: Any = await import(join(WB, 'image-diff.mjs'));
  const W = 320, H = 160; // the shots' aspect, small
  // The rooftops view: a hill of exact black (2.4% of the frame) in a lit scene.
  const hill = frame(W, H, [120, 110, 90], (x, y) => (x >= 130 && x < 190 && y >= 30 && y < 50 ? [0, 0, 0] : null));
  const v = d.blackLand(hill);
  assert.equal(v.black, true);
  assert.equal(v.pixels, 58 * 18); // OT3-811 solid patch: only pixels whose 3x3 is all black count
  assert.ok(v.share > 0.02 && v.share < 0.04, `share ${v.share}`);
  // A night street (s992 at night): very dark, with the scattered exact-black texels a real night
  // shot has (0.15% at most), but no black stretch.
  const night = frame(W, H, [3, 4, 9], (x, y) => ((x * 7 + y * 13) % 701 === 0 ? [0, 0, 0] : null));
  assert.equal(d.blackLand(night).black, false, `night share ${d.blackLand(night).share}`);
  // The HUD's black boxes sit in the bottom fifth: outside the measured band.
  const hud = frame(W, H, [120, 110, 90], (x, y) => (y >= Math.ceil(H * 0.8) && x < 60 ? [0, 0, 0] : null));
  assert.equal(d.blackLand(hud).pixels, 0);
  assert.equal(d.blackLand(hud).black, false);
  // The threshold: 0.5% of the band.
  const band = Math.floor(H * 0.78) * W;
  // A solid block of k x k black: (k-2)^2 pixels count.
  const block = (k: number) => frame(W, H, [120, 110, 90], (x, y) => (x >= 10 && x < 10 + k && y >= 10 && y < 10 + k ? [0, 0, 0] : null));
  const kFor = (share: number) => Math.round(Math.sqrt(band * share)) + 2;
  assert.equal(d.blackLand(block(kFor(0.004))).black, false);
  assert.equal(d.blackLand(block(kFor(0.006))).black, true);
  // One off in a channel is not exact black (a fogged or lit texel).
  assert.equal(d.blackLand(frame(W, H, [0, 0, 1])).black, false);
});

test('OT3-811 blackLand solid patch: canopy speckle (s992 on 4af9ae17) passes, a solid stretch fails, edges are safe', wb, async () => {
  const d: Any = await import(join(WB, 'image-diff.mjs'));
  const W = 320, H = 160;
  const band = Math.floor(H * 0.78) * W;
  // Scattered single black pixels at ~2% of the band (every 50th pixel, never touching): 0%.
  const speckle = frame(W, H, [8, 10, 6], (x, y) => ((y * W + x) % 50 === 0 && y < H * 0.78 ? [0, 0, 0] : null));
  let raw = 0;
  for (let i = 0; i < band; i++) if (speckle.data[i * 4] === 0 && speckle.data[i * 4 + 1] === 0 && speckle.data[i * 4 + 2] === 0) raw++;
  assert.ok(raw / band > 0.019, `raw speckle share ${raw / band}`);
  const s = d.blackLand(speckle);
  assert.equal(s.pixels, 0);
  assert.equal(s.share, 0);
  assert.equal(s.black, false); // the old per-pixel count read 2% and failed here
  // A solid 40x40 black patch: 38*38 = 1444 of 39680 = 3.6% > 0.5%.
  const patch = frame(W, H, [120, 110, 90], (x, y) => (x >= 100 && x < 140 && y >= 40 && y < 80 ? [0, 0, 0] : null));
  const p = d.blackLand(patch);
  assert.equal(p.pixels, 38 * 38);
  assert.equal(p.black, true);
  // Edges: an all-black frame does not read outside the buffer and counts the interior of the band.
  const all = frame(W, H, [0, 0, 0]);
  const a = d.blackLand(all);
  const rows = Math.floor(H * 0.78);
  assert.equal(a.pixels, (rows - 2) * (W - 2));
  assert.equal(a.black, true);
  // A patch flush with the top-left corner still counts its inner pixels; tiny frames do not throw.
  const corner = frame(W, H, [120, 110, 90], (x, y) => (x < 60 && y < 60 ? [0, 0, 0] : null));
  assert.equal(d.blackLand(corner).pixels, 58 * 58);
  assert.equal(d.blackLand(frame(2, 2, [0, 0, 0])).pixels, 0);
  // Pairs and 2x2 clumps (dense speckle) are not solid either.
  const clumps = frame(W, H, [8, 10, 6], (x, y) => (x % 4 < 2 && y % 4 < 2 ? [0, 0, 0] : null));
  assert.equal(d.blackLand(clumps).black, false);
});

test('OT3-811 abVerdict: a shot with black land fails, with the engine\'s composite-map counts', wb, async () => {
  const r: Any = await import(join(WB, 'renderer-ab.mjs'));
  const shot = (spot: string, share: number, composite: Any = null) => ({
    spot, scene: { scene: true, colours: 340, dominant: 0.2, meanLum: 90 },
    blackLand: { share, pixels: Math.round(share * 631_000), black: share > 0.005 }, composite,
  });
  const counts = { added: 412, compiled: 398, skipped: 0, fboIncomplete: 0, noPasses: 0, checked: 398, black: 3, blackMips: 0, retried: 3, lost: 0, drawnUnrendered: 0 };
  const gl = { renderer: { chosen: 'webgl2' }, boot: { firstFrameS: 15 }, frameMs: Array(300).fill(22),
    shots: [shot('river', 0), shot('rooftops', 0.0239, counts), shot('street', 0.0101)] };
  const gpu = { renderer: { chosen: 'webgpu' }, boot: { firstFrameS: 17 }, frameMs: Array(300).fill(20), shots: [shot('rooftops', 0.0004)] };
  const v = r.abVerdict({ machine: 'arc', scenes: [{ scene: 'Balmora', runs: { webgl2: gl, webgpu: gpu }, parity: [] }] });
  assert.equal(v.pass, false);
  assert.deepEqual(v.failures, [
    'Balmora webgl2 rooftops: black land (OT3-811): 2.4% of the frame above the HUD is pure black; composite maps: 398 rendered, 3 read black, 0 with black mips, 0 lost, 0 drawn unrendered, 0 skipped, 0 incomplete',
    'Balmora webgl2 street: black land (OT3-811): 1% of the frame above the HUD is pure black; no composite-map counts from the engine',
  ]);
  // No black land, no line (a shot from before the check carries no blackLand at all).
  const clean = { ...gl, shots: [shot('river', 0.0011), { spot: 'old', scene: { scene: true, colours: 300, dominant: 0.2, meanLum: 80 } }] };
  assert.deepEqual(r.abVerdict({ machine: 'arc', scenes: [{ scene: 'Balmora', runs: { webgl2: clean }, parity: [] }] }).failures, []);
});

test('OT3-811 s989 wiring: the WebGL2 client boots with ?terraindiag=1, every shot is checked for black land and carries the counts', wb, () => {
  const src = readFileSync(join(WB, 'mp-scenarios', 's989-renderer-ab.mjs'), 'utf8');
  srcMatch(src, /import \{ blackLand,[^}]*\} from '\.\.\/image-diff\.mjs'/);
  srcMatch(src, /renderer === 'webgl2' && TERRAINDIAG \? '&terraindiag=1' : ''/);
  srcMatch(src, /const TERRAINDIAG = process\.env\.MEASURE_AB_TERRAINDIAG !== '0';/);
  srcMatch(src, /const black = blackLand\(shotImg\);/);
  srcMatch(src, /globalThis\.__omwCompositeStats/);
  srcMatch(src, /run\.shots\.push\(\{ spot: v\.name, png, scene: stats, [^\n]*, dead, blackLand: black, composite,/);
});

test('OT3-811 s992 wiring: every walk shot is checked for black land and fails the walk', wb, () => {
  const src = readFileSync(join(WB, 'mp-scenarios', 's992-webgpu-walk.mjs'), 'utf8');
  srcMatch(src, /import \{ blackLand,[^}]*\} from '\.\.\/image-diff\.mjs'/);
  srcMatch(src, /const black = blackLand\(shotImg\);/);
  srcMatch(src, /if \(black\.black\) failures\.push\(`\$\{v\.name\}: black land \(OT3-811\)/);
});

function body(src: string, from: string, to: string): string {
  const at = src.indexOf(from);
  const end = src.indexOf(to, at + from.length);
  assert.ok(at >= 0 && end > at, `${from} .. ${to}`);
  return src.slice(at, end);
}

test('OT3-811 an immediate composite compile that did not finish goes back to the queue instead of being dropped', engine, () => {
  const src = readFileSync(join(TERRAIN, 'compositemaprenderer.cpp'), 'utf8');
  const draw = body(src, 'void CompositeMapRenderer::drawImplementation(', 'void CompositeMapRenderer::compile(');
  const immediate = body(draw, 'while (!mImmediateCompileSet.empty())', 'const auto deadline');
  // The old loop compiled and forgot: a map whose framebuffer was incomplete never rendered.
  srcMatch(immediate, /compile\(\*node, renderInfo\);\s*mMutex\.lock\(\);[\s\S]*if \(node->mCompiled < node->mDrawables\.size\(\)\)\s*mCompileSet\.insert\(node\);/);
});

test('OT3-811 the composite-map checks: skipped, rendered, read back behind the setting, mips probed, counts published', engine, () => {
  const src = readFileSync(join(TERRAIN, 'compositemaprenderer.cpp'), 'utf8');
  const compile = body(src, 'void CompositeMapRenderer::compile(', 'void CompositeMapRenderer::setMinimumTimeAvailableForCompile');
  // A map marked done unused says so if a chunk ever draws it.
  srcMatch(compile, /referenceCount\(\) <= 1\)\s*\{\s*compositeMap\.mCompiled = compositeMap\.mDrawables\.size\(\);\s*#ifdef __EMSCRIPTEN__\s*compositeMap\.mSkipped = true;/);
  // A WebGPU-recorded map is out of the GL checks: marked as reported in any case, then away, before the first GL call. What else stands
  // there (OT3-1526: whether the map still waits, localmaponce.test.ts) does not matter here.
  const hook = /#ifdef OMW_WEBGPU\s*if \(WebGpu::compileCompositeMap\(compositeMap, renderInfo\)\)\s*\{([^{}]*)\}\s*#endif/.exec(compile);
  assert.ok(hook, 'WebGPU takes the map in a block of its own');
  const block = hook[1]!.replace(/\/\/.*$/gm, '');
  const steps = block.split(';').map((x) => x.trim()).filter(Boolean);
  assert.ok(steps.includes('compositeMap.mReported = true'), 'a map WebGPU took is out of the GL checks');
  assert.equal(steps.at(-1), 'return', 'and nothing below is done with it');
  assert.equal(block.split(/\breturn\b/).length - 1, 1, 'one way out');
  assert.ok(!block.includes('#'), 'in every build');
  const firstGl = compile.search(/\bmFBO\b|\bext->|\bgl[A-Z]\w*\(/);
  assert.ok(firstGl > hook.index + hook[0].length, 'before the first GL call');
  // The texture object drawn into is recorded once the map is complete.
  srcMatch(compile, /compositeMap\.mRenderedTextureObject = to;\s*compositeMap\.mRenderedTextureId = to->id\(\);/);
  // The readback only with the setting, while the map's own framebuffer is the read target, and
  // before the default framebuffer is bound again.
  const read = compile.indexOf('glReadPixels(0, height / 2, width, 1');
  assert.ok(read > 0);
  assert.ok(compile.lastIndexOf('ext->glBindFramebuffer(GL_READ_FRAMEBUFFER_EXT, mFBO->getHandle(contextID));', read) > 0);
  assert.ok(read < compile.indexOf('ext->glBindFramebuffer(GL_FRAMEBUFFER_EXT, fboId);\n\n#ifdef __EMSCRIPTEN__\n        // OT3-917'));
  srcMatch(compile, /if \(complete && check && compositeMap\.mRenderedTextureId != 0\)/);
  srcMatch(src, /static const bool on = Settings::terrain\(\)\.mWebCompositeCheck;/);
  // Passes are kept while the readback is on, so a black map can render once more.
  srcMatch(compile, /if \(!check\)\s*compositeMap\.mDrawables\[i\] = nullptr;/);
  srcMatch(compile, /renderAgain = compositeMap\.mRetries == 0;/);
  srcMatch(compile, /if \(renderAgain\)\s*\{[\s\S]*compositeMap\.mCompiled = 0;[\s\S]*\}\s*else if \(complete\)\s*compositeMap\.mDrawables = /);
  // The mips are probed after OT3-917's regeneration, and only when that ran.
  const gen = compile.indexOf('ext->glGenerateMipmap(GL_TEXTURE_2D);');
  const probe = compile.indexOf('glReadPixels(0, 0, 1, 1');
  assert.ok(gen > 0 && probe > gen, 'the 1x1 top mip is read after the chain is generated');
  srcMatch(compile, /if \(complete && !renderAgain\s*&& compositeMap\.mTexture->getFilter/);
  // The counters reach the page.
  srcMatch(src, /globalThis\.__omwCompositeStats = s;/);
  for (const k of ['added', 'compiled', 'skipped', 'fboIncomplete', 'noPasses', 'checked', 'black', 'blackMips', 'retried', 'lost', 'drawnUnrendered']) {
    srcMatch(src, new RegExp(`s\\.${k} = \\$\\d+;`), k);
  }
  // The cull check: the map was rendered into the texture the chunk samples.
  const check = body(src, 'void checkCompositeMapDrawn(CompositeMap& map, unsigned int contextID)', 'CompositeMapRenderer::CompositeMapRenderer()');
  srcMatch(check, /if \(map\.mSkipped\)/);
  srcMatch(check, /if \(map\.mCompiled == 0 \|\| !map\.mDrawables\.empty\(\)\)\s*return;/);
  srcMatch(check, /to != map\.mRenderedTextureObject \|\| to->id\(\) != map\.mRenderedTextureId/);
});

test('OT3-811 the chunk side: the main-camera cull checks its map, composite maps know their chunk, dark vertices are logged', engine, () => {
  const td = readFileSync(join(TERRAIN, 'terraindrawable.cpp'), 'utf8');
  const cull = body(td, 'void TerrainDrawable::cull(', 'void TerrainDrawable::createClusterCullingCallback');
  const shadow = cull.indexOf('if (shadowcam)');
  const chk = cull.indexOf('checkCompositeMapDrawn(*mCompositeMap');
  assert.ok(shadow > 0 && chk > shadow, 'after the shadow camera has returned: the shadow map samples no composite map');
  assert.ok(chk > cull.indexOf('mCompositeMapRenderer->setImmediate(mCompositeMap);'), 'after it was put first in the queue');
  const cm = readFileSync(join(TERRAIN, 'chunkmanager.cpp'), 'utf8');
  srcMatch(cm, /compositeMap->mCenter = chunkCenter;[^\n]*\n\s*compositeMap->mSize = chunkSize;/);
  srcMatch(cm, /fillVertexBuffers\([^)]*\);\s*#ifdef __EMSCRIPTEN__\s*reportDarkVertices\(chunkSize, chunkCenter, \*normals, \*colors\);/);
  const hpp = readFileSync(join(TERRAIN, 'compositemaprenderer.hpp'), 'utf8');
  for (const f of ['osg::Vec2f mCenter;', 'float mSize = 0.f;', 'const void* mRenderedTextureObject = nullptr;', 'unsigned int mRenderedTextureId = 0;', 'bool mSkipped = false;', 'bool mReported = false;']) {
    assert.ok(hpp.includes(f), f);
  }
});

test('OT3-811 [Terrain] web composite check is a real engine setting, off by default', engine, () => {
  const cat = readFileSync(join(ROOT, 'openmw', 'components', 'settings', 'categories', 'terrain.hpp'), 'utf8');
  srcMatch(cat, /SettingValue<bool> mWebCompositeCheck\{ mIndex, "Terrain", "web composite check" \};/);
  const cfg = readFileSync(join(ROOT, 'openmw', 'files', 'settings-default.cfg'), 'utf8');
  const terrain = body(cfg, '[Terrain]', '\n[');
  srcMatch(terrain, /\nweb composite check = false\n/);
});

test('OT3-811 review: a composite map that made no progress waits for the next frame instead of holding the timed loop', engine, () => {
  const src = readFileSync(join(TERRAIN, 'compositemaprenderer.cpp'), 'utf8');
  const start = src.indexOf('std::chrono::duration<double>(availableTime)');
  const loop = src.slice(start, src.indexOf('mTimer.setStartTick();', start));
  srcMatch(loop, /const size_t before = node->mCompiled;/);
  srcMatch(loop, /if \(node->mCompiled > before\)\s*\n\s*mCompileSet\.insert\(node\);\s*\n\s*else\s*\n\s*stalled\.push_back\(node\);/);
  srcMatch(loop, /for \(auto& node : stalled\)\s*\n\s*mCompileSet\.insert\(node\);/, 'stalled maps go back after the loop');
});

// THE ROOT CAUSE (s989 on 1d7e11cf: 58 composite maps rendered on WebGL2, 58 read black, one-pass maps
// with no blendmap too, GL error 0x0; WebGPU drew the same maps). The web build forces VAOs on
// (osg-emscripten.patch), and with VAOs Geometry::drawImplementation sets its arrays only into the
// CURRENT VertexArrayState and only while it requires them; compile() runs inside the renderer's own
// Drawable::draw, whose VAS stops requiring arrays after the renderer's first (empty) draw, so every
// pass drew with no vertex arrays. Each pass now goes through Drawable::draw (its own VAO, as a
// RenderLeaf draws), the renderer's VAO is bound again after the passes, and desktop keeps
// upstream's drawImplementation call.
test('OT3-811 root cause: on the web each composite pass draws through Drawable::draw (its own VAO), desktop unchanged', engine, () => {
  const src = readFileSync(join(TERRAIN, 'compositemaprenderer.cpp'), 'utf8');
  const compile = body(src, 'void CompositeMapRenderer::compile(', 'void CompositeMapRenderer::setMinimumTimeAvailableForCompile');
  const loop = body(compile, 'for (size_t i = compositeMap.mCompiled; i < compositeMap.mDrawables.size(); ++i)', 'const bool complete =');
  srcMatch(loop, /glViewport\([^;]*;\s*#ifdef __EMSCRIPTEN__[\s\S]*?\n\s*drw->draw\(renderInfo\);\s*#else\s*drw->drawImplementation\(renderInfo\);\s*#endif/,
    'web: Drawable::draw; desktop: drawImplementation as upstream');
  srcNoMatch(loop.replace(/#else[\s\S]*?#endif/, ''), /drw->drawImplementation\(renderInfo\)/, 'no bare drawImplementation on the web');
  // After the passes, OSG's current VAS gets its VAO bound again.
  const after = loop.indexOf('if (osg::VertexArrayState* vas = state.getCurrentVertexArrayState())');
  assert.ok(after > loop.lastIndexOf('++compositeMap.mCompiled;'), 'the renderer VAO is rebound after the loop');
  srcMatch(loop, /if \(osg::VertexArrayState\* vas = state\.getCurrentVertexArrayState\(\)\)\s*state\.bindVertexArrayObject\(vas\);\s*#endif/);
  srcMatch(src, /#include <osg\/VertexArrayState>/);
  // The premise in the OSG patch: VAOs (and VBOs) are forced on in the web build.
  const patch = join(WB, 'patches', 'osg-emscripten.patch');
  if (existsSync(patch)) {
    srcMatch(readFileSync(patch, 'utf8'), /#elif defined\(__EMSCRIPTEN__\)[\s\S]{0,1200}?\+\s*_forceVertexArrayObject = true;/);
  }
});

test('OT3-811 the mip probe runs only over a level 0 that read fine (a map kept black is not also counted as black mips)', engine, () => {
  const src = readFileSync(join(TERRAIN, 'compositemaprenderer.cpp'), 'utf8');
  const compile = body(src, 'void CompositeMapRenderer::compile(', 'void CompositeMapRenderer::setMinimumTimeAvailableForCompile');
  srcMatch(compile, /bool level0Black = false;/);
  srcMatch(compile, /\+\+sStats\.mBlack;\s*level0Black = true;/);
  srcMatch(compile, /if \(check && compositeMap\.mRenderedTextureId != 0 && !level0Black\)/);
});

// OT3-811 ROOT CAUSE, PART 2. The VAO fix (8b7f24ac) did not cure it: s992 on 73ca34a1, an engine
// with that fix, still drew the composite chunks black on WebGL2 (balmora-port 2.6 %, -watch 2.7 %,
// -street 1 %) while WebGPU drew them lit. terrain_composite.vert reads gl_ModelViewMatrix, which the
// web shader manager rewrites to the uniform osg_ModelViewMatrix that State feeds per PROGRAM, and
// OSG pushes its matrices into the bound program only in RenderLeaf::render, after state.apply(). The
// composite passes are drawn inside the renderer's own draw, outside any RenderLeaf, so the composite
// program's osg_ModelViewMatrix stayed GL's zero matrix: every vertex at (0,0,0,0), nothing drawn,
// every map black with GL error 0x0 (s989 on 1d7e11cf: 58 of 58). Each pass now applies the State's
// matrix uniforms after state.apply(), as a RenderLeaf does; desktop (fixed-function matrices) keeps
// upstream's loop. Fails on 4a4f25b6.
test('OT3-811 root cause part 2: on the web each composite pass gets the State\'s matrix uniforms after state.apply(), before it draws', engine, () => {
  const src = readFileSync(join(TERRAIN, 'compositemaprenderer.cpp'), 'utf8');
  const compile = body(src, 'void CompositeMapRenderer::compile(', 'void CompositeMapRenderer::setMinimumTimeAvailableForCompile');
  const loop = body(compile, 'for (size_t i = compositeMap.mCompiled; i < compositeMap.mDrawables.size(); ++i)', 'const bool complete =');
  const apply = loop.indexOf('renderInfo.getState()->apply();');
  const uniforms = loop.indexOf('state.applyModelViewAndProjectionUniformsIfRequired();');
  const draw = loop.indexOf('drw->draw(renderInfo);');
  assert.ok(apply >= 0 && uniforms > apply, 'the matrix uniforms are applied after the pass state (its program) is applied');
  assert.ok(draw > uniforms, 'and before the pass draws');
  // Web only, guarded as RenderLeaf guards it; desktop's loop is upstream's.
  srcMatch(loop, /renderInfo\.getState\(\)->apply\(\);\s*#ifdef __EMSCRIPTEN__[\s\S]*?if \(state\.getUseModelViewAndProjectionUniforms\(\)\)\s*state\.applyModelViewAndProjectionUniformsIfRequired\(\);[\s\S]*?#endif/);
  const desktop = loop.replace(/#ifdef __EMSCRIPTEN__[\s\S]*?#(?:else|endif)/g, '');
  srcNoMatch(desktop, /applyModelViewAndProjectionUniformsIfRequired/);
  // With the readback on, a black map's line says what its first pass's program held, and the first
  // map that reads fine says so once.
  srcMatch(loop, /if \(check && i == 0\)[^\n]*\n\s*compositeMap\.mModelViewProbe = probeModelViewUniform\(ext\);/);
  srcMatch(src, /glGetUniformLocation\(static_cast<GLuint>\(program\), "osg_ModelViewMatrix"\)/);
  srcMatch(compile, /drew black"[\s\S]*?", first pass " << compositeMap\.mModelViewProbe/);
  srcMatch(compile, /static bool firstFineLogged = false;[\s\S]*?" read fine \("/);
  srcMatch(readFileSync(join(TERRAIN, 'compositemaprenderer.hpp'), 'utf8'), /std::string mModelViewProbe;/);
});

test('OT3-811 part 2 premise: the composite shader positions by gl_ModelViewMatrix, which the web feeds as a per-program uniform', engine, () => {
  const shaders = join(ROOT, 'openmw', 'files', 'shaders', 'compatibility');
  srcMatch(readFileSync(join(shaders, 'terrain_composite.vert'), 'utf8'), /gl_Position = gl_ModelViewMatrix \* gl_Vertex;/);
  const sm = readFileSync(join(ROOT, 'openmw', 'components', 'shader', 'shadermanager.cpp'), 'utf8');
  srcMatch(sm, /convert\("gl_ModelViewMatrix", "osg_ModelViewMatrix", "uniform mat4 osg_ModelViewMatrix;"\);/);
  const eng = readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'engine.cpp'), 'utf8');
  srcMatch(eng, /#ifdef __EMSCRIPTEN__(?:(?!#endif)[\s\S])*?state->setUseModelViewAndProjectionUniforms\(true\);/); // in the web's block, however long it gets
  // The composite camera gives the renderer's leaf an identity modelview, which the passes' clip-space
  // quads need (as desktop's glLoadMatrix gives them).
  const world = readFileSync(join(TERRAIN, 'world.cpp'), 'utf8');
  srcMatch(world, /compositeCam->setViewMatrix\(osg::Matrix::identity\(\)\);/);
  srcMatch(world, /compositeCam->setReferenceFrame\(osg::Camera::ABSOLUTE_RF\);/);
});
