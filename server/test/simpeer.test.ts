// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Phase H4: the sim-peer supervisor. Driven with a FAKE spawner and an injected clock, so
// the reaper — the part that decides whether per-session peers are affordable or an OOM —
// is asserted directly instead of by waiting minutes for a real engine to idle out.
import test from 'node:test';
// The peer's only credential; an empty [server].password refuses every system connection.
const PEER_PASS = 'peer-secret-1';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { SimPeerSupervisor, peerAccountName, type SimPeerSettings } from '../src/core/simpeer';
import { onLog } from '../src/log';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

class FakeChild extends EventEmitter {
  killed: string[] = [];
  pid = 4242;
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  kill(sig: string): boolean {
    this.killed.push(sig);
    // A real SIGTERM'd process exits; the supervisor's bookkeeping depends on that.
    queueMicrotask(() => this.emit('exit', 0, sig));
    return true;
  }
}

const SETTINGS: SimPeerSettings = {
  enabled: true,
  binary: '/fake/openmw',
  configDir: '/fake/cfg',
  userDataDir: '/fake/user',
  startCell: 'Seyda Neen',
  maxPeers: 2,
  idleReapMs: 60_000,
  startTimeoutMs: 120_000,
  restartBackoffMs: 15_000,
};

// A process exit is asynchronous in reality and in the fake, so a test that asserts on
// post-exit bookkeeping must yield first. Asserting synchronously would be asserting on a
// timing the OS does not offer.
const tick = () => new Promise((r) => setImmediate(r));

function harness(over: Partial<SimPeerSettings> = {}, onLine?: (text: string) => void) {
  const spawned: { key: string; env: NodeJS.ProcessEnv; args: string[]; child: FakeChild }[] = [];
  let clock = 1_000_000;
  const sup = new SimPeerSupervisor({
    settings: { ...SETTINGS, ...over },
    ...(onLine ? { onLine } : {}),
    wsUrl: () => 'ws://127.0.0.1:9/ws',
    password: 'pw',
    now: () => clock,
    spawner: (key, env, args) => {
      const child = new FakeChild();
      spawned.push({ key, env, args, child });
      return child as unknown as ChildProcess;
    },
  });
  return { sup, spawned, advance: (ms: number) => { clock += ms; } };
}

test('sim peer: spawned with the flags that make it a headless system client', () => {
  const { sup, spawned } = harness();
  sup.ensure('world');
  assert.equal(spawned.length, 1);
  const { env, args } = spawned[0]!;
  // These three are the whole contract with the engine; a typo in any of them produces a
  // peer that renders, or one that shows up in the player list, and both are silent.
  assert.equal(env.OPENMW_HEADLESS, '1', 'must not render');
  assert.equal(env.OPENMW_MP_SYSTEM, '1', 'must be invisible as a participant');
  assert.equal(env.OPENMW_MP_URL, 'ws://127.0.0.1:9/ws', 'must dial back into this server');
  assert.ok(args.includes('--replace'), 'must isolate its config from any user openmw.cfg');
});

test('sim peer: ensure is idempotent — humans arriving repeatedly do not fork engines', () => {
  const { sup, spawned } = harness();
  sup.ensure('world');
  sup.ensure('world');
  sup.ensure('world');
  assert.equal(spawned.length, 1, 'one peer per world, not one per join');
  assert.equal(sup.running, 1);
});

// MULTI-PEER COVERAGE. This is a multiplayer server: players are routinely in different cells,
// and a peer only ticks actors within 7168 units of where it stands against an 8192-wide cell.
// SPILL-VALVE MACHINERY. The live server runs ONE peer covering every occupied cell
// (server.ts simPeerPass); the supervisor's multi-key support is kept as the spill valve if
// the scale ramp ever demands more than one process. This pins that the machinery works.
test('sim peer: several keyed engines can run at once (spill valve)', () => {
  const { sup, spawned } = harness();
  // Cold starts are SERIALISED (one retail data load at a time), so the second cell starts on
  // the next pass rather than alongside the first. Both still get an engine, which is the
  // property this test is about; noteHello stands in for the first peer finishing its load.
  sup.ensure('-2,-9', { cellKey: '-2,-9', x: 1, y: 2, z: 3 });
  sup.noteHello('-2,-9');
  sup.ensure('0,-9', { cellKey: '0,-9', x: 4, y: 5, z: 6 });
  assert.equal(spawned.length, 2, 'two occupied cells need two engines');
  // Each boots INTO its own cell (--start), which is what makes it simulate that cell rather
  // than merely load it.
  const started = spawned.map((sp) => sp.args[sp.args.indexOf('--start') + 1]);
  assert.deepEqual(started.sort(), ['-2,-9', '0,-9']);
  assert.deepEqual(sup.keys().sort(), ['-2,-9', '0,-9']);
});

