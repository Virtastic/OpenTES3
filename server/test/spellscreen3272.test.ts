// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3272: Recall and the two Interventions showed no loading screen: the effect made the journey in the frame it took effect, and
// the load holds the page. It waits two frames now, as a bought trip does (tripscreen.test.ts shows on the page's own watcher that
// two are enough). mwmp/teleportwait.hpp is compiled with the host c++; where it is asked is read from the source.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const CXX = process.env.CXX || 'c++';
const here = existsSync(APP) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = here.skip || spawnSync(CXX, ['--version']).status === 0 ? here : { skip: `no host C++ compiler (${CXX})` };

/** Each letter of the plan is a frame: how many journeys ask in it. Printed: what each was told (R raise, w wait, G go), frames apart by a space. */
const DRIVER = `
#include "teleportwait.hpp"
#include <cstdio>
int main(int argc, char** argv)
{
    MWMP::TeleportWait w;
    for (const char* f = argv[argc - 1]; *f; ++f)
    {
        w.frame();
        for (int i = 0; i < *f - '0'; ++i)
        {
            const auto a = w.ask();
            std::putchar(a == MWMP::TeleportWait::Answer::Raise ? 'R' : a == MWMP::TeleportWait::Answer::Wait ? 'w' : 'G');
        }
        std::putchar(' ');
    }
    return 0;
}
`;

test('OT3-3272: the spell raises the screen, waits, and goes in the third frame', opts, () => {
  const out = tmpDir('omw-spellwait-');
  try {
    const src = join(out, 't.cpp'), exe = join(out, 't');
    writeFileSync(src, DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', join(APP, 'mwmp'), '-o', exe, src], { encoding: 'utf8' });
    assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 3000));
    const says = (frames: string) => spawnSync(exe, [frames], { encoding: 'utf8', timeout: 30_000 }).stdout.trim().split(/ /).join(' ');
    assert.equal(says('111'), 'R w G');
    assert.equal(says('222'), 'Rw ww GG', 'two in one spell: one screen, and both in the same frame, as before');
    assert.equal(says('110111'), 'R w  R w G', 'dispelled or a menu opened: nobody goes, and the next one waits as long as the first');
    assert.equal(says('111111'), 'R w G R w G', 'a second journey right behind has a screen of its own');
    assert.equal(says('111000111'), 'R w G    R w G');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('OT3-3272: asked before anything of the spell is done, by the player\'s own journey in the browser only', here, () => {
  const cpp = readFileSync(join(APP, 'mwmechanics', 'spelleffects.cpp'), 'utf8');
  const apply = cpp.slice(cpp.indexOf('MagicApplicationResult applyMagicEffect('));
  srcMatch(apply, /#ifdef __EMSCRIPTEN__[^#]*goesFarAway\(target, effect\)[^#]*answer != MWMP::TeleportWait::Answer::Go\)\s+return[^#]*#endif[\s\S]*applyProtections\(target/);
  // Who dies in those frames stays where they fell: their effects are still looked at until the death animation ends.
  srcMatch(apply, /if \(goesFarAway\(target, effect\)\)\s+\{[^{}]*isDead\(\)\)\s+return \{ MagicApplicationResult::Type::REMOVED,[\s\S]*teleportWait\(\)\.ask\(\)/);
  srcMatch(cpp, /bool goesFarAway[\s\S]*target != getPlayer\(\)[\s\S]*Flag_Applied[\s\S]*isTeleportingEnabled\(\)[\s\S]*getMarkedCell\(\)\.empty\(\)/);
  // The clock goes on once a frame, before the spells are looked at (they are in the world's update).
  const engine = readFileSync(join(APP, 'engine.cpp'), 'utf8');
  srcMatch(engine.slice(engine.indexOf('bool OMW::Engine::frame(')), /mInputManager->update\(frametime, false\);[\s\S]*teleportWait\(\)\.frame\(\);[\s\S]*update game state/);
});
