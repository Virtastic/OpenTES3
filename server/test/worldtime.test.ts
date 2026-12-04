// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// M7 world state: the server-owned clock (broadcast, rest-for-everyone, restart), the
// per-region weather authority (claim/handoff/dormancy, mirroring the M4 cell
// invariants), server-issued custom records (ack ordering, peer + late-joiner sync,
// restart), operator cell resets (schedule fires and survives a restart), map sharing
// under the [sharing] toggle, and server-pushed GUI routing including a disconnect
// mid-dialog that must not leak a pending promise.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import type { DeepPartial, Config } from '../src/config';
import { TestClient, tmpDataDir } from './helpers';
import { SocialStore } from '../src/core/socialstore';
import { MAX_NEW_REGIONS_PER_ACCOUNT } from '../src/core/weather';

interface TimeBody { gameHour: number; day: number; month: number; year: number; timeScale: number }

// timeScale 0 freezes the free-running clock: every test that asserts on a calendar
// value wants the ONLY mover to be an explicit advance.
async function boot(t: { after(fn: () => unknown): void }, override?: DeepPartial<Config>, dataDir = tmpDataDir()) {
  const configOverride: DeepPartial<Config> = {
    ...override,
    time: { scale: 0, ...override?.time },
    // Most tests here rest as plain players; the staff gate (OT3-53) has its own test.
    rules: { timeSkip: 'anyone', ...override?.rules },
    // Every test client dials from 127.0.0.1; a starved limiter fails later subtests
    // for reasons that have nothing to do with what they assert.
    limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60, ...override?.limits },
  };
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride });
  t.after(() => server.close());
  return { server, dataDir };
}

async function join(server: RunningServer, name: string) {
  const c = await TestClient.connect(server.port);
  const { playerId } = await c.joinAsNew(name);
  await c.waitEvent('PlayerList');
  return { c, playerId };
}

// A round trip that proves everything sent before it has been processed and delivered.
async function fence(from: TestClient, ...watchers: TestClient[]) {
  const text = `fence-${Math.random().toString(36).slice(2)}`;
  from.sendEvent('ChatSend', { text });
  for (const w of watchers) await w.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text);
}

// Poll a settled value: teardown is async, so reading a count once races the close.
async function settles<T>(read: () => T, want: T, what: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (read() === want) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.equal(read(), want, `${what} never settled`);
}

test('server-owned clock', async (t) => {
  const dataDir = tmpDataDir();
  const { server } = await boot(t, undefined, dataDir);

  await t.test('joining clients receive the current WorldTime', async () => {
    const { c } = await join(server, 'Tick');
    const time = (await c.waitEvent('WorldTime')).value as TimeBody;
    assert.equal(time.timeScale, 0);
    assert.ok(time.year >= 427 && time.month >= 1 && time.day >= 1);
    c.close();
    await c.closed;
  });

  // OT3-108: a rest is personal now; a SCRIPT skip (timeSkip="anyone") is still shared.
  await t.test('a script time skip advances time for EVERYONE', async () => {
    const { c: a } = await join(server, 'Rester');
    const before = (await a.waitEvent('WorldTime')).value as TimeBody;
    const { c: b } = await join(server, 'Sleeper');
    await b.waitEvent('WorldTime');

    a.sendEvent('WorldTimeRequest', { advanceHours: 8, reason: 'script' });
    const aTime = (await a.waitEvent('WorldTime')).value as TimeBody;
    const bTime = (await b.waitEvent('WorldTime')).value as TimeBody;
    assert.deepEqual(aTime, bTime, 'the clock is one shared value, not per player');
    const advanced = (aTime.day - before.day) * 24 + (aTime.gameHour - before.gameHour);
    assert.ok(Math.abs(advanced - 8) < 0.01, `expected +8h, got ${advanced}`);
    a.close(); b.close();
    await a.closed; await b.closed;
  });

  await t.test('the calendar rolls over days and months', async () => {
    const { c } = await join(server, 'Calendar');
    await c.waitEvent('WorldTime');
    const start = server.api.world.time();
    server.api.world.advanceTime(24 * 40); // past the end of any month
    const rolled = (await c.waitEvent('WorldTime')).value as TimeBody;
    assert.ok(rolled.month !== start.month || rolled.year !== start.year, 'month must roll');
    assert.ok(rolled.day >= 1 && rolled.day <= 31);
    assert.ok(rolled.gameHour >= 0 && rolled.gameHour < 24);
    c.close();
    await c.closed;
  });

  await t.test('malformed and out-of-range requests are dropped, not applied', async () => {
    const { c } = await join(server, 'Cheater');
    await c.waitEvent('WorldTime');
    const before = server.api.world.time();
    for (const body of [
      { advanceHours: 1e9, reason: 'rest' },       // beyond the per-request cap
      { advanceHours: -5, reason: 'rest' },        // backwards
      { advanceHours: 0, reason: 'rest' },         // no-op
      { advanceHours: 'lots', reason: 'rest' },    // wrong type
      { advanceHours: 3 },                          // no reason
      { advanceHours: 3, reason: 'timetravel' },   // unknown reason
    ]) {
      c.sendEvent('WorldTimeRequest', body);
    }
    await fence(c, c);
    assert.deepEqual(server.api.world.time(), before);
    assert.equal(c.inbox.events.filter((e) => e.name === 'WorldTime').length, 0);
    c.close();
    await c.closed;
  });

  await t.test('an enormous jump still leaves a readable clock', async () => {
    // The rollover used to subtract 24 inside a guarded loop, so a jump past roughly 18,000
    // hours ran out of guard and left gameHour at something like 221,952 -- broadcast to
    // every client and written to global.json. Nothing in the request path can ask for that,
    // but the plugin entry point can, and so could a tick after the host machine slept.
    const { c } = await join(server, 'BigJump');
    await c.waitEvent('WorldTime');
    server.api.world.advanceTime(1e6); // over a century
    const t2 = (await c.waitEvent('WorldTime')).value as TimeBody;
    assert.ok(t2.gameHour >= 0 && t2.gameHour < 24, `gameHour left out of range: ${t2.gameHour}`);
    assert.ok(t2.day >= 1 && t2.day <= 31, `day out of range: ${t2.day}`);
    assert.ok(t2.month >= 1 && t2.month <= 12, `month out of range: ${t2.month}`);
    c.close();
    await c.closed;
  });

  await t.test('the clock survives a restart', async () => {
    const before = server.api.world.time();
    server.api.world.advanceTime(30);
    await server.flush();
    await server.close();

    const restarted = await startServer({ requireGameData: false,
      dataDir, port: 0, host: '127.0.0.1',
      configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } },
    });
    t.after(() => restarted.close());
    const after = restarted.api.world.time();
    assert.ok(after.day !== before.day || after.month !== before.month, 'the calendar must not reset');
    const { c } = await join(restarted, 'AfterReboot');
    const seen = (await c.waitEvent('WorldTime')).value as TimeBody;
    assert.deepEqual(seen, {
      gameHour: Math.round(after.gameHour * 1e4) / 1e4,
      day: after.day, month: after.month, year: after.year, timeScale: 0,
    });
    c.close();
    await c.closed;
  });
});

