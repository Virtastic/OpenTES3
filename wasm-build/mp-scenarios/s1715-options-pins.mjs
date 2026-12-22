// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1715 (OT3-1794, hotfix 15 WebGPU proof, docs/graphics-overhaul/hotfix15-webgpu-proof.md section 3):
// SAVED OPTIONS THE WEBGPU BUNDLE HAS NO SHADERS FOR ARE DROPPED AT BOOT. max lights, clamp lighting,
// wobbly shores (and six more) become shader defines; the WGSL bundle carries only the page's value of
// each, so a player who had changed one saw an undrawn world on every later WebGPU boot. play/index.html
// omwPinnedUserSettings now drops those saved keys before the engine reads the user settings.cfg, on
// WebGPU, and 'max lights = 16' (the old Lighting reset's leftover) on both renderers, logging
// '[cfg] saved settings reset to the page values (<renderer>): <key = value>, ...'.
//
// One retail client, Seyda Neen, the renderer the run gives it (HARNESS_RENDERER=webgpu|both|webgl2).
//   Boot 1: writes the user settings.cfg (/userdata/config/openmw/settings.cfg, IDBFS) with
//     [Shaders] max lights = 16, clamp lighting = true and [Water] wobbly shores = false, syncs it
//     (window.__omwSync, the engine's own save off: seedExpr) and reloads the same tab (same profile).
//   Boot 2, on WebGPU: the [cfg] line names all three, the cfg after boot holds none of them, the world
//     draws (Module._omw_wgpu_last_draws() > 0, a rendered scene) and the telemetry window has
//     missModules = 0.
//   Boot 2, on WebGL2: the [cfg] line names only 'max lights = 16'; clamp lighting and wobbly shores
//     are still in the file (WebGL2 compiles any value).
// NOT ASSERTED (no harness hook reaches them on OpenTES3 now): the Options window's disabled state of
// the pinned rows (settingswindow.cpp applyWebGpuPins) and the Lighting "Reset to defaults" values;
// logged as NOTES. They need a GUI probe before they can be read.
//   HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s1715 ... bash ci/jenkins/run-harness.sh
// WRITTEN, NOT RUN (2026-12-13).
import assert from 'node:assert/strict';
import { KEEP_PAGE_LINES, RETAIL, decision, healthWindows, lastDraws, notScene, pageLines, reloadJoined } from './_wgproof.mjs';

export const bootTimeoutMs = 420_000;
export const windowSize = '1280,720';
export const UCFG = '/userdata/config/openmw/settings.cfg';
export const SEED = { Shaders: { 'max lights': '16', 'clamp lighting': 'true' }, Water: { 'wobbly shores': 'false' } };
export const PINNED_WEBGPU = ['max lights = 16', 'clamp lighting = true', 'wobbly shores = false'];
export const PINNED_WEBGL2 = ['max lights = 16'];

