// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-647: the player's own /stuck (core/stuck.ts) on an injected clock -- the channel, every
// refusal, the cooldown, where it sends them, the audit row -- and one pass through a real
// server: the StuckRequest event, the AdminTeleport, and the position check taking the landing.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { Stuck, noteArrival, HOP_COOLDOWN_MS, MOVE_UNITS, type Point, type StuckRules } from '../src/core/stuck';
import { sendTeleport } from '../src/core/admin';
import { serverMoveExplains } from '../src/net/connection';
import type { AuditRow } from '../src/core/admin-audit';
import type { Player } from '../src/core/players';
import { startServer } from '../src/server';
import { loadConfig } from '../src/config';
import { refusals } from '../src/core/refusals';
import { TestClient, tmpDataDir } from './helpers';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const RULES: StuckRules = { enabled: true, channelMs: 10_000, cooldownMs: 15 * 60_000 };
const CAVE = 'Addamasartus';
const DOOR: Point = { cellKey: '-2,-9', x: -11_000, y: -70_000, z: 300 }; // outside the cave
const LANDING: Point = { cellKey: CAVE, x: 100, y: 200, z: 50 }; // just inside it

type P = Player & { pose: NonNullable<Player['pose']> };
type Flag = 'combat' | 'downed' | 'duel' | 'talking';

function rig(over: Partial<StuckRules> = {}) {
  let now = 1_000_000;
  let seq = 0;
  const players = new Map<number, P>();
  const flags = new Map<number, Set<Flag>>();
  const told: { to: number; text: string }[] = [];
  const sent: { to: number; name: string; body: Record<string, unknown> }[] = [];
  const audits: AuditRow[] = [];
  const counts: Record<string, number> = {};
  const saved = new Map<string, Point>();
  const fallbacks: { via: string; at: Point }[] = [];
  const wet = new Set<string>();
  const has = (p: Player, f: Flag) => flags.get(p.id)?.has(f) ?? false;
  const s = new Stuck({ ...RULES, ...over }, {
    now: () => now,
    byId: (id) => players.get(id),
    inCombat: (p) => has(p, 'combat'),
    downed: (p) => has(p, 'downed'),
    inDuel: (p) => has(p, 'duel'),
    talking: (p) => has(p, 'talking'),
    savedDoor: (p) => saved.get(p.charId),
    fallbacks: () => fallbacks,
    dry: (at) => (wet.has(at.cellKey) ? undefined : at),
    tell: (p, text) => void told.push({ to: p.id, text: text.text }),
    move: (p, at) => sendTeleport(p, at.cellKey, at), // the staff path itself
    audit: (row) => void audits.push(row),
    count: (r) => { counts[r] = (counts[r] ?? 0) + 1; },
  });
  /** A player deep in the cave, who came in by its door from outside. */
  const mk = (cellKey = CAVE, x = 5000, y = 5000, z = -40): P => {
    const id = ++seq;
    const p = { id, name: `P${id}`, charId: `c${id}`, accountKey: `a${id}`, rank: 0, inWorld: true, cellKey,
      pose: { x, y, z, yaw: 0, pitch: 128, flags: 0, animVel: 0, counter: 0 },
      peer: { sendEvent: (name: string, body: Record<string, unknown>) => void sent.push({ to: id, name, body }) },
    } as unknown as P;
    players.set(id, p);
    flags.set(id, new Set());
    return p;
  };
  const tick = (ms: number) => { for (let left = ms; left > 0; left -= 1000) { now += Math.min(1000, left); s.sweep(); } };
  const last = (p: Player) => told.filter((t) => t.to === p.id).at(-1)?.text ?? '';
  const moves = (p: Player) => sent.filter((e) => e.to === p.id && e.name === 'AdminTeleport');
  return { s, mk, tick, last, moves, flags, told, sent, audits, counts, saved, fallbacks, wet, players,
    now: () => now, skip: (ms: number) => { now += ms; } };
}

/** In the cave by its door, then walked deep: an arrival and a last door, as connection.ts keeps them. */
function entered(p: P): P {
  noteArrival(p, DOOR.cellKey, CAVE, DOOR, LANDING.x, LANDING.y, LANDING.z);
  return p;
}

