// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-391: A STRUCTURED FUZZER OVER THE SERVER-TO-PEER PATH. The sim peer parses what the server
// relays from clients (looks, packs, hits, spawns, facts), and one peer crash stops a region. The
// peer's own C++ decoder needs a headless build to fuzz; this half runs in CI without one: it
// drives the server's client-facing handlers with mutated messages from a seed corpus
// (test/fixtures/peerfuzz-corpus.json) and checks EVERYTHING a peer stand-in receives:
//
//   - it decodes (the stand-in's LSER decoder is the server's own, so a bad frame throws here);
//   - no record id the peer would look up is malformed (core/peerguard.ts PEER_ID_RULES);
//   - numbers are finite, strings bounded, tables bounded in size and depth;
//   - the peer session is never dropped, and the server still serves a new player afterwards.
//
// Deterministic: the PRNG is seeded (PEERFUZZ_SEED, default fixed), PEERFUZZ_ITERS sets the
// message count (default 600, a few seconds). A failure prints the seed and the message that
// produced the bad peer event: add that body to the corpus once fixed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import type { JsLike } from '../src/proto/lser';
import { PeerGuard, peerIdProblems, malformedId, type PeerGuardDeps } from '../src/core/peerguard';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const SEED = Number(process.env.PEERFUZZ_SEED ?? 0x5eed391);
const ITERS = Number(process.env.PEERFUZZ_ITERS ?? 600);
const MAX_STRING = 16_384;
const MAX_TABLE = 4_096;

interface Seed { name: string; body: JsLike }
const corpus = (JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'peerfuzz-corpus.json'), 'utf8')) as { seeds: Seed[] }).seeds;

// mulberry32: small, seedable, good enough to spread mutations.
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nest(depth: number): JsLike {
  let v: JsLike = 'leaf';
  for (let i = 0; i < depth; i++) v = { n: v };
  return v;
}

// Values a hostile or broken client could put anywhere.
const NASTY: (() => JsLike)[] = [
  () => '', () => 'x'.repeat(65), () => 'x'.repeat(5000), () => 'bad\u0000id', () => 'line\nbreak',
  () => '\u{1F4A5}'.repeat(40), () => '../../etc/passwd', () => 'Generated:0x1', () => '$dynamic9',
  () => Number.NaN, () => Number.POSITIVE_INFINITY, () => -1, () => 1e308, () => 2 ** 31, () => -0, () => 0.5, () => 65_536,
  () => true, () => false, () => ({}), () => [], () => nest(14),
  () => Array.from({ length: 300 }, (_, i) => i), () => ({ __kv: [[1.5, 'a'], [-1, 'b'], [true, 'c']] }),
  () => ({ __refnum: { index: 1e9, contentFile: -5 } }), () => ['iron dagger', 7, { id: '' }],
];

type Path = (string | number)[];
function paths(v: JsLike, at: Path = [], out: Path[] = []): Path[] {
  out.push(at);
  if (v && typeof v === 'object' && !(v instanceof Map)) {
    if (Array.isArray(v)) v.forEach((x, i) => paths(x, [...at, i], out));
    else for (const [k, x] of Object.entries(v)) if (!k.startsWith('__')) paths(x as JsLike, [...at, k], out);
  }
  return out;
}

function mutate(body: JsLike, rnd: () => number): JsLike {
  const copy = structuredClone(body) as JsLike;
  let root: JsLike = copy;
  const n = 1 + Math.floor(rnd() * 3);
  for (let m = 0; m < n; m++) {
    const all = paths(root);
    const p = all[Math.floor(rnd() * all.length)]!;
    const value = NASTY[Math.floor(rnd() * NASTY.length)]!();
    if (p.length === 0) { root = rnd() < 0.8 && root && typeof root === 'object' ? root : value; continue; }
    let parent = root as Record<string | number, JsLike>;
    for (const k of p.slice(0, -1)) parent = parent[k] as Record<string | number, JsLike>;
    const key = p[p.length - 1]!;
    const op = rnd();
    if (op < 0.15 && !Array.isArray(parent)) delete parent[key];
    else if (op < 0.25 && !Array.isArray(parent)) parent[`k${Math.floor(rnd() * 1000)}`] = value;
    else parent[key] = value;
  }
  // The client encoder refuses a non-table body; so does the real client.
  return root && typeof root === 'object' ? root : { v: root };
}

/** What a peer event may never carry. Returns the first violation, or undefined. */
function violation(name: string, value: unknown): string | undefined {
  const walk = (v: unknown, depth: number, at: string): string | undefined => {
    if (typeof v === 'number') return Number.isFinite(v) ? undefined : `${at}: non-finite number ${v}`;
    if (typeof v === 'string') return v.length <= MAX_STRING ? undefined : `${at}: string of ${v.length}`;
    if (v && typeof v === 'object') {
      if (depth > 16) return `${at}: deeper than 16`;
      const entries = Array.isArray(v) ? v.map((x, i) => [String(i), x] as const) : Object.entries(v);
      if (entries.length > MAX_TABLE) return `${at}: table of ${entries.length}`;
      for (const [k, x] of entries) { const bad = walk(x, depth + 1, `${at}.${k}`); if (bad) return bad; }
    }
    return undefined;
  };
  const shape = walk(value, 0, name);
  if (shape) return shape;
  const allKnown: PeerGuardDeps = { mode: 'enforce', isKnownItem: () => true, isKnownSpell: () => true };
  const ids = peerIdProblems(name, value as JsLike, allKnown);
  return ids.length > 0 ? `${name}.${ids[0]!.field}: malformed record id ${JSON.stringify(ids[0]!.id)}` : undefined;
}

