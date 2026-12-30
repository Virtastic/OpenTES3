// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2907 (OT3-3827): Tarhiel's cry was heard in a shop in Balmora. fallingScript hangs on his journal and says both cries on the PLAYER. A journal
// that the network makes anew (a trader's goods, a chest, a friend's body, a drop) starts it from nothing: "the player is near" is then true in any shop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const APP = join(ROOT, 'openmw', 'apps', 'openmw');
const HDR = join(APP, 'mwmp', 'itemscript.hpp');
const CXX = ['g++', 'clang++'].find((c) => spawnSync(c, ['--version']).status === 0);
const ESM = join(process.env.OMW_MWDATA ?? join(ROOT, 'play', 'mwdata'), 'Morrowind.esm');
const noTree = !existsSync(HDR) ? { skip: 'openmw/ is not part of the server image' } : {};
const opts = noTree.skip ? noTree : !CXX ? { skip: 'no host c++' } : {};

// fallingScript as the engine walks it, sixty times a second: what it says and does within `seconds`.
const DRIVER = `
#include "itemscript.hpp"
#include <cstdio>
struct Journal { bool lies; float distance; int fellonce = 0; double timer = 0; };
static bool runs(const char* script, bool lies)
{
    for (const std::string_view s : MWMP::sScriptsOfAPlace)
        if (s == script)
            return MWMP::placeScriptRuns(lies);
    return true;
}
static int cries(Journal j, double seconds, bool& platformGone)
{
    int cries = 0;
    const double dt = 1.0 / 60;
    for (double t = 0; t < seconds; t += dt)
    {
        if (!runs("fallingscript", j.lies) || j.fellonce == -1)
            continue;
        if (j.fellonce == 2 && (j.timer += dt) >= 4) { ++cries; j.fellonce = -1; }
        if (j.fellonce == 0 && j.distance <= 2000) j.fellonce = 1;
        if (j.fellonce == 1 && (j.timer += dt) >= 2) { platformGone = true; ++cries; j.fellonce = 2; }
    }
    return cries;
}
int main()
{
    int failed = 0;
    auto is = [&](const char* what, bool ok) { if (!ok) { std::printf("%s\\n", what); ++failed; } };
    bool gone = false;
    is("a journal in a trader's goods, the player in the shop: no cry", cries({ false, 300 }, 10, gone) == 0);
    is("... and nothing takes his platform away in the other town", !gone);
    is("one in the player's own pack: no cry", cries({ false, 0 }, 10, gone) == 0 && !gone);
    is("the one that lies where he falls: both cries, as in the original", cries({ true, 1500 }, 10, gone) == 2 && gone);
    is("any other script runs in a pack as ever", runs("hircineringscript", false));
    return failed;
}
`;

test('finding 2907: the journal cries only where it lies in the original (host c++)', opts, () => {
  const dir = tmpDir('cryfaraway-');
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

test('finding 2907: the script loop asks on the page and on the simulator, before the script runs', noTree, () => {
  const engine = readFileSync(join(APP, 'engine.cpp'), 'utf8');
  const loop = engine.slice(engine.indexOf('void OMW::Engine::executeLocalScripts()'), engine.indexOf('bool OMW::Engine::frame('));
  const at = loop.search(/if \(MWMP::isAwayFromItsPlace\(script\.first, script\.second\)\)\s+continue;/);
  assert.ok(at > 0 && at < loop.indexOf('mScriptManager->run('));
  const body = /bool isAwayFromItsPlace\([\s\S]*?\n    \}\n/.exec(readFileSync(join(APP, 'mwmp', 'puppets.cpp'), 'utf8'))?.[0] ?? '';
  assert.match(body, /if \(!isClient\(\) && !isSimPeer\(\)\)\s+return false;/, 'the single-player game is the original');
  assert.match(body, /!placeScriptRuns\(item\.isInCell\(\) && item\.getCellRef\(\)\.hasContentFile\(\)\)/, 'a dropped one is made anew too, and lies in a cell');
});

test('finding 2907: it is the only thing of the three masters that speaks without being touched', noTree.skip ? noTree : existsSync(ESM) ? {} : { skip: 'no retail data' }, async () => {
  const scan = await import('../tools/scan-quests.mjs' as string) as { load(f: string[]): { scripts: Map<string, string> }; loadOrderFrom(d: string): string[] };
  const files = scan.loadOrderFrom(join(ESM, '..')), scripts = new Map([...scan.load(files).scripts].map(([k, v]) => [k.toLowerCase(), v]));
  // Which scripts hang on something that can be carried.
  const carried = new Set<string>();
  for (const f of files) {
    const b = readFileSync(f);
    for (let p = 0; p < b.length;) {
      const e = p + 16 + b.readUInt32LE(p + 4);
      if (/^(WEAP|ARMO|CLOT|BOOK|MISC|LIGH|ALCH|INGR|LOCK|PROB|REPA|APPA)$/.test(b.toString('latin1', p, p + 4)))
        for (let q = p + 16; q < e; q += 8 + b.readUInt32LE(q + 4)) if (b.toString('latin1', q, q + 4) === 'SCRI')
          carried.add(b.toString('latin1', q + 8, q + 8 + b.readUInt32LE(q + 4)).replace(/\0.*/s, '').toLowerCase());
      p = e;
    }
  }
  assert.ok(carried.size > 50, `${carried.size}`);
  const speaks = [...carried].filter((s) => {
    const t = (scripts.get(s) ?? '').replace(/;[^\r\n]*/g, '');
    return /\bsay\b/i.test(t) && !/\bonactivate\b/i.test(t);
  });
  const listed = /sScriptsOfAPlace\[\] = \{([^}]*)\}/.exec(readFileSync(HDR, 'utf8'))![1]!.match(/\w+/g)!;
  assert.deepEqual(speaks.sort(), listed.sort());
  assert.match(scripts.get('fallingscript')!.replace(/\s+/g, ' '), /GetDistance Player <= 2000.*"player"->Say/i, 'the cry is on the player, wherever they are');
});
