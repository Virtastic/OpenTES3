// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-2592: the new WebGPU path (?wgen=1) draws an object only while nothing happens to it that it does not know. So
// each place in the engine that adds, removes, moves or changes one has to tell. This names them; a place that is new
// and forgotten is found while playing by the check in wasm-build/webgpu/gen/world.hpp, one round of it later.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const render = join(root, 'openmw/apps/openmw/mwrender');
const opts = existsSync(render) && existsSync(join(root, 'wasm-build')) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (p: string) => readFileSync(join(root, p), 'utf8');

/** The body of `head`: from its first brace to the one that closes it. */
function body(source: string, head: string): string {
  const at = source.indexOf(head);
  assert.notEqual(at, -1, `no ${head}`);
  let depth = 0;
  for (let i = source.indexOf('{', at); i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(at, i + 1);
  }
  throw new Error(`no end of ${head}`);
}
/** `first` stands in `text`, before `then`. */
function before(text: string, first: string, then: string, what: string) {
  const a = text.indexOf(first), b = text.indexOf(then);
  assert.ok(a !== -1 && b !== -1 && a < b, `${what}: ${first} (${a}) before ${then} (${b})`);
}

test('live objects: in, out, moved', opts, () => {
  const objects = read('openmw/apps/openmw/mwrender/objects.cpp');
  before(body(objects, 'void Objects::insertModel('), 'mObjects.emplace', 'wgen->offer(', 'insertModel');
  before(body(objects, 'bool Objects::removeObject('), 'wgen->drop(', 'removeFromScene()', 'removeObject');
  before(body(objects, 'void Objects::removeCell('), 'wgen->drop(', 'removeFromScene()', 'removeCell');
  before(body(objects, 'Objects::~Objects('), 'wgen->clear()', 'mObjects.clear()', '~Objects');
  // people never come in
  for (const f of ['insertCreature', 'insertNPC']) assert.ok(!body(objects, `void Objects::${f}(`).includes('wgen'), f);

  const manager = read('openmw/apps/openmw/mwrender/renderingmanager.cpp');
  for (const [f, call] of [['rotateObject', 'setAttitude('], ['moveObject', 'setPosition('], ['scaleObject', 'setScale(']] as const)
    before(body(manager, `void RenderingManager::${f}(`), call, 'wgen->move(', f);
  // whoever makes every shader again while playing says so
  const settings = body(manager, 'void RenderingManager::processChangedSettings(');
  assert.equal(settings.split('setGlobalDefines(').length, settings.split('wgen->reread()').length);
});

// 26 December, the first pictures: walls and roofs without the sun. The innermost StateSet above a leaf is applied and not pushed (RenderLeaf::render:
// moveStateGraph() to the parent's parent, then apply()), and the frame's values are read from what is pushed.
test('the drawable of the new path has a StateSet of its own, so that the sun above it is pushed', opts, () => {
  const made = body(read('wasm-build/webgpu/osg/gen_glue.cpp'), 'void sceneMade(');
  before(made, 'mDrawable = new Drawable;', 'mDrawable->getOrCreateStateSet();', 'sceneMade');
  before(made, 'mDrawable->getOrCreateStateSet();', 'sceneRoot.addChild(mDrawable);', 'sceneMade');
  const values = body(read('wasm-build/webgpu/osg/osg_wgpu_bridge.cpp'), 'bool stateValue(');
  assert.ok(values.includes('state.getUniformMap()'), 'read another way now: is the StateSet still needed?');
  // the sun hangs directly above it: the light manager is the scene's root and pushes its own StateSet for its children
  const lights = read('openmw/components/sceneutil/lightmanager.cpp');
  before(lights, 'cv->pushStateSet(stateset);', 'traverse(node, cv);\n        cv->popStateSet();', 'the light manager');
});

