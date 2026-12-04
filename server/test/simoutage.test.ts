// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278: "Refuse players when the sim peer is dead, and have a recovery." SimHealth (the
// policy, on an injected clock) and the whole loop on the wire: an established world loses its
// peer, joiners are refused retryably, players inside keep their session for the grace and are
// then sent to the reconnect screen, and the supervisor's slow retry brings the peer back with no
// server restart, after which joiners get in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { EventEmitter } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { SimHealth } from '../src/core/simhealth';
import type { SimPeerDisabled } from '../src/core/simpeer';
import { onLog } from '../src/log';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir, MANIFEST } from './helpers';

function clockHealth(over: Partial<ConstructorParameters<typeof SimHealth>[0]> = {}) {
  let t = 5_000_000;
  const h = new SimHealth({
    expected: () => true, refuseJoinsAfterMs: 120_000, outageGraceMs: 300_000, exitAfterMs: 3_600_000,
    refusalLogEveryMs: 60_000, now: () => t, ...over,
  });
  return { h, advance: (ms: number) => { t += ms; }, now: () => t };
}
const disabled = (now: number, kind: SimPeerDisabled['kind'] = 'crash_loop'): SimPeerDisabled =>
  ({ reason: kind === 'misconfig' ? 'BAD_PROTO: x' : 'crash loop: 5 early exits in a row', kind, since: now, attempts: 0, retryAt: now + 60_000 });

test('SimHealth: a short restart admits joiners; past refuseJoinsAfter (or disabled) they are refused', () => {
  const { h, advance, now } = clockHealth();
  h.update(false, undefined);
  assert.equal(h.state, 'starting');
  h.update(true, undefined);
  assert.equal(h.state, 'up');
  assert.equal(h.refusal(), undefined);
  h.update(false, undefined); // the peer died
  assert.equal(h.state, 'restarting');
  advance(119_000);
  assert.equal(h.refusal(), undefined, 'an ordinary restart: admitted, they wait on the settle hold');
  advance(1_000);
  srcMatch(String(h.refusal()), /recovering.*automatically/);
  assert.equal(h.state, 'recovering');
  h.update(true, undefined);
  assert.equal(h.refusal(), undefined, 'simulated again: admitted');
  h.update(false, disabled(now(), 'misconfig'));
  srcMatch(String(h.refusal()), /operator/, 'a disabled peer refuses at once and says a human was alerted');
  assert.equal(h.snapshot().kind, 'misconfig');
});

test('SimHealth: one state line per change, and refusal lines rate-limited', () => {
  const { h, advance } = clockHealth({ refuseJoinsAfterMs: 0 });
  const lines: Record<string, unknown>[] = [];
  const off = onLog((e) => { if (e.event === 'sim.state' || e.event === 'sim.join_refused') lines.push(e); });
  try {
    h.update(true, undefined);
    h.update(false, undefined);
    for (let i = 0; i < 50; i++) { h.refusal(); h.noteRefused('1.2.3.4'); advance(1_000); }
    h.update(false, undefined);
    const states = lines.filter((e) => e.event === 'sim.state').map((e) => e['to']);
    assert.deepEqual(states, ['up', 'recovering'], 'not one per refusal or per tick');
    const refused = lines.filter((e) => e.event === 'sim.join_refused');
    assert.equal(refused.length, 1, '50 refusals inside a minute: one line');
    advance(10_000); h.noteRefused('1.2.3.4');
    const again = lines.filter((e) => e.event === 'sim.join_refused');
    assert.equal(again.length, 2);
    assert.equal(again[1]!['suppressed'], 49, 'the next line says how many were folded into it');
  } finally { off(); }
});

test('SimHealth: grace eviction and the last-resort exit fire once per outage', () => {
  const { h, advance } = clockHealth({ outageGraceMs: 300_000, exitAfterMs: 600_000 });
  h.update(true, undefined);
  h.update(false, undefined);
  advance(299_000); h.update(false, undefined);
  assert.equal(h.takeEviction(), false, 'inside the grace players keep their session');
  advance(1_000);
  assert.equal(h.takeEviction(), true);
  assert.equal(h.takeEviction(), false, 'once');
  assert.equal(h.takeExit(), false);
  advance(300_000);
  assert.equal(h.takeExit(), true);
  assert.equal(h.takeExit(), false, 'once: no restart storm from one process');
  h.update(true, undefined);
  h.update(false, undefined);
  advance(300_000);
  assert.equal(h.takeEviction(), true, 'a new outage gets its own eviction');
});

test('SimHealth: a world with no peer expected (test host, soak server) is never judged', () => {
  const { h, advance } = clockHealth({ expected: () => false, refuseJoinsAfterMs: 0, outageGraceMs: 1, exitAfterMs: 1 });
  h.update(false, undefined);
  advance(10_000_000);
  assert.equal(h.state, 'off');
  assert.equal(h.refusal(), undefined);
  assert.equal(h.takeEviction(), false);
  assert.equal(h.takeExit(), false);
});

