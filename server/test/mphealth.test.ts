// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-196: deploy/mp-health.py reports region handoffs and phase shifts, and no longer has a
// world reap / world switch section. Run against a test log.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = join(process.cwd(), '..', 'deploy', 'mp-health.py');
test('mp-health.py: handoff and phase-shift counts appear; no world reap/switch section',
  existsSync(script) ? {} : { skip: 'deploy/ is not part of the server image' }, () => {
  const dir = tmpDir('mphealth-');
  const log = join(dir, 'openmw-mp.log');
  const ts = new Date().toISOString();
  const line = (o: object) => JSON.stringify({ ts, level: 'info', ...o });
  writeFileSync(log, [
    line({ event: 'region.handoff', from: 'west', to: 'east', name: 'A' }),
    line({ event: 'region.handoff', from: 'west', to: 'east', name: 'B' }),
    line({ event: 'region.handoff', from: 'east', to: 'west', name: 'A' }),
    line({ event: 'phase.shift', from: '', to: 'blight' }),
    line({ event: 'world.reaped', reason: 'idle' }), // a stale v1 line: ignored, not reported
    line({ event: 'client.log', session: 's1', text: '[boot] switchMs=900 ' }),
  ].join('\n') + '\n');
  const out = execFileSync('python3', [script, '--log', log, '--hours', '1'],
    { encoding: 'utf8' });
  srcMatch(out, /region handoffs[^\n]*\n\s+2\s+west -> east\n\s+1\s+east -> west/);
  srcMatch(out, /phase shifts[^\n]*\n\s+1\s+base -> blight/);
  assert.ok(!/worlds reaped/.test(out) && !/world switches/.test(out) && !/worlds started/.test(out));
});

// OT3-258: the WebGPU opt-in section appears only when some boot asked for a renderer.
test('mp-health.py: renderer opt-in section only when a boot opted in', existsSync(script) ? {} : { skip: 'deploy/ is not part of the server image' }, () => {
  const dir = tmpDir('mphealth-r-');
  const ts = new Date().toISOString();
  const line = (o: object) => JSON.stringify({ ts, level: 'info', ...o });
  const tel = (extra: string) => line({ event: 'client.log', session: 's1', text: `[telemetry] fps=58.0 worstFrameMs=30 pumps=58 frameMs=9 tier=mid${extra} cell=Balmora` });
  const plain = join(dir, 'plain.log');
  writeFileSync(plain, [tel(''), tel('')].join('\n') + '\n');
  const out1 = execFileSync('python3', [script, '--log', plain, '--hours', '1'], { encoding: 'utf8' });
  assert.ok(!/renderer opt-in/.test(out1), 'a WebGL2-only log prints no renderer section');
  const opted = join(dir, 'opted.log');
  writeFileSync(opted, [
    line({ event: 'client.log', session: 's1', text: '[renderer] webgpu (asked by url) adapter=nvidia/ampere optional=timestamp-query' }),
    line({ event: 'client.log', session: 's2', text: '[renderer] webgl2 (fallback from webgpu, asked by setting: missing-feature:texture-compression-bc) adapter=qualcomm/' }),
    line({ event: 'client.log', session: 's1', text: '[gpu] device lost (WebGPU context lost) reason=1 n=1 driver reset' }),
    tel(' renderer=webgpu rAsk=url adapter=nvidia/ampere gpuLost=0'),
    tel(' renderer=webgl2 rAsk=setting rFallback=missing-feature:texture-compression-bc gpuLost=0'),
  ].join('\n') + '\n');
  const out2 = execFileSync('python3', [script, '--log', opted, '--hours', '1'], { encoding: 'utf8' });
  srcMatch(out2, /renderer opt-in[^\n]*\n\s+1\s+webgpu \(asked by url\)/);
  srcMatch(out2, /1\s+webgl2 \(fallback from webgpu, asked by setting: missing-feature:texture-compression-bc\)/);
  srcMatch(out2, /1\s+webgpu \(asked by url\)\n/);
  srcMatch(out2, /1\s+webgl2 \(asked by setting, fell back: missing-feature:texture-compression-bc\)/);
  srcMatch(out2, /1\s+webgpu on nvidia\/ampere/);
  srcMatch(out2, /WebGPU device losses: 1/);
  srcMatch(out2, /webgpu\s+fps p50 58\.0/);
  assert.ok(!/browser errors[\s\S]*device lost/.test(out2), 'a device loss is counted here, not as a browser error');
  // OT3-255/258: a running WebGPU that gave up (the tab reloads onto WebGL2), by reason; error windows.
  const failed = join(dir, 'failed.log');
  writeFileSync(failed, [
    line({ event: 'client.log', session: 's1', text: '[renderer] webgpu (asked by policy) adapter=intel/gen-12hp optional=none' }),
    line({ event: 'client.log', session: 's1', text: '[renderer] webgpu failed: gpu-errors (30 in 10 s, last type=2: Invalid BindGroup) -- reloading on webgl2' }),
    line({ event: 'client.log', session: 's2', text: '[renderer] webgpu failed: device-lost (reason=1) -- reloading on webgl2' }),
    line({ event: 'client.log', session: 's3', text: '[renderer] webgpu failed: device-lost (reason=1) -- reloading on webgl2' }),
    line({ event: 'client.log', session: 's4', text: '[renderer] webgpu failed: gpu-stuck (frame 7 did not finish in 20 s) -- reloading on webgpu, lighter (R4)' }),
    line({ event: 'client.log', session: 's4', text: '[renderer] step to=webgpu why=gpu-stuck fam=chrome-desktop' }),
    line({ event: 'client.log', session: 's5', text: '[renderer] boot to=webgl2 why=no-adapter fam=firefox' }),
    line({ event: 'client.log', session: 's6', text: '[renderer] step to=webgl2 why=device-lost fam=firefox' }),
    line({ event: 'client.log', session: 's7', text: '[renderer] back to=webgpu why=gpu-stuck fam=chrome-desktop after=34' }),
    tel(' renderer=webgpu rAsk=policy adapter=intel/gen-12hp gpuLost=0 gpuErr=12'),
    tel(' renderer=webgpu rAsk=policy adapter=intel/gen-12hp gpuLost=0 gpuErr=0'),
  ].join('\n') + '\n');
  const out3 = execFileSync('python3', [script, '--log', failed, '--hours', '1'], { encoding: 'utf8' });
  srcMatch(out3, /given up while running[^\n]*\n\s+2\s+device-lost\n\s+1\s+gpu-errors\n/);
  assert.ok(!/given up while running[^.]*gpu-stuck/.test(out3), 'WebGPU started anew: not given up');
  srcMatch(out3, /\n\s+1\s+step webgpu\s+gpu-stuck \(chrome-desktop\)\n/);
  srcMatch(out3, /\n\s+1\s+boot webgl2\s+no-adapter \(firefox\)\n/);
  srcMatch(out3, /graphics card lost or given up: 2 reloads, 1 back in the world, after 34 s \(median\), 34 s \(longest\)/); // finding 1775
  srcMatch(out3, /windows of a client whose graphics had errors \(WebGPU errors, or draws WebGL2 refused\): 1/);
  assert.ok(!/boots by choice:[^.]*webgpu failed/.test(out3), 'a failure is not a boot choice');
});

