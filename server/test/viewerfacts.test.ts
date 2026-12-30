// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-266: each browser sees the base cell with ITS character's facts laid over it, and a fact
// change reaches that browser alone as live object events (no reload).
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyViewerFacts, factDelta, factGoverns, type CellFacts, type Fact } from '../src/phase/facts';
import { cellStateBody } from '../src/core/worldstate';
import { emptyCellDoc, type CellDoc } from '../src/persist/cellstore';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const CELL = '0,0';
const R = (i: number) => ({ __refnum: { index: i, contentFile: 0 } });
type Body = { enabled: string[]; disabled: string[]; moved: Record<string, unknown>; locks: Record<string, unknown>; deaths: string[] };

function baseDoc(): CellDoc {
  const d = emptyCellDoc();
  d.enabled = { 'c:1:0': true, 'c:2:0': false };
  d.moved['c:3:0'] = { x: 1, y: 2, z: 3, rotZ: 0 };
  d.locks['c:4:0'] = 30;
  d.actorDeaths = { 'c:9:0': { deathNo: 1, atH: 0 } } as CellDoc['actorDeaths'];
  return d;
}

test('pure: no facts = byte-identical body', () => {
  const plain = JSON.stringify(cellStateBody(CELL, baseDoc(), ['c:9:0'], true, 'char1'));
  assert.equal(JSON.stringify(cellStateBody(CELL, baseDoc(), ['c:9:0'], true, 'char1', undefined, undefined)), plain);
  assert.equal(JSON.stringify(cellStateBody(CELL, baseDoc(), ['c:9:0'], true, 'char1', undefined, {})), plain);
});

test('pure: each fact kind overrides the base for its ref only', () => {
  const facts: CellFacts = {
    'c:1:0': { t: 'dead' },                                                   // base enabled -> hidden
    'c:2:0': { t: 'enabled' },                                                // base disabled -> shown
    'c:3:0': { t: 'moved', cell: CELL, pos: [7, 8, 9], rot: [0, 0, 1.5] },    // new place, yaw only
    'c:4:0': { t: 'lock', level: 0 },                                         // base locked -> open
    'c:5:0': { t: 'moved', cell: 'Balmora', pos: [0, 0, 0], rot: [0, 0, 0] }, // left this cell -> hidden
    'c:6:0': { t: 'invDelta', items: { gold_001: 5 } },                       // P10: not presented
    'c:7:0': { t: 'lock', level: 50 },
    'c:9:0': { t: 'dead' },                                                   // already dead in base: unchanged
  };
  const b = cellStateBody(CELL, baseDoc(), ['c:9:0'], false, 'char1', undefined, facts) as unknown as Body;
  assert.deepEqual([...b.disabled].sort(), ['c:1:0', 'c:5:0']);
  assert.deepEqual(b.enabled, ['c:2:0']);
  assert.deepEqual(b.moved, { 'c:3:0': { x: 7, y: 8, z: 9, rotZ: 1.5 } });
  assert.deepEqual(b.locks, { 'c:4:0': {}, 'c:7:0': { lockLevel: 50 } });
  assert.deepEqual(b.deaths, ['c:9:0']);
  // The base frame is untouched by building a viewer frame.
  const base = cellStateBody(CELL, baseDoc(), ['c:9:0'], false) as unknown as Body;
  assert.deepEqual(base.enabled, ['c:1:0']);
  assert.deepEqual(base.disabled, ['c:2:0']);
  assert.deepEqual(base.locks, { 'c:4:0': { lockLevel: 30 } });
  // applyViewerFacts with nothing leaves the very same object values alone.
  const same = cellStateBody(CELL, baseDoc(), [], false) as unknown as Record<string, unknown>;
  const snap = JSON.stringify(same);
  applyViewerFacts(CELL, same, undefined);
  assert.equal(JSON.stringify(same), snap);
});

