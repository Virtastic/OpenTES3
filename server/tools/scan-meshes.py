#!/usr/bin/env python3
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
"""OT3-214: read-only scan of the retail Morrowind-era meshes for what the hand-fix list needs.

Reads <mwdata>/{Morrowind,Tribunal,Bloodmoon}.bsa (never writes or copies game data), walks every
NIF 4.0.0.2 file block by block and reports, per mesh path:
  missing-texture   an external NiSourceTexture no BSA holds (.dds/.tga/.bmp tried)
  degenerate-tris   triangles with a repeated or out-of-range index, or zero area
  empty-shape       a NiTriShape with no triangles or no vertices
  bad-float         NaN/inf in positions, normals or UVs
  zero-normals      normals of zero (or far from unit) length
  inverted-normals  normals pointing against the winding of most of the faces
  uv-wild           UVs far outside the 0..1 tile (|u|,|v| > 32)
  unparsed          the walk stopped at a block type this tool does not read (so the file's
                    later blocks are not checked)
Usage: scan-meshes.py <mwdata dir> [out.json]
"""
import json, math, os, struct, sys

def read_bsa(path):
    f = open(path, 'rb')
    magic, hoff, n = struct.unpack('<III', f.read(12))
    assert magic == 0x100, path
    ent = [struct.unpack('<II', f.read(8)) for _ in range(n)]
    noff = struct.unpack('<%dI' % n, f.read(4 * n))
    names_start = f.tell()
    blob = f.read(hoff - 8 * n - 4 * n)
    base = 12 + hoff + 8 * n
    out = {}
    for i in range(n):
        s = noff[i]
        e = blob.index(b'\0', s)
        out[blob[s:e].decode('latin-1').lower().replace('/', '\\')] = (f, base + ent[i][1], ent[i][0])
    return out

class R:
    def __init__(s, b): s.b, s.p = b, 0
    def u8(s): v = s.b[s.p]; s.p += 1; return v
    def u16(s): v = struct.unpack_from('<H', s.b, s.p)[0]; s.p += 2; return v
    def u32(s): v = struct.unpack_from('<I', s.b, s.p)[0]; s.p += 4; return v
    def i32(s): v = struct.unpack_from('<i', s.b, s.p)[0]; s.p += 4; return v
    def f32(s): v = struct.unpack_from('<f', s.b, s.p)[0]; s.p += 4; return v
    def fl(s, n):
        v = struct.unpack_from('<%df' % n, s.b, s.p); s.p += 4 * n; return v
    def us(s, n):
        v = struct.unpack_from('<%dH' % n, s.b, s.p); s.p += 2 * n; return v
    def skip(s, n):
        if s.p + n > len(s.b): raise EOFError
        s.p += n
    def string(s):
        n = s.u32()
        if n > 4096 or s.p + n > len(s.b): raise ValueError('string')
        v = s.b[s.p:s.p + n].decode('latin-1'); s.p += n; return v

class Stop(Exception): pass

def keys(r, comp, quat_xyz=False):
    # nifkey.hpp KeyMapT::read: linear/constant = time+value, quadratic = + in/out tangents,
    # TCB = + 3 floats, XYZ (rotations only) = an axis-order uint then three float key groups.
    n = r.u32()
    if n == 0: return
    t = r.u32()
    if t == 4 and quat_xyz:
        r.u32()
        for _ in range(3): keys(r, 1)
        return
    if t not in (1, 2, 3, 5): raise Stop('keytype %d' % t)
    r.skip(n * (4 + 4 * comp + (8 * comp if t == 2 else 12 if t == 3 else 0)))