// A cell key is not a legal account name -- '-2,-9' carries a comma, interiors carry spaces --
// but the peer still has to log in, and the server has to map the connected system player BACK
// to the cell it covers in order to send it the right anchor and grant it the right authority.
// Getting this wrong is silent: the peer connects, matches nothing, and simulates nowhere.
test('sim peer: the account name is legal and maps back to its cell', () => {
  const { sup, spawned } = harness();
  sup.ensure('-2,-9', { cellKey: '-2,-9', x: 0, y: 0, z: 0 });
  const name = spawned[0]!.env.OPENMW_MP_NAME!;
  assert.ok(!/[^A-Za-z0-9_-]/.test(name), `account name must be charset-legal, got ${name}`);
  assert.equal(name, peerAccountName('-2,-9'));
  assert.equal(sup.keyOfAccount(name), '-2,-9', 'must resolve back to the cell it simulates');
});

test('sim peer: an interior gets a legal name too, and still maps back', () => {
  const { sup, spawned } = harness();
  sup.ensure('Balmora, Council Club', { cellKey: 'Balmora, Council Club', x: 0, y: 0, z: 0 });
  const name = spawned[0]!.env.OPENMW_MP_NAME!;
  assert.ok(!/[^A-Za-z0-9_-]/.test(name), `got ${name}`);
  assert.equal(sup.keyOfAccount(name), 'Balmora, Council Club');
});

// A CAPPED PEER IS A BROKEN CELL, NOT SHED LOAD. Every occupied cell needs its own engine to
// be simulated at all, so refusing one hands that player frozen NPCs and melee that never
// lands while every health check still reads green. maxPeers = 0 means unlimited and is the
// shipped default; capacity is meant to run out at world CREATION, which refuses visibly.
test('sim peer: maxPeers 0 means unlimited (spill valve sizing)', () => {
  const { sup, spawned } = harness({ maxPeers: 0 });
  const cells = ['-2,-9', '-1,-9', '0,-9', '1,-9', '2,-9', 'Balmora, Council Club'];
  // Cold starts are serialised -- one retail data load at a time -- so this drives the queue the
  // way the supervisor's own caller does: each pass starts the next cell once the previous peer
  // has reported hello. The property under test is that NO CELL IS LEFT WITHOUT ONE, which is
  // about coverage and not about how many engines may load simultaneously.
  for (const c of cells) {
    sup.ensure(c, { cellKey: c, x: 0, y: 0, z: 0 });
    sup.noteHello(c);
  }
  assert.equal(spawned.length, cells.length, 'no cell may be left without a simulator');
  assert.deepEqual(sup.keys().sort(), [...cells].sort());
});

test('sim peer: the cap is enforced, and refusing is not a crash', () => {
  const { sup, spawned } = harness({ maxPeers: 2 });
  sup.ensure('a');
  sup.noteHello('a');
  sup.ensure('b');
  sup.noteHello('b');
  sup.ensure('c');
  sup.noteHello('c'); // over the cap
  assert.equal(spawned.length, 2, 'the third world gets no peer');
  assert.equal(sup.running, 2);
  // Refusal must be survivable: that world falls back to client authority, which still works.
  assert.ok(!sup.has('c'));
});

test('sim peer: an idle world is reaped, a busy one is not', async () => {
  const { sup, spawned, advance } = harness();
  sup.ensure('busy');
  sup.noteHello('busy');
  sup.ensure('idle');
  sup.noteHello('idle');
  sup.markIdle('idle');

  advance(30_000); // less than idleReapMs
  sup.sweep();
  assert.equal(sup.running, 2, 'nothing is reaped before its deadline');

  advance(31_000); // now past 60s idle
  sup.sweep();
  await tick(); // the reaped child's exit lands on the next turn
  assert.equal(sup.running, 1, 'the idle world is reaped');
  assert.ok(sup.has('busy'), 'the busy world keeps its peer');
  assert.deepEqual(spawned[1]!.child.killed, ['SIGTERM'],
    'reaped cleanly, so the server releases authority through the normal leave path');
});

test('sim peer: a player returning before the deadline cancels the reap', async () => {
  const { sup, advance } = harness();
  sup.ensure('world');
  sup.markIdle('world');
  advance(50_000);
  sup.ensure('world'); // someone came back
  advance(30_000); // would have been past the ORIGINAL deadline (50s + 30s > 60s)
  sup.sweep();
  await tick(); // without this the assertion reads state before any kill could land, and
                // passes even when the cancel is removed — verified by negative control.
  assert.equal(sup.running, 1, 'the reap must be cancelled, not merely delayed');
});

