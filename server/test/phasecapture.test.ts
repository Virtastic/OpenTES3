// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-265 (P3): a quest effect on a phase-relevant ref becomes the CAUSER's fact; the shared
// cell doc is untouched and nobody else hears of it. Unattributed peer copies of an attributed
// effect never reach the world; a genuinely world-caused effect still does. No table = today.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PhaseCapture, type CaptureEvent } from '../src/phase/capture';
import { applyViewerFacts, validFact, type CellFacts, type Fact } from '../src/phase/facts';
import { consumeDelta, invDeltaOf } from '../src/phase/inventory';
import { metrics } from '../src/metrics';
import { startServer } from '../src/server';
import type { JsLike } from '../src/proto/lser';
import { TestClient, tmpDataDir } from './helpers';

const CELL = '0,0';
// Wire keys (Morrowind.esm = content file 1, helpers.ts MANIFEST); the scanner's table keys it 0.
const PHASED = 'c:100:1';
const SCAN_PHASED = 'c:100:0';
const PLAIN = 'c:200:1';
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });
const PEER_PASS = 'peer-secret-p3';

// ------------------------------------------------------------------ pure (PhaseCapture alone)

function rig(phased = new Set([PHASED])) {
  const facts = new Map<string, CellFacts>();
  const writes: { chars: string[]; ref: string; fact: Fact | undefined; skip?: number }[] = [];
  const fixes: { peer: number; ref: string; on: boolean }[] = [];
  let t = 1000;
  const cap = new PhaseCapture({
    isPhaseRef: (_c, r) => phased.has(r),
    facts: (ch) => facts.get(ch),
    writeFacts: (chars, _cell, ref, fact, skip) => {
      writes.push({ chars, ref, fact, ...(skip !== undefined ? { skip } : {}) });
      for (const ch of chars) {
        const f = facts.get(ch) ?? {};
        if (fact) f[ref] = fact; else delete f[ref];
        facts.set(ch, f);
      }
      return true;
    },
    correctPeer: (peer, _cell, ref, on) => fixes.push({ peer, ref, on }),
    now: () => t,
    windowMs: 3000,
  });
  const ev = (kind: CaptureEvent['kind'], o: Partial<CaptureEvent> = {}): CaptureEvent =>
    ({ kind, origin: 'effect', cellKey: CELL, refKey: PHASED, args: {}, fromId: 1, system: false, causerCharId: 'A', ...o });
  return { cap, facts, writes, fixes, ev, tick: (ms: number) => { t += ms; } };
}

// OT3-1458 (s1124 on 59a34a14): Aengoth's AddItem put the tanto in the chest (A's invDelta), then
// an Unlock of the chest replaced that fact with a lock (one fact per ref, equal rank): the take
// of the tanto was refused 'gone'. The gift now rides the lock, both ways round, and a take of it
// keeps the lock.
test('pure: a gift and a lock on one ref keep each other (OT3-1458)', () => {
  const { cap, facts, ev } = rig();
  cap.capture(ev('additem', { args: { item: 'devil_tanto_tgamg', count: 1 } }));
  cap.capture(ev('unlock', { args: { level: 0 } }));
  assert.deepEqual(facts.get('A')?.[PHASED], { t: 'lock', level: 0, items: { devil_tanto_tgamg: 1 } });
  assert.deepEqual(invDeltaOf(facts.get('A'), PHASED), { devil_tanto_tgamg: 1 }, 'the take still sees the gift');
  assert.ok(validFact(facts.get('A')?.[PHASED]));
  const taken = consumeDelta(invDeltaOf(facts.get('A'), PHASED)!, 'devil_tanto_tgamg', 1, facts.get('A')?.[PHASED]);
  assert.deepEqual(taken, { t: 'lock', level: 0 }, 'taking the gift keeps the unlock');
  const body: Record<string, unknown> = { enabled: [], disabled: [], deaths: [], moved: {}, locks: {} };
  applyViewerFacts(CELL, body, facts.get('A'));
  assert.deepEqual(body['invDeltas'], { [PHASED]: { devil_tanto_tgamg: 1 } }, 'a fresh screen is shown the gift too');
  assert.deepEqual(body['locks'], { [PHASED]: {} });
  // The other order: a lock first, then the gift.
  const r2 = rig();
  r2.cap.capture(r2.ev('lock', { args: { level: 50 } }));
  r2.cap.capture(r2.ev('additem', { args: { item: 'gold_001', count: 5 } }));
  assert.deepEqual(r2.facts.get('A')?.[PHASED], { t: 'lock', level: 50, items: { gold_001: 5 } });
  r2.cap.capture(r2.ev('removeitem', { args: { item: 'gold_001', count: 5 } }));
  assert.deepEqual(r2.facts.get('A')?.[PHASED], { t: 'lock', level: 50 });
});

