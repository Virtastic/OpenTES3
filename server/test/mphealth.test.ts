// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-196: deploy/mp-health.py reports region handoffs and phase shifts, and no longer has a
// world reap / world switch section. Run against a test log.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = join(process.cwd(), '..', 'deploy', 'mp-health.py');
test('mp-health.py: handoff and phase-shift counts appear; no world reap/switch section',
  existsSync(script) ? {} : { skip: 'deploy/ is not part of the server image' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'mphealth-'));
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
  assert.match(out, /region handoffs[^\n]*\n\s+2\s+west -> east\n\s+1\s+east -> west/);
  assert.match(out, /phase shifts[^\n]*\n\s+1\s+base -> blight/);
  assert.ok(!/worlds reaped/.test(out) && !/world switches/.test(out) && !/worlds started/.test(out));
});

// OT3-258: the WebGPU opt-in section appears only when some boot asked for a renderer.
test('mp-health.py: renderer opt-in section only when a boot opted in', existsSync(script) ? {} : { skip: 'deploy/ is not part of the server image' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'mphealth-r-'));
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
  assert.match(out2, /renderer opt-in[^\n]*\n\s+1\s+webgpu \(asked by url\)/);
  assert.match(out2, /1\s+webgl2 \(fallback from webgpu, asked by setting: missing-feature:texture-compression-bc\)/);
  assert.match(out2, /1\s+webgpu \(asked by url\)\n/);
  assert.match(out2, /1\s+webgl2 \(asked by setting, fell back: missing-feature:texture-compression-bc\)/);
  assert.match(out2, /1\s+webgpu on nvidia\/ampere/);
  assert.match(out2, /WebGPU device losses: 1/);
  assert.match(out2, /webgpu\s+fps p50 58\.0/);
  assert.ok(!/browser errors[\s\S]*device lost/.test(out2), 'a device loss is counted here, not as a browser error');
});
