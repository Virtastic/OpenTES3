// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3485: a script that knows when it has something to do again says so (`_onDue`), and an object without a timer that
// is due costs no call into Lua. What the scripts answer is checked by wasm-build/lua-tests/cellpoll.lua, what the engine
// does with it by components_tests (DueHandlerIsCalledWhenItAskedToBe); here: that the two ends know the same name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const OMW = join(import.meta.dirname, '..', '..', 'openmw');
const eng = existsSync(OMW) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (p: string) => readFileSync(join(OMW, p), 'utf8');

test('OT3-3485: the engine has the handler, asks it before onUpdate, and leaves empty timer queues alone', eng, () => {
  const hpp = read('components/lua/scriptscontainer.hpp'), cpp = read('components/lua/scriptscontainer.cpp');
  srcMatch(hpp, /EngineHandlerList mDueHandlers\{ "_onDue" \};/);
  srcMatch(hpp, /callDueHandlers\(dt, now\);\s*callEngineHandlers\(mUpdateHandlers, dt\);/);
  srcMatch(cpp, /registerEngineHandlers\(\{ &mUpdateHandlers, &mDueHandlers \}\);/);
  srcMatch(cpp, /!due\(data->mSimulationTimersQueue, simulationTime\) && !due\(data->mGameTimersQueue, gameTime\)\)\s*return;\s*mLua\.protectedCall/);
  srcMatch(read('apps/openmw/mwlua/luamanagerimp.cpp'), /local->update\(isPaused \? 0 : frameDuration, now\);/);
});

test('OT3-3485: the two scripts use it', eng, () => {
  for (const p of ['files/data/scripts/omw/mechanics/animationcontroller.lua', 'files/data/scripts/mp/companion.lua']) {
    srcMatch(read(p), /^ {8}_onDue = /m);
    assert.ok(!/^ {8}onUpdate = /m.test(read(p)), `${p} has no onUpdate beside it`);
  }
});