test('pure: each effect kind maps to its fact', () => {
  const cases: [CaptureEvent['kind'], CaptureEvent['args'], Fact | undefined][] = [
    ['disable', {}, { t: 'disabled' }],
    ['enable', {}, { t: 'enabled' }],
    ['setdelete', { deleted: true }, { t: 'disabled' }],
    ['kill', {}, { t: 'dead', lies: {} }], // finding 1490: a script's kill leaves a body
    ['move', { x: 1, y: 2, z: 3, rotZ: 0.5, destCellKey: 'balmora, guild of mages' },
      { t: 'moved', cell: 'balmora, guild of mages', pos: [1, 2, 3], rot: [0, 0, 0.5] }],
    ['move', { x: 1, y: 2, z: 3 }, { t: 'moved', cell: CELL, pos: [1, 2, 3], rot: [0, 0, 0] }],
    ['lock', { level: 40 }, { t: 'lock', level: 40 }],
    ['lock', { level: 0 }, { t: 'lock', level: 1 }],
    ['unlock', { level: 0 }, { t: 'lock', level: 0 }],
    ['additem', { item: 'Gold_001', count: 5 }, { t: 'invDelta', items: { gold_001: 5 } }],
    ['removeitem', { item: 'key_x', count: 2 }, { t: 'invDelta', items: { key_x: -2 } }],
  ];
  for (const [kind, args, want] of cases) {
    const { cap, facts, ev } = rig();
    assert.equal(cap.capture(ev(kind, { args })), 'captured', kind);
    assert.deepEqual(facts.get('A')?.[PHASED], want, kind);
  }
  for (const kind of ['ai', 'combat'] as const) {
    const { cap, writes, ev } = rig();
    const before = metrics.phaseCaptures.get({ kind, result: 'transient' }) ?? 0;
    assert.equal(cap.capture(ev(kind, { args: {} })), 'ignored');
    assert.equal(writes.length, 0);
    assert.equal(metrics.phaseCaptures.get({ kind, result: 'transient' }), before + 1);
  }
});

test('pure: not phase-relevant -> world, nothing written', () => {
  const { cap, writes, ev } = rig();
  for (const k of ['disable', 'kill', 'lock', 'additem'] as const) assert.equal(cap.capture(ev(k, { refKey: PLAIN, args: { item: 'x', count: 1 } })), 'world');
  assert.equal(writes.length, 0);
});

test('pure: invDelta accumulates, clamps, caps, and a second reporter of the same add is one add', () => {
  const { cap, facts, ev, tick } = rig();
  cap.capture(ev('additem', { args: { item: 'gold_001', count: 5 } }));
  cap.capture(ev('additem', { args: { item: 'gold_001', count: 5 }, fromId: 99, system: true })); // the peer, by=A: same add
  assert.deepEqual(facts.get('A')?.[PHASED], { t: 'invDelta', items: { gold_001: 5 } });
  tick(10);
  cap.capture(ev('additem', { args: { item: 'gold_001', count: 5 } })); // the same reporter again: a real second add
  assert.deepEqual(facts.get('A')?.[PHASED], { t: 'invDelta', items: { gold_001: 10 } });
  cap.capture(ev('removeitem', { args: { item: 'gold_001', count: 10 } }));
  assert.equal(facts.get('A')?.[PHASED], undefined, 'back to zero: the fact is cleared');
  for (let i = 0; i < 70; i++) cap.capture(ev('additem', { args: { item: `i${i}`, count: 65535 } }));
  assert.equal(Object.keys((facts.get('A')![PHASED] as { items: object }).items).length, 64, 'capped at MAX_INV_DELTA_ITEMS');
  tick(10);
  cap.capture(ev('additem', { args: { item: 'i0', count: 65535 } }));
  assert.equal((facts.get('A')![PHASED] as { items: Record<string, number> }).items['i0'], 65535, 'clamped');
});