test('pure: deltas move the screen from one fact to the next, and back to base', () => {
  const base = { dead: false };
  const d = (b: Fact | undefined, a: Fact | undefined, rb: Parameters<typeof factDelta>[1] = base) => factDelta(CELL, rb, b, a);
  assert.deepEqual(d(undefined, { t: 'dead' }).events, [{ name: 'ObjectEnabled', enabled: false }]);
  assert.deepEqual(d({ t: 'dead' }, undefined).events, [{ name: 'ObjectEnabled', enabled: true, revive: true }],
    'unknown base: the opposite of the fact; an un-death also stands a local corpse back up (OT3-277)');
  assert.deepEqual(d({ t: 'dead' }, { t: 'enabled' }).events, [{ name: 'ObjectEnabled', enabled: true, revive: true }], 'dead -> enabled revives too');
  assert.deepEqual(d({ t: 'disabled' }, undefined).events, [{ name: 'ObjectEnabled', enabled: true }], 'a plain un-hide carries no revive');
  assert.deepEqual(d({ t: 'dead' }, undefined, { dead: true }).events, [], 'dead in the shared world too: nothing to revive');
  assert.deepEqual(d({ t: 'disabled' }, undefined, { dead: false, enabled: false }).events, [], 'base already disabled: nothing to change');
  assert.deepEqual(d({ t: 'enabled' }, undefined).events, [{ name: 'ObjectEnabled', enabled: false }]);
  assert.deepEqual(d({ t: 'dead' }, { t: 'disabled' }).events, [{ name: 'ObjectEnabled', enabled: false }],
    'both read as "not shown", but whoever killed them may have the body lying there (finding 3859); a body already hidden stays hidden');
  assert.deepEqual(d({ t: 'disabled' }, { t: 'dead' }).events, [], 'the other way about: same presentation, nothing sent');
  assert.deepEqual(d(undefined, { t: 'lock', level: 20 }).events, [{ name: 'ObjectLock', lockLevel: 20 }]);
  assert.deepEqual(d({ t: 'lock', level: 20 }, undefined, { dead: false, lock: null }).events, [{ name: 'ObjectLock', lockLevel: null }]);
  assert.deepEqual(d({ t: 'lock', level: 20 }, undefined).unrestorable, ['lock'], 'a content lock level the server never saw');
  const mv: Fact = { t: 'moved', cell: CELL, pos: [1, 2, 3], rot: [0, 0, 2] };
  assert.deepEqual(d(undefined, mv).events, [{ name: 'ObjectMove', pose: { x: 1, y: 2, z: 3, rotZ: 2 } }]);
  assert.deepEqual(d(mv, undefined, { dead: false, pose: { x: 0, y: 0, z: 0, rotZ: 0 } }).events, [{ name: 'ObjectMove', pose: { x: 0, y: 0, z: 0, rotZ: 0 } }]);
  assert.deepEqual(d(mv, undefined).unrestorable, ['pose']);
  assert.deepEqual(d(undefined, { t: 'moved', cell: 'Elsewhere', pos: [0, 0, 0], rot: [0, 0, 0] }).events, [{ name: 'ObjectEnabled', enabled: false }]);
  assert.deepEqual(d(undefined, { t: 'invDelta', items: { a: 1 } }).events, []);
  assert.equal(factGoverns({ t: 'dead' }, 'ObjectEnabled', CELL), true);
  assert.equal(factGoverns({ t: 'lock', level: 1 }, 'ObjectEnabled', CELL), false);
  assert.equal(factGoverns(mv, 'ObjectMove', CELL), true);
});

const PEER_PASS = 'peer-secret-1';

async function world(t: test.TestContext) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } },
  });
  t.after(() => server.close());
  const join = async (name: string): Promise<{ c: TestClient; charId: string; id: number }> => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, 0, 0, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    return { c, charId: me.charId, id: me.id };
  };
  return { server, join };
}

async function cellBody(c: TestClient, cellKey = CELL): Promise<Body> {
  c.inbox.events.length = 0;
  c.sendEvent('ResyncRequest', { cellKey });
  return (await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === cellKey)).value as Body;
}

const settle = () => new Promise((r) => setTimeout(r, 150));
const objEvents = (c: TestClient) => c.inbox.events.filter((e) => /^Object(Enabled|Move|Lock|Delete)$/.test(e.name));

