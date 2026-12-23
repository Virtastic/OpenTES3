// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1442: "travel together" said on a dead line. The stage of that line comes back with the outbox; so must
// "they follow me now", or the NPC stands there for good, on a quest that says they are on their way.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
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
const follows = (w: GroupWorld, f: Friend): Json[] => eventsOf(w.peer, 'ActorAI').filter((e) => e['follow'] === f.id);

test('1442: who agreed to come along on the dead line comes along', async (t) => {
  const { w, f, token } = await talking(t);
  const was = await dropped(w, f, token);
  f.c.sendEvent('ActorAI', { ...at, epoch: 0, follow: was, mine: true, oseq: 1 });
  await until(() => follows(w, f).length > 0, 'the simulator hears that the pilgrim follows');
});

test('1442: a quest NPC: their own copy, and what the talk did to the disposition counts too', async (t) => {
  const { w, f, token } = await talking(t, QUEST);
  const was = await dropped(w, f, token);
  f.c.sendEvent('ActorDisposition', { ...at, epoch: 0, disposition: 60, mod: 10, oseq: 1 });
  f.c.sendEvent('ActorAI', { ...at, epoch: 0, follow: was, mine: true, oseq: 2 });
  await until(() => copies(w).some((v) => v.follow === f.id), 'their pilgrim walks with them');
  assert.equal(copies(w).length, 1);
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