test('per-region weather authority', async (t) => {
  const { server } = await boot(t);
  const { c: a, playerId: aId } = await join(server, 'WeatherA');
  const { c: b, playerId: bId } = await join(server, 'WeatherB');

  await t.test('the first player in a region becomes its authority', async () => {
    a.sendEvent('WorldRegionChange', { region: 'Ascadian Isles' });
    assert.deepEqual((await a.waitEvent('WorldWeatherAuthority')).value, {
      region: 'Ascadian Isles', holderId: aId,
    });
  });

  await t.test('a second player in the region is told who holds it', async () => {
    b.sendEvent('WorldRegionChange', { region: 'Ascadian Isles' });
    assert.deepEqual((await b.waitEvent('WorldWeatherAuthority')).value, {
      region: 'Ascadian Isles', holderId: aId,
    });
    b.sendEvent('WorldRegionChange', { region: 'Ascadian Isles' }); // idempotent re-declare
    await fence(b, a);
  });

  await t.test('the holder\'s weather reaches peers; a non-holder is dropped', async () => {
    a.sendEvent('WorldWeather', { region: 'Ascadian Isles', current: 4, next: 6, transition: 0.25 });
    assert.deepEqual((await b.waitEvent('WorldWeather')).value, {
      region: 'Ascadian Isles', current: 4, next: 6, transition: 0.25,
    });
    b.sendEvent('WorldWeather', { region: 'Ascadian Isles', current: 9 }); // not the holder
    b.sendEvent('WorldWeather', { region: 'Ascadian Isles', current: -1 }); // malformed
    b.sendEvent('WorldWeather', { region: 'Ascadian Isles', current: 2, transition: 5 }); // out of range
    b.sendEvent('WorldWeather', { current: 2 }); // no region
    b.sendEvent('WorldRegionChange', {}); // malformed region change
    await fence(b, a);
    assert.equal(a.inbox.events.filter((e) => e.name === 'WorldWeather').length, 0);
  });

  await t.test('a second region has its own independent authority', async () => {
    const { c: far } = await join(server, 'WeatherFar');
    far.sendEvent('WorldRegionChange', { region: 'Sheogorad' });
    const grant = (await far.waitEvent('WorldWeatherAuthority')).value as { region: string; holderId: number };
    assert.equal(grant.region, 'Sheogorad');
    far.sendEvent('WorldWeather', { region: 'Sheogorad', current: 2 });
    const seen = (await a.waitEvent('WorldWeather')).value as { region: string };
    assert.equal(seen.region, 'Sheogorad', 'the broadcast is global; clients filter by region');
    far.close();
    await far.closed;
  });

  await t.test('the longest-present occupant inherits on handoff', async () => {
    // A walks out of the region; B (the only remaining occupant) inherits it and is
    // handed the region's last weather so the sim continues rather than rerolls.
    a.sendEvent('WorldRegionChange', { region: 'Bitter Coast' });
    const handoff = (await b.waitEvent('WorldWeatherAuthority')).value as { region: string; holderId: number };
    assert.deepEqual(handoff, { region: 'Ascadian Isles', holderId: bId });
    const carried = (await b.waitEvent('WorldWeather', (v) =>
      (v as { region: string }).region === 'Ascadian Isles')).value as
      { current: number; restore?: boolean };
    assert.equal(carried.current, 4, 'the new holder resumes the stored weather');
    // MARKED `restore`. The client drops any WorldWeather for a region it holds, so a handback
    // that is not distinguishable from an echo is discarded by the very client it is for — and
    // the region then keeps whatever weather that client rolled at boot, which solo means a
    // fresh roll every session ("weather is randomised on each load").
    assert.equal(carried.restore, true,
      'the continuity handback must be marked, or the new holder cannot tell it from its own echo');
    // A is told it no longer speaks for the region it left.
    const revoked = (await a.waitEvent('WorldWeatherAuthority', (v) =>
      (v as { region: string }).region === 'Ascadian Isles')).value as { holderId: number };
    assert.equal(revoked.holderId, 0);
    // And B may now speak for it, while A holds its new region.
    b.sendEvent('WorldWeather', { region: 'Ascadian Isles', current: 7 });
    assert.equal(((await a.waitEvent('WorldWeather')).value as { current: number }).current, 7);
    assert.deepEqual((await a.waitEvent('WorldWeatherAuthority', (v) =>
      (v as { region: string }).region === 'Bitter Coast')).value, { region: 'Bitter Coast', holderId: aId });
  });

  await t.test('an emptied region goes dormant and resumes for the next claimant', async () => {
    b.close();
    await b.closed;
    a.close();
    await a.closed;
    const { c, playerId } = await join(server, 'WeatherLate');
    c.sendEvent('WorldRegionChange', { region: 'Ascadian Isles' });
    const claim = (await c.waitEvent('WorldWeatherAuthority')).value as { holderId: number };
    assert.equal(claim.holderId, playerId, 'a dormant region is claimable again');
    const resumed = (await c.waitEvent('WorldWeather', (v) =>
      (v as { region: string }).region === 'Ascadian Isles')).value as { current: number };
    assert.equal(resumed.current, 7, 'the folded state comes back');
    c.close();
    await c.closed;
  });

  await t.test('a joining client is given every known region\'s weather', async () => {
    const { c } = await join(server, 'WeatherJoiner');
    const seen = new Map<string, number>();
    for (let i = 0; i < 2; i++) {
      const w = (await c.waitEvent('WorldWeather')).value as { region: string; current: number };
      seen.set(w.region, w.current);
    }
    assert.equal(seen.get('Ascadian Isles'), 7);
    assert.equal(seen.get('Sheogorad'), 2);
    c.close();
    await c.closed;
  });
});

