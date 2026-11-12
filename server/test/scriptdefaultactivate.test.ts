// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-290: a world script's default action belongs to the activating player. The peer reports
// it (ScriptDefaultActivate, `by`), the server relays it to that player only; the class table
// tells clients which world scripts read OnActivate (worldOnActivate).

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Quests, SCRIPT_CLASSES_PER_FRAME } from '../src/core/quests';
import { ContentTable } from '../src/core/content-table';
import type { Player, Roster } from '../src/core/players';

type Sent = { name: string; body: Record<string, unknown> };
function fake(id: number, cellKey: string, system = false): Player {
  const sent: Sent[] = [];
  return {
    id, name: `P${id}`, accountKey: `p${id}`, charId: `p${id}`, inWorld: true, cellKey, system,
    peer: { sendEvent: (name: string, body: Record<string, unknown>) => sent.push({ name, body }), sent },
  } as unknown as Player;
}
const sentOf = (p: Player, name: string) =>
  (p.peer as unknown as { sent: Sent[] }).sent.filter((e) => e.name === name).map((e) => e.body);

function harness(holders: Record<string, number>) {
  const players = new Map<number, Player>();
  const roster = { get: (id: number) => players.get(id), inWorld: () => [...players.values()] } as unknown as Roster;
  const peerP = fake(99, '0,0', true);
  players.set(99, peerP);
  const quests = new Quests({
    roster,
    holderOf: (k: string) => holders[k],
    peerFor: () => peerP,
  } as unknown as ConstructorParameters<typeof Quests>[0]);
  const add = (id: number, cellKey: string) => { const p = fake(id, cellKey); players.set(id, p); return p; };
  return { quests, peer: peerP, add };
}

const REF = { __refnum: { index: 77, contentFile: 0 } };
const body = (o: Record<string, unknown>) => new Map(Object.entries(o)) as never;

test('the peer\'s default action goes to the activating player only, without by', () => {
  const h = harness({ 'vivec, arena': 99 });
  const a = h.add(1, 'vivec, arena');
  const b = h.add(2, 'vivec, arena');
  h.quests.handleEvent(h.peer, 'ScriptDefaultActivate', body({ ref: REF, cellKey: 'vivec, arena', by: 1 }));
  assert.deepEqual(sentOf(a, 'ScriptDefaultActivate'), [{ ref: REF, cellKey: 'vivec, arena' }]);
  assert.deepEqual(sentOf(b, 'ScriptDefaultActivate'), [], 'a bystander in the same cell gets nothing');
  assert.deepEqual(sentOf(h.peer, 'ScriptDefaultActivate'), [], 'never echoed to the peer');
});

test('only a peer may report a default action: a human cannot send one for anybody', () => {
  const h = harness({ 'vivec, arena': 99 });
  const a = h.add(1, 'vivec, arena');
  const b = h.add(2, 'vivec, arena');
  h.quests.handleEvent(a, 'ScriptDefaultActivate', body({ ref: REF, cellKey: 'vivec, arena', by: 2 }));
  h.quests.handleEvent(a, 'ScriptDefaultActivate', body({ ref: REF, cellKey: 'vivec, arena', by: 1 }));
  h.quests.handleEvent(a, 'ScriptDefaultActivate', body({ ref: REF, cellKey: 'vivec, arena' }));
  assert.deepEqual(sentOf(a, 'ScriptDefaultActivate'), []);
  assert.deepEqual(sentOf(b, 'ScriptDefaultActivate'), []);
});

test('a default action with no causer, an unknown one, a peer as causer, or from afar is dropped', () => {
  const h = harness({ 'vivec, arena': 99 });
  const a = h.add(1, '-20,7');
  h.quests.handleEvent(h.peer, 'ScriptDefaultActivate', body({ ref: REF, cellKey: 'vivec, arena' }));
  h.quests.handleEvent(h.peer, 'ScriptDefaultActivate', body({ ref: REF, cellKey: 'vivec, arena', by: 42 }));
  h.quests.handleEvent(h.peer, 'ScriptDefaultActivate', body({ ref: REF, cellKey: 'vivec, arena', by: 99 }));
  h.quests.handleEvent(h.peer, 'ScriptDefaultActivate', body({ ref: REF, cellKey: 'vivec, arena', by: 1 })); // a is far away
  h.quests.handleEvent(h.peer, 'ScriptDefaultActivate', body({ cellKey: 'vivec, arena', by: 1 })); // no ref
  assert.deepEqual(sentOf(a, 'ScriptDefaultActivate'), []);
  assert.deepEqual(sentOf(h.peer, 'ScriptDefaultActivate'), []);
});