test('sim peer: a crash backs off instead of hot-looping', () => {
  const { sup, spawned, advance } = harness();
  sup.ensure('world');
  spawned[0]!.child.emit('exit', 1, null); // crashed, not stopped
  assert.equal(sup.running, 0);

  sup.ensure('world'); // immediate retry
  assert.equal(spawned.length, 1, 'a crashed peer is not respawned immediately');

  advance(15_001); // past restartBackoffMs
  sup.ensure('world');
  assert.equal(spawned.length, 2, 'but it does come back after the backoff');
});

test('sim peer: disabled means nothing is ever spawned', () => {
  const { sup, spawned } = harness({ enabled: false });
  sup.ensure('world');
  assert.equal(spawned.length, 0, 'a self-hoster without game data must be unaffected');
  assert.equal(sup.running, 0);
});

test('sim peer: a stale exit cannot reap the peer that replaced it', async () => {
  const { sup, spawned, advance } = harness();
  sup.ensure('world');
  const first = spawned[0]!.child;
  sup.stop('world');
  await tick(); // let the stop actually complete before starting a replacement
  advance(20_000); // past the backoff so ensure() may start a fresh one
  sup.ensure('world');
  assert.equal(spawned.length, 2, 'a new peer started');
  // The OLD process's exit event arrives late (kill() already queued one; fire another).
  first.emit('exit', 0, 'SIGTERM');
  await tick();
  assert.equal(sup.running, 1, "a dead peer's exit must not delete its successor");
  assert.ok(sup.has('world'));
});

test('sim peer: its account is ephemeral — no player doc is ever written', async () => {
  const { startServer } = await import('../src/server');
  const { TestClient, tmpDataDir, listPlayerDocKeys } = await import('./helpers');
  const { existsSync, readdirSync } = await import('node:fs');
  const { join } = await import('node:path');

  const dir = tmpDataDir();
  const server = await startServer({ requireGameData: false, configOverride: { server: { password: PEER_PASS } }, dataDir: dir, port: 0, host: '127.0.0.1' });
  try {
    const peer = await TestClient.connect(server.port);
    peer.system = true;
    peer.serverPassword = PEER_PASS;
    await peer.joinAsNew('simpeer_world');
    peer.sendCellChange('5,5', 1, 2, 3); // the kind of update that would normally persist
    await peer.waitEvent('ActorAuthorityGrant', () => true, 5000);

    const human = await TestClient.connect(server.port);
    const { welcome } = await human.joinAsNew('realplayer');
    const humanCharId = welcome['characterId'] as string; // docs are keyed by character id
    human.sendCellChange('5,5', 1, 2, 3);
    await new Promise((r) => setTimeout(r, 200));

    await server.flush();
    const files = listPlayerDocKeys(dir);
    assert.ok(!files.some((f: string) => f.startsWith('simpeer_world')),
      `a sim peer must leave no player doc, found: ${files.join(', ')}`);
    // Control: the HUMAN in the same run is still persisted, so this proves the peer is
    // excluded rather than persistence being broken outright.
    assert.ok(files.includes(humanCharId),
      `a real player must still be persisted, found: ${files.join(', ')}`);
    peer.ws.close();
    human.ws.close();
  } finally {
    await server.close();
  }
});

test('sim peer: a content refusal is not a crash to retry at the crash cadence', async () => {
  // The live bug this fixes: a peer whose data disagrees with the world is refused at hello,
  // exits, and restartBackoffMs respawns it forever at ~360 MB a time — while players sit
  // with frozen NPCs and only a `warn` explains it. Retrying cannot fix a misconfiguration.
  const { sup, spawned, advance } = harness();
  sup.ensure('world');
  assert.equal(spawned.length, 1);

  sup.disablePermanently('BAD_CONTENT: your game is missing Tribunal.esm');
  await tick();
  assert.equal(sup.running, 0, 'the running peer is stopped');
  srcMatch(String(sup.disabledReason), /Tribunal\.esm/,
    'the reason is kept so an operator can see WHY simulation is off');

  // OT3-278: not never -- but not on the crash backoff either (misconfigRetrySec, 900 s default).
  advance(60_000);
  sup.ensure('world');
  sup.ensure('world');
  assert.equal(spawned.length, 1, 'a refused peer is not respawned at the crash cadence');
});

test('sim peer: one wedged before hello is reaped, one that reported hello is not', async () => {
  // Without a start deadline a peer that never comes up sits there indefinitely holding
  // ~360 MB: the idle reaper only counts players, and the crash backoff only fires on an
  // EXIT that never arrives.
  const { sup, spawned, advance } = harness({ startTimeoutMs: 30_000 });
  // Cold starts are serialised, so 'healthy' is started FIRST and reaches hello; only then does
  // 'wedged' get its slot. Same end state -- one peer up, one stuck before hello -- reached the
  // way the supervisor now actually gets there.
  sup.ensure('healthy');
  sup.noteHello('healthy'); // only this one reaches hello
  sup.ensure('wedged');
  assert.equal(spawned.length, 2);

  advance(10_000);
  sup.sweep();
  await tick();
  assert.equal(sup.running, 2, 'nothing is reaped before the deadline');

  advance(21_000); // past 30s since start
  sup.sweep();
  await tick();
  assert.ok(sup.has('healthy'), 'a peer that reported hello is left alone');
  assert.ok(!sup.has('wedged'), 'a peer that never reached hello is stopped');
});