test('a world where time does not skip refuses a rest, and says so', async (t) => {
  // [rules] timeSkip is a real gameplay rule -- one stranger must not fast-forward a hundred
  // people into the night -- and it was only ever tested as a dashboard FIELD. What matters
  // is the behaviour: the shared clock must not move, and the player must be TOLD. A Rest
  // that silently does nothing gets pressed again and then reported as a bug.
  const { server } = await boot(t, { rules: { timeSkip: 'off' } });
  const { c: a } = await join(server, 'WouldSleep');
  const { c: b } = await join(server, 'Bystander');
  await a.waitEvent('WorldTime');
  await b.waitEvent('WorldTime');
  const before = server.api.world.time();

  a.sendEvent('WorldTimeRequest', { advanceHours: 8, reason: 'rest' });
  const refusal = (await a.waitEvent('WorldTimeRefused')).value as { reason: string };
  assert.ok(refusal.reason.length > 0, 'the refusal must carry a reason the player can read');
  await fence(a, b);
  assert.deepEqual(server.api.world.time(), before, 'a refused rest must not move the clock');
  assert.equal(b.inbox.events.filter((e) => e.name === 'WorldTime').length, 0,
    'and it must not be broadcast to anyone else either');
  a.close();
  b.close();
  await a.closed;
  await b.closed;
});

// OT3-108: rest and wait are PERSONAL. Nobody's rest moves the shared clock, staff included;
// each rester's own offset grows and is handed back on the next join.
test('a rest moves only the resting character clock offset, never the world clock', async (t) => {
  const { server } = await boot(t, { rules: { timeSkip: 'owner' } });
  const { c: a } = await join(server, 'PlainSleeper');
  const { c: s } = await join(server, 'StaffSleeper');
  await a.waitEvent('WorldTime');
  await s.waitEvent('WorldTime');
  const before = server.api.world.time();

  a.sendEvent('WorldTimeRequest', { advanceHours: 8, reason: 'rest' });
  assert.equal(((await a.waitEvent('TimeOffset')).value as { hours: number }).hours, 8);
  a.sendEvent('WorldTimeRequest', { advanceHours: 2, reason: 'wait' });
  assert.equal(((await a.waitEvent('TimeOffset', (v) => (v as { hours: number }).hours === 10)).value as { hours: number }).hours, 10);
  server.accounts.setRank('StaffSleeper', 2);
  server.roster.findByName('StaffSleeper')!.rank = 2;
  s.sendEvent('WorldTimeRequest', { advanceHours: 8, reason: 'rest' });
  await s.waitEvent('TimeOffset');
  await fence(a, s);
  assert.deepEqual(server.api.world.time(), before, 'no rest moves the shared clock, staff included');
  assert.equal(a.inbox.events.filter((e) => e.name === 'WorldTimeRefused').length, 0, 'a personal rest is not a refusal');
  a.close();
  s.close();
  await a.closed;
  await s.closed;
});

// OT3-278: the offset used to wrap modulo one year, sending the character's calendar (and
// DaysPassed) back 365 days after a year of resting. It only ever grows now.
test('the personal rest offset never wraps or goes back over a long sequence of rests', async (t) => {
  const { server } = await boot(t, { rules: { timeSkip: 'owner' } });
  const { c: a } = await join(server, 'Hibernator');
  await a.waitEvent('WorldTime');
  let last = 0;
  for (let i = 1; i <= 40; i++) { // 40 x 24 x 10 h = 9600 h: past one MW year (8760 h)
    a.sendEvent('WorldTimeRequest', { advanceHours: 240, reason: 'wait' });
    const h = ((await a.waitEvent('TimeOffset', (v) => (v as { hours: number }).hours === i * 240)).value as { hours: number }).hours;
    assert.ok(h > last, `the offset went back: ${last} -> ${h}`);
    last = h;
  }
  assert.equal(last, 9600);
  a.close();
  await a.closed;
});

// OT3-278: the shared sky. A rest's hours never reach the rester's sky (the peer burns a vampire
// by the shared sun); only whole days do, so the calendar still runs ahead.
test('a personal rest moves the rester\'s calendar by whole days only, never their sky\'s hour', async (t) => {
  const { server } = await boot(t, { rules: { timeSkip: 'owner' } });
  const { c: a } = await join(server, 'Vampire');
  await a.waitEvent('WorldTime');
  a.sendEvent('WorldTimeRequest', { advanceHours: 10, reason: 'rest' });
  assert.deepEqual((await a.waitEvent('TimeOffset')).value, { hours: 10, sky: 0, clock: 10, split: true });
  a.sendEvent('WorldTimeRequest', { advanceHours: 20, reason: 'rest' });
  assert.deepEqual((await a.waitEvent('TimeOffset', (v) => (v as { hours: number }).hours === 30)).value, { hours: 30, sky: 24, clock: 30, split: true });
  a.close();
  await a.closed;
});