test('nobody else moves a base node', opts, () => {
  const found: string[] = [];
  for (const dir of ['mwrender', 'mwworld', 'mwscript', 'mwclass', 'mwlua', 'mwmechanics', 'mwphysics', 'mwgui'])
    for (const f of readdirSync(join(root, 'openmw/apps/openmw', dir)))
      if (f.endsWith('.cpp') && /getBaseNode\(\)\s*->\s*set(Attitude|Position|Scale)\(/.test(read(`openmw/apps/openmw/${dir}/${f}`)))
        found.push(`${dir}/${f}`);
  assert.deepEqual(found, ['mwrender/renderingmanager.cpp']);
});

test('what an animation, an effect, a glow or a fade does to an object is told first', opts, () => {
  const animation = read('openmw/apps/openmw/mwrender/animation.cpp');
  for (const [head, then] of [
    ['void Animation::setObjectRoot(', 'removeChild(mObjectRoot)'],
    ['void Animation::resetActiveGroups(', 'removeUpdateCallback('], // play(), disable(), the end of a group: all come here
    ['void Animation::addSpellCastGlow(', 'addEnchantedGlow('],
    ['void Animation::addExtraLight(', 'SceneUtil::addLight('],
    ['void Animation::addEffect(', 'parentNode->addChild('],
    ['void Animation::removeEffect(', 'visitor.remove()'],
    ['void Animation::updateEffects(', 'visitor.remove()'],
    ['void Animation::setAlpha(', 'CullCallback(mTransparencyUpdater)'],
    ['void Animation::setLightEffect(', 'mInsert->removeChild(mGlowLight)'],
    ['void Animation::setLightEffect(', 'mInsert->addChild(mGlowLight)'],
    ['void ObjectAnimation::harvest(', 'mObjectRoot->accept(visitor)'],
  ] as const) before(body(animation, head), 'tellWGen(', then, head);
});

test('paging chunks: read where they are made, named before they are walked, by the scene camera only', opts, () => {
  const paging = body(read('openmw/apps/openmw/mwrender/objectpaging.cpp'), 'osg::ref_ptr<osg::Node> ObjectPaging::createChunk(');
  before(paging, 'group->setNodeMask(Mask_Static)', 'wgen->chunkMade(', 'createChunk');
  // getRefnums() takes user object 0 for the list of references: ours comes last
  before(paging, 'udc->addUserObject(refnumSet)', 'wgen->chunkMade(', 'createChunk');
  before(paging, 'udc->addUserObject(templateRefs)', 'wgen->chunkMade(', 'createChunk');
  const walk = body(read('openmw/components/terrain/quadtreeworld.cpp'), 'void QuadTreeWorld::accept(');
  before(walk, 'wgen->chunksInView(', 'entry.mRenderingNode->accept(nv)', 'QuadTreeWorld::accept');
  before(walk, '== Constants::SceneCamera', 'wgen->chunksInView(', 'QuadTreeWorld::accept');
  // OT3-2602: the ground of the same view first: the chunks' call hands both to the new path
  before(walk, 'wgen->groundInView(', 'wgen->chunksInView(', 'QuadTreeWorld::accept');
  before(walk, '== Constants::SceneCamera', 'wgen->groundInView(', 'QuadTreeWorld::accept');
});

test('a call costs one comparison while nobody listens', opts, () => {
  for (const f of ['apps/openmw/mwrender/objects.cpp', 'apps/openmw/mwrender/renderingmanager.cpp', 'apps/openmw/mwrender/objectpaging.cpp',
    'apps/openmw/mwrender/animation.cpp', 'components/terrain/quadtreeworld.cpp']) {
    const lines = read(`openmw/${f}`).split('\n');
    lines.forEach((line, i) => {
      if (!/\bwgen->/.test(line)) return;
      const near = lines.slice(Math.max(0, i - 20), i).join('\n');
      assert.match(near, /if \(auto\* wgen = SceneUtil::WGen::hooks\(\)/, `${f}:${i + 1}`);
    });
  }
});

test('the version of a geometry is counted as the bridge counts it', opts, () => {
  const rule = /version = version \* 1000003ull \+ reinterpret_cast<std::uintptr_t>\(a\) \+ a->getModifiedCount\(\);/;
  const bridge = read('wasm-build/webgpu/osg/osg_wgpu_bridge.cpp'), ours = read('wasm-build/webgpu/osg/gen_world_osg.cpp');
  assert.ok(rule.test(bridge) && rule.test(ours));
  const order = (s: string) => [...s.matchAll(/get(\w+)Array\((?:i)?\)[,)]/g)].map((m) => m[1]);
  const fill = body(bridge, 'void fillGeometry('), version = body(ours, 'std::uint64_t geometryVersion(');
  assert.deepEqual(order(version), order(fill).filter((n) => n !== 'VertexAttrib'));
  // the shape's reader refuses what the bridge counts and this does not
  assert.ok(ours.includes('getNumVertexAttribArrays() != 0'));
});

test('a change of the texture filter reads the materials again, not only their bind groups', opts, () => {
  const glue = body(read('wasm-build/webgpu/osg/gen_glue.cpp'), 'void samplersChanged() override');
  before(glue, 'mGpu->samplersChanged();', 'reread();', 'Glue::samplersChanged');
});

test('where begin() fails for good nothing piles up, and a room\'s lamps do not see the street that is kept', opts, () => {
  const glue = read('wasm-build/webgpu/osg/gen_glue.cpp');
  // what is named in the cull is heard in the next begin(): only while the last one came as far as the world
  assert.match(body(glue, 'void chunksInView('), /mOutdoors = true;\s*if \(!mFed\)[^\n]*\n\s*return;/);
  assert.match(body(glue, 'void groundInView('), /if \(!mGround \|\| !mFed\)\s*return;/);
  before(body(glue, 'void frameBegins() override'), 'mOn = mFed = false;', 'begin();', 'frameBegins');
  const begin = body(glue, 'void begin()');
  before(begin, 'mWorld.beginFrame(', 'mFed = true;', 'begin');
  assert.ok(!/return no\(/.test(begin.slice(begin.indexOf('mWorld.beginFrame('))), 'no way out behind it');
  assert.match(body(glue, 'void geometryGone('), /if \(!mFed && \+\+mGoneUnheard > 4096\)[\s\S]*mAnswers\.again\(\);[\s\S]*return;/);
  before(begin, 'mGoneUnheard = 0;', 'mAnswers.refresh(', 'begin');
  // the street lies at numbers that a room has too
  assert.match(begin, /mShadows->draw\([\s\S]{0,300}mWorld\.paged\(slot\) \? nullptr : mWorld\.groupAt\(slot\)/);
  before(begin, 'mDraws->paged(mWasOutdoors)', 'mDraws->step(', 'begin');
});