// OT3-960: WebGPU refused on a software adapter is counted (by adapter), once per refusal, and the
// adapter's description rides the telemetry.
test('mp-health.py: software WebGPU adapters refused, counted once each, by adapter', existsSync(script) ? {} : { skip: 'deploy/ is not part of the server image' }, () => {
  const dir = tmpDir('mphealth-sw-');
  const ts = new Date().toISOString();
  const line = (o: object) => JSON.stringify({ ts, level: 'info', ...o });
  const tel = (extra: string) => line({ event: 'client.log', session: 's1', text: `[telemetry] fps=58.0 worstFrameMs=30 pumps=58 frameMs=9 tier=mid${extra} cell=Balmora` });
  const log = join(dir, 'sw.log');
  writeFileSync(log, [
    // the page's probe refused it
    line({ event: 'client.log', session: 's1', text: '[renderer] webgl2 (fallback from webgpu, asked by setting: software-adapter) adapter=google/swiftshader desc=SwiftShader_Device_(Subzero) software=swiftshader' }),
    // the engine refused its own adapter; the reload says failed-this-tab (not counted again)
    line({ event: 'client.log', session: 's2', text: '[renderer] engine adapter=google/swiftshader software=fallback (probe had intel/gen-12hp)' }),
    line({ event: 'client.log', session: 's2', text: '[renderer] webgpu failed: software-adapter (fallback: google/swiftshader) -- reloading on webgl2' }),
    line({ event: 'client.log', session: 's2', text: '[renderer] webgl2 (fallback from webgpu, asked by setting: failed-this-tab:software-adapter)' }),
    tel(' renderer=webgpu rAsk=setting adapter=intel/gen-12hp adapterDesc=Intel(R)_Arc(tm)_A750_Graphics_(DG2) gpuLost=0 gpuErr=0'),
    tel(' renderer=webgpu rAsk=url adapter=google/swiftshader adapterDesc=SwiftShader_Device gpuSw=swiftshader gpuLost=0 gpuErr=0'),
  ].join('\n') + '\n');
  const out = execFileSync('python3', [script, '--log', log, '--hours', '1'], { encoding: 'utf8' });
  srcMatch(out, /WebGPU refused on a software adapter[^\n]*: 2\n\s+1\s+google\/swiftshader \(SwiftShader_Device_\(Subzero\)\)\n\s+1\s+google\/swiftshader\n/);
  srcMatch(out, /given up while running[^\n]*\n\s+1\s+software-adapter\n/);
  srcMatch(out, /1\s+webgpu on intel\/gen-12hp \(Intel\(R\)_Arc\(tm\)_A750_Graphics_\(DG2\)\)\n/);
  srcMatch(out, /1\s+webgpu on google\/swiftshader \(SwiftShader_Device\) SOFTWARE \(swiftshader\)/);
  assert.ok(!/boots by choice:[^.]*engine adapter/.test(out), 'the engine adapter line is not a boot choice');
});
