// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 533 (OT3-438, s446 on bada13b8 and 4af9ae17): a friend's Wraithguard, on this client's
// puppet of them, ran wraithguardScript with OnPCEquip 0 and cleared wraithguardEquipped every
// frame, so the player's own Sunder and Keening hurt them although they wore Wraithguard.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const APP = join(ROOT, 'openmw', 'apps', 'openmw');
const HDR = join(APP, 'mwmp', 'itemscript.hpp');
const CXX = ['g++', 'clang++'].find((c) => spawnSync(c, ['--version']).status === 0);
const ESM = join(process.env.OMW_MWDATA ?? join(ROOT, 'play', 'mwdata'), 'Morrowind.esm');
const opts = !existsSync(HDR) ? { skip: 'openmw/ is not part of the server image' } : !CXX ? { skip: 'no host c++' } : {};

// The local script list as the engine walks it: in the order the items were added, every frame.
// The bodies are the retail ones, cut to what they write (the last test checks the retail text).
const DRIVER = `
#include "itemscript.hpp"
#include <cstdio>
#include <vector>
struct Item { char kind; bool friends; bool onPcEquip; double timer = 0; };
static double loss(std::vector<Item> list, double seconds)
{
    int wraithguardEquipped = 0;
    double lost = 0;
    const double dt = 1.0 / 60;
    for (double t = 0; t < seconds; t += dt)
        for (Item& i : list)
        {
            if (!MWMP::itemScriptRunsHere(true, i.friends))
                continue;
            if (i.kind == 'W')
                wraithguardEquipped = i.onPcEquip ? 1 : 0;
            else if (i.onPcEquip)
            {
                if (i.timer < 1) { i.timer += dt; continue; }
                i.timer = 0;
                if (wraithguardEquipped == 0)
                    lost += 50; // plus Random 75
            }
        }
    return lost;
}
int main()
{
    int failed = 0;
    auto check = [&](const char* what, double got, double least, double most) {
        if (got < least || got > most) { std::printf("%s: lost %.0f, wanted %.0f to %.0f\\n", what, got, least, most); ++failed; }
    };
    const Item friendW{ 'W', true, false }, myW{ 'W', false, true }, mySunder{ 'S', false, true };
    check("the friend's Wraithguard, my Sunder, my Wraithguard (s446)", loss({ friendW, mySunder, myW }, 5.5), 0, 0);
    check("my Wraithguard, the friend's, my Sunder", loss({ myW, friendW, mySunder }, 5.5), 0, 0);
    check("my Sunder, my Wraithguard, the friend's", loss({ mySunder, myW, friendW }, 5.5), 0, 0);
    check("alone", loss({ mySunder, myW }, 5.5), 0, 0);
    check("a friend wears one and I do not: the tools still hurt", loss({ friendW, mySunder }, 5.5), 200, 300);
    if (!MWMP::itemScriptRunsHere(false, true)) { std::printf("the peer is unchanged\\n"); ++failed; }
    return failed;
}
`;

test('finding 533: a friend\'s Wraithguard never clears mine (host c++)', opts, () => {
  const dir = tmpDir('frienditem-');
  try {
    writeFileSync(join(dir, 'main.cpp'), DRIVER);
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX!, ['-std=c++17', '-Wall', '-Wextra', '-Werror', '-I', join(APP, 'mwmp'), join(dir, 'main.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(bin, [], { encoding: 'utf8', timeout: 30_000 });
    assert.equal(run.status, 0, run.stdout.slice(-2000));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('finding 533: the local script loop asks who holds the item', opts, () => {
  const engine = readFileSync(join(APP, 'engine.cpp'), 'utf8');
  const loop = engine.slice(engine.indexOf('void OMW::Engine::executeLocalScripts()'), engine.indexOf('bool OMW::Engine::frame('));
  const at = loop.search(/if \(MWMP::isOthersItem\(script\.second\)\)\s+continue;/);
  assert.ok(at > 0, 'executeLocalScripts skips another player\'s item');
  assert.ok(at < loop.indexOf('mScriptManager->run('), 'before the script runs');
  const puppets = readFileSync(join(APP, 'mwmp', 'puppets.cpp'), 'utf8');
  srcMatch(puppets, /bool isOthersItem\(const MWWorld::Ptr& item\)[\s\S]{0,700}!itemScriptRunsHere\(true, isPlayerPuppet\(holder\.getCellRef\(\)\.getRefNum\(\)\)\)/);
});

test('finding 533: the retail scripts are the ones modelled', existsSync(ESM) ? {} : { skip: 'no retail data' }, () => {
  const text = readFileSync(ESM).toString('latin1');
  const script = (name: string) => {
    const at = text.search(new RegExp(`begin ${name}\\s`, 'i'));
    assert.ok(at > 0, name);
    return text.slice(at, at + 1500).replace(/\s+/g, ' ');
  };
  assert.match(script('wraithguardScript'), /if \( OnPCEquip == 1 \).{0,60}set wraithguardEquipped to 1 else set wraithguardEquipped to 0 endif/i);
  assert.match(script('ouch_sunder'), /if \( wraithguardEquipped == 0 \) Set extraDamage to Random 75/i);
});