// OT3-658: the hours on the wire are the client's MEASUREMENT of a whole-hour engine rest
// (world.lua tickClock: the clock's jump minus the free-run it expected), always a hair off.
// The release sweep's s175 rested 24 h, the server filed 23.999989253282546, and the shared
// sky's whole-day floor gave the rester's clock nothing.
test('a rest measured a hair under its whole hours still counts as those hours (a 24 h wait is a day)', async (t) => {
  const { server } = await boot(t, { rules: { timeSkip: 'owner' } });
  const offset = async (c: TestClient, hours: number, reason: string, total: number) => {
    c.sendEvent('WorldTimeRequest', { advanceHours: hours, reason });
    return (await c.waitEvent('TimeOffset', (v) => Math.abs((v as { hours: number }).hours - total) < 0.5)).value;
  };
  const { c: a } = await join(server, 'DayWaiter');
  await a.waitEvent('WorldTime');
  assert.deepEqual(await offset(a, 23.999989253282546, 'rest', 24), { hours: 24, sky: 24, clock: 24, split: true }, 'the value s175 measured for its 24 h rest');
  // Three nights' sleep as the sweeps measured them (s150, s453): a day, not 23.97 h.
  const { c: b } = await join(server, 'NightSleeper');
  await b.waitEvent('WorldTime');
  assert.deepEqual(await offset(b, 7.980071433043729, 'rest', 8), { hours: 8, sky: 0, clock: 8, split: true });
  assert.deepEqual(await offset(b, 7.991838754341006, 'rest', 16), { hours: 16, sky: 0, clock: 16, split: true });
  assert.deepEqual(await offset(b, 7.997379607986659, 'wait', 24), { hours: 24, sky: 24, clock: 24, split: true });
  // A hair over is the same whole hour; a jump that is not near one (a script set the clock,
  // s184's 13.38 h) is taken as measured, and so is anything under the first hour.
  const { c: f } = await join(server, 'ClockSetter');
  await f.waitEvent('WorldTime');
  assert.deepEqual(await offset(f, 1.00002, 'wait', 1), { hours: 1, sky: 0, clock: 1, split: true });
  assert.deepEqual(await offset(f, 13.381485143179695, 'rest', 14.381485143179695), { hours: 14.381485143179695, sky: 0, clock: 14.381485143179695, split: true });
  assert.deepEqual(await offset(f, 0.4, 'wait', 14.781485143179695), { hours: 14.781485143179695, sky: 0, clock: 14.781485143179695, split: true });
  assert.deepEqual(await offset(f, 8.06, 'wait', 22.841485143179695), { hours: 14.781485143179695 + 8.06, sky: 0, clock: 14.781485143179695 + 8.06, split: true });
  for (const c of [a, b, f]) { c.close(); await c.closed; }
});

test('restSky = personal keeps the OT3-108 sky', async (t) => {
  const { server } = await boot(t, { rules: { timeSkip: 'owner', restSky: 'personal' } });
  const { c: a } = await join(server, 'Sleeper');
  await a.waitEvent('WorldTime');
  a.sendEvent('WorldTimeRequest', { advanceHours: 10, reason: 'rest' });
  assert.deepEqual((await a.waitEvent('TimeOffset')).value, { hours: 10, sky: 10, clock: 10 });
  a.close();
  await a.closed;
});

// OT3-1096: RESTING MOVES THE CHARACTER'S OWN CLOCK. Under the shipped rules (restSky shared,
// restClock character) the rester's CLOCK -- what their scripts and dialogue read -- takes the
// whole rest, and only the drawn sky keeps whole days: a 10 h rest at noon is 22:00 for the
// rester's quests (Fargoth's lookout, the Sleepers, "meet me at night"), noon in the sky.
test('a rest moves the rester\'s own script clock in full while the sky stays shared (OT3-1096)', async (t) => {
  const { server } = await boot(t, { rules: { timeSkip: 'owner' } });
  const { c: a } = await join(server, 'NightOwl');
  const { c: b } = await join(server, 'Bystander');
  await a.waitEvent('WorldTime');
  await b.waitEvent('WorldTime');
  const before = server.api.world.time();
  a.sendEvent('WorldTimeRequest', { advanceHours: 10, reason: 'wait' });
  const off = (await a.waitEvent('TimeOffset')).value as { hours: number; sky: number; clock: number; split?: boolean };
  assert.equal(off.clock, 10, 'the rester\'s clock moves by the whole rest');
  assert.equal(off.sky, 0, 'their sky stays on the shared hour');
  assert.equal(off.split, true, 'the client is told to keep the sky behind its clock');
  a.sendEvent('WorldTimeRequest', { advanceHours: 24, reason: 'rest' });
  const day = (await a.waitEvent('TimeOffset', (v) => (v as { hours: number }).hours === 34)).value as { clock: number; sky: number };
  assert.deepEqual([day.clock, day.sky], [34, 24], 'the next day too, and the sky\'s calendar by whole days');
  await fence(a, b);
  assert.deepEqual(server.api.world.time(), before, 'the shared clock never moved');
  assert.equal(b.inbox.events.filter((e) => e.name === 'TimeOffset').length, 0, 'the friend\'s clock never moved');
  a.close();
  b.close();
  await a.closed;
  await b.closed;
});

test('the character\'s clock persists across a relog and never goes back (OT3-1096)', async (t) => {
  const { server } = await boot(t, { rules: { timeSkip: 'owner' } });
  const { c: a } = await join(server, 'Relogger');
  await a.waitEvent('WorldTime');
  a.sendEvent('WorldTimeRequest', { advanceHours: 10, reason: 'rest' });
  await a.waitEvent('TimeOffset');
  a.close();
  await a.closed;
  const again = await TestClient.connect(server.port);
  t.after(() => again.close());
  await again.joinExisting('Relogger');
  const back = (await again.waitEvent('TimeOffset')).value as { hours: number; clock: number; sky: number; split?: boolean };
  assert.deepEqual(back, { hours: 10, sky: 0, clock: 10, split: true }, 'the join hands back the whole clock, ahead of the world by the rest');
  again.sendEvent('WorldTimeRequest', { advanceHours: 3, reason: 'wait' });
  const more = (await again.waitEvent('TimeOffset')).value as { clock: number };
  assert.equal(more.clock, 13, 'and keeps running from there');
});

test('restClock = sky keeps the OT3-278 clock (whole days only)', async (t) => {
  const { server } = await boot(t, { rules: { timeSkip: 'owner', restClock: 'sky' } });
  const { c: a } = await join(server, 'DayOnly');
  await a.waitEvent('WorldTime');
  a.sendEvent('WorldTimeRequest', { advanceHours: 10, reason: 'rest' });
  assert.deepEqual((await a.waitEvent('TimeOffset')).value, { hours: 10, sky: 0, clock: 0 });
  a.close();
  await a.closed;
});

