// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1089: a save written over an older one opened that file first, which empties it. When the write then
// stopped half way (the browser refused the memory for the file), the last good save was gone and the page stored
// the half. Compiles the engine's own lines (StateManager::saveGame, from "All good, write to file") and runs
// them with a limit on the size of a file, then what the next start does with the rest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const DIR = join(process.cwd(), '..', 'openmw', 'apps', 'openmw', 'mwstate');
const present = existsSync(DIR);
const skip = present ? (spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0 ? false : 'no host g++') : 'openmw/ is not in this build context';

test('1089: a save that stops half way leaves the save it was to replace', { skip }, () => {
  const src = readFileSync(join(DIR, 'statemanagerimp.cpp'), 'utf8');
  const write = src.slice(src.indexOf('// All good, write to file'), src.indexOf('Settings::saves().mCharacter.set('));
  assert.ok(write.length > 100 && write.length < 3000, 'the lines were not found');
  const ext = /sPartialExtension = "([^"]+)"/.exec(readFileSync(join(DIR, 'character.hpp'), 'utf8'))?.[1] ?? '';
  const dir = mkdtempSync(join(tmpdir(), 'spsave-'));
  try {
    writeFileSync(join(dir, 't.cpp'), `#include <csignal>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <sstream>
#include <string_view>
#include <system_error>
#include <sys/resource.h>
struct Character { static constexpr std::string_view sPartialExtension = "${ext}"; };
struct Slot { std::filesystem::path mPath; };
void save(const Slot* slot, const std::string& bytes)
{
    std::stringstream stream;
    stream << bytes;
    ${write}
}
int main(int, char** v)
{
    const Slot slot{ v[1] };
    save(&slot, std::string(300000, 'a'));
    std::signal(SIGXFSZ, SIG_IGN);
    const rlimit most{ 100000, 100000 };
    setrlimit(RLIMIT_FSIZE, &most);
    try { save(&slot, std::string(400000, 'b')); std::cout << "saved"; }
    catch (const std::exception&) { std::cout << "refused"; }
}
`);
    execFileSync('g++', ['-std=c++20', '-o', join(dir, 't'), join(dir, 't.cpp')], { stdio: ['ignore', 'pipe', 'pipe'] });
    const file = join(dir, 'Quicksave.omwsave');
    assert.equal(spawnSync(join(dir, 't'), [file], { encoding: 'utf8' }).stdout, 'refused');
    const left = readFileSync(file);
    assert.equal(left.length, 300000, 'the good save is whole');
    assert.equal(left.every((b) => b === 97), true);
    assert.deepEqual(readdirSync(dir).sort(), ['Quicksave.omwsave', 't', 't.cpp'], 'and nothing else is left behind');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('1089: the half that a stopped engine leaves is no save, and the next start takes it away', { skip: present ? false : 'openmw/ is not in this build context' }, () => {
  const ext = /sPartialExtension = "([^"]+)"/.exec(readFileSync(join(DIR, 'character.hpp'), 'utf8'))?.[1];
  assert.ok(ext && !/omwsave$/i.test('Quicksave.omwsave' + ext), 'the page lists only *.omwsave');
  const c = readFileSync(join(DIR, 'character.cpp'), 'utf8');
  const loop = c.slice(c.indexOf('directory_iterator(mPath))'), c.indexOf('addSlot(iter, game);'));
  assert.match(loop, /extension\(\) == sPartialExtension\)\s*\{\s*std::filesystem::remove\(iter\.path\(\)\);[^}]*continue;/);
});
