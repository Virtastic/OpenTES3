#!/usr/bin/env python3
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
"""Draw a post effect's own passes over a small known scene, on the CPU.

stdin: JSON { width, height, sceneWidth?, sceneHeight?, scene, uniforms, passes, probes, png? }
  sceneWidth, sceneHeight  the size the scene is drawn at when the picture has another (a render scale); no png then
  scene     GLSL ES 3.00: `void scene(vec2 uv, out vec4 color, out float depth)`; depth as the depth buffer holds it
  uniforms  { name: number | [2..4 or 16 numbers] }, applied to every program that has the name (ints by their GL type)
  passes    [{ vert, frag, target?, scale?, format?, nearest?, reads: { sampler: target } }] in order, as permutations.mjs
            assembles them. No target = the picture, which the next pass reads as omw_SamplerLastShader.
  shadows   { sampler2DShadow name: { size, scene } }: `float shadow(vec2 uv)`, the depth the light sees first
  pictures  { sampler2D name: { size, scene } }: `vec4 picture(vec2 uv)`, a repeating RGBA8 picture without mip levels
  probes    [[u, v], ...]
stdout: JSON { renderer, before: [rgba...], after: [rgba...], targets: { name: [rgba...] } }, one value per probe.
Exit 3: no software GLES here (the caller skips). LIBGL_ALWAYS_SOFTWARE: never the GPU.
"""
import ctypes
import json
import os
import struct
import sys

os.environ['LIBGL_ALWAYS_SOFTWARE'] = '1'
os.environ['EGL_PLATFORM'] = 'surfaceless'
try:
    egl, gl = ctypes.CDLL('libEGL.so.1'), ctypes.CDLL('libGLESv2.so.2')
except OSError as e:
    print(e, file=sys.stderr)
    sys.exit(3)
P, I, U, F = ctypes.c_void_p, ctypes.c_int, ctypes.c_uint, ctypes.c_float
egl.eglGetDisplay.restype = egl.eglCreateContext.restype = P
egl.eglGetDisplay.argtypes = [P]
egl.eglInitialize.argtypes = [P, P, P]
egl.eglChooseConfig.argtypes = [P, P, P, I, P]
egl.eglCreateContext.argtypes = [P, P, P, P]
egl.eglMakeCurrent.argtypes = [P, P, P, P]
gl.glGetString.restype = ctypes.c_char_p
dpy = egl.eglGetDisplay(None)
if not dpy or not egl.eglInitialize(dpy, None, None):
    sys.exit(3)
cfg, n = P(), I()
egl.eglChooseConfig(dpy, (I * 3)(0x3040, 0x40, 0x3038), ctypes.byref(cfg), 1, ctypes.byref(n))  # RENDERABLE_TYPE ES3
egl.eglBindAPI(0x30A0)
ctx = egl.eglCreateContext(dpy, cfg, None, (I * 3)(0x3098, 3, 0x3038))
if not ctx or not egl.eglMakeCurrent(dpy, None, None, ctx):
    sys.exit(3)
renderer = gl.glGetString(0x1F01).decode()
if 'llvmpipe' not in renderer and 'softpipe' not in renderer:
    print('not a software renderer: ' + renderer, file=sys.stderr)
    sys.exit(3)

job = json.load(sys.stdin)
W, H = job['width'], job['height']
SW, SH = job.get('sceneWidth', W), job.get('sceneHeight', H)
RGBA16F, R32F, R16F = (0x881A, 0x1908, 0x140B), (0x822E, 0x1903, 0x1406), (0x822D, 0x1903, 0x140B)
RGBA8 = (0x8058, 0x1908, 0x1401)
FORMATS = {'rgba8': RGBA8, 'rgba16f': RGBA16F, 'r16f': R16F, 'r32f': R32F}


def fail(what):
    print(what, file=sys.stderr)
    sys.exit(1)


shadows = {}


def program(vert, frag, label):
    p = gl.glCreateProgram()
    for kind, src in ((0x8B31, vert), (0x8B30, frag)):
        s = gl.glCreateShader(kind)
        b = ctypes.c_char_p(src.encode())
        gl.glShaderSource(s, 1, ctypes.byref(b), None)
        gl.glCompileShader(s)
        ok, log = I(), ctypes.create_string_buffer(4000)
        gl.glGetShaderiv(s, 0x8B81, ctypes.byref(ok))
        if not ok.value:
            gl.glGetShaderInfoLog(s, 4000, None, log)
            fail(f"{label} {'vertex' if kind == 0x8B31 else 'fragment'}: {log.value.decode()[:1500]}")
        gl.glAttachShader(p, s)
    gl.glBindAttribLocation(p, 0, b'_omw_Vertex')
    gl.glLinkProgram(p)
    ok, log = I(), ctypes.create_string_buffer(4000)
    gl.glGetProgramiv(p, 0x8B82, ctypes.byref(ok))
    if not ok.value:
        gl.glGetProgramInfoLog(p, 4000, None, log)
        fail(f'{label} link: {log.value.decode()[:1500]}')
    return p


