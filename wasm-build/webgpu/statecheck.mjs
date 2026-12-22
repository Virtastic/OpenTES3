#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1065: can the WebGPU renderer draw every WAY of drawing the engine has? keycheck.mjs answers that for the
// shaders the materials ask for; this answers it for the rest: draws, raw GL, hand-made programs, state objects,
// GL modes, blend factors and texture formats.
//
// osg_wgpu_bridge.cpp does not run the engine's GL. It reads the state OSG applied and records the draw again, so
// whatever the engine draws in a way of its own needs a path of its own there, and without one the picture is
// missing in the WebGPU build only, with no error (OT3-2081: the world map's explored cells drew with a program no
// file of ours names). Everything of that kind in the engine's sources is listed here from the sources and compared
// with statecheck.json, where each entry says what WebGPU does with it. A new one, or an entry nothing matches any
// more, is a finding. Pure text work: no compiler, no bake.
//
//   node wasm-build/webgpu/statecheck.mjs        (exit 1 on a finding)
//
// server/test/webgpu-statecheck.test.ts runs it in npm test.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(HERE, '..', '..');
export const STATECHECK_JSON = join(HERE, 'statecheck.json');
// The code that runs in the page's renderer; the editor, the tools and the tests of openmw/ do not.
export const ENGINE_DIRS = ['openmw/apps/openmw', 'openmw/components', 'openmw/extern/osg-ffmpeg-videoplayer'];

/** C++ without comments (strings kept: a GL name in a string is not a call). Pure. */
export const stripComments = (s) => s.replace(/"(?:\\.|[^"\\\n])*"|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m) => (m[0] === '"' ? m : ' '));

/** [{ file, text }] of the engine's sources, comments out. */
export function engineSources(root = ROOT) {
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(cpp|hpp|h)$/.test(e.name)) out.push({ file: relative(root, p).replaceAll('\\', '/'), text: stripComments(readFileSync(p, 'utf8')) });
    }
  };
  for (const d of ENGINE_DIRS) walk(join(root, d));
  return out;
}

