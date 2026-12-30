// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-159: the playtest-day staff drill (docs/PLAYTEST-OPS.md). Each staff command added for an
// incident the per-character world can produce, driven through Admin.exec (rank, outrank, the
// audit row) against the real module it acts on.
import { tmpDir } from './tmpdirs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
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
  const audit = new AdminAudit(tmpDir('staff-drill-'));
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
  srcMatch(list.message, /down #1 Ann @Seyda Neen bleed 45 s/);

  const rev = await x.run('downed revive Ann');
  assert.equal(rev.outcome, 'ok', rev.message);
  assert.equal(x.d.isDowned(ann!.id), false);
  const res = x.dsent.find((e) => e.to === 'Ann' && e.name === 'PlayerResurrect');
  assert.equal(res?.body.standUp, true);
  assert.equal(res?.body.hp, 20);
  assert.ok(x.d.isProtected(ann!.id), 'a staff revive keeps the usual protection window');
  srcMatch((await x.run('downed unprotect Ann')).message, /Lifted Ann's revive protection/);
  assert.equal(x.d.isProtected(ann!.id), false);
  assert.equal((await x.run('downed revive Ann')).outcome, 'error', 'not downed: an error, not a fake success');

  x.tick(60_000);
  assert.equal(x.d.onDeath(ann!), 'down');
  const sp = await x.run('respawn Ann stuck under the bridge');
  assert.equal(sp.outcome, 'ok', sp.message);
  srcMatch(sp.message, /Ended Ann's down; respawning them/);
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
  srcMatch((await x.run('downed')).message, /parked \(offline\) Bob \[bob#1\]/);
  const off = await x.run('respawn bob#1');
  assert.equal(off.outcome, 'ok', off.message);
  srcMatch(off.message, /Dropped Bob's parked down; their next login is an ordinary one/);
  srcNoMatch((await x.run('downed')).message, /parked/);
  const gone = await x.run('respawn gone#1');
  assert.equal(gone.outcome, 'error');
  srcMatch(gone.message, /offline with no parked down/);
});

test('downed off: /downed says so, /respawn still respawns through the plain path', async () => {
  const respawns: string[] = [];
  const x = staffRig({ respawn: (p: Player) => respawns.push(p.name) });
  srcMatch((await x.run('downed')).message, /Downed is off/);
  assert.equal((await x.run('respawn Ann')).outcome, 'ok');
  assert.deepEqual(respawns, ['Ann']);
});

// ----------------------------------------------------------------------------- 4. forks

import { PhaseForks, type ForkDeps, type ForkPlayer } from '../src/phase/fork';
import { peerKeyOf, type CellFacts } from '../src/phase/facts';

function forkRig() {
  const CELL = 'Seyda Neen';
  const facts = new Map<string, Record<string, CellFacts>>();
  const fplayers = new Map<number, ForkPlayer>([[1, { id: 1, charId: 'ann#1', cellKey: CELL }], [2, { id: 2, charId: 'bob#1', cellKey: CELL }]]);
  const variants = new Map<string, 'live' | 'dead'>();
  const keyOf = (c: string) => peerKeyOf(facts.get(c)?.[CELL]);
  const deps: ForkDeps = {
    player: (id) => fplayers.get(id), online: () => fplayers.values(),
    facts: (c, cell) => facts.get(c)?.[cell], allFacts: (c) => facts.get(c),
    writeFacts: (cs, cell, ref, fact) => {
      for (const c of cs) {
        const all = facts.get(c) ?? {};
        const cf = { ...(all[cell] ?? {}) };
        if (fact) cf[ref] = fact; else delete cf[ref];
        all[cell] = cf; facts.set(c, all);
      }
      return true;
    },
    keyOf, wantedKeyOf: keyOf, hasRoom: () => true,
    requestVariant: (cell, ref, phase) => { variants.set(`${cell}|${ref}|${phase}`, 'live'); return { ok: true }; },
    retireVariant: (cell, ref, phase) => variants.delete(`${cell}|${ref}|${phase}`),
    variantState: (cell, ref, phase) => variants.get(`${cell}|${ref}|${phase}`),
    isStory: (r) => r === 'fargoth', licensed: () => true,
  };
  const forks = new PhaseForks(deps);
  return { forks, facts, variants, CELL };
}

test('forks: /forks lists a running private fight by player or cell; /forks end retires the copy and clears the fork facts', async () => {
  const f = forkRig();
  assert.equal(f.forks.request({ cellKey: f.CELL, refKey: 'c:50:1', recordId: 'Fargoth', playerId: 1 }), 'forked');
  const x = staffRig({ forks: f.forks });
  const list = await x.run('forks Ann');
  srcMatch(list.message, /^[0-9a-f]{12} @Seyda Neen \d+ s, members Ann; fargoth live$/);
  assert.equal((await x.run('forks Bob')).message, 'No running fork for "Bob".');
  const id = list.message.slice(0, 12);
  assert.equal((await x.run(`forks end ${id}`)).outcome, 'error', 'a reason is required');
  const end = await x.run(`forks end ${id} -- copy stuck in a wall`);
  assert.equal(end.outcome, 'ok', end.message);
  srcMatch(end.message, /1 fighting copy back to the world, 0 dead for its 1 member/);
  assert.equal(f.variants.size, 0, 'the copy is retired on the peer');
  assert.deepEqual(f.facts.get('ann#1')?.[f.CELL], {}, 'the forked fact is gone: Ann sees (and the others see Ann) in the base world again');
  assert.equal(f.forks.size, 0);
  const row = x.rows().find((r) => r.cmd === 'forks');
  assert.equal(row?.targetKey, `fork#${id}`);
  assert.equal(row?.reason, 'copy stuck in a wall');
  assert.equal((await x.run(`forks end ${id} -- again`)).outcome, 'error');
  assert.equal((await x.run('forks')).message, 'No private fights running.');
});

test('forks: ending a fork whose copy already died leaves it dead for the members', async () => {
  const f = forkRig();
  f.forks.request({ cellKey: f.CELL, refKey: 'c:50:1', recordId: 'Fargoth', playerId: 1 });
  f.forks.request({ cellKey: f.CELL, refKey: 'c:51:1', recordId: 'fargoth', playerId: 1 });
  const fork = f.forks.all()[0]!;
  assert.equal(fork.actors.size, 2);
  f.forks.onDeath({ cellKey: f.CELL, refKey: 'c:50:1', phase: fork.phase } as never);
  const x = staffRig({ forks: f.forks });
  const end = await x.run(`forks end ${fork.id} -- second copy never fought`);
  srcMatch(end.message, /1 fighting copy back to the world, 1 dead/);
  assert.deepEqual(f.facts.get('ann#1')?.[f.CELL], { 'c:50:1': { t: 'dead' } });
});

// ----------------------------------------------------------------------------- 3. shared ref state

import { WorldState } from '../src/core/worldstate';
import { CellStore } from '../src/persist/cellstore';
import { Roster } from '../src/core/players';
import { tmpDataDir } from './helpers';

test('refstate: shows a leaked shared death/disable with who wrote it; clear (rank 2) drops both and keeps a script reveal', async () => {
  const cells = new CellStore(tmpDataDir());
  await cells.ready();
  const world = new WorldState(new Roster(), cells);
  const CELL = 'Seyda Neen';
  const doc = await cells.get(CELL);
  (doc.actorDeaths ??= {})['c:50:1'] = { deathNo: 1, atH: 10, reset: true };
  (doc.enabled ??= {})['c:50:1'] = false;
  doc.enabled['c:51:1'] = true;
  const peer = { name: 'simpeer', charId: 'peer', system: true } as unknown as Player;
  (world as unknown as { noteRefWriter(...a: unknown[]): void }).noteRefWriter(CELL, 'c:50:1', 'death', peer, 7);
  const x = staffRig({ refs: world });
  const show = await x.run('refstate X c:50:1');
  srcMatch(show.message, /alive, as the content files say/, 'another cell: nothing there');
  const real = await x.admin.execRec(x.staff, 'refstate', [CELL, 'c:50:1']);
  srcMatch(real.message, /DEAD for everyone \(unique, stands again 2 h after\), DISABLED for everyone/);
  srcMatch(real.message, /death sent by simpeer \[\(sim peer\)\], killer #7/);

  const low = await x.admin.execRec(x.staff, 'refstate', [CELL, 'c:50:1', 'clear', '--', 'leak']);
  assert.equal(low.outcome, 'refused', 'a rank-1 moderator reads, an admin clears');
  const admin = { ...x.staff, rank: 2 } as Player;
  const clr = await x.admin.execRec(admin, 'refstate', [CELL, 'c:50:1', 'clear', '--', 'Fargoth dead for all']);
  assert.equal(clr.outcome, 'ok', clr.message);
  srcMatch(clr.message, /Cleared the shared death and the shared disable of c:50:1/);
  const after = await cells.get(CELL);
  assert.equal(after.actorDeaths?.['c:50:1'], undefined);
  assert.equal(after.enabled?.['c:50:1'], undefined);
  assert.equal(after.enabled?.['c:51:1'], true);
  const none = await x.admin.execRec(admin, 'refstate', [CELL, 'c:51:1', 'clear', '--', 'x']);
  srcMatch(none.message, /nothing changed/);
  const row = x.rows().find((r) => r.cmd === 'refstate' && r.outcome === 'ok' && r.reason === 'Fargoth dead for all');
  assert.equal(row?.fields?.wasDead, true);
  assert.equal(row?.targetKey, `${CELL}|c:50:1`);
});

// ----------------------------------------------------------------------------- 1. stuck

test('send: a dashboard operator (no body) moves one player to another or to the respawn point, live, audited', async () => {
  const x = staffRig({ chars: { safePoint: () => ({ cellKey: '-2,-9', x: 1, y: 2, z: 3 }), resolve: async () => undefined, edit: () => {} } });
  const dash = { ...x.staff, id: -1, cellKey: undefined, pose: undefined } as unknown as Player;
  const r = await x.admin.execRec(dash, 'send', ['Ann', 'Bob', 'fell', 'through', 'the', 'floor']);
  assert.equal(r.outcome, 'ok', r.message);
  const tp = x.sent.find((e) => e.to === 'Ann' && e.name === 'AdminTeleport');
  assert.deepEqual(tp?.body, { cellKey: 'Seyda Neen', x: 20, y: 2, z: 3 });
  assert.ok(x.sent.some((e) => e.to === 'Ann' && e.name === 'ChatMessage' && /moving you to Bob/.test(String(e.body.text))));
  const home = await x.admin.execRec(dash, 'send', ['Bob', '@respawn']);
  srcMatch(home.message, /Teleporting Bob to the respawn point \(-2,-9\)/);
  assert.deepEqual(x.sent.filter((e) => e.name === 'AdminTeleport').at(-1)?.body, { cellKey: '-2,-9', x: 1, y: 2, z: 3 });
  assert.equal((await x.admin.execRec(dash, 'send', ['Ann', 'Nobody'])).outcome, 'error');
  assert.equal((await x.admin.execRec(dash, 'send', ['Ann', 'ann'])).outcome, 'error');
  const row = x.rows().find((e) => e.cmd === 'send' && e.outcome === 'ok' && e.targetName === 'Ann');
  assert.equal(row?.reason, 'fell through the floor');
});

// ----------------------------------------------------------------------------- 2. one character's quest

test('quest: the read filters by quest id and shows the character\'s story globals', async () => {
  const journal: Record<string, number> = { ms_fargothring: 100, a1_1_findspymaster: 10 };
  for (let i = 0; i < 45; i++) journal[`zz_q${String(i).padStart(2, '0')}`] = i;
  const x = staffRig({ questRepair: { inspect: () => ({ journal, globals: { ms_fargoth_ring: 1 } }), setStage: () => true, clearSpawnCooldowns: () => {} } });
  assert.equal((await x.run('quest Ann fargoth')).message, 'ms_fargothring = 100');
  assert.equal((await x.run('quest Ann globals')).message, 'ms_fargoth_ring = 1');
  srcMatch((await x.run('quest Ann')).message, /\(\+7 more; add a quest id filter/);
  srcMatch((await x.run('quest Ann nope')).message, /no journal entry matching "nope"/);
});

// ----------------------------------------------------------------------------- 6. items

test('items: /inventory reads the saved record with the item-source tally; /takeitem removes a dupe and ledgers it', async () => {
  const docs: Record<string, { inventory: { id: string; n: number }[] }> = {
    'ann#1': { inventory: [{ id: 'gold_001', n: 50 }, { id: 'Daedric_Dagger', n: 3 }, { id: 'daedric_dagger', n: 1 }] },
  };
  const ledger: unknown[] = [];
  const disconnects: string[] = [];
  const x = staffRig({
    ledger: (e: unknown) => ledger.push(e),
    itemSourceOf: () => ({ unexplained: 2, unexplainedItems: 4, likely: 0, explained: 9 }),
    chars: { resolve: async () => undefined, edit: (k: string, fn: (d: unknown) => void) => fn(docs[k]), doc: async (k: string) => docs[k],
      safePoint: () => ({ cellKey: 'x', x: 0, y: 0, z: 0 }) },
  });
  x.players[0]!.peer.disconnect = (() => disconnects.push('Ann')) as never;
  const inv = await x.run('inventory Ann dagger');
  srcMatch(inv.message, /^Ann \[ann#1\] online .*: 2 stack\(s\); item sources: 2 unexplained \(4 items\), 0 likely, 9 explained\n {2}peer bars: none reported .*\n {2}peer items: none reported\n {2}Daedric_Dagger x3\n {2}daedric_dagger x1$/);
  const admin = { ...x.staff, rank: 2 } as Player;
  const r = await x.admin.execRec(admin, 'takeitem', ['Ann', 'daedric_dagger', '3', 'duplicated', 'by', 'a', 'trade', 'bug']);
  assert.equal(r.outcome, 'ok', r.message);
  assert.equal(r.message, 'Removed 3x daedric_dagger from Ann; gone on their next login.');
  assert.deepEqual(docs['ann#1']!.inventory, [{ id: 'gold_001', n: 50 }, { id: 'daedric_dagger', n: 1 }]);
  assert.deepEqual(disconnects, ['Ann'], 'online: disconnected first so the client cannot write the dupe back');
  assert.equal((ledger[0] as { a: { gave: unknown } }).a.gave instanceof Array, true);
  const allOf = await x.admin.execRec(admin, 'takeitem', ['Ann', 'daedric_dagger', 'all', 'rest of it']);
  srcMatch(allOf.message, /Removed 1x/);
  assert.equal((await x.admin.execRec(admin, 'takeitem', ['Ann', 'daedric_dagger', '1', 'none left'])).outcome, 'error');
  assert.equal((await x.run('takeitem Ann gold_001 1 x')).outcome, 'refused', 'rank 2, like /restoreitem');
  assert.equal(x.rows().find((e) => e.cmd === 'takeitem' && e.outcome === 'ok')?.fields?.count, 1);
});

test('OT3-3623: /deathcount sets one actor\'s count for one character; the old value is audited', async () => {
  const docs: Record<string, { kills?: Record<string, number> }> = { 'ann#1': { kills: { Huleeya: 1, mudcrab: 4 } }, 'bare#1': {} };
  const disconnects: string[] = [];
  const x = staffRig({ chars: { resolve: async (w: string) => (docs[w] ? w : undefined), edit: (k: string, fn: (d: unknown) => void) => fn(docs[k]),
    doc: async (k: string) => docs[k], safePoint: () => ({ cellKey: 'x', x: 0, y: 0, z: 0 }) } });
  x.players[0]!.peer.disconnect = (() => disconnects.push('Ann')) as never;
  const admin = { ...x.staff, rank: 2 } as Player;
  const run = (...args: string[]) => x.admin.execRec(admin, 'deathcount', args);
  const r = await run('Ann', 'huleeya', '0', 'a', 'friend', 'did', 'it');
  assert.equal(r.message, 'Ann: huleeya is counted dead 0 time(s) now (was 1); it holds from their next login.');
  assert.deepEqual([docs['ann#1']!.kills, disconnects], [{ mudcrab: 4 }, ['Ann']]);
  assert.equal((await run('bare#1', 'Huleeya', '1', 'theirs')).outcome, 'ok');
  assert.deepEqual(docs['bare#1']!.kills, { huleeya: 1 });
  for (const bad of ['-1', '101', 'x', '1.5']) assert.equal((await run('Ann', 'mudcrab', bad, 'why')).outcome, 'error', bad);
  assert.equal((await run('Ann', 'mudcrab', '1')).outcome, 'error', 'a reason is asked for');
  assert.equal((await x.run('deathcount Ann mudcrab 1 x')).outcome, 'refused', 'rank 2, like /takeitem');
  assert.deepEqual(docs['ann#1']!.kills, { mudcrab: 4 });
  assert.equal(x.rows().find((e) => e.cmd === 'deathcount' && e.outcome === 'ok' && e.fields?.count === 0)?.fields?.was, 1);
});

// ----------------------------------------------------------------------------- 9. server-wide

test('live: the owner changes max players, registration and probation hours in memory; audited with before/after', async () => {
  const cfg = { server: { maxPlayers: 30 }, login: { allowRegistration: true }, limits: { probationHours: 24 } };
  const x = staffRig({ liveConfig: cfg });
  const owner = { ...x.staff, rank: 3 } as Player;
  assert.equal((await x.run('live maxPlayers 40')).outcome, 'refused', 'owner only, like the settings page');
  assert.equal((await x.admin.execRec(owner, 'live', [])).message, 'Live: maxPlayers 30, registration open, probationHours 24.');
  assert.equal((await x.admin.execRec(owner, 'live', ['maxPlayers', '40'])).outcome, 'ok');
  assert.equal((await x.admin.execRec(owner, 'live', ['registration', 'closed'])).outcome, 'ok');
  assert.equal((await x.admin.execRec(owner, 'live', ['probationHours', '0'])).outcome, 'ok');
  assert.deepEqual(cfg, { server: { maxPlayers: 40 }, login: { allowRegistration: false }, limits: { probationHours: 0 } });
  assert.equal((await x.admin.execRec(owner, 'live', ['downed', 'on'])).outcome, 'error', 'downed is built at boot: not live');
  const row = x.rows().find((e) => e.cmd === 'live' && e.targetKey === 'live:maxPlayers' && e.outcome === 'ok');
  assert.equal(row?.fields?.before, 30);
});

test('live: finding 2152: the owner sees who waits for a new area, and lets them in without a restart', async () => {
  const cfg = { server: { maxPlayers: 256 }, login: { allowRegistration: true }, limits: { probationHours: 0 }, simPeer: { admitHeldCellsPerPeer: 72 } as { admitHeldCellsPerPeer?: number; admitMaxWaitMin?: number } };
  const x = staffRig({ liveConfig: cfg, valve: { waiting: () => [{ name: 'Bo', cellKey: '20,20', waitedSec: 1_510 }, { name: 'Cy', cellKey: null, waitedSec: 5 }] } });
  const owner = { ...x.staff, rank: 3 } as Player;
  assert.equal((await x.admin.execRec(owner, 'live', [])).message, 'Live: maxPlayers 256, registration open, probationHours 0, admitCells 72, admitMaxWaitMin 0.'
    + ' 2 waiting because their place would be a new area: Bo (20,20, 25 min), Cy (no place yet, 0 min).');
  assert.equal((await x.admin.execRec(owner, 'live', ['admitMaxWaitMin', '15'])).outcome, 'ok');
  assert.equal((await x.admin.execRec(owner, 'live', ['admitCells', '100'])).outcome, 'ok');
  assert.deepEqual(cfg.simPeer, { admitHeldCellsPerPeer: 100, admitMaxWaitMin: 15 });
  for (const bad of [undefined, '-1', 'x', '1.5']) assert.equal((await x.admin.execRec(owner, 'live', ['admitCells', ...(bad ? [bad] : [])])).outcome, 'error', String(bad));
  const off = staffRig({ liveConfig: { ...cfg, simPeer: {} } });
  assert.notEqual((await off.admin.execRec(owner, 'live', ['admitCells', '100'])).outcome, 'ok', 'off at boot: a restart');
});

// ----------------------------------------------------------------------------- 7. griefing

import { PvpConsent } from '../src/core/pvp-consent';

test('pvpoff: ends a duel and drops the flag, and the flag stays off for the cooldown', async () => {
  const told: string[] = [];
  let x: ReturnType<typeof staffRig> | undefined;
  const pvp = new PvpConsent({ findByName: (n) => x!.players.find((p) => p.name === n), byId: (id) => x!.players.find((p) => p.id === id),
    tell: (p, t) => told.push(`${p.name}: ${t.text}`), now: () => 1_000_000 });
  x = staffRig({ pvp });
  const [ann, bob] = x.players;
  pvp.handleEvent(ann!, 'DuelRequest', new Map([['name', 'Bob']]));
  pvp.handleEvent(bob!, 'DuelRequest', new Map([['name', 'Ann']]));
  assert.equal(pvp.consent(ann!.id, bob!.id), 'duel');
  const r = await x.run('pvpoff Ann spawn camping');
  assert.equal(r.outcome, 'ok', r.message);
  srcMatch(r.message, /^Ann: duel ended, no flag/);
  assert.equal(pvp.consent(ann!.id, bob!.id), undefined);
  ann!.cellKey = 'Balmora, Temple';
  pvp.handleEvent(ann!, 'PvpFlag', new Map([['state', 'on']]));
  srcMatch(told.at(-1)!, /changed your PvP flag recently/, 'the cooldown restarted');
});

// ----------------------------------------------------------------------------- 9/10. logs for a bug report

import { log, enableFileLog, logWindow } from '../src/log';
import { writeFileSync, mkdirSync } from 'node:fs';

test('logWindow: a time window and one character across the current file and its rotations', async () => {
  const dir = tmpDataDir();
  mkdirSync(join(dir, 'logs'), { recursive: true });
  const line = (ts: string, event: string, f: Record<string, unknown>) => JSON.stringify({ ts, level: 'info', event, ...f });
  writeFileSync(join(dir, 'logs', 'server.log.1'), [
    line('2020-01-02T18:00:00.000Z', 'phase.fork', { charId: 'ann#1' }),
    line('2020-01-02T18:05:00.000Z', 'phase.fork', { charId: 'bob#1' }), ''].join('\n'));
  writeFileSync(join(dir, 'logs', 'server.log'), line('2020-01-02T18:10:00.000Z', 'quest.peer_journal_unattributed', { charId: 'ann#1' }) + '\n');
  // Fixed past dates: the line logged below is stamped with the real clock and must fall outside the
  // window. With today's date in the fixtures this test failed for anyone running it between 17:59
  // and 18:30 UTC on 2026-11-16 (a production image build did).
  enableFileLog(dir);
  log('info', 'test.after', { charId: 'ann#1' });
  const win = await logWindow({ since: Date.parse('2020-01-02T17:59:00Z'), until: Date.parse('2020-01-02T18:30:00Z'), text: 'ann#1' });
  assert.deepEqual(win.map((e) => e.event), ['phase.fork', 'quest.peer_journal_unattributed'], 'oldest first, rotations included, the window and the text both apply');
  assert.deepEqual((await logWindow({ filter: 'phase.', limit: 1 })).map((e) => (e as unknown as { charId: string }).charId), ['bob#1'], 'the newest within the limit');
});

test('list: staff see account, character key, party, a down and a private fight per player', async () => {
  const x = staffRig({
    partyOf: (id: number) => (id === 1 ? [2] : id === 2 ? [1] : []),
    downed: { staffList: () => ({ down: [{ id: 2, name: 'Bob', cellKey: 'x', bleedMs: 1, downs: 1 }], parked: [], owed: [], protectedIds: [] }) },
    forks: { all: () => [{ id: 'f00d', members: ['ann#1'] }] },
  });
  const out = (await x.run('list')).message.split('\n');
  assert.deepEqual(out, ['#1 Ann (ann ann#1) [player] Seyda Neen party: Bob fork f00d', '#2 Bob (bob bob#1) [player] Seyda Neen party: Ann DOWNED']);
  const player = { ...x.staff, rank: 0 } as Player;
  assert.equal((await x.admin.execRec(player, 'list', [])).message, '#1 Ann [player] Seyda Neen\n#2 Bob [player] Seyda Neen');
});

// OT3-323: the clear reaches the SIM PEER too. The peer holds the cell (often from far away, so it
// is not "near"); WorldState.hears() lets a holder hear every cell relay, so it is sent the same
// ObjectEnabled { enabled, revive } as the players and stands its own copy up in place
// (objects.lua reviveBody -> mp.resurrect; actors.lua's revive edge then sends ActorRevive).
test('refstate clear: the sim peer holding the cell is sent ObjectEnabled with revive, like the players in range', async () => {
  const cells = new CellStore(tmpDataDir());
  await cells.ready();
  const roster = new Roster();
  const world = new WorldState(roster, cells);
  const CELL = '-2,-9';
  const got: { who: string; name: string; body: Record<string, unknown> }[] = [];
  const mk = (id: number, name: string, cellKey: string | undefined, system = false) => {
    const p = { id, name, charId: `${name}#1`, cellKey, inWorld: true, ...(system ? { system: true } : {}),
      peer: { sendEvent: (n: string, b: Record<string, unknown>) => got.push({ who: name, name: n, body: b }) } } as unknown as Player;
    roster.interest.add(p);
    return p;
  };
  const peer = mk(50, 'simpeer', 'Vivec, Arena', true); // stands in another cell, holds CELL
  mk(1, 'Ann', CELL);
  mk(2, 'Far', '10,10');
  (world as unknown as { authority: { holderOf(c: string): number | undefined } }).authority.holderOf = (c) => (c === CELL ? peer.id : undefined);
  const doc = await cells.get(CELL);
  (doc.actorDeaths ??= {})['c:50:1'] = { deathNo: 1, atH: 10, reset: true };
  (doc.enabled ??= {})['c:60:1'] = false;
  assert.deepEqual(await world.staffClearRef(CELL, 'c:50:1', 'Adm'), { wasDead: true, wasDisabled: false });
  const dead = got.filter((e) => e.name === 'ObjectEnabled');
  assert.deepEqual(dead.map((e) => e.who).sort(), ['Ann', 'simpeer'], 'the holder peer and the player in range; not a player far away');
  for (const e of dead) assert.equal(e.body.revive, true);
  assert.equal(dead[0]!.body.enabled, true);
  got.length = 0;
  await world.staffClearRef(CELL, 'c:60:1', 'Adm');
  const peerGot = got.find((e) => e.who === 'simpeer');
  assert.equal(peerGot?.body.enabled, true, 'a disable-only clear re-enables the peer\'s copy');
  assert.equal(peerGot?.body.revive, undefined, 'and carries no revive');
});

// OT3-323: the two fixes most likely mid-playtest, without the disconnect.
test('quest set live: the journal moves on the online client (JournalEntry regress), no disconnect; a loading client falls back to the kick', async () => {
  const docs: Record<string, { journal?: Record<string, number> }> = { 'ann#1': { journal: { ms_fargothring: 100 } }, 'bob#1': {} };
  const disconnects: string[] = [];
  const x = staffRig({
    questRepair: { inspect: () => ({ journal: {}, globals: {} }), setStage: () => true, clearSpawnCooldowns: () => {} },
    chars: { resolve: async () => undefined, edit: (k: string, fn: (d: unknown) => void) => fn(docs[k]), safePoint: () => ({ cellKey: 'x', x: 0, y: 0, z: 0 }) },
  });
  for (const p of x.players) p.peer.disconnect = (() => disconnects.push(p.name)) as never;
  x.players[0]!.journalSyncAt = Date.now();
  const r = await x.run('quest set Ann ms_fargothring 10 live');
  assert.equal(r.outcome, 'ok', r.message);
  srcMatch(r.message, /to 10 live, no disconnect/);
  assert.deepEqual(disconnects, []);
  assert.equal(docs['ann#1']!.journal!.ms_fargothring, 10, 'the server doc (what arbitrates the echo) moved first');
  const je = x.sent.find((e) => e.to === 'Ann' && e.name === 'JournalEntry');
  assert.deepEqual(je?.body, { questId: 'ms_fargothring', index: 10, regress: true }, 'regress: the client sets the stage down and caches it, so it echoes 10, not 100');
  assert.equal(x.rows().find((e) => e.cmd === 'quest')?.fields?.live, true);
  // Bob never got his JournalSync (still loading): the disconnect path, said so.
  const fb = await x.run('quest set Bob ms_fargothring 10 live');
  assert.equal(fb.outcome, 'ok', fb.message);
  srcMatch(fb.message, /still loading .* disconnected instead/);
  assert.deepEqual(disconnects, ['Bob']);
  assert.equal(x.sent.filter((e) => e.name === 'JournalEntry').length, 1);
  assert.equal((await x.run('quest set Ann q 1 live live')).outcome, 'error', 'a flag twice is a usage error');
  assert.equal((await x.run('quest set Ann q 1 effects live')).outcome, 'error', 'effects without the tables: unavailable, as before');
});

test('restoreitem live: AdminGive to the online player, ledgered and credited as staff, no disconnect; offline falls back to the disk edit', async () => {
  const docs: Record<string, { inventory: { id: string; n: number }[] }> = { 'bob#1': { inventory: [] } };
  const ledger: { reason: string }[] = [];
  const disconnects: string[] = [];
  const x = staffRig({
    ledger: (e: { reason: string }) => ledger.push(e),
    chars: { resolve: async (w: string) => (w === 'bob#1' ? w : undefined), byName: () => undefined, nameOf: () => 'Bob', edit: (k: string, fn: (d: unknown) => void) => fn(docs[k]), safePoint: () => ({ cellKey: 'x', x: 0, y: 0, z: 0 }) },
  }, ['Ann']);
  x.players[0]!.peer.disconnect = (() => disconnects.push('Ann')) as never;
  const admin = { ...x.staff, rank: 2 } as Player;
  const r = await x.admin.execRec(admin, 'restoreitem', ['Ann', 'Daedric_Dagger', '2', 'live', 'lost', 'in', 'a', 'trade']);
  assert.equal(r.outcome, 'ok', r.message);
  srcMatch(r.message, /back to Ann live, no disconnect/);
  assert.deepEqual(disconnects, []);
  assert.deepEqual(x.sent.find((e) => e.name === 'AdminGive')?.body.recordId, 'daedric_dagger');
  srcMatch(ledger[0]!.reason, /restore by Mod: lost in a trade/);
  const row = x.rows().find((e) => e.cmd === 'restoreitem')!;
  assert.equal(row.reason, 'lost in a trade');
  assert.equal(row.fields?.live, true);
  const off = await x.admin.execRec(admin, 'restoreitem', ['bob#1', 'iron_dagger', '1', 'live', 'crash']);
  srcMatch(off.message, /offline: edited on disk\. Restored 1x iron_dagger/);
  assert.deepEqual(docs['bob#1']!.inventory, [{ id: 'iron_dagger', n: 1 }]);
});

// OT3-323: [rules] downed switched live. OFF resolves every down as a revive (nobody loses
// anything to a rule change); ON only when every client in the world has the downed screen.
test('live rules.downed: off stands every downed player up and drops parked downs; on is refused while a client lacks the flags', async () => {
  const x = downedRig();
  const [ann, bob] = x.players;
  const cfg = { server: { maxPlayers: 30 }, login: { allowRegistration: true }, limits: { probationHours: 24 }, rules: { downed: true } };
  const rr = staffRig({ liveConfig: cfg, downedSwitch: x.d }, []);
  rr.players.push(...x.players);
  const owner = { ...rr.staff, rank: 3 } as Player;
  assert.equal(x.d.onDeath(ann!), 'down');
  assert.equal(x.d.onDeath(bob!), 'down');
  x.d.onDisconnect(bob!.id); // Bob's down is parked against his character
  rr.players.splice(1, 1);
  const off = await rr.admin.execRec(owner, 'live', ['rules.downed', 'off']);
  assert.equal(off.outcome, 'ok', off.message);
  srcMatch(off.message, /Stood up 1 downed player\(s\) where they lay \(Ann\).*dropped 1 parked down/);
  assert.equal(cfg.rules.downed, false, 'the plugins read the rule at use time: later deaths are plain');
  assert.equal(x.d.isDowned(ann!.id), false);
  assert.ok(x.d.isProtected(ann!.id), 'stood up with the protection window, as a revive');
  assert.equal(x.d.staffList().parked.length, 0);
  assert.deepEqual(x.respawns, [], 'nobody was sent to the respawn point');
  assert.equal(rr.rows().find((e) => e.cmd === 'live' && e.outcome === 'ok')?.fields?.revived, 1);
  assert.equal((await rr.admin.execRec(owner, 'live', ['rules.downed', 'off'])).outcome, 'error', 'already off');
  // Ann joined with the flags; a newcomer while it was off did not.
  ann!.downedFlags = true;
  const late = { ...ann!, id: 7, name: 'Late', charId: 'late#1', downedFlags: false } as Player;
  rr.players.push(late);
  const on = await rr.admin.execRec(owner, 'live', ['rules.downed', 'on']);
  assert.equal(on.outcome, 'error');
  srcMatch(on.message, /1 player\(s\) joined while downed was off \(Late\)/);
  rr.players.pop();
  const on2 = await rr.admin.execRec(owner, 'live', ['rules.downed', 'on']);
  assert.equal(on2.outcome, 'ok', on2.message);
  assert.equal(cfg.rules.downed, true);
  // Off at boot: no module, restart only.
  const none = staffRig({ liveConfig: { ...cfg, rules: { downed: false } } });
  srcMatch((await none.admin.execRec(owner, 'live', ['rules.downed', 'on'])).message, /needs the Settings page and a restart/);
});

test('forks: /forks lists private escorts beside fights and /forks end ends one (home, or `here`), audited', async () => {
  const ended: string[] = [];
  const escorts = {
    all: () => [{ id: 'e5c0', home: '-3,-2', refKey: 'c:777:0', cellKey: '-3,-1', members: ['ann#1'], since: Date.now() - 5000, awaySince: Date.now() - 2000 }],
    staffEnd: (id: string, _by: string, here: boolean) => { if (id !== 'e5c0') return undefined; ended.push(`${id}:${here}`); return { cellKey: '-3,-1', home: '-3,-2', members: 1, at: here ? '-3,-1' : '-3,-2' }; },
  };
  const x = staffRig({ escorts });
  srcMatch((await x.run('forks Ann')).message, /^e5c0 ESCORT c:777:0 \(home -3,-2\) @-3,-1 5 s, members Ann; nobody near for 2 s$/);
  srcMatch((await x.run('forks -3,-2')).message, /ESCORT/, 'by its home cell too');
  srcMatch((await x.run('list')).message, /fork e5c0/);
  assert.equal((await x.run('forks end e5c0 -- x')).outcome, 'ok');
  const h = await x.run('forks end e5c0 here -- stuck on a rock');
  srcMatch(h.message, /NPC is standing in -3,-1/);
  assert.deepEqual(ended, ['e5c0:false', 'e5c0:true']);
  assert.equal(x.rows().find((e) => e.cmd === 'forks' && e.outcome === 'ok')?.fields?.escort, true);
  assert.equal((await x.run('forks end f00d -- x')).outcome, 'error', 'no such id');
  assert.equal((await x.run('forks end e5c0 there -- x')).outcome, 'error');
});
