// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1499 / OT3-1065 pass 282: s1614 proves the integrated-GPU tier cap in a browser with no page
// change (an init script spoofs the GL renderer string, the WebGPU adapter info and deviceMemory=8).
// Pinned without a browser: one scenario of that id, both legs wired without ?tier=, the init script
// really spoofs what the page reads, and the verdict accepts exactly the capped / uncapped boots.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1614-igpu-cap.mjs');
const PAGE = join(ROOT, 'play', 'index.html');
const skip = existsSync(DIR) ? false : 'wasm-build/ is not in this build context';
const scen = async () => await import(pathToFileURL(FILE).href) as {
  IGPU_GL: string; IGPU_INFO: Record<string, string>; CAP: string; IGPU_SCRIPT: string;
  capVerdict: (log: string, cfg: string, capped: boolean, off?: string[]) => string[];
};

test('s1614: one scenario of that id, two legs, no forced ?tier=', { skip }, () => {
  assert.equal(readdirSync(DIR).filter((n) => /^s1614-/.test(n)).length, 1);
  const s = readFileSync(FILE, 'utf8');
  assert.match(s, /leg\(ctx, 'igpu-capped', '', true\)/);
  assert.match(s, /leg\(ctx, 'igpu-uncapped', '&igpucap=0', false\)/);
  assert.match(s, /newDocScript: IGPU_SCRIPT/);
  assert.ok(!/launchClient\([^)]*tier=/.test(s), 'a forced ?tier= skips the cap');
});

test('s1614: the init script spoofs GL renderer, WebGPU adapter info and deviceMemory', { skip }, async () => {
  const { IGPU_GL, IGPU_INFO, IGPU_SCRIPT } = await scen();
  class WebGL2RenderingContext { getParameter(p: number) { return p === 0x9246 ? 'ANGLE (Intel, Arc A750)' : 42; } }
  class GPUAdapter { get info() { return { vendor: 'intel', architecture: 'xe-hpg', subgroupMinSize: 8 }; } }
  class Navigator { get deviceMemory() { return 2; } }
  const ctx: Record<string, any> = { WebGL2RenderingContext, GPUAdapter, Navigator, Object, Promise, JSON };
  ctx.self = ctx;
  vm.runInNewContext(IGPU_SCRIPT, ctx);
  const gl = new WebGL2RenderingContext();
  assert.equal(gl.getParameter(0x9246), IGPU_GL);
  assert.equal(gl.getParameter(0x1F01), IGPU_GL);
  assert.equal(gl.getParameter(0x0D33), 42, 'other parameters pass through');
  const info = (new GPUAdapter() as any).info;
  assert.equal(info.vendor, IGPU_INFO.vendor); assert.equal(info.architecture, 'gen-9');
  assert.equal(info.subgroupMinSize, 8, 'the real adapter fields are kept'); assert.equal(info.isFallbackAdapter, false);
  assert.equal((new Navigator() as any).deviceMemory, 8, 'deviceMemory 8 forces the high tier without ?tier=');
});

test('s1614: the spoofed adapter classes igpu and the high tier caps (page function, when landed)', { skip }, async (t) => {
  const html = existsSync(PAGE) ? readFileSync(PAGE, 'utf8') : '';
  if (!html.includes(' function omwGpuClass(') || !html.includes(' function omwTierGpuCap(')) { t.skip('the iGPU cap (rank2-all-r2) is not on this page yet'); return; }
  const { IGPU_GL, IGPU_INFO, CAP } = await scen();
  const pick = (name: string) => {
    const i = html.indexOf(` function ${name}(`); let d = 0, j = html.indexOf('{', i);
    for (; j < html.length; j++) { if (html[j] === '{') d++; else if (html[j] === '}' && --d === 0) break; }
    return html.slice(i, j + 1);
  };
  const vars = html.match(/ var OMW_(SOFTWARE_ADAPTER|AMD_IGPU_NAME|AMD_IGPU_IDS) = [^;]*;/g) || [];
  const c: Record<string, any> = {};
  vm.runInNewContext([...vars, ...['omwSoftwareAdapter', 'omwGpuClass', 'omwTierGpuCap'].map(pick)].join('\n') + '\nthis.cls = omwGpuClass; this.cap = omwTierGpuCap;', c);
  assert.equal(c.cls(IGPU_INFO, IGPU_GL), 'igpu');
  assert.equal(c.cls(null, IGPU_GL), 'igpu');
  const high = vm.runInNewContext(`(${/^ +high: (\{.*\})$/m.exec(html)![1]})`); // the page's own tier row
  assert.equal(c.cap(high, 'igpu', '').cap, CAP);
  assert.equal(c.cap(high, 'igpu', '?igpucap=0').cap, '');
});

test('s1614: capVerdict accepts exactly the capped and the uncapped boots', { skip }, async () => {
  const { capVerdict, CAP } = await scen();
  const T = '[tier] high (navigator.deviceMemory=8, cores=32, lru=192) gpu=igpu';
  const cfg = (chain: string, fs = false) => `[Video]\nx = 1\n[Post Processing]\nenabled = true\nchain = ${chain}\n${fs ? 'web float scene = true\n' : ''}`;
  assert.deepEqual(capVerdict(`a\n${T} cap=${CAP}\nb`, cfg('adjustments'), true), []);
  assert.deepEqual(capVerdict(T, cfg('ssao,godrays,adjustments'), false), []);
  assert.deepEqual(capVerdict(T, cfg('godrays,adjustments'), false, ['contact', 'ssao']), [], 'the server has switched it off');
  assert.match(capVerdict(T, cfg('godrays,adjustments'), false).join(), /lacks ssao/);
  assert.match(capVerdict(T, cfg('ssao,godrays,adjustments'), false, ['ssao']).join(), /has ssao/);
  assert.match(capVerdict(T, cfg('adjustments'), true).join(), /cap=\(none\)/);
  assert.match(capVerdict(`${T} cap=${CAP}`, cfg('ssao,adjustments'), true).join(), /ssao/);
  assert.match(capVerdict(`${T} cap=${CAP}`, cfg('godrays,adjustments'), true).join(), /godrays/);
  assert.match(capVerdict(`${T} cap=${CAP}`, cfg('adjustments', true), true).join(), /float scene/);
  assert.match(capVerdict(`${T} cap=${CAP}`, cfg('ssao,godrays,adjustments'), false).join(), /still capped/);
  assert.match(capVerdict(T.replace('igpu', 'dgpu'), cfg('ssao,godrays,adjustments'), false).join(), /igpu/);
  assert.match(capVerdict(T.replace('high', 'mid'), cfg('ssao,godrays,adjustments'), false).join(), /not high/);
  assert.match(capVerdict('[tier] high (x)', cfg('adjustments'), true).join(), /igpu/, 'a page without the cap fails leg 1');
  assert.deepEqual(capVerdict('', '', true), ['no [tier] line in the page log']);
});
