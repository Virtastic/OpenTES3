// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1170 (G1): the enchantment glow gets its own texture slot (glowMap / glowMapColor) and is added
// after lighting, an emission, instead of sharing envMap / envMapColor with a NIF's sphere-map shine
// (lit like a reflection under 'apply lighting to environment maps', and on a shiny mesh it replaced
// the shine and took the NIF's white colour). Checks: the C++ names and the setting, the shader order
// (both trees), the arithmetic in a dark room, the page's ?glowlit switch, the WebGPU permutations,
// and the host expansion WebGL2 compiles and the WGSL bake translates.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { withPageFns } from './pagecut';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const opts = existsSync(join(ROOT, 'openmw', 'components')) && existsSync(join(ROOT, 'play', 'index.html')) ? {} : { skip: 'openmw/ and play/ are not part of the server image' };
const TREES = ['openmw/files/shaders/compatibility', 'fsroot/resources/shaders/compatibility'];

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

test('OT3-1170: addEnchantedGlow and GlowUpdater use glowMap / glowMapColor (the old envMap names only with the setting off)', opts, () => {
  const src = read('openmw/components/sceneutil/util.cpp');
  const fn = /std::pair<const char\*, const char\*> enchantGlowNames\(bool emissive\)\s*\{([\s\S]*?)\n    \}/.exec(src);
  assert.ok(fn, 'enchantGlowNames');
  srcMatch(fn[1]!, /if \(emissive\)\s*return \{ "glowMap", "glowMapColor" \};\s*return \{ "envMap", "envMapColor" \};/);
  const add = src.slice(src.indexOf('osg::ref_ptr<GlowUpdater> addEnchantedGlow('));
  srcMatch(add, /enchantGlowNames\(Settings::shaders\(\)\.mEnchantGlowEmissive\)/);
  srcMatch(add, /new TextureType\(glowType\)/);
  srcMatch(add, /new osg::Uniform\(glowColorName, glowColor\)/);
  srcNoMatch(add.slice(0, add.indexOf('return glowUpdater;')), /"envMap"|"envMapColor"/, 'no hard-coded env names left in addEnchantedGlow');
  // The updater keeps the name it was made with: setDefaults and removeTexture use it.
  srcMatch(src, /mColorUniform\(enchantGlowNames\(Settings::shaders\(\)\.mEnchantGlowEmissive\)\.second\)/);
  srcMatch(src, /addUniform\(new osg::Uniform\(mColorUniform\.c_str\(\), mColor\)\)/);
  srcMatch(src, /removeUniform\(mColorUniform\)/);
  srcNoMatch(src.slice(src.indexOf('void GlowUpdater::setDefaults'), src.indexOf('void GlowUpdater::apply')), /"envMapColor"/);
});

test('OT3-1170: the ShaderVisitor knows glowMap, and every template outside it reads glowMap = 0', opts, () => {
  srcMatch(read('openmw/components/shader/shadervisitor.cpp'), /const char\* defaultTextures\[\] = \{[^}]*"glowMap" \};/);
  const sm = read('openmw/components/shader/shadermanager.cpp');
  srcMatch(sm, /\{ "glowMap", "0" \}/);
  srcMatch(sm, /\{ "glowMapUV", "0" \}/);
});

