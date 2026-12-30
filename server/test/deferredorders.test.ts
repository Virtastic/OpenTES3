// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 147: a client-class script's AddSpell / Mod<Skill> on an NPC the holder had not
// marked a puppet yet (the cell's first frame, seconds before the peer takes the cell) was applied
// to the client's copy and never ordered: Vampire_Aundae's seven vampire spells and ModRestoration 75
// never reached the shared clan vampire, and its `done` local stops it from trying again (s1557 on
// f694ab05: 0 of 10 vampires ordered). mwmp/deferredorders.hpp keeps such an order for the mark;
// puppets.cpp records it when setPuppet marks the actor. Compiled with the host c++; the wiring
// checks pin puppets.cpp and statsextensions.cpp.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MWMP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp');
const HDR = join(MWMP, 'deferredorders.hpp');
const PUPPETS = join(MWMP, 'puppets.cpp');
const STATS = join(ROOT, 'openmw', 'apps', 'openmw', 'mwscript', 'statsextensions.cpp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const srcOpts = existsSync(PUPPETS) && existsSync(STATS) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(join(ROOT, 'openmw', 'apps'))
  ? { skip: 'openmw/ is not part of the server image' }
  : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "deferredorders.hpp"
#include <cstdio>
#include <functional>
#include <string>
static int checks = 0, failed = 0;
#define CHECK(c) do { ++checks; if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
int main()
{
    using MWMP::defersOrderWhen;
    // client, class table, client-class script, in a cell, an actor, not a puppet yet, not a player
    CHECK(defersOrderWhen(true, true, true, true, true, false, false));
    CHECK(!defersOrderWhen(false, true, true, true, true, false, false)); // the sim peer applies its own
    CHECK(!defersOrderWhen(true, false, true, true, true, false, false)); // class table off: runs everywhere
    CHECK(!defersOrderWhen(true, true, false, true, true, false, false)); // a world / both script
    CHECK(!defersOrderWhen(true, true, true, false, true, false, false)); // not in a cell
    CHECK(!defersOrderWhen(true, true, true, true, false, false, false)); // a door, a chest
    CHECK(!defersOrderWhen(true, true, true, true, true, true, false));  // a puppet: ordered at once
    CHECK(!defersOrderWhen(true, true, true, true, true, false, true));  // a player's body

    MWMP::DeferredOrders<int, std::string, std::hash<int>, std::equal_to<int>> d(5, 3);
    CHECK(d.add(7, "spell:vampire blood aundae"));
    CHECK(d.add(7, "spell:vampire touch"));
    CHECK(d.add(7, "stat:mod:restoration"));
    CHECK(!d.add(7, "stat:mod:restoration")); // per actor cap
    CHECK(d.add(8, "spell:vampire touch"));
    CHECK(d.size() == 4);
    auto seven = d.take(7);
    CHECK(seven.size() == 3 && seven[0] == "spell:vampire blood aundae" && seven[2] == "stat:mod:restoration");
    CHECK(d.take(7).empty()); // once: a second mark (a new holder session) sends nothing again
    CHECK(d.size() == 1);
    CHECK(d.add(9, "a") && d.add(9, "b") && d.add(10, "c") && d.add(10, "d"));
    CHECK(!d.add(11, "e")); // the store's cap
    CHECK(d.take(42).empty());

    // OT3-3447: an absolute setting said every frame until the mark is one order, with its last value
    MWMP::DeferredOrders<int, std::string, std::hash<int>, std::equal_to<int>> l(5, 3);
    auto same = [](const std::string& a, const std::string& b) { return a.substr(0, 9) == b.substr(0, 9); };
    for (int i = 0; i < 200; ++i)
        CHECK(l.addLatest(7, "set:fight=" + std::to_string(i), same));
    CHECK(l.add(7, "spell:x"));
    CHECK(l.addLatest(7, "set:fight=30", same) && l.addLatest(8, "set:fight=90", same));
    CHECK(l.size() == 3);
    auto last = l.take(7);
    CHECK(last.size() == 2 && last[0] == "set:fight=30" && last[1] == "spell:x");
    CHECK(l.size() == 1 && l.take(8).size() == 1);

    // Finding 709: a walk with the player is kept; whatever the script tells them next takes it back
    using MWMP::walksWithPlayer;
    CHECK(walksWithPlayer("follow", "Player") && walksWithPlayer("escort", "player"));
    CHECK(!walksWithPlayer("wander", "player") && !walksWithPlayer("travel", ""));
    CHECK(!walksWithPlayer("follow", "gidar verothan") && !walksWithPlayer("follow", "player2") && !walksWithPlayer("follow", ""));
    MWMP::DeferredOrders<int, std::string, std::hash<int>, std::equal_to<int>> w(5, 3);
    auto walk = [](const std::string& a) { return a.substr(0, 3) == "ai:"; };
    CHECK(w.add(7, "spell:x") && w.add(7, "ai:follow") && w.add(8, "ai:follow"));
    w.drop(7, walk);
    w.drop(8, walk);
    w.drop(9, walk);
    CHECK(w.size() == 1 && w.take(8).empty());
    CHECK(w.take(7).size() == 1 && w.size() == 0);

    // Finding 2520: a scripted fight waits ten seconds for the mark, a walk (709) a minute, everything else as long as it takes
    using MWMP::staleWhen;
    CHECK(!staleWhen("combat", 0.0) && !staleWhen("combat", 9.9));
    CHECK(staleWhen("combat", 10.1) && staleWhen("combat", 3600.0));
    CHECK(!staleWhen("ai", 59.0) && staleWhen("ai", 61.0));
    CHECK(!staleWhen("spell", 3600.0) && !staleWhen("aisetting", 3600.0));
    std::printf("%d checks, %d failed\\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
`;

test('finding 147: an order on a not-yet-marked actor is kept for the mark, once, capped', opts, () => {
  const dir = tmpDir('deferredorders-');
  try {
    writeFileSync(join(dir, 'main.cpp'), DRIVER);
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX, ['-std=c++17', '-I', MWMP, join(dir, 'main.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr);
    const run = spawnSync(bin, [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('finding 147: setPuppet(on) flushes the kept orders; AddSpell and Set/Mod<Skill|Attribute> defer, dynamic stats do not', srcOpts, () => {
  const p = readFileSync(PUPPETS, 'utf8');
  const setPuppet = p.slice(p.indexOf('void setPuppet(ESM::RefNum ref, bool on)'), p.indexOf('void setPuppetAiState('));
  srcMatch(setPuppet, /puppets\(\)\.insert\(ref\);\s*flushDeferredOrders\(ref\);/);
  const defers = p.slice(p.indexOf('bool defersOrder(const MWWorld::Ptr& target)'), p.indexOf('void deferOrder(ScriptNote note, bool latestOnly)'));
  srcMatch(defers, /defersOrderWhen\(isClient\(\)/);
  srcMatch(defers, /ref\.hasContentFile\(\) && target\.getClass\(\)\.isActor\(\), isPuppet\(ref\), isPlayerPuppet\(ref\) \|\| isAvatar\(ref\)/);
  const flush = p.slice(p.indexOf('void flushDeferredOrders(ESM::RefNum ref)'));
  srcMatch(flush.slice(0, 700), /deferredOrders\(\)\.take\(ref\)\)\s*recordScriptNote\(std::move\(note\)\);/);

  const s = readFileSync(STATS, 'utf8');
  const body = (name: string) => s.slice(s.indexOf(name), s.indexOf('\n    }\n', s.indexOf(name)));
  for (const fn of ['void orderBaseStat(', 'void noteSpellOrder(']) {
    const b = body(fn);
    srcMatch(b, /const bool now = MWMP::ordersPuppet\(ptr\);\s*if \(!now && !MWMP::defersOrder\(ptr\)\)\s*return;/, fn);
    srcMatch(b, /if \(now\)\s*MWMP::recordScriptNote\(std::move\(note\)\);\s*else\s*MWMP::deferOrder\(std::move\(note\)\);/, fn);
  }
  srcNoMatch(body('bool orderDynamic('), /defersOrder/, 'a per-frame drain must not arrive summed');
});

test('OT3-3447: SetFight on an actor not marked yet is kept for the mark, its last value; the other settings and ModFight are not', srcOpts, () => {
  const a = readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwscript', 'aiextensions.cpp'), 'utf8');
  const note = a.slice(a.indexOf('static void noteAiSettingOrder('), a.indexOf('// "Player" ON THE SIM PEER'));
  srcMatch(note, /const bool now = far \|\| MWMP::ordersPuppet\(ptr\) \|\| MWMP::globalScriptOrdersPuppet\(ptr\);/);
  srcMatch(note, /const bool keep = !now && index == MWMechanics::AiSetting::Fight && std::string_view\(op\) == "set:"\s*&& MWMP::defersOrder\(ptr\) && !clansman\(\);\s*if \(!now && !keep\)\s*return;/);
  srcMatch(note, /clanSpecialsFor\(own\.getRefIdString\(\)\)\.empty\(\)/, "a lair's ten vampires must not all be sent at the visitor");
  srcMatch(note, /if \(now\)\s*MWMP::recordScriptNote\(std::move\(note\)\);\s*else\s*MWMP::deferOrder\(std::move\(note\), true\);/);
  const p = readFileSync(PUPPETS, 'utf8');
  srcMatch(p, /if \(latestOnly\)\s*deferredOrders\(\)\.addLatest\(ref, std::move\(note\), \[\]\(const ScriptNote& a, const ScriptNote& b\) \{\s*return a\.mKind == b\.mKind && a\.mRecordId == b\.mRecordId;/);
});

test('finding 709: a script\'s "follow the player" on an actor not marked yet is kept for the mark (the slave bought outside the pit)', srcOpts, () => {
  const a = readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwscript', 'aiextensions.cpp'), 'utf8');
  const note = a.slice(a.indexOf('static bool noteAiEffect('), a.indexOf('static void noteAiSettingOrder('));
  srcMatch(note, /;\n\s*MWMP::deferWalk\(ptr, note\);/, 'an order, too, takes a kept walk back');
  const p = readFileSync(PUPPETS, 'utf8');
  const defer = p.slice(p.indexOf('void deferWalk(const MWWorld::Ptr& target, const ScriptNote& note)'), p.indexOf('void flushDeferredOrders('));
  const walk = defer.slice(0, defer.indexOf('void deferFight('));
  srcMatch(walk, /if \(!note\.mOrder && walksWithPlayer\(note\.mRecordId, note\.mTarget\) && defersOrder\(target\)\)[^\n]*\n\s*deferOrder\(note\);/, 'by the rule of the other kept orders');
  const drop = walk.indexOf('deferredOrders().drop(');
  assert.ok(drop > 0 && drop < walk.indexOf('defersOrder(target)'), 'a line of talk that sends them elsewhere takes the walk back as well: before that rule');
});

test('finding 2520: a script\'s StartCombat on an actor not marked yet is kept for the mark; StopCombat takes it back, and an old one is not sent', srcOpts, () => {
  const a = readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwscript', 'aiextensions.cpp'), 'utf8');
  const op = (name: string) => a.slice(a.indexOf(`class ${name} `), a.indexOf('\n        };', a.indexOf(`class ${name} `)));
  for (const name of ['OpStartCombat', 'OpStopCombat']) srcMatch(op(name), /MWMP::deferFight\(actor, note\);[^\n]*\n\s*MWMP::recordScriptNote\(std::move\(note\)\);/, name);
  const p = readFileSync(PUPPETS, 'utf8');
  const defer = p.slice(p.indexOf('void deferFight('), p.indexOf('void flushDeferredOrders('));
  srcMatch(defer, /else if \(defersOrder\(target\)\)\s*deferOrder\(note, true\);/, 'by the rule of the other kept orders');
  const drop = defer.search(/if \(!note\.mOn \|\| note\.mOrder\)\s*deferredOrders\(\)\.drop\(/);
  assert.ok(drop > 0 && drop < defer.indexOf('defersOrder(target)'), 'a line of talk that calms them takes it back as well: before that rule');
  srcMatch(p, /note\.mKeptAt = std::chrono::steady_clock::now\(\);/);
  const flush = p.slice(p.indexOf('void flushDeferredOrders(ESM::RefNum ref)'));
  const stale = flush.indexOf('staleWhen(kept.mKind'), take = flush.indexOf('.take(ref)');
  assert.ok(stale > 0 && stale < take, 'the old ones go first');
});
