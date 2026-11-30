// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// THE DISTORTION FIXTURE (OT3-963, s1020), built here at run time, in memory, from scratch: a
// single-player mod with one mesh in the Distortion render bin and the Lua that places it.
// Nothing in it comes from any game's data (docs/DEMO-DATA-PROVENANCE.md): every byte is written
// below, every id and path is s1020*.
//
// HOW OPENMW MARKS A MESH FOR THE BIN. A NiStringExtraData whose string starts with "omw:data"
// carries YAML (nifloader.cpp handleNode -> handleExtraData); its `shader: distortion:` key calls
// SceneUtil::setupDistortion (sceneutil/extradata.cpp) on that node: render bin 14 "Distortion"
// (OVERRIDE_PROTECTED, no nesting), the `distortionStrength` uniform (default 0.1) and an
// AutoDepth ALWAYS without depth writes. (BSShaderProperty refraction does the same for Bethesda
// meshes, nifloader.cpp:2528/2576; Morrowind's 4.0.0.2 NIFs only have the extra data.) The bin's
// prototype (postprocessor.cpp:161-178) sets DISTORTION=1, so objects.frag returns
// applyDistortion(diffuse texel, strength, ...) -- rg = (texel.rg * 2 - 1) * strength * alpha, b =
// occluded -- which DistortionCallback draws into Tex_Distortion, and internal_distortion.omwfx
// shifts the scene by rg * 0.14 of the screen where it is not occluded. The mesh itself never
// reaches the scene colour: the picture behind it moves, nothing is painted.
//
// The fixture:
//   distortNif   a 4.0.0.2 NIF (the layout components/nif reads for VER_MW: niffile.cpp header,
//                base.cpp NiObjectNET/Extra, node.cpp NiAVObject/NiNode/NiGeometry, property.cpp
//                NiTexturingProperty, texture.cpp NiSourceTexture, data.cpp NiTriShapeData):
//                root NiNode (the omw:data extra data) -> NiBillboardNode (faces the camera,
//                nifloader BillboardCallback, so no placement can turn it edge-on) -> NiTriShape,
//                a square of `size` units in the node's XY plane, both windings, one
//                NiTexturingProperty base texture. Material 'diffuse' in WebGPU's permutation
//                list (one texture on UV 0, opaque, no vertex colours).
//   tgaRgba      the texture: an uncompressed 32-bit TGA of one colour, white (255, 255, 255,
//                255): rg = +1 * strength, the largest offset the RGBA8 target can hold, and the
//                same under any gamma.
//   modFiles     the mod as OmwSpMods.install takes it (s303's loose path): s1020.omwscripts, a
//                GLOBAL and a PLAYER script, the mesh and the texture.
// The player script prints `S1020 READY ...` once the game runs with no UI mode (vanity off, first
// person), and on K asks the global script to place the mesh `dist` units ahead of the camera
// (camera.viewportToWorldVector of the screen centre); on L to remove it. The global script makes
// a Static record (world.createRecord) with the mesh, world.createObject + teleport into the
// player's cell, and prints `S1020 PLACED <id> at x,y,z` / `S1020 REMOVED` / `S1020 ERROR ...`.
//
// distortionVerdict judges three frames of the same view (without, with, without again).
import { MAX_YIQ, yiqDelta } from '../image-diff.mjs';

export const TAG = 'S1020';
// internal_distortion.omwfx: offset = rg * multiplier, clamped to [-1, 1] (of the texture coords).
export const OMWFX_MULTIPLIER = 0.14;
export const FIXTURE = Object.freeze({
  name: 's1020 distortion fixture',
  model: 'meshes/s1020/distort.nif',
  texture: 'textures/s1020/distort.tga',
  nifTexture: 'textures\\s1020\\distort.tga',
  size: 72, // units: at `dist` 60 the square spans about +-31 deg from the view axis
  dist: 60, // units ahead of the camera: anything nearer than that would have to stand in the way
  strength: 1.0, // omw:data distortion strength (mods use ~0.1; 1.0 shifts 14% of the screen)
});

