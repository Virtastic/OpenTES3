// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1213 (OT3-2365): A PAGE RELOADED IN CHARACTER CREATION FORGOT EVERY ANSWER. The opening starts again
// (its scripts cannot be entered in the middle), but the name, race, face, class and birthsign the player had
// already confirmed were asked for from nothing; live, one new player lost 20.9 and then 5.3 minutes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const PAGE = join(ROOT, 'play', 'index.html');
const GUI = join(ROOT, 'openmw', 'apps', 'openmw', 'mwgui');
const page = { skip: existsSync(PAGE) ? false : 'play/ is not in this build context' };
const engine = { skip: existsSync(join(GUI, 'charactercreation.cpp')) ? false : 'openmw/ is not in this build context' };
const host = { skip: engine.skip || (spawnSync('g++', ['--version'], { stdio: 'ignore' }).status !== 0 ? 'no host g++' : false) };
const DAY = 86_400_000;

/** One page load: the browser's storage outlives it, everything else is new. */
function load(disk: Map<string, string>, hash: string, now = 1_000_000, broken = false) {
  const src = readFileSync(PAGE, 'utf8'), a = src.indexOf('/*CREATIONANSWERS*/'), b = src.indexOf('/*END CREATIONANSWERS*/');
  assert.ok(a > 0 && b > a, 'index.html keeps no answers');
  const window: Record<string, any> = {};
  const no = () => { throw new Error('storage is blocked'); };
  const localStorage = broken ? { getItem: no, setItem: no, removeItem: no } : {
    getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => { disk.set(k, v); }, removeItem: (k: string) => { disk.delete(k); } };
  new Function('window', 'location', 'localStorage', 'Date', src.slice(a, b))(window, { hash }, localStorage, { now: () => now });
  return window as { __omwCreationKeep(k: string, v: string): void; __omwCreationAnswer(k: string): string; __omwCreationForget(): void };
}
const creating = (account: string, id = 'c1') => `#mp=x&mpaccount=${account}&mpchar=${id}&mpnew=1`;

test('1213: a reloaded creation is told each answer again, also under a new provisional id', page, () => {
  const disk = new Map<string, string>();
  const first = load(disk, creating('google%3A1'));
  assert.equal(first.__omwCreationAnswer('name'), '');
  first.__omwCreationKeep('name', 'Nerevar');
  first.__omwCreationKeep('race', 'Dark Elf\x1f1\x1fhead\x1fhair');
  first.__omwCreationKeep('name', 'Moon-and-Star');
  const again = load(disk, creating('google%3A1', 'c2'));
  assert.equal(again.__omwCreationAnswer('name'), 'Moon-and-Star');
  assert.equal(again.__omwCreationAnswer('race'), 'Dark Elf\x1f1\x1fhead\x1fhair');
  assert.equal(again.__omwCreationAnswer('sign'), '');
});

test('1213: the answers are for that account, for one day, and gone when creation is recorded', page, () => {
  const disk = new Map<string, string>();
  load(disk, creating('a')).__omwCreationKeep('name', 'Nerevar');
  assert.equal(load(disk, creating('b')).__omwCreationAnswer('name'), '', 'somebody else on this computer');
  assert.equal(load(disk, creating('a'), 1_000_000 + DAY + 1).__omwCreationAnswer('name'), '', 'the next day');
  load(disk, creating('a')).__omwCreationForget();
  assert.equal(load(disk, creating('a')).__omwCreationAnswer('name'), '');
  assert.equal(disk.size, 0);
  const src = readFileSync(PAGE, 'utf8');
  const at = src.indexOf('if (!recorded && window.__omwCreationRecorded(m)){');
  assert.ok(src.slice(at, at + 300).includes('__omwCreationForget()'), 'the recorded creation leaves its answers behind');
});