test('pure: visibility flips back to base clear the fact; a higher fact is not overwritten', () => {
  const { cap, facts, ev } = rig();
  cap.capture(ev('disable'));
  cap.capture(ev('enable'));
  assert.equal(facts.get('A')?.[PHASED], undefined, 'disable then enable = back to the world');
  cap.capture(ev('disable', { baseOn: false }));
  assert.equal(facts.get('A')?.[PHASED], undefined, 'equal to the shared row: no fact');
  cap.capture(ev('kill'));
  cap.capture(ev('enable'));
  cap.capture(ev('additem', { args: { item: 'x', count: 1 } }));
  cap.capture(ev('lock', { args: { level: 5 } }));
  assert.deepEqual(facts.get('A')?.[PHASED], { t: 'dead', lies: { items: { x: 1 } } }, 'dead outranks the rest; what a script puts on the body is on it (finding 1490)');
});

test('pure: double reporting -- an unattributed peer copy is dropped either side of the attributed one', () => {
  // attributed first, peer copy after
  {
    const { cap, fixes, ev, tick } = rig();
    assert.equal(cap.capture(ev('disable', { origin: 'object' })), 'captured');
    tick(500);
    let applied = 0;
    assert.equal(cap.capture(ev('disable', { origin: 'object', system: true, fromId: 99, causerCharId: undefined }), () => applied++), 'dropped');
    assert.equal(applied, 0);
    assert.deepEqual(fixes, [{ peer: 99, ref: PHASED, on: false }], 'the peer copy is put back');
  }
  // peer copy first (held), attributed after: the held one never applies
  {
    const { cap, ev, fixes } = rig();
    let applied = 0;
    assert.equal(cap.capture(ev('disable', { origin: 'object', system: true, fromId: 99, causerCharId: undefined }), () => applied++), 'held');
    assert.equal(cap.capture(ev('disable', { origin: 'object' })), 'captured');
    assert.equal(applied, 0);
    assert.equal(fixes.length, 1);
    cap.close();
  }
  // a setdelete from the client and the peer's ObjectEnabled false are the same slot
  {
    const { cap, ev } = rig();
    cap.capture(ev('setdelete', { args: { deleted: true } }));
    assert.equal(cap.capture(ev('disable', { origin: 'object', system: true, fromId: 99, causerCharId: undefined }), () => undefined), 'dropped');
  }
});

test('pure: hands and deaths stay shared unless they are the state change of a fresh capture', () => {
  const { cap, ev, tick } = rig();
  // another player's lockpick is theirs to share; the causer's own poll report of the script's unlock is not
  cap.capture(ev('unlock', { args: { level: 0 } }));
  assert.equal(cap.capture(ev('unlock', { origin: 'object', causerCharId: 'A' })), 'dropped');
  assert.equal(cap.capture(ev('unlock', { origin: 'object', causerCharId: 'B', fromId: 2 })), 'world');
  // the peer's ActorDeath of a script kill just captured
  assert.equal(cap.capture(ev('death', { origin: 'object', system: true, fromId: 99, causerCharId: undefined })), 'world', 'a combat death');
  cap.capture(ev('kill'));
  assert.equal(cap.capture(ev('death', { origin: 'object', system: true, fromId: 99, causerCharId: undefined })), 'dropped');
  tick(5000);
  assert.equal(cap.capture(ev('death', { origin: 'object', system: true, fromId: 99, causerCharId: undefined })), 'world', 'stale capture');
});

