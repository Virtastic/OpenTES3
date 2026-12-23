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

// Finding 1451: the same mark cleared by a thing that lies about: the glove a friend laid down, the council helm in a
// chest of the room, a second one in one's own pack. Each frame walks the list, as above.
const LYING = `
#include "itemscript.hpp"
#include <cstdio>
#include <vector>
struct Item { const char* script; bool worn; };
static unsigned wornMark(std::string_view s)
{
    for (const auto& m : MWMP::sWornMarks) if (m.mScript == s) return m.mMark;
    return 0;
}
static int marked(const std::vector<Item>& list, bool rule)
{
    unsigned mine = 0;
    int global = 0;
    for (const Item& i : list) if (i.worn) mine |= wornMark(i.script);
    for (int frame = 0; frame < 3; ++frame)
        for (const Item& i : list)
            if (!rule || !MWMP::markIsHeldByWorn(wornMark(i.script), i.worn, mine))
                global = i.worn ? 1 : 0;
    return global;
}
int main()
{
    int failed = 0;
    auto is = [&](const char* what, int got, int want) { if (got != want) { std::printf("%s: %d\\n", what, got); ++failed; } };
    is("the fault: a glove on the ground after mine", marked({ { "glovescript", true }, { "glovescript", false } }, false), 0);
    for (const char* s : { "glovescript", "disguisedarmor", "wraithguardscript", "bladescript", "theranaskirtscript" })
    {
        is(s, marked({ { s, true }, { s, false } }, true), 1);
        is(s, marked({ { s, false }, { s, true } }, true), 1);
        is("nobody wears one", marked({ { s, false } }, true), 0);
    }
    is("the jury rig in a chest, the other Wraithguard worn", marked({ { "wraithguardscript", true }, { "ouch_wraithguard", false } }, true), 1);
    is("another mark is not touched", MWMP::markIsHeldByWorn(wornMark("glovescript"), false, wornMark("disguisedarmor")), 0);
    is("a script with no mark always runs", MWMP::markIsHeldByWorn(wornMark("hircineringscript"), false, 0), 0);
    return failed;
}
`;

test('finding 1451: a thing lying about never clears the mark of the one I wear (host c++)', opts, () => {
  const dir = tmpDir('lyingitem-');
  try {
    writeFileSync(join(dir, 'main.cpp'), LYING);
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX!, ['-std=c++17', '-Wall', '-Wextra', '-Werror', '-I', join(APP, 'mwmp'), join(dir, 'main.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(bin, [], { encoding: 'utf8', timeout: 30_000 });
    assert.equal(run.status, 0, run.stdout.slice(-2000));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const engine = readFileSync(join(APP, 'engine.cpp'), 'utf8');
  const loop = engine.slice(engine.indexOf('void OMW::Engine::executeLocalScripts()'), engine.indexOf('bool OMW::Engine::frame('));
  const at = loop.search(/if \(wornMarks != 0 && MWMP::clearsOwnWornMark\(wornMarks, script\.first, script\.second\)\)\s+continue;/);
  assert.ok(at > 0 && at < loop.indexOf('mScriptManager->run('), 'the loop asks before the script runs');
});

test('finding 1451: the marks are exactly the retail scripts that say "not worn" anew every frame', !existsSync(HDR) ? { skip: 'openmw/ is not part of the server image' } : existsSync(ESM) ? {} : { skip: 'no retail data' }, async () => {
  const scan = await import('../tools/scan-quests.mjs' as string) as { load(f: string[]): { scripts: Map<string, string> }; loadOrderFrom(d: string): string[] };
  const found: string[] = [];
  for (const [id, raw] of scan.load(scan.loadOrderFrom(join(ESM, '..'))).scripts) {
    const t = raw.replace(/;[^\r\n]*/g, '').replace(/\s+/g, ' ').toLowerCase();
    // the branch "worn" sets something of the player's to 1 and its else sets it back
    if (/if \( ?onpcequip == 1 ?\) set ("?[\w']+"?(?:\.\w+)?) to 1 else set \1 to 0/.test(t)) found.push(id.toLowerCase());
  }
  const hdr = readFileSync(HDR, 'utf8');
  const listed = [...hdr.matchAll(/\{ "(\w+)", \d+ \}/g)].map((m) => m[1]!).filter((s) => s !== 'bladescript'); // its light is an item, not a variable
  assert.deepEqual(found.sort(), listed.sort());
});
