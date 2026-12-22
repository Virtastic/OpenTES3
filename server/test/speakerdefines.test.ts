// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1088: a Topics-tab entry rebuilt at login (Journal::addTopicEntry, OT3-505) had no speaker,
// so each speaker escape threw "no implicit reference" (six errors per login, live 2026-12-01)
// and %Faction, %Rank, %Class, %Race and %NextPCRank stayed in the journal's text. The speaker's
// facts now come from the NPC record and are filled before the engine's pass
// (openmw/apps/openmw/mwmp/speakerdefines.hpp), compiled here with the host c++ on retail lines;
// the wiring check pins Journal::addTopicEntry's use of it. Skips when openmw/ is absent (the
// server image) or no host compiler is installed.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MWMP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp');
const HDR = join(MWMP, 'speakerdefines.hpp');
const JOURNAL = join(ROOT, 'openmw', 'apps', 'openmw', 'mwdialogue', 'journalimp.cpp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const opts = !existsSync(HDR)
  ? { skip: 'openmw/ is not part of the server image' }
  : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "speakerdefines.hpp"
#include <cstdio>
static int checks = 0, failed = 0;
#define CHECK(c) do { ++checks; if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
int main()
{
    MWMP::SpeakerFacts f;
    f.name = "Ajira"; f.race = "Khajiit"; f.cls = "Alchemist"; f.faction = "Mages Guild";
    f.rank = "Journeyman"; f.nextPcRank = "Apprentice"; f.pcRank = "Associate";
    // Retail topic responses (the masters' own capitalisation).
    CHECK(MWMP::fillSpeakerDefines("I'm %Rank rank in %Faction, and I'd think twice", f)
        == "I'm Journeyman rank in Mages Guild, and I'd think twice");
    CHECK(MWMP::fillSpeakerDefines("I am %name, %class and a member of the Mages Guild.", f)
        == "I am Ajira, Alchemist and a member of the Mages Guild.");
    CHECK(MWMP::fillSpeakerDefines("Yes, Ahnassi is %Race. And %PCName is %PCRace.", f)
        == "Yes, Ahnassi is Khajiit. And %PCName is %PCRace.");
    CHECK(MWMP::fillSpeakerDefines("You are now a %NextPCRank in the Imperial Legion. Welcome, %PCName.", f)
        == "You are now a Apprentice in the Imperial Legion. Welcome, %PCName.");
    CHECK(MWMP::fillSpeakerDefines("%PCNextRank", f) == "Apprentice");
    // Finding 421: %PCRank is the player's rank in the SPEAKER's faction, so the speaker's too
    // (286 retail topic responses; Trebonius on the disappearance of the Dwarves).
    CHECK(MWMP::fillSpeakerDefines("Oh? Let me see these books, %PCRank. Oh, yes, of course.", f)
        == "Oh? Let me see these books, Associate. Oh, yes, of course.");
    // The player's own escapes and the globals are left for the engine's pass.
    CHECK(MWMP::fillSpeakerDefines("%PCName %PCClass %PCRace %PCCrimeLevel %Cell", f)
        == "%PCName %PCClass %PCRace %PCCrimeLevel %Cell");
    // A fact the record does not give is left as it was.
    MWMP::SpeakerFacts nameOnly; nameOnly.name = "Fargoth";
    CHECK(MWMP::fillSpeakerDefines("%Name of the %Faction", nameOnly) == "Fargoth of the %Faction");
    // A lone '%' and a '%' at the end survive.
    CHECK(MWMP::fillSpeakerDefines("100% sure %", f) == "100% sure %");
    std::printf("%d checks, %d failed\\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
`;

test("OT3-1088: a replayed topic entry names the speaker's faction, rank, class, race and next rank (host c++)", opts, () => {
  const out = tmpDir('omw-speaker-');
  try {
    const src = join(out, 'speakerdefines_test.cpp');
    const exe = join(out, 'speakerdefines_test');
    writeFileSync(src, DRIVER);
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-I', MWMP, '-o', exe, src], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    srcMatch(run.stdout, /\d+ checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('OT3-1088: Journal::addTopicEntry fills the speaker first and builds no actor-less JournalEntry', existsSync(JOURNAL) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const src = readFileSync(JOURNAL, 'utf8');
  const fn = src.slice(src.indexOf('void Journal::addTopicEntry('), src.indexOf('void Journal::addTopicEntry(') + 6000);
  const body = fn.slice(0, fn.indexOf('\n    }\n') + 6);
  srcMatch(src, /#include "\.\.\/mwmp\/speakerdefines\.hpp"/);
  srcMatch(body, /MWMP::fillSpeakerDefines\(info->mResponse, facts\)/);
  srcMatch(body, /Interpreter::fixDefinesDialog\(MWMP::fillSpeakerDefines/);
  // The old path: an entry built with an empty Ptr runs fixDefinesDialog with no actor first.
  srcNoMatch(body, /JournalEntry entry\(topicId, infoId, MWWorld::Ptr\(\)\)/);
});

// Finding 421: single player answers "%" for a speaker with no faction (InterpreterContext::
// getPCRank and the rest) and the first rank for a player who is not a member; the response's own
// faction filter names the faction when the NPC record does not.
test('finding 421: the speaker facts give the player their rank in the speaker faction', existsSync(JOURNAL) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const src = readFileSync(JOURNAL, 'utf8');
  const at = src.indexOf('static MWMP::SpeakerFacts speakerFacts(');
  const body = src.slice(at, src.indexOf('\n    }\n', at));
  srcMatch(body, /factionId = npc != nullptr && !npc->mFaction\.empty\(\) \? npc->mFaction : info\.mFaction;/);
  srcMatch(body, /const int current = it == ranks\.end\(\) \? -1 : it->second;/);
  srcMatch(body, /facts\.pcRank = faction->mRanks\[std::clamp\(current, 0, 9\)\];/);
  srcMatch(body, /facts\.nextPcRank = faction->mRanks\[std::clamp\(current \+ 1, 0, 9\)\];/);
  srcMatch(body, /facts\.faction = facts\.rank = facts\.pcRank = facts\.nextPcRank = "%";/);
});