// The fake engine: SIGTERM ends it, as a real stopped process would.
function fakeChild(): ChildProcess {
  const c = new EventEmitter() as unknown as ChildProcess;
  Object.assign(c, { pid: 4244, stdout: null, stderr: null,
    kill: () => { queueMicrotask(() => c.emit('exit', 0, 'SIGTERM')); return true; } });
  return c;
}

const until = async (what: string, ok: () => boolean | Promise<boolean>, ms = 20_000): Promise<void> => {
  const end = Date.now() + ms;
  while (!(await ok())) {
    if (Date.now() > end) assert.fail(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
};

test('on the wire: an established world loses its peer, refuses joiners retryably, keeps insiders for the grace, and recovers by itself', async (t) => {
  const PASS = 'peer-secret-outage';
  const dir = tmpDataDir();
  mkdirSync(join(dir, 'gamedata'), { recursive: true });
  for (const f of ['Morrowind.esm', 'Morrowind.bsa']) writeFileSync(join(dir, 'gamedata', f), 'x');
  const spawned: string[] = [];
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 32 },
      simPeer: { misconfigRetrySec: 7, outageGraceSec: 3, exitAfterUnsimulatedSec: 0 } as never },
    simPeerSpawner: (key) => { spawned.push(key); return fakeChild(); } });
  t.after(() => server.close());
  server.config.simPeer.enabled = true;
  server.config.simPeer.binary = '/bin/true';
  const events: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (/^(sim\.|simpeer\.(disabled|recovery|recovered))/.test(String(e.event))) events.push(e); }));
  const status = async () => (await (await fetch(`http://127.0.0.1:${server.port}/status`)).json()) as { sim: { state: string } };

  // Established: the supervisor's peer comes up and pins the list; a player is in.
  await until('peer spawned', () => spawned.length === 1);
  const peer = await TestClient.simPeer(server.port, PASS, 'simpeer-world');
  await until('simulated', async () => (await status()).sim.state === 'up');
  const inside = await TestClient.connect(server.port);
  t.after(() => inside.close());
  assert.ok((await inside.joinAsNew('Insider'))['playerId']);

  // The peer is refused at hello (an outdated image) and the running one dies with it.
  const bad = await TestClient.connect(server.port);
  bad.sendJson({ t: 'SessionHello', proto: 2, engineHash: '', lserVersion: 0, manifest: [], system: true, simulatesActors: true });
  assert.equal((await bad.waitJson('SessionDisconnect'))['code'], 'BAD_PROTO');
  bad.close();
  peer.close();
  await until('recovering', async () => (await status()).sim.state === 'recovering');

  // A new joiner: refused, retryable, flagged so the client keeps redialling.
  const late = await TestClient.connect(server.port);
  late.hello(MANIFEST);
  const bye = await late.waitJson('SessionDisconnect');
  assert.equal(bye['code'], 'SHUTDOWN');
  assert.equal(bye['recovering'], true);
  srcMatch(String(bye['detail']), /automatically/);
  late.close();
  // The insider is still in (a short outage keeps the session) ...
  assert.equal(inside.ws.readyState, inside.ws.OPEN, 'kept through the start of the outage');
  // ... until the grace runs out: then to the reconnect screen, retryable.
  const evicted = await inside.waitJson('SessionDisconnect', 10_000);
  assert.equal(evicted['code'], 'SHUTDOWN');
  assert.equal(evicted['recovering'], true);
  assert.ok(events.some((e) => e.event === 'sim.outage_evict'));

  // RECOVERY, no restart: after misconfigRetrySec the supervisor probes again; this time the
  // peer is the right build, says hello, and the world reopens.
  await until('recovery probe spawned', () => spawned.length === 2, 20_000);
  const back = await TestClient.connect(server.port);
  back.system = true;
  back.hello();
  await back.waitJson('SessionHelloOk');
  back.serverPassword = PASS;
  back.login('simpeer-world', PASS);
  await back.waitJson('SessionWelcome');
  back.sendJson({ t: 'SessionReady' });
  t.after(() => back.close());
  await until('up again', async () => (await status()).sim.state === 'up');
  assert.ok(events.some((e) => e.event === 'simpeer.recovered'), 'the disabled state is cleared by the hello');

  const after = await TestClient.connect(server.port);
  t.after(() => after.close());
  assert.ok((await after.joinAsNew('AfterRecovery'))['playerId'], 'a joiner gets in with no server restart');
  const states = events.filter((e) => e.event === 'sim.state').map((e) => e['to']);
  assert.deepEqual(states.slice(-2), ['recovering', 'up']);
});

test('the peerless test host (no game data, no peer) admits players and reports sim off', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  assert.ok((await c.joinAsNew('Tester'))['playerId']);
  const st = (await (await fetch(`http://127.0.0.1:${server.port}/status`)).json()) as { sim: { state: string } };
  assert.equal(st.sim.state, 'off');
});

