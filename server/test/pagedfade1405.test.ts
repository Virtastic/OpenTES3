// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1405: the far copy of a model keeps no shape that fades in and out: it cannot fade there, and stood still at the alpha its file
// was saved with (the blight cloud in Red Mountain's crater, seen from the rim). The function is compiled for the host and run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const SRC = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwrender', 'objectpaging.cpp');
const CXX = process.env['CXX'] || 'c++';
const opts = existsSync(SRC) ? {} : { skip: 'no engine tree' };

test('a shape is known by its alpha controller: alone, among others, further down the chain, on either side', existsSync(SRC) && spawnSync(CXX, ['--version'], { stdio: 'ignore' }).status === 0 ? {} : { skip: 'no engine tree or no host compiler' }, () => {
  const s = readFileSync(SRC, 'utf8'), from = s.indexOf('        inline bool fadesInAndOut('), to = s.indexOf('\n        }\n', from);
  assert.ok(from > 0 && to > from);
  const dir = tmpDir('pagedfade-');
  try {
    writeFileSync(join(dir, 'f.cpp'), `#include <cstdio>
#include <vector>
namespace osg { struct Callback { const Callback* nested = nullptr; virtual ~Callback() = default; const Callback* getNestedCallback() const { return nested; } };
struct Node { const Callback *cull = nullptr, *update = nullptr; const Callback* getCullCallback() const { return cull; } const Callback* getUpdateCallback() const { return update; } }; }
namespace SceneUtil { struct StateSetUpdater : osg::Callback {}; struct CompositeStateSetUpdater : StateSetUpdater { std::vector<StateSetUpdater*> c; std::size_t getNumControllers() { return c.size(); } StateSetUpdater* getController(std::size_t i) { return c[i]; } }; }
namespace NifOsg { struct AlphaController : SceneUtil::StateSetUpdater {}; struct UVController : SceneUtil::StateSetUpdater {}; }
${s.slice(from, to)}
}
int main() { NifOsg::AlphaController fade; NifOsg::UVController flow; SceneUtil::CompositeStateSetUpdater both, neither; both.c = { &flow, &fade }; neither.c = { &flow };
 osg::Callback chain; chain.nested = &fade; osg::Node n[7]; n[1].cull = &flow; n[2].cull = &neither; n[3].cull = &fade; n[4].update = &fade; n[5].cull = &both; n[6].update = &chain;
 for (const auto& x : n) std::printf("%d", fadesInAndOut(x)); }
`);
    const cc = spawnSync(CXX, ['-std=c++20', '-o', join(dir, 'f'), join(dir, 'f.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    assert.equal(spawnSync(join(dir, 'f'), [], { encoding: 'utf8' }).stdout, '0001111');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('only the far copy leaves it out, not the one around the player', opts, () => {
  srcMatch(readFileSync(SRC, 'utf8'), /osg::Node\* operator\(\)\(const osg::Node\* node\) const override[\s\S]{0,900}?if \(!mActiveGrid && fadesInAndOut\(\*node\)\)\s*return nullptr;/);
});