// OT3-631: the renter's lock poll can land after the window (a browser at 1-2 fps). It only
// repeats the renter's own lock fact, so it is dropped, not opened for everyone; a report that
// differs from the fact, or comes from someone without one, is still the shared path.
test('pure: a human\'s late lock report that repeats its own lock fact is never the world\'s (OT3-631)', () => {
  const { cap, facts, ev, tick } = rig();
  cap.capture(ev('unlock', { args: { level: 0 }, script: 'pub_balmora_eight' }));
  assert.deepEqual(facts.get('A')?.[PHASED], { t: 'lock', level: 0 });
  tick(10_000);
  assert.equal(cap.capture(ev('unlock', { origin: 'object', args: { level: null } })), 'dropped', 'the renter\'s late unlock poll');
  assert.equal(cap.capture(ev('lock', { origin: 'object', args: { level: 50 } })), 'world', 'a relock A\'s fact does not say');
  assert.equal(cap.capture(ev('unlock', { origin: 'object', causerCharId: 'B', fromId: 2, args: { level: null } })), 'world', 'B holds no fact');
  cap.capture(ev('lock', { args: { level: 50 }, script: 'pub_balmora_eight' }));
  tick(10_000);
  assert.equal(cap.capture(ev('lock', { origin: 'object', args: { level: 50 } })), 'dropped', 'the late relock poll');
  assert.deepEqual(facts.get('A')?.[PHASED], { t: 'lock', level: 50 });
});

test('pure: the reporting human is skipped by the delta, a peer report is not; sharers get the same write (P11)', () => {
  const { writes, ev } = rig();
  const facts = new Map<string, CellFacts>();
  const cap = new PhaseCapture({
    isPhaseRef: () => true, facts: (c) => facts.get(c), sharers: (c) => [c, 'partner'],
    writeFacts: (chars, _c, ref, fact, skip) => { writes.push({ chars, ref, fact, ...(skip !== undefined ? { skip } : {}) }); return true; },
  });
  cap.capture(ev('disable', { fromId: 7 }));
  cap.capture(ev('disable', { fromId: 99, system: true, refKey: 'c:5:0' }));
  assert.deepEqual(writes.map((w) => [w.chars, w.skip]), [[['A', 'partner'], 7], [['A', 'partner'], undefined]]);
});

// ------------------------------------------------------------------ wired (a real server)

function tables(refs: Record<string, Record<string, { id: string }>>): string {
  const dir = join(tmpDataDir(), 'phase-tables');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'phase-refs.json'), JSON.stringify(refs));
  return dir;
}

async function world(t: test.TestContext, withTable = true, sharing: Record<string, unknown> = {}) {
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = withTable ? tables({ [CELL]: { [SCAN_PHASED]: { id: 'nadene rotheran' } } }) : join(tmpDataDir(), 'none');
  const dataDir = tmpDataDir();
  const server = await startServer({
    requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, ...(Object.keys(sharing).length ? { sharing } : {}) } as never, // OT3-322 M5
  });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  server.phaseCapture.windowMs = 300;
  const join_ = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, 0, 0, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    return { c, charId: me.charId, id: me.id };
  };
  return { server, join: join_ };
}