// ---------------------------------------------------------------- cold-start serialisation
//
// Peers are one per OCCUPIED CELL, so a player crossing a few cells asks for several at once. A
// peer loading retail data reaches hello in ~11 s alone; several contend for disk and CPU and
// take far longer, and the sweeper SIGKILLs any that has not said hello inside startTimeoutMs.
// They therefore die seconds before they would have been ready, the cell is left with no
// authority, and the next pass starts the same race again.
//
// Observed live, not theorised: `simpeer.start_timeout waitedMs=120577` next to
// `simpeer.crashed signal=SIGKILL`, then `cells_unsimulated` for the cell the player stood in.
// To the player that is enemies aggroing and then freezing, and melee that never lands.
test('simpeer: only one peer cold-starts at a time', () => {
  const { sup, spawned } = harness({ maxPeers: 0 });

  sup.ensure('0,0');
  assert.equal(spawned.length, 1, 'the first cell starts immediately');

  // A second occupied cell while the first is still starting must WAIT, not pile on.
  sup.ensure('0,-9');
  assert.equal(spawned.length, 1, 'a second cold start must be deferred, not run concurrently');

  // Once the first is ready, the queue moves.
  sup.noteHello('0,0');
  sup.ensure('0,-9');
  assert.equal(spawned.length, 2, 'the deferred cell starts once the first peer is ready');
});

// NEGATIVE CONTROL. Deferral must be temporary — a cell that waited has to start on a later
// pass, or this trades a thrash for a permanent coverage hole, which is strictly worse: the
// player gets frozen NPCs either way but nothing ever recovers.
test('simpeer: a deferred cell is not forgotten', () => {
  const { sup, spawned } = harness({ maxPeers: 0 });
  sup.ensure('0,0');
  sup.ensure('1,1');
  assert.equal(spawned.length, 1);
  sup.noteHello('0,0');
  sup.ensure('1,1');   // the caller's next beat
  assert.equal(spawned.length, 2, 'the retry must succeed rather than stay blocked');
});

// THE ENGINE IGNORES SIGTERM. Measured in the harness on 2026-09-02 and again on 2026-09-04
// (six ~360 MB peers from finished scenarios still running an hour later). A child that only
// dies on SIGKILL is therefore the realistic one; the three tests below hold the supervisor to
// what production actually needs from it.
function ignoresTerm(child: FakeChild): void {
  child.kill = (sig: string) => {
    child.killed.push(sig);
    if (sig === 'SIGKILL') queueMicrotask(() => child.emit('exit', null, 'SIGKILL'));
    return true;
  };
}
const withShortGrace = async (fn: () => Promise<void>): Promise<void> => {
  const was = SimPeerSupervisor.STOP_GRACE_MS;
  SimPeerSupervisor.STOP_GRACE_MS = 20;
  try { await fn(); } finally { SimPeerSupervisor.STOP_GRACE_MS = was; }
};
const settle = () => new Promise((r) => setTimeout(r, 80)); // past the 20 ms grace, plus the exit turn

test('sim peer: a peer that ignores SIGTERM is SIGKILLed after the grace', () => withShortGrace(async () => {
  const { sup, spawned } = harness();
  sup.ensure('world');
  ignoresTerm(spawned[0]!.child);
  sup.stop('world');
  assert.deepEqual(spawned[0]!.child.killed, ['SIGTERM'], 'TERM first: a clean leave is still the preferred path');
  assert.equal(sup.running, 1, 'still bookkept until it actually exits');
  await settle();
  assert.deepEqual(spawned[0]!.child.killed, ['SIGTERM', 'SIGKILL']);
  assert.equal(sup.running, 0, 'the exit handler ran, so the entry is gone');
}));

test('sim peer: a reaped zombie does not block the world from ever getting a peer again', () => withShortGrace(async () => {
  // The production shape of the bug: idle reap -> SIGTERM ignored -> entry stuck as
  // `stopping` -> ensure() sees "existing" and returns -> that world never gets a peer again,
  // and the zombie counts against maxPeers for everyone else.
  const { sup, spawned, advance } = harness();
  sup.ensure('world');
  sup.noteHello('world');
  ignoresTerm(spawned[0]!.child);
  sup.markIdle('world');
  advance(61_000);
  sup.sweep(); // reaps: SIGTERM, which this engine ignores
  sup.ensure('world'); // a player is back before anything exited
  assert.equal(spawned.length, 1, 'while the old one is still alive there is nothing to do but wait');
  await settle(); // ... the escalation fires and the zombie exits
  advance(20_000); // clear any crash backoff, as a real return would
  sup.ensure('world');
  assert.equal(spawned.length, 2, 'once the zombie is gone the world gets a fresh peer');
}));

