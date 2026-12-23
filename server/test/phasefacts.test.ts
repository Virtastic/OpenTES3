// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-263: per-character world facts -> a stable per-cell phase key -> the peer's active
// overlays. No facts anywhere: every hook answers undefined and the peer body is today's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { srcMatch } from './srcassert';
import {
  PhaseIndex, phaseKeyOf, overlayOf, setFact, clearFact, canonical,
  MAX_FACTS_PER_CELL, MAX_FACT_CELLS, type CellFacts, type Fact, type PhaseMember,
} from '../src/phase/facts';
import { PlayerStore } from '../src/persist/playerstore';
import { ContentTable } from '../src/core/content-table';
import { startServer } from '../src/server';
import { cellsVisible } from '../src/core/movement';
import { TestClient, tmpDataDir } from './helpers';
import { MW, ROOT } from './esmfacts';

const PEER_PASS = 'peer-secret-1';
const moved: Fact = { t: 'moved', cell: '1,2', pos: [1, 2, 3], rot: [0, 0, 1.5] };

test('equal facts share a key; the key is order-independent', () => {
  const a: CellFacts = { 'c:1:0': { t: 'dead' }, 'c:2:0': { t: 'enabled' }, 'c:3:0': moved };
  const b: CellFacts = { 'c:3:0': { rot: [0, 0, 1.5], pos: [1, 2, 3], cell: '1,2', t: 'moved' } as Fact, 'c:2:0': { t: 'enabled' }, 'c:1:0': { t: 'dead' } };
  assert.equal(phaseKeyOf(a), phaseKeyOf(b));
  assert.equal(canonical(a), canonical(b));
  srcMatch(phaseKeyOf(a)!, /^f[0-9a-f]{16}$/);
  assert.notEqual(phaseKeyOf(a), phaseKeyOf({ ...a, 'c:1:0': { t: 'disabled' } }));
  assert.notEqual(phaseKeyOf({ 'c:9:0': { t: 'lock', level: 0 } }), phaseKeyOf({ 'c:9:0': { t: 'lock', level: 50 } }));
});

test('no facts = the base phase', () => {
  assert.equal(phaseKeyOf(undefined), undefined);
  assert.equal(phaseKeyOf({}), undefined);
  assert.deepEqual(overlayOf(undefined), {});
});

test('overlay projects dead/disabled -> disabled, enabled -> enabled; the rest only keys', () => {
  assert.deepEqual(overlayOf({
    'c:2:0': { t: 'disabled' }, 'c:1:0': { t: 'dead' }, 'c:3:0': { t: 'enabled' }, 'c:4:0': moved,
    'c:5:0': { t: 'invDelta', items: { gold_001: 5 } }, 'c:6:0': { t: 'lock', level: 10 },
  }), { enabled: ['c:3:0'], disabled: ['c:1:0', 'c:2:0'] });
});

function memStore(): { update: PlayerStore['update']; getCached: PlayerStore['getCached']; docs: Map<string, import('../src/persist/playerstore').PlayerDoc>; flushes: string[] } {
  const docs = new Map();
  const flushes: string[] = [];
  return {
    docs, flushes,
    update: (key, fn, flush = 'sweep') => { let d = docs.get(key); if (!d) { d = {}; docs.set(key, d); } fn(d); flushes.push(flush); },
    getCached: (key) => docs.get(key),
  };
}