type Body = { enabled: string[]; disabled: string[]; locks: Record<string, unknown>; moved: Record<string, unknown> };
async function cellBody(c: TestClient): Promise<Body> {
  c.inbox.events.length = 0;
  c.sendEvent('ResyncRequest', { cellKey: CELL });
  return (await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as Body;
}
async function until(cond: () => boolean, what: string, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const about = (c: TestClient, i: number) => c.inbox.events.filter((e) => /^Object(Enabled|Move|Lock)$/.test(e.name)
  && JSON.stringify((e.value as { ref?: unknown }).ref) === JSON.stringify(R(i)));

test('wired: no phase table = today: a human toggle is shared and relayed', async (t) => {
  const { server, join } = await world(t, false);
  assert.equal(server.phaseCapture.relevant(CELL, PHASED), false);
  const a = await join('Avis');
  const b = await join('Brannoc');
  b.c.inbox.events.length = 0;
  a.c.sendEvent('ObjectEnabled', { ref: R(100), cellKey: CELL, enabled: false, script: '@dialogue:nadene rotheran' });
  await b.c.waitEvent('ObjectEnabled');
  assert.ok((await cellBody(b.c)).disabled.includes(PHASED));
  assert.equal(server.world.viewerFacts?.(a.charId, CELL), undefined);
});

test('wired: A\'s dialogue disables N -> A\'s fact; base doc unchanged; B hears nothing; A gets no echo', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  server.world.reporterFrameMs = 0; // OT3-993: past the window after A's frame of the cell (the next test is inside it)
  const baseB = JSON.stringify(await cellBody(b.c));
  a.c.inbox.events.length = b.c.inbox.events.length = 0;
  a.c.sendEvent('ObjectEnabled', { ref: R(100), cellKey: CELL, enabled: false, script: '@dialogue:nadene rotheran' });
  await until(() => server.world.viewerFacts?.(a.charId, CELL)?.[PHASED] !== undefined, 'the fact');
  assert.deepEqual(server.world.viewerFacts?.(a.charId, CELL), { [PHASED]: { t: 'disabled' } });
  await settle();
  assert.deepEqual(about(b.c, 100), [], 'B is not told');
  assert.deepEqual(about(a.c, 100), [], 'A, who reported it, is not echoed');
  assert.equal(JSON.stringify(await cellBody(b.c)), baseB, 'B still sees the base cell (N there)');
  assert.ok((await cellBody(a.c)).disabled.includes(PHASED), 'A\'s own view hides N');
  // Finding 651: nor is A's toggle of a ref no quest touches the world's (no simulator holds the cell here).
  a.c.sendEvent('ObjectEnabled', { ref: R(200), cellKey: CELL, enabled: false });
  await until(() => server.world.viewerFacts?.(a.charId, CELL)?.[PLAIN]?.t === 'disabled', 'the own fact');
  assert.ok(!(await cellBody(b.c)).disabled.includes(PLAIN));
});

// OT3-993 (s492 on 01d9ab99): a whole frame of the cell the server built BEFORE A's own report
// (it runs first on the cell's lane) can reach A's engine after A's script ran: takeref:'s hop
// re-sent the cavern ("ghosts disabled"), MoonAndStar enabled them, and the frame landed 36 ms
// later. A was never echoed (OT3-265: the reporter shows it already), so A's screen kept the
// stale frame over A's own six facts. Inside the window after a frame, A now gets the delta,
// after the frame on the FIFO wire; B still hears nothing, and a move is not echoed.
test('wired: A\'s own report right after a frame of the cell is echoed to A after that frame (OT3-993)', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  await settle();
  const fact = () => server.world.viewerFacts?.(a.charId, CELL)?.[PHASED];
  // A move inside the window is not echoed: a script walking an object would be pulled back.
  a.c.inbox.events.length = b.c.inbox.events.length = 0;
  a.c.sendEvent('ResyncRequest', { cellKey: CELL });
  a.c.sendEvent('ScriptEffect', { ref: R(100), cellKey: CELL, kind: 'move', args: { x: 1, y: 2, z: 3, rotZ: 0 }, script: 'questscript' });
  await until(() => fact()?.t === 'moved', 'the move fact');
  await settle();
  assert.deepEqual(about(a.c, 100), [], 'no move back to A');
  // The hop's frame and the script's toggle, in that order, in one breath.
  a.c.inbox.events.length = 0;
  a.c.sendEvent('ResyncRequest', { cellKey: CELL });
  a.c.sendEvent('ObjectEnabled', { ref: R(100), cellKey: CELL, enabled: false, script: '@dialogue:nadene rotheran' });
  await until(() => fact()?.t === 'disabled', 'the disable fact');
  await settle();
  const names = a.c.inbox.events.map((e) => e.name);
  const frameAt = a.c.inbox.events.findIndex((e) => e.name === 'WorldCellState' && (e.value as { cellKey: string }).cellKey === CELL);
  assert.ok(frameAt >= 0, `A got its frame of the cell: ${names.join(',')}`);
  assert.ok(!((a.c.inbox.events[frameAt]!.value as Body).disabled ?? []).includes(PHASED),
    'the frame was built before the fact (N standing): the race this test is about');
  const echoes = about(a.c, 100);
  assert.deepEqual(echoes.map((e) => [e.name, (e.value as { enabled?: boolean }).enabled]), [['ObjectEnabled', false]],
    'A is told its own fact once, visibility only (the moved-to-disabled delta\'s pose is not resent)');
  assert.ok(a.c.inbox.events.indexOf(echoes[0]!) > frameAt, 'and after the stale frame, so it is the last word on N');
  assert.deepEqual(about(b.c, 100), [], 'B is not told');
});