test('the happy path: hold still for the channel, then the staff move to where they came in', () => {
  const r = rig();
  const p = entered(r.mk());
  assert.equal(r.s.request(p), 'ok');
  srcMatch(r.last(p), /Hold still for 10 s/);
  r.tick(9000);
  assert.equal(r.moves(p).length, 0, 'moved before the channel was over');
  assert.equal(r.s.channelling(p.id), true);
  r.tick(1000);
  assert.deepEqual(r.moves(p).map((e) => e.body), [{ cellKey: CAVE, x: 100, y: 200, z: 50 }]);
  assert.equal(r.s.channelling(p.id), false);
  // The explained-teleport path: the position check takes a landing there, and only there.
  assert.equal(serverMoveExplains(p.serverMove, CAVE, 100, 200, 50, Date.now()), true);
  assert.equal(serverMoveExplains(p.serverMove, CAVE, 9000, 9000, 50, Date.now()), false);
  srcMatch(r.last(p), /Moved you to where you came into this place/);
  assert.deepEqual(r.counts, { started: 1, moved: 1 });
});

test('a jitter or a fall does not cancel the channel; a walk or a cell change does', () => {
  const r = rig();
  const p = entered(r.mk());
  r.s.request(p);
  r.tick(3000);
  p.pose.x += MOVE_UNITS - 1; p.pose.z -= 20_000; // wedged and falling under the world
  r.tick(7000);
  assert.equal(r.moves(p).length, 1, 'a fall straight down is not walking');

  const q = entered(r.mk());
  r.s.request(q);
  r.tick(3000);
  q.pose.y += MOVE_UNITS + 1;
  r.tick(1000);
  srcMatch(r.last(q), /You moved: \/stuck cancelled/);
  r.tick(20_000);
  assert.equal(r.moves(q).length, 0);
  assert.equal(r.counts.cancelled_moved, 1);
  // A cancelled channel costs no cooldown: they may ask again.
  assert.equal(r.s.request(q), 'ok');
  q.cellKey = '0,0';
  r.tick(1000);
  srcMatch(r.last(q), /You moved/);
  assert.equal(r.moves(q).length, 0);
});

test('each refusal: said to the player, counted, and nothing moves', () => {
  const cases: [Flag, string, RegExp][] = [
    ['downed', 'downed', /while you are down/],
    ['duel', 'duel', /during a duel/],
    ['combat', 'in_combat', /in a fight/],
    ['talking', 'talking', /in a conversation/],
  ];
  for (const [flag, why, text] of cases) {
    const r = rig();
    const p = entered(r.mk());
    r.flags.get(p.id)!.add(flag);
    assert.equal(r.s.request(p), why);
    srcMatch(r.last(p), text, why);
    assert.equal(r.counts[`refused_${why}`], 1, why);
    r.tick(30_000);
    assert.equal(r.moves(p).length, 0, why);
    assert.equal(r.audits.length, 0, why);
    // ...and the same thing turning true DURING the channel cancels it.
    r.flags.get(p.id)!.delete(flag);
    assert.equal(r.s.request(p), 'ok', why);
    r.tick(4000);
    r.flags.get(p.id)!.add(flag);
    r.tick(8000);
    assert.equal(r.moves(p).length, 0, `${why} during the channel`);
    assert.equal(r.counts[`cancelled_${why}`], 1, why);
    srcMatch(r.last(p), /\/stuck cancelled/, why);
  }
});

test('refused in character creation, when off, with no cell, and while one is already running', () => {
  const r = rig();
  const p = entered(r.mk());
  p.inChargen = true;
  assert.equal(r.s.request(p), 'chargen');
  srcMatch(r.last(p), /character creation/);
  p.inChargen = false;
  assert.equal(r.s.request(p), 'ok');
  r.tick(4000);
  assert.equal(r.s.request(p), 'channelling');
  srcMatch(r.last(p), /Hold still: 6 s to go/);
  r.tick(6000);
  assert.equal(r.moves(p).length, 1, 'asking again must not restart or lose the channel');

  const nowhere = r.mk();
  (nowhere as Player).pose = undefined;
  assert.equal(r.s.request(nowhere), 'not_in_world');

  const off = rig({ enabled: false });
  const q = entered(off.mk());
  assert.equal(off.s.request(q), 'disabled');
  srcMatch(off.last(q), /off on this world/);
  off.tick(30_000);
  assert.equal(off.moves(q).length, 0);
});

