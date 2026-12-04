// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-963: s1020's distortion fixture (wasm-build/mp-scenarios/_distort.mjs) and its verdict.
//   - the NIF is read back by tools/mesh-cost.mjs parseNif (an independent 4.0.0.2 reader, pinned
//     on the retail meshes by meshcost.test.ts): every record consumed, nothing left over, the
//     root's omw:data extra data parses to shader.distortion.strength, the billboard -> shape ->
//     texturing -> source texture -> data links, a 4-vertex square in the XY plane;
//   - the TGA header and pixels; the mod's file list and .omwscripts;
//   - the Lua: compiles (luac -p) and the global half runs against stubbed openmw.* modules
//     (createRecord with the model, createObject + teleport into the player's cell, PLACED /
//     REMOVED / ERROR lines); skipped without a local Lua 5.1;
//   - distortionVerdict on synthetic frames: a shifted view passes; no change, a flat fill (the
//     OT3-963 WebGPU bug), a flipped axis, a change outside the mesh, a moving scene and a
//     uniform view each fail with their own reason;
//   - permutations.mjs bakes the DISTORTION 1 variant of 'diffuse' (the fixture's material);
//   - s1020's wiring and its JOURNEY.md row.
// wasm-build/ is not in the server image: every test skips without it.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const FIX = join(ROOT, 'wasm-build', 'mp-scenarios', '_distort.mjs');
const SCEN = join(ROOT, 'wasm-build', 'mp-scenarios', 's1020-distortion-bin.mjs');
const PERMS = join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs');
const opts = existsSync(FIX) && existsSync(PERMS) ? {} : { skip: 'wasm-build/ is not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const load = async (): Promise<Any> => import(FIX);
const loadNif = async (): Promise<Any> => import(join(ROOT, 'server', 'tools', 'mesh-cost.mjs'));
const which = (bin: string) => spawnSync('sh', ['-c', `command -v ${bin}`], { encoding: 'utf8' }).stdout.trim();

test('the fixture NIF reads back record by record (parseNif), with the distortion extra data on the root', opts, async () => {
  const f = await load();
  const { parseNif } = await loadNif();
  const buf: Buffer = f.distortNif();
  const nif = parseNif(buf);
  assert.equal(nif.error, null);
  assert.equal(nif.stoppedAt, null);
  assert.deepEqual(nif.roots, [0]);
  assert.deepEqual(nif.blocks.map((b: Any) => b.type),
    ['NiNode', 'NiStringExtraData', 'NiBillboardNode', 'NiTriShape', 'NiTexturingProperty', 'NiSourceTexture', 'NiTriShapeData']);
  const [root, extra, bill, shape, tex, src, data] = nif.blocks;
  assert.equal(root.extra, 1, 'the root links the extra data');
  assert.deepEqual(root.children, [2]);
  assert.equal(extra.next, -1);
  assert.ok(extra.string.startsWith('omw:data'), extra.string);
  // nifloader.cpp: the YAML after "omw:data", root["shader"]["distortion"]["strength"]
  assert.deepEqual(JSON.parse(extra.string.slice('omw:data'.length)), { shader: { distortion: { strength: 1 } } });
  assert.equal(f.extraDataString(0.25), 'omw:data{"shader":{"distortion":{"strength":0.25}}}');
  assert.equal(bill.extra, -1);
  assert.deepEqual(bill.children, [3]);
  assert.equal(bill.flags & 1, 0, 'not hidden');
  assert.deepEqual(shape.props, [4]);
  assert.equal(shape.data, 6);
  assert.equal(shape.skin, -1);
  assert.deepEqual(tex.slots, [{ slot: 0, src: 5, uvSet: 0, clamp: 3 }], 'one base texture on UV 0, nothing else (material "diffuse")');
  assert.equal(src.external, true);
  assert.equal(src.file, 'textures\\s1020\\distort.tga');
  assert.equal(data.nv, 4);
  assert.equal(data.uvSets, 1);
  assert.equal(data.colors, null, 'no vertex colours');
  assert.equal(data.numTris, 4);
  assert.deepEqual(Array.from(data.tris), [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2], 'both windings');
  const h = f.FIXTURE.size / 2;
  assert.deepEqual(Array.from(data.verts), [-h, -h, 0, h, -h, 0, h, h, 0, -h, h, 0], 'a square in the billboard plane (XY)');
  // the header the engine's reader checks (niffile.cpp: version string, BCD version 4.0.0.2)
  assert.equal(buf.toString('latin1', 0, buf.indexOf(0x0a)), 'NetImmerse File Format, Version 4.0.0.2');
  assert.equal(buf.readUInt32LE(buf.indexOf(0x0a) + 1), 0x04000002);
  // the size option reaches the vertices
  const small = parseNif(f.distortNif({ size: 10 }));
  assert.equal(small.error, null);
  assert.deepEqual(Array.from(small.blocks[6].verts).slice(0, 3), [-5, -5, 0]);
});

test('the texture is an uncompressed 32-bit TGA of pure white, and the mod carries every file', opts, async () => {
  const f = await load();
  const t: Buffer = f.tgaRgba(4, 4, [255, 255, 255, 255]);
  assert.equal(t.length, 18 + 4 * 4 * 4);
  assert.deepEqual([t[2], t.readUInt16LE(12), t.readUInt16LE(14), t[16], t[17]], [2, 4, 4, 32, 0x28]);
  const c: Buffer = f.tgaRgba(1, 1, [10, 20, 30, 40]);
  assert.deepEqual([...c.subarray(18)], [30, 20, 10, 40], 'BGRA order');
  const files = f.modFiles();
  assert.deepEqual(files.map((x: Any) => x.rel), ['s1020.omwscripts', 'scripts/s1020/global.lua', 'scripts/s1020/player.lua', 'meshes/s1020/distort.nif', 'textures/s1020/distort.tga']);
  assert.equal(files[0].bytes.toString(), 'GLOBAL: scripts/s1020/global.lua\nPLAYER: scripts/s1020/player.lua\n');
  assert.ok(files[4].bytes.subarray(18).every((b: number) => b === 255), 'white: rg = +1 under any gamma');
  // the NIF's texture path and the file's path name the same file (correctTexturePath keeps a textures\ prefix)
  assert.equal(f.FIXTURE.nifTexture.replace(/\\/g, '/'), f.FIXTURE.texture);
  assert.deepEqual(f.parseLine('[lua] S1020 PLACED @0x1 at 1.0,2.0,3.0'), { kind: 'PLACED', rest: '@0x1 at 1.0,2.0,3.0' });
  assert.deepEqual(f.parseLine('S1020 REMOVED'), { kind: 'REMOVED', rest: '' });
  assert.equal(f.parseLine('S1020X READY'), null);
});

test('the fixture Lua compiles, and the global half places and removes the Static', { ...opts, skip: (opts as Any).skip || (!which('lua5.1') && !which('luajit') && 'no lua5.1 / luajit on PATH') }, async () => {
  const f = await load();
  const dir = tmpDir('s1020-lua-');
  const luac = which('luac5.1') || which('luac');
  for (const [name, src] of [['global.lua', f.globalLua()], ['player.lua', f.playerLua()]]) {
    writeFileSync(join(dir, name), src);
    if (luac) {
      const r = spawnSync(luac, ['-p', join(dir, name)], { encoding: 'utf8' });
      assert.equal(r.status, 0, `${name}: ${r.stderr}`);
    }
  }
  // the engine API the global script uses, stubbed (mwlua worldbindings / objectbindings / types)
  writeFileSync(join(dir, 'run.lua'), `
local calls = {}
local function log(s) calls[#calls + 1] = s end
local nextId = 0
package.preload['openmw.types'] = function() return { Static = { createRecordDraft = function(t) log('draft model=' .. t.model); return { model = t.model } end } } end
package.preload['openmw.world'] = function() return {
  createRecord = function(d) log('createRecord ' .. d.model); return { id = 'generated:0x1' } end,
  createObject = function(id, n)
    nextId = nextId + 1
    local o = { id = id, count = n, valid = true }
    function o:isValid() return self.valid end
    function o:teleport(cell, pos) log('teleport ' .. self.id .. ' ' .. cell .. ' ' .. pos.x) end
    function o:remove() self.count = 0; log('remove ' .. self.id) end
    log('createObject ' .. id .. ' x' .. n)
    return o
  end,
} end
local printed = {}
print = function(s) printed[#printed + 1] = s end
local s = dofile(${JSON.stringify(join(dir, 'global.lua'))})
local pos = { x = 1, y = 2, z = 3 }
s.eventHandlers.S1020Place({ player = { cell = 'Village' }, position = pos })
s.eventHandlers.S1020Place({ player = { cell = 'Village' }, position = pos })
s.eventHandlers.S1020Remove({})
s.eventHandlers.S1020Remove({})
s.eventHandlers.S1020Place({ player = { cell = 'Village' }, position = nil })
io.stdout:write(table.concat(calls, '\\n') .. '\\n--\\n' .. table.concat(printed, '\\n') .. '\\n')
`);
  const lua = which('lua5.1') || which('luajit');
  const r = spawnSync(lua, [join(dir, 'run.lua')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const [calls = [], printed = []] = r.stdout.trim().split('\n--\n').map((x) => x.split('\n'));
  assert.deepEqual(calls, [
    'draft model=meshes/s1020/distort.nif', 'createRecord meshes/s1020/distort.nif', 'createObject generated:0x1 x1', 'teleport generated:0x1 Village 1',
    'remove generated:0x1', 'createObject generated:0x1 x1', 'teleport generated:0x1 Village 1', // a second K replaces the first, one record
    'remove generated:0x1', // L; a second L has nothing to remove
    'createObject generated:0x1 x1', // the bad event below
  ]);
  assert.equal(printed[0], 'S1020 PLACED generated:0x1 at 1.0,2.0,3.0');
  assert.equal(printed[1], 'S1020 PLACED generated:0x1 at 1.0,2.0,3.0');
  assert.deepEqual(printed.slice(2, 4), ['S1020 REMOVED', 'S1020 REMOVED']);
  srcMatch(printed[4]!, /^S1020 ERROR place /, 'a failure is said, not thrown into the event loop');
  // the player half: K and L, the camera ray, the READY line's preconditions
  const p = f.playerLua();
  for (const s of ['input.KEY.K', 'input.KEY.L', "sendGlobalEvent('S1020Place'", "sendGlobalEvent('S1020Remove'", 'viewportToWorldVector(util.vector2(0.5, 0.5))',
    'p + f * DIST', 'self.object', 'CONTROL_SWITCH.VanityMode, false', 'camera.MODE.FirstPerson', "say(string.format('READY", 'uiMode() ~= nil']) {
    assert.ok(p.includes(s), `player.lua lacks ${s}`);
  }
  srcMatch(p, /local DIST = 60\b/);
});

// ------------------------------------------------------------------ synthetic frames
type Img = { width: number; height: number; data: Uint8Array };
const W = 320, H = 180;
// a deterministic textured scene: 6 px blocks of pseudo-random colour
function scene(seed = 1): Img {
  const data = new Uint8Array(W * H * 4);
  const rnd = (x: number, y: number) => { let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const bx = Math.floor(x / 6), by = Math.floor(y / 6), o = (y * W + x) * 4;
    data[o] = 40 + rnd(bx, by) * 200; data[o + 1] = 40 + rnd(bx + 7, by) * 200; data[o + 2] = 40 + rnd(bx, by + 7) * 200; data[o + 3] = 255;
  }
  return { width: W, height: H, data };
}
const copy = (a: Img): Img => ({ width: a.width, height: a.height, data: new Uint8Array(a.data) });
// inside the square (here +-25% W, +-40% H around the centre): the pixel shows src at (x + sx, y + sy)
function distort(a: Img, sx: number, sy: number, fill: number[] | null = null): Img {
  const b = copy(a);
  for (let y = Math.round(H * 0.1); y < Math.round(H * 0.9); y++) for (let x = Math.round(W * 0.25); x < Math.round(W * 0.75); x++) {
    const o = (y * W + x) * 4;
    if (fill) { b.data[o] = fill[0]!; b.data[o + 1] = fill[1]!; b.data[o + 2] = fill[2]!; continue; }
    const xs = Math.min(W - 1, Math.max(0, x + sx)), ys = Math.min(H - 1, Math.max(0, y + sy)), p = (ys * W + xs) * 4;
    b.data[o] = a.data[p]!; b.data[o + 1] = a.data[p + 1]!; b.data[o + 2] = a.data[p + 2]!;
  }
  return b;
}
function jitter(a: Img, amount: number, region: { x0: number; x1: number } | null = null): Img {
  const b = copy(a);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (region && (x < region.x0 || x >= region.x1)) continue;
    const o = (y * W + x) * 4;
    for (let c = 0; c < 3; c++) b.data[o + c] = Math.max(0, Math.min(255, b.data[o + c]! + (((x * 13 + y * 7 + c) % 5) - 2) * amount));
  }
  return b;
}

test('distortionVerdict: the scene shifted right and up inside the mesh passes; the failure modes each name themselves', opts, async () => {
  const f = await load();
  const { dx, dy } = f.expectedShift({ w: W, h: H });
  assert.deepEqual([dx, dy], [Math.round(0.14 * W), Math.round(0.14 * H)]);
  assert.deepEqual(f.expectedShift({ w: 1000, h: 500 }, 10), { dx: 1000, dy: 500 }, 'the omwfx clamps the offset to 1');
  const A = scene();
  const C = jitter(A, 1);
  // a correct distortion: (x, y) shows A at (x + dx, y - dy) -- right and UP on screen
  const ok = f.distortionVerdict({ without: A, withMesh: jitter(distort(A, dx, -dy), 1), after: C });
  assert.equal(ok.pass, true, ok.reasons.join('; '));
  assert.equal(ok.metrics.bestSign, '1,1');
  assert.ok(ok.metrics.signal > 0.1 && ok.metrics.shifted < 0.02, JSON.stringify(ok.metrics));
  // within the search window: a 3 px rounding slip still passes
  assert.equal(f.distortionVerdict({ without: A, withMesh: distort(A, dx + 3, -dy - 2), after: C }).pass, true);
  // nothing changed (the bin drew nothing, or the chain read the neutral texture)
  const none = f.distortionVerdict({ without: A, withMesh: copy(C), after: C });
  assert.equal(none.pass, false);
  srcMatch(none.reasons.join(';'), /did not distort/);
  // a flat fill: the bin's offset colour (rg = 1, b = 0) drawn into the scene pass
  const flat = f.distortionVerdict({ without: A, withMesh: distort(A, 0, 0, [255, 255, 0]), after: C });
  assert.equal(flat.pass, false);
  srcMatch(flat.reasons.join(';'), /flat fill .*OT3-963/);
  // a flipped vertical axis (down instead of up): named by its best sign
  const flip = f.distortionVerdict({ without: A, withMesh: distort(A, dx, dy), after: C });
  assert.equal(flip.pass, false);
  assert.equal(flip.metrics.bestSign, '1,-1');
  srcMatch(flip.reasons.join(';'), /not the scene shifted by .*best sign 1,-1/);
  // the frame changed outside the mesh too (a whole-screen effect)
  const side = f.distortionVerdict({ without: A, withMesh: jitter(distort(A, dx, -dy), 40, { x0: 0, x1: Math.round(W * 0.2) }), after: C });
  assert.equal(side.pass, false);
  srcMatch(side.reasons.join(';'), /outside the mesh/);
  // the scene moved by itself between the shots
  const moving = f.distortionVerdict({ without: A, withMesh: distort(A, dx, -dy), after: scene(2) });
  assert.equal(moving.pass, false);
  srcMatch(moving.reasons.join(';'), /changed by itself/);
  // a uniform view cannot show a shift: inconclusive, said as such
  const grey: Img = { width: W, height: H, data: new Uint8Array(W * H * 4).fill(128) };
  const uni = f.distortionVerdict({ without: grey, withMesh: copy(grey), after: copy(grey) });
  assert.equal(uni.pass, false);
  srcMatch(uni.reasons.join(';'), /too uniform .*inconclusive/);
  // a canvas rect inside the shot: the regions and the shift follow it
  const r = f.regions({ x: 10, y: 20, w: 200, h: 100 });
  assert.deepEqual(r.box, { x0: 90, x1: 130, y0: 55, y1: 85 });
  assert.deepEqual(r.side, { x0: 16, x1: 36, y0: 55, y1: 85 });
  assert.throws(() => f.distortionVerdict({ without: A, withMesh: { width: 1, height: 1, data: new Uint8Array(4) }, after: C }), /withMesh is 1x1/);
});

test('permutations.mjs bakes the distortion bin variant of the fixture material (and pairs it with a vertex shader)', opts, async () => {
  const m: Any = await import(PERMS);
  const dist = m.permutations().filter((p: Any) => p[4] === '#define DISTORTION 1\n');
  assert.deepEqual(dist.map((p: Any) => p[0]).filter((t: string) => t === 'objects.frag').length, m.DISTORTION_MATERIALS.length);
  assert.ok(m.DISTORTION_MATERIALS.includes('diffuse'), "s1020's fixture is material 'diffuse' (one base texture, opaque)");
  const all = m.permutations();
  for (const label of m.DISTORTION_MATERIALS) {
    const want = m.materialDefines(m.OBJECT_MATERIALS[label]);
    const frag = all.find((p: Any) => p[0] === 'objects.frag' && p[4] === '#define DISTORTION 1\n' && p[2].startsWith(`objects ${label} (distortion`));
    assert.ok(frag, label);
    assert.deepEqual(frag[1], want, `${label}: the material's own defines`);
    const vert = all.find((p: Any) => p[0] === 'objects.vert' && p[3].includes(frag[3][0]));
    assert.ok(vert, `${label}: a vertex shader shares the program id`);
    assert.deepEqual(vert[1], want);
  }
  // the define string the bridge hashes (OSG State::getDefineString: "#define NAME VALUE\n")
  assert.equal(m.withOsgDefines('#version 300 es\nx\n', '#define DISTORTION 1\n').split('\n').slice(0, 2).join('\n'), '#version 300 es\n#define DISTORTION 1');
});

test('s1020 runs per renderer pass, judges with distortionVerdict, and is documented', { ...opts, skip: (opts as Any).skip || (!existsSync(SCEN) && 'no s1020') }, () => {
  const s = readFileSync(SCEN, 'utf8');
  for (const want of ['webgpuMode(smokeGlFor(process.env.SMOKE_GL))', 'withRenderer(', 'rendererVerdict(', 'distortionVerdict(', 'installFixture(', "'/index.html?nomw&skipintro=1&start=Village&objshadow=0'",
    'KEY_PLACE', 'KEY_REMOVE', '_omw_debug_look', '[gpu] error type=', 'wgsl miss', 'HARNESS_RENDERER=both']) {
    assert.ok(s.includes(want), `s1020 lacks ${want}`);
  }
  const journey = readFileSync(join(ROOT, 'wasm-build', 'mp-scenarios', 'JOURNEY.md'), 'utf8');
  srcMatch(journey, /^\| s1020 \| s1020-distortion-bin\.mjs \|.*OT3-963/m);
});
