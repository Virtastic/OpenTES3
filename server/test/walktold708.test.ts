// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2255 (finding 708): after a login the server takes a companion's walk up again, and the page is told, so that "wait
// here" is a change on its copy which it can report. Told once, to the one whose walk it is, and told when it is over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';
import { TestClient } from './helpers';

const X = 'c:50:1', NEXT = '0,1', FAR = '6,6', SWEEP = 2600;
const REFS = { [CELL]: { 'c:50:0': { id: 'lost pilgrim' } } };
const walks = (f: Friend) => eventsOf(f.c, 'ActorWalk');
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live');

async function relog(t: { after(fn: () => unknown): void }, w: GroupWorld, f: Friend): Promise<void> {
  f.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === f.charId), `${f.name} is gone`);
  await settle(SWEEP);
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting(f.name);
  c.sendCellChange(CELL, 4096, 4096, 0);
  await until(() => w.server.roster.inWorld().some((p) => p.charId === f.charId && p.cellKey === CELL), `${f.name} is back`);
  f.c = c;
  f.me = w.server.roster.inWorld().find((p) => p.charId === f.charId)!;
  f.id = f.me.id;
  w.awake(f);
}

test('finding 708: a private copy: the page hears of the walk after a login, once, and "wait here" ends it', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(SWEEP);
  await relog(t, w, a);
  await until(() => walks(a).length > 0, 'the new page is told', 8000);
  await settle(SWEEP);
  assert.equal(walks(a).length, 1, 'once');
  const said = walks(a)[0]!;
  assert.deepEqual([said['walks'], said['cellKey'], said['vphase']], [true, CELL, undefined]);
  assert.equal(walks(b).length, 0, 'it is nobody else\'s walk');
  assert.equal(eventsOf(a.c, 'ActorAI').filter((x) => 'walks' in x).length, 0, 'an older page reads an ActorAI without a follow as "follows nobody"');
  assert.equal(live(w, CELL)[0]?.follow, a.id);
  // What the page sends when "wait here" takes the Follow off its copy.
  w.server.world.onEscortOrderEnd?.(a.me, X, true);
  await until(() => walks(a).length === 2, 'and told that it is over', 8000);
  assert.equal(walks(a)[1]!['walks'], false);
  assert.equal(live(w, CELL).filter((v) => v.follow !== undefined).length, 0);
});

test('finding 708: a walk to a place says the place, a shared follower counts too, and one out of sight is said when they meet', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis');
  const to = { x: 100, y: 200, z: 0, duration: 0 };
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X, to), 'forked');
  await until(() => walks(a).length === 1, 'the walk', 8000);
  assert.deepEqual({ ...(walks(a)[0]!['escort'] as object) }, to);
  // 60: nobody's quest NPC, so no private copy: the shared one follows (worldstate.ts followedBy).
  const shared = (w.server.world as unknown as { followedBy: Map<string, unknown> }).followedBy;
  shared.set('c:60:1', { ref: { kind: 'ref', key: 'c:60:1', index: 60, contentFile: 1 }, cellKey: FAR, follow: a.id, charId: a.charId, at: Date.now() });
  await settle(SWEEP);
  const of60 = () => walks(a).filter((b) => JSON.stringify(b).includes('"index":60'));
  assert.equal(of60().length, 0, 'it is far away');
  await w.walk(a, FAR);
  await until(() => of60().length === 1, 'there it is', 8000);
  shared.delete('c:60:1');
  await until(() => of60().length === 2, 'over', 8000);
  assert.equal(of60()[1]!['walks'], false);
});