test('the cooldown: a second use is refused with the time left, per character, across a relog', () => {
  const r = rig();
  const p = r.mk(); // no arrival of its own: the saved door, a move out of the cell
  r.saved.set(p.charId, DOOR);
  assert.equal(r.s.request(p), 'ok');
  r.tick(10_000);
  assert.deepEqual(r.moves(p).at(-1)?.body, { cellKey: DOOR.cellKey, x: DOOR.x, y: DOOR.y, z: DOOR.z });
  srcMatch(r.last(p), /works again in 15 min/);
  // The client arrives; they walk off and get stuck again.
  p.cellKey = '5,5'; p.pose.x = 40_000; p.pose.y = 40_000;
  r.skip(5 * 60_000);
  assert.equal(r.s.request(p), 'cooldown');
  srcMatch(r.last(p), /works again in 10 min/);
  assert.equal(r.counts.refused_cooldown, 1);
  // A relog is a new session of the same character.
  r.s.forget(p);
  r.players.delete(p.id);
  const again = r.mk('5,5', 40_000, 40_000, 0);
  (again as { charId: string }).charId = p.charId;
  r.saved.set(again.charId, DOOR);
  r.skip(9 * 60_000);
  assert.equal(r.s.request(again), 'cooldown');
  srcMatch(r.last(again), /works again in 60 s/);
  r.skip(61_000);
  assert.equal(r.s.request(again), 'ok');
  // Another character is not held by it.
  const other = r.mk('5,5', 1, 1, 0);
  r.saved.set(other.charId, DOOR);
  assert.equal(r.s.request(other), 'ok');
});

test('a hop inside the cell costs a short cooldown, and the next use goes further out', () => {
  const r = rig();
  const p = entered(r.mk());
  r.s.request(p);
  r.tick(10_000);
  assert.equal(r.moves(p).at(-1)?.body.cellKey, CAVE);
  // The client lands on the door's landing, and the door will not open.
  p.pose.x = LANDING.x; p.pose.y = LANDING.y; p.pose.z = LANDING.z;
  r.skip(HOP_COOLDOWN_MS - 5000);
  assert.equal(r.s.request(p), 'cooldown');
  srcMatch(r.last(p), /works again in 5 s/);
  r.skip(5000);
  assert.equal(r.s.request(p), 'ok', 'the landing they stand on is no way out: the door outside is');
  r.tick(10_000);
  assert.deepEqual(r.moves(p).at(-1)?.body, { cellKey: DOOR.cellKey, x: DOOR.x, y: DOOR.y, z: DOOR.z });
  srcMatch(r.last(p), /works again in 15 min/);
});

test('where to: the arrival, then the last door, then respawn\'s places; never a chargen cell, never under water', () => {
  const r = rig();
  const p = r.mk();
  assert.equal(r.s.destination(p), undefined);
  assert.equal(r.s.request(p), 'no_destination');
  srcMatch(r.last(p), /No safe place is known/);

  r.fallbacks.push({ via: 'settlement:balmora', at: { cellKey: '-3,-2', x: 1, y: 2, z: 3 } }, { via: 'shrine', at: { cellKey: 'Balmora, Temple', x: 4, y: 5, z: 6 } });
  assert.equal(r.s.destination(p)?.via, 'settlement:balmora');
  r.saved.set(p.charId, DOOR);
  assert.equal(r.s.destination(p)?.via, 'last_door');
  p.lastDoor = { cellKey: '7,7', x: 9, y: 9, z: 9 }; // this session's beats the saved one
  assert.deepEqual(r.s.destination(p), { via: 'last_door', to: { cellKey: '7,7', x: 9, y: 9, z: 9 } });
  entered(p);
  assert.deepEqual(r.s.destination(p), { via: 'arrival', to: LANDING });

  // An arrival in another cell (stale) is not this cell's landing.
  p.arrival = { cellKey: 'Somewhere Else', x: 0, y: 0, z: 0 };
  assert.equal(r.s.destination(p)?.via, 'last_door');
  // Under an interior's water with no dry landing: skipped.
  entered(p);
  r.wet.add(CAVE);
  assert.equal(r.s.destination(p)?.via, 'last_door');
  r.wet.add(DOOR.cellKey);
  assert.equal(r.s.destination(p)?.via, 'settlement:balmora');
  // A chargen cell is never a destination.
  r.fallbacks[0]!.at = { cellKey: 'Seyda Neen, Census and Excise Office', x: 0, y: 0, z: 0 };
  assert.equal(r.s.destination(p)?.via, 'shrine');
});

