// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-159: the playtest-day staff drill (docs/PLAYTEST-OPS.md). Each staff command added for an
// incident the per-character world can produce, driven through Admin.exec (rank, outrank, the
// audit row) against the real module it acts on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AdminAudit } from '../src/core/admin-audit';
import { Admin } from '../src/core/admin';
import { Downed } from '../src/core/downed';
import type { Player } from '../src/core/players';

type Sent = { to: string; name: string; body: Record<string, unknown> };

function mkPlayer(id: number, name: string, sent: Sent[], cellKey = 'Seyda Neen'): Player {
  return { id, name, accountKey: name.toLowerCase(), charId: `${name.toLowerCase()}#1`, rank: 0, inWorld: true, ip: `10.0.0.${id}`,
    cellKey, pose: { x: id * 10, y: 2, z: 3, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 },
    peer: { disconnect: () => {}, sendEvent: (n: string, b: Record<string, unknown>) => sent.push({ to: name, name: n, body: b }) } } as unknown as Player;
}

export function staffRig(extra: Record<string, unknown> = {}, names = ['Ann', 'Bob']) {
  const sent: Sent[] = [];
  const players = names.map((n, i) => mkPlayer(i + 1, n, sent));
  const audit = new AdminAudit(mkdtempSync(join(tmpdir(), 'staff-drill-')));
  const ctx = {
    audit, allow: () => true, motd: () => '', setMotd: () => {}, allowConsole: false,
    roster: {
      findByName: (n: string) => players.find((p) => p.name.toLowerCase() === n.toLowerCase()),
      activeForAccount: (k: string) => players.find((p) => p.accountKey === k),
      activeForChar: (c: string) => players.find((p) => p.charId === c),
      inWorld: () => players,
      get: (id: number) => players.find((p) => p.id === id),
    },
    accounts: { keyForUsername: () => undefined, get: async () => undefined },
    resume: { revokeAccount: () => {} },
    ...extra,
  };
  const admin = new Admin(ctx as never);
  const staff = { id: 99, name: 'Mod', accountKey: 'mod', charId: 'mod#1', rank: 1, cellKey: 'Balmora', pose: { x: 0, y: 0, z: 0 },
    peer: { sendEvent: () => {}, disconnect: () => {} } } as unknown as Player;
  const run = (line: string) => admin.execRec(staff, line.split(' ')[0]!, line.split(' ').slice(1));
  const rows = () => audit.recent(20);
  return { admin, players, sent, run, rows, staff };
}

// ----------------------------------------------------------------------------- 5. downed

function downedRig() {
  let now = 1_000_000;
  const respawns: string[] = [];
  const dsent: Sent[] = [];
  const timers = new Map<number, () => void>();
  let seq = 0;
  const r = staffRig({});
  const d = new Downed({ whenAlone: true, reviveBy: 'anyone', holdMs: 5000, range: 150, bleedMs: [45_000, 30_000, 15_000], windowMs: 300_000,
    hpFraction: 0.25, protectMs: 3000 }, {
    now: () => now,
    setTimer: (fn) => { timers.set(++seq, fn); return seq; },
    clearTimer: (t) => { timers.delete(t as number); },
    byId: (id) => r.players.find((p) => p.id === id),
    humans: () => r.players,
    partyOf: () => [],
    isBusy: () => false,
    send: (p, name, body) => void dsent.push({ to: p.name, name, body }),
    chat: () => {},
    respawn: (p) => void respawns.push(p.name),
    maxHealth: () => 80,
  });
  const rr = staffRig({ downed: d, respawn: (p: Player) => respawns.push(`plain:${p.name}`), chars: {
    resolve: async (w: string) => (w.endsWith('#1') ? w : undefined), byName: () => undefined, nameOf: (c: string) => (c === 'bob#1' ? 'Bob' : 'Gone'), edit: () => {}, safePoint: () => ({ cellKey: 'x', x: 0, y: 0, z: 0 }),
  } });
  // Downed and the admin rig must see the same players.
  rr.players.splice(0, rr.players.length, ...r.players);
  return { ...rr, d, respawns, dsent, timers, tick: (ms: number) => { now += ms; } };
}

test('downed: /downed lists, /downed revive stands the player up, /respawn ends a down, all audited', async () => {
  const x = downedRig();
  const [ann] = x.players;
  assert.equal(x.d.onDeath(ann!), 'down');
  const list = await x.run('downed');
  assert.match(list.message, /down #1 Ann @Seyda Neen bleed 45 s/);

  const rev = await x.run('downed revive Ann');
  assert.equal(rev.outcome, 'ok', rev.message);
  assert.equal(x.d.isDowned(ann!.id), false);
  const res = x.dsent.find((e) => e.to === 'Ann' && e.name === 'PlayerResurrect');
  assert.equal(res?.body.standUp, true);
  assert.equal(res?.body.hp, 20);
  assert.ok(x.d.isProtected(ann!.id), 'a staff revive keeps the usual protection window');
  assert.match((await x.run('downed unprotect Ann')).message, /Lifted Ann's revive protection/);
  assert.equal(x.d.isProtected(ann!.id), false);
  assert.equal((await x.run('downed revive Ann')).outcome, 'error', 'not downed: an error, not a fake success');

  x.tick(60_000);
  assert.equal(x.d.onDeath(ann!), 'down');
  const sp = await x.run('respawn Ann stuck under the bridge');
  assert.equal(sp.outcome, 'ok', sp.message);
  assert.match(sp.message, /Ended Ann's down; respawning them/);
  assert.deepEqual(x.respawns, ['Ann']);
  assert.ok(x.dsent.some((e) => e.name === 'PlayerDownedEnd'));
  const row = x.rows().find((r) => r.cmd === 'respawn');
  assert.equal(row?.targetName, 'Ann');
  assert.equal(row?.reason, 'stuck under the bridge');
  assert.equal(row?.fields?.ended, 'down');
});

test('downed: /respawn of a dead body that is not downed respawns it; parked downs of offline characters are dropped', async () => {
  const x = downedRig();
  const [, bob] = x.players;
  const sp = await x.run('respawn Bob');
  assert.equal(sp.outcome, 'ok', sp.message);
  assert.deepEqual(x.respawns, ['Bob']);
  // Bob goes down and disconnects: the down is parked against his character.
  x.tick(60_000);
  assert.equal(x.d.onDeath(bob!), 'down');
  x.players.splice(1, 1);
  x.d.onDisconnect(bob!.id);
  assert.match((await x.run('downed')).message, /parked \(offline\) Bob \[bob#1\]/);
  const off = await x.run('respawn bob#1');
  assert.equal(off.outcome, 'ok', off.message);
  assert.match(off.message, /Dropped Bob's parked down; their next login is an ordinary one/);
  assert.doesNotMatch((await x.run('downed')).message, /parked/);
  const gone = await x.run('respawn gone#1');
  assert.equal(gone.outcome, 'error');
  assert.match(gone.message, /offline with no parked down/);
});

test('downed off: /downed says so, /respawn still respawns through the plain path', async () => {
  const respawns: string[] = [];
  const x = staffRig({ respawn: (p: Player) => respawns.push(p.name) });
  assert.match((await x.run('downed')).message, /Downed is off/);
  assert.equal((await x.run('respawn Ann')).outcome, 'ok');
  assert.deepEqual(respawns, ['Ann']);
});