test('peer guard: malformed ids are left out, unknown ids follow the mode', () => {
  const deps = (mode: PeerGuardDeps['mode']): PeerGuardDeps => ({
    mode, isKnownItem: (id) => id !== 'invented sword', isKnownSpell: (id) => id !== 'god mode',
    knownRace: (id) => id === 'dark elf', knownClass: () => undefined,
  });
  const observe = new PeerGuard(deps('observe'));
  const enforce = new PeerGuard(deps('enforce'));
  const off = new PeerGuard(deps('off'));

  // A list entry goes alone, and a 1..n list stays a sequence.
  const state = { id: 3, spells: ['fire bite', 'bad\u0000', 'god mode', 'shield'], inventory: [{ id: 'invented sword', n: 1 }, { id: 'gold_001', n: 5 }] };
  const o = observe.filter('AvatarState', state) as Map<unknown, unknown>;
  assert.deepEqual([...(o.get('spells') as Map<number, string>).entries()], [[1, 'fire bite'], [2, 'god mode'], [3, 'shield']]);
  assert.equal((o.get('inventory') as Map<number, unknown>).size, 2, 'observe keeps an unknown item');
  const e = enforce.filter('AvatarState', state) as Map<unknown, unknown>;
  assert.deepEqual([...(e.get('spells') as Map<number, string>).values()], ['fire bite', 'shield']);
  assert.deepEqual([...(e.get('inventory') as Map<number, Map<string, unknown>>).values()].map((m) => m.get('id')), ['gold_001']);
  assert.equal(state.spells.length, 4, 'the caller\'s body is never edited');

  // Slots keep their numbers (not a sequence).
  const slots = new Map<number, string>([[16, 'iron dagger'], [9, 'x'.repeat(65)]]);
  const eq = enforce.filter('PlayerEquipment', { id: 2, slots }) as Map<string, Map<number, string>>;
  assert.deepEqual([...eq.get('slots')!.entries()], [[16, 'iron dagger']]);
  assert.equal(slots.size, 2, 'a shared Map is copied, not edited');

  // A required scalar drops the message; an optional one loses the field.
  assert.equal(observe.filter('QuestSpawn', { recordId: '', count: 1 }), undefined);
  assert.equal(enforce.filter('PlayerAppearance', { id: 2, race: 'argonian', head: 'h', class: 'warrior', name: 'A' }), undefined);
  assert.ok(observe.filter('PlayerAppearance', { id: 2, race: 'argonian', head: 'h', class: 'warrior', name: 'A' }));
  const hit = enforce.filter('CombatHit', { weaponId: 'invented sword', damage: { health: 3 } }) as Map<string, unknown>;
  assert.equal(hit.has('weaponId'), false);
  assert.ok(hit.has('damage'));
  // Off forwards everything; events with no ids pass untouched.
  assert.equal(off.filter('QuestSpawn', { recordId: '' }) !== undefined, true);
  const chat = { text: 'hi' };
  assert.equal(enforce.filter('ChatMessage', chat), chat);
  assert.equal(malformedId('Generated:0x1'), false);
});

test(`peer fuzz: ${ITERS} mutated client messages never put a bad event on the peer (seed ${SEED})`, async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 500, loginPerMinPerIp: 100_000, harness: true }, server: { password: PEER_PASS } } });
  t.after(() => server.close());

  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');

  let n = 0;
  const join = async (): Promise<TestClient> => {
    const c = await TestClient.connect(server.port);
    await c.joinAsNew(`fuzz${n++}`);
    for (const s of corpus.slice(0, 3)) c.sendEvent(s.name, s.body); // a look, a pack, an outfit
    c.sendCellChange('0,0', 0, 0, 0);
    return c;
  };
  // A viewer in the cell, so look and state relays have somewhere to go besides the peer.
  const viewer = await join();
  t.after(() => viewer.close());
  let fuzz = await join();

  const rnd = prng(SEED);
  const sent: { i: number; name: string; body: JsLike }[] = [];
  let checked = 0;
  let reconnects = 0;
  const audit = (): void => {
    for (; checked < peer.inbox.events.length; checked++) {
      const ev = peer.inbox.events[checked]!;
      const bad = violation(ev.name, ev.value);
      if (bad) {
        const recent = sent.slice(-8).map((s) => `#${s.i} ${s.name} ${JSON.stringify(s.body, (_k, v) => (typeof v === 'number' && !Number.isFinite(v) ? String(v) : v)).slice(0, 300)}`);
        assert.fail(`seed ${SEED}: the peer received ${bad}\nlast messages sent:\n${recent.join('\n')}`);
      }
    }
  };

  for (let i = 0; i < ITERS; i++) {
    if (fuzz.isClosed) { reconnects++; fuzz = await join(); }
    const seed = corpus[Math.floor(rnd() * corpus.length)]!;
    const body = rnd() < 0.1 ? seed.body : mutate(seed.body, rnd);
    sent.push({ i, name: seed.name, body });
    try { fuzz.sendEvent(seed.name, body); } catch { /* the client encoder refused it: so would the real one */ }
    if (i % 20 === 19) { await new Promise((r) => setTimeout(r, 30)); audit(); }
    // Keep the inbox from growing without bound on long runs.
    if (peer.inbox.events.length > 5000) { audit(); peer.inbox.events.splice(0, checked); checked = 0; }
  }
  await new Promise((r) => setTimeout(r, 300));
  audit();

  assert.equal(peer.isClosed, false, 'the peer session survived the run');
  const probe = await TestClient.connect(server.port);
  const { playerId } = await probe.joinAsNew('fuzzprobe');
  assert.ok(playerId > 0, 'the server still serves a new player');
  probe.close();
  fuzz.close();
  t.diagnostic(`peer events audited: ${checked}; fuzz reconnects: ${reconnects}`);
});