test('noteArrival: a door, travel or a respawn is a landing; a walk across a border or a join is not', () => {
  const p = rig().mk('0,0', 0, 0, 0);
  // The join's first cell change is the saved position: maybe the very spot they are stuck in.
  assert.equal(noteArrival(p, undefined, '0,0', undefined, 1, 2, 3), undefined);
  assert.equal(p.arrival, undefined);
  // Walking between exteriors that see each other.
  assert.equal(noteArrival(p, '0,0', '0,1', { x: 1, y: 2, z: 3 }, 1, 8200, 3), undefined);
  assert.equal(p.arrival, undefined);
  assert.equal(p.lastDoor, undefined);
  // In through a door: the landing inside, and the doorstep outside.
  assert.deepEqual(noteArrival(p, '0,1', CAVE, { x: 10, y: 8300, z: 5 }, 100, 200, 50), { cellKey: '0,1', x: 10, y: 8300, z: 5 });
  assert.deepEqual(p.arrival, LANDING);
  // Deeper, interior to interior: a new landing, the same door outside.
  assert.equal(noteArrival(p, CAVE, 'Addamasartus, Lower', { x: 900, y: 900, z: 0 }, 7, 8, 9), undefined);
  assert.deepEqual(p.arrival, { cellKey: 'Addamasartus, Lower', x: 7, y: 8, z: 9 });
  assert.deepEqual(p.lastDoor, { cellKey: '0,1', x: 10, y: 8300, z: 5 });
  // Out by another door: where they came out.
  assert.deepEqual(noteArrival(p, 'Addamasartus, Lower', '3,3', { x: 7, y: 8, z: 9 }, 25_000, 25_100, 400), { cellKey: '3,3', x: 25_000, y: 25_100, z: 400 });
  // A jump between exteriors that cannot see each other (a strider, Recall, a respawn).
  assert.deepEqual(noteArrival(p, '3,3', '-3,-2', { x: 25_000, y: 25_100, z: 400 }, -20_000, -15_000, 100), { cellKey: '-3,-2', x: -20_000, y: -15_000, z: 100 });
  assert.deepEqual(p.arrival, { cellKey: '-3,-2', x: -20_000, y: -15_000, z: 100 });
  // A same-cell jump is no cell change.
  assert.equal(noteArrival(p, '-3,-2', '-3,-2', undefined, 0, 0, 0), undefined);
  assert.deepEqual(p.lastDoor, { cellKey: '-3,-2', x: -20_000, y: -15_000, z: 100 });
});

test('the audit line: one admin_audit row per move, the player as actor, from and to', () => {
  const r = rig();
  const p = r.mk();
  r.saved.set(p.charId, DOOR);
  r.s.request(p);
  r.tick(5000);
  assert.equal(r.audits.length, 0, 'a request alone moved nobody');
  r.tick(5000);
  assert.equal(r.audits.length, 1);
  const row = r.audits[0]!;
  assert.deepEqual([row.cmd, row.actor, row.actorName, row.targetKey, row.outcome], ['stuck', p.accountKey, p.name, p.charId, 'ok']);
  assert.equal(row.result, `${CAVE} -> ${DOOR.cellKey}`);
  assert.equal(row.fields?.via, 'last_door');
  assert.deepEqual(row.fields?.from, { cellKey: CAVE, x: 5000, y: 5000, z: -40 });
  assert.deepEqual(row.fields?.to, DOOR);
  assert.equal(row.fields?.cooldownMs, 15 * 60_000);
});

test('[rules] stuck, stuckChannelSec and stuckCooldownMin: defaults and bounds', () => {
  const dir = tmpDataDir();
  const write = (rules: string) => { writeFileSync(join(dir, 'config.toml'), `[rules]\n${rules}\n`); return dir; };
  const c = loadConfig(write(''));
  assert.deepEqual([c.rules.stuck, c.rules.stuckChannelSec, c.rules.stuckCooldownMin], [true, 10, 15]);
  const set = loadConfig(write('stuck = false\nstuckChannelSec = 0\nstuckCooldownMin = 30'));
  assert.deepEqual([set.rules.stuck, set.rules.stuckChannelSec, set.rules.stuckCooldownMin], [false, 0, 30]);
  assert.throws(() => loadConfig(write('stuckCooldownMin = -1')), /stuckCooldownMin/);
  assert.throws(() => loadConfig(write('stuckChannelSec = 600')), /stuckChannelSec/);
});

