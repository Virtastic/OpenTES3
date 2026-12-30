// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 889, the page's half: AN ACTOR A SCRIPT PLACES WHILE THE SIMULATOR IS DOWN IS ASKED FOR, NOT BUILT HERE.
// In an outage the page's scripts turned localSpawns on (the body's fall damage and drowning, its own summons; since
// finding 2138 it stays off on a page). The script placements read the same switch, so hunterScript's hunter was built on that
// page alone and no ask left it: the server had nothing to keep (s2032 on 65b8c54f, 2026-12-23).
// holderActorRecord and placeActorThroughHolder are taken from the source as they are and compiled against stand-ins
// for the engine around them. The opcodes themselves, and a page in an outage, only the real game shows (s2032, 889).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './tmpdirs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const CPP = join(ROOT, 'openmw/apps/openmw/mwscript/transformationextensions.cpp');
const LUA = join(ROOT, 'openmw/files/data/scripts/mp/avatars.lua');
const MW = process.env.OMW_MWDATA ?? join(ROOT, 'play/mwdata');
const skipEngine = existsSync(CPP) ? false : 'engine sources absent (server-only copy)';

const STANDINS = `
#include <cstdio>
#include <optional>
#include <string>
#include <vector>
namespace ESM {
  struct RefId { std::string s; bool empty() const { return s.empty(); } std::string serializeText() const { return s; } };
  struct Position { float pos[3]; };
  struct CreatureLevList { static constexpr int sRecordId = 7; };
}
namespace MWWorld {
  struct Class { bool actor; bool isActor() const { return actor; } };
  struct Ptr { bool actor; int type; Class getClass() const { return { actor }; } int getType() const { return type; } };
  struct CellStore {};
  struct List { int find(const ESM::RefId&) const { return 0; } };
  struct ESMStore { template <class T> List get() const { return {}; } };
}
struct World { int getPrng() { return 0; } };
namespace MWBase { struct Environment { static Environment get() { return {}; }
  MWWorld::ESMStore* getESMStore() { static MWWorld::ESMStore s; return &s; } World* getWorld() { static World w; return &w; } }; }
namespace MWMechanics { ESM::RefId getLevelledItem(int, bool, int) { return { "rolled" }; } }
bool gClient, gLocalSpawns;
namespace MWMP {
  struct ScriptNote { std::string kind; int ref; bool on; std::string record; int count; std::string cell; std::string item; float pos[3]; };
  std::vector<ScriptNote> notes;
  bool isClient() { return gClient; }
  bool localSpawnsEnabled() { return gLocalSpawns; }
  std::string cellKeyOf(const MWWorld::CellStore&) { return "tomb"; }
  void recordScriptNote(ScriptNote n) { notes.push_back(n); }
}
`;
const MAIN = `
void say(const char* who, bool client, bool local) {
  gClient = client; gLocalSpawns = local;
  const std::pair<const char*, MWWorld::Ptr> things[] = { { "actor", { true, 1 } }, { "list", { false, 7 } }, { "thing", { false, 2 } } };
  for (const auto& [name, ptr] : things) {
    MWMP::notes.clear();
    const bool done = placeActorThroughHolder(ptr, ESM::RefId{ name }, MWWorld::CellStore{}, ESM::Position{ { 1, 2, 3 } });
    std::printf("%s, %s: %s\\n", who, name, done ? (MWMP::notes.size() == 1 ? MWMP::notes[0].record.c_str() : "nothing") : "built here");
  }
}
int main() {
  say("page", true, false);
  say("page in an outage", true, true);
  say("simulator or single player", false, true);
}
`;

test('finding 889: in an outage a page asks for the actor a script places, and builds everything else as before',
  { skip: skipEngine || (spawnSync('g++', ['--version']).status === 0 ? false : 'no g++') }, () => {
    const src = readFileSync(CPP, 'utf8');
    const from = src.indexOf('static std::optional<ESM::RefId> holderActorRecord'), to = src.indexOf('class OpPlaceItemCell ');
    assert.ok(from > 0 && to > from, 'the two functions are not where they were');
    const dir = tmpDir('outageplacement-');
    writeFileSync(join(dir, 't.cpp'), STANDINS + src.slice(from, to) + MAIN);
    execFileSync('g++', ['-std=c++20', '-o', join(dir, 't'), join(dir, 't.cpp')]);
    assert.deepEqual(execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim().split('\n'), [
      'page, actor: actor',
      'page, list: rolled',
      'page, thing: built here',
      'page in an outage, actor: actor',
      'page in an outage, list: rolled',
      'page in an outage, thing: built here',
      'simulator or single player, actor: built here',
      'simulator or single player, list: built here',
      'simulator or single player, thing: built here',
    ]);
  });

test('finding 889: PlaceAtMe and PlaceAtPC go by it too, and the page does know of an outage', { skip: skipEngine }, () => {
  const src = readFileSync(CPP, 'utf8');
  const at = src.slice(src.indexOf('class OpPlaceAt '), src.indexOf('class OpRotate '));
  assert.ok(at.indexOf('holderActorRecord(ref.getPtr(), itemID)') > 0);
  assert.ok(at.indexOf('holderActorRecord(ref.getPtr(), itemID)') < at.indexOf('safePlaceObject('));
  srcMatch(readFileSync(LUA, 'utf8'), /if M\.lastSimReady ~= nil then simulated = M\.lastSimReady end/);
});

test('finding 889 on retail: the hunters\' scripts run on the page, with script classes on as with them off',
  { skip: existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'retail data absent' }, () => {
    const out = tmpDir('outageplacement-tables-');
    execFileSync('node', [join(ROOT, 'server/tools/scan-quests.mjs'), '--out-dir', out,
      ...['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW, f))], { stdio: 'ignore', maxBuffer: 1 << 26 });
    const classes = JSON.parse(readFileSync(join(out, 'script-classes.json'), 'utf8')) as Record<string, { run: string }>;
    assert.deepEqual(['hunterscript', 'weretrackerscript'].map((id) => classes[id]?.run), ['client', 'client']);
  });