test('fact writes flush soon (like other progress), validate, and enforce caps', () => {
  const s = memStore();
  assert.equal(setFact(s, 'c1', 'X', 'c:1:0', { t: 'dead' }), true);
  assert.deepEqual(s.flushes, ['soon']);
  assert.equal(setFact(s, 'c1', 'X', 'c:1:0', { t: 'bogus' } as unknown as Fact), false);
  assert.equal(setFact(s, 'c1', 'X', 'c:1:0', { t: 'moved', cell: 'x', pos: [1, 2], rot: [0, 0, 0] } as unknown as Fact), false);
  for (let i = 2; i <= MAX_FACTS_PER_CELL; i++) assert.equal(setFact(s, 'c1', 'X', `c:${i}:0`, { t: 'disabled' }), true);
  assert.equal(setFact(s, 'c1', 'X', 'c:overflow:0', { t: 'disabled' }), false, 'facts per cell capped');
  assert.equal(setFact(s, 'c1', 'X', 'c:1:0', { t: 'enabled' }), true, 'replacing an existing fact is not growth');
  for (let i = 1; i < MAX_FACT_CELLS; i++) assert.equal(setFact(s, 'c1', `cell${i}`, 'c:1:0', { t: 'dead' }), true);
  assert.equal(setFact(s, 'c1', 'one-too-many', 'c:1:0', { t: 'dead' }), false, 'cells per character capped');
  assert.equal(Object.keys(s.docs.get('c1')!.facts!).length, MAX_FACT_CELLS);
  // Clearing the last fact prunes back to "never had facts".
  const t = memStore();
  setFact(t, 'c2', 'X', 'c:1:0', { t: 'dead' });
  assert.equal(clearFact(t, 'c2', 'X', 'c:1:0'), true);
  assert.equal(clearFact(t, 'c2', 'X', 'c:1:0'), false);
  assert.deepEqual(t.docs.get('c2'), {});
});

// OT3-1063 finding 1456: past 512 cells every further quest change in a new cell was refused, for good and without a word.
// Any townsperson dies per character (OT3-270), so each cell one of them stands in can hold a fact.
test('finding 1456: one character may keep facts in every cell of the retail game that can hold one', { skip: !MW && 'no retail data' }, async () => {
  const { loadDialogue } = await import(pathToFileURL(join(ROOT, 'server', 'tools', 'dialogue-filter.mjs')).href) as
    { loadDialogue: (f: string[]) => { npcs: Map<string, { fight: number }>; placed: Map<string, { id: string; cell: string }> } };
  const db = loadDialogue(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x)));
  const cells = new Set<string>();
  for (const [, r] of db.placed) if ((db.npcs.get(r.id)?.fight ?? 100) < 80) cells.add(r.cell);
  assert.ok(cells.size > 800, `read ${cells.size} cells with people in them`);
  const s = memStore();
  let refused = 0;
  for (const c of cells) if (!setFact(s, 'c1', c, 'c:1:0', { t: 'dead' })) refused++;
  assert.equal(refused, 0, `${refused} of ${cells.size} cells refused`);
});

test('OT3-445: a cell with many phase refs gets a larger fact cap, never a smaller one', () => {
  const s = memStore();
  const cap = MAX_FACTS_PER_CELL + 180; // Raven Rock's -24,19: 180 refs some quest can change
  for (let i = 1; i <= cap; i++) assert.equal(setFact(s, 'c1', '-24,19', `c:${i}:0`, { t: 'disabled' }, cap), true);
  assert.equal(setFact(s, 'c1', '-24,19', 'c:overflow:0', { t: 'disabled' }, cap), false, 'the raised cap still holds');
  assert.equal(Object.keys(s.docs.get('c1')!.facts!['-24,19']!).length, cap);
  const t = memStore();
  for (let i = 1; i <= MAX_FACTS_PER_CELL; i++) assert.equal(setFact(t, 'c2', 'X', `c:${i}:0`, { t: 'disabled' }, 3), true, 'a lower cap is the base cap');
  assert.equal(setFact(t, 'c2', 'X', 'c:overflow:0', { t: 'disabled' }, 3), false);
  const table = ContentTable.defaults();
  table.setPhaseRefs({ '-24,19': { 'c:1:0': { id: 'a' }, 'c:2:0': { id: 'b' } } });
  assert.equal(table.phaseRefCountIn('-24,19'), 2);
  assert.equal(table.phaseRefCountIn('nowhere'), 0);
});

