// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 011): a journal entry written by a speaker's dialogue keeps its speaker, so the
// text rebuilt after a relog ("I showed %Name my Wizard's Staff.") names the NPC, not the player:
// the party credit carries it to the member it credits (their engine and their log), and the
// engine and client Lua that send and replay it are wired (read from the sources).

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Quests } from '../src/core/quests';
import { PlayerStore } from '../src/persist/playerstore';
import { CellStore } from '../src/persist/cellstore';
import type { Player, Roster } from '../src/core/players';
import { tmpDataDir } from './helpers';

const ROOT = join(process.cwd(), '..');
const JOURNAL = join(ROOT, 'openmw', 'apps', 'openmw', 'mwdialogue', 'journalimp.cpp');
const QUESTS_LUA = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'quests.lua');
const skipSrc = existsSync(JOURNAL) && existsSync(QUESTS_LUA) ? false : 'openmw/ is not in this build context';

test('OT3-1063 finding 011: the party credit carries the speaker to the member, engine and log', async () => {
  const dir = tmpDataDir();
  const players = new PlayerStore(dir, 'w1');
  const cells = new CellStore(dir);
  const sent: Record<string, { name: string; body: Record<string, unknown> }[]> = { a: [], b: [] };
  const list = ['a', 'b'].map((acct, i) => ({ id: i + 1, name: acct, accountKey: acct, charId: acct, rank: 0, inWorld: true,
    cellKey: 'balmora, guild of mages', lastInputAt: Date.now(),
    peer: { sendEvent: (name: string, body: Record<string, unknown>) => sent[acct]!.push({ name, body }) } }) as unknown as Player);
  const quests = new Quests({
    roster: { inWorld: () => list, activeForAccount: (k: string) => list.find((p) => p.accountKey === k) } as unknown as Roster,
    cells, players, regressAllowed: () => false, partyMembers: () => ['a', 'b'],
  });
  try {
    players.update('b', (d) => { (d.journal ??= {}).mg_staffofmagnus = 5; });
    quests.handleEvent(list[0]!, 'JournalEntry', new Map<string, unknown>([['questId', 'mg_staffofmagnus'], ['index', 10], ['actor', 'Trebonius Artorius']]) as never);
    assert.equal(players.getCached('a')?.journalLog?.at(-1)?.n, 'Trebonius Artorius', 'the writer\'s own log');
    assert.equal(players.getCached('b')?.journal?.mg_staffofmagnus, 10, 'the member is credited');
    assert.equal(players.getCached('b')?.journalLog?.at(-1)?.n, 'Trebonius Artorius', 'the member\'s log');
    const relay = sent.b!.find((e) => e.name === 'JournalEntry');
    assert.deepEqual(relay?.body, { questId: 'mg_staffofmagnus', index: 10, actor: 'Trebonius Artorius' }, 'the member\'s engine hears the speaker');
    quests.handleEvent(list[0]!, 'JournalEntry', new Map<string, unknown>([['questId', 'a1_1_thelefthanded'], ['index', 10]]) as never);
    assert.equal(players.getCached('a')?.journalLog?.at(-1)?.n, undefined, 'a script\'s entry: no speaker');
  } finally {
    await players.close();
    await cells.close();
  }
});

test('OT3-1063 finding 011: the engine keeps the speaker and rebuilds the entry with it; the client sends and replays it', { skip: skipSrc }, () => {
  const cpp = readFileSync(JOURNAL, 'utf8');
  srcMatch(cpp, /entry\.mActorName = actor\.getClass\(\)\.getName\(actor\);/, 'addEntry keeps a dialogue entry\'s speaker');
  srcMatch(cpp, /void Journal::addEntryNamed\(/);
  const named = cpp.slice(cpp.indexOf('void Journal::addEntryNamed('), cpp.indexOf('void Journal::addTopicEntry('));
  srcMatch(named, /MWMP::fillSpeakerDefines\(info->mResponse, facts\)/, 'the speaker\'s escapes from the record');
  srcMatch(named, /InterpreterContext interpreterContext\(nullptr, MWWorld::Ptr\(\)\)/, 'no actor: the player\'s escapes from the player');
  const lua = readFileSync(QUESTS_LUA, 'utf8');
  srcMatch(lua, /outbox\.send\('JournalEntry', \{ questId = questId, index = stage, by = causerArg\(by\), actor = quests\.entrySpeaker\(questId, stage\) \}\)/);
  srcMatch(lua, /n = type\(e\.n\) == 'string' and e\.n or nil/, 'the replay passes the stored speaker');
  srcMatch(lua, /mp\.addJournalEntryAt\(questId, index, stamp\.d, stamp\.m, stamp\.dm, named or '', stamp\.quiet == true\)/);
});