// Finding 127: OT3-112's server jail timer is gone. A 'jail' request (no client sends one; jail days
// arrive as a rest) is an unknown reason: it moves neither the shared clock nor the sender's own.
// On the old code it put 48 h on the sender's offset, past [rules] timeSkip and the cure and
// time-skip bookkeeping.
test('a hand-made jail time request moves no clock', async (t) => {
  const { server } = await boot(t);
  const { c: a } = await join(server, 'Convict');
  await a.waitEvent('WorldTime');
  const before = server.api.world.time();
  a.sendEvent('WorldTimeRequest', { advanceHours: 48, reason: 'jail' });
  a.sendEvent('WorldTimeRequest', { advanceHours: 2, reason: 'rest' });
  assert.equal(((await a.waitEvent('TimeOffset')).value as { hours: number }).hours, 2, 'the jail request moved the personal clock');
  assert.deepEqual(server.api.world.time(), before, 'a jail request moved the shared clock');
  a.close();
  await a.closed;
});

test('a client cannot invent an unlimited number of weather regions', async (t) => {
  // Without the region table (weather-regions.json, OT3-582) a declared region cannot be checked
  // against the content. That is the same hole the per-session cell bound closes, and it is
  // worse here: an accepted region is a row in global.json, written to disk,
  // and one WorldWeather event pushed at every future joiner for the life of the world.
  // The general per-session message budget is lifted for this client only: it would kill the
  // socket first and the test would then prove nothing about regions. A real client capped at
  // 60 messages a second still adds thirty regions a second, so the bound is what has to hold.
  const { server } = await boot(t, { limits: { msgsPerSec: 4000, bytesPerSec: 8_000_000, bytesBurst: 32_000_000 } });
  const { c: a } = await join(server, 'RegionFlood');
  const ASKED = 300; // past the 256 cap
  for (let i = 0; i < ASKED; i++) {
    a.sendEvent('WorldRegionChange', { region: `Invented ${i}` });
    a.sendEvent('WorldWeather', { region: `Invented ${i}`, current: 1 });
  }
  // Two round trips: the weather ops are serialized on their own queue behind the socket.
  await fence(a, a);
  await fence(a, a);

  const { c: joiner } = await join(server, 'AfterTheFlood');
  await fence(joiner, joiner); // everything the join pushed has now been delivered
  const regions = new Set(joiner.inbox.events
    .filter((e) => e.name === 'WorldWeather')
    .map((e) => (e.value as { region: string }).region));
  // OT3-582: one account admits at most MAX_NEW_REGIONS_PER_ACCOUNT new names (the world-wide
  // 256 would otherwise be one client's to fill, and refuse every real region not yet seen).
  assert.ok(regions.has(`Invented ${MAX_NEW_REGIONS_PER_ACCOUNT - 1}`), 'regions under the bound are still tracked normally');
  assert.ok(!regions.has(`Invented ${MAX_NEW_REGIONS_PER_ACCOUNT}`),
    'a region past the bound must never be admitted -- it would be persisted and replayed forever');
  assert.equal(regions.size, MAX_NEW_REGIONS_PER_ACCOUNT,
    `a joiner was handed ${regions.size} regions; the bound is what keeps one client from filling global.json and`
    + ' the size of every future join');
  a.close();
  joiner.close();
  await a.closed;
  await joiner.closed;
});