// The whole path on a real server: the event, the channel (0 s here), the AdminTeleport, the
// landing declared back, no cheat flag, the audit row in the table, the door kept in the doc.
test('a real server: StuckRequest moves the player, the landing is not a cheat flag, and it is audited', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, rules: { stuckChannelSec: 0 }, limits: { maxConnsPerIp: 64, loginPerMinPerIp: 240 } } });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  const w = await c.joinAsNew('Wedged');
  await c.waitEvent('PlayerList');
  await c.waitEvent('ChatMessage', (v) => (v as { channel: string }).channel === 'server');
  const says = (re: RegExp) => c.waitEvent('ChatMessage', (v) => re.test((v as { text: string }).text));

  c.sendCellChange('5,5', 100, 200, 300);
  await c.waitEvent('PlayerCellChange');
  c.sendEvent('StuckRequest', {});
  await says(/No safe place is known/);

  // In by a door (the doorstep is 5,5), then deep into the same cell.
  c.sendCellChange('Some Cave', 10, 20, 30);
  await c.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === 'Some Cave');
  const me = server.roster.get(w.playerId)!;
  assert.deepEqual(me.lastDoor, { cellKey: '5,5', x: 100, y: 200, z: 300 });
  me.pose = { ...me.pose!, x: 6000, y: 6000, z: -500 };
  me.joinedWorldAt = Date.now() - 60_000; // the join no longer explains a jump
  me.lastDeclared = { x: 6000, y: 6000, z: -500, at: Date.now() - 60_000 };

  c.sendEvent('StuckRequest', {});
  const tp = (await c.waitEvent('AdminTeleport')).value as { cellKey: string; x: number; y: number; z: number };
  assert.deepEqual(tp, { cellKey: 'Some Cave', x: 10, y: 20, z: 30 });
  await says(/Moved you to where you came into this place/);
  c.sendCellChange(tp.cellKey, tp.x, tp.y, tp.z);
  await c.waitUntil(() => me.pose?.x === 10 && me.pose?.y === 20, 'the landing to be accepted');
  assert.equal(refusals.recent('wedged').filter((e) => e.check === 'same_cell_jump').length, 0, 'the move was logged as cheating');

  // Inside the cooldown: refused, with the time left.
  c.sendEvent('StuckRequest', {});
  await says(/works again in \d+ s/);

  const rows = server.admin.auditRecent(10, { cmd: 'stuck' });
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0]!.actorName, rows[0]!.outcome, rows[0]!.result], ['Wedged', 'ok', 'Some Cave -> Some Cave']);
  assert.equal(server.playerStore.getCached(me.charId)?.lastDoor?.cellKey, '5,5');
  c.close();
});

// OT3-2082 (finding 802): dead and waiting for the respawn ([rules] downed = false) is down.
test('finding 802: /stuck does not move a corpse in its death wait, nor spend the cooldown', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, rules: { stuckChannelSec: 0 }, limits: { maxConnsPerIp: 64, loginPerMinPerIp: 240 } } });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Fallen');
  await c.waitEvent('PlayerList');
  c.sendCellChange('5,5', 100, 200, 300);
  c.sendCellChange('Some Cave', 10, 20, 30);
  await c.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === 'Some Cave');
  c.sendEvent('PlayerDeath', {});
  await c.waitEvent('PlayerDeathWait');
  c.sendEvent('StuckRequest', {});
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(c.inbox.events.filter((e) => e.name === 'AdminTeleport').length, 0, 'the corpse stays');
  assert.equal(server.admin.auditRecent(10, { cmd: 'stuck' }).filter((r) => r.outcome === 'ok').length, 0);
});

// OT3-2088 (finding 803): the page puts a followed or invited friend on the ground under the spot the
// server named (the leader levitates, jumps or falls). Straight below it is that landing, however deep.
test('finding 803: a landing straight below the ordered spot is that move; above it or beside it is not', () => {
  const m = { cellKey: '-3,-3', x: 100, y: 200, z: 5000, at: 1000 };
  assert.equal(serverMoveExplains(m, '-3,-3', 100, 200, 1200, 2000), true, 'on the ground 3800 below');
  assert.equal(serverMoveExplains(m, '-3,-3', 130, 200, 1200, 2000), true, 'pushed a little by the floor');
  assert.equal(serverMoveExplains(m, '-3,-3', 100, 200, 8800, 2000), false, 'not above');
  assert.equal(serverMoveExplains(m, '-3,-3', 900, 200, 1200, 2000), false, 'not off to the side');
  assert.equal(serverMoveExplains(m, '-3,-3', 100, 200, 1200, 20_000), false, 'not later');
  assert.equal(serverMoveExplains(m, '-2,-3', 100, 200, 1200, 2000), false, 'not another cell');
});