test('sim peer: shutdown SIGKILLs outright -- nobody is left to receive a clean leave', async () => {
  const { sup, spawned } = harness();
  sup.ensure('a');
  sup.noteHello('a'); // only one peer STARTS at a time; 'b' is refused until 'a' is up
  sup.ensure('b');
  ignoresTerm(spawned[0]!.child);
  sup.stopAll();
  assert.deepEqual(spawned[0]!.child.killed, ['SIGKILL']);
  assert.deepEqual(spawned[1]!.child.killed, ['SIGKILL']);
  await tick();
  assert.equal(sup.running, 0, 'a server that has exited leaves no engine behind');
});

// THE PEER'S HOME MUST BE SOMEWHERE IT CAN WRITE.
//
// 1.3.2 correctly made the entrypoint drop privileges, so the server no longer runs as root.
// The peer inherits process.env, and OpenMW resolves its user data path from HOME
// (files/linuxpath.cpp -> ~/.local/share/openmw) BEFORE it reads a line of config — so an
// inherited HOME=/root killed it on startup, every time:
//
//   Fatal error: filesystem error: status: Permission denied [/root/.local/share/openmw/data]
//
// It respawned and died in a loop, and none of that reaches a player: the world is up, they
// join it, and they sit on "waiting for the world to be simulated" for ever with no NPCs,
// because a cell only gets an authority holder when a peer takes it. The server reports itself
// healthy throughout, which is why it shipped. The deploy gate can only see a peer that
// actually spawns; this is the check that sees the environment itself.
test('sim peer: HOME points at a directory this process owns, never the inherited one', () => {
  const before = process.env.HOME;
  process.env.HOME = '/root';           // what the container hands us after the privilege drop
  try {
    const { sup, spawned } = harness();
    sup.ensure('world');
    const { env } = spawned[0]!;
    assert.notEqual(env.HOME, '/root',
      'the peer must not inherit a HOME it cannot write: OpenMW resolves its data path from it'
      + ' before reading any config, and dies on startup');
    assert.equal(env.HOME, '/fake/cfg',
      "the peer's HOME must be the config directory this server just wrote its openmw.cfg into");
  } finally {
    if (before === undefined) delete process.env.HOME; else process.env.HOME = before;
  }
});

// Backlog 327: a peer that dies inside its start window over and over is a crash LOOP, and a
// flat 15 s backoff meant a full retail load per cycle for ever. Each early death doubles the
// wait; the fifth disables the peer and says why.
test('sim peer: consecutive early crashes escalate the backoff and then disable the peer', () => {
  const { sup, spawned, advance } = harness();
  const waits: number[] = [];
  for (let i = 0; i < 4; i++) {
    sup.ensure('world');
    assert.equal(spawned.length, i + 1, `spawn ${i + 1}`);
    spawned[i]!.child.emit('exit', 1, null); // crashed a moment after spawn
    const expected = SimPeerSupervisor.CRASH_BACKOFF_MS[i]!;
    advance(expected - 1);
    sup.ensure('world');
    assert.equal(spawned.length, i + 1, `still blocked ${expected - 1} ms after crash ${i + 1}`);
    advance(1);
    waits.push(expected);
  }
  assert.deepEqual(waits, [15_000, 30_000, 60_000, 120_000]);
  sup.ensure('world');
  spawned[4]!.child.emit('exit', 1, null);
  sup.ensure('world');
  assert.equal(spawned.length, 5, 'the fifth early crash disables the peer');
  srcMatch(sup.disabledReason ?? '', /crash loop/);
  assert.equal(sup.disabledState?.kind, 'crash_loop');
});