test('server-issued custom records', async (t) => {
  const dataDir = tmpDataDir();
  const { server } = await boot(t, undefined, dataDir);
  const ids: string[] = [];
  const { c: a } = await join(server, 'Enchanter');
  await a.waitEvent('RecordsSync');
  const { c: b } = await join(server, 'Peer');
  await b.waitEvent('RecordsSync');

  await t.test('acks come back in send order with distinct server ids', async () => {
    for (let i = 1; i <= 3; i++) {
      a.sendEvent('RecordCreate', { tempId: i, kind: 'enchantment', data: { name: `ench${i}`, cost: i * 10 } });
    }
    for (let i = 1; i <= 3; i++) {
      const ack = (await a.waitEvent('RecordCreateAck')).value as { tempId: number; recordNetId: string };
      assert.equal(ack.tempId, i, 'acks must arrive in the order the client asked');
      assert.ok(typeof ack.recordNetId === 'string' && ack.recordNetId.length > 0);
      assert.ok(!ids.includes(ack.recordNetId), 'ids must be unique');
      ids.push(ack.recordNetId);
    }
  });

  // OT3-81: records are delivered LAZILY. Creating one pushes nothing to the rest of the world; a
  // client is sent a record, once, ahead of the first event that names it.
  await t.test('peers are not pushed new records; each arrives ahead of the first event that names it', async () => {
    await fence(a, b);
    assert.equal(b.inbox.events.filter((e) => e.name === 'RecordsSync').length, 0, 'no push on creation');
    a.sendEvent('ChatSend', { channel: 'global', text: `try my ${ids[0]} and ${ids[2]}` });
    const sawChat = () => b.inbox.events.some((e) => e.name === 'ChatMessage' && String((e.value as { text?: string }).text).includes(ids[0]!));
    for (let i = 0; i < 200 && !sawChat(); i++) await new Promise((r) => setTimeout(r, 10)); // not consuming: order matters
    const evs = b.inbox.events;
    const syncs = evs.filter((e) => e.name === 'RecordsSync');
    const got = syncs.flatMap((e) => (e.value as { records: { recordNetId: string }[] }).records.map((r) => r.recordNetId));
    assert.deepEqual(got.sort(), [ids[0]!, ids[2]!].sort(), 'only the records the chat line names');
    assert.ok(evs.indexOf(syncs[0]!) < evs.findIndex((e) => e.name === 'ChatMessage' && String((e.value as { text?: string }).text).includes(ids[0]!)), 'the record precedes the event');
    a.sendEvent('ChatSend', { channel: 'global', text: `again ${ids[0]}` });
    await b.waitEvent('ChatMessage', (v) => String((v as { text?: string }).text ?? '').startsWith('again'));
    assert.equal(b.inbox.events.filter((e) => e.name === 'RecordsSync').length, syncs.length, 'a record is sent once');
    b.inbox.events.length = 0;
    b.inbox.events.length = 0;
  });

  await t.test('malformed creates are dropped and mint nothing', async () => {
    a.sendEvent('RecordCreate', { tempId: 9, kind: 'sandwich', data: { name: 'x' } }); // bad kind
    a.sendEvent('RecordCreate', { tempId: 10, kind: 'spell' });                        // no data
    a.sendEvent('RecordCreate', { kind: 'spell', data: { name: 'x' } });               // no tempId
    a.sendEvent('RecordCreate', { tempId: 'x', kind: 'spell', data: { name: 'x' } });  // wrong type
    await fence(a, b);
    assert.equal(a.inbox.events.filter((e) => e.name === 'RecordCreateAck').length, 0);
    assert.equal(b.inbox.events.filter((e) => e.name === 'RecordsSync').length, 0);
  });

  // #60/#323: two players brewing the SAME potion get the SAME record -- the second creator is
  // acked with the existing id, nothing is minted, and nobody is pushed a sync.
  await t.test('an identical body is acked with the existing id, not minted again', async () => {
    b.sendEvent('RecordCreate', { tempId: 7, kind: 'enchantment', data: { name: 'ench2', cost: 20 } });
    const ack = (await b.waitEvent('RecordCreateAck')).value as { tempId: number; recordNetId: string };
    assert.equal(ack.tempId, 7);
    assert.equal(ack.recordNetId, ids[1], 'the id ench2 was minted under');
    await fence(b, a);
    assert.equal(a.inbox.events.filter((e) => e.name === 'RecordsSync').length, 0, 'no new record to push');
  });

  await t.test('a late joiner is not replayed the record set; it gets the records an event names, data intact', async () => {
    type Rec = { recordNetId: string; data: { name: string; cost: number } };
    const { c } = await join(server, 'LateJoiner');
    await fence(c, c);
    const synced = () => c.inbox.events.filter((e) => e.name === 'RecordsSync')
      .flatMap((e) => (e.value as { records: Rec[] }).records);
    // Only what the chat HISTORY it was replayed names (ids[0] and ids[2]), not the whole set.
    assert.deepEqual(synced().map((r) => r.recordNetId).sort(), [ids[0]!, ids[2]!].sort(),
      'the join payload does not grow with the records the world has made');
    a.sendEvent('ChatSend', { channel: 'global', text: ids.join(' ') });
    for (let i = 0; i < 200 && synced().length < 3; i++) await new Promise((r) => setTimeout(r, 10));
    const all = synced().sort((x, y) => x.recordNetId.localeCompare(y.recordNetId));
    assert.deepEqual(all.map((r) => r.recordNetId), [...ids].sort(), 'each record once, none twice');
    assert.deepEqual(all.map((r) => r.data.name), ['ench1', 'ench2', 'ench3']);
    assert.deepEqual(all.map((r) => r.data.cost), [10, 20, 30]);
    c.close();
    await c.closed;
  });

  await t.test('records and their ids survive a restart', async () => {
    a.close(); b.close();
    await a.closed; await b.closed;
    await server.flush();
    await server.close();
    const restarted = await startServer({ requireGameData: false,
      dataDir, port: 0, host: '127.0.0.1',
      configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } },
    });
    t.after(() => restarted.close());
    const { c } = await join(restarted, 'AfterReboot');
    await c.waitEvent('RecordsSync');
    // The dedupe index is rebuilt from disk: the same body is acked with the id minted before the reboot.
    c.sendEvent('RecordCreate', { tempId: 41, kind: 'enchantment', data: { name: 'ench3', cost: 30 } });
    assert.equal(((await c.waitEvent('RecordCreateAck')).value as { recordNetId: string }).recordNetId, ids[2]);
    // A new record must not reuse an id handed out before the reboot.
    c.sendEvent('RecordCreate', { tempId: 42, kind: 'potion', data: { name: 'restart brew' } });
    const ack = (await c.waitEvent('RecordCreateAck')).value as { recordNetId: string };
    assert.ok(!ids.includes(ack.recordNetId), 'ids must not restart at 1');
    c.close();
    await c.closed;
  });
});

// Record bodies are client-authored and replayed to the peer, whose avatar fights with them.
// A field beyond 4x the vanilla maximum (spellmaker magnitude 100, duration 1440 s, retail
// weapon damage ~50) is a cheat, not a mod: refused like a malformed body (backlog 167).
test('absurd record bodies are refused, sane ones minted', async (t) => {
  const { server } = await boot(t);
  const { c: a } = await join(server, 'Cheater');
  await a.waitEvent('RecordsSync');
  const { c: b } = await join(server, 'Peer');
  await b.waitEvent('RecordsSync');
  a.sendEvent('RecordCreate', { tempId: 11, kind: 'weapon', data: { name: 'godsword', chopMaxDamage: 9999 } });
  a.sendEvent('RecordCreate', { tempId: 12, kind: 'spell', data: { name: 'immortality',
    effects: [{ id: 'fortifyhealth', magnitudeMin: 10000, magnitudeMax: 10000, duration: 1000000 }] } });
  a.sendEvent('RecordCreate', { tempId: 13, kind: 'weapon', data: { name: 'fine blade', chopMinDamage: 10, chopMaxDamage: 60 } });
  a.sendEvent('RecordCreate', { tempId: 14, kind: 'spell', data: { name: 'big heal',
    effects: [{ id: 'restorehealth', magnitudeMin: 100, magnitudeMax: 100, duration: 60 }] } });
  // integration: a mint waits for the record store's write (fsynced since the durability work), so
  // the chat fence can overtake it; the acks themselves are awaited (left in the inbox).
  await settles(() => a.inbox.events.filter((e) => e.name === 'RecordCreateAck').length, 2, 'both acks');
  await fence(a, b);
  const acks = a.inbox.events.filter((e) => e.name === 'RecordCreateAck').map((e) => (e.value as { tempId: number }).tempId);
  assert.deepEqual(acks, [13, 14], 'only the two within-cap records are acked');
  // #323: a refused create is SAID, so the client can fail loudly instead of waiting forever.
  const refused = a.inbox.events.filter((e) => e.name === 'RecordCreateRefused').map((e) => e.value);
  assert.deepEqual(refused, [{ tempId: 11, reason: 'beyond caps' }, { tempId: 12, reason: 'beyond caps' }]);
  assert.equal(b.inbox.events.filter((e) => e.name === 'RecordsSync').length, 0, 'nothing is pushed to the peer (lazy delivery)');
  a.close(); b.close();
  await a.closed; await b.closed;
});