// OT3-301 item 4: a session at the profile prompt / character picker (AUTHED, not in the world)
// is not in the world, so the grace eviction leaves it connected; ENTERING (SessionReady) during
// the outage is refused the same retryable way as joining, with a resume ticket parked so the
// client's redial comes back to the same character once the world is simulated again.
test('on the wire: entering the world from the menu during an outage is refused retryably, and resumes once it is back', async (t) => {
  const PASS = 'peer-secret-menu';
  const dir = tmpDataDir();
  mkdirSync(join(dir, 'gamedata'), { recursive: true });
  for (const f of ['Morrowind.esm', 'Morrowind.bsa']) writeFileSync(join(dir, 'gamedata', f), 'x');
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 32 },
      simPeer: { refuseJoinsAfterSec: 0, outageGraceSec: 1, exitAfterUnsimulatedSec: 0 } as never },
    simPeerSpawner: () => fakeChild() });
  t.after(() => server.close());
  server.config.simPeer.enabled = true;
  server.config.simPeer.binary = '/bin/true';
  const events: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (/^sim\./.test(String(e.event))) events.push(e); }));
  const status = async () => (await (await fetch(`http://127.0.0.1:${server.port}/status`)).json()) as { sim: { state: string } };

  const peer = await TestClient.simPeer(server.port, PASS, 'simpeer-world');
  await until('simulated', async () => (await status()).sim.state === 'up');
  const inside = await TestClient.connect(server.port);
  t.after(() => inside.close());
  await inside.joinAsNew('InWorld');
  await inside.waitEvent('PlayerList');
  // At the menu: authenticated, never sent Ready.
  const menu = await TestClient.connect(server.port);
  t.after(() => menu.close());
  menu.hello(MANIFEST);
  await menu.waitJson('SessionHelloOk');
  menu.register('AtTheMenu', 'hunter22');
  const welcome = await menu.waitJson('SessionWelcome');

  peer.close();
  await until('recovering', async () => (await status()).sim.state === 'recovering');
  const evicted = await inside.waitJson('SessionDisconnect', 10_000);
  assert.equal(evicted['recovering'], true, 'the in-world player goes to the reconnect screen after the grace');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(menu.ws.readyState, menu.ws.OPEN, 'a session at the menu is not in the world: left connected');

  menu.sendJson({ t: 'SessionReady' });
  const bye = await menu.waitJson('SessionDisconnect');
  assert.equal(bye['code'], 'SHUTDOWN');
  assert.equal(bye['recovering'], true, 'retryable: the client keeps redialling');
  srcMatch(String(bye['detail']), /automatically/);
  menu.close();

  const back = await TestClient.simPeer(server.port, PASS, 'simpeer-back'); // simPeer() registers: a fresh account
  t.after(() => back.close());
  await until('up again', async () => (await status()).sim.state === 'up');
  const redial = await TestClient.connect(server.port);
  t.after(() => redial.close());
  redial.hello(MANIFEST);
  await redial.waitJson('SessionHelloOk');
  redial.sendJson({ t: 'SessionResume', token: welcome['sessionToken'] });
  const w2 = await redial.waitJson('SessionWelcome');
  assert.ok(w2['playerId'], 'the parked ticket resumes the same session');
  redial.sendJson({ t: 'SessionReady' });
  await redial.waitEvent('PlayerList');
  assert.equal(redial.ws.readyState, redial.ws.OPEN, 'in the world, no action by the player');
});

// OT3-301 item 5: the operator alert fires ONCE per outage after alertAfterMs of recovering, and
// ONE recovery line follows it; an outage that never reached the alert says nothing on recovery.
test('SimHealth: one sim.outage_alert after alertAfterMs recovering, one sim.outage_recovered after it', () => {
  const { h, advance } = clockHealth({ refuseJoinsAfterMs: 120_000, alertAfterMs: 600_000, region: 'east' });
  const lines: Record<string, unknown>[] = [];
  const off = onLog((e) => { if (e.event === 'sim.outage_alert' || e.event === 'sim.outage_recovered') lines.push(e); });
  try {
    h.update(true, undefined);
    h.update(false, undefined);
    for (let i = 0; i < 60; i++) { advance(10_000); h.update(false, undefined); } // 600 s down, 480 s recovering
    assert.equal(lines.length, 0, 'not before alertAfterMs of RECOVERING (the restart window does not count)');
    for (let i = 0; i < 60; i++) { advance(10_000); h.update(false, undefined); }
    assert.deepEqual(lines.map((e) => e.event), ['sim.outage_alert'], 'once, however long it lasts');
    assert.equal(lines[0]!['region'], 'east');
    h.update(true, undefined);
    h.update(true, undefined);
    assert.deepEqual(lines.map((e) => e.event), ['sim.outage_alert', 'sim.outage_recovered']);
    // A short outage: recovering briefly, back before the alert: silent both ways.
    h.update(false, undefined); advance(130_000); h.update(false, undefined); h.update(true, undefined);
    assert.equal(lines.length, 2);
  } finally { off(); }
});
