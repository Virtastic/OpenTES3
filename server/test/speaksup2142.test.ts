// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2142: SOMEBODY SPEAKS UP WHILE YOU TRADE WITH SOMEBODY ELSE. Behind a window the single-player world stands still, so
// a script's ForceGreeting never meets one. Online the pilgrim you lead arrives while you trade: his talk opened over the
// trade, what he gave or asked was refused as nobody's, and the trade came back with no owner, its goods reported to nobody.
// The lock's half is played in wasm-build/lua-tests/run.lua ("finding 2142"). Here: which windows end, compiled, against the list
// the arrest uses (finding 563), the wiring, and how many scripts of the game speak up without looking for a window.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MW, ROOT } from './esmfacts';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

const OPENMW = fileURLToPath(new URL('../../openmw', import.meta.url));
const src = (f: string) => readFileSync(join(OPENMW, f), 'utf8');
const skip = existsSync(join(OPENMW, 'apps/openmw/mwgui/mode.hpp')) ? false : 'openmw/ is not part of the server image';
const noGcc = spawnSync('g++', ['--version']).status === 0 ? false : 'no g++';

test('finding 2142: the windows that end are the ones an arrest ends', { skip: skip || noGcc }, () => {
  const modes = [...src('apps/openmw/mwgui/mode.hpp').matchAll(/^\s+GM_(\w+)/gm)].map((m) => m[1]);
  assert.ok(modes.length > 25, `only ${modes.length} modes read`);
  const dir = tmpDir('speaksup-');
  writeFileSync(join(dir, 't.cpp'), `#include "${join(OPENMW, 'apps/openmw/mwgui/ownedwindows.hpp')}"
#include <cstdio>
int main() {
${modes.map((m) => `  if (MWGui::endsWhenAnotherSpeaks(MWGui::GM_${m})) std::puts("${m}");`).join('\n')}
}`);
  execFileSync('g++', ['-std=c++20', '-Wall', '-Werror', '-o', join(dir, 't'), join(dir, 't.cpp')]);
  const ends = execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim().split('\n').sort();
  const list = /local OWNED_WINDOWS = \{([^}]*)\}/.exec(src('files/data/scripts/mp/shared.lua'))?.[1] ?? '';
  const arrest = [...list.matchAll(/(\w+) = true/g)].map((m) => m[1]).filter((m) => m !== 'Dialogue').sort();
  assert.ok(arrest.length >= 9, 'OWNED_WINDOWS was not found in shared.lua');
  assert.deepEqual(ends, arrest);
});

test('finding 2142: a talk that opens over them ends them first, online only', { skip }, () => {
  const wm = src('apps/openmw/mwgui/windowmanagerimp.cpp');
  const push = wm.slice(wm.indexOf('void WindowManager::pushGuiMode(GuiMode mode, const MWWorld::Ptr& arg, bool force)'));
  srcMatch(push, /^[\s\S]{0,500}if \(mode == GM_Dialogue && !arg\.isEmpty\(\) && MWMP::isClient\(\)\)\s*endOwnedWindows\(\);[\s\S]*?mGuiModes\.push_back\(mode\)/);
});

test('finding 2142: the scripts of the game that speak up without looking for a window', { skip: MW ? false : 'no retail Data Files' }, async () => {
  const { defaultContentList } = await import(join(ROOT, 'server', 'tools', 'content-args.mjs')) as { defaultContentList(d: string): string[] };
  const { scripts } = (sq.load as (f: string[]) => { scripts: Map<string, string> })(defaultContentList(MW!));
  let speak = 0;
  const blind: string[] = [];
  for (const [id, text] of scripts) {
    const code = text.toLowerCase().replace(/;.*/g, '');
    const at = code.indexOf('forcegreeting');
    if (!/^[^"\n]*?(?:"[^"]*"\s*->\s*|\w+\s*->\s*)?\s*forcegreeting\s*$/m.test(code)) continue;
    speak++;
    const menu = code.indexOf('menumode');
    if (menu < 0 || menu > at) blind.push(id.toLowerCase());
  }
  assert.ok(speak >= 90, `only ${speak} scripts speak up: the masters were not read`);
  assert.ok(blind.length >= 45, `${blind.length} of ${speak}`);
  // Two people a player leads somewhere, who say so on arrival.
  for (const id of ['nevrasa_dralor', 'fonus_rathryon']) assert.ok(blind.includes(id), id);
});