test('wired: two clients in one cell with different facts see different refs; deltas go to the owner only', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  const c = await join('Cleo'); // no facts
  const base = JSON.stringify(await cellBody(c.c));

  a.c.inbox.events.length = b.c.inbox.events.length = c.c.inbox.events.length = 0;
  assert.equal(server.phaseFacts.set(a.charId, CELL, 'c:10:0', { t: 'dead' }), true);
  const ad = await a.c.waitEvent('ObjectEnabled');
  assert.deepEqual(ad.value, { ref: R(10), cellKey: CELL, byId: 0, enabled: false });
  assert.equal(server.phaseFacts.set(b.charId, CELL, 'c:11:0', { t: 'lock', level: 40 }), true);
  const bd = await b.c.waitEvent('ObjectLock');
  assert.deepEqual(bd.value, { ref: R(11), cellKey: CELL, byId: 0, lockLevel: 40 });
  await settle();
  assert.deepEqual(objEvents(a.c), [], 'A never gets B\'s delta');
  assert.deepEqual(objEvents(b.c), [], 'B never gets A\'s delta');
  assert.deepEqual(objEvents(c.c), [], 'a player with no facts gets nothing');

  const ab = await cellBody(a.c);
  const bb = await cellBody(b.c);
  assert.ok(ab.disabled.includes('c:10:0') && !bb.disabled.includes('c:10:0'));
  assert.deepEqual(bb.locks, { 'c:11:0': { lockLevel: 40 } });
  assert.equal(Object.keys(ab.locks).length, 0);
  assert.equal(JSON.stringify(await cellBody(c.c)), base, 'the base viewer is byte-identical to before');

  // Clearing restores base: A's ref comes back, live.
  a.c.inbox.events.length = 0;
  assert.equal(server.phaseFacts.clear(a.charId, CELL, 'c:10:0'), true);
  const back = await a.c.waitEvent('ObjectEnabled');
  assert.equal((back.value as { enabled: boolean }).enabled, true);
  assert.equal(JSON.stringify(await cellBody(a.c)), base);

  // A moved fact in the cell: ObjectMove to that player only.
  a.c.inbox.events.length = b.c.inbox.events.length = 0;
  server.phaseFacts.set(a.charId, CELL, 'c:12:0', { t: 'moved', cell: CELL, pos: [5, 6, 7], rot: [0, 0, 1] });
  const mv = await a.c.waitEvent('ObjectMove');
  assert.deepEqual(mv.value, { ref: R(12), cellKey: CELL, byId: 0, x: 5, y: 6, z: 7, rotZ: 1 });
  await settle();
  assert.deepEqual(objEvents(b.c), []);
});

test('wired: a fact for a cell the player cannot see sends nothing; it shows on entry', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  a.c.inbox.events.length = 0;
  server.phaseFacts.set(a.charId, 'Balmora, Guild of Mages', 'c:20:0', { t: 'disabled' });
  await settle();
  assert.deepEqual(objEvents(a.c), []);
  a.c.sendCellChange('Balmora, Guild of Mages', 0, 0, 0);
  const far = (await a.c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === 'Balmora, Guild of Mages')).value as Body;
  assert.ok(far.disabled.includes('c:20:0'));
});

test('wired: a shared enable/disable does not clobber a viewer\'s fact on their screen', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  server.phaseFacts.set(a.charId, CELL, 'c:30:0', { t: 'dead' });
  await a.c.waitEvent('ObjectEnabled');
  a.c.inbox.events.length = b.c.inbox.events.length = 0;
  // B (no fact, no simulator holds the cell) re-enables the same ref in the shared world.
  b.c.sendEvent('ObjectEnabled', { ref: R(30), cellKey: CELL, enabled: true });
  b.c.sendEvent('ObjectEnabled', { ref: R(31), cellKey: CELL, enabled: false }); // a ref A has no fact on
  await a.c.waitEvent('ObjectEnabled', (v) => (v as { ref: unknown }).ref !== undefined && JSON.stringify((v as { ref: unknown }).ref) === JSON.stringify(R(31)));
  await settle();
  assert.equal(a.c.inbox.events.some((e) => e.name === 'ObjectEnabled' && JSON.stringify((e.value as { ref: unknown }).ref) === JSON.stringify(R(30))), false,
    'the relay of a ref A holds a fact about is filtered for A');
  // ...and A's next full state still shows the fact over the new shared truth.
  const ab = await cellBody(a.c);
  assert.ok(ab.disabled.includes('c:30:0') && !ab.enabled.includes('c:30:0'));
  const bb = await cellBody(b.c);
  assert.ok(bb.enabled.includes('c:30:0'), 'the shared doc took B\'s change');
});

test('wired: CellSnapshotReplace is one frame per fact set', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  const a2 = await join('Aldo');
  const b = await join('Brannoc');
  const c = await join('Cleo');
  server.phaseFacts.set(a.charId, CELL, 'c:40:0', { t: 'disabled' });
  server.phaseFacts.set(a2.charId, CELL, 'c:40:0', { t: 'disabled' }); // same facts as A: same group
  server.phaseFacts.set(b.charId, CELL, 'c:41:0', { t: 'enabled' });
  await settle();
  for (const x of [a, a2, b, c]) x.c.inbox.events.length = 0;
  const cells = (server.world as unknown as { cells: { get(k: string): Promise<CellDoc> } }).cells;
  const sent: unknown[] = [];
    for (const p of server.roster.inWorld()) {
    const send = p.peer.sendEvent.bind(p.peer);
    p.peer.sendEvent = ((n: string, v: unknown) => { if (n === 'CellSnapshotReplace') sent.push(v); return send(n as never, v as never); }) as typeof p.peer.sendEvent;
  }
  server.world.sendCellSnapshot(CELL, await cells.get(CELL));
  const got = await Promise.all([a, a2, b, c].map((x) => x.c.waitEvent('CellSnapshotReplace')));
  const [va, va2, vb, vc] = got.map((e) => e.value as Body);
  assert.ok(va!.disabled.includes('c:40:0'));
  assert.deepEqual(va, va2);
  assert.ok(vb!.enabled.includes('c:41:0') && !vb!.disabled.includes('c:40:0'));
  assert.deepEqual(vc!.disabled, []);
  assert.deepEqual(vc!.enabled, []);
  // Serialised once per group: the same object goes to A and Aldo.
  assert.equal(new Set(sent).size, 3, 'three distinct frames (A-group, B, base) for four players');
});

