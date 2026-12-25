// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 1035 and 1036: 200 players on quests at once. 1035: at every talk begun or ended the server asked, for each
// conversation in the world, everybody near it whether they can see that NPC, though no quest had touched it. 1036: every
// 1.5 s all characters who had moved on were written in one go, and nobody moved meanwhile.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Ghosts, type GhostDeps } from '../src/phase/ghosts';
import { PhaseStreamState } from '../src/phase/stream';
import { WorldState } from '../src/core/worldstate';
import { PlayerStore } from '../src/persist/playerstore';
import type { Player } from '../src/core/players';
import { tmpDataDir } from './helpers';

const crowd = Array.from({ length: 200 }, (_, i) => ({ id: i + 2, inWorld: true, cellKey: '0,0', peer: { sent: [] as string[], sendEvent(n: string) { this.sent.push(n); } } }));
function rig(tagged: Set<string>, forAll: boolean) {
  let asked = 0;
  const deps: GhostDeps = {
    get: (id) => crowd[id - 2] as unknown as Player, near: (_c, fn) => { for (const p of crowd) fn(p as unknown as Player); },
    present: (v, _c, ref) => { asked++; return !tagged.has(ref) || v.id % 2 === 0; },
    ...(forAll ? { forAll: (_c: string, ref: string) => !tagged.has(ref) } : {}),
    setIdOf: (_c, ref) => (tagged.has(ref) ? 9 : undefined), refBody: () => ({ ref: 1 }), now: () => 1000, setTimer: () => 0, clearTimer: () => {},
  };
  return { ghosts: new Ghosts(deps), asked: () => asked };
}

test('1035: 200 conversations with people no quest has touched ask nobody; one somebody cannot see asks those near it', () => {
  const run = (forAll: boolean): { asked: number; sent: string } => {
    for (const p of crowd) p.peer.sent = [];
    const r = rig(new Set(['c:7:1']), forAll);
    for (const p of crowd) r.ghosts.engage(p.id, 'talk', '0,0', `c:${100 + (p.id % 30)}:1`, { actor: true });
    const plain = r.asked();
    r.ghosts.engage(2, 'talk', '0,0', 'c:7:1', { actor: true });
    if (forAll) assert.deepEqual([plain, r.asked()], [0, 199]);
    return { asked: r.asked(), sent: JSON.stringify(crowd.map((p) => p.peer.sent)) };
  };
  const now = run(true), before = run(false);
  assert.ok(before.asked > 1_000_000, `the old way: ${before.asked} questions`);
  assert.equal(now.sent, before.sent, 'every player is told the same');
  assert.match(now.sent, /PlayerGhost/);
});

test('1035: an untagged ref is there for all without working out which world the viewer is in, a tagged one as before', () => {
  const stream = new PhaseStreamState();
  let keys = 0;
  const self = { waitsForPlace: () => false, phaseStream: { judgeCell: (c: string) => c, phased: () => true, tagged: (_c: string, r: string) => r === 'c:7:1',
    answersFor: () => true, present: (_c: string, r: string, k: string) => r !== 'c:7:1' || k === 'mine' }, privateSpawns: new Map(), viewerPhaseKey: (p: { k: string }) => { keys++; return p.k; } };
  const seen = (k: string, ref: string): boolean => WorldState.prototype.refPresentFor.call(self as never, { k } as never, '0,0', ref);
  assert.deepEqual([seen('mine', 'c:1:1'), seen('other', 'c:1:1'), keys], [true, true, 0]);
  assert.deepEqual([seen('mine', 'c:7:1'), seen('other', 'c:7:1'), keys], [true, false, 2]);
  assert.equal(stream.tagged('0,0', 'c:1:1'), false, 'a cell without phases tags nothing');
});

test('1036: 200 characters who moved on are written in parts, with a turn for everybody else between, and all are written', async () => {
  const dir = tmpDataDir();
  const store = new PlayerStore(dir, 'default');
  const s = store as unknown as { applyStaged(l: { key: string }[]): boolean; soonMs: number };
  const parts: { n: number; turn: number }[] = [];
  let turn = 0, stop = false;
  const spin = (): void => { turn++; if (!stop) setImmediate(spin); };
  const real = s.applyStaged.bind(store);
  s.applyStaged = (l) => { parts.push({ n: l.length, turn }); return real(l); };
  s.soonMs = 10;
  const ids = Array.from({ length: 200 }, (_, i) => `c${i.toString(16).padStart(24, '0')}`);
  for (const id of ids) store.update(id, (d) => (d.stats = { level: 3 }), 'soon');
  spin();
  while (parts.reduce((a, p) => a + p.n, 0) < 200) await new Promise((r) => setTimeout(r, 5));
  stop = true;
  assert.ok(parts.every((p) => p.n <= 16), `written at once: ${Math.max(...parts.map((p) => p.n))}`);
  assert.equal(new Set(parts.map((p) => p.turn)).size, parts.length, 'the server had a turn between any two parts');
  await store.close();
  const back = new PlayerStore(dir, 'default');
  for (const id of ids) assert.equal((await back.get(id))?.stats?.level, 3, id);
  await back.close();
});
