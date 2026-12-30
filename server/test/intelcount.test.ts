// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The shader budgets' counter (wasm-build/webgpu/gen/tools/intel-count.py, OT3-2584): it reads the compiler's text
// and turns it into milliseconds. No GPU needed. Skips without wasm-build/ or python3.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const TOOL = join(import.meta.dirname, '..', '..', 'wasm-build', 'webgpu', 'gen', 'tools', 'intel-count.py');
const skip = !existsSync(TOOL) ? 'wasm-build/ is not part of the server image' : spawnSync('python3', ['--version']).status !== 0 ? 'no python3' : false;

// Cut from a real dump (Arc A750, 2026-12-22): sqrt, exp2, log2 and a division.
const DUMP = `Native code for unnamed fragment shader GLSL2 (src_hash 0x28dee178)
SIMD8 shader: 14 instructions. 0 loops. 100 cycles. 0:0 spills:fills, 1 sends
        mad (8)                   r1:f          r0:f              r5<0>:f           r2:f {F@4}
        math.sqt (8)              r127:f        r1:f              null            {F@4,$0}
(W)     sync.nop (1)                            null                              {$1.dst}
Native code for unnamed fragment shader GLSL2 (src_hash 0x28dee178)
SIMD16 shader: 18 instructions. 0 loops. 108 cycles. 0:0 spills:fills, 1 sends
        math.sqt (16)             r126:f        r4:f              null            {F@4,$0}
        math.exp (16)             r120:f        r11:f             null            {F@3,$1}
(W)     math.log (16)             r122:f        r15:f             null            {F@2,$2}
(+f0.0) math.inv (16)             r124:f        r19:f             null            {F@1,$3}
`;

test('the counter reads instructions and math per width, and computes the ms', { skip }, () => {
  const code = `import importlib.util, json, sys
spec = importlib.util.spec_from_file_location('t', sys.argv[1]); t = importlib.util.module_from_spec(spec); spec.loader.exec_module(t)
print(json.dumps([t.summary(sys.stdin.read()), t.milliseconds(400, 50, t.PIXELS), t.summary('nothing')]))`;
  const r = spawnSync('python3', ['-I', '-B', '-c', code, TOOL], { input: DUMP, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const [rows, ms, none] = JSON.parse(r.stdout) as [number[][], number, unknown[]];
  assert.deepEqual(rows, [[8, 14, 1], [16, 18, 4]]);
  assert.ok(Math.abs(ms - 5.94) < 0.01, `${ms}`); // 550 x 2,073,600 / 192e9
  assert.deepEqual(none, []);
});