test('operator cell resets', async (t) => {
  const dataDir = tmpDataDir();
  const { server } = await boot(t, { cellReset: { cells: ['9,9'], intervalSec: 2 } }, dataDir);
  let later: RunningServer | undefined; // the restarted instance, shared by the last two subtests

  await t.test('the schedule fires and clears the right cell doc', async () => {
    const { c } = await join(server, 'Resetter');
    c.sendCellChange('9,9', 0, 0, 0);
    await c.waitEvent('WorldCellState');
    c.sendEvent('ObjectSpawnRequest', {
      tempId: 1, recordId: 'gold_001', cellKey: '9,9', x: 1, y: 2, z: 3, rotZ: 0, count: 5,
    });
    await c.waitEvent('ObjectSpawnAck');
    // A neighbouring cell is touched too and must be left alone.
    c.sendEvent('ObjectSpawnRequest', {
      tempId: 2, recordId: 'gold_001', cellKey: '8,8', x: 1, y: 2, z: 3, rotZ: 0, count: 5,
    });
    await c.waitEvent('ObjectSpawnAck');

    const reset = (await c.waitEvent('WorldCellReset', () => true, 15_000)).value as { cellKey: string };
    assert.equal(reset.cellKey, '9,9');

    c.inbox.events.length = 0; // entry sent the 3x3's records; only the answers to THESE requests count
    c.sendEvent('ResyncRequest', { cellKey: '9,9' });
    const wiped = (await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '9,9')).value as
      { placed: unknown[] };
    assert.deepEqual(wiped.placed, [], 'the reset cell is empty');

    c.sendEvent('ResyncRequest', { cellKey: '8,8' });
    const kept = (await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '8,8')).value as
      { placed: unknown[] };
    assert.equal(kept.placed.length, 1, 'an unscheduled cell is untouched');
    c.close();
    await c.closed;
  });

  await t.test('the schedule itself survives a restart (without the plugin)', async () => {
    await server.flush();
    await server.close();
    // No cell-reset plugin and no [cellReset] config: anything still scheduled came off
    // disk, not from a re-registration.
    const restarted = await startServer({ requireGameData: false,
      dataDir, port: 0, host: '127.0.0.1',
      configOverride: {
        plugins: ['motd'], time: { scale: 0 },
        limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 },
      },
    });
    t.after(() => restarted.close());
    assert.deepEqual(restarted.api.world.scheduledResets(), ['9,9']);
    later = restarted;
  });

  await t.test('an on-demand reset broadcasts to everyone', async () => {
    const server2 = later!;
    const { c: a } = await join(server2, 'ResetWatchA');
    const { c: b } = await join(server2, 'ResetWatchB');
    await server2.api.world.resetCell('12,12');
    assert.equal(((await a.waitEvent('WorldCellReset')).value as { cellKey: string }).cellKey, '12,12');
    assert.equal(((await b.waitEvent('WorldCellReset')).value as { cellKey: string }).cellKey, '12,12');
    a.close(); b.close();
    await a.closed; await b.closed;
  });
});

test('map sharing follows the [sharing] toggle', async (t) => {
  await t.test('even with [sharing] map on, explored cells are never relayed (OT3-59)', async () => {
    const { server } = await boot(t, { sharing: { map: true } });
    const { c: a } = await join(server, 'MapA');
    const { c: b } = await join(server, 'MapB');
    a.sendEvent('WorldMapExplored', { cellKeys: ['1,1', '1,2'] });
    await fence(a, b);
    assert.equal(b.inbox.events.filter((e) => e.name === 'WorldMapExplored').length, 0, "another player's map is not told");
    assert.equal(a.inbox.events.filter((e) => e.name === 'WorldMapExplored').length, 0, 'never echoed');

    a.sendEvent('WorldMapExplored', { cellKeys: [] });        // empty
    a.sendEvent('WorldMapExplored', { cellKeys: [1, 2] });    // not strings
    a.sendEvent('WorldMapExplored', {});                      // no list
    await fence(a, b);
    assert.equal(b.inbox.events.filter((e) => e.name === 'WorldMapExplored').length, 0);
    a.close(); b.close();
    await a.closed; await b.closed;
  });

  await t.test('individual: nothing is relayed', async () => {
    const { server } = await boot(t, { sharing: { map: false } });
    const { c: a } = await join(server, 'MapOffA');
    const { c: b } = await join(server, 'MapOffB');
    a.sendEvent('WorldMapExplored', { cellKeys: ['3,3'] });
    await fence(a, b);
    assert.equal(b.inbox.events.filter((e) => e.name === 'WorldMapExplored').length, 0);
    a.close(); b.close();
    await a.closed; await b.closed;
  });

  // Backlog 260: exploration persisted nothing, so a returning player had a blank world map.
  await t.test('explored cells come back in the welcome record on a rejoin', async () => {
    const { server } = await boot(t, { sharing: { map: false } });
    const { c: a } = await join(server, 'MapBack');
    a.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'h', hair: 'x', isMale: true, class: 'warrior', name: 'MapBack' });
    a.sendEvent('ChargenComplete', {});
    a.sendEvent('WorldMapExplored', { cellKeys: ['1,1', '2,2', 'Balmora, Guild of Mages'] });
    a.sendEvent('WorldMapExplored', { cellKeys: ['2,2', '3,3'] }); // repeat dedups
    await fence(a, a);
    a.close();
    await a.closed;
    await new Promise((r) => setTimeout(r, 300));
    await server.flush();

    const back = await TestClient.connect(server.port);
    const w = await back.joinExisting('MapBack');
    const rec = w['playerRecord'] as { explored?: string[] } | null;
    assert.deepEqual(rec?.explored, ['1,1', '2,2', 'Balmora, Guild of Mages', '3,3'], 'interiors kept too (their map fog is cleared on rejoin), in discovery order, deduped');
    back.close();
    await back.closed;
  });

  // Backlog 388: pins m7.ts MAX_EXPLORED = 8192 (commit 6ce7b7db; was 1024, and the FIFO
  // dropped the oldest -- Seyda Neen -- once a Vvardenfell + mainland campaign passed it).
  // 8200 keys in two frames (MAX_MAP_CELLS is per frame): 8192 come back, the first 8 are gone.
  await t.test('the explored map keeps 8192 exterior keys, newest first to go is the 8193rd-oldest', async () => {
    const { server } = await boot(t, { sharing: { map: false } });
    const { c: a } = await join(server, 'MapWide');
    a.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'h', hair: 'x', isMale: true, class: 'warrior', name: 'MapWide' });
    a.sendEvent('ChargenComplete', {});
    const keys = Array.from({ length: 8200 }, (_, i) => `${i % 100},${Math.floor(i / 100)}`);
    a.sendEvent('WorldMapExplored', { cellKeys: keys.slice(0, 4100) });
    a.sendEvent('WorldMapExplored', { cellKeys: keys.slice(4100) });
    await fence(a, a);
    a.close();
    await a.closed;
    await new Promise((r) => setTimeout(r, 300));
    await server.flush();

    const back = await TestClient.connect(server.port);
    const w = await back.joinExisting('MapWide');
    const rec = w['playerRecord'] as { explored?: string[] } | null;
    assert.equal(rec?.explored?.length, 8192, 'the cap is 8192, not 1024');
    assert.deepEqual(rec?.explored?.slice(0, 2), [keys[8], keys[9]], 'the oldest 8 went, the rest kept in order');
    assert.equal(rec?.explored?.at(-1), keys[8199], 'the newest survive');
    back.close();
    await back.closed;
  });
});