// ------------------------------------------------------------------------------------- bytes
class W {
  constructor() { this.parts = []; }
  buf(b) { this.parts.push(b); return this; }
  u8(v) { const b = Buffer.alloc(1); b.writeUInt8(v); return this.buf(b); }
  u16(v) { const b = Buffer.alloc(2); b.writeUInt16LE(v); return this.buf(b); }
  i16(v) { const b = Buffer.alloc(2); b.writeInt16LE(v); return this.buf(b); }
  u32(v) { const b = Buffer.alloc(4); b.writeUInt32LE(v); return this.buf(b); }
  i32(v) { const b = Buffer.alloc(4); b.writeInt32LE(v); return this.buf(b); }
  f32(...vs) { for (const v of vs) { const b = Buffer.alloc(4); b.writeFloatLE(v); this.buf(b); } return this; }
  // 4.0.0.2 strings and record type names: uint32 length + bytes (nifstream getSizedString)
  str(s) { const b = Buffer.from(s, 'latin1'); return this.u32(b.length).buf(b); }
  bool(v) { return this.u32(v ? 1 : 0); } // 4.0.0.2 bools are 32-bit (nifstream read<bool>, < 4.1.0.0)
  refs(list) { this.u32(list.length); for (const r of list) this.i32(r); return this; }
  done() { return Buffer.concat(this.parts); }
}

export const NIF_HEADER = 'NetImmerse File Format, Version 4.0.0.2';
export const NIF_VERSION = 0x04000002;

/** The extra data string: "omw:data" + YAML (JSON is YAML) with the distortion shader key. */
export function extraDataString(strength = FIXTURE.strength) {
  return 'omw:data' + JSON.stringify({ shader: { distortion: { strength } } });
}

/**
 * The fixture NIF. Records: 0 NiNode (extra 1, child 2), 1 NiStringExtraData, 2 NiBillboardNode
 * (child 3), 3 NiTriShape (property 4, data 6), 4 NiTexturingProperty (base texture 5),
 * 5 NiSourceTexture (external file), 6 NiTriShapeData; root 0.
 */
export function distortNif({ size = FIXTURE.size, strength = FIXTURE.strength, texture = FIXTURE.nifTexture } = {}) {
  const w = new W();
  w.buf(Buffer.from(NIF_HEADER + '\n', 'latin1')).u32(NIF_VERSION).u32(7);
  // NiObjectNET (name, extra data link, controller link) + NiAVObject (flags, translation,
  // rotation, scale, velocity, properties, no bounding volume): node.cpp NiAVObject::read
  const avobject = (name, extra, props) => {
    w.str(name).i32(extra).i32(-1);
    w.u16(0); // flags: shown (bit 0 = hidden), billboard mode 0 (bits 5-6, ignored by the loader)
    w.f32(0, 0, 0); // translation
    w.f32(1, 0, 0, 0, 1, 0, 0, 0, 1); // rotation
    w.f32(1); // scale
    w.f32(0, 0, 0); // velocity (<= 4.2.2.0)
    w.refs(props);
    w.bool(false); // no bounding volume
  };
  // 0 root
  w.str('NiNode'); avobject('s1020 distortion root', 1, []); w.refs([2]).refs([]);
  // 1 the extra data: next link, record size (bytes after it), the string (base.cpp Extra::read)
  const extra = Buffer.from(extraDataString(strength), 'latin1');
  w.str('NiStringExtraData').i32(-1).u32(4 + extra.length).u32(extra.length).buf(extra);
  // 2 the billboard
  w.str('NiBillboardNode'); avobject('s1020 distortion billboard', -1, []); w.refs([3]).refs([]);
  // 3 the shape: NiGeometry data + skin links (no material data before 10.0.1.0)
  w.str('NiTriShape'); avobject('s1020 distortion quad', -1, [4]); w.i32(6).i32(-1);
  // 4 texturing: flags (u16, <= VER_OB_OLD), apply mode, 7 slots; slot 0: source, clamp (3 =
  // wrap S and T), filter (2 = trilinear), UV set, PS2 L/K, unknown short
  w.str('NiTexturingProperty').str('').i32(-1).i32(-1).u16(0).u32(2).u32(7);
  w.bool(true).i32(5).u32(3).u32(2).u32(0).i16(0).i16(-75).u16(0);
  for (let i = 1; i < 7; i++) w.bool(false);
  // 5 the texture file: external, name, pixel layout 5 (default), mipmaps 2 (default), alpha 3 (default), static
  w.str('NiSourceTexture').str('').i32(-1).i32(-1).u8(1).str(texture).u32(5).u32(2).u32(3).u8(1);
  // 6 the square in the XY plane (a billboard's plane: X right, Y up, Z to the viewer)
  const h = size / 2;
  w.str('NiTriShapeData').u16(4);
  w.bool(true).f32(-h, -h, 0, h, -h, 0, h, h, 0, -h, h, 0);
  w.bool(true).f32(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1);
  w.f32(0, 0, 0, h * Math.SQRT2); // bounding sphere
  w.bool(false); // no vertex colours
  w.u16(1).bool(true).f32(0, 1, 1, 1, 1, 0, 0, 0); // one UV set
  const tris = [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]; // front and back
  w.u16(tris.length / 3).u32(tris.length);
  for (const t of tris) w.u16(t);
  w.u16(0); // no match groups
  w.u32(1).i32(0); // roots
  return w.done();
}

