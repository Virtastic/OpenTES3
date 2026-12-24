// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1614 (OT3-1499, OT3-1065 pass 281 gap): THE INTEGRATED-GPU TIER CAP, proven in a browser with NO
// page change. The harness GPU is the Arc A750, which play/index.html omwGpuClass classes dgpu, so a
// normal run only proves a discrete GPU is not capped. This scenario makes the browser REPORT an
// integrated GPU before the page runs (opts.newDocScript, IGPU_SCRIPT):
//   - WebGL: WebGL(2)RenderingContext.prototype.getParameter answers UNMASKED_RENDERER_WEBGL
//     (0x9246) and RENDERER (0x1F01) with IGPU_GL (an Intel UHD 620 ANGLE string);
//   - WebGPU (a WebGPU run): GPUAdapter.prototype.info answers vendor intel, architecture gen-9 and
//     an integrated description, over the real adapter's other fields; requestAdapterInfo the same;
//   - navigator.deviceMemory answers 8, which is how the tier is forced to HIGH: the page's own
//     detection (deviceMemory >= 8 -> high). ?tier= is NOT used, because a forced ?tier= skips the
//     cap by design (omwTierGpuCap).
// The rendering itself still runs on the Arc; only what the page reads is spoofed.
//
// Leg 1, CAPPED (no query): the [tier] line is '[tier] high ... gpu=igpu cap=shadow2048,vd12288,godrays0,pbr0,gen0,bloom0';
//   /settings.cfg's [Post Processing] chain has neither ssao nor godrays, and no 'web float scene = true'.
// Leg 2, ?igpucap=0 (uncapped): '[tier] high ... gpu=igpu' with no cap=; the chain has ssao and godrays
//   (HDR stays off either way on a WebGL2 boot: omwHdrTierDefault excludes iGPUs by GL name; not asserted).
//
// Needs the iGPU cap on the page (rank2-all-r2.diff / OT3-1499 IG1): on a page without it the [tier]
// line has no gpu= and leg 1 FAILS, which is the point.
// Run (images already baked): SCENARIOS=s1614 ... bash ci/jenkins/run-harness.sh  (HARNESS_RENDERER=webgpu too)
// Pinned without a browser by server/test/s1614plan.test.ts.
import assert from 'node:assert/strict';
import { KEEP_PAGE_LINES, pageLines } from './_wgproof.mjs';

export const IGPU_GL = 'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)';
export const IGPU_INFO = { vendor: 'intel', architecture: 'gen-9', device: '0x5917', description: 'Intel(R) UHD Graphics 620' };
export const CAP = 'shadow2048,vd12288,godrays0,pbr0,gen0,bloom0';
export const IGPU_SCRIPT = '(function(){'
  + 'var GL=' + JSON.stringify(IGPU_GL) + ', INFO=' + JSON.stringify(IGPU_INFO) + ';'
  + "['WebGLRenderingContext','WebGL2RenderingContext'].forEach(function(n){ try { var P = self[n] && self[n].prototype; if (!P) return; var o = P.getParameter;"
  + ' P.getParameter = function(p){ if (p === 0x9246 || p === 0x1F01) return GL; return o.apply(this, arguments); }; } catch (e) {} });'
  + ' try { var A = self.GPUAdapter && self.GPUAdapter.prototype; if (A) {'
  + "  var d = Object.getOwnPropertyDescriptor(A, 'info');"
  + '  var merge = function(r){ var out = {}; try { for (var k in r) out[k] = r[k]; } catch (e) {} for (var j in INFO) out[j] = INFO[j]; out.isFallbackAdapter = false; return out; };'
  + "  Object.defineProperty(A, 'info', { get: function(){ return merge(d && d.get ? d.get.call(this) : {}); }, configurable: true });"
  + '  var ri = A.requestAdapterInfo; if (ri) A.requestAdapterInfo = function(){ return Promise.resolve(ri.apply(this, arguments)).then(merge); };'
  + ' } } catch (e) {}'
  + " try { Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: function(){ return 8; }, configurable: true }); } catch (e) {}"
  + '})();';
