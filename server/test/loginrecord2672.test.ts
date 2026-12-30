// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2672: a login, and every dropped line, sent the page the whole record of its character: also what the page never reads and
// what grows for as long as they play. The counts below are those of the three content files, nearly all of it done.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { TestClient } from './helpers';
import { groupWorld, until } from './partygroup';
import { NOT_FOR_THE_PAGE } from '../src/net/connection';

const many = <T>(n: number, one: (i: number) => [string, T]): Record<string, T> => Object.fromEntries(Array.from({ length: n }, (_, i) => one(i)));

test('finding 2672: the login of a long game brings the page what it reads, and the rest stays on record', async (t) => {
  const w = await groupWorld(t), a = await w.join('Avis');
  a.c.sendEvent('PlayerAppearance', { race: 'dark elf', isMale: true, head: 'h', hair: 'h', class: 'warrior', name: 'Avis' });
  await until(() => w.server.playerStore.getCached(a.charId)?.appearance !== undefined, 'the look is on record');
  const ref = (i: number): string => `c:${10_000 + i}:1`;
  w.server.playerStore.update(a.charId, (d) => {
    d.journal = many(600, (i) => [`a_quest_of_some_name_${i}`, 100]);
    d.journalLog = Array.from({ length: 2_700 }, (_, i) => ({ q: `a_quest_of_some_name_${i % 600}`, i: i % 100, d: 1 + (i % 28), m: 7, dm: 16 }));
    d.topics = Array.from({ length: 2_000 }, (_, i) => `a topic to talk about ${i}`);
    d.dispositions = many(3_400, (i) => [ref(i), { cellKey: '9,9', d: 90, m: 40 }]);
    d.talkedTo = Array.from({ length: 3_400 }, (_, i) => ref(i));
    d.memberVars = many(140, (i) => [`a room ${i}`, many(5, (k) => [ref(i * 5 + k), { doonce: 1, state: 20, timer: 3 }])]);
    d.facts = many(1_000, (i) => [`a changed room ${i}`, { [ref(i)]: { t: 'disabled' as const } }]);
    d.kills = many(1_500, (i) => [`somebody of kind ${i}`, 3]);
    d.usedBooks = ['bk_one'];
    d.spells = ['fireball'];
  });
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === 'Avis'), 'they are gone');

  const b = await TestClient.connect(w.server.port);
  t.after(() => b.close());
  const record = (await b.joinExisting('Avis'))['playerRecord'] as Record<string, unknown>;
  assert.ok(record, 'the record comes');
  assert.deepEqual(NOT_FOR_THE_PAGE.filter((k) => k in record), []);
  assert.deepEqual([record['usedBooks'], record['spells'], (record['appearance'] as { name: string }).name], [['bk_one'], ['fireball'], 'Avis'], 'with what the page puts back');
  const size = JSON.stringify(record).length;
  assert.ok(size < 20_000, `${size} characters`);
  // What the page needs of it comes by itself...
  const sync = (await b.waitEvent('JournalSync')).value as { quests: object; journalLog: unknown[]; topics: unknown[] };
  assert.deepEqual([Object.keys(sync.quests).length, sync.journalLog.length, sync.topics.length], [600, 2_700, 2_000]);
  assert.equal(((await b.waitEvent('SelfTalkedTo')).value as { list: unknown[] }).list.length, 3_400);
  // ...and nothing has left the record.
  const doc = w.server.playerStore.getCached(a.charId)!;
  assert.deepEqual([doc.talkedTo!.length, Object.keys(doc.dispositions!).length, Object.keys(doc.facts!).length, Object.keys(doc.kills!).length], [3_400, 3_400, 1_000, 1_500]);
});

const MP = new URL('../../openmw/files/data/scripts/mp/', import.meta.url);
test('finding 2672: no script of the page asks the record for what is left out', { skip: !existsSync(MP) && 'openmw/ is not here (a server-only copy)' }, () => {
  const asked: string[] = [];
  for (const f of readdirSync(MP).filter((n) => n.endsWith('.lua'))) {
    const text = readFileSync(new URL(f, MP), 'utf8').replace(/--[^\n]*/g, '');
    for (const m of text.matchAll(/\b(?:record|playerRecord|pendingRestore)\.([A-Za-z]+)/g)) if ((NOT_FOR_THE_PAGE as readonly string[]).includes(m[1]!)) asked.push(`${f}: ${m[0]}`);
  }
  assert.deepEqual(asked, []);
});