test('wired: every ScriptEffect kind lands as the causer\'s fact and nobody else\'s', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  const fact = () => server.world.viewerFacts?.(a.charId, CELL)?.[PHASED];
  const send = (kind: string, args: Record<string, JsLike>) =>
    a.c.sendEvent('ScriptEffect', { ref: R(100), cellKey: CELL, kind, args, script: 'questscript' });
  const steps: [string, Record<string, JsLike>, Fact | undefined][] = [
    ['additem', { item: 'gold_001', count: 3 }, { t: 'invDelta', items: { gold_001: 3 } }],
    ['removeitem', { item: 'gold_001', count: 3 }, undefined],
    ['lock', { level: 50 }, { t: 'lock', level: 50 }],
    ['unlock', { level: 0 }, { t: 'lock', level: 0 }],
    ['move', { x: 10, y: 20, z: 30, rotZ: 1, destCellKey: 'balmora, guild of mages' },
      { t: 'moved', cell: 'balmora, guild of mages', pos: [10, 20, 30], rot: [0, 0, 1], under: { t: 'lock', level: 0 } }], // finding 760: it is still open
    ['setdelete', { deleted: true }, { t: 'disabled',
      under: { t: 'moved', cell: 'balmora, guild of mages', pos: [10, 20, 30], rot: [0, 0, 1], under: { t: 'lock', level: 0 } } }],
    ['kill', {}, { t: 'dead' }],
  ];
  for (const [kind, args, want] of steps) {
    send(kind, args);
    await until(() => JSON.stringify(fact()) === JSON.stringify(want), kind);
  }
  send('ai', { package: 'travel', x: 1, y: 2, z: 3 });
  send('combat', { on: true });
  await settle();
  assert.deepEqual(fact(), { t: 'dead' });
  assert.equal(server.world.viewerFacts?.(b.charId, CELL), undefined);
  assert.deepEqual(about(b.c, 100), []);
  const bb = await cellBody(b.c);
  assert.ok(!bb.disabled.includes(PHASED) && !(PHASED in bb.locks) && !(PHASED in bb.moved), 'the shared doc took nothing');
});

// OT3-514: a publican's Pub_* script unlocks the rented room (`"Rent_<inn>_Door"->Unlock`) and
// locks it again when the rental ends. The engine reports it twice: the ScriptEffect, then the
// lock poll's ObjectLock (no `hand`). Without the door in the phase table the poll opened the
// shared row: one renter opened the room for everyone (the fence below). With it (the scanner
// lists a lock kept by a script that writes a per-character global), it is the renter's fact.
test('wired: a rented room door unlocked by the publican\'s script is the renter\'s alone (OT3-514)', async (t) => {
  const rentDay = async (withTable: boolean) => {
    const { server, join } = await world(t, withTable);
    const a = await join('Avis');
    const b = await join('Brannoc');
    a.c.inbox.events.length = b.c.inbox.events.length = 0;
    a.c.sendEvent('ScriptEffect', { ref: R(100), cellKey: CELL, kind: 'unlock', args: { level: 0 }, script: 'pub_balmora_eight' });
    a.c.sendEvent('ObjectLock', { ref: R(100), cellKey: CELL }); // the cell poll: unlocked, not by hand
    return { server, a, b };
  };
  {
    // OT3-576 (OT3-535 decision 2): even with no table listing the door, the renter's poll
    // report (no `hand`) is the renter's own unlock, never the shared row.
    const { a, b } = await rentDay(false);
    await settle();
    assert.ok(PHASED in (await cellBody(a.c)).locks, 'open for the renter (their own unlock)');
    assert.deepEqual(about(b.c, 100), [], 'B is told nothing without a table either');
    assert.ok(!(PHASED in (await cellBody(b.c)).locks), 'B still sees the content lock without a table either');
  }
  const { server, a, b } = await rentDay(true);
  await until(() => JSON.stringify(server.world.viewerFacts?.(a.charId, CELL)?.[PHASED]) === JSON.stringify({ t: 'lock', level: 0 }), 'the renter\'s unlock');
  await settle();
  assert.deepEqual(about(b.c, 100), [], 'B is told nothing');
  assert.ok(!(PHASED in (await cellBody(b.c)).locks), 'B still sees the content lock');
  assert.equal(server.world.viewerFacts?.(b.charId, CELL), undefined);
  // The rental ends: the script locks it again (Lock 50), poll and all.
  a.c.sendEvent('ScriptEffect', { ref: R(100), cellKey: CELL, kind: 'lock', args: { level: 50 }, script: 'pub_balmora_eight' });
  a.c.sendEvent('ObjectLock', { ref: R(100), cellKey: CELL, lockLevel: 50 });
  await until(() => JSON.stringify(server.world.viewerFacts?.(a.charId, CELL)?.[PHASED]) === JSON.stringify({ t: 'lock', level: 50 }), 'the relock');
  await settle();
  assert.deepEqual(about(b.c, 100), []);
  assert.ok(!(PHASED in (await cellBody(b.c)).locks), 'the shared row never moved');
});