test('facts survive a relog and a restart (PlayerStore reload)', async () => {
  const dataDir = tmpDataDir();
  const charId = 'c00112233445566778899aabb';
  const s1 = new PlayerStore(dataDir, 'default');
  s1.update(charId, (d) => (d.stats = { level: 3 }), 'now');
  assert.equal(setFact(s1, charId, 'Raven Rock', 'c:10:0', { t: 'enabled' }), true);
  assert.equal(setFact(s1, charId, 'Raven Rock', 'c:11:0', moved), true);
  const key = phaseKeyOf(s1.getCached(charId)!.facts!['Raven Rock']);
  await s1.close();
  const s2 = new PlayerStore(dataDir, 'default');
  const back = await s2.get(charId);
  assert.deepEqual(back?.facts, { 'Raven Rock': { 'c:10:0': { t: 'enabled' as const }, 'c:11:0': moved } });
  assert.equal(phaseKeyOf(back!.facts!['Raven Rock']), key, 'same facts, same key after reload');
  await s2.close();
});

function indexOf(docs: Map<string, CellFacts | undefined>, members: PhaseMember[], cell = 'X'): PhaseIndex {
  return new PhaseIndex({
    facts: (c) => (docs.get(c) ? { [cell]: docs.get(c)! } : undefined),
    members: () => members,
    visible: cellsVisible,
  });
}

test('index: one overlay per active key; base members and system peers add none', () => {
  const facts = new Map<string, CellFacts | undefined>([
    ['a', { 'c:1:0': { t: 'enabled' } }],
    ['b', { 'c:1:0': { t: 'enabled' } }],
    ['c', { 'c:2:0': { t: 'dead' } }],
  ]);
  const members: PhaseMember[] = [
    { id: 1, charId: 'a', cellKey: 'X' }, { id: 2, charId: 'b', cellKey: 'X' },
    { id: 3, charId: 'c', cellKey: 'X' }, { id: 4, charId: 'd', cellKey: 'X' },
    { id: 5, charId: 'peer', cellKey: 'X', system: true },
  ];
  const idx = indexOf(facts, members);
  assert.equal(idx.keyOf('a', 'X'), idx.keyOf('b', 'X'));
  assert.equal(idx.keyOf('d', 'X'), undefined);
  const ov = idx.overlays('X')!;
  assert.deepEqual(Object.keys(ov).sort(), [idx.keyOf('a', 'X'), idx.keyOf('c', 'X')].sort());
  assert.deepEqual(ov[idx.keyOf('c', 'X')!], { disabled: ['c:2:0'] });
  // Nobody in or beside the cell: nothing active.
  assert.equal(idx.overlays('Elsewhere'), undefined);
  assert.equal(indexOf(new Map(), members).overlays('X'), undefined);
});

test('index: derivation runs once per (character, cell) and only again after a fact change', () => {
  const s = memStore();
  const members: PhaseMember[] = [{ id: 1, charId: 'a', cellKey: '0,0' }, { id: 2, charId: 'b', cellKey: '1,0' }];
  const idx = new PhaseIndex({ facts: (c) => s.getCached(c)?.facts, members: () => members, visible: cellsVisible });
  setFact(s, 'a', '0,0', 'c:1:0', { t: 'dead' });
  idx.overlays('0,0');
  const n = idx.recomputes;
  assert.equal(n, 1, 'b has no facts: nothing to derive (finding 767)');
  // Many "ticks" of reads (cell-state sends, cell changes by key lookups): no new derivation.
  for (let i = 0; i < 1000; i++) { idx.overlays('0,0'); idx.keyOf('a', '0,0'); idx.keyOf('b', '0,0'); }
  assert.equal(idx.recomputes, n);
  // A fact change re-derives exactly that one entry.
  const before = idx.keyOf('a', '0,0');
  const r = idx.change('a', '0,0', () => setFact(s, 'a', '0,0', 'c:2:0', { t: 'enabled' }));
  assert.equal(r.ok, true);
  assert.equal(r.before, before);
  assert.notEqual(r.after, before);
  assert.equal(idx.recomputes, n + 1);
  // A refused write changes nothing and derives nothing.
  const bad = idx.change('a', '0,0', () => false);
  assert.equal(bad.before, bad.after);
  assert.equal(idx.recomputes, n + 1);
  // Clearing every fact returns the character to base.
  idx.change('a', '0,0', () => clearFact(s, 'a', '0,0', 'c:1:0'));
  const last = idx.change('a', '0,0', () => clearFact(s, 'a', '0,0', 'c:2:0'));
  assert.equal(last.after, undefined);
  assert.equal(idx.overlays('0,0'), undefined);
});