// Finding 617: with several peers (cluster slots, regions, a warm spare) one that crash-loops took every
// healthy one down with it: the whole world stood still because one slot could not start.
test('sim peer: one peer in a crash loop never stops the healthy ones; it is retried alone (finding 617)', async () => {
  const { sup, spawned, advance } = harness();
  sup.ensure('c0');
  sup.noteHello('c0');
  const spawnedAs = (from: number) => spawned.length - from;
  for (let i = 0; i < 7; i++) {
    const before = spawned.length;
    advance(300_000); // the longest backoff
    sup.ensure('c0');
    sup.ensure('c1');
    assert.equal(spawnedAs(before), 1, `crash ${i}: only c1 is started again`);
    spawned.at(-1)!.child.emit('exit', 1, null);
    await tick();
    assert.equal(sup.disabledReason, undefined, `crash ${i}: the supervisor stays on while c0 runs`);
    assert.ok(sup.has('c0'), `crash ${i}: c0 keeps running`);
    assert.deepEqual(spawned[0]!.child.killed, [], `crash ${i}: c0 is not told to stop`);
    sup.ensure('c1');
    assert.equal(spawnedAs(before), 1, `crash ${i}: c1 waits out its backoff`);
  }
  // The last healthy peer gone too, and c1 dies once more: that is the outage of before.
  spawned[0]!.child.emit('exit', 1, null);
  advance(300_000);
  sup.ensure('c1');
  spawned.at(-1)!.child.emit('exit', 1, null);
  assert.equal(sup.disabledState?.kind, 'crash_loop', 'with no healthy peer left the slow recovery takes over');
});

// OT3-278: "disabled" is not permanent. A crash loop is retried on a capped exponential backoff,
// one full start + hello at a time, for ever; the first hello clears it.
test('sim peer: a crash-looped peer is retried with capped backoff and recovers on hello', async () => {
  const { sup, spawned, advance } = harness({ recoverRetryMinSec: 60, recoverRetryMaxSec: 240 });
  const events: Record<string, unknown>[] = [];
  const off = onLog((e) => { if (String(e.event).startsWith('simpeer.')) events.push(e); });
  try {
    sup.disablePermanently('crash loop: 5 early exits in a row');
    const gaps: number[] = [];
    for (let attempt = 1; attempt <= 5; attempt++) {
      const before = spawned.length;
      let waited = 0;
      while (spawned.length === before) { advance(1_000); waited += 1_000; sup.ensure('world'); sup.ensure('spare'); }
      gaps.push(waited);
      assert.equal(spawned.length, before + 1, `attempt ${attempt}: ONE probe, not one per key`);
      spawned.at(-1)!.child.emit('exit', 1, null); // the probe died too
    }
    assert.deepEqual(gaps, [60_000, 60_000, 120_000, 240_000, 240_000], 'doubling, capped at recoverRetryMaxSec');
    assert.ok(sup.disabledReason, 'still disabled after failed probes');
    while (spawned.length === 5) { advance(1_000); sup.ensure('world'); }
    sup.noteHello('world');
    assert.equal(sup.disabledReason, undefined, 'a successful hello clears the disabled state');
    assert.ok(events.some((e) => e.event === 'simpeer.recovered'), 'the recovery is logged');
    sup.ensure('spare');
    assert.equal(spawned.length, 7, 'with the outage over the other keys start again as usual');
  } finally { off(); }
});

test('sim peer: a hello refusal (misconfig) retries slowly, never hot-loops, and names the fix', async () => {
  const { sup, spawned, advance } = harness({ misconfigRetrySec: 900 });
  const events: Record<string, unknown>[] = [];
  const off = onLog((e) => { if (e.event === 'simpeer.disabled' || e.event === 'simpeer.recovery_failed') events.push(e); });
  try {
    sup.ensure('world');
    sup.disablePermanently('BAD_PROTO: unsupported protocol version 2 (server speaks 3)');
    await tick();
    for (let s = 0; s < 899; s++) { advance(1_000); sup.ensure('world'); }
    assert.equal(spawned.length, 1, 'nothing respawned inside misconfigRetrySec');
    advance(1_000); sup.ensure('world');
    assert.equal(spawned.length, 2, 'one slow retry after misconfigRetrySec');
    sup.disablePermanently('BAD_PROTO: unsupported protocol version 2 (server speaks 3)'); // refused again
    await tick();
    for (let s = 0; s < 899; s++) { advance(1_000); sup.ensure('world'); }
    assert.equal(spawned.length, 2, 'still slow after a second refusal');
    assert.equal(sup.disabledState?.kind, 'misconfig');
    srcMatch(String(events[0]?.['operator']), /protocol/, 'the log says what the operator must fix');
    assert.equal(events[0]?.['event'], 'simpeer.disabled');
    assert.equal(events[1]?.['event'], 'simpeer.recovery_failed', 'one line per change, not a second "disabled"');
  } finally { off(); }
});

test('sim peer: a recovery probe that hangs before hello is not retried at once', async () => {
  const { sup, spawned, advance } = harness({ recoverRetryMinSec: 60 });
  sup.disablePermanently('crash loop: 5 early exits in a row');
  advance(60_000); sup.ensure('world');
  assert.equal(spawned.length, 1);
  advance(SETTINGS.startTimeoutMs); sup.sweep(); // wedged: reaped by the start timeout
  await tick();
  assert.equal(sup.running, 0);
  sup.ensure('world');
  assert.equal(spawned.length, 1, 'the next probe waits its backoff even though the reaped one reported nothing');
});