test('wired: double reporting either order leaves the world untouched; a lone peer effect applies and is counted (peerUnattributedPhase = hold)', async (t) => {
  const { server, join } = await world(t, true, { peerUnattributedPhase: 'hold' });
  const a = await join('Avis');
  const b = await join('Brannoc');
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const off = { ref: R(100), cellKey: CELL, enabled: false };

  // client first, then the peer's unattributed copy
  b.c.inbox.events.length = 0;
  a.c.sendEvent('ObjectEnabled', { ...off, script: '@dialogue:n' });
  await until(() => server.world.viewerFacts?.(a.charId, CELL)?.[PHASED] !== undefined, 'fact');
  peer.sendEvent('ObjectEnabled', { ...off, script: 'nscript' });
  await settle(600);
  assert.deepEqual(about(b.c, 100), []);
  assert.ok(!(await cellBody(b.c)).disabled.includes(PHASED));

  // peer first (held), then the client (A re-enables: the fact clears; then B... a fresh round on a clean ref)
  a.c.sendEvent('ObjectEnabled', { ref: R(100), cellKey: CELL, enabled: true, script: '@dialogue:n' });
  await until(() => server.world.viewerFacts?.(a.charId, CELL)?.[PHASED] === undefined, 'cleared');
  await settle(400);
  b.c.inbox.events.length = 0;
  peer.sendEvent('ObjectEnabled', { ...off, script: 'nscript' });
  await settle(50);
  a.c.sendEvent('ObjectEnabled', { ...off, script: '@dialogue:n' });
  await settle(600);
  assert.deepEqual(about(b.c, 100), [], 'the held peer copy was dropped');
  assert.ok(!(await cellBody(b.c)).disabled.includes(PHASED));
  assert.deepEqual(server.world.viewerFacts?.(a.charId, CELL)?.[PHASED], { t: 'disabled' });

  // a peer effect no player caused (on a ref A has no fact about): applies to the world after the hold
  const before = metrics.phaseCaptures.get({ kind: 'enable', result: 'world_unattributed' }) ?? 0;
  b.c.inbox.events.length = 0;
  peer.sendEvent('ObjectEnabled', { ref: R(100), cellKey: CELL, enabled: true, script: 'nscript' }); // not a world new-game script (OT3-543: those bypass the hold)
  await b.c.waitEvent('ObjectEnabled', (v) => JSON.stringify((v as { ref: unknown }).ref) === JSON.stringify(R(100)), 3000);
  assert.ok((await cellBody(b.c)).enabled.includes(PHASED));
  assert.equal(metrics.phaseCaptures.get({ kind: 'enable', result: 'world_unattributed' }), before + 1);
});

test('wired: a peer report naming A is A\'s fact and reaches A\'s screen (not B\'s)', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  a.c.inbox.events.length = b.c.inbox.events.length = 0;
  peer.sendEvent('ObjectEnabled', { ref: R(100), cellKey: CELL, enabled: false, script: 'ondeath', by: a.id });
  const got = await a.c.waitEvent('ObjectEnabled');
  assert.equal((got.value as { enabled: boolean }).enabled, false);
  await settle();
  assert.deepEqual(about(b.c, 100), []);
  assert.deepEqual(server.world.viewerFacts?.(a.charId, CELL), { [PHASED]: { t: 'disabled' } });
});