test('wired: a stronghold guest sees the host\'s facts (and their deltas), stays read-only', async (t) => {
  const { server, join } = await world(t);
  const host = await join('Hostia');
  const guest = await join('Gustav');
  const other = await join('Otto');
  server.world.viewAs = (p) => (p.charId === guest.charId ? { charId: host.charId, readOnly: true } : undefined);
  for (const x of [host, guest, other]) x.c.inbox.events.length = 0;
  server.phaseFacts.set(host.charId, CELL, 'c:50:0', { t: 'enabled' });
  await host.c.waitEvent('ObjectEnabled');
  await guest.c.waitEvent('ObjectEnabled');
  await settle();
  assert.deepEqual(objEvents(other.c), []);
  assert.ok((await cellBody(guest.c)).enabled.includes('c:50:0'));
  assert.ok(!(await cellBody(other.c)).enabled.includes('c:50:0'));
  // The guest's own facts are not what it sees here.
  server.phaseFacts.set(guest.charId, CELL, 'c:51:0', { t: 'disabled' });
  await settle();
  assert.ok(!(await cellBody(guest.c)).disabled.includes('c:51:0'));
  // Read-only stays: a take is refused 'guest'.
  guest.c.inbox.events.length = 0;
  guest.c.sendEvent('ObjectTakeRequest', { ref: R(52), cellKey: CELL, opId: 7 });
  const res = await guest.c.waitEvent('ObjectTakeResult');
  assert.deepEqual(res.value, { opId: 7, ok: false, reason: 'guest' });
});

test('wired: a relog rebuilds the same view', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  server.phaseFacts.set(a.charId, CELL, 'c:60:0', { t: 'dead' });
  server.phaseFacts.set(a.charId, CELL, 'c:61:0', { t: 'lock', level: 5 });
  // memberVars is withheld while a relogged character is still flagged in chargen; the view is the rest.
  const view = (b: Body) => { const { memberVars: _mv, ...rest } = b as Body & { memberVars?: unknown }; return JSON.stringify(rest); };
  const before = view(await cellBody(a.c));
  a.c.close();
  await a.c.waitUntil(() => !server.roster.inWorld().some((p) => p.name === 'Avis'), 'gone').catch(() => undefined);
  await new Promise((r) => setTimeout(r, 300));
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinExisting('Avis');
  c.sendCellChange(CELL, 0, 0, 0);
  await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === 'Avis' && p.cellKey === CELL), 'back');
  assert.equal(view(await cellBody(c)), before);
});

// OT3-1481 (s1221 on 9e83068c, both tries): A killed the tomb's skaal_hunter2 (an `enabled` fact
// from hunter3Script, then `dead`). On A's relog the dead fact hid the content ref, and
// hunter3Script ("GetDisabled == 1 and BM_Ceremony2 >= 10: Enable") turned it straight back on:
// the hunter stood again for A. A dead fact on a ref some script of the cell Enables is the
// corpse (deaths: killed on arrival, OnDeath muted), never a hide; other dead facts still hide.
test('pure: a dead fact on a script-enabled ref is a corpse, not a hide (OT3-1481)', () => {
  const doc = baseDoc();
  doc.enabled = { ...doc.enabled, 'c:20:0': false }; // the world's base hides the hunter (journal < 10)
  const facts: CellFacts = { 'c:20:0': { t: 'dead' }, 'c:1:0': { t: 'dead' } };
  const target = (r: string) => r === 'c:20:0';
  const b = cellStateBody(CELL, doc, ['c:9:0'], false, 'char1', undefined, facts, undefined, target) as unknown as Body;
  assert.ok(b.deaths.includes('c:20:0'), `the hunter is not a corpse for its killer: ${JSON.stringify(b.deaths)}`);
  assert.ok(!b.disabled.includes('c:20:0'), 'the hunter is hidden: its own script Enables it again');
  assert.ok(b.disabled.includes('c:1:0'), 'a dead fact on a ref no script enables is no longer hidden');
  assert.ok(!b.deaths.includes('c:1:0'));
  // The base frame (and the shared deaths list) is untouched.
  const base = cellStateBody(CELL, doc, ['c:9:0'], false) as unknown as Body;
  assert.deepEqual(base.deaths, ['c:9:0']);
});