def walk(data, st):
    r = R(data)
    hdr = data[:data.index(b'\n') + 1]
    if not hdr.startswith(b'NetImmerse File Format, Version 4.0.0.2'): raise ValueError('not 4.0.0.2')
    r.p = len(hdr)
    r.u32()
    nblocks = r.u32()
    shapes, textures, shape_data_ref = st['shapes'], st['textures'], st['sd']

    def objnet():
        name = r.string(); r.i32(); r.i32(); return name
    def avobject():
        nm = objnet()
        r.skip(2 + 12 + 36 + 4 + 12)
        np_ = r.u32(); r.skip(4 * np_)
        if r.u32():
            t = r.u32()
            if t == 0: r.skip(16)
            elif t == 1: r.skip(60)
            else: raise Stop('bound %d' % t)
        return nm
    def ctrl():
        r.skip(4 + 2 + 16 + 4)
    for bi in range(nblocks):
        typ = r.string()
        if typ in ('NiNode', 'NiBillboardNode', 'RootCollisionNode', 'AvoidNode', 'NiBSAnimationNode', 'NiBSParticleNode'):
            avobject(); n = r.u32(); r.skip(4 * n); n = r.u32(); r.skip(4 * n)
        elif typ in ('NiTriShape', 'NiTriStrips'):
            nm = avobject(); d = r.i32(); sk = r.i32()
            shapes.append((bi, nm, d, sk, typ))
        elif typ == 'NiTriShapeData':
            nv = r.u16()
            hasv = r.u32(); v = r.fl(3 * nv) if hasv else ()
            hasn = r.u32(); nrm = r.fl(3 * nv) if hasn else ()
            r.skip(16)
            if r.u32(): r.skip(16 * nv)
            uv = ()
            nuv = r.u16()  # 4.0.0.2: the data flags are the UV set count
            if r.u32() and nuv: uv = r.fl(2 * nv * nuv)
            nt = r.u16(); r.u32()
            tri = r.us(3 * nt)
            for _ in range(r.u16()): r.skip(2 * r.u16())
            shape_data_ref[bi] = (nv, v, nrm, uv, tri)
        elif typ in ('NiTriStripsData',):
            raise Stop(typ)
        elif typ == 'NiTexturingProperty':
            objnet(); r.skip(2 + 4)
            n = r.u32()
            for i in range(n):
                if r.u32():
                    src = r.i32(); r.skip(4 * 3 + 4 + 2)
                    if i == 5: r.skip(24)
                    textures.append(('src', src, i))
        elif typ == 'NiSourceTexture':
            objnet()
            if r.u8():
                fn = r.string(); textures.append(('file', bi, fn))
            else:
                r.skip(4)
            r.skip(12 + 1)
        elif typ == 'NiMaterialProperty': objnet(); r.skip(2 + 4 * 14)
        elif typ in ('NiAlphaProperty', 'NiZBufferProperty', 'NiSpecularProperty', 'NiWireframeProperty',
                     'NiDitherProperty', 'NiShadeProperty'):
            objnet(); r.skip(2 + (1 if typ == 'NiAlphaProperty' else 0))
        elif typ == 'NiVertexColorProperty': objnet(); r.skip(2 + 8)
        elif typ == 'NiStencilProperty': objnet(); r.skip(2 + 1 + 28)
        elif typ == 'NiFogProperty': objnet(); r.skip(2 + 4 + 12)
        elif typ in ('NiStringExtraData',):
            r.i32(); r.u32(); r.string()
        elif typ in ('NiTextKeyExtraData',):
            r.i32(); r.u32()
            for _ in range(r.u32()): r.f32(); r.string()
        elif typ in ('NiKeyframeController',):
            ctrl(); r.i32()
        elif typ in ('NiVisController', 'NiAlphaController', 'NiGeomMorpherController'):
            ctrl(); r.i32()
            if typ == 'NiGeomMorpherController': r.u8()
        elif typ == 'NiUVController':
            ctrl(); r.u16(); r.i32()
        elif typ == 'NiKeyframeData':
            keys(r, 4, True); keys(r, 3); keys(r, 1)
        elif typ == 'NiMorphData':
            nm = r.u32(); nvm = r.u32(); r.u8()
            for _ in range(nm):
                c = r.u32(); t = r.u32()
                if t not in (1, 2, 3, 5): raise Stop('morphkey %d' % t)
                r.skip(c * (8 + (8 if t == 2 else 12 if t == 3 else 0))); r.skip(12 * nvm)
        elif typ == 'NiUVData':
            for _ in range(4): keys(r, 1)
        elif typ in ('NiFloatData',): keys(r, 1)
        elif typ == 'NiColorData': keys(r, 4)
        elif typ == 'NiPosData': keys(r, 3)
        elif typ == 'NiVisData':
            r.skip(5 * r.u32())
        elif typ == 'NiSkinInstance':
            r.i32(); r.i32(); n = r.u32(); r.skip(4 * n)
        elif typ == 'NiSkinData':
            r.skip(52); nb = r.u32(); r.i32()  # transform, bones, the NiSkinPartition ref (<= 10.1.0.0)
            for _ in range(nb):
                r.skip(52 + 16); r.skip(6 * r.u16())
        else:
            raise Stop(typ)
    if r.p + 4 > len(data): raise ValueError('no footer')
    nroots = r.u32()
    r.skip(4 * nroots)
    if r.p != len(data): raise ValueError('trailing bytes')

