// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2272: THE WITCH WHO WRITES HER STAGE ONLY IN YOUR FIRST TALK. A friend walks into the Gloomy Cave with a leader who is further on
// and speaks to her before the raven has sent them: her 40 is refused (1602), but she knew them from then on and never said it again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { eventsOf, groupWorld, until, contentRef, settle, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const WITCH = 'c:50:1', OTHER = 'c:51:1';
const REFS = { [CELL]: { 'c:50:0': { id: 'witch', stages: ['ritual:30'], ops: ['enable'] } } };
const talked = (w: GroupWorld, f: Friend): string[] => [...(w.server.playerStore.getCached(f.charId)?.talkedTo ?? [])].sort();
const stage = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.journal?.['Ritual'];
const waiting = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.unheard;
/** The page's list of people met: it names them once, and all of them again after a dropped line. */
const mark = async (f: Friend): Promise<void> => { f.c.sendEvent('PlayerTalkedTo', { list: [{ ref: contentRef(50) }, { ref: contentRef(51) }] }); await settle(200); };
const talk = async (w: GroupWorld, f: Friend, index: number, order: 'line first' | 'mark first'): Promise<void> => {
  f.c.sendEvent('DialogueLock', { ref: contentRef(50), cellKey: CELL, want: true });
  await until(() => w.server.quests.holdsDialogue(f.id), 'they talk');
  if (order === 'mark first') await mark(f);
  f.c.sendEvent('JournalEntry', { questId: 'Ritual', index });
  await settle(200);
  if (order === 'line first') await mark(f);
  f.c.sendEvent('DialogueLock', { ref: contentRef(50), cellKey: CELL, want: false });
  await until(() => !w.server.quests.holdsDialogue(f.id), 'goodbye');
  await settle(200);
};
const again = async (w: GroupWorld, f: Friend): Promise<Friend> => {
  f.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === f.name), 'gone');
  return await w.join(f.name, true);
};

/** What the page heard about her: 'new' = the talk did not count, 'met' = it did. */
const told = (f: Friend): string[] => f.c.inbox.events.filter((e) => (e.name === 'TalkNotCounted' || e.name === 'SelfTalkedTo') && JSON.stringify(e.value).includes('"index":50'))
  .map((e) => (e.name === 'TalkNotCounted' ? 'new' : 'met'));

for (const order of ['line first', 'mark first'] as const) test(`2272: a line refused as too early was no first talk (${order}), nor after a dropped line; when she can say it, it is`, async (t) => {
  const w = await groupWorld(t, {}, REFS, {}), lead = await w.join('Lead');
  let friend = await w.join('Friend');
  (w.server.quests as unknown as { ctx: { comesWith: (r: string) => unknown } }).ctx.comesWith = (r) => (r === WITCH ? { cellKey: CELL, stages: ['ritual:30'] } : undefined);
  assert.equal(w.server.phaseFacts.set(lead.charId, CELL, WITCH, { t: 'enabled' }), true);
  w.party(lead, friend);
  await until(() => w.server.partyPhase.worldOf(friend.me, CELL) === lead.charId, 'in the leader\'s world');
  await talk(w, friend, 40, order);
  assert.equal(stage(w, friend), undefined, 'nobody has sent them yet');
  assert.deepEqual(talked(w, friend), [OTHER], 'and she does not know them; everybody else they met does');
  assert.deepEqual(told(friend), ['new'], 'OT3-3428: and their own game hears it in the same session');
  await talk(w, friend, 40, order);
  assert.deepEqual([talked(w, friend), waiting(w, friend)], [[OTHER], { [WITCH]: 'ritual' }], 'however often');
  assert.deepEqual(told(friend), ['new', 'new'], 'each time');
  friend = await again(w, friend);
  await until(() => told(friend).length > 0, 'a page that lost its line hears it at the login');
  assert.deepEqual(told(friend), ['new']);
  await mark(friend);
  assert.deepEqual(talked(w, friend), [OTHER], 'the game on the page still remembers the talk');
  // The raven sends them; they come back another day.
  w.server.social.partyLeave(friend.me.accountKey);
  friend.c.sendEvent('JournalEntry', { questId: 'Ritual', index: 30 });
  await until(() => stage(w, friend) === 30, 'sent');
  assert.deepEqual(waiting(w, friend), { [WITCH]: 'ritual' }, 'the raven is not her');
  w.server.phaseFacts.set(friend.charId, CELL, WITCH, { t: 'enabled' });
  await talk(w, friend, 40, order);
  assert.equal(stage(w, friend), 40);
  assert.deepEqual([talked(w, friend), waiting(w, friend)], [[WITCH, OTHER], undefined]);
  assert.deepEqual(told(friend), ['new', 'met'], 'now it was the first talk');
  friend = await again(w, friend);
  await until(() => eventsOf(friend.c, 'SelfTalkedTo').some((e) => JSON.stringify(e).includes('"index":50')), 'she knows them from now on');
});
