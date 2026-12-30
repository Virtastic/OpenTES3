#!/usr/bin/env python3
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
"""How much work a WGSL shader is on an Intel GPU (OT3-2584): instructions as Mesa's compiler counts them, and the
milliseconds that would be on a UHD 620. Compiles only, draws nothing; needs an Intel GPU with Mesa and naga.

  intel-count.py [--naga PATH] [--node N] FILE.wgsl:ENTRY[:STAGE] ...      STAGE vert, frag (default) or comp

A fragment shader's ms are for one full cover of 1920x1080. A compute shader's are for 1,000 invocations: an
invocation is one thing tested, not one workgroup.

COMPUTED, NOT MEASURED, and a floor: (instructions + 3 x math) x invocations / (24 EU x 8 lanes x 1.0 GHz). Every
branch and one turn of every loop is counted once. Left out: memory and texture bandwidth, blending, waiting. A laptop
that throttles to 0.6-0.8 GHz needs a third to two thirds more. The compiler runs for this machine's GPU, so its count
for a UHD 620 differs somewhat; compare two shaders with it rather than trusting one number.
"""
import argparse, ctypes as C, os, re, subprocess, sys, tempfile

PIXELS, LANES_HZ = 1920 * 1080, 24 * 8 * 1.0e9
STAGES = {'vert': (0x8B31, 'vs'), 'frag': (0x8B30, 'fs'), 'comp': (0x91B9, 'cs')}


def summary(dump):
    """INTEL_DEBUG's text -> [(simd, instructions, math)], one row per width the compiler made."""
    rows = []
    for part in re.split(r'(?=^Native code for )', dump, flags=re.M)[1:]:
        m = re.search(r'^SIMD(\d+) shader: (\d+) inst', part, flags=re.M)
        if m:
            rows.append((int(m[1]), int(m[2]), len(re.findall(r'^\s*(?:\([^)]*\)\s*)?math\b', part, flags=re.M))))
    return rows


def milliseconds(instructions, math, invocations):
    return (instructions + 3 * math) * invocations / LANES_HZ * 1000


def context(node):
    egl, gl = C.CDLL('libEGL.so.1'), C.CDLL('libGLESv2.so.2')
    vp = C.c_void_p
    egl.eglGetPlatformDisplay.restype = vp
    egl.eglGetPlatformDisplay.argtypes = [C.c_uint, vp, vp]
    egl.eglGetProcAddress.restype = vp
    query = C.CFUNCTYPE(C.c_uint, C.c_int, C.POINTER(vp), C.POINTER(C.c_int))(egl.eglGetProcAddress(b'eglQueryDevicesEXT'))
    devices, n = (vp * 16)(), C.c_int()
    query(16, devices, C.byref(n))
    egl.eglInitialize.argtypes = [vp] * 3
    egl.eglChooseConfig.argtypes = [vp, vp, vp, C.c_int, vp]
    egl.eglCreateContext.argtypes, egl.eglCreateContext.restype = [vp] * 4, vp
    egl.eglMakeCurrent.argtypes = [vp] * 4
    gl.glGetString.restype = C.c_char_p
    for i in range(n.value) if node is None else [node]:
        dpy = egl.eglGetPlatformDisplay(0x313F, devices[i], None)  # EGL_PLATFORM_DEVICE_EXT
        if not dpy or not egl.eglInitialize(dpy, None, None):
            continue
        egl.eglBindAPI(0x30A0)
        cfg, k = vp(), C.c_int()
        egl.eglChooseConfig(dpy, (C.c_int * 5)(0x3040, 0x40, 0x3033, 0, 0x3038), C.byref(cfg), 1, C.byref(k))
        ctx = egl.eglCreateContext(dpy, cfg, None, (C.c_int * 5)(0x3098, 3, 0x30FB, 1, 0x3038))
        if ctx and egl.eglMakeCurrent(dpy, None, None, ctx):
            name = gl.glGetString(0x1F01).decode()
            if 'Intel' in name:
                return gl, name
    sys.exit('no Intel GPU with Mesa here (OpenGL ES 3.1)')


def compile_one(gl, stage, source):
    """Links `source` alone (a separable program) and returns what the compiler printed about it."""
    kind = STAGES[stage][0]
    gl.glCreateShaderProgramv.restype = C.c_uint
    text = C.c_char_p(source.encode())
    with tempfile.TemporaryFile() as out:
        sys.stderr.flush()
        saved = os.dup(2)
        os.dup2(out.fileno(), 2)
        try:
            program = gl.glCreateShaderProgramv(kind, 1, C.byref(text))
            ok = C.c_int()
            gl.glGetProgramiv(program, 0x8B82, C.byref(ok))
            gl.glFinish()
        finally:
            os.dup2(saved, 2)
            os.close(saved)
        out.seek(0)
        dump = out.read().decode(errors='replace')
    if not ok.value:
        log = C.create_string_buffer(8000)
        gl.glGetProgramInfoLog(program, 8000, None, log)
        raise RuntimeError(log.value.decode(errors='replace')[:2000])
    return dump


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    here = os.path.dirname(os.path.abspath(__file__))
    ap.add_argument('--naga', default=os.environ.get('NAGA', os.path.join(here, '..', '..', '.tools', 'bin', 'naga')))
    ap.add_argument('--node', type=int, help='the EGL device to use (default: the first Intel one)')
    ap.add_argument('shaders', nargs='+')
    args = ap.parse_args()
    stages = [(s.split(':') + ['frag'])[2] for s in args.shaders]
    # Read by the driver when it starts, so before the context.
    os.environ['INTEL_DEBUG'] = ','.join(sorted({STAGES[s][1] for s in stages}))
    os.environ['MESA_SHADER_CACHE_DISABLE'] = 'true'
    gl, name = context(args.node)
    print(f'{name}; ms computed for a UHD 620, a floor')
    failed = 0
    for spec, stage in zip(args.shaders, stages):
        file, entry = spec.split(':')[:2]
        with tempfile.TemporaryDirectory() as tmp:
            glsl = os.path.join(tmp, f'out.{stage}')
            r = subprocess.run([args.naga, file, glsl, '--profile', 'es310', '--entry-point', entry], capture_output=True, text=True)
            try:
                if r.returncode:
                    raise RuntimeError(r.stderr[:2000])
                rows = summary(compile_one(gl, stage, open(glsl).read()))
                if not rows:
                    raise RuntimeError('the compiler printed no instruction count')
            except RuntimeError as e:
                failed += 1
                print(f'{spec}: FAILED\n{e}')
                continue
        n, what = (1000, '1,000 invocations') if stage == 'comp' else (PIXELS, 'a full screen') if stage == 'frag' else (1000, '1,000 vertices')
        for simd, instructions, math in rows:
            print(f'{spec}: SIMD{simd} {instructions} instructions, {math} math: {milliseconds(instructions, math, n):.4f} ms for {what}')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