test('sim peer: a peer that outlived its start window resets the streak', () => {
  const { sup, spawned, advance } = harness();
  sup.ensure('world');
  spawned[0]!.child.emit('exit', 1, null);
  advance(15_000);
  sup.ensure('world');
  advance(SETTINGS.startTimeoutMs + 61_000); // ran for a long time: a real peer, not a loop
  spawned[1]!.child.emit('exit', 1, null);
  advance(15_000);
  sup.ensure('world');
  assert.equal(spawned.length, 3, 'a late crash goes back to the first backoff tier');
});

// Finding 867: the backoff is for a peer that dies while starting. One that had run for hours was made to wait
// just as long, and the world stood still for everybody 15 s more than it takes to load.
test('sim peer: one that had been running is started again at once; if it then dies while starting, it backs off', () => {
  const { sup, spawned, advance } = harness();
  sup.ensure('world');
  sup.noteHello('world');
  advance(SETTINGS.startTimeoutMs + 3_600_000);
  spawned[0]!.child.emit('exit', null, 'SIGKILL'); // out of memory, say
  advance(1_000);
  sup.ensure('world');
  assert.equal(spawned.length, 2, 'the world waits for the load, not for a timer');
  spawned[1]!.child.emit('exit', 1, null);
  advance(14_000);
  sup.ensure('world');
  assert.equal(spawned.length, 2, 'this one never came up: the first wait');
  advance(1_001);
  sup.ensure('world');
  assert.equal(spawned.length, 3);
});

// A spawn that fails asynchronously (ENOENT on a configured binary) emits `error` and never
// `exit`; the entry used to stay in `peers` with no helloAt and the supervisor wedged.
test('sim peer: a child error drops the entry and backs off instead of wedging', () => {
  const { sup, spawned, advance } = harness();
  sup.ensure('world');
  spawned[0]!.child.emit('error', new Error('spawn ENOENT'));
  assert.equal(sup.running, 0, 'the entry is gone');
  sup.ensure('world');
  assert.equal(spawned.length, 1, 'and the crash backoff applies');
  advance(15_000);
  sup.ensure('world');
  assert.equal(spawned.length, 2, 'then it retries');
});

// Backlog 329: a per-actor-per-frame Lua error is the same line thousands of times; forwarding
// each one starved the tick and rotated the log away. Identical lines within a second collapse
// to one line plus one count.
test('sim peer: 10k identical stderr lines within a second become a handful of log calls', async () => {
  const { sup, spawned } = harness();
  const seen: unknown[] = [];
  const off = onLog((e) => { if (e.event === 'simpeer.output') seen.push(e); });
  try {
    sup.ensure('world');
    const err = spawned[0]!.child.stderr;
    const line = 'Lua error: attempt to index a nil value (actors.lua:1)' + String.fromCharCode(10);
    err.emit('data', Buffer.from(line.repeat(5000)));
    err.emit('data', Buffer.from(line.repeat(5000)));
    assert.equal(seen.length, 1, 'the first occurrence goes out at once, the rest are counted');
    spawned[0]!.child.emit('exit', 0, 'SIGTERM'); // flushes the counter
    await tick();
    assert.equal(seen.length, 2, 'one summary line for the repeats');
    assert.equal((seen[1] as { times: number }).times, 9999);
  } finally { off(); }
});

// OT3-288: the script range gate is switchable without a rebuild. The env is always set, so the
// peer never guesses: '1' by default (and for scriptRangeGate = true), '0' when it is off.
test('sim peer: [simPeer].scriptRangeGate reaches the spawner as OPENMW_MP_SCRIPT_RANGE_GATE', () => {
  for (const [over, want] of [[{}, '1'], [{ scriptRangeGate: true }, '1'], [{ scriptRangeGate: false }, '0']] as const) {
    const { sup, spawned } = harness(over);
    sup.ensure('world');
    assert.equal(spawned[0]!.env.OPENMW_MP_SCRIPT_RANGE_GATE, want, JSON.stringify(over));
  }
});

