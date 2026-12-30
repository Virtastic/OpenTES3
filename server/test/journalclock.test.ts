// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 100: a journal entry is dated on the character's own calendar (the world's plus
// the part of their rest offset their clock applies), as their engine dated it live; a relog's
// rebuild (JournalSync's journalLog) no longer moves a rested friend's entries back to the world date.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Quests } from '../src/core/quests';
import { PlayerStore } from '../src/persist/playerstore';
import { CellStore } from '../src/persist/cellstore';
import { calendarAfter, clockOffsetHours, daysPassed } from '../src/core/worldtime';
import type { Player, Roster } from '../src/core/players';
import { tmpDataDir } from './helpers';

test('finding 100: clockOffsetHours follows the rest rules; calendarAfter rolls the MW calendar', () => {
  assert.equal(clockOffsetHours(30), 30, 'restClock character (default): all of it');
  assert.equal(clockOffsetHours(30, 'shared', 'sky'), 24, 'the clock is the shared sky: whole days');
  assert.equal(clockOffsetHours(30, 'personal', 'sky'), 30, 'a personal sky: all of it');
  assert.equal(clockOffsetHours(-5), -5, 'finding 748: behind the world, after days away');
  assert.deepEqual(calendarAfter({ gameHour: 20, day: 31, month: 12, year: 427 }, 5), { day: 1, month: 1, year: 428 });
  assert.deepEqual(calendarAfter({ gameHour: 9, day: 16, month: 7, year: 427 }, 14), { day: 16, month: 7, year: 427 });
});

test('finding 100: the journal stamps the writer\'s and a credited member\'s own dates', async () => {
  const dir = tmpDataDir();
  const players = new PlayerStore(dir, 'w1');
  const cells = new CellStore(dir);
  const list = ['a', 'b'].map((acct, i) => ({ id: i + 1, name: acct, accountKey: acct, charId: acct, rank: 0, inWorld: true,
    cellKey: 'balmora, guild of mages', lastInputAt: Date.now(),
    peer: { sendEvent: () => undefined } }) as unknown as Player);
  const quests = new Quests({
    roster: { inWorld: () => list, activeForAccount: (k: string) => list.find((p) => p.accountKey === k) } as unknown as Roster,
    cells, players, regressAllowed: () => false, partyMembers: () => ['a', 'b'],
    clockOffsetOf: (h) => clockOffsetHours(h),
  });
  try {
    const w = cells.worldM7().time;
    Object.assign(w, { gameHour: 9, day: 20, month: 9, year: 427 }); // past the vanilla start (dayspassed > 1)
    const worldD = daysPassed(w);
    players.update('a', (d) => { d.timeOffsetHours = 30 * 24; }); // A rested 30 days
    players.update('b', (d) => { (d.journal ??= {}).mg_staffofmagnus = 5; d.timeOffsetHours = 0; });
    quests.handleEvent(list[0]!, 'JournalEntry', new Map<string, unknown>([['questId', 'mg_staffofmagnus'], ['index', 10]]) as never);
    const a = players.getCached('a')?.journalLog?.at(-1);
    assert.equal(a?.d, worldD + 30, 'the rester\'s entry is dated 30 days on, as their journal showed it');
    const ac = calendarAfter(w, 30 * 24);
    assert.equal(a?.m, ac.month);
    assert.equal(a?.dm, ac.day);
    const b = players.getCached('b')?.journalLog?.at(-1);
    assert.equal(b?.d, worldD, 'the credited member, who did not rest, keeps the world date');
  } finally {
    await players.close();
    await cells.close();
  }
});