def target(w, h, fmt, linear):
    t, f = U(), U()
    gl.glGenTextures(1, ctypes.byref(t))
    gl.glBindTexture(0x0DE1, t)
    gl.glTexImage2D(0x0DE1, 0, fmt[0], w, h, 0, fmt[1], fmt[2], None)
    for k, v in ((0x2801, 0x2601 if linear else 0x2600), (0x2800, 0x2601 if linear else 0x2600), (0x2802, 0x812F), (0x2803, 0x812F)):
        gl.glTexParameteri(0x0DE1, k, v)
    gl.glGenFramebuffers(1, ctypes.byref(f))
    gl.glBindFramebuffer(0x8D40, f)
    gl.glFramebufferTexture2D(0x8D40, 0x8CE0, 0x0DE1, t, 0)
    if gl.glCheckFramebufferStatus(0x8D40) != 0x8CD5:
        fail('framebuffer incomplete')
    return t, f, w, h


def draw(p, dst, uniforms, samplers, label):
    gl.glBindFramebuffer(0x8D40, dst[1])
    gl.glViewport(0, 0, dst[2], dst[3])
    gl.glUseProgram(p)
    count = I()
    gl.glGetProgramiv(p, 0x8B86, ctypes.byref(count))
    unit = 0
    for i in range(count.value):
        name, size, kind = ctypes.create_string_buffer(200), I(), U()
        gl.glGetActiveUniform(p, i, 200, None, ctypes.byref(size), ctypes.byref(kind), name)
        key, k = name.value.decode(), kind.value
        loc = gl.glGetUniformLocation(p, name.value)
        if k == 0x8B5E:  # sampler2D
            if key not in samplers:
                fail(f'{label}: nothing given for the sampler {key}')
            gl.glActiveTexture(0x84C0 + unit)
            gl.glBindTexture(0x0DE1, samplers[key][0])
            gl.glUniform1i(loc, unit)
            unit += 1
            continue
        if k == 0x8B62:  # sampler2DShadow
            if key not in shadows:
                fail(f'{label}: nothing given for the shadow map {key}')
            gl.glActiveTexture(0x84C0 + unit)
            gl.glBindTexture(0x0DE1, shadows[key])
            gl.glUniform1i(loc, unit)
            unit += 1
            continue
        if key not in uniforms:
            fail(f'{label}: nothing given for the uniform {key}')
        v = uniforms[key]
        v = v if isinstance(v, list) else [v]
        if k in (0x1404, 0x8B56):  # int, bool
            gl.glUniform1i(loc, int(v[0]))
        elif k == 0x8B5C:
            gl.glUniformMatrix4fv(loc, 1, 0, (F * 16)(*v))
        else:
            {1: gl.glUniform1fv, 2: gl.glUniform2fv, 3: gl.glUniform3fv, 4: gl.glUniform4fv}[len(v)](loc, 1, (F * len(v))(*v))
    gl.glDrawArrays(4, 0, 3)
    if e := gl.glGetError():
        fail(f'{label}: GL error {e:#x}')


def shadow_map(size, source, uniforms, label):
    t, f = U(), U()
    gl.glGenTextures(1, ctypes.byref(t))
    gl.glBindTexture(0x0DE1, t)
    gl.glTexImage2D(0x0DE1, 0, 0x81A6, size, size, 0, 0x1902, 0x1405, None)  # DEPTH_COMPONENT24, as the engine's
    for k, v in ((0x2801, 0x2601), (0x2800, 0x2601), (0x2802, 0x812F), (0x2803, 0x812F), (0x884C, 0x884E), (0x884D, 0x0203)):
        gl.glTexParameteri(0x0DE1, k, v)
    gl.glGenFramebuffers(1, ctypes.byref(f))
    gl.glBindFramebuffer(0x8D40, f)
    gl.glFramebufferTexture2D(0x8D40, 0x8D00, 0x0DE1, t, 0)
    gl.glDrawBuffers(1, (U * 1)(0))
    gl.glEnable(0x0B71)
    gl.glDepthFunc(0x0207)
    frag = '#version 300 es\nprecision highp float; in vec2 uv;\n' + source + '\nvoid main() { gl_FragDepth = shadow(uv); }'
    draw(program(FULL, frag, label), (t, f, size, size), uniforms, {}, label)
    gl.glDisable(0x0B71)
    return t