test('OT3-1170: objects.frag adds the glow after lighting and before fog; objects.vert gives it the sphere-map UV (both trees)', opts, () => {
  for (const dir of TREES) {
    const frag = read(dir, 'objects.frag');
    assert.ok(/#if @glowMap\n(\/\/[^\n]*\n)*uniform sampler2D glowMap;\nuniform vec4 glowMapColor;\n#endif/.test(frag), `${dir}: glowMap declared under @glowMap`);
    srcMatch(frag, /#if @envMap \|\| @glowMap\nvarying vec2 envMapUV;\n#endif/, dir);
    const lit = frag.indexOf('gl_FragData[0].xyz = gl_FragData[0].xyz * lighting + specular;');
    const glow = frag.indexOf('gl_FragData[0].xyz += texture2D(glowMap, glowTexCoordGen).xyz * glowMapColor.xyz;');
    const fog = frag.indexOf('gl_FragData[0] = applyFogAtPos(');
    assert.ok(lit > 0 && glow > lit && fog > glow, `${dir}: lighting, then the glow, then fog`);
    // The env map keeps its own sampler and colour; the glow never reads them.
    srcMatch(frag, /texture2D\(envMap, envTexCoordGen\)\.xyz \* envMapColor\.xyz/);
    const vert = read(dir, 'objects.vert');
    srcMatch(vert, /#if @envMap \|\| @glowMap\nvarying vec2 envMapUV;\n#endif/, dir);
    srcMatch(vert, /#if @envMap \|\| @glowMap\n[\s\S]*?envMapUV = vec2\(r\.x\/m \+ 0\.5, r\.y\/m \+ 0\.5\);/, dir);
    srcMatch(vert, /#if @envMap \|\| @glowMap \|\| !PER_PIXEL_LIGHTING \|\| @shadows_enabled\n    vec3 viewNormal/, dir);
  }
});

test('OT3-1170: in a dark tomb the emitted glow keeps its vanilla strength; lit like a reflection it fell under 5/255', opts, () => {
  // The arithmetic of the ticket: glow frame mean luma 0.069, peak 0.55, a bright colour (luma 0.84),
  // interior lighting at the page's floor (minimum interior brightness 0.25).
  const frameMean = 0.069, crest = 0.55, colour = 0.84, lighting = 0.25, diffuse = 0.3;
  const litGlow = (g: number) => (diffuse + g * colour) * lighting; // preLightEnv: added before * lighting
  const emitted = (g: number) => diffuse * lighting + g * colour; // G1: added after
  const dLit = litGlow(frameMean) - litGlow(0), dEmit = emitted(frameMean) - emitted(0);
  assert.ok(dLit * 255 < 5, `lit mean glow ${dLit * 255}/255 is invisible`);
  assert.ok(dEmit * 255 > 14, `emitted mean glow ${dEmit * 255}/255 shows`);
  assert.ok(Math.abs((emitted(crest) - emitted(0)) - crest * colour) < 1e-9, 'vanilla crest, whatever the room');
});

/** The page's settings block, run as the page runs it (webgfxsettings.test.ts runs the same slice). */
function pageCfg(search: string): string {
  const html = read('play', 'index.html');
  const at = html.indexOf('var rW = (typeof window!==');
  const end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  const ctx: Record<string, unknown> = { window: {}, navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, location: { search }, ENV: {}, append: () => {},
    StreamFS: { engineOpts: () => [], applySetting: (s: string) => s } };
  vm.runInNewContext(`${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx);
  return String(ctx.__out);
}
const section = (cfg: string, name: string) => { const a = cfg.indexOf(`[${name}]\n`); const b = cfg.indexOf('\n[', a + 1); return cfg.slice(a, b < 0 ? undefined : b); };

test('OT3-1170: [Shaders] enchant glow emissive defaults on; ?glowlit=1 restores the lit glow for the A/B, ?glowlit=0 writes the default', opts, () => {
  srcMatch(read('openmw/files/settings-default.cfg'), /\napply lighting to environment maps = false\n[\s\S]*?\nenchant glow emissive = true\n/);
  srcMatch(read('openmw/components/settings/categories/shaders.hpp'), /SettingValue<bool> mEnchantGlowEmissive\{ mIndex, "Shaders", "enchant glow emissive" \};/);
  srcNoMatch(pageCfg('?tier=high'), /enchant glow emissive/);
  srcMatch(section(pageCfg('?tier=high&glowlit=1'), 'Shaders'), /^enchant glow emissive = false$/m);
  srcMatch(section(pageCfg('?tier=high&glowlit=0'), 'Shaders'), /^enchant glow emissive = true$/m);
});

test('OT3-1170: the WebGPU permutations carry the glow (alone, with a normal map, beside a NIF shine); the expansion reads glowMap after lighting', { ...opts, timeout: 300_000 }, async (t) => {
  const PERMS = join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs');
  if (!existsSync(PERMS)) { t.skip('no permutations.mjs'); return; }
  const m: Any = await import(PERMS);
  const glow = Object.entries(m.OBJECT_MATERIALS).filter(([, v]: [string, Any]) => v.maps && 'glowMap' in v.maps).map(([k]) => k);
  for (const k of ['diffuse+enchant', 'diffuse+normal1+enchant', 'diffuse+env+enchant']) assert.ok(glow.includes(k), k);
  const d = m.materialDefines(m.OBJECT_MATERIALS['diffuse+env+enchant']);
  assert.equal(d.glowMap, '1');
  assert.equal(d.envMap, '1');
  assert.notEqual(d.glowMapUV, d.envMapUV, 'the shine and the glow on two units');
  assert.equal(m.materialDefines({}).glowMap, '0');
  try { m.buildExpander(); } catch (e) { t.skip(`no host expander: ${(e as Error).message.split('\n')[0]}`); return; }
  const x = m.expandAll([['objects.frag', d, 'both', []], ['objects.vert', d, 'bothv', []], ['objects.frag', m.materialDefines({}), 'plain', []]], undefined, tmpDir('expand-'));
  assert.deepEqual(x.failed, []);
  const src = (label: string) => x.sources.find((s: Any) => s.labels.includes(label))!.source as string;
  const f = src('both');
  srcMatch(f, /uniform sampler2D glowMap;/);
  srcMatch(f, /uniform sampler2D envMap;/);
  assert.ok(f.indexOf('glowMapColor.xyz') > f.indexOf('* lighting + specular'));
  srcMatch(src('bothv'), /envMapUV = vec2\(/);
  assert.ok(/#if 0\n(\/\/[^\n]*\n)*uniform sampler2D glowMap;/.test(src('plain')), 'no glow: its block is #if 0');
});