const NOT_STATE = /^(StateSet|Texture|Uniform|Shader|Program)$/; // read as such, or listed on their own
/** What the sources draw with, by kind: { kind: Map(name -> [files]) }. Pure. */
export function collect(sources) {
  const kinds = { draws: new Map(), rawGl: new Map(), programs: new Map(), attributes: new Map(), modes: new Map(), targetFormats: new Map(), blendFactors: new Map() };
  const add = (kind, name, file) => {
    const files = kinds[kind].get(name) ?? kinds[kind].set(name, []).get(name);
    if (!files.includes(file)) files.push(file);
  };
  for (const { file, text } of sources) {
    // A drawable or a callback that draws by itself.
    if (/\bdrawImplementation\s*\([^;{]*\)\s*(const)?\s*(override)?\s*[;{]/.test(text)) add('draws', file.replace(/\.(cpp|hpp)$/, ''), file);
    // Calls into GL: glX(...), ext->glX(...), gl->glX(...).
    if (/(?<![\w"])gl[A-Z]\w+\s*\(/.test(text)) add('rawGl', file.replace(/\.(cpp|hpp|h)$/, ''), file);
    // A program not made by ShaderManager from files/shaders.
    if (/new osg::Shader\s*\(/.test(text)) add('programs', file, file);
    // State objects put on a StateSet.
    for (const m of text.matchAll(/new (?:osg::)?(BlendColor|BlendEquationi?|BlendFunci?|ClipControl|ClipPlane|ColorMaski?|CullFace|Depth|DepthRangeIndexed|Disablei|Enablei|Fog|FrontFace|Hint|LineStipple|LineWidth|LogicOp|Material|Multisample|Point|PointSprite|PolygonMode|PolygonOffset|PolygonStipple|PrimitiveRestartIndex|SampleMaski|Scissor|ScissorIndexed|ShadeModel|Stencil|StencilTwoSided|TexEnv|TexEnvCombine|TexGen|TexMat|VertexAttribDivisor|Viewport|ViewportIndexed|AlphaFunc)\b/g))
      if (!NOT_STATE.test(m[1])) add('attributes', m[1], file);
    for (const m of text.matchAll(/setMode\s*\(\s*(GL_\w+)/g)) add('modes', m[1], file);
    for (const m of text.matchAll(/set(?:ColorBuffer|DepthBuffer)?InternalFormat\s*\(\s*(GL_\w+)/g)) add('targetFormats', m[1], file);
    for (const m of text.matchAll(/osg::BlendFunc::((?:ONE|ZERO|SRC|DST|CONSTANT)\w*)/g)) add('blendFactors', m[1], file);
  }
  return kinds;
}

/** The `case Gl::X` labels of the C++ function that starts at `head`. Pure. */
export function casesOf(cpp, head) {
  const at = cpp.indexOf(head);
  if (at < 0) return null;
  const end = cpp.indexOf('\n    }\n', at);
  return new Set([...cpp.slice(at, end).matchAll(/case Gl::(\w+)/g)].map((m) => m[1]));
}

/** The findings ([] when WebGPU has an answer for everything). Pure. */
export function findings(kinds, list, { bridge, logic }) {
  const out = [];
  for (const kind of ['draws', 'rawGl', 'programs', 'attributes', 'modes']) {
    const known = list[kind] ?? {};
    for (const [name, files] of kinds[kind])
      if (!(name in known)) out.push(`${kind}: ${name} (${files.slice(0, 3).join(', ')}): say in statecheck.json what WebGPU does with it`);
    for (const [name, why] of Object.entries(known)) {
      if (!kinds[kind].has(name)) out.push(`${kind}: ${name} is listed and no source has it`);
      // "read: <text>": the bridge has that text; "path: <text>" the same, for a draw.
      const probe = /^(?:read|path): (\S+)/.exec(why);
      if (probe && !bridge.includes(probe[1])) out.push(`${kind}: ${name}: osg_wgpu_bridge.cpp has no "${probe[1]}"`);
      if (!probe && !/^(off|same|none): \S/.test(why)) out.push(`${kind}: ${name}: "${why}" is not read:, path:, off:, same: or none:`);
    }
  }
  const factors = casesOf(logic, 'BlendFactor blendFactorFor('), formats = casesOf(logic, 'TexFormat renderTargetFormat(');
  if (!factors || !formats) return [...out, 'scene_logic.cpp: blendFactorFor or renderTargetFormat not found'];
  for (const [name, files] of kinds.blendFactors) if (!factors.has(name)) out.push(`blendFactors: blendFactorFor has no ${name} (${files.join(', ')})`);
  for (const [name, files] of kinds.targetFormats) if (!formats.has(name.replace(/^GL_/, '').replace(/_ARB$/, ''))) out.push(`targetFormats: renderTargetFormat has no ${name} (${files.join(', ')})`);
  return out;
}

export const readList = () => JSON.parse(readFileSync(STATECHECK_JSON, 'utf8'));
export const readWebGpu = () => ({ bridge: readFileSync(join(HERE, 'osg', 'osg_wgpu_bridge.cpp'), 'utf8'), logic: readFileSync(join(HERE, 'scene_logic.cpp'), 'utf8') });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const kinds = collect(engineSources());
  if (process.argv.includes('--list')) for (const [kind, m] of Object.entries(kinds)) for (const [name, files] of m) console.log(`${kind}\t${name}\t${files.join(' ')}`);
  const bad = findings(kinds, readList(), readWebGpu());
  for (const l of bad) console.log(l);
  console.log(bad.length ? `${bad.length} findings` : `ok: ${Object.entries(kinds).map(([k, m]) => `${m.size} ${k}`).join(', ')}`);
  process.exitCode = bad.length ? 1 : 0;
}