/** An uncompressed 32-bit TGA (type 2, top-left origin, 8 alpha bits) of one RGBA colour. */
export function tgaRgba(width, height, [r, g, b, a]) {
  const head = Buffer.alloc(18);
  head.writeUInt8(2, 2);
  head.writeUInt16LE(width, 12);
  head.writeUInt16LE(height, 14);
  head.writeUInt8(32, 16);
  head.writeUInt8(0x28, 17);
  const px = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) { px[i * 4] = b; px[i * 4 + 1] = g; px[i * 4 + 2] = r; px[i * 4 + 3] = a; }
  return Buffer.concat([head, px]);
}

// --------------------------------------------------------------------------------------- Lua
export function globalLua({ model = FIXTURE.model } = {}) {
  return `-- s1020 (OT3-963): the distortion fixture's global half; written by wasm-build/mp-scenarios/_distort.mjs.
local world = require('openmw.world')
local types = require('openmw.types')
local TAG = '${TAG}'
local MODEL = ${JSON.stringify(model)}
local recId, obj = nil, nil
local function say(s) print(TAG .. ' ' .. s) end
local function recordId()
  if not recId then recId = world.createRecord(types.Static.createRecordDraft({ model = MODEL })).id end
  return recId
end
local function drop()
  if obj then
    local o = obj
    obj = nil
    if o:isValid() and o.count > 0 then o:remove() end
  end
end
return {
  eventHandlers = {
    S1020Place = function(e)
      local ok, err = pcall(function()
        drop()
        obj = world.createObject(recordId(), 1)
        obj:teleport(e.player.cell, e.position)
      end)
      if ok then
        say(string.format('PLACED %s at %.1f,%.1f,%.1f', tostring(recId), e.position.x, e.position.y, e.position.z))
      else
        say('ERROR place ' .. tostring(err))
      end
    end,
    S1020Remove = function()
      local ok, err = pcall(drop)
      say(ok and 'REMOVED' or ('ERROR remove ' .. tostring(err)))
    end,
  },
}
`;
}

export function playerLua({ dist = FIXTURE.dist } = {}) {
  return `-- s1020 (OT3-963): the distortion fixture's player half; written by wasm-build/mp-scenarios/_distort.mjs.
local camera = require('openmw.camera')
local core = require('openmw.core')
local input = require('openmw.input')
local self = require('openmw.self')
local types = require('openmw.types')
local util = require('openmw.util')
local I = require('openmw.interfaces')
local TAG = '${TAG}'
local DIST = ${Number(dist)}
local up, ready = 0, false
local function say(s) print(TAG .. ' ' .. s) end
local function uiMode()
  local ok, m = pcall(function() return I.UI.getMode() end)
  return ok and m or nil
end
local function ahead()
  local p = camera.getPosition()
  local f = camera.viewportToWorldVector(util.vector2(0.5, 0.5)):normalize()
  return p, f
end
return {
  engineHandlers = {
    onUpdate = function(dt)
      if ready then return end
      up = up + dt
      if up < 2 or uiMode() ~= nil then return end
      pcall(function() types.Player.setControlSwitch(self, types.Player.CONTROL_SWITCH.VanityMode, false) end)
      pcall(function() camera.setMode(camera.MODE.FirstPerson) end)
      ready = true
      local p, f = ahead()
      say(string.format('READY cam=%.1f,%.1f,%.1f fwd=%.3f,%.3f,%.3f', p.x, p.y, p.z, f.x, f.y, f.z))
    end,
    onKeyPress = function(key)
      if key.code == input.KEY.K then
        local p, f = ahead()
        core.sendGlobalEvent('S1020Place', { player = self.object, position = p + f * DIST })
      elseif key.code == input.KEY.L then
        core.sendGlobalEvent('S1020Remove', {})
      end
    end,
  },
}
`;
}

/** The mod's files ({ rel, bytes }), for OmwSpMods.install (s303's loose-file path). */
export function modFiles(opts = {}) {
  const o = { ...FIXTURE, ...opts };
  return [
    { rel: 's1020.omwscripts', bytes: Buffer.from('GLOBAL: scripts/s1020/global.lua\nPLAYER: scripts/s1020/player.lua\n', 'latin1') },
    { rel: 'scripts/s1020/global.lua', bytes: Buffer.from(globalLua(o), 'latin1') },
    { rel: 'scripts/s1020/player.lua', bytes: Buffer.from(playerLua(o), 'latin1') },
    { rel: o.model, bytes: distortNif(o) },
    { rel: o.texture, bytes: tgaRgba(4, 4, [255, 255, 255, 255]) },
  ];
}