// OT3-278: the harness's per-swing triage lines ride at debug on a real server (core/triage.ts),
// so at the default info level they never reach the log; other "[mp]" lines still do.
// OT3-1078: except a SAMPLE of the hit rolls (one per HIT_ROLL_SAMPLE_MS) and the doc-stats line:
// live had 125 of 127 blows miss and not one roll in the log to say why.
test('sim peer: triage-only [mp] lines are debug unless triage diagnostics are on', async () => {
  const { setTriageDiagnostics, resetTriageSampling } = await import('../src/core/triage');
  resetTriageSampling();
  const NL = String.fromCharCode(10);
  const lines = '[mp] avatar hit roll: chance=80 skill=longblade=5 fatigue=1/1 weapon=w victim=v' + NL
    + '[mp] avatar doc stats: skills=27 longblade=100 level=3' + NL
    + '[mp] OnDeath watch +1s fargoth: valid=true' + NL
    + '[mp] party level 3' + NL;
  for (const on of [false, true]) {
    setTriageDiagnostics(on);
    const { sup, spawned } = harness();
    const seen: string[] = [];
    const off = onLog((e) => { if (e.event === 'simpeer.output') seen.push(String((e as { text?: unknown }).text)); });
    try {
      sup.ensure('world');
      spawned[0]!.child.stdout.emit('data', Buffer.from(lines));
    } finally { off(); setTriageDiagnostics(false); }
    assert.equal(seen.length, on ? 4 : 3, `diagnostics ${on ? 'on' : 'off'}: ${seen.join(' | ')}`);
    assert.ok(seen.some((t) => t.includes('party level')));
    assert.ok(seen.some((t) => t.includes('avatar hit roll')), 'a hit roll reaches the log');
    assert.ok(seen.some((t) => t.includes('avatar doc stats')), 'the doc stats reach the log');
    assert.equal(seen.some((t) => t.includes('OnDeath watch')), on, 'OnDeath watch only with diagnostics');
  }
});

test('OT3-1078: the peer hit-roll lines are sampled at info, one per HIT_ROLL_SAMPLE_MS', async () => {
  const { peerTriageLevel, resetTriageSampling, setTriageDiagnostics, HIT_ROLL_SAMPLE_MS } = await import('../src/core/triage');
  setTriageDiagnostics(false);
  resetTriageSampling();
  const roll = '[mp] avatar hit roll: chance=6 skill="HandToHand"=5 fatigue=158/160 weapon=none victim="imperial guard"';
  assert.equal(peerTriageLevel(roll, 10_000), 'info', 'the first roll is sampled');
  assert.equal(peerTriageLevel(roll.replace('6', '7'), 10_500), 'debug', 'the next within the window is not');
  assert.equal(peerTriageLevel(roll, 10_000 + HIT_ROLL_SAMPLE_MS), 'info', 'the next window samples again');
  assert.equal(peerTriageLevel('[mp] avatar doc stats: skills=27 longblade=5 level=1', 10_001), 'info');
  assert.equal(peerTriageLevel('[mp] OnDeath watch +1s fargoth: valid=true', 10_001), 'debug');
  setTriageDiagnostics(true);
  try { assert.equal(peerTriageLevel(roll, 10_002), 'info', 'diagnostics on: every roll'); } finally { setTriageDiagnostics(false); resetTriageSampling(); }
});

// OT3-1086: the combat counters see EVERY peer line, the ones the per-second dedupe folds and the
// debug-level rolls included: a per-player count built from the log would undercount both.
test('OT3-1086: onLine is handed every peer line, repeats and debug-level lines included', () => {
  const NL = String.fromCharCode(10);
  const got: string[] = [];
  const { sup, spawned } = harness({}, (t) => got.push(t));
  sup.ensure('world');
  const blow = '[mp] avatar blow: strength=0.5 success=0 victim="rat" -> applied by=#4';
  spawned[0]!.child.stdout.emit('data', Buffer.from(blow + NL + blow + NL + '  ' + NL + '[mp] avatar hit roll: chance=9 skill="LongBlade"=5 fatigue=1/1 weapon=w victim="rat" by=#4' + NL));
  assert.deepEqual(got, [blow, blow, '[mp] avatar hit roll: chance=9 skill="LongBlade"=5 fatigue=1/1 weapon=w victim="rat" by=#4']);
});

// OT3-478: the threat-lite target rule is switchable without a rebuild, always set like the gate.
test('sim peer: finding 1970: with "idlegestures" on the [fx] off list the peer hears it as OPENMW_MP_IDLE_STANDS=0', () => {
  for (const [over, want] of [[{}, '1'], [{ idleStands: true }, '1'], [{ idleStands: false }, '0']] as const) {
    const { sup, spawned } = harness(over);
    sup.ensure('world');
    assert.equal(spawned[0]!.env.OPENMW_MP_IDLE_STANDS, want, JSON.stringify(over));
  }
  srcMatch(readFileSync(join(import.meta.dirname, '..', 'src', 'server.ts'), 'utf8'), /Object\.assign\(config\.simPeer, \{ idleStands: !config\.fx\.off\.includes\('idlegestures'\) \}\)/);
});

test('sim peer: [simPeer].threatRule reaches the spawner as OPENMW_MP_THREAT', () => {
  for (const [over, want] of [[{}, '1'], [{ threatRule: true }, '1'], [{ threatRule: false }, '0']] as const) {
    const { sup, spawned } = harness(over);
    sup.ensure('world');
    assert.equal(spawned[0]!.env.OPENMW_MP_THREAT, want, JSON.stringify(over));
  }
});
