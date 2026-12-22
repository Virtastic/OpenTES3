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
int main()
{
    MWWorld::RoomEntry<std::string> r;
    int failed = 0;
    auto is = [&](const char* what, const char* room, bool want) {
        if (r.entered(room) != want) { std::printf("FAIL %s\\n", what); ++failed; }
    };
    is("nobody anywhere", "wing", false);
    r.update({ "antechamber" });
    is("the room walked into", "antechamber", true);
    is("another room", "wing", false);
    r.update({ "antechamber" });
    is("one frame only", "antechamber", false);
    r.update({ "wing" });
    is("the next room, from a room", "wing", true);
    is("the room left", "antechamber", false);
    r.update({ "wing", "wing" });
    is("a friend comes in after", "wing", false);
    r.update({});
    is("everybody gone", "wing", false);
    r.update({ "wing" });
    is("back again", "wing", true);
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
  srcMatch(op.slice(op.indexOf('class OpCellChanged'), op.indexOf('class OpTestCells')), /getReference\(false\)[\s\S]*hasCellChangedFor\(/);
  const scene = readFileSync(join(root, 'mwworld/scene.cpp'), 'utf8');
  const asks = scene.slice(scene.indexOf('bool Scene::hasCellChangedFor('), scene.indexOf('const Scene::CellStoreCollection& Scene::getActiveCells'));
  srcMatch(asks, /!MWMP::isSimPeer\(\)[\s\S]*isExterior\(\)[\s\S]*return mCellChanged;[\s\S]*mRoomEntry\.entered\(/);
  const mark = scene.slice(scene.indexOf('void Scene::markCellAsUnchanged()'), scene.indexOf('void Scene::insertCell('));
  srcMatch(mark, /isSimPeer\(\)[\s\S]*avatarRefs\(\)[\s\S]*mRoomEntry\.update\(/);
});