/** `S1020 <kind> ...` lines: { kind, rest } or null. */
export function parseLine(line) {
  const m = new RegExp(`${TAG} (READY|PLACED|REMOVED|ERROR)\\b ?(.*)$`).exec(String(line));
  return m ? { kind: m[1], rest: m[2].trim() } : null;
}

// ----------------------------------------------------------------------------------- verdict
/**
 * The expected displacement in screenshot pixels inside the mesh, for a canvas rect { w, h }:
 * internal_distortion shows the scene at uv + offset, offset = clamp(rg * 0.14) with rg =
 * strength for the white texture; uv's y points up, a screenshot's rows down, so the pixel at
 * (x, y) shows the frame without the mesh at (x + dx, y - dy).
 */
export function expectedShift(rect, strength = FIXTURE.strength) {
  const o = Math.max(-1, Math.min(1, OMWFX_MULTIPLIER * strength));
  return { dx: Math.round(o * rect.w), dy: Math.round(o * rect.h) };
}

/**
 * The regions of a canvas rect { x, y, w, h } (screenshot pixels): `box`, the middle of the
 * mesh (+-10% of the width, +-15% of the height around the centre: inside the square at any field
 * of view up to 75 deg), less a hole of `hole` px round the crosshair; `side`, a strip on the left
 * the square never covers (3-13% of the width, the box's rows).
 */
export function regions(rect, { hole = 16 } = {}) {
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
  const box = { x0: Math.round(cx - 0.1 * rect.w), x1: Math.round(cx + 0.1 * rect.w), y0: Math.round(cy - 0.15 * rect.h), y1: Math.round(cy + 0.15 * rect.h) };
  const side = { x0: Math.round(rect.x + 0.03 * rect.w), x1: Math.round(rect.x + 0.13 * rect.w), y0: box.y0, y1: box.y1 };
  return { box, side, hole: { cx, cy, r: hole } };
}

function px(img, x, y) {
  const xi = Math.max(0, Math.min(img.width - 1, x)), yi = Math.max(0, Math.min(img.height - 1, y));
  const o = (yi * img.width + xi) * 4;
  return [img.data[o], img.data[o + 1], img.data[o + 2]];
}

/** Mean perceptual distance (0..1, sqrt of the YIQ distance) of b(x, y) against a(x + ox, y + oy) over a region. */
export function regionDelta(a, b, reg, { ox = 0, oy = 0, hole = null, step = 2 } = {}) {
  let sum = 0, n = 0;
  for (let y = reg.y0; y < reg.y1; y += step) {
    for (let x = reg.x0; x < reg.x1; x += step) {
      if (hole && Math.abs(x - hole.cx) <= hole.r && Math.abs(y - hole.cy) <= hole.r) continue;
      const p = px(b, x, y), q = px(a, x + ox, y + oy);
      sum += Math.sqrt(Math.min(1, yiqDelta(p[0], p[1], p[2], q[0], q[1], q[2]) / MAX_YIQ));
      n++;
    }
  }
  return n ? sum / n : 0;
}

/** Share of the region's pixels (4 bits a channel) in its most common colour. */
export function dominantShare(img, reg, { step = 2 } = {}) {
  const counts = new Map(); let n = 0, top = 0;
  for (let y = reg.y0; y < reg.y1; y += step) {
    for (let x = reg.x0; x < reg.x1; x += step) {
      const [r, g, b] = px(img, x, y), k = (r >> 4) << 8 | (g >> 4) << 4 | (b >> 4);
      const c = (counts.get(k) || 0) + 1; counts.set(k, c); if (c > top) top = c; n++;
    }
  }
  return n ? top / n : 0;
}

export const VERDICT_LIMITS = Object.freeze({
  minExpected: 0.02, // a shift must move the view by at least this much to be told from noise
  maxNoiseShare: 0.35, // the still scene's own change, against what the shift should give
  minSignalShare: 0.5, // the mesh changed the view by at least half what the shift gives
  maxShiftedShare: 0.4, // and the changed view is the scene shifted: residual at most this share of the change
  search: 4, // +-px around the expected shift (rounding, the quarter-size target's filtering)
});