/** settings.cfg text with `seed` ({ section: { key: value } }) set, replacing or adding each key. Pure. */
export function seedCfg(txt, seed) {
  const out = String(txt || '').split('\n');
  for (const [sec, kv] of Object.entries(seed)) {
    let h = out.findIndex((l) => l.trim() === `[${sec}]`);
    if (h < 0) { if (out.length && out[out.length - 1] !== '') out.push(''); out.push(`[${sec}]`); h = out.length - 1; }
    for (const [k, v] of Object.entries(kv)) {
      let end = h + 1;
      while (end < out.length && !/^\s*\[/.test(out[end])) end++;
      const i = out.slice(h + 1, end).findIndex((l) => new RegExp(`^\\s*${k}\\s*=`).test(l));
      if (i >= 0) out[h + 1 + i] = `${k} = ${v}`;
      else out.splice(h + 1, 0, `${k} = ${v}`);
    }
  }
  return out.join('\n');
}
/** The keys of `seed` still present in the cfg text with the seeded value, as 'key = value'. Pure. */
export function seededLeft(txt, seed) {
  const left = [];
  let sec = '';
  for (const l of String(txt || '').split('\n')) {
    const h = /^\s*\[([^\]]+)\]\s*$/.exec(l);
    if (h) { sec = h[1].trim(); continue; }
    const kv = /^\s*([^=#]+?)\s*=\s*(.*?)\s*$/.exec(l);
    if (kv && seed[sec] && seed[sec][kv[1]] === kv[2]) left.push(`${kv[1]} = ${kv[2]}`);
  }
  return left;
}

/**
 * Puts `txt` in the settings.cfg and syncs it. The engine's own save is switched off for the rest of this document:
 * __omwSync (every 15 s, and as the page goes) saves the settings the engine holds, and its writer turns every line
 * it did not load itself into '# invalid setting: ...' (components/settings/parser.cpp).
 */
export const seedExpr = (txt) => `(function(){try{var fs=${FS_EXPR};Module._omw_save_settings=function(){};try{fs.mkdirTree('/userdata/config/openmw')}catch(e){}fs.writeFile(${JSON.stringify(UCFG)},${JSON.stringify(txt)});if(window.__omwSync)window.__omwSync();return 'ok'}catch(e){return String(e)}})()`;

const FS_EXPR = "((typeof FS!=='undefined')?FS:(window.Module&&Module.FS))";
const readCfg = (c) => c.eval(`(function(){try{var fs=${FS_EXPR};return fs&&fs.analyzePath(${JSON.stringify(UCFG)}).exists?fs.readFile(${JSON.stringify(UCFG)},{encoding:'utf8'}):''}catch(e){return ''}})()`).then(String);

export default async function run(ctx) {
  const c = await ctx.launchClient('pins', '', { ...RETAIL, newDocScript: KEEP_PAGE_LINES });
  const d1 = await decision(c);
  const webgpu = d1?.chosen === 'webgpu';
  ctx.log(`renderer ${d1?.chosen ?? '?'} (${d1?.reason ?? d1?.source ?? ''})`);
  await c.dismissTour?.();

  // ---- Boot 1: seed the saved settings, sync, reload.
  const seeded = seedCfg(await readCfg(c), SEED);
  const wrote = await c.eval(seedExpr(seeded));
  assert.equal(wrote, 'ok', `could not write ${UCFG}: ${wrote}`);
  assert.deepEqual(seededLeft(await readCfg(c), SEED).sort(), [...PINNED_WEBGPU].sort(), 'the seeded keys did not land in the file');
  await ctx.sleep(3_000); // the IDBFS sync
  await reloadJoined(ctx, c, { what: 'rejoined after seeding settings.cfg' });

  // ---- Boot 2.
  const d2 = await decision(c);
  assert.equal(d2?.chosen, d1?.chosen, `the renderer changed across the reload (${d1?.chosen} -> ${d2?.chosen})`);
  const want = webgpu ? PINNED_WEBGPU : PINNED_WEBGL2;
  const tag = `[cfg] saved settings reset to the page values (${webgpu ? 'webgpu' : 'webgl2'}): `;
  const line = (await pageLines(c)).find((l) => l.startsWith(tag));
  assert.ok(line, `no "${tag}..." line in the page log: a page without OT3-1794`);
  ctx.log(line);
  const named = line.slice(tag.length).split(', ').map((s) => s.trim());
  assert.deepEqual([...named].sort(), [...want].sort(), `the page dropped ${JSON.stringify(named)}, expected ${JSON.stringify(want)}`);
  const left = seededLeft(await readCfg(c), SEED);
  const keep = PINNED_WEBGPU.filter((k) => !want.includes(k));
  assert.deepEqual([...left].sort(), [...keep].sort(), `after boot 2 the file still holds ${JSON.stringify(left)}, expected ${JSON.stringify(keep)}`);

  await ctx.sleep(10_000); // the restore and the first frames
  const f = await c.frameStats();
  const why = notScene(f);
  assert.equal(why, '', `boot 2: the world does not draw: ${why}`);
  if (webgpu) {
    const draws = await lastDraws(c);
    assert.ok(draws > 0, `boot 2: ${draws} WebGPU draws in the last frame`);
    const h = await healthWindows(ctx, c, 2);
    assert.ok(h, 'no WebGPU health telemetry (an engine without OT3-1793): missModules unread');
    assert.equal(h.missModules, 0, `boot 2: missModules=${h.missModules} (a saved define still reaches the shaders)`);
    ctx.log(`boot 2 webgpu: ${draws} draws, missModules=${h.missModules} missTextures=${h.missTextures}`);
  }
  ctx.log('NOTE: NOT ASSERTED: the Options rows of the pinned keys disabled on WebGPU, and the Lighting "Reset to defaults" values (max lights 32, per-pixel on, clamp off): no GUI probe for them yet');
  ctx.log(`PASS: OT3-1794 on ${webgpu ? 'WebGPU' : 'WebGL2'} (dropped ${named.join(', ')}; world draws)`);
  c.close();
}
