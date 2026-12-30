// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1089: the cell prefetch names what a levelled creature ref can become. Stepping off the
// Imperial Prison Ship (live 2026-12-01 03:38:17) read Morrowind.bsa@70MB (r/xrust rat,
// r/xslaughterfish) and @92MB (r/babelfish) as blocking misses the prefetch had never named
// (pf=0): Seyda Neen's 5x5 holds 132 levelled creature refs, and Scene::collectCellFiles named
// only the models refs carry themselves. mwmp/levelledprefetch.hpp walks a list into its
// sublists; it is compiled with the host c++ on the retail shape of a Bitter Coast list, and the
// wiring checks pin collectCellFiles' use of it and the .kf beside an actor's model. Skips when
// openmw/ is absent (the server image) or no host compiler is installed.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MWMP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp');
const HDR = join(MWMP, 'levelledprefetch.hpp');
const SCENE = join(ROOT, 'openmw', 'apps', 'openmw', 'mwworld', 'scene.cpp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const opts = !existsSync(HDR)
  ? { skip: 'openmw/ is not part of the server image' }
  : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "levelledprefetch.hpp"
#include <cstdio>
#include <map>
#include <set>
#include <string>
#include <vector>
static int checks = 0, failed = 0;
#define CHECK(c) do { ++checks; if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
using Lists = std::map<std::string, std::vector<std::string>>;
static std::vector<std::string> leaves(const Lists& lists, const std::string& root, int depth = MWMP::kLevelledPrefetchDepth)
{
    std::vector<std::string> out;
    MWMP::forEachLevelledLeaf(root,
        [&](const std::string& id, const auto& visit) {
            const auto it = lists.find(id);
            if (it == lists.end())
                return false;
            for (const auto& c : it->second)
                visit(c);
            return true;
        },
        [&](const std::string& id) { out.push_back(id); }, depth);
    return out;
}
int main()
{
    // The shape of a Bitter Coast list: creatures and a sublist, a creature in both.
    Lists lists = {
        { "ex_bittercoast_sleep", { "rat", "mudcrab", "ex_water_lev" } },
        { "ex_water_lev", { "slaughterfish", "slaughterfish_small", "mudcrab" } },
        { "loop_a", { "loop_b", "kwama forager" } },
        { "loop_b", { "loop_a", "cliff racer" } },
        { "empty", {} },
    };
    const auto a = leaves(lists, "ex_bittercoast_sleep");
    const std::set<std::string> sa(a.begin(), a.end());
    CHECK(sa == (std::set<std::string>{ "rat", "mudcrab", "slaughterfish", "slaughterfish_small" }));
    CHECK(a.size() == sa.size()); // each creature once (mudcrab is in both)
    // A cycle ends; both lists' creatures are found.
    const auto b = leaves(lists, "loop_a");
    CHECK(std::set<std::string>(b.begin(), b.end()) == (std::set<std::string>{ "kwama forager", "cliff racer" }));
    // An empty list names nothing; a ref that is no list names nothing (it is not levelled).
    CHECK(leaves(lists, "empty").empty());
    CHECK(leaves(lists, "rat").empty());
    // The depth bound holds: at depth 0 the sublist is not entered.
    const auto c = leaves(lists, "ex_bittercoast_sleep", 0);
    CHECK(c.empty());
    const auto d = leaves(lists, "ex_bittercoast_sleep", 1);
    CHECK(std::set<std::string>(d.begin(), d.end()) == (std::set<std::string>{ "rat", "mudcrab" }));
    std::printf("%d checks, %d failed\\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
`;

test('OT3-1089: every creature a levelled list can roll is named, sublists included, once each (host c++)', opts, () => {
  const out = tmpDir('omw-levc-');
  try {
    const src = join(out, 'levelledprefetch_test.cpp');
    const exe = join(out, 'levelledprefetch_test');
    writeFileSync(src, DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', '-I', MWMP, '-o', exe, src], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    srcMatch(run.stdout, /\d+ checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('OT3-1089: collectCellFiles names a levelled creature ref\'s creatures and an actor model\'s .kf', existsSync(SCENE) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const scene = readFileSync(SCENE, 'utf8');
  const fn = scene.slice(scene.indexOf('void collectRefModels('), scene.indexOf('bool removeFromSorted('));
  srcMatch(scene, /#include "\.\.\/mwmp\/levelledprefetch\.hpp"/);
  srcMatch(fn, /ptr\.getType\(\) == ESM::CreatureLevList::sRecordId/);
  srcMatch(fn, /MWMP::forEachLevelledLeaf\(/);
  srcMatch(fn, /store\.get<ESM::Creature>\(\)/);
  srcMatch(fn, /creature->mModel\.getOriginal\(\)/);
  srcMatch(fn, /kf \+= "\.kf"/);
  srcMatch(fn, /vfs->exists\(/);
  // The levelled expansion is after the paged-only return: a ring cell names no actors.
  srcMatch(scene.slice(scene.indexOf('void Scene::collectCellFiles(')), /if \(pagedOnly[\s\S]{0,400}return true;\s*collectRefModels\(store, ptr, models\);[\s\S]{0,140}nameModels\(models, seen, out, pagedOnly\);/);
});

test('finding 1766: the gear a levelled list may give is named too, after the cell itself', existsSync(SCENE) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const scene = readFileSync(SCENE, 'utf8');
  const at = scene.indexOf('void collectRolledGear('), fn = scene.slice(at, scene.indexOf('void nameModels(', at));
  assert.ok(at > 0, 'no rule for rolled gear');
  srcMatch(fn, /getCustomData\(\)\)\s*return;/); // rolled already
  srcMatch(fn, /ESM::NPC::sRecordId\)[\s\S]{0,400}forEachLevelledLeaf\([\s\S]{0,120}addWornModels\(store, id, female, models\)/);
  srcMatch(fn, /ESM::Creature::Weapon[\s\S]{0,900}add\(item\.mItem\);\s*MWMP::forEachLevelledLeaf\(item\.mItem, items, add\)/);
  srcMatch(fn, /ESM::CreatureLevList::sRecordId\)[\s\S]{0,700}addCreature\(/);
  const cell = scene.slice(scene.indexOf('void Scene::collectCellFiles('));
  srcMatch(cell, /if \(pagedOnly[\s\S]{0,600}collectRolledGear\(store, ptr, mGearModels\);/);
  srcMatch(scene, /void Scene::postCellFiles\([\s\S]{0,60}\{\s*postPrefetch\(files, mode\);[\s\S]{0,200}mGearNamed[\s\S]{0,80}postPrefetch\(gear, 8\);/);
  // Whoever lists a cell posts it so: gear left behind would go out with some other cell.
  for (const name of ['prefetchCellFiles(CellStore', 'prefetchGridArea(const', 'prefetchQueuedCells()']) {
    const from = scene.indexOf(`void Scene::${name}`), body = scene.slice(from, scene.indexOf('\n    }\n', from));
    assert.ok(from > 0 && body.includes('postCellFiles(') && !body.includes('postPrefetch('), name);
  }
});