/**
 * The three frames of one view, decoded ({ width, height, data } RGBA): `without` (no mesh),
 * `withMesh`, `after` (mesh removed again); `rect` the canvas in screenshot pixels. Returns
 * { pass, reasons[], metrics }.
 *   expected  = without against itself shifted by the expected offset, in the box: what a
 *               correct distortion changes;
 *   signal    = withMesh against without, in the box;
 *   noise     = after against without, in the box (clouds, water, the sun: the scene's own change);
 *   shifted   = withMesh against without shifted by the expected offset (best within +-search px):
 *               near the noise when the frame behind the mesh IS the scene shifted;
 *   signs     = the same residual for the four sign combinations and no shift (a flipped axis);
 *   flat      = the box's dominant colour share in withMesh (OT3-963's WebGPU bug painted the
 *               bin's offset colour into the scene pass: a flat fill);
 *   side, sideNoise = withMesh / after against without in the side strip (outside the mesh).
 */
export function distortionVerdict({ without, withMesh, after, rect = null, strength = FIXTURE.strength, limits = {} }) {
  const L = { ...VERDICT_LIMITS, ...limits };
  for (const [k, im] of Object.entries({ withMesh, after })) {
    if (im.width !== without.width || im.height !== without.height) throw new Error(`${k} is ${im.width}x${im.height}, without is ${without.width}x${without.height}`);
  }
  const r = rect ?? { x: 0, y: 0, w: without.width, h: without.height };
  const { box, side, hole } = regions(r);
  const { dx, dy } = expectedShift(r, strength);
  const at = (img, base, ox, oy) => regionDelta(base, img, box, { ox, oy, hole });
  const expected = at(without, without, dx, -dy);
  const signal = at(withMesh, without, 0, 0);
  const noise = at(after, without, 0, 0);
  let shifted = Infinity, best = null;
  for (let oy = -L.search; oy <= L.search; oy += 2) {
    for (let ox = -L.search; ox <= L.search; ox += 2) {
      const d = at(withMesh, without, dx + ox, -dy + oy);
      if (d < shifted) { shifted = d; best = { ox, oy }; }
    }
  }
  const signs = {};
  for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, 0]]) signs[`${sx},${sy}`] = at(withMesh, without, sx * dx, -sy * dy);
  const bestSign = Object.entries(signs).sort((p, q) => p[1] - q[1])[0][0];
  const flat = dominantShare(withMesh, box);
  const sideD = regionDelta(without, withMesh, side);
  const sideNoise = regionDelta(without, after, side);
  const r4 = (x) => Number(x.toFixed(4));
  const metrics = { rect: r, box, side, shift: { dx, dy }, expected: r4(expected), signal: r4(signal), noise: r4(noise), shifted: r4(shifted),
    shiftedAt: best, signs: Object.fromEntries(Object.entries(signs).map(([k, v]) => [k, r4(v)])), bestSign, flat: r4(flat), side: r4(sideD), sideNoise: r4(sideNoise) };
  const reasons = [];
  if (!(expected >= L.minExpected)) {
    reasons.push(`the view behind the mesh is too uniform for a shift to show: the frame against itself shifted by (${dx}, ${-dy}) px differs by ${metrics.expected} < ${L.minExpected} -- inconclusive, pick another view`);
  } else {
    if (!(noise <= L.maxNoiseShare * expected)) reasons.push(`the scene changed by itself between the shots: ${metrics.noise} without the mesh before against after, over ${L.maxNoiseShare} x the shift's ${metrics.expected}`);
    if (!(signal >= L.minSignalShare * expected)) {
      reasons.push(`the mesh did not distort the view behind it: with against without ${metrics.signal} < ${L.minSignalShare} x the shift's ${metrics.expected}`
        + ' (the bin drew nothing into Tex_Distortion, the chain read a neutral texture, or the mesh is not there)');
    } else if (!(shifted <= Math.max(L.maxShiftedShare * signal, noise + 0.01))) {
      reasons.push(`the view behind the mesh changed (${metrics.signal}) but is not the scene shifted by (${dx}, ${-dy}) px: residual ${metrics.shifted}; best sign ${bestSign} (${JSON.stringify(metrics.signs)})`
        + (flat > 0.8 ? `; a flat fill (${Math.round(flat * 100)}% one colour): the bin drew its offset colour into the scene pass (OT3-963's WebGPU bug)` : ''));
    }
  }
  if (!(sideD <= sideNoise * 1.5 + 0.02)) reasons.push(`the frame changed outside the mesh: side strip ${metrics.side} against its own noise ${metrics.sideNoise}`);
  return { pass: reasons.length === 0, reasons, metrics };
}
