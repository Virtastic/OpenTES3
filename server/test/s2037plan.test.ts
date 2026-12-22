// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2375: s2037 cuts a vampire's change in two on the wire (finding 1261) and strikes a clan's cattle (finding 1262). Without a
// browser, this pins the cut (which frame is the last to pass), what a record may lack, and what it takes from Morrowind.esm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { code, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { mayFeed } from '../src/core/cattle';
import { VAMPIRE_CLANS, VAMPIRE_COMMON, VAMPIRE_POINTS } from '../src/core/stuckrepair';
import type { PlayerDoc } from '../src/persist/playerstore';

const FILE = scenarioFile('s2037');
const gone = skipWithout(FILE), skip = retailSkip(FILE);
type P = { x: number; y: number; z: number };
type Points = Record<'attributes' | 'skills', Record<string, number>>;
type Doc = { spells: string[]; stats: Points };
type Win = { WebSocket: { prototype: { send(d: unknown): unknown } }; __s2037?: { told: string[]; early: string[]; held: string[]; on: boolean }; localStorage?: unknown };
type M = { managedPeer: boolean; serverRules: string; CLAIMS: Record<string, string>; ABILITIES: string[]; POINTS: Points; TURN: string; FIRST: string[]; REST: string[];
  CATTLE: string[]; PLACES: P[]; LIST: string; LAIR: string; VIA: string; HEAD_AT: P; QUEST: string; NOT_YET: number; MAY: number; BLOW: number; STROLL: number; STILL: number; RAN: number; AWAY: number;
  installCut(w: Win, first: string[], rest: string[]): number; unacknowledged(w: unknown): string[]; lacks(d: Doc, want: Record<string, number>): string };
const load = async () => await scenarioExports(FILE!) as unknown as M;
type Rec = { type: string; subs: [string, Buffer][] };
const reader = async () => await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<Rec>; zstr: (b?: Buffer) => string; sub: (r: Rec, n: string) => Buffer | undefined };

test('s2037: on the managed peer with the live script classes, a JOURNEY.md row, its two findings', { skip: gone }, async () => {
  const m = await load();
  assert.equal(m.managedPeer, true);
  srcMatch(m.serverRules, /scriptClasses = true/);
  srcMatch(journeyText(), journeyRow('s2037'), 'JOURNEY.md has the row');
  assert.deepEqual(Object.keys(m.CLAIMS), ['1261', '1262']);
});

/** An event frame as NetManager::sendEvent writes it. */
const frame = (name: string, body: string) => {
  const b = Buffer.alloc(7 + name.length + body.length);
  b.writeUInt16LE(2, 0); b.writeUInt32LE(9, 2); b[6] = name.length;
  b.write(name + body, 7, 'latin1');
  return new Uint8Array(b);
};
test('s2037: the cut lets both globals through and nothing after them, whichever comes first', { skip: gone }, async () => {
  const m = await load();
  for (const order of [m.FIRST, [...m.FIRST].reverse()]) {
    const sent: unknown[] = [], w: Win = { WebSocket: { prototype: { send: (d) => { sent.push(d); } } } };
    m.installCut(w, m.FIRST, m.REST);
    const send = (d: unknown) => { w.WebSocket.prototype.send(d); };
    send('{"t":"Ping"}');
    send(frame('PlayerMove', 'x'));
    send(frame('GlobalVarUpdate', 'name gamehour'));
    for (const g of order) send(frame('GlobalVarUpdate', `..name..${g}..`));
    assert.equal(sent.length, 5, 'both globals went out');
    for (const n of ['PlayerSpellbook', 'PlayerSkills', 'PlayerMove']) send(frame(n, 'x'));
    send('{"t":"Ping"}');
    assert.equal(sent.length, 5, 'and nothing else');
    assert.deepEqual([w.__s2037!.on, w.__s2037!.early, w.__s2037!.held], [true, [], ['PlayerSpellbook', 'PlayerSkills', 'PlayerMove', '']]);
  }
  const w: Win = { WebSocket: { prototype: { send: () => {} } } };
  m.installCut(w, m.FIRST, m.REST);
  w.WebSocket.prototype.send(frame('PlayerSpellbook', 'x'));
  assert.deepEqual(w.__s2037!.early, ['PlayerSpellbook'], 'spells ahead of the globals are seen: no cut then');
});

test('s2037: what the page still holds is read from the outbox\'s own store', { skip: gone }, async () => {
  const m = await load();
  const store: Record<string, string> = { other: 'x', 'omwmp:outbox:c1': JSON.stringify({ v: 1, char: 'c1', entries: [{ seq: 4, name: 'GlobalVarUpdate', body: { name: 'VampClan', value: 1 } }, { seq: 5, name: 'PlayerSpellbook', body: { add: ['x'], remove: [] } }] }) };
  const keys = Object.keys(store);
  assert.deepEqual(m.unacknowledged({ localStorage: { length: keys.length, key: (i: number) => keys[i], getItem: (k: string) => store[k] } }), ['GlobalVarUpdate:vampclan', 'PlayerSpellbook']);
});