test('a world full of custom records is still joinable, and makes room for more by evicting what nothing uses', async (t) => {
  // Two failures, one fixture. Every custom record is stored, persisted, and replayed to every
  // player who joins from then on -- a peer must resolve an id before an item bearing it
  // arrives. Nothing bounded the count, and the replay went out as ONE frame.
  //
  // LSER refuses to decode past 65,536 nodes and a record costs up to ~263, so a world with a
  // few hundred enchanted items produced a RecordsSync the client could not decode AT ALL. The
  // world stopped being joinable and the error named lser, not records. Chunked now; the client
  // has always merged batches rather than replacing.
  //
  // Filled before boot: the ceiling is reached through the store, not through 50,000 frames,
  // which would measure the message budget instead of the guard.
  const { RecordStore } = await import('../src/persist/recordstore');
  const dataDir = tmpDataDir();
  const fill = new RecordStore(dataDir);
  await fill.ready();
  for (let i = 0; i < 50_000; i++) await fill.create('potion', { value: i } as never, 'filler');
  await fill.flush();
  assert.equal(fill.count(), 50_000, 'the fixture must actually reach the ceiling');

  // 1. THE WORLD IS STILL JOINABLE. Before chunking this threw LserError and the client never
  //    finished joining.
  const { server } = await boot(t, undefined, dataDir);
  const { c } = await join(server, 'Enchanter');
  await fence(c, c);
  // OT3-81: the join no longer replays the set at all (a joiner who authored nothing gets one empty
  // batch), so a world this full joins in one small frame. Chunking still guards the lazy sends.
  const synced = c.inbox.events.filter((e) => e.name === 'RecordsSync')
    .reduce((n, e) => n + ((e.value as { records: unknown[] }).records?.length ?? 0), 0);
  assert.equal(synced, 0, `a join must not replay 50,000 records, got ${synced}`);
  assert.equal(c.inbox.events.filter((e) => e.name === 'RecordsSync').length, 1, 'one empty batch, so the client knows the set arrived');

  // 2. AT THE CEILING, ROOM IS MADE (OT3-377): every filler record is unreferenced, so the oldest are
  //    evicted down to 80% and the new one is stored and acked. (Past the ceiling with every record
  //    in use, the creation is refused with 'record ceiling reached': m7.ts.)
  c.sendEvent('RecordCreate', { tempId: 999, kind: 'enchantment', data: { name: 'one more' } });
  await c.waitEvent('RecordCreateAck', (v) => (v as { tempId?: number }).tempId === 999);
  assert.deepEqual(c.inbox.events.filter((e) => e.name === 'RecordCreateRefused'), [], 'nothing refused: room was made');
  const after = new (await import('../src/persist/recordstore')).RecordStore(dataDir);
  await after.ready();
  assert.equal(after.count(), 40_001, 'evicted to 80% of the ceiling, then the new record');
  c.close();
  await c.closed;
});

// Backlog 315: the record registry is one per DEPLOYMENT. Two worlds on one shared dir used to
// mint mp_<kind>_1 each, so a friend's potion carried home resolved to a stranger's record.
// Both stores open the same file, mint, and must see each other's ids and rows.
test('two worlds on one shared dir mint distinct custom-record ids', async () => {
  const { RecordStore } = await import('../src/persist/recordstore');
  const shared = tmpDataDir();
  const a = new RecordStore(shared);
  const b = new RecordStore(shared);
  await Promise.all([a.ready(), b.ready()]);
  const [ra, rb] = await Promise.all([a.create('potion', { n: 1 } as never, 'a'), b.create('potion', { n: 2 } as never, 'b')]);
  assert.notEqual(ra.recordNetId, rb.recordNetId, 'two worlds must not mint the same id');
  const rc = await a.create('spell', {} as never);
  assert.equal(rc.recordNetId, 'mp_spell_3', 'the counter is shared, not per process');
  assert.equal(a.count(), 3);
  assert.equal(b.count(), 3, 'a sibling world sees the rows the other appended');
  assert.equal(b.get(rc.recordNetId)?.kind, 'spell', 'and resolves them by id');
  await Promise.all([a.close(), b.close()]);
});

