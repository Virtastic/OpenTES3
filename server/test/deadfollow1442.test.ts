// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1442: "travel together" said on a dead line. The stage of that line comes back with the outbox; so must
// "they follow me now", or the NPC stands there for good, on a quest that says they are on their way.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { cpSync } from 'node:fs';
import { tmpDataDir } from './helpers';
import type { Moderation } from '../src/core/moderation';
import { page, stage, type Json } from './deadline';
import { contentRef, eventsOf, groupWorld, GROUP_CELL as CELL, settle, until, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1';
const at = { ref: contentRef(50), cellKey: CELL };
const QUEST = { [CELL]: { 'c:50:0': { id: 'lost pilgrim' } } };
const copies = (w: GroupWorld) => w.server.world.variants.inCell(CELL).filter((v) => v.refKey === X && v.state === 'live');

async function talking(t: TestContext, refs?: typeof QUEST): Promise<{ w: GroupWorld; f: Friend; token: string }> {
  const w = await groupWorld(t, { limits: { harness: false, maxConnsPerIp: 32, loginPerMinPerIp: 600 } }, refs);
  const f = await w.join('Cael');
  f.c.sendEvent('ChargenComplete', {});
  await until(() => f.me.inChargen !== true, 'made');
  f.c.close();
  await until(() => w.server.roster.inWorld().every((p) => p.name !== 'Cael'), 'the first page is gone');
  const hi: Json = await page(w, f);
  t.after(() => f.c.close());
  f.c.sendEvent('DialogueLock', { ...at, want: true, rid: 'lost pilgrim' });
  await f.c.waitEvent('DialogueLockResult', (v) => (v as { granted: boolean }).granted);
  return { w, f, token: hi['sessionToken'] as string };
}
/** The line dies; the page comes back on its token and says again what nobody heard. */
async function dropped(w: GroupWorld, f: Friend, token: string): Promise<number> {
  const was = f.id;
  f.c.ws.terminate();
  await until(() => w.server.roster.inWorld().every((p) => p.name !== 'Cael'), 'the line is dead');
  await page(w, f, token);
  return was;
}
/** Whom the simulator is told to let somebody walk after from wherever they are. */
const startsAtOnce = (w: GroupWorld): unknown[] => eventsOf(w.peer, 'ActorAI').map((e) => e['late']).filter((id) => id !== undefined);
const follows = (w: GroupWorld, f: Friend): Json[] => eventsOf(w.peer, 'ActorAI').filter((e) => e['follow'] === f.id);

test('1442: who agreed to come along on the dead line comes along', async (t) => {
  const { w, f, token } = await talking(t);
  const was = await dropped(w, f, token);
  f.c.sendEvent('ActorAI', { ...at, epoch: 0, follow: was, mine: true, oseq: 1 });
  await until(() => follows(w, f).length > 0, 'the simulator hears that the pilgrim follows');
  assert.deepEqual(startsAtOnce(w), [f.id], 'however far A has run on by now');
  const ai = eventsOf(w.peer, 'ActorAI');
  assert.ok(ai.findIndex((e) => e['late'] === f.id) < ai.findIndex((e) => e['follow'] === f.id), 'told before the order itself');
});

for (const quest of [false, true]) {
  test(`1442: nobody else was there, so nobody holds the cell when they are back (${quest ? 'a quest NPC, their own copy' : 'an ordinary one'}): the simulator hears it with the cell`, async (t) => {
    const { w, f, token } = await talking(t, quest ? QUEST : undefined);
    const was = f.id; // (a cell somebody stands in is never let go: the line dies first)
    f.c.ws.terminate();
    await until(() => w.server.roster.inWorld().every((p) => p.name !== 'Cael'), 'the line is dead');
    w.peer.sendCellChange('6,6', 6.5 * 8192, 6.5 * 8192, 0);
    await until(() => w.server.world.holderOf(CELL) === undefined, 'the simulator has let the cell go', 30_000);
    const n = w.peer.inbox.events.length;
    await page(w, f, token);
    f.c.sendEvent('ActorAI', { ...at, epoch: 0, follow: was, mine: true, oseq: 1 });
    await stage(w, f, 'heard', 10);
    w.peer.sendCellChange(CELL, 4096, 4096, 0);
    const since = (): { name: string; value: unknown }[] => w.peer.inbox.events.slice(n);
    await until(() => since().some((e) => e.name === 'ActorAuthorityGrant' && (e.value as Json)['cellKey'] === CELL), 'it has the cell again');
    if (quest) await until(() => copies(w).some((v) => v.follow === f.id), 'their pilgrim walks with them');
    else await until(() => follows(w, f).length > 0, 'the pilgrim follows');
    assert.deepEqual(startsAtOnce(w), [f.id], 'said once');
    assert.ok(since().findIndex((e) => e.name === 'ActorAI' && (e.value as Json)['late'] === f.id)
      < since().findIndex((e) => e.name === 'ActorAuthorityGrant' && (e.value as Json)['cellKey'] === CELL), 'ahead of the cell and all it brings');
  });
}

test('1442: agreed on a live line: the engine\'s own rule, near and in sight', async (t) => {
  const { w, f } = await talking(t);
  f.c.sendEvent('ActorAI', { ...at, epoch: 0, follow: f.id, mine: true, oseq: 1 });
  await until(() => follows(w, f).length > 0, 'the pilgrim follows');
  assert.deepEqual(startsAtOnce(w), []);
});

test('1442: a quest NPC: their own copy, and what the talk did to the disposition counts too', async (t) => {
  const { w, f, token } = await talking(t, QUEST);
  const was = await dropped(w, f, token);
  f.c.sendEvent('ActorDisposition', { ...at, epoch: 0, disposition: 60, mod: 10, oseq: 1 });
  f.c.sendEvent('ActorAI', { ...at, epoch: 0, follow: was, mine: true, oseq: 2 });
  await until(() => copies(w).some((v) => v.follow === f.id), 'their pilgrim walks with them');
  assert.equal(copies(w).length, 1);
  assert.deepEqual(startsAtOnce(w), [f.id]);
});

test('1442: "wait here" on the dead line is heard as well', async (t) => {
  const { w, f, token } = await talking(t);
  f.c.sendEvent('ActorAI', { ...at, epoch: 0, follow: f.id, mine: true, oseq: 1 });
  await until(() => follows(w, f).length > 0, 'the pilgrim follows');
  await dropped(w, f, token);
  const n = eventsOf(w.peer, 'ActorAI').length;
  f.c.sendEvent('ActorAI', { ...at, epoch: 0, mine: true, oseq: 2 });
  await until(() => eventsOf(w.peer, 'ActorAI').slice(n).some((e) => e['follow'] === undefined && e['hold'] === undefined), 'the pilgrim is told to stay');
});

test('1442: nobody is recruited without a talk, and nobody for somebody else', async (t) => {
  const { w, f, token } = await talking(t);
  const was = await dropped(w, f, token);
  f.c.sendEvent('ActorAI', { ref: contentRef(51), cellKey: CELL, epoch: 0, follow: was, mine: true, oseq: 1 }); // never talked to
  f.c.sendEvent('ActorAI', { ...at, epoch: 0, follow: was, oseq: 2 }); // names an id that is not theirs
  await stage(w, f, 'heard', 10);
  await settle(300);
  assert.equal(follows(w, f).length, 0);
});

const notes = (w: GroupWorld, f: Friend): Record<string, number> => 
  (w.server.admin as unknown as { ctx: { moderation: Moderation } }).ctx.moderation.anomaliesFor(f.me.accountKey);
test('1445: said again long after the line died: refused at worst, and no mark against the player', async (t) => {
  const { w, f, token } = await talking(t);
  f.c.sendEvent('JournalEntry', { questId: 'heard', index: 1, oseq: 1 });
  await until(() => w.server.playerStore.getCached(f.charId)?.journal?.['heard'] === 1, 'a stamped event');
  const was = await dropped(w, f, token);
  f.c.sendEvent('ActorAI', { ref: contentRef(51), cellKey: CELL, epoch: 0, follow: was, mine: true, oseq: 2 }); // a talk nobody remembers
  await stage(w, f, 'heard', 10);
  await settle(300);
  assert.equal(follows(w, f).length, 0);
  assert.equal(notes(w, f)['follow_claim'], undefined);
  f.me.replaysUntil = Date.now() - 1; // and later it is one again
  f.c.sendEvent('ActorAI', { ref: contentRef(51), cellKey: CELL, epoch: 0, follow: f.id });
  await until(() => notes(w, f)['follow_claim'] === 1, 'noted');
});

for (const quest of [false, true]) {
  test(`1446: the page closed on the dead line: the next one says it by the NPC's place in the files (${quest ? 'a quest NPC, their own copy' : 'an ordinary one'})`, async (t) => {
    const { w, f } = await talking(t, quest ? QUEST : undefined);
    const was = f.id;
    f.c.ws.terminate();
    await until(() => w.server.roster.inWorld().every((p) => p.name !== 'Cael'), 'the line is dead');
    await page(w, f); // a new page: signed in anew
    f.c.sendEvent('ActorAI', { key: X, cellKey: CELL, epoch: 0, follow: was, mine: true, oseq: 1 });
    if (quest) await until(() => copies(w).some((v) => v.follow === f.id), 'their pilgrim walks with them');
    else {
      await until(() => follows(w, f).length > 0, 'the simulator hears that the pilgrim follows');
      await until(() => eventsOf(f.c, 'ActorAI').some((e) => e['follow'] === f.id), 'and so does the new page, whose copy of them stands still');
    }
  });
}

test('1446: by that name nobody is recruited without a talk, later in a session, or by another\'s claim', async (t) => {
  const { w, f, token } = await talking(t);
  await dropped(w, f, token);
  f.c.sendEvent('ActorAI', { key: 'c:51:1', cellKey: CELL, epoch: 0, follow: f.id, mine: true });
  f.c.sendEvent('ActorAI', { key: X, cellKey: CELL, epoch: 0, follow: f.id });
  f.me.joinedWorldAt = Date.now() - 61_000;
  f.c.sendEvent('ActorAI', { key: X, cellKey: CELL, epoch: 0, follow: f.id, mine: true });
  await stage(w, f, 'heard', 10);
  await settle(300);
  assert.equal(follows(w, f).length, 0);
});

// Finding 2530: the server was killed (it wrote no list of the talks it cut). The next one knows the talk from the character's record.
test('2530: agreed as the server was killed: the next one takes it, for whom they were talking to only', async (t) => {
  const { w, f } = await talking(t);
  const was = f.id, dir = tmpDataDir();
  await settle(2000); // the record is written 1.5 s after a change
  cpSync(w.dataDir, dir, { recursive: true });
  f.c.close();
  const w2 = await groupWorld(t, { limits: { harness: false, maxConnsPerIp: 32, loginPerMinPerIp: 600 } }, undefined, {}, dir);
  await page(w2, f);
  t.after(() => f.c.close());
  f.c.sendEvent('ActorAI', { ref: contentRef(51), cellKey: CELL, epoch: 0, follow: was, mine: true, oseq: 1 });
  f.c.sendEvent('ActorAI', { ...at, epoch: 0, follow: was, mine: true, oseq: 2 });
  await until(() => follows(w2, f).length > 0, 'the simulator hears that the pilgrim follows');
  assert.equal(follows(w2, f).length, 1, 'nobody else');
  assert.deepEqual(startsAtOnce(w2), [f.id]);
});