test('s2037: a vampire in name only, one with a power missing and one with the points twice are all told apart from a whole one', { skip: gone }, async () => {
  const m = await load();
  const ids = [...Object.entries(m.POINTS.attributes), ...Object.entries(m.POINTS.skills)];
  const doc = (times: number, spells: string[]): Doc => ({ spells, stats: { attributes: Object.fromEntries(Object.entries(m.POINTS.attributes).map(([k, n]) => [k, 40 + times * n])), skills: Object.fromEntries(Object.entries(m.POINTS.skills).map(([k, n]) => [k, 40 + times * n])) } });
  const want = Object.fromEntries(ids.map(([k, n]) => [k, 40 + n]));
  assert.equal(m.lacks(doc(1, ['fireball', ...m.ABILITIES]), want), '');
  for (const [why, d] of [['old build', doc(0, ['fireball'])], ['no points', doc(0, m.ABILITIES)], ['twice', doc(2, m.ABILITIES)], ['a power twice', doc(1, [...m.ABILITIES, m.ABILITIES[0]!])], ['one short', doc(1, m.ABILITIES.slice(1))]] as const) assert.notEqual(m.lacks(d, want), '', why);
  // The same powers and points as the server's own table for the clan.
  const gifts = [...VAMPIRE_COMMON, VAMPIRE_CLANS[1]!];
  assert.deepEqual([...m.ABILITIES].sort(), [...gifts].sort());
  const sum: Points = { attributes: {}, skills: {} };
  for (const g of gifts) for (const f of ['attributes', 'skills'] as const) for (const [k, n] of Object.entries(VAMPIRE_POINTS[g]?.[f] ?? {})) sum[f][k] = (sum[f][k] ?? 0) + n;
  assert.deepEqual(m.POINTS, sum);
});

test('s2037: the clan\'s script gives the six powers and sets the two globals the cut waits for', { skip }, async () => {
  const m = await load(), { db } = await retail();
  const s = code((db as unknown as { scripts: Map<string, string> }).scripts.get(m.TURN.toLowerCase())!);
  for (const a of m.ABILITIES) srcMatch(s, new RegExp(`AddSpell,? "${a}"`, 'i'));
  srcMatch(s, /set PCVampire to 1\s[\s\S]*set VampClan to 1\s/i);
});

test('s2037: the cattle of Ashmelech: where they stand, how far they stroll, what they do when struck', { skip }, async () => {
  const m = await load(), { db, files } = await retail();
  const at = placesOf(db, m.LIST);
  assert.equal(at.length, m.PLACES.length);
  for (const p of m.PLACES) assert.equal(at.filter((q) => q.cell === m.LAIR.toLowerCase() && Math.hypot(q.pos![0]! - p.x, q.pos![1]! - p.y, q.pos![2]! - p.z) < 5).length, 1, `one at ${p.x}, ${p.y}, ${p.z}`);
  assert.ok(placesOf(db, m.VIA).some((p) => p.cell === m.LAIR.toLowerCase()), 'the anchor');
  const { readRecords, zstr, sub } = await reader();
  const seen = new Set<string>();
  let listed: string[] = [], chance = -1;
  for (const r of readRecords(files.find((f) => /Morrowind\.esm$/i.test(f))!)) {
    const id = zstr(sub(r, 'NAME')).toLowerCase();
    if (r.type === 'LEVC' && id === m.LIST) { listed = r.subs.filter(([k]) => k === 'CNAM').map(([, v]) => zstr(v).toLowerCase()); chance = sub(r, 'NNAM')![0]!; }
    if (r.type !== 'NPC_' || !m.CATTLE.includes(id)) continue;
    seen.add(id);
    assert.equal(sub(r, 'AI_W')!.readUInt16LE(0), m.STROLL, `${id} strolls`);
    assert.equal(zstr(sub(r, 'ANAM')), 'Clan Aundae', id);
    srcMatch(zstr(sub(r, 'SCRI')), /^cattleScript$/i);
  }
  assert.deepEqual([...seen].sort(), [...m.CATTLE].sort());
  assert.deepEqual([listed.sort(), chance], [[...m.CATTLE].sort(), 0], 'the list always gives one of the six');
  assert.ok(m.STILL > 2 * m.STROLL && m.RAN > m.STILL + 100, 'a stroll is no flight, and a flight no stroll');
  for (const p of m.PLACES) for (const q of m.PLACES) if (p !== q) assert.ok(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) > m.STILL, 'a place names one of them');
  assert.ok(m.PLACES.filter((p) => m.PLACES.some((q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) > m.AWAY && Math.abs(p.z - q.z) < 200)).length >= 5, 'somewhere to walk away to');
  const s = code(scriptOn(db, m.CATTLE[0]!).text);
  srcMatch(s, /setfight 20\s+setflee 100/i, 'by itself it runs');
  srcMatch(s, new RegExp(`VampClan == 1 \\)\\s*if \\( GetJournalIndex "${m.QUEST}" == ${m.MAY} \\)\\s*if \\( OnPCHitMe == 1 \\)\\s*SetFight 0\\s+SetFlee 0\\s+StopCombat Player`, 'i'));
  assert.deepEqual([m.NOT_YET, m.MAY].map((n) => mayFeed({ globals: { PCVampire: 1, VampClan: 1 }, journal: { [m.QUEST]: n } } as unknown as PlayerDoc)), [false, true], "the server's rule says the same");
});