def read(t):
    b = (F * (t[2] * t[3] * 4))()
    gl.glBindFramebuffer(0x8D40, t[1])
    gl.glReadPixels(0, 0, t[2], t[3], 0x1908, 0x1406, b)
    return b


def probe(t):
    b, out = read(t), []
    for u, v in job['probes']:
        i = (min(int(v * t[3]), t[3] - 1) * t[2] + min(int(u * t[2]), t[2] - 1)) * 4
        out.append([round(x, 5) for x in b[i:i + 4]])
    return out


vao, vbo = U(), U()
gl.glGenVertexArrays(1, ctypes.byref(vao))
gl.glBindVertexArray(vao)
gl.glGenBuffers(1, ctypes.byref(vbo))
gl.glBindBuffer(0x8892, vbo)
tri = (F * 9)(-1, -1, 0, 3, -1, 0, -1, 3, 0)
gl.glBufferData(0x8892, ctypes.sizeof(tri), tri, 0x88E4)
gl.glVertexAttribPointer(0, 3, 0x1406, 0, 0, None)
gl.glEnableVertexAttribArray(0)

FULL = '#version 300 es\nlayout(location = 0) in vec3 at; out vec2 uv; void main() { uv = at.xy * 0.5 + 0.5; gl_Position = vec4(at.xy, 0.0, 1.0); }'
HEAD = '#version 300 es\nprecision highp float; in vec2 uv; out vec4 o;\n' + job['scene']
if job.get('png') and (SW, SH) != (W, H):
    fail('no png of a scene that has another size than the picture')
picture, depth = target(SW, SH, RGBA16F, True), target(SW, SH, R32F, False)  # the opaque depth is NEAREST on the web
draw(program(FULL, HEAD + '\nvoid main() { float d; scene(uv, o, d); }', 'scene colour'), picture, job['uniforms'], {}, 'scene colour')
draw(program(FULL, HEAD + '\nvoid main() { float d; vec4 c; scene(uv, c, d); o = vec4(d); }', 'scene depth'), depth, job['uniforms'], {}, 'scene depth')
for name, m in job.get('shadows', {}).items():
    shadows[name] = shadow_map(m['size'], m['scene'], job['uniforms'], 'shadow map ' + name)
pictures = {}
for name, m in job.get('pictures', {}).items():
    pictures[name] = target(m['size'], m['size'], RGBA8, True)
    for wrap in (0x2802, 0x2803):
        gl.glTexParameteri(0x0DE1, wrap, 0x2901)  # still bound
    draw(program(FULL, '#version 300 es\nprecision highp float; in vec2 uv; out vec4 o;\n' + m['scene'] + '\nvoid main() { o = picture(uv); }', 'picture ' + name),
         pictures[name], job['uniforms'], {}, 'picture ' + name)
before = probe(picture)
targets, first = {}, read(picture) if job.get('png') else None
for n, p in enumerate(job['passes']):
    label = p.get('name', f'pass {n}')
    if p.get('target'):
        if p['target'] not in targets:
            targets[p['target']] = target(int(W * p.get('scale', 1)), int(H * p.get('scale', 1)), FORMATS[p.get('format', 'rgba16f')], not p.get('nearest'))
        dst = targets[p['target']]
    else:
        dst = target(W, H, RGBA16F, True)
    reads = {s: targets[t] for s, t in p.get('reads', {}).items()}
    draw(program(p['vert'], p['frag'], label), dst, job['uniforms'], {'omw_SamplerDepth': depth, 'omw_SamplerLastShader': picture, **pictures, **reads}, label)
    if not p.get('target'):
        picture = dst
if job.get('png'):  # before | after, side by side, gamma 2.2
    import zlib
    rows, last = [], read(picture)
    for y in range(H - 1, -1, -1):
        row = bytearray([0])
        for b in (first, last):
            for x in range(W):
                i = (y * W + x) * 4
                row += bytes(int(max(0.0, min(1.0, c)) ** (1 / 2.2) * 255 + 0.5) for c in b[i:i + 3])
        rows.append(bytes(row))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    with open(job['png'], 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', W * 2, H, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(b''.join(rows))) + chunk(b'IEND', b''))
print(json.dumps({'renderer': renderer, 'before': before, 'after': probe(picture), 'targets': {k: probe(t) for k, t in targets.items()}}))