test('wired: captured facts survive a relog', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  a.c.sendEvent('ScriptEffect', { ref: R(100), cellKey: CELL, kind: 'lock', args: { level: 30 }, script: 'q' });
  await until(() => server.world.viewerFacts?.(a.charId, CELL)?.[PHASED] !== undefined, 'fact');
  a.c.close();
  await a.c.waitUntil(() => !server.roster.inWorld().some((p) => p.name === 'Avis'), 'gone').catch(() => undefined);
  await settle(300);
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinExisting('Avis');
  c.sendCellChange(CELL, 0, 0, 0);
  await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === 'Avis' && p.cellKey === CELL), 'back');
  assert.deepEqual((await cellBody(c)).locks[PHASED], { lockLevel: 30 });
});

test('OT3-322 L7: an item named after an Object.prototype member is not a delta', () => {
  const { cap, facts, ev } = rig();
  cap.capture(ev('additem', { args: { item: 'gold_001', count: 5 } }));
  for (const item of ['constructor', '__proto__', 'prototype', 'toString']) {
    cap.capture(ev('additem', { args: { item, count: 3 } }));
  }
  const f = facts.get('A')?.[PHASED] as { items: Record<string, number> };
  assert.equal(f.items.gold_001, 5);
  assert.equal(Object.getPrototypeOf(f.items), Object.prototype, 'stored plain');
  for (const v of Object.values(f.items)) assert.equal(typeof v, 'number');
  assert.equal(Object.hasOwn(f.items, 'constructor'), false);
});

// OT3-278: with script classes off the peer runs every client quest script against its dummy
// (journal 0). Its causer-less Enable/Disable of a quest ref is nobody's: by default it never
// reaches the shared world, however long nobody claims it.
test('pure: an unattributed peer effect on a phase ref is dropped at once under peerUnattributed = drop', () => {
  const facts = new Map<string, CellFacts>();
  const fixes: string[] = [];
  const cap = new PhaseCapture({
    isPhaseRef: (_c, r) => r === PHASED, facts: (c) => facts.get(c), writeFacts: () => true,
    correctPeer: (_p, _c, ref, on) => fixes.push(`${ref}:${on}`),
    peerUnattributed: (ev) => (ev.script === 'worldlights' ? 'hold' : 'drop'),
    windowMs: 50,
  });
  let applied = 0;
  const peerEv = (script: string): CaptureEvent => ({ kind: 'disable', origin: 'object', cellKey: CELL, refKey: PHASED, args: {}, fromId: 99, system: true, script });
  assert.equal(cap.capture(peerEv('thirskrubble'), () => applied++), 'dropped');
  assert.deepEqual(fixes, [`${PHASED}:false`], 'the peer\'s own copy is put back');
  assert.equal(cap.capture(peerEv('worldlights'), () => applied++), 'held', 'a world-class script keeps the hold');
  cap.close();
  // A human's own report and a non-phase ref are untouched.
  assert.equal(cap.capture({ ...peerEv('x'), refKey: PLAIN }, () => applied++), 'world');
  assert.equal(applied, 0);
});

test('wired: a lone causer-less peer Disable of a quest ref (thirskrubble on the dummy) never reaches the shared world', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const before = metrics.phaseCaptures.get({ kind: 'disable', result: 'peer_dropped' }) ?? 0;
  const baseB = JSON.stringify(await cellBody(b.c));
  b.c.inbox.events.length = a.c.inbox.events.length = 0;
  peer.sendEvent('ObjectEnabled', { ref: R(100), cellKey: CELL, enabled: false, script: 'thirskrubble' });
  await settle(server.phaseCapture.windowMs + 400);
  assert.deepEqual(about(b.c, 100), [], 'B is told nothing');
  assert.deepEqual(about(a.c, 100), [], 'A is told nothing');
  assert.equal(JSON.stringify(await cellBody(b.c)), baseB, 'the shared doc is unchanged');
  assert.equal(server.world.viewerFacts?.(a.charId, CELL), undefined, 'and it is nobody\'s fact');
  assert.equal(metrics.phaseCaptures.get({ kind: 'disable', result: 'peer_dropped' }), before + 1);
});
