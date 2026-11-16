// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-99: the faction titles behind nameplates.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Titles, topFaction } from '../src/core/titles';
import type { Player, Roster } from '../src/core/players';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config';

test('topFaction: highest rank wins, expelled and non-members are ignored, ties are stable', () => {
  assert.equal(topFaction(undefined), undefined);
  assert.deepEqual(topFaction({ a: { rank: 3 }, b: { rank: 7 }, c: { rank: 9, expelled: true }, d: { rank: 0 } }), { faction: 'b', rank: 7 });
  assert.deepEqual(topFaction({ z: { rank: 4 }, m: { rank: 4 } }), { faction: 'm', rank: 4 });
});

test('Titles.tick: everyone gets the set once, again only when it changes; a joiner is caught up', () => {
  const sent = new Map<number, unknown[]>();
  const mk = (id: number): Player => ({ id, name: `p${id}`, inWorld: true, peer: {
    sendEvent: (n: string, b: unknown) => { if (n === 'PlayerTitles') (sent.get(id) ?? sent.set(id, []).get(id)!).push(b); } } } as unknown as Player);
  const list = [mk(1), mk(2)];
  const docs: Record<number, Record<string, { rank: number }>> = { 1: { fighters_guild: { rank: 5 } }, 2: {} };
  const roster = { inWorld: () => list } as unknown as Roster;
  const t = new Titles({ roster, factionsOf: (p) => docs[p.id] });
  t.tick(); t.tick();
  assert.equal(sent.get(1)!.length, 1, 'unchanged set is not re-sent');
  assert.deepEqual((sent.get(2)![0] as { titles: unknown }).titles, [{ id: 1, faction: 'fighters_guild', rank: 5 }]);
  docs[2] = { mages_guild: { rank: 2 } };
  t.tick();
  assert.equal(sent.get(1)!.length, 2);
  list.push(mk(3)); docs[3] = {};
  t.tick();
  assert.equal(sent.get(3)!.length, 1, 'the joiner gets the current set');
  assert.equal(sent.get(1)!.length, 2, 'the others are not re-sent');
});

// OT3-504 (presence #4): level and friend cue, per recipient.
function rig(opts: { plateLevel?: 'party' | 'friends' | 'all'; friendCue?: boolean }) {
  const last = new Map<number, Array<{ id: number; faction?: string; level?: number; friend?: true }>>();
  const count = new Map<number, number>();
  const mk = (id: number, acct: string): Player => ({ id, name: acct, accountKey: acct, inWorld: true, peer: {
    sendEvent: (n: string, b: { titles: never }) => { if (n === 'PlayerTitles') { last.set(id, b.titles); count.set(id, (count.get(id) ?? 0) + 1); } } } } as unknown as Player);
  // 1 ann + 2 bob in a party; 3 cid is ann's friend; 4 dee a stranger.
  const list = [mk(1, 'ann'), mk(2, 'bob'), mk(3, 'cid'), mk(4, 'dee')];
  const levels: Record<number, number> = { 1: 5, 2: 12, 3: 30, 4: 2 };
  const party = new Set(['ann', 'bob']);
  const friends: Record<string, string[]> = { ann: ['cid'], cid: ['ann'] };
  const t = new Titles({
    roster: { inWorld: () => list } as unknown as Roster,
    factionsOf: (p) => (p.id === 4 ? { fighters_guild: { rank: 3 } } : undefined),
    levelOf: (p) => levels[p.id], ...opts,
    partyOf: (a) => (party.has(a) ? party : undefined),
    friendsOf: (a) => new Set(friends[a] ?? []),
  });
  const row = (to: number, about: number) => last.get(to)?.find((r) => r.id === about);
  return { t, row, levels, count, last };
}

test('OT3-504: default plateLevel "party": levels only to party members; friend cue to the friend only', () => {
  const { t, row } = rig({});
  t.tick();
  assert.equal(row(1, 2)?.level, 12, 'ann sees her party member bob\'s level');
  assert.equal(row(2, 1)?.level, 5);
  assert.equal(row(1, 3)?.level, undefined, 'a friend outside the party: no level under "party"');
  assert.equal(row(1, 3)?.friend, true, 'ann sees cid as a friend');
  assert.equal(row(3, 1)?.friend, true, '...and cid sees ann as one');
  assert.equal(row(2, 3), undefined, 'bob learns nothing about cid');
  assert.equal(row(4, 1), undefined, 'a stranger learns nothing about ann');
  assert.equal(row(4, 2), undefined);
  assert.equal(row(1, 4)?.faction, 'fighters_guild', 'titles still go to everyone');
  assert.equal(row(1, 4)?.level, undefined);
  assert.equal(row(1, 1), undefined, 'no row about yourself beyond titles');
});

test('OT3-504: plateLevel "friends" adds friends; "all" shows everyone; friendCue=false drops the cue', () => {
  const f = rig({ plateLevel: 'friends' });
  f.t.tick();
  assert.equal(f.row(1, 3)?.level, 30);
  assert.equal(f.row(1, 2)?.level, 12);
  assert.equal(f.row(1, 4)?.level, undefined);
  assert.equal(f.row(4, 1), undefined);
  const a = rig({ plateLevel: 'all', friendCue: false });
  a.t.tick();
  assert.equal(a.row(4, 1)?.level, 5);
  assert.equal(a.row(4, 3)?.level, 30);
  assert.equal(a.row(1, 3)?.friend, undefined);
});

test('OT3-504: re-sent to a recipient only when what IT sees changed', () => {
  const { t, levels, count, row } = rig({});
  t.tick(); t.tick();
  assert.deepEqual([1, 2, 3, 4].map((i) => count.get(i)), [1, 1, 1, 1]);
  levels[2] = 13; // bob levels up: only ann (his party) sees it
  t.tick();
  assert.deepEqual([1, 2, 3, 4].map((i) => count.get(i)), [2, 1, 1, 1]);
  assert.equal(row(1, 2)?.level, 13);
});

test('OT3-504: [presence] plateLevel defaults to "party", friendCue to on; a bad plateLevel refuses to boot', () => {
  const cfg = (text: string) => { const d = tmpDir('omw-plate-'); writeFileSync(join(d, 'config.toml'), text); return loadConfig(d); };
  const def = cfg('');
  assert.equal(def.presence?.plateLevel, 'party');
  assert.equal(def.presence?.friendCue, true);
  const all = cfg('[presence]\nplateLevel = "all"\nfriendCue = false\n');
  assert.equal(all.presence?.plateLevel, 'all');
  assert.equal(all.presence?.friendCue, false);
  assert.throws(() => cfg('[presence]\nplateLevel = "everyone"\n'), /plateLevel/);
});
