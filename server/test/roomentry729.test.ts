// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 729: CellChanged ON THE SIM PEER. "The player has just come in" was asked of the peer's own body,
// which stands still: walking into a room never made it 1, and any exterior the peer took up or dropped, for
// anybody anywhere, made it 1 in every room it held. The peer now answers for the script's own room: 1 on
// the frame a player's body is in it and none was the frame before (mwworld/roomentry.hpp, the real header).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../openmw/apps/openmw/', import.meta.url));
const engine = existsSync(join(root, 'mwscript/cellextensions.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = 'skip' in engine || spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0 ? engine : { skip: 'no host g++' };

const MAIN = `
#include "roomentry.hpp"
#include <cstdio>
#include <string>
#include <vector>
int main()
{
    using Entry = MWWorld::RoomEntry<std::string, int>;
    using Bodies = std::vector<Entry::Stands>;
    Entry r;
    int failed = 0;
    auto is = [&](const char* what, const char* room, bool want) {
        if (r.entered(room) != want) { std::printf("FAIL %s\\n", what); ++failed; }
    };
    is("nobody anywhere", "wing", false);
    r.update(Bodies{ { 1, "street", false }, { 2, "street", false } });
    r.update(Bodies{ { 1, "antechamber", true }, { 2, "street", false } });
    is("the room walked into", "antechamber", true);
    is("another room", "wing", false);
    r.update(Bodies{ { 1, "antechamber", true }, { 2, "street", false } });
    is("one frame only", "antechamber", false);
    r.update(Bodies{ { 1, "wing", true }, { 2, "street", false } });
    is("the next room, from a room", "wing", true);
    is("the room left", "antechamber", false);
    r.update(Bodies{ { 1, "wing", true }, { 2, "wing", true } });
    is("a friend comes in after", "wing", false);
    r.update(Bodies{ { 1, "street", false }, { 2, "street", false } });
    is("everybody gone", "wing", false);
    r.update(Bodies{ { 1, "wing", true }, { 2, "street", false } });
    is("back again", "wing", true);
    r.update(Bodies{ { 1, "cave", false }, { 2, "street", false } });
    is("a room that does not run yet", "cave", false);
    r.update(Bodies{ { 1, "cave", true }, { 2, "street", false } });
    is("...the visit begins when it does", "cave", true);

    // Finding 1413: a body made in the room did not come in.
    Entry fresh;
    fresh.update(Bodies{ { 1, "gateway inn", false } });
    fresh.update(Bodies{ { 1, "gateway inn", true } });
    failed += fresh.entered("gateway inn") ? (std::printf("FAIL a peer that starts with a player inside\\n"), 1) : 0;
    fresh.update(Bodies{});
    fresh.update(Bodies{ { 9, "gateway inn", true } });
    failed += fresh.entered("gateway inn") ? (std::printf("FAIL the body built again for a new look\\n"), 1) : 0;
    fresh.update(Bodies{ { 9, "street", false } });
    fresh.update(Bodies{ { 9, "gateway inn", true } });
    failed += fresh.entered("gateway inn") ? 0 : (std::printf("FAIL and a real visit after that\\n"), 1);
    std::printf("%d failure(s)\\n", failed);
    return failed;
}
`;

const WAIT = `
#include "awaitedrecord.hpp"
#include <cstdio>
int main()
{
    using namespace std::chrono_literals;
    MWMP::AwaitedRecords<int> w;
    int failed = 0;
    auto is = [&](const char* what, bool got, bool want) {
        if (got != want) { std::printf("FAIL %s\\n", what); ++failed; }
    };
    const auto t = std::chrono::steady_clock::now();
    is("a cell nobody loaded", w.waits(1, t), false);
    w.arrived("crypt"); // the grant's own answer, before the load
    w.loaded(1, "crypt", t);
    is("loaded", w.waits(1, t), true);
    auto asked = w.take(t + 1s);
    is("asked for once", asked.size() == 1 && asked[0] == "crypt" && w.take(t + 1s).empty(), true);
    is("another cell's record", (w.arrived("street"), w.waits(1, t + 1s)), true);
    is("its own record", (w.arrived("crypt"), w.waits(1, t + 1s)), false);
    w.loaded(1, "crypt", t + 2s);
    is("loaded again", w.waits(1, t + 2s), true);
    w.take(t + 3s);
    is("no answer yet", w.waits(1, t + 12s), true);
    is("no answer in time", w.waits(1, t + 13s), false);
    w.loaded(2, "vault", t);
    is("never asked for", w.waits(2, t + 59s), true);
    is("...not for ever", w.waits(2, t + 60s), false);
    w.loaded(3, "cave", t);
    w.gone(3);
    is("unloaded again", w.take(t).empty() && !w.waits(3, t), true);
    std::printf("%d failure(s)\\n", failed);
    return failed;
}
`;

test('729: a room says "just come in" for one frame, to the first who comes in, at every visit', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'roomentry-'));
  try {
    writeFileSync(join(dir, 'main.cpp'), MAIN);
    const exe = join(dir, 'main');
    const cc = spawnSync('g++', ['-std=c++20', '-Wall', '-I', join(root, 'mwworld'), join(dir, 'main.cpp'), '-o', exe], { encoding: 'utf8' });
    assert.equal(cc.status, 0, String(cc.stderr).slice(0, 600));
    assert.equal(spawnSync(exe, { encoding: 'utf8' }).stdout.trim(), '0 failure(s)');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('729: the peer\'s CellChanged asks for the script\'s own room; outdoors and on a client nothing changes', engine, () => {
  const op = readFileSync(join(root, 'mwscript/cellextensions.cpp'), 'utf8');
  srcMatch(op.slice(op.indexOf('class OpCellChanged'), op.indexOf('class OpTestCells')), /getReference\(false\)[\s\S]*scriptAskedCellChanged\(ref/);
  const scene = readFileSync(join(root, 'mwworld/scene.cpp'), 'utf8');
  srcMatch(scene, /const bool arrived = hasCellChangedFor\(cell\);\s*if \(!MWMP::isClient\(\)[^{}]*return arrived;/); // finding 2664
  const asks = scene.slice(scene.indexOf('bool Scene::hasCellChangedFor('), scene.indexOf('const Scene::CellStoreCollection& Scene::getActiveCells'));
  srcMatch(asks, /!MWMP::isSimPeer\(\)[\s\S]*isExterior\(\)[\s\S]*return mCellChanged;[\s\S]*mRoomEntry\.entered\(/);
  const mark = scene.slice(scene.indexOf('void Scene::markCellAsUnchanged()'), scene.indexOf('void Scene::insertCell('));
  srcMatch(mark, /isSimPeer\(\)[\s\S]*avatarRefs\(\)[\s\S]*mRoomEntry\.update\(/);
});

test('1412: the peer runs no script of a room before the world\'s record of it is here, or its time is up', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'awaitedrecord-'));
  try {
    writeFileSync(join(dir, 'main.cpp'), WAIT);
    const exe = join(dir, 'main');
    const cc = spawnSync('g++', ['-std=c++20', '-Wall', '-I', join(root, 'mwmp'), join(dir, 'main.cpp'), '-o', exe], { encoding: 'utf8' });
    assert.equal(cc.status, 0, String(cc.stderr).slice(0, 600));
    assert.equal(spawnSync(exe, { encoding: 'utf8' }).stdout.trim(), '0 failure(s)');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const read = (f: string) => readFileSync(join(root, f), 'utf8');
  const scene = read('mwworld/scene.cpp');
  srcMatch(scene.slice(scene.indexOf('void Scene::loadCell('), scene.indexOf('void Scene::loadCell(') + 900), /mActiveCells\.insert\(&cell\);\s*MWMP::peerCellLoaded\(cell\)/);
  srcMatch(scene.slice(scene.indexOf('void Scene::unloadCell('), scene.indexOf('void Scene::loadCell(')), /peerCellUnloaded\(\*cell\)/);
  const mark = scene.slice(scene.indexOf('void Scene::markCellAsUnchanged()'), scene.indexOf('void Scene::insertCell('));
  srcMatch(mark, /!MWMP::awaitsRecord\(cell\)/, 'the visit waits with the scripts');
  const engineCpp = read('engine.cpp');
  const run = engineCpp.slice(engineCpp.indexOf('void OMW::Engine::executeLocalScripts()'));
  srcMatch(run.slice(0, run.indexOf('mScriptManager->run(')), /MWMP::awaitsRecord\(script\.second\.getCell\(\)\)\)\s*continue;/);
});
