// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1538: on the web the shaders read the flat osg_FrontMaterial_* uniforms that ShaderVisitor sets
// once (shadervisitor.cpp), never the osg::Material, so a runtime alpha change must also write the
// uniform. TransparencyUpdater (Invisibility, Chameleon, ghosts, range fade) and AlphaController
// (NiAlphaController fades) only changed the material and drew solid. Static check on the source.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const anim = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'animation.cpp');
const ctrl = join(ROOT, 'openmw', 'components', 'nifosg', 'controller.cpp');
const engine = existsSync(anim) && existsSync(ctrl) ? {} : { skip: 'openmw/ is not part of the server image' };

/** The body of `name(...)` from its opening brace to the matching close. */
function body(src: string, sig: RegExp): string {
  const m = sig.exec(src);
  assert.ok(m, `missing ${sig}`);
  let i = src.indexOf('{', m.index + m[0].length - 1);
  const start = i;
  let depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) break;
  }
  return src.slice(start, i + 1);
}

/** True when the first `needle` in `src` sits inside an `#ifdef __EMSCRIPTEN__` block. */
function webGuarded(src: string, needle: string): boolean {
  const at = src.indexOf(needle);
  if (at < 0) return false;
  const before = src.slice(0, at);
  const open = before.lastIndexOf('#ifdef __EMSCRIPTEN__');
  return open >= 0 && !/#\s*(endif|else)\b/.test(before.slice(open));
}

test('TransparencyUpdater overrides and updates osg_FrontMaterial_diffuse on the web', engine, () => {
  const src = readFileSync(anim, 'utf8');
  const cls = body(src, /class TransparencyUpdater\b[^{]*\{/);
  const defaults = body(cls, /void setDefaults\(osg::StateSet\* stateset\) override\s*\{/);
  const apply = body(cls, /void apply\(osg::StateSet\* stateset, osg::NodeVisitor\* (?:\/\*nv\*\/|nv)\) override\s*\{/);
  const add = 'new osg::Uniform("osg_FrontMaterial_diffuse", osg::Vec4f(1, 1, 1, mAlpha)), ov)';
  assert.ok(defaults.includes(add), 'setDefaults adds the diffuse uniform with OVERRIDE');
  assert.ok(webGuarded(defaults, add), 'under #ifdef __EMSCRIPTEN__');
  srcMatch(defaults, /osg::StateAttribute::ON \| osg::StateAttribute::OVERRIDE;/);
  const upd = 'stateset->getUniform("osg_FrontMaterial_diffuse")';
  assert.ok(apply.includes(upd) && webGuarded(apply, upd), 'apply writes the alpha into the uniform');
  srcMatch(apply, /u->set\(osg::Vec4f\(1, 1, 1, mAlpha\)\)/);
});

test('AlphaController::apply writes the faded diffuse into osg_FrontMaterial_diffuse on the web', engine, () => {
  const src = readFileSync(ctrl, 'utf8');
  const apply = body(src, /void AlphaController::apply\(osg::StateSet\* stateset, osg::NodeVisitor\* nv\)\s*\{/);
  const upd = 'stateset->getUniform("osg_FrontMaterial_diffuse")';
  assert.ok(apply.includes(upd) && webGuarded(apply, upd), 'apply pushes the uniform under the web guard');
  srcMatch(apply, /u->set\(diffuse\)/);
});

// The uniform ShaderVisitor made sits on the template's stateset, shared by every instance of the
// NIF (SceneUtil::CopyOp copies callbacks, not statesets; StateSetUpdater copies SHALLOW), so the
// controller must write a uniform of its own, added in setDefaults on its per-instance stateset.
test('AlphaController gives each instance its own osg_FrontMaterial_diffuse', engine, () => {
  const src = readFileSync(ctrl, 'utf8');
  const defaults = body(src, /void AlphaController::setDefaults\(osg::StateSet\* stateset\)\s*\{/);
  const add = 'new osg::Uniform("osg_FrontMaterial_diffuse"';
  assert.ok(defaults.includes('stateset->addUniform(') && defaults.includes(add), 'setDefaults adds a fresh uniform');
  assert.ok(webGuarded(defaults, add), 'under #ifdef __EMSCRIPTEN__');
});

// OT3-1540: the same trap for the colours a mesh runs through (spell glows, pulsing stones): each of the four apply() can write.
test('MaterialColorController gives each instance its own uniform for the colour it changes', engine, () => {
  const src = readFileSync(ctrl, 'utf8');
  const defaults = body(src, /void MaterialColorController::setDefaults\(osg::StateSet\* stateset\)\s*\{/);
  const apply = body(src, /void MaterialColorController::apply\(osg::StateSet\* stateset, osg::NodeVisitor\* nv\)\s*\{/);
  const cases = (s: string) => new Map([...s.matchAll(/case TargetColor::(\w+):(?:\s*default:)?([\s\S]*?)(?=case TargetColor::|$)/g)].map((m) => [m[1]!, /osg_FrontMaterial_\w+/.exec(m[2]!)?.[0]]));
  const written = cases(apply), own = cases(defaults);
  assert.deepEqual([...written.keys()].sort(), ['Ambient', 'Diffuse', 'Emissive', 'Specular']);
  for (const [target, name] of written) assert.equal(own.get(target), name, `${target}: a uniform of its own`);
  assert.equal([...defaults.matchAll(/stateset->addUniform\(\s*new osg::Uniform\(/g)].length, 4);
  assert.ok(webGuarded(defaults, 'osg_FrontMaterial_'), 'under #ifdef __EMSCRIPTEN__');
});

test('TransparencyUpdater allocates its uniforms per actor stateset', engine, () => {
  const src = readFileSync(anim, 'utf8');
  // One updater per Animation, as a cull callback: StateSetUpdater gives each cull visitor a new
  // osg::StateSet, so the uniforms setDefaults adds there are never shared between actors.
  srcMatch(src, /mTransparencyUpdater = new TransparencyUpdater\(alpha\);\s*mObjectRoot->addCullCallback\(mTransparencyUpdater\);/);
});