test('no peer holds the cell: the activating client is told to activate locally', () => {
  const h = harness({ '3,4': 1 });
  const a = h.add(1, '3,4');
  h.quests.handleEvent(a, 'ScriptActivate', body({ ref: REF, cellKey: '3,4' }));
  assert.deepEqual(sentOf(h.peer, 'ScriptActivate'), []);
  assert.deepEqual(sentOf(a, 'ScriptDefaultActivate'), [{ ref: REF, cellKey: '3,4' }]);
  // ...but an activation from afar is still refused outright
  h.quests.handleEvent(a, 'ScriptActivate', body({ ref: REF, cellKey: '-20,7' }));
  assert.equal(sentOf(a, 'ScriptDefaultActivate').length, 1);
});

test('the full round trip: client -> peer (by) -> server -> the same client', () => {
  const h = harness({ 'balmora, caius cosades\' house': 99 });
  const a = h.add(5, 'balmora, caius cosades\' house');
  const ck = 'balmora, caius cosades\' house';
  h.quests.handleEvent(a, 'ScriptActivate', body({ ref: REF, cellKey: ck }));
  const fwd = sentOf(h.peer, 'ScriptActivate');
  assert.deepEqual(fwd, [{ ref: REF, cellKey: ck, by: 5 }]);
  h.quests.handleEvent(h.peer, 'ScriptDefaultActivate', body(fwd[0] as Record<string, unknown>));
  assert.deepEqual(sentOf(a, 'ScriptDefaultActivate'), [{ ref: REF, cellKey: ck }]);
});

test('the loader lists the world scripts that read OnActivate; the table ships them chunk-safe', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pt-'));
  writeFileSync(join(dir, 'script-classes.json'), JSON.stringify({
    CrankScript: { run: 'world', analysis: { onActivate: true } },
    lookout: { run: 'world', analysis: { onActivate: false } },
    talker: { run: 'client', analysis: { onActivate: true } }, // client scripts are not forwarded
    main: { run: 'both' },
  }));
  const t = await ContentTable.load(mkdtempSync(join(tmpdir(), 'ct-')), dir);
  assert.deepEqual(t.scriptClasses, { world: ['crankscript', 'lookout'], client: ['talker'], both: ['main'], worldOnActivate: ['crankscript'] });

  const world = Array.from({ length: SCRIPT_CLASSES_PER_FRAME }, (_, i) => `w${i}`);
  const sent: Record<string, unknown>[] = [];
  const player = { peer: { sendEvent: (_n: string, b: Record<string, unknown>) => sent.push(b) } } as unknown as Player;
  const q = new Quests({ scriptClasses: () => ({ world, client: [], both: [], worldOnActivate: ['w1', 'w2'] }) } as unknown as ConstructorParameters<typeof Quests>[0]);
  q.sendScriptClasses(player);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent.flatMap((b) => b.worldOnActivate as string[]), ['w1', 'w2']);
  for (const b of sent) {
    const n = (['world', 'client', 'both', 'worldOnActivate'] as const).reduce((s, k) => s + ((b[k] as string[] | undefined)?.length ?? 0), 0);
    assert.ok(n <= SCRIPT_CLASSES_PER_FRAME);
  }
  // A table without the list sends no worldOnActivate key at all (older engines never saw one).
  sent.length = 0;
  new Quests({ scriptClasses: () => ({ world: ['a'], client: [], both: [] }) } as unknown as ConstructorParameters<typeof Quests>[0]).sendScriptClasses(player);
  assert.equal('worldOnActivate' in sent[0]!, false);
});