test('1213: only a creation keeps answers, and a browser without storage plays on', page, () => {
  const disk = new Map<string, string>();
  const back = load(disk, '#mp=x&mpaccount=a&mpchar=c1');
  back.__omwCreationKeep('name', 'Nerevar');
  assert.equal(disk.size, 0);
  load(disk, '#mp=x&mpchar=c9&mpnew=1').__omwCreationKeep('name', 'Nerevar'); // a link without an account: by its character
  assert.equal(load(disk, '#mp=x&mpchar=c9&mpnew=1').__omwCreationAnswer('name'), 'Nerevar');
  assert.equal(load(disk, '#mp=x&mpchar=c8&mpnew=1').__omwCreationAnswer('name'), '');
  const blocked = load(disk, creating('a'), 1, true);
  blocked.__omwCreationKeep('name', 'Nerevar');
  assert.equal(blocked.__omwCreationAnswer('name'), '');
  blocked.__omwCreationForget();
  disk.set('opentes3:creation', '{broken');
  assert.equal(load(disk, creating('a')).__omwCreationAnswer('name'), '');
});

const CPP = `
#include <apps/openmw/mwgui/chargenanswers.hpp>
#include <cstdio>
using namespace MWGui;
int main() {
  OwnClass c{ "Night\\x1f" "blade", "Walks\\nat night", 2, { 1, 4 }, { 0, 2, 4, 6, 8 }, { 1, 3, 5, 7, 26 } }, d;
  const std::string kept = writeOwnClass(c);
  std::printf("%d ", readOwnClass(kept, d));
  std::printf("%d ", d.mName == "Nightblade" && d.mDescription == c.mDescription && d.mSpecialization == 2
    && d.mAttributes == c.mAttributes && d.mMajor == c.mMajor && d.mMinor == c.mMinor);
  // never a class the window itself could not make: a skill twice, an attribute twice, numbers off the list, rubbish
  OwnClass twice = c; twice.mMinor[0] = 0;
  OwnClass same = c; same.mAttributes = { 4, 4 };
  OwnClass off = c; off.mMajor[0] = 27;
  OwnClass spec = c; spec.mSpecialization = 3;
  for (const OwnClass& bad : { twice, same, off, spec }) std::printf("%d", readOwnClass(writeOwnClass(bad), d));
  for (const char* bad : { "", "own", "own\\x1f" "2\\x1f" "1", "Knight" }) std::printf("%d", readOwnClass(bad, d));
  std::printf("%d\\n", d.mName == "Nightblade"); // a refused one changes nothing
  return 0;
}`;

test('1213: a class of the player\'s own comes back whole, or not at all', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'answers-'));
  try {
    writeFileSync(join(dir, 't.cpp'), CPP);
    execFileSync('g++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', join(ROOT, 'openmw'), join(dir, 't.cpp'), '-o', join(dir, 't')], { stdio: ['ignore', 'pipe', 'pipe'] });
    assert.equal(execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim(), '1 1 000000001');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('1213: every window keeps its answer and opens with it, and none is answered for the player', engine, () => {
  const src = readFileSync(join(GUI, 'charactercreation.cpp'), 'utf8');
  const part = (from: string, to: string) => {
    const a = src.indexOf(from), b = src.indexOf(to, a + from.length);
    assert.ok(a > 0 && b > a, `${from} is gone`);
    return src.slice(a, b);
  };
  for (const [head, key] of [['::onNameDialogDone(', 'name'], ['::selectRace()', 'race'], ['::selectPickedClass()', 'class'],
    ['::selectCreatedClass()', 'class'], ['::selectGeneratedClass()', 'class'], ['::selectBirthSign()', 'sign']]) {
    assert.ok(part(head!, '\n    }\n').includes(`keepAnswer("${key}"`), `${head} forgets the answer`);
  }
  for (const [mode, key] of [['GM_Name', 'name'], ['GM_Race', 'race'], ['GM_ClassPick', 'class'], ['GM_ClassCreate', 'class'], ['GM_Birth', 'sign']]) {
    const body = part(`case ${mode}:\n                {`, 'break;');
    assert.ok(body.includes(`keptAnswer("${key}")`), `${mode} opens empty`);
    // onOpen() shows the player's record, so what is offered must come after the window is up
    if (mode !== 'GM_Name') assert.ok(body.indexOf('keptAnswer(') > body.indexOf('setVisible(true)'), `${mode}: onOpen overwrites the offer`);
    assert.ok(!/setPlayer(Name|Race|Class|Birthsign)\(|Done\(m/.test(body), `${mode} answers for the player`);
  }
});