def check_shape(name, d):
    out = []
    nv, v, nrm, uv, tri = d
    if nv == 0 or len(tri) == 0:
        return ['empty-shape']
    bad = 0; inv = 0; tot = 0
    for i in range(0, len(tri), 3):
        a, b, c = tri[i:i + 3]
        if a == b or b == c or a == c or max(a, b, c) >= nv: bad += 1; continue
        if v:
            ax, ay, az = v[3*a:3*a+3]; bx, by, bz = v[3*b:3*b+3]; cx, cy, cz = v[3*c:3*c+3]
            ux, uy, uz = bx-ax, by-ay, bz-az; wx, wy, wz = cx-ax, cy-ay, cz-az
            nx, ny, nz = uy*wz-uz*wy, uz*wx-ux*wz, ux*wy-uy*wx
            if nx*nx+ny*ny+nz*nz < 1e-12: bad += 1; continue
            if nrm:
                s = 0.0
                for k in (a, b, c):
                    s += nrm[3*k]*nx + nrm[3*k+1]*ny + nrm[3*k+2]*nz
                tot += 1
                if s < 0: inv += 1
    if bad: out.append('degenerate-tris x%d/%d' % (bad, len(tri) // 3))
    if any(math.isnan(x) or math.isinf(x) for x in v) or any(math.isnan(x) or math.isinf(x) for x in nrm) or any(math.isnan(x) or math.isinf(x) for x in uv):
        out.append('bad-float')
    if nrm:
        z = 0
        for i in range(nv):
            l = nrm[3*i]**2 + nrm[3*i+1]**2 + nrm[3*i+2]**2
            if not (0.81 < l < 1.21): z += 1
        if z: out.append('zero-normals x%d/%d' % (z, nv))
        if tot >= 8 and inv / tot > 0.5: out.append('inverted-normals %d/%d' % (inv, tot))
    if uv and any(abs(x) > 32 for x in uv): out.append('uv-wild')
    return out

def main():
    mw, outp = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else None)
    idx = {}
    for b in ('Morrowind', 'Tribunal', 'Bloodmoon'):
        idx.update(read_bsa(os.path.join(mw, b + '.bsa')))
    has = set(idx)
    def tex_ok(fn):
        fn = fn.lower().replace('/', '\\')
        stem = fn.rsplit('.', 1)[0]
        for pre in ('textures\\',):
            for ext in ('.dds', '.tga', '.bmp', ''):
                if pre + stem + ext in has or (pre + fn in has): return True
        return False
    res, stats = {}, {'files': 0, 'unparsed': 0, 'ok': 0, 'err': 0}
    unparsed = {}
    for path, (f, off, size) in sorted(idx.items()):
        if not path.endswith('.nif'): continue
        stats['files'] += 1
        f.seek(off); data = f.read(size)
        probs = []
        st = {'shapes': [], 'textures': [], 'sd': {}}
        try:
            walk(data, st)
            stats['ok'] += 1
        except Stop as e:
            stats['unparsed'] += 1; unparsed[str(e)] = unparsed.get(str(e), 0) + 1
            probs.append('unparsed(%s)' % e)
        except Exception as e:
            stats['err'] += 1
            probs.append('parse-error(%s %s)' % (type(e).__name__, e))
        shapes, texs, sd = st['shapes'], st['textures'], st['sd']
        for t in texs:
            if t[0] == 'file' and not tex_ok(t[2]): probs.append('missing-texture %s' % t[2])
        for bi, nm, d, sk, typ in shapes:
            if d in sd:
                for p in check_shape(nm, sd[d]): probs.append('%s: %s' % (nm, p))
        if probs: res[path] = probs
    stats['unparsed_types'] = unparsed
    out = {'stats': stats, 'meshes': res}
    if outp: json.dump(out, open(outp, 'w'), indent=1)
    print(json.dumps(stats))
    print(len(res), 'meshes with findings')

main()
