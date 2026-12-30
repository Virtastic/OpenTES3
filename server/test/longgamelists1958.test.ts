// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1958: three lists of a character's record were shorter than the game is long. Counted in the three content
// files: 3,441 people are placed, and 127 kinds of things have a script that remembers something.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TestClient } from './helpers';
import { groupWorld, contentRef, until } from './partygroup';

const PEOPLE = 3441, THINGS = 127;

test('finding 1958: who has met everybody and carries everything loses nothing by one more', async (t) => {
  const w = await groupWorld(t), a = await w.join('Avis');
  const key = (i: number): string => `c:${10_000 + i}:1`;
  const items = Array.from({ length: THINGS }, (_, i) => ({ id: `thing_${i}`, n: 1 }));
  w.server.playerStore.update(a.charId, (d) => {
    d.dispositions = Object.fromEntries(Array.from({ length: PEOPLE - 1 }, (_, i) => [key(i), { cellKey: '9,9', d: 90, m: 40 }]));
    d.talkedTo = Array.from({ length: PEOPLE - 1 }, (_, i) => key(i));
    d.inventory = items;
    d.itemVars = Object.fromEntries(items.slice(1).map((i) => [i.id, { doonce: 1 }]));
  });
  const doc = () => w.server.playerStore.getCached(a.charId)!;
  a.c.sendEvent('ScriptDisposition', { ref: contentRef(77), cellKey: '0,0', mod: 20 });
  a.c.sendEvent('PlayerTalkedTo', { list: [{ ref: contentRef(77) }] });
  a.c.sendEvent('ItemScriptVars', { id: 'thing_0', vars: { usering: 1 } });
  await until(() => doc().dispositions?.['c:77:1'] !== undefined && doc().talkedTo!.includes('c:77:1'), 'both are on record');
  const lost = [
    ['what the others think of the character', PEOPLE - Object.keys(doc().dispositions!).length],
    ['who has met them', PEOPLE - doc().talkedTo!.length],
    ['what a thing remembers', THINGS - Object.keys(doc().itemVars!).length],
  ].filter(([, n]) => n !== 0);
  assert.deepEqual(lost, []);
});

test('finding 2674: the journal keeps the answers of a long game under their topics, the first ones too', async (t) => {
  const HEARD = 9_000; // the game has 17,015, many of them for other houses, races and ranks
  const w = await groupWorld(t), a = await w.join('Avis');
  w.server.playerStore.update(a.charId, (d) => {
    d.topicLog = Array.from({ length: HEARD }, (_, i) => ({ t: `topic ${i % 2_000}`, i: String(1_000_000 + i), a: 'Fargoth' }));
  });
  a.c.sendEvent('TopicsLearned', { topics: [], entries: [{ t: 'background', i: '77', a: 'Caius Cosades' }] });
  const log = () => w.server.playerStore.getCached(a.charId)!.topicLog!;
  await until(() => log().some((e) => e.i === '77'), 'the new answer is on record');
  assert.deepEqual([log().length, log()[0]!.i], [HEARD + 1, '1000000']);
  // The page is told the newest 2,000 at a login, and nothing leaves the record for it.
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === 'Avis'), 'they are gone');
  const b = await TestClient.connect(w.server.port);
  t.after(() => b.close());
  await b.joinExisting('Avis');
  const sync = (await b.waitEvent('JournalSync')).value as { topicLog: { i: string }[]; topicLogOlder?: number };
  const told = sync.topicLog;
  assert.deepEqual([told.length, told.at(-1)!.i, log().length], [2_000, '77', HEARD + 1]);
  // The second half: a page that can asks for the older ones, and gets them in parts, the oldest first, once.
  assert.equal(sync.topicLogOlder, HEARD + 1 - 2_000);
  type Part = { list?: Record<string, { i: string }>; last?: boolean };
  b.inbox.events.length = 0;
  b.sendEvent('TopicLogGet', {});
  b.sendEvent('TopicLogGet', {});
  await b.waitUntil(() => b.inbox.events.some((e) => e.name === 'TopicLog' && (e.value as Part).last === true), 'the last part');
  const parts = b.inbox.events.filter((e) => e.name === 'TopicLog').map((e) => Object.values((e.value as Part).list ?? {}).map((x) => x.i));
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 400), `${parts.length} parts`);
  const wrong = [...parts.flat(), ...told.map((x) => x.i)].findIndex((i, n) => i !== (n === HEARD ? '77' : String(1_000_000 + n)));
  assert.deepEqual([parts.flat().length, wrong], [HEARD + 1 - 2_000, -1], 'all of them, in order');
});