const JOIN = { joinTimeoutMs: 240_000 };
const READ_CFG = "(function(){try{var fs=(typeof FS!=='undefined')?FS:(window.Module&&Module.FS);return fs?fs.readFile('/settings.cfg',{encoding:'utf8'}):''}catch(e){return ''}})()";

/** The problems with one boot (empty = pass). log: the page log; cfg: /settings.cfg; capped: leg 1. */
/** off: what the server's config takes from everybody ([fx] off); the uncapped chain is then without it. */
export function capVerdict(log, cfg, capped, off = []) {
  const bad = [];
  const tier = String(log).split('\n').find((l) => l.startsWith('[tier] ')) || '';
  if (!tier) return ['no [tier] line in the page log'];
  if (!/^\[tier\] high /.test(tier)) bad.push(`tier is not high (deviceMemory=8 should pick it): ${tier}`);
  if (!/ gpu=igpu\b/.test(tier)) bad.push(`the page did not class the spoofed adapter igpu: ${tier}`);
  const cap = (/ cap=(\S+)/.exec(tier) || [])[1] || '';
  if (capped && cap !== CAP) bad.push(`cap=${cap || '(none)'}, expected ${CAP}`);
  if (!capped && cap) bad.push(`?igpucap=0 still capped: cap=${cap}`);
  const chain = ((/\[Post Processing\][^[]*?\nchain = ([^\n]*)/.exec(String(cfg)) || [])[1] || '').split(',').map((s) => s.trim());
  if (!chain[0]) bad.push('no [Post Processing] chain in /settings.cfg');
  else if (capped) {
    if (chain.includes('ssao')) bad.push(`capped chain has ssao: ${chain}`);
    if (chain.includes('godrays')) bad.push(`capped chain has godrays: ${chain}`);
    if (/\nweb float scene = true/.test(String(cfg))) bad.push('capped boot writes web float scene = true');
  } else {
    for (const t of ['ssao', 'godrays']) {
      if (chain.includes(t) === off.includes(t)) bad.push(`uncapped high chain ${off.includes(t) ? 'has' : 'lacks'} ${t}: ${chain}`);
    }
  }
  return bad;
}

async function leg(ctx, name, extra, capped) {
  const c = await ctx.launchClient(name, extra, { ...JOIN, newDocScript: IGPU_SCRIPT + KEEP_PAGE_LINES });
  const gl = await c.eval('String(window.__omwGlRenderer || "")');
  const log = (await pageLines(c)).join('\n');
  const cfg = String(await c.eval(READ_CFG));
  const tier = log.split('\n').find((l) => l.startsWith('[tier] ')) || '';
  ctx.log(`${name}: GL renderer read "${gl}"; ${tier}`);
  const off = await c.eval('JSON.stringify((window.__omwFx && window.__omwFx.off) || [])').then(JSON.parse).catch(() => []);
  const bad = capVerdict(log, cfg, capped, off);
  assert.equal(await c.eval('window.omw.state.state'), 'Joined', `${name}: did not join`);
  assert.deepEqual(bad, [], `${name}: ${bad.join('; ')}`);
  c.close();
  return tier;
}

export default async function run(ctx) {
  const t1 = await leg(ctx, 'igpu-capped', '', true);
  ctx.log(`leg 1 PASS: spoofed UHD 620 -> ${t1}; no ssao, no godrays, no float scene`);
  const t2 = await leg(ctx, 'igpu-uncapped', '&igpucap=0', false);
  ctx.log(`leg 2 PASS: ?igpucap=0 -> ${t2}; ssao and godrays in the chain, but for what the server has switched off`);
  ctx.log('PASS: iGPU cap (capped by default, off with ?igpucap=0)');
}