async function peerCellBody(peer: TestClient, cellKey: string): Promise<Record<string, unknown>> {
  peer.inbox.events.length = 0;
  peer.sendEvent('ResyncRequest', { cellKey });
  const e = await peer.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === cellKey);
  return e.value as Record<string, unknown>;
}

test('wired: no facts = byte-identical peer body; a fact tags the cell, the avatar and the cell change', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } },
  });
  t.after(() => server.close());
  assert.equal(typeof server.world.phaseOverlays, 'function', 'hook wired in production');
  assert.equal(typeof server.world.playerPhaseKey, 'function', 'hook wired in production');
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const player = await TestClient.connect(server.port);
  t.after(() => player.close());
  await player.joinAsNew('Factful');
  player.sendCellChange('Raven Rock', 0, 0, 0);
  await player.waitUntil(() => server.roster.inWorld().some((p) => p.name === 'Factful' && p.cellKey === 'Raven Rock'), 'arrived');
  const me = server.roster.inWorld().find((p) => p.name === 'Factful')!;

  // No facts: the wired hooks change nothing on the wire.
  const wired = JSON.stringify(await peerCellBody(peer, 'Raven Rock'));
  const hooks = { o: server.world.phaseOverlays, k: server.world.playerPhaseKey };
  server.world.phaseOverlays = undefined;
  const unwired = JSON.stringify(await peerCellBody(peer, 'Raven Rock'));
  server.world.phaseOverlays = hooks.o;
  assert.equal(wired, unwired);
  assert.equal(server.world.playerPhaseKey!(me.charId, 'Raven Rock'), undefined);

  // A fact while the peer holds the cell: the avatar is retagged and the cell state re-sent.
  server.world.peerHolds = (ck) => ck === 'Raven Rock';
  peer.inbox.events.length = 0;
  assert.equal(server.phaseFacts.set(me.charId, 'Raven Rock', 'c:10:0', { t: 'enabled' }), true);
  const key = server.world.playerPhaseKey!(me.charId, 'Raven Rock')!;
  srcMatch(key, /^f[0-9a-f]{16}$/);
  const tag = await peer.waitEvent('AvatarPhase');
  assert.deepEqual(tag.value, { id: me.id, phase: key });
  const refreshed = await peer.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === 'Raven Rock');
  assert.deepEqual((refreshed.value as { phaseRefs?: unknown }).phaseRefs, { 'c:10:0': [key] });
  // ...and players never get phase tags.
  assert.equal(player.inbox.events.some((e) => e.name === 'AvatarPhase'), false);

  // Re-entering carries the key on PlayerCellChange to the peer.
  player.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('PlayerCellChange', (v) => (v as { cellKey: string }).cellKey === '0,0');
  player.sendCellChange('Raven Rock', 0, 0, 0);
  const back = await peer.waitEvent('PlayerCellChange', (v) => (v as { cellKey: string }).cellKey === 'Raven Rock');
  assert.equal((back.value as { phase?: string }).phase, key);

  // Clearing it returns to base: tag cleared, body identical to the no-facts one again.
  peer.inbox.events.length = 0;
  assert.equal(server.phaseFacts.clear(me.charId, 'Raven Rock', 'c:10:0'), true);
  const cleared = await peer.waitEvent('AvatarPhase');
  assert.deepEqual(cleared.value, { id: me.id, phase: 'base' }); // OT3-801: back to the base phase, tagged 'base'
  assert.equal(JSON.stringify(await peerCellBody(peer, 'Raven Rock')), wired);
});
