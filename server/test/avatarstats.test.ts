// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Phase 4A: the peer reports each avatar's dynamic bars; the server owns the doc and hands
// the OWNER their own bars (MP_SelfStats). One writer: while peer reports are fresh, the
// client's own PlayerStatsDynamic assertion is ignored — and a player not driving the input
// tier keeps asserting their own (per-player degraded mode, same rule as avatar poses).

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { cureCheck } from '../src/core/curecheck';
import { existsSync, readFileSync } from 'node:fs';
import { srcMatch } from './srcassert';

const PEER_PASS = 'peer-secret-1';

const bars = (hp: number) => ({
  hp: { c: hp, b: 100 }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 100 },
});

async function world(t: { after(fn: () => unknown): void }) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    // OT3-1076: the respawn at once (the death wait is deathwait.test.ts's).
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 }, admin: { dashboardToken: 'stats-dash' }, rules: { respawnDelaySeconds: 0 } as never },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  // The peer HOLDS the cell, as on a live world: bars are only taken from a simulated avatar.
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const welcome = await a.joinAsNew('Runner');
  a.playerId = welcome['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  return { server, peer, a };
}

test('a driving player gets MP_SelfStats from the peer report, and observers see the relay', async (t) => {
  const { server, peer, a } = await world(t);
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinAsNew('Watcher');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);

  // Arm the input tier: the peer's answers only rule a player who is driving.
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));

  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', {
    entries: [{ id: a.playerId, ...bars(42) }],
  }), 100);
  t.after(() => clearInterval(reporter));

  const self = await a.waitEvent('SelfStats',
    (v) => (v as { hp?: { c?: number } })?.hp?.c === 42);
  assert.ok(self, 'the owner must receive their own bars');
  const seen = await b.waitEvent('PlayerStatsDynamic',
    (v) => (v as { id?: number; hp?: { c?: number } })?.id === a.playerId
      && (v as { hp?: { c?: number } }).hp?.c === 42);
  assert.ok(seen, 'observers render the peer-simulated bars');
});

// Backlog 73: knockdown is not in the engine's stream, so it rides the bars.
test('a knocked-down report reaches the owner as SelfStats.kd', async (t) => {
  const { server, peer, a } = await world(t);
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', {
    entries: [{ id: a.playerId, ...bars(42), kd: true }],
  }), 100);
  t.after(() => clearInterval(reporter));
  const self = await a.waitEvent('SelfStats', (v) => (v as { kd?: unknown })?.kd === true);
  assert.ok(self, 'the owner must learn they are knocked down');
  void server;
});

// #314: a werewolf's kills are counted on the avatar's NpcStats on the peer. They ride the
// bars into the doc and back to the owner, and a later report of 0 never lowers the count.
test('werewolf kills reported by the peer reach the owner and never go down', async (t) => {
  const { peer, a } = await world(t);
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  // Finding 590: the count is a wolf's; the owner is told it only while they are one.
  a.sendEvent('PlayerAppearance', { race: 'nord', head: 'h1', hair: 'r1', class: 'warrior', name: 'Runner', isMale: true, isWerewolf: true });
  let wk: number | undefined;
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', {
    entries: [{ id: a.playerId, ...bars(42), ...(wk !== undefined ? { wk } : {}) }],
  }), 100);
  t.after(() => clearInterval(reporter));
  await a.waitEvent('SelfStats'); // the changed body reports no kill yet
  wk = 3;
  assert.ok(await a.waitEvent('SelfStats', (v) => (v as { wk?: number })?.wk === 3), 'the owner learns the count');
  wk = undefined; // a fresh avatar body reports no count until it restores
  await new Promise((r) => setTimeout(r, 400)); // let the wk-less reports land
  const later = await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 42);
  assert.equal((later as { value?: { wk?: number } }).value?.wk, 3, 'the stored count survives a report without one');
});

test("while peer reports are fresh the client's own assertion is ignored", async (t) => {
  const { server, peer, a } = await world(t);
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinAsNew('Watcher2');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);

  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', {
    entries: [{ id: a.playerId, ...bars(42) }],
  }), 100);
  t.after(() => clearInterval(reporter));
  await a.waitEvent('SelfStats'); // the peer's stream is established

  // The forged full-health claim while the avatar says 42.
  a.sendEvent('PlayerStatsDynamic', bars(100));
  const relayed = await Promise.race([
    b.waitEvent('PlayerStatsDynamic',
      (v) => (v as { id?: number; hp?: { c?: number } })?.id === a.playerId
        && (v as { hp?: { c?: number } }).hp?.c === 100).then(() => true),
    new Promise<false>((r) => setTimeout(() => r(false), 800)),
  ]);
  assert.equal(relayed, false, 'the client claim must not interleave with the peer stream');
});

test('an input-less player keeps asserting their own bars (per-player degraded mode)', async (t) => {
  const { server, peer, a } = await world(t);
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinAsNew('Watcher3');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);

  // NO input from a. The peer's report for them must be ignored...
  peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(1) }] });
  await new Promise((r) => setTimeout(r, 300));
  // ...and their own assertion still rules.
  a.sendEvent('PlayerStatsDynamic', bars(77));
  const seen = await b.waitEvent('PlayerStatsDynamic',
    (v) => (v as { id?: number; hp?: { c?: number } })?.id === a.playerId
      && (v as { hp?: { c?: number } }).hp?.c === 77);
  assert.ok(seen, 'client-authored bars stay live for a player the input tier is not serving');
});

test('a CLIENT sending AvatarStatsBatch is ignored', async (t) => {
  const { server, a } = await world(t);
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  const wb = await b.joinAsNew('Forger');
  b.playerId = wb['playerId'] as number;
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);

  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));

  b.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(0) }] });
  const got = await Promise.race([
    a.waitEvent('SelfStats').then(() => true),
    new Promise<false>((r) => setTimeout(() => r(false), 800)),
  ]);
  assert.equal(got, false, 'only the world peer may author avatar bars');
});

// HEALING while the peer owns your bars. Potions, rest and self-cast healing all still happen
// on the CLIENT's engine (the avatar drinks nothing until the discrete-intent tier), so a
// client claim that RAISES a bar has to reach the avatar -- otherwise every potion did nothing,
// overwritten by the un-restored avatar a moment later. That opening is budgeted: "a raise is a
// restoration" is an immortality exploit without one.
test('a client heal reaches the peer, and sustained fake healing is refused', async (t) => {
  const { peer, a } = await world(t);
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  // The peer owns the bars and has hurt this player.
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', {
    entries: [{ id: a.playerId, ...bars(20) }],
  }), 150);
  t.after(() => clearInterval(reporter));
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 20);

  // A potion-sized restoration is accepted and forwarded to the avatar.
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', bars(60));
  const restore = await peer.waitEvent('AvatarRestore',
    (v) => (v as { id?: number })?.id === a.playerId);
  assert.equal((restore.value as { hp?: { c?: number } }).hp?.c, 60,
    'a legitimate heal must reach the avatar, or potions do nothing');

  // MAGICKA GOES DOWN TOO. The avatar never casts, so the client is the only thing that spends
  // magicka; a cast's cost is a LOWER claim, and under raise-only it was thrown away and then
  // refilled by the avatar's full bar -- every spell was free. A spend must reach the avatar.
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { ...bars(60), mp: { c: 10, b: 50 } });
  const spend = await peer.waitEvent('AvatarRestore',
    (v) => (v as { id?: number; mp?: unknown })?.id === a.playerId && (v as { mp?: unknown }).mp !== undefined);
  assert.equal((spend.value as { mp?: { c?: number } }).mp?.c, 10,
    'a magicka spend must reach the avatar, or casting is free while the peer owns the bars');

  // A LEVEL-UP RAISES THE MAXIMUM. The base is client-authored (nothing on the peer levels
  // anyone), so a plausibly stepped new base reaches the avatar with the current preserved --
  // while the peer ruled the bars it used to be dropped with the rest of the claim, and the
  // player who levelled mid-session fought on with the old pool.
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { ...bars(60), hp: { c: 60, b: 115 } });
  const levelUp = await peer.waitEvent('AvatarRestore',
    (v) => (v as { id?: number; hp?: { b?: number } })?.id === a.playerId && (v as { hp?: { b?: number } }).hp?.b === 115);
  assert.equal((levelUp.value as { hp?: { c?: number } }).hp?.c, 60, 'the current bar is preserved across a raised maximum');
  // ...within reason. A jump the game cannot produce is the modified-client shape: refused.
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { ...bars(60), hp: { c: 60, b: 900 } });
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(!peer.inbox.events.some((e) => e.name === 'AvatarRestore' && (e.value as { hp?: { b?: number } })?.hp?.b === 900),
    'a 785-point jump in maximum health was forwarded to the avatar');

  // OT3-737: a fatigue maximum above the stored attributes is a Fortify on the owner's engine
  // (the avatar derives its own from its mirrored copy), not a level-up step: ignored quietly,
  // neither forwarded nor refused (s446: 51 -> 152 refused as implausible on every claim).
  peer.inbox.events.length = 0;
  a.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { ft: { c: 80, b: 1500, d: 0 } });
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(!peer.inbox.events.some((e) => e.name === 'AvatarRestore' && (e.value as { ft?: { b?: number } })?.ft?.b === 1500),
    'a Fortify-raised fatigue maximum was forwarded to the avatar');
  assert.ok(!a.inbox.events.some((e) => e.name === 'Refused'),
    `a Fortify-raised fatigue maximum was refused as an implausible step: ${JSON.stringify(a.inbox.events.filter((e) => e.name === 'Refused').map((e) => e.value))}`);

  // Now the cheat: claim full health over and over. The budget (2x max health per 10s) runs
  // out and further claims are ignored -- the peer's bars stand.
  peer.inbox.events.length = 0;
  for (let i = 0; i < 40; i++) a.sendEvent('PlayerStatsDynamic', bars(100));
  await new Promise((r) => setTimeout(r, 600));
  const restores = peer.inbox.events.filter((e) => e.name === 'AvatarRestore').length;
  assert.ok(restores < 8,
    `sustained fake healing was accepted ${restores} times -- a modified client would be `
    + 'immortal while the peer owns its bars');

  // MAGICKA HAS THE SAME BUDGET (backlog 253). A spend is accepted like a restore, so the
  // raise direction was unbounded: a modified client refilled its pool at will. The peer
  // reports 50/50 here; claim 5 then 50 over and over -- each pair is a 45-point "restore".
  peer.inbox.events.length = 0;
  for (let i = 0; i < 40; i++) {
    a.sendEvent('PlayerStatsDynamic', { ...bars(20), mp: { c: 5, b: 50 } });
    a.sendEvent('PlayerStatsDynamic', { ...bars(20), mp: { c: 50, b: 50 } });
  }
  await new Promise((r) => setTimeout(r, 600));
  const refills = peer.inbox.events.filter((e) => e.name === 'AvatarRestore'
    && (e.value as { mp?: { c?: number } })?.mp?.c === 50).length;
  assert.ok(refills < 8,
    `sustained fake magicka refills were accepted ${refills} times -- casting would be free`);
});

// MAGICKA IS INTELLIGENCE TIMES A MULTIPLIER (prod 2026-10-20, a Breton Atronach): the client's
// maximum goes 50 -> 175 when the race and birthsign abilities apply and back to 50 for a moment
// after a cell change. Both edges were refused as implausible steps and the avatar kept the wrong
// pool. Up to 5x intelligence is a real character, in either direction; past it the step rule holds.
test('a racial or birthsign magicka maximum reaches the avatar; a pool past 5x intelligence does not', async (t) => {
  const { peer, a } = await world(t);
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(100) }] }), 150);
  t.after(() => clearInterval(reporter));
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 100);
  a.sendEvent('PlayerAttributes', { intelligence: 50 });
  const mpBase = (b: number) => peer.waitEvent('AvatarRestore',
    (v) => (v as { id?: number; mp?: { b?: number } })?.id === a.playerId && (v as { mp?: { b?: number } }).mp?.b === b);
  a.sendEvent('PlayerStatsDynamic', { ...bars(100), mp: { c: 50, b: 175 } });
  await mpBase(175);
  a.sendEvent('PlayerStatsDynamic', { ...bars(100), mp: { c: 50, b: 50 } });
  await mpBase(50);
  a.sendEvent('PlayerStatsDynamic', { ...bars(100), mp: { c: 50, b: 175 } });
  await mpBase(175);
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { ...bars(100), mp: { c: 50, b: 400 } });
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(!peer.inbox.events.some((e) => e.name === 'AvatarRestore' && (e.value as { mp?: { b?: number } })?.mp?.b === 400),
    'a 400-point pool on 50 intelligence was forwarded to the avatar');
});

// OT3-733 (s431 step 4): FATIGUE'S MAXIMUM IS STRENGTH + WILLPOWER + AGILITY + ENDURANCE, MODIFIED.
// A 50-point Damage Strength lowers it 50 at once and each Restore potion raises it 10, a drink
// every two seconds: the fall was refused as one implausible step and every potion inside the
// 10 s window after it too. Anything up to the four stored base attributes is a real character;
// past it the step rule holds.
test('a fatigue maximum moved by attribute damage and its restores reaches the avatar; past the attributes it does not', async (t) => {
  const { peer, a } = await world(t);
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(100) }] }), 150);
  t.after(() => clearInterval(reporter));
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 100);
  a.sendEvent('PlayerAttributes', { strength: 50, willpower: 50, agility: 50, endurance: 50 });
  await new Promise((r) => setTimeout(r, 200));
  const ftBase = (b: number) => peer.waitEvent('AvatarRestore',
    (v) => (v as { id?: number; ft?: { b?: number } })?.id === a.playerId && (v as { ft?: { b?: number } }).ft?.b === b, 3000);
  const ft = (b: number) => ({ ...bars(100), ft: { c: Math.min(80, b), b } });
  a.sendEvent('PlayerStatsDynamic', ft(200));
  await ftBase(200);
  // A 100-point damage: one fall far over the 60-point step.
  a.sendEvent('PlayerStatsDynamic', ft(100));
  await ftBase(100);
  // Five potions in a row, inside one 10 s window.
  for (const b of [110, 120, 130, 140, 150]) {
    a.sendEvent('PlayerStatsDynamic', ft(b));
    await ftBase(b);
  }
  // Past the four attributes (200): a Fortify, or a cheat -- the step rule holds (one step per window).
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', ft(600));
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(!peer.inbox.events.some((e) => e.name === 'AvatarRestore' && (e.value as { ft?: { b?: number } })?.ft?.b === 600),
    'a 600-point fatigue maximum on 200 points of attributes was forwarded to the avatar');
});

// THE GAIN, NOT THE BAR (backlog 461, s165 +6..+10 of 50; s150 +0). The client's `c` is
// `last peer report + what it healed since`, and that report is a round trip stale after every
// raise this handler applies: the next claim computed `old report + small gain`, sat BELOW the
// doc, and was ignored as an echo -- while the client had already zeroed the gain. With `d`
// the gain is applied on top of whatever the doc holds, so a heal that ticks across several
// claims lands whole; a peer-authored drop between claims still stands.
test('a claim carrying its gain as `d` lands on top of the doc, not on the stale bar it was built from', async (t) => {
  const { peer, a } = await world(t);
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  // The peer's report is pinned at 20 for the whole test: it never reflects the raises, which
  // is exactly the window the ladder lost (the report that would is still in flight).
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', {
    entries: [{ id: a.playerId, ...bars(20) }],
  }), 150);
  t.after(() => clearInterval(reporter));
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 20);
  clearInterval(reporter); // the doc keeps the last report (20) while the raises stack
  await new Promise((r) => setTimeout(r, 200));

  const restore = (want: number) => peer.waitEvent('AvatarRestore',
    (v) => (v as { id?: number; hp?: { c?: number } })?.id === a.playerId && (v as { hp?: { c?: number } }).hp?.c === want);
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 30, b: 100, d: 10 } });
  await restore(30);
  // The old shape: `c` computed on the stale report is BELOW the doc (30) -- with `d` it lands.
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 25, b: 100, d: 5 } });
  await restore(35);
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 22, b: 100, d: 2.5 } });
  const r3 = await restore(37.5);
  // THE CHANGE TRAVELS, NOT ONLY THE BAR (s165 #158: a 50-point heal reached the avatar as +42).
  // A peer report taken before the last restore landed puts the doc back to 20; the next
  // claim's absolute `c` is then 25 -- set on a body already at 37.5, it would undo two
  // restores. `g` is what the avatar adds to what it holds.
  assert.equal((r3.value as { hp?: { g?: number } }).hp?.g, 2.5, 'a restore carries its change');
  peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(20) }] });
  await new Promise((r) => setTimeout(r, 250)); // the stale report lands in the doc first
  const r4 = restore(25);
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 25, b: 100, d: 5 } });
  assert.equal(((await r4).value as { hp?: { g?: number } }).hp?.g, 5, 'the gain after a stale report is the claim, not the stale difference');
  // Gains only for health: a negative `d` is the peer's business and changes nothing.
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 5, b: 100, d: -20 } });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(peer.inbox.events.filter((e) => e.name === 'AvatarRestore').length, 0, 'a negative health gain was applied');
  // A client without `d` still lands its absolute bar.
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 60, b: 100 } });
  await restore(60);
  // Magicka takes the net change both ways on top of the doc (the report said 50/50).
  a.sendEvent('PlayerStatsDynamic', { mp: { c: 45, b: 50, d: -20 } });
  const spend = await peer.waitEvent('AvatarRestore',
    (v) => (v as { id?: number; mp?: unknown })?.id === a.playerId && (v as { mp?: unknown }).mp !== undefined);
  assert.equal((spend.value as { mp?: { c?: number } }).mp?.c, 30, 'a spend as `d` lands on the doc, not on the stale bar');
  // Capped at the base, and still budgeted: `d` widens nothing.
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 60, b: 100, d: 5000 } });
  await restore(100);
  peer.inbox.events.length = 0;
  for (let i = 0; i < 40; i++) {
    a.sendEvent('PlayerStatsDynamic', { hp: { c: 100, b: 100, d: -90 } });
    a.sendEvent('PlayerStatsDynamic', { mp: { c: 50, b: 50, d: -45 } });
    a.sendEvent('PlayerStatsDynamic', { mp: { c: 50, b: 50, d: 45 } });
  }
  await new Promise((r) => setTimeout(r, 600));
  const refills = peer.inbox.events.filter((e) => e.name === 'AvatarRestore'
    && (e.value as { mp?: { c?: number } })?.mp?.c === 50).length;
  assert.ok(refills < 8, `sustained fake magicka refills through \`d\` were accepted ${refills} times`);
});

// s150 ON THE WIRE (backlog 460, #115 `35 -> 35` with the client's own bar at 59 and the claim
// `59+24.0`). The exact ladder the scenario walks, in both shapes identity.lua can send it:
// the peer reports 35/35; sethpbase steps the maximum (a claim with `d: 0`, base moved); the
// peer confirms 35/95; the queued 8 h rest heals +24 and the claim says so -- as the peer-rules
// branch's bare `{hp}` or, when the report went stale on the client, the full triple with `d`
// on hp only. Either must reach the avatar as 59/95, inside the base-step window and all.
test('the s150 ladder: a base step then a rest gain, in both claim shapes, land 59/95 on the avatar', async (t) => {
  const { peer, a } = await world(t);
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  let report = { hp: { c: 35, b: 35 }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 100 } };
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...report }] }), 150);
  t.after(() => clearInterval(reporter));
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { b?: number } })?.hp?.b === 35);
  const restore = (c: number, b: number) => peer.waitEvent('AvatarRestore',
    (v) => (v as { id?: number; hp?: { c?: number; b?: number } })?.id === a.playerId
      && (v as { hp?: { c?: number } }).hp?.c === c && (v as { hp?: { b?: number } }).hp?.b === b);
  // sethpbase:95 -- the peer-rules branch claims the moved base with no gain.
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 35, b: 95, d: 0 } });
  await restore(35, 95);
  report = { ...report, hp: { c: 35, b: 95 } };
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { b?: number } })?.hp?.b === 95);
  // The rest: +24 banked, claimed on top of the peer's 35 (the shape #115 printed).
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 59, b: 95, d: 24 } });
  await restore(59, 95);
  // The same rest said from the stale-peer branch: the full snapshot, gain on hp only, the
  // client's own fatigue and magicka riding along (the peer never healed: report still 35).
  peer.inbox.events.length = 0;
  await new Promise((r) => setTimeout(r, 400)); // the pinned report puts the doc back at 35
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 59, b: 95, d: 24 }, mp: { c: 50, b: 50 }, ft: { c: 100, b: 100 } });
  await restore(59, 95);
});

// ACTIVE EFFECTS reach the avatar. Levitate, Water Walking, a potion: cast or drunk on the
// client, applied to that body only -- and the peer's avatar is what physics and NPC awareness
// run against. The client diffs its temporary effects; the server checks the shape and forwards.
test("a client's active effects are forwarded to the peer for the avatar, and garbage is not", async (t) => {
  const { peer, a } = await world(t);
  peer.inbox.events.length = 0;
  // #359: an add needs a source the player has -- a spell in the book or an item in the bag.
  a.sendEvent('PlayerActiveSpells', { add: [{ key: '6', id: 'levitate', effects: [0] }], remove: [] });
  a.sendEvent('PlayerSpellbook', { add: ['levitate', 'fortify_speed'] });
  a.sendEvent('PlayerInventory', { items: [{ id: 'p_water_walking_s', n: 1 }] });
  a.sendEvent('ChatSend', { text: 'srcfence' });
  await peer.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'srcfence');
  assert.equal(peer.inbox.events.filter((e) => e.name === 'AvatarActiveSpells').length, 0,
    'an effect from a source the player does not have reached the avatar (#359)');
  a.sendEvent('PlayerActiveSpells', {
    add: [{ key: '7', id: 'levitate', effects: [0] }, { key: '8', id: 'p_water_walking_s', effects: [0, 1] }],
    remove: [{ key: '3', id: 'chameleon' }],
  });
  const got = await peer.waitEvent('AvatarActiveSpells', (v) => (v as { id?: number })?.id === a.playerId);
  const body = got.value as { add: { id: string; effects: number[] }[]; remove: { id: string }[] };
  assert.deepEqual(body.add.map((s) => s.id), ['levitate', 'p_water_walking_s'], 'both adds reach the peer');
  assert.deepEqual(body.add[1]!.effects, [0, 1], 'effect indexes travel whole');
  assert.equal(body.remove[0]!.id, 'chameleon', 'the removal reaches the peer');

  // Malformed: an effect index out of any spell's range is refused as a whole message.
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerActiveSpells', { add: [{ key: '9', id: 'levitate', effects: [99] }], remove: [] });
  a.sendEvent('PlayerActiveSpells', { add: [{ key: '10', id: 'fortify_speed', effects: [0] }], remove: [] });
  const next = await peer.waitEvent('AvatarActiveSpells', (v) => (v as { id?: number })?.id === a.playerId);
  assert.equal((next.value as { add: { id: string }[] }).add[0]!.id, 'fortify_speed',
    'the malformed message was dropped, the well-formed one after it was forwarded');

  // The ROLLED magnitude rides with each effect (-1 = none), so the avatar applies the owner's
  // roll instead of its own -- a different Fortify Speed roll is a different speed. A list that
  // is out of step with the indexes, or not a sane number, refuses the op like a bad index.
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerActiveSpells', { add: [{ key: '11', id: 'fortify_speed', effects: [0], mags: [1e9] }], remove: [] });
  a.sendEvent('PlayerActiveSpells', { add: [{ key: '12', id: 'fortify_speed', effects: [0], mags: [3, 4] }], remove: [] });
  a.sendEvent('PlayerActiveSpells', { add: [{ key: '13', id: 'p_water_walking_s', effects: [0, 1], mags: [-1, 12.5] }], remove: [] });
  const rolled = await peer.waitEvent('AvatarActiveSpells', (v) => (v as { id?: number })?.id === a.playerId);
  const r = (rolled.value as { add: { key: string; mags?: number[] }[] }).add[0]!;
  assert.equal(r.key, '13', 'the out-of-range and out-of-step magnitude lists were dropped');
  assert.deepEqual(r.mags, [-1, 12.5], 'rolled magnitudes travel whole');
});

// WHAT THE WORLD DID TO THE AVATAR comes back. A bite on the peer puts a disease in the avatar's
// spell list; a hostile Paralyze lands on it as an effect. Both must reach the owner's own body,
// the disease persisted; and no client may curse another by sending the batch itself.
test("the peer's report of a disease and a hostile effect reaches the owner; a client's does not", async (t) => {
  const { server, peer, a } = await world(t);
  a.inbox.events.length = 0;
  peer.sendEvent('AvatarEffectsBatch', { entries: [{
    id: a.playerId, spellsAdd: ['ataxia'],
    effectsAdd: [{ id: 'paralyze', effects: [0] }, { id: 'burden', effects: [0], mags: [17] }], effectsRemove: [{ id: 'burden' }],
  }] });
  const spells = await a.waitEvent('SelfSpells');
  assert.deepEqual((spells.value as { add: string[] }).add, ['ataxia'], 'the disease reaches the owner');
  const fx = await a.waitEvent('SelfActiveSpells');
  const v = fx.value as { add: { id: string; effects: number[] }[]; remove: { id: string }[] };
  assert.equal(v.add[0]!.id, 'paralyze'); assert.deepEqual(v.add[0]!.effects, [0]);
  assert.deepEqual((v.add[1] as { mags?: number[] }).mags, [17], 'the peer\'s roll reaches the owner');
  assert.equal(v.remove[0]!.id, 'burden');
  // Persisted: a rejoin restores the disease (the record the welcome carries lists it).
  await server.flush();

  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinAsNew('Curser');
  await b.waitEvent('PlayerList');
  a.inbox.events.length = 0;
  b.sendEvent('AvatarEffectsBatch', { entries: [{ id: a.playerId, spellsAdd: ['corprus'] }] });
  b.sendEvent('ChatSend', { text: 'cursefence' });
  await a.waitEvent('ChatMessage', (vv) => (vv as { text?: string }).text === 'cursefence');
  assert.equal(a.inbox.events.filter((e) => e.name === 'SelfSpells').length, 0, 'a client cursed another player');
});

// WHAT OTHERS SEE. Invisibility and Chameleon exist for other people's eyes, and the op went
// to the peer alone: a friend who cast it stayed solid on every screen. Every other client
// now gets the same op (and keeps the visible part for the puppet), and a late joiner is
// handed what each player is under right now.
test("a player's active effects reach the other clients, and a late joiner is caught up", async (t) => {
  const { server, peer, a } = await world(t);
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  const { playerId: bId } = await b.joinAsNew('Watcher');
  await b.waitEvent('PlayerList');
  // OT3-509: the op goes to those in view of A (and the peer), not to the whole world.
  b.sendCellChange('0,0', 0, 0, 0);
  await b.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === bId);
  b.inbox.events.length = 0;
  a.sendEvent('PlayerSpellbook', { add: ['invisibility'] }); // #359: the source must be known
  a.sendEvent('PlayerActiveSpells', { add: [{ key: '7', id: 'invisibility', effects: [0] }], remove: [] });
  const seen = await b.waitEvent('AvatarActiveSpells', (v) => (v as { id?: number })?.id === a.playerId);
  assert.equal((seen.value as { add: { id: string }[] }).add[0]!.id, 'invisibility', 'the observer gets the op');
  // OT3-1063 (finding 012): a live op plays the landing burst on the observer's puppet...
  assert.equal((seen.value as { resync?: boolean }).resync, undefined, 'a live op is not a resync');
  await peer.waitEvent('AvatarActiveSpells', (v) => (v as { id?: number })?.id === a.playerId);

  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const { playerId: cId } = await c.joinAsNew('Latecomer');
  await c.waitEvent('PlayerList');
  // OT3-1063 (finding 013): the catch-up comes with A's looks, when A comes into view.
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(c.inbox.events.filter((e) => e.name === 'AvatarActiveSpells').length, 0, 'not before A is in view');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === cId);
  const catchUp = await c.waitEvent('AvatarActiveSpells', (v) => (v as { id?: number })?.id === a.playerId);
  assert.deepEqual((catchUp.value as { add: { key: string; id: string }[] }).add.map((s) => s.id), ['invisibility'],
    'a late joiner is told what A is under');
  // ...a join's catch-up does not (it was cast before the joiner looked): only the glows show.
  assert.equal((catchUp.value as { resync?: boolean }).resync, true, 'the catch-up is marked a resync');

  // Gone means gone: after the removal a newer joiner hears nothing about it.
  a.sendEvent('PlayerActiveSpells', { add: [], remove: [{ key: '7', id: 'invisibility' }] });
  await b.waitEvent('AvatarActiveSpells', (v) => ((v as { remove?: unknown[] })?.remove?.length ?? 0) > 0);
  const d = await TestClient.connect(server.port);
  t.after(() => d.close());
  const { playerId: dId } = await d.joinAsNew('Later');
  await d.waitEvent('PlayerList');
  d.sendCellChange('0,0', 0, 0, 0);
  await d.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === dId);
  await new Promise((r) => setTimeout(r, 300));
  const told = d.inbox.events.filter((e) => e.name === 'AvatarActiveSpells').map((e) => (e.value as { add?: unknown[] }).add?.length ?? 0);
  assert.deepEqual(told, [0], 'under nothing any more (finding 2288: said, for whoever saw the spell and went away)');
});

// Finding 1860: a door or a taken cup ends Invisibility and leaves the spell's other effect running. The owner's
// page says so (`shown`): those in view and the peer hear it, and whoever comes later is not told of the Invisibility.
test('finding 1860: seen again while the spell runs on: friends, the peer and a late joiner know', async (t) => {
  const { server, peer, a } = await world(t);
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === playerId);
    return c;
  };
  const b = await join('Watcher');
  a.sendEvent('PlayerSpellbook', { add: ['khajiit'] });
  a.sendEvent('PlayerActiveSpells', { add: [{ key: '7', id: 'khajiit', effects: [0, 1], mags: [1, 50] }], remove: [] });
  await b.waitEvent('AvatarActiveSpells', (v) => (v as { id?: number }).id === a.playerId);
  a.sendEvent('PlayerActiveSpells', { add: [], remove: [], shown: [{ key: '7', effects: [1] }, { key: 'nobody', effects: [0] }] });
  const isShown = (v: unknown): boolean => ((v as { shown?: unknown[] }).shown?.length ?? 0) > 0;
  for (const c of [b, peer]) {
    const got = (await c.waitEvent('AvatarActiveSpells', isShown, 3000)).value as { id: number; shown: { key: string; effects: number[] }[] };
    assert.equal(got.id, a.playerId);
    assert.deepEqual(got.shown[0], { key: '7', effects: [1] });
  }
  a.sendEvent('PlayerActiveSpells', { add: [], remove: [], shown: [{ key: '7', effects: [] }] }); // nothing left is a `remove`: refused
  const c = await join('Latecomer');
  const add = ((await c.waitEvent('AvatarActiveSpells', (v) => (v as { id?: number }).id === a.playerId)).value as { add: { effects: number[]; mags: number[] }[] }).add;
  assert.deepEqual([add.length, add[0]!.effects, add[0]!.mags], [1, [1], [50]], 'the late joiner is told of the other half alone');
});

// OT3-1063 (finding 013): A FRIEND WHO CAST OUT OF VIEW. The op went only to those in view
// (OT3-509), so whoever walked up to A afterwards saw A solid, unlit, unshielded for the
// effect's whole duration. Coming into view hands over what A is under, as a resync, either way
// round: B walking to A, and A walking to B.
test('OT3-1063: coming into view of a player hands over what they are under (a resync)', async (t) => {
  const { server, a } = await world(t);
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  const { playerId: bId } = await b.joinAsNew('Wanderer');
  await b.waitEvent('PlayerList');
  b.sendCellChange("Arrille's Tradehouse", 0, 0, 0); // indoors: out of A's view
  await b.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === bId);
  b.inbox.events.length = 0;
  a.sendEvent('PlayerSpellbook', { add: ['invisibility'] });
  a.sendEvent('PlayerActiveSpells', { add: [{ key: '9', id: 'invisibility', effects: [0] }], remove: [] });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(b.inbox.events.filter((e) => e.name === 'AvatarActiveSpells').length, 0, 'B is out of view: no op (OT3-509)');
  b.sendCellChange('0,0', 0, 0, 0);
  const got = await b.waitEvent('AvatarActiveSpells', (v) => (v as { id?: number })?.id === a.playerId);
  const body = got.value as { add: { key: string; id: string }[]; resync?: boolean };
  assert.deepEqual(body.add.map((s) => s.id), ['invisibility'], 'B walking up to A learns what A is under');
  assert.equal(body.resync, true, 'as a resync: no landing burst on B\'s screen');
  // ...and the other way round: A walks to where B now stands, after B stepped away again.
  b.sendCellChange("Arrille's Tradehouse", 0, 0, 0);
  await b.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === bId && (v as { cellKey?: string }).cellKey === "Arrille's Tradehouse");
  b.inbox.events.length = 0;
  a.sendCellChange("Arrille's Tradehouse", 100, 0, 0);
  const again = await b.waitEvent('AvatarActiveSpells', (v) => (v as { id?: number })?.id === a.playerId);
  assert.equal((again.value as { resync?: boolean }).resync, true, 'A walking up to B: the same catch-up');
});

// A DEATH THE PEER DOES NOT CONFIRM IS NOT A DEATH. The raise-only path already refuses a
// client's hp claim while the peer rules -- but the death EVENT was taken on faith, and a
// respawn is a free full heal and a teleport. With the peer reporting a living body the
// event is dropped and counted; once the peer reports zero it is honoured.
test("a client's PlayerDeath is ignored while the peer reports it alive, honoured once the peer reports 0", async (t) => {
  const { server, peer, a } = await world(t);
  let seq = 0;
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  let hp = 42;
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(hp) }] }), 100);
  t.after(() => clearInterval(reporter));
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 42);

  a.inbox.events.length = 0;
  a.sendEvent('PlayerDeath', {});
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(a.inbox.events.filter((e) => e.name === 'PlayerResurrect').length, 0, 'a free respawn on a client\'s say-so');
  const o = await (await fetch(`http://127.0.0.1:${server.port}/admin/api/overview`, { headers: { authorization: 'Bearer stats-dash' } })).json() as { players: { account: string; anomalies: Record<string, number> }[] };
  assert.equal(o.players.find((p) => p.account === 'runner')?.anomalies.death_unconfirmed, 1, 'the claimed death is recorded for moderation');

  // Refused AGAIN (the client's 5 s resend): stand it back up where it lies, at the peer's hp.
  a.sendEvent('PlayerDeath', {});
  const up = await a.waitEvent('PlayerResurrect', () => true, 3000);
  assert.deepEqual(up.value, { restoreHp: false, standUp: true, hp: 42 }, 'no refill, no teleport');
  a.inbox.events.length = 0;

  hp = 0;
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 0);
  a.sendEvent('PlayerDeath', {});
  await a.waitEvent('PlayerResurrect', () => true, 3000);
});

// OT3-1512 (finding 077): THE RESEND OF A DEATH ALREADY TAKEN. The client resends PlayerDeath
// every 5 s until it is stood up; one landing just after the respawn refilled the body read as a
// death the peer contradicts: death_unconfirmed on an honest player (live: hp 55, 1 s after
// respawn.sent). The same numbered death is dropped quietly; a new number is still judged.
test('OT3-1512: a death resend landing after the respawn is not an unconfirmed death', async (t) => {
  const { server, peer, a } = await world(t);
  let seq = 0;
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  let hp = 0;
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(hp) }] }), 100);
  t.after(() => clearInterval(reporter));
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 0);
  a.sendEvent('PlayerDeath', { n: 1 });
  await a.waitEvent('PlayerResurrect', () => true, 3000);
  hp = 55; // the respawn's refill, on the body
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 55, 3000);
  a.inbox.events.length = 0;
  a.sendEvent('PlayerDeath', { n: 1 });
  a.sendEvent('PlayerDeath', { n: 1 });
  await new Promise((r) => setTimeout(r, 400));
  const anomalies = async () => ((await (await fetch(`http://127.0.0.1:${server.port}/admin/api/overview`, { headers: { authorization: 'Bearer stats-dash' } })).json()) as { players: { account: string; anomalies: Record<string, number> }[] })
    .players.find((p) => p.account === 'runner')?.anomalies.death_unconfirmed ?? 0;
  assert.equal(await anomalies(), 0, 'the resend counted as an unconfirmed death');
  assert.equal(a.inbox.events.filter((e) => e.name === 'PlayerResurrect').length, 0, 'nothing sent for a resend');
  a.sendEvent('PlayerDeath', { n: 2 }); // a new death the peer does not confirm is still judged
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await anomalies(), 1);
});

// A CORPSE IS NOT HEALED, AND ITS DEATH IS NOT REFUSED (s22 #172, backlog 520). A raise claimed
// between the peer's last report (dead) and the client's PlayerDeath -- a regen tick, a restore
// racing the death -- used to land on the doc, lift it above 0, and get the one death the client
// sends refused as unconfirmed: dead for good.
test('a heal claimed onto a dead avatar neither lifts the doc nor blocks the respawn', async (t) => {
  const { peer, a } = await world(t);
  let seq = 0;
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(0) }] }), 100);
  t.after(() => clearInterval(reporter));
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 0);
  clearInterval(reporter); // the next report is still in flight: the window the heal lands in
  await new Promise((r) => setTimeout(r, 200));
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 5, b: 100, d: 5 } });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(peer.inbox.events.filter((e) => e.name === 'AvatarRestore' && (e.value as { hp?: unknown }).hp !== undefined).length, 0,
    'a heal went onto a corpse');
  a.inbox.events.length = 0;
  a.sendEvent('PlayerDeath', {});
  await a.waitEvent('PlayerResurrect', () => true, 3000);
});

// OT3-175 follow-up (s631): right after a respawn the client's tracker measured the refill
// (the corpse's 0 -> the respawn's half) as a heal and claimed it; raise() added it to the body's
// half (17 + 17 = 34). Inside the grace a claim's gain is not taken; after it, a heal is.
test("a respawn's own refill claimed as a gain does not reach the avatar; a heal after the grace does", async (t) => {
  const { peer, a } = await world(t);
  let seq = 0;
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  let body = { hp: { c: 0, b: 35 }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 100 } };
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...body }] }), 100);
  t.after(() => clearInterval(reporter));
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 0);
  a.sendEvent('PlayerDeath', {});
  await a.waitEvent('PlayerResurrect', () => true, 3000);
  body = { hp: { c: 17, b: 35 }, mp: { c: 25, b: 50 }, ft: { c: 50, b: 100 } }; // the weakened half, on the body
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 17, 3000);
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 34, b: 35, d: 17 }, mp: { c: 0, b: 50, d: -25 } }); // the refill as a gain; the half as a spend
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(peer.inbox.events.filter((e) => e.name === 'AvatarRestore').length, 0,
    "the respawn's refill (or its halved magicka) was claimed onto the avatar");
  await new Promise((r) => setTimeout(r, 2_000)); // past the grace
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 22, b: 35, d: 5 } }); // a real potion
  const heal = await peer.waitEvent('AvatarRestore', (v) => (v as { hp?: { g?: number } })?.hp?.g === 5, 3000);
  assert.ok(heal, 'a heal after the grace still reaches the avatar');
});

// A REST THAT WAS REFUSED HEALED NOBODY. A guest's wait dialog restores their local body for
// the hours it asked for; the server refuses the hours (timeSkip=owner) and the clock never
// moves -- but the raise that followed was claimed like a potion: a full heal in zero world
// time, repeatable. The claim behind a refused rest is dropped.
test('the heal behind a refused rest does not reach the avatar', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 }, rules: { timeSkip: 'off' } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  // The peer HOLDS the cell, as on a live world: bars are only taken from a simulated avatar.
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const welcome = await a.joinAsNew('Sleeper');
  a.playerId = welcome['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  let seq = 0;
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(35) }] }), 100);
  t.after(() => clearInterval(reporter));
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 35);

  a.sendEvent('WorldTimeRequest', { advanceHours: 8, reason: 'rest' });
  await a.waitEvent('WorldTimeRefused');
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 95, b: 100 } }); // the rest's healing, claimed
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(peer.inbox.events.filter((e) => e.name === 'AvatarRestore').length, 0, 'the refused rest\'s heal reached the avatar');

  // A potion after the window is still a heal.
  await new Promise((r) => setTimeout(r, 4_000));
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 60, b: 100 } });
  await peer.waitEvent('AvatarRestore', (v) => (v as { id?: number })?.id === a.playerId, 3000);
});

test('a base raise behind a refused rest lands the base without the heal', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 }, rules: { timeSkip: 'off' } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  // The peer HOLDS the cell, as on a live world: bars are only taken from a simulated avatar.
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const welcome = await a.joinAsNew('Leveller');
  a.playerId = welcome['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  let seq = 0;
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(35) }] }), 100);
  t.after(() => clearInterval(reporter));
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 35);

  a.sendEvent('WorldTimeRequest', { advanceHours: 8, reason: 'rest' });
  await a.waitEvent('WorldTimeRefused');
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 110, b: 110 } }); // levelled up inside the window
  const restore = (await peer.waitEvent('AvatarRestore', (v) => (v as { id?: number })?.id === a.playerId, 3000)).value as { hp?: { c: number; b: number } };
  assert.equal(restore.hp?.b, 110, 'the level-up base was dropped with the refused rest');
  assert.equal(restore.hp?.c, 35, 'the refused rest\'s heal reached the avatar');
});

// Backlog 92 -- pins playerstate.ts handleAvatarStatsBatch's `&& hp.c > 0` on the not-driving
// gate (commit 2cb3dc66): a peer DEATH report lands for an input-less (alt-tabbed) player;
// a living report for the same player is still gated.
test('backlog 92: a peer hp-0 report lands for a non-driving player, hp 1 stays gated', async (t) => {
  const { server, peer, a } = await world(t);
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinAsNew('Watcher92');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);
  // NO input from a, ever: lastInputAt is undefined, so the peer's answer does not rule.
  peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(1) }] });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(a.inbox.events.filter((e) => e.name === 'SelfStats').length, 0, 'a living report for a non-driver is gated');
  assert.equal(b.inbox.events.filter((e) => e.name === 'PlayerStatsDynamic' && (e.value as { id?: number }).id === a.playerId).length, 0);

  peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(0) }] });
  const self = await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 0);
  assert.ok(self, 'the avatar died in the world: the death reaches its owner even while not driving');
  await b.waitEvent('PlayerStatsDynamic',
    (v) => (v as { id?: number; hp?: { c?: number } })?.id === a.playerId && (v as { hp?: { c?: number } }).hp?.c === 0);
});

// Backlog 134 -- pins playerstate.ts `speed: baseSpeed(ctx, p)` on the peer relay (commit
// 5c0c177f): the owner's base Speed from the doc rides PlayerStatsDynamic to observers.
test('backlog 134: PlayerStatsDynamic carries the owner\'s base Speed from the doc', async (t) => {
  const { server, peer, a } = await world(t);
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinAsNew('Watcher134');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);
  a.sendEvent('PlayerAttributes', { speed: 73 }); // first declaration: accepted as chargen's
  await new Promise((r) => setTimeout(r, 200));

  let seq = 0;
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(42) }] }), 100);
  t.after(() => clearInterval(reporter));
  const seen = await b.waitEvent('PlayerStatsDynamic',
    (v) => (v as { id?: number; hp?: { c?: number } })?.id === a.playerId && (v as { hp?: { c?: number } }).hp?.c === 42);
  assert.equal((seen.value as { speed?: number }).speed, 73, 'the puppet must run at the owner\'s Speed, not the template\'s');
});

// Backlog 312 -- pins playerstate.ts's `/^(Light|Medium|Heavy) Armor Hit$/` whitelist on
// SelfStats.blk (commit cfb2a83f): one shield sound name passes, anything else is dropped.
test('backlog 312: SelfStats.blk relays a whitelisted armor hit sound and drops anything else', async (t) => {
  const { server, peer, a } = await world(t);
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinAsNew('Watcher312');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);
  let seq = 0;
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  let blk = 'Medium Armor Hit';
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(42), blk }] }), 100);
  t.after(() => clearInterval(reporter));
  const ok = await a.waitEvent('SelfStats', (v) => (v as { blk?: unknown })?.blk !== undefined);
  assert.equal((ok.value as { blk: string }).blk, 'Medium Armor Hit');

  // OT3-1063 finding 575: and whoever stands near sees and hears the block, on the blocker's copy.
  const seen = await b.waitEvent('PlayerStatsDynamic', (v) => (v as { id?: number; blk?: unknown })?.id === a.playerId && (v as { blk?: unknown }).blk !== undefined, 3000);
  assert.equal((seen.value as { blk: string }).blk, 'Medium Armor Hit');

  blk = 'Foo Hit'; // not a shield sound: the client would play whatever name it is handed
  await new Promise((r) => setTimeout(r, 250));
  a.inbox.events.length = 0;
  const selfs = () => a.inbox.events.filter((e) => e.name === 'SelfStats');
  await a.waitUntil(() => selfs().length >= 2, 'two SelfStats after the switch');
  for (const e of selfs()) {
    assert.equal((e.value as { blk?: unknown }).blk, undefined, 'a non-whitelisted blk must not reach the owner');
  }
});

// Finding 2675: the peer's engine picks what a struck player cries out; they and whoever stands near hear it.
test('finding 2675: the cry of a struck player goes to them and to who stands near, a file of a voice only', async (t) => {
  const { server, peer, a } = await world(t);
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinAsNew('Watcher2675');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);
  let seq = 0;
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  let cry = 'Vo\\n\\m\\Hit_NM001.mp3', arm = 'Heavy Armor Hit'; // arm: finding 2781
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(42), cry, arm }] }), 100);
  t.after(() => clearInterval(reporter));
  const has = (v: unknown): boolean => (v as { cry?: unknown })?.cry !== undefined;
  const own = (await a.waitEvent('SelfStats', has)).value as { cry: string; arm?: string };
  assert.equal(own.cry, cry);
  assert.equal(own.arm, arm, 'finding 2781: a blow rings on their armour');
  const seen = await b.waitEvent('PlayerStatsDynamic', (v) => (v as { id?: number })?.id === a.playerId && has(v), 3000);
  assert.equal((seen.value as { cry: string }).cry, cry);
  assert.equal((seen.value as { arm?: string }).arm, arm, 'and who stands near hears it too');

  cry = 'textures/a.dds'; arm = 'Explosion';
  await new Promise((r) => setTimeout(r, 250));
  a.inbox.events.length = 0;
  const selfs = () => a.inbox.events.filter((e) => e.name === 'SelfStats');
  await a.waitUntil(() => selfs().length >= 2, 'two SelfStats after the switch');
  assert.ok(selfs().every((e) => !has(e.value) && (e.value as { arm?: unknown }).arm === undefined));
});

// Finding 1373: a spell is resisted on the peer, so only the peer knows; the caster's client says the
// original's line. Theirs alone: nobody else is told, and nothing but the three words passes.
test('finding 1373: SelfStats.rs tells a player that a spell was resisted, and only them', async (t) => {
  const { server, peer, a } = await world(t);
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinAsNew('Watcher1373');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);
  let seq = 0;
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  let rs = 'target';
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(42), rs }] }), 100);
  t.after(() => clearInterval(reporter));
  const ok = await a.waitEvent('SelfStats', (v) => (v as { rs?: unknown })?.rs !== undefined);
  assert.equal((ok.value as { rs: string }).rs, 'target');
  const seen = await b.waitEvent('PlayerStatsDynamic', (v) => (v as { id?: number })?.id === a.playerId, 3000);
  assert.equal((seen.value as { rs?: unknown }).rs, undefined, 'not told to who stands near');
  rs = 'anything';
  await new Promise((r) => setTimeout(r, 250));
  a.inbox.events.length = 0;
  const selfs = () => a.inbox.events.filter((e) => e.name === 'SelfStats');
  await a.waitUntil(() => selfs().length >= 2, 'two SelfStats after the switch');
  for (const e of selfs()) assert.equal((e.value as { rs?: unknown }).rs, undefined, 'another word must not reach the player');
});

// #106 -- pins playerstate.ts drivingWindowMs on the harness seam: a streamed retail harness
// client renders at ~1 fps, so its input frames arrive up to 8 s apart (measured:
// `simpeer.avatar_stats_gated` lastInputAgoMs 5895 in s149, 8065 in s143) and every bar the
// peer simulated was dropped as "not driving" -- the drowning s149 measures never reached the
// screen and the base it claimed never reached the avatar. A real client keeps the 5 s rule.
test("#106: a stuttering harness client still gets the peer's bars; a real one does not", async (t) => {
  for (const harness of [true, false]) {
    const server = await startServer({
      requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16, harness } },
    });
    t.after(() => server.close());
    const peer = await TestClient.simPeer(server.port, PEER_PASS);
    // The peer HOLDS the cell, as on a live world: bars are only taken from a simulated avatar.
    peer.sendCellChange('0,0', 0, 0, 0);
    await peer.waitEvent('ActorAuthorityGrant');
    t.after(() => peer.close());
    const a = await TestClient.connect(server.port);
    t.after(() => a.close());
    const welcome = await a.joinAsNew(harness ? 'Stutterer' : 'Smooth');
    a.playerId = welcome['playerId'] as number;
    await a.waitEvent('PlayerList');
    a.sendCellChange('0,0', 0, 0, 0);
    a.sendInput({ move: 1 }, 1); // ONE input frame, then a long silence: the 1 fps bot's gap
    await new Promise((r) => setTimeout(r, 5_600)); // past INPUT_DRIVING_MS (5 s)
    a.inbox.events.length = 0;
    peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(42) }] });
    if (harness) {
      const seen = await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 42, 3000);
      assert.ok(seen, "the harness seam must keep the peer's bars flowing to a stuttering bot");
    } else {
      await new Promise((r) => setTimeout(r, 600));
      assert.equal(a.inbox.events.filter((e) => e.name === 'SelfStats').length, 0,
        'an input-less client outside the harness must keep asserting its own bars');
    }
  }
});

// A FALL THE OWNER'S ENGINE MEASURED (WoW model). The avatar is placed on the owner's poses and
// never falls by itself, so a long fall cost nothing: the peer's next report restored the
// owner's bar. The owner's claim carries hp.fall and the server takes it off the avatar -- a
// LOSS only (a modified client can hurt nobody but itself), and only under clientAuthority.
for (const clientAuthority of [true, false]) {
  test(`hp.fall ${clientAuthority ? 'is taken off the avatar under the WoW model' : 'is ignored under the replay model (the avatar falls itself)'}`, async (t) => {
    const server = await startServer({
      requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16, clientAuthority }, rules: { respawnDelaySeconds: 0 } as never },
    });
    t.after(() => server.close());
    const peer = await TestClient.simPeer(server.port, PEER_PASS);
    // The peer HOLDS the cell, as on a live world: bars are only taken from a simulated avatar.
    peer.sendCellChange('0,0', 0, 0, 0);
    await peer.waitEvent('ActorAuthorityGrant');
    t.after(() => peer.close());
    const a = await TestClient.connect(server.port);
    t.after(() => a.close());
    a.playerId = (await a.joinAsNew('Faller'))['playerId'] as number;
    await a.waitEvent('PlayerList');
    a.sendCellChange('0,0', 0, 0, 0);
    let seq = 0;
    const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
    t.after(() => clearInterval(timer));
    const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(90) }] }), 150);
    t.after(() => clearInterval(reporter));
    await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 90);
    peer.inbox.events.length = 0;
    a.sendEvent('PlayerStatsDynamic', { hp: { c: 90, b: 100, fall: 35 } });
    await new Promise((r) => setTimeout(r, 400));
    const restore = peer.inbox.events.find((e) => e.name === 'AvatarRestore' && (e.value as { id?: number }).id === a.playerId);
    if (clientAuthority) {
      assert.ok(restore, 'the fall never reached the avatar');
      const hp = (restore!.value as { hp?: { c?: number; g?: number } }).hp;
      assert.equal(hp?.c, 55, 'the avatar must lose what the fall cost');
      assert.equal(hp?.g, -35, 'as a change, so a report in flight does not undo it');
    } else {
      assert.equal(restore, undefined, 'under the replay model the avatar falls itself: no second charge');
    }
    // A fall that knocked the owner down lays the avatar down (its own AvatarRestore, kd only).
    peer.inbox.events.length = 0;
    a.sendEvent('PlayerStatsDynamic', { hp: { c: 90, b: 100, kd: true } });
    await new Promise((r) => setTimeout(r, 400));
    const kd = peer.inbox.events.find((e) => e.name === 'AvatarRestore' && (e.value as { kd?: boolean }).kd === true);
    if (clientAuthority) assert.deepEqual(kd?.value, { id: a.playerId, kd: true }, 'the knockdown never reached the avatar');
    else assert.equal(kd, undefined, 'under the replay model the avatar falls, and is knocked down, itself');
  });
}

// OT3-622: A CLIENT SCRIPT HURTING ITS OWN PLAYER (Keening / Sunder without Wraithguard drain
// 50-125 hp/s; a scripted trap). It ran on the owner's engine only, so the peer's next report
// erased it, and a lethal burst was refused as death_unconfirmed and the player stood back up.
// The owner now claims the drop as hp.script / ft.script and the server takes it off the avatar
// under either model (the avatar never runs the owner's scripts); a LOSS only, capped at the bar.
for (const clientAuthority of [true, false]) {
  test(`hp.script / ft.script are taken off the avatar (clientAuthority=${clientAuthority}), a lethal one kills`, async (t) => {
    const server = await startServer({
      requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16, clientAuthority }, rules: { respawnDelaySeconds: 0 } as never },
    });
    t.after(() => server.close());
    const peer = await TestClient.simPeer(server.port, PEER_PASS);
    peer.sendCellChange('0,0', 0, 0, 0);
    await peer.waitEvent('ActorAuthorityGrant');
    t.after(() => peer.close());
    const a = await TestClient.connect(server.port);
    t.after(() => a.close());
    a.playerId = (await a.joinAsNew('Keening'))['playerId'] as number;
    await a.waitEvent('PlayerList');
    a.sendCellChange('0,0', 0, 0, 0);
    let seq = 0;
    const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
    t.after(() => clearInterval(timer));
    let hp = 90;
    const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(hp) }] }), 150);
    t.after(() => clearInterval(reporter));
    await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 90);
    const restores = () => peer.inbox.events.filter((e) => e.name === 'AvatarRestore' && (e.value as { id?: number }).id === a.playerId)
      .map((e) => e.value as { hp?: { c?: number; g?: number }; ft?: { c?: number; g?: number } });

    // A non-lethal drain: health and fatigue, as a change the avatar adds.
    peer.inbox.events.length = 0;
    a.sendEvent('PlayerStatsDynamic', { hp: { c: 90, b: 100, d: 0, script: 30 }, ft: { c: 80, b: 100, d: 0, script: 20 } });
    await new Promise((r) => setTimeout(r, 400));
    const drain = restores();
    assert.equal(drain.length, 1, 'the script damage never reached the avatar');
    assert.equal(drain[0]?.hp?.c, 60, 'the avatar must lose what the script took');
    assert.equal(drain[0]?.hp?.g, -30, 'as a change, so a report in flight does not undo it');
    assert.equal(drain[0]?.ft?.c, 60, 'fatigue too');
    assert.equal(drain[0]?.ft?.g, -20);
    hp = 60; // the (stub) peer applies it: its next reports carry the drain
    await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 60);

    // Never a heal: a negative or absurd "loss" changes nothing upward.
    peer.inbox.events.length = 0;
    a.sendEvent('PlayerStatsDynamic', { hp: { c: 60, b: 100, d: 0, script: -500 } });
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(restores().length, 0, 'a negative script loss must never heal');

    // A lethal burst: the avatar is taken to 0, so the client's death is confirmed, not refused.
    // The reports stop first (still fresh): a stub report in flight would rewrite the doc.
    clearInterval(reporter);
    await new Promise((r) => setTimeout(r, 200));
    peer.inbox.events.length = 0;
    a.sendEvent('PlayerStatsDynamic', { hp: { c: 60, b: 100, d: 0, script: 9999 } });
    await new Promise((r) => setTimeout(r, 400));
    const lethal = restores();
    assert.equal(lethal.length, 1);
    assert.equal(lethal[0]?.hp?.c, 0, 'a lethal script loss must take the avatar to 0, capped at the bar');
    assert.equal(lethal[0]?.hp?.g, -60);
    a.inbox.events.length = 0;
    a.sendEvent('PlayerDeath', {});
    const up = await a.waitEvent('PlayerResurrect', () => true, 3000);
    assert.notDeepEqual(up.value, { restoreHp: false, standUp: true, hp: 60 }, 'the death was refused and the player stood up');
  });
}

// 1.7.14 (prod, census office): a cell the peer does not hold is fought on the CLIENT, and
// the peer's frozen avatar there kept reporting full bars -- every 3 s SelfStats put the
// owner back to full mid-fight. Unheld cell: no SelfStats, and the client's own bars rule.
test("a peer report for an avatar in a cell the peer does not hold never reaches the owner", async (t) => {
  const { server, peer, a } = await world(t);
  const CELL = 'seyda neen, census and excise office'; // chargen room: never anchored
  a.sendCellChange(CELL, 0, 0, 0);
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinAsNew('Watcher5');
  await b.waitEvent('PlayerList');
  b.sendCellChange(CELL, 0, 0, 0);

  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', {
    entries: [{ id: a.playerId, ...bars(100) }],
  }), 100);
  t.after(() => clearInterval(reporter));

  const restored = await Promise.race([
    a.waitEvent('SelfStats').then(() => true),
    new Promise<false>((r) => setTimeout(() => r(false), 800)),
  ]);
  assert.equal(restored, false, 'an unsimulated avatar must not overwrite the owner\'s bars');
  a.sendEvent('PlayerStatsDynamic', bars(30)); // the NPC's hits, taken on the client
  const seen = await b.waitEvent('PlayerStatsDynamic',
    (v) => (v as { id?: number; hp?: { c?: number } })?.id === a.playerId
      && (v as { hp?: { c?: number } }).hp?.c === 30);
  assert.ok(seen, 'the client simulates this cell, so its bars rule');
});

// OT3-766 (live, 1d545cd5): a NEW CHARACTER came out of chargen short of health. The body was
// seeded at join, the chargen rooms are client-ruled, chargen raised the maxima (bases only reach
// the body mid-session) and the client finished at full; back in a held cell, the frozen body's
// first report (old current, new maximum) became the player's. It must be reseeded instead.
test('back in a held cell after a client-ruled stretch, the frozen body is reseeded from the record, not believed', async (t) => {
  const { peer, a } = await world(t);
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  let body = { hp: { c: 35, b: 100 }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 100 } }; // join-time current, chargen's maximum
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...body }] }), 100);
  t.after(() => clearInterval(reporter));
  a.sendCellChange('seyda neen, census and excise office', 0, 0, 0); // chargen: never held
  await new Promise((r) => setTimeout(r, 400));
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 100, b: 100 }, mp: { c: 50, b: 50 }, ft: { c: 100, b: 100 } }); // chargen done: full
  await new Promise((r) => setTimeout(r, 300));
  peer.inbox.events.length = 0;
  a.inbox.events.length = 0;
  a.sendCellChange('0,0', 0, 0, 0); // out into the held world
  const seed = await peer.waitEvent('AvatarState', (v) => (v as { id?: number; handover?: boolean })?.id === a.playerId
    && (v as { handover?: boolean }).handover === true, 3000);
  const seededHp = (seed.value as { stats?: { dynamic?: { hp?: { c?: number } } } }).stats?.dynamic?.hp?.c;
  assert.equal(seededHp, 100, 'the body is reseeded with the record\'s full health');
  await new Promise((r) => setTimeout(r, 500));
  const short = a.inbox.events.filter((e) => e.name === 'SelfStats' && (e.value as { hp?: { c?: number } }).hp?.c === 35);
  assert.equal(short.length, 0, 'the frozen body\'s 35/100 never reached the owner');
  body = { hp: { c: 100, b: 100 }, mp: { c: 50, b: 50 }, ft: { c: 100, b: 100 } }; // the seed applied
  const full = await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 100, 3000);
  assert.ok(full, 'once the body says the seeded bars, the peer rules again');
});

// OT3-766 follow-up (s446 on 468af73c: peer bars 35/640 after toughen's fill): a heal claimed
// while the body is being reseeded (the client's clock still says the peer rules, so the claim is
// partial) was dropped as a partial client claim; the body then confirmed the OLD record.
test('a heal claimed while the body is being reseeded lands in the record and in the reseed', async (t) => {
  const { peer, a } = await world(t);
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  let body = { hp: { c: 35, b: 100 }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 100 } };
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...body }] }), 100);
  t.after(() => clearInterval(reporter));
  a.sendCellChange('seyda neen, census and excise office', 0, 0, 0);
  await new Promise((r) => setTimeout(r, 400));
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 35, b: 100 }, mp: { c: 50, b: 50 }, ft: { c: 100, b: 100 } }); // a raised maximum, not yet filled
  await new Promise((r) => setTimeout(r, 300));
  a.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('AvatarState', (v) => (v as { id?: number; handover?: boolean })?.id === a.playerId
    && (v as { handover?: boolean }).handover === true, 3000);
  peer.inbox.events.length = 0;
  a.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 100, b: 100, d: 65 } }); // the fill, in the hold, partial
  const again = await peer.waitEvent('AvatarState', (v) => (v as { id?: number; handover?: boolean })?.id === a.playerId
    && (v as { handover?: boolean }).handover === true
    && (v as { stats?: { dynamic?: { hp?: { c?: number } } } }).stats?.dynamic?.hp?.c === 100, 3000);
  assert.ok(again, 'the body is reseeded with the healed record');
  body = { hp: { c: 100, b: 100 }, mp: { c: 50, b: 50 }, ft: { c: 100, b: 100 } };
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 100, 3000);
  assert.equal(a.inbox.events.filter((e) => e.name === 'SelfStats' && (e.value as { hp?: { c?: number } }).hp?.c === 35).length, 0,
    'the old current never reached the owner');
});

// OT3-772 (s724): Bloodmoon's transformation doubles the health maximum and turning back halves
// it; for a lycanthrope ("werewolf blood" in the spellbook) both are explained, for anyone else
// the same jump is still an implausible step.
async function werewolfWorld(t: { after(fn: () => unknown): void }, lycan: boolean) {
  const { peer, a } = await world(t);
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(100) }] }), 150);
  t.after(() => clearInterval(reporter));
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 100);
  // The fake peer stops reporting a 100 base before the transformation: under load a report landing
  // after the night's x2 set the body back to 100, so the morning's /2 changed nothing and sent no
  // AvatarRestore (the peer image's build, 2026-11-18).
  clearInterval(reporter);
  if (lycan) { a.sendEvent('PlayerSpellbook', { add: ['werewolf blood'] }); await new Promise((r) => setTimeout(r, 300)); }
  return { peer, a };
}
const hpBase = (peer: TestClient, b: number) => peer.inbox.events.some((e) => e.name === 'AvatarRestore'
  && (e.value as { hp?: { b?: number } }).hp?.b === b);
test('a lycanthrope\'s transformation doubles and halves the health maximum without a refusal', async (t) => {
  const { peer, a } = await werewolfWorld(t, true);
  peer.inbox.events.length = 0; a.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 100, b: 200, d: 0 } }); // the night: x2
  await peer.waitEvent('AvatarRestore', (v) => (v as { hp?: { b?: number } })?.hp?.b === 200, 3000);
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 100, b: 100, d: 0 } }); // the morning: /2, inside the step window
  await peer.waitEvent('AvatarRestore', (v) => (v as { hp?: { b?: number } })?.hp?.b === 100, 3000);
  assert.equal(a.inbox.events.filter((e) => e.name === 'Refused').length, 0, 'an honest transformation was refused');
});
// OT3-797: WereChangeScript removes "werewolf blood" at the first change; from then on the
// character's PCWerewolf = 1 is what names a lycanthrope. The second night must not be refused.
test('a lycanthrope\'s second night (the disease gone, PCWerewolf 1) still doubles and halves without a refusal', async (t) => {
  const { peer, a } = await werewolfWorld(t, false);
  a.sendEvent('GlobalVarUpdate', { name: 'PCWerewolf', value: 1 });
  await new Promise((r) => setTimeout(r, 300));
  peer.inbox.events.length = 0; a.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 100, b: 200, d: 0 } });
  await peer.waitEvent('AvatarRestore', (v) => (v as { hp?: { b?: number } })?.hp?.b === 200, 3000);
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 100, b: 100, d: 0 } });
  await peer.waitEvent('AvatarRestore', (v) => (v as { hp?: { b?: number } })?.hp?.b === 100, 3000);
  assert.equal(a.inbox.events.filter((e) => e.name === 'Refused').length, 0, 'the second night was refused');
});
// OT3-797 (a8e57a07): a werewolf's Intelligence is 0, so its magicka maximum goes to 0 on the change
// and back to the racial maximum on turning back; neither is an implausible step for a lycanthrope.
test('a lycanthrope\'s magicka maximum goes to 0 and back without a refusal; anyone else\'s 0 is refused', async (t) => {
  const { peer, a } = await werewolfWorld(t, false);
  a.sendEvent('PlayerAttributes', { intelligence: 40 });
  a.sendEvent('GlobalVarUpdate', { name: 'PCWerewolf', value: 1 });
  await new Promise((r) => setTimeout(r, 300));
  peer.inbox.events.length = 0; a.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { mp: { c: 0, b: 0, d: 0 } }); // into the wolf
  await peer.waitEvent('AvatarRestore', (v) => (v as { mp?: { b?: number } })?.mp?.b === 0, 3000);
  a.sendEvent('PlayerStatsDynamic', { mp: { c: 0, b: 50, d: 0 } }); // back: 50 <= 5 x 40
  await peer.waitEvent('AvatarRestore', (v) => (v as { mp?: { b?: number } })?.mp?.b === 50, 3000);
  assert.equal(a.inbox.events.filter((e) => e.name === 'Refused').length, 0, 'a lycanthrope\'s magicka change was refused');
});
test('a magicka maximum of 0 without lycanthropy is still refused', async (t) => {
  const { a } = await werewolfWorld(t, false);
  a.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { mp: { c: 0, b: 0, d: 0 } });
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(a.inbox.events.some((e) => e.name === 'Refused' && (e.value as { what?: string }).what === 'base_step'), 'a forged magicka maximum of 0 was not refused');
});
// OT3-1063 finding 595: the Ring of Hircine makes a wolf of anyone who wears it, and puts a lycanthrope's
// PCWerewolf at -2 while it works. Both have the wolf's maxima; only PCWerewolf 1 and the disease were known.
for (const [who, prepare] of [
  ['a lycanthrope (PCWerewolf -2)', (a: TestClient) => a.sendEvent('GlobalVarUpdate', { name: 'PCWerewolf', value: -2 })],
  ['a character who is none', (a: TestClient) => a.sendEvent('PlayerInventory', { items: [{ id: 'BM_ring_hircine', n: 1 }] })],
] as const) {
  test(`finding 595: the Ring of Hircine changes the maxima of ${who} there and back without a refusal`, async (t) => {
    const { peer, a } = await werewolfWorld(t, false);
    a.sendEvent('PlayerAttributes', { intelligence: 40 });
    prepare(a);
    await new Promise((r) => setTimeout(r, 300));
    peer.inbox.events.length = 0; a.inbox.events.length = 0;
    a.sendEvent('PlayerStatsDynamic', { hp: { c: 100, b: 200, d: 0 }, mp: { c: 0, b: 0, d: 0 } });
    await peer.waitEvent('AvatarRestore', (v) => (v as { hp?: { b?: number } })?.hp?.b === 200, 3000);
    a.sendEvent('PlayerStatsDynamic', { hp: { c: 100, b: 100, d: 0 }, mp: { c: 0, b: 50, d: 0 } });
    await peer.waitEvent('AvatarRestore', (v) => (v as { hp?: { b?: number } })?.hp?.b === 100, 3000);
    assert.equal(a.inbox.events.filter((e) => e.name === 'Refused').length, 0, 'the ring\'s change was refused');
  });
}
// OT3-1063 finding 401 (live 2026-12-13, a new character in a Seyda Neen tradehouse: "base_step mp
// 20 -> 0" four times, 11 s apart): magicka is Intelligence times the multiplier, so an Intelligence
// drained or damaged to 0 (Skooma's Drain Intelligence on a low-Intelligence character, a Damage
// Intelligence curse) makes the maximum 0 on the owner's engine. Refused, the avatar kept the old
// maximum and the client was told to resend every 11 s for as long as the effect lasted.
test('finding 401: a magicka maximum of 0 under a Damage Intelligence that took it all is accepted', async (t) => {
  const { peer, a } = await werewolfWorld(t, false);
  a.sendEvent('PlayerAttributes', { intelligence: 20, intelligence_damage: 20 });
  await new Promise((r) => setTimeout(r, 300));
  peer.inbox.events.length = 0; a.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { mp: { c: 0, b: 0, d: 0 } });
  await peer.waitEvent('AvatarRestore', (v) => (v as { mp?: { b?: number } })?.mp?.b === 0, 3000);
  assert.equal(a.inbox.events.filter((e) => e.name === 'Refused').length, 0, 'the sapped maximum was refused');
});
test('finding 401: a magicka maximum of 0 under an active Drain Intelligence is accepted', async (t) => {
  const saved = cureCheck.effectsOf;
  const { peer, a } = await werewolfWorld(t, false); // (the server sets effectsOf at start)
  cureCheck.effectsOf = (id) => (id === 'drain intelligence' ? [[17, 1]] : []);
  t.after(() => { cureCheck.effectsOf = saved; });
  a.sendEvent('PlayerAttributes', { intelligence: 20 });
  a.sendEvent('PlayerSpellbook', { add: ['drain intelligence'], remove: [] });
  await new Promise((r) => setTimeout(r, 200));
  a.sendEvent('PlayerActiveSpells', { add: [{ key: '7', id: 'drain intelligence', effects: [0] }], remove: [] });
  await new Promise((r) => setTimeout(r, 300));
  peer.inbox.events.length = 0; a.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { mp: { c: 0, b: 0, d: 0 } });
  await peer.waitEvent('AvatarRestore', (v) => (v as { mp?: { b?: number } })?.mp?.b === 0, 3000);
  assert.equal(a.inbox.events.filter((e) => e.name === 'Refused').length, 0, 'the drained maximum was refused');
});
test('finding 401: a Drain on another attribute does not explain a magicka maximum of 0', async (t) => {
  const saved = cureCheck.effectsOf;
  const { a } = await werewolfWorld(t, false);
  cureCheck.effectsOf = (id) => (id === 'drain luck' ? [[17, 7]] : []);
  t.after(() => { cureCheck.effectsOf = saved; });
  a.sendEvent('PlayerAttributes', { intelligence: 20 });
  a.sendEvent('PlayerSpellbook', { add: ['drain luck'], remove: [] });
  await new Promise((r) => setTimeout(r, 200));
  a.sendEvent('PlayerActiveSpells', { add: [{ key: '8', id: 'drain luck', effects: [0] }], remove: [] });
  await new Promise((r) => setTimeout(r, 300));
  a.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { mp: { c: 0, b: 0, d: 0 } });
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(a.inbox.events.some((e) => e.name === 'Refused' && (e.value as { what?: string }).what === 'base_step'), 'refused');
});
// OT3-1063 finding 418 (live 2026-12-17, the Balmora Temple altar: restore_budget_mp, gained 258 of a
// budget of 240, twice in 7 s): a sapped Intelligence cuts the magicka maximum (60), the altar's cure
// gives it back (260) and the owner's engine refills the bar in proportion. The new maximum was
// accepted, but the restore budget was still 4 x the sapped one, so the whole claim was dropped.
test('finding 418: a cured Intelligence gives the magicka maximum and the bar back in one claim', async (t) => {
  const { peer, a } = await werewolfWorld(t, false);
  a.sendEvent('PlayerAttributes', { intelligence: 65, intelligence_damage: 50 });
  await new Promise((r) => setTimeout(r, 200));
  peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, hp: { c: 100, b: 100 }, mp: { c: 60, b: 60 }, ft: { c: 80, b: 100 } }] });
  await a.waitEvent('SelfStats', (v) => (v as { mp?: { c?: number } })?.mp?.c === 60, 3000);
  a.sendEvent('PlayerStatsDynamic', { mp: { c: 2, b: 60, d: -58 } }); // cast almost empty
  await peer.waitEvent('AvatarRestore', (v) => (v as { mp?: { c?: number } })?.mp?.c === 2, 3000);
  a.sendEvent('PlayerAttributes', { intelligence: 65, intelligence_damage: 0 });
  peer.inbox.events.length = 0; a.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { mp: { c: 260, b: 260, d: 258 } });
  const ev = await peer.waitEvent('AvatarRestore', (v) => (v as { mp?: { b?: number } })?.mp?.b === 260, 3000);
  assert.equal((ev.value as { mp: { c: number } }).mp.c, 260);
  // The budget still ends: four bars of the NEW maximum in one window, then the refill is refused.
  for (let i = 0; i < 5; i++) {
    a.sendEvent('PlayerStatsDynamic', { mp: { c: 0, b: 260, d: -260 } });
    a.sendEvent('PlayerStatsDynamic', { mp: { c: 260, b: 260, d: 260 } });
  }
  await new Promise((r) => setTimeout(r, 400));
  const full = peer.inbox.events.filter((e) => e.name === 'AvatarRestore' && (e.value as { mp?: { c?: number } })?.mp?.c === 260).length;
  assert.ok(full >= 2 && full <= 4, `${full} refills of the new maximum in one window (the cure is the first of four)`);
});
// OT3-1028 (s724 on 88b3e8a1): THE MORNING'S LOWER MAXIMUM IS NOT A LOSS. The avatar had doubled
// itself on top of the owner's doubled base (2060 for a 1030 wolf); its report put the doc at
// 2060/2060, and the owner's own base (1030) came back as the exact halving -- sent to the body as
// g = 1030 - 2060 = -1030. The body, already capped at 1030 by a base written a moment before,
// added it: 0, and A died alone in an empty house. The change is measured from the doc's bar capped
// at the new base: a lowered maximum caps the body (it does so itself) and takes nothing more.
test('a lowered maximum reaches the avatar as a cap, never as a loss on top of it', async (t) => {
  const { peer, a } = await werewolfWorld(t, false);
  a.sendEvent('GlobalVarUpdate', { name: 'PCWerewolf', value: 1 });
  await new Promise((r) => setTimeout(r, 300));
  // The body doubled once more on the peer (200 x 2): its report is the doc.
  peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, hp: { c: 400, b: 400 }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 100 } }] });
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 400, 3000);
  peer.inbox.events.length = 0; a.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 200, b: 200, d: 0 } }); // the owner's own (once-doubled) maximum
  const ev = await peer.waitEvent('AvatarRestore', (v) => (v as { hp?: { b?: number } })?.hp?.b === 200, 3000);
  const hp = (ev.value as { hp: { c: number; b: number; g: number } }).hp;
  assert.equal(hp.c, 200, 'the record is capped at the new maximum');
  assert.equal(hp.g, 0, `the cap went out as a loss too (g ${hp.g})`);
  // avatar.lua mpAvatarStats: base first, then current + g, capped at the base. A body that already
  // stands at the new maximum (or lower: a hit the doc has not heard of yet) keeps what it has.
  for (const body of [200, 150]) assert.equal(Math.max(0, Math.min(hp.b, body + hp.g)), body, `a body at ${body} lost health to a maximum change`);
  assert.equal(a.inbox.events.filter((e) => e.name === 'Refused').length, 0, 'the morning was refused');
});
// A real loss with the lower maximum still rides in full: a script's drain in the same claim.
test('a script loss in the same claim as a lowered maximum still comes off the avatar', async (t) => {
  const { peer, a } = await werewolfWorld(t, false);
  a.sendEvent('GlobalVarUpdate', { name: 'PCWerewolf', value: 1 });
  await new Promise((r) => setTimeout(r, 300));
  peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, hp: { c: 400, b: 400 }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 100 } }] });
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 400, 3000);
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 200, b: 200, d: 0, script: 46 } }); // werehungerScript: 23% of 200
  const ev = await peer.waitEvent('AvatarRestore', (v) => (v as { hp?: { b?: number } })?.hp?.b === 200, 3000);
  const hp = (ev.value as { hp: { c: number; b: number; g: number } }).hp;
  assert.deepEqual([hp.c, hp.g], [154, -46], 'the drain is taken off the capped bar, once');
});
test('the same doubling without lycanthropy is still refused', async (t) => {
  const { peer, a } = await werewolfWorld(t, false);
  peer.inbox.events.length = 0; a.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 100, b: 200, d: 0 } });
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(!hpBase(peer, 200), 'a forged doubling reached the avatar');
  assert.ok(a.inbox.events.some((e) => e.name === 'Refused' && (e.value as { what?: string }).what === 'base_step'), 'the forged doubling was not refused');
});

// OT3-835 (s660 on cac7cf57): the Wraithguard's first-equip ModHealth (-200..-224) lands on the base.
// With wraithguard_jury_rig's own global up it is accepted once; the same drop without it, or a
// second one, is still an implausible step.
test('the Wraithguard shock (one health drop of ~200 while it is worn) is accepted once; the same drop without it is refused', async (t) => {
  const { peer, a } = await world(t);
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, hp: { c: 330, b: 330 }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 100 } }] }), 150);
  t.after(() => clearInterval(reporter));
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 330);
  clearInterval(reporter); // the avatar keeps 330 for good, as in s660
  peer.inbox.events.length = 0; a.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 128, b: 128, d: 0 } }); // unarmed by the global: refused
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(!hpBase(peer, 128), 'a forged 200-point drop reached the avatar');
  assert.ok(a.inbox.events.some((e) => e.name === 'Refused' && (e.value as { what?: string }).what === 'base_step'), 'the drop without the Wraithguard was not refused');
  a.sendEvent('GlobalVarUpdate', { name: 'wraithguardEquipped', value: 1 });
  await new Promise((r) => setTimeout(r, 300));
  peer.inbox.events.length = 0; a.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 128, b: 128, d: 0 } });
  await peer.waitEvent('AvatarRestore', (v) => (v as { hp?: { b?: number } })?.hp?.b === 128, 3000);
  assert.equal(a.inbox.events.filter((e) => e.name === 'Refused').length, 0, 'the shock was refused');
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 40, b: 40, d: 0 } }); // a second big drop: not the shock
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(!hpBase(peer, 40), 'a second drop was accepted');
});

// Finding 2669: ouch_wraithguard remembers in the item (doOnce) that it has done it. The loss is told in a quarter of a second, the
// item's locals every five: gone in between, they came back with the loss and without the mark, and lost as much again.
test('finding 2669: the shock is on the record together with the mark of the item that dealt it, and the next login hands it back', async (t) => {
  const { server, peer, a } = await world(t);
  const RIG = 'wraithguard_jury_rig', charId = server.roster.get(a.playerId)!.charId;
  const vars = () => server.playerStore.getCached(charId)?.itemVars?.[RIG];
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, hp: { c: 430, b: 430 }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 100 } }] }), 150);
  t.after(() => clearInterval(reporter));
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 430);
  clearInterval(reporter);
  a.sendEvent('PlayerInventory', { items: [{ id: RIG, n: 1 }] });
  a.sendEvent('ItemScriptVars', { id: RIG, vars: { extradamage: 0, doonce: 0 } }); // as it lay in the pack
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 220, b: 220, d: 0 } }); // not worn as far as the server knows: refused
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(vars()?.doonce, 0, 'a loss that was refused leaves the item as it was');
  a.sendEvent('GlobalVarUpdate', { name: 'wraithguardEquipped', value: 1 });
  await new Promise((r) => setTimeout(r, 300));
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 220, b: 220, d: 0 } });
  await peer.waitEvent('AvatarRestore', (v) => (v as { hp?: { b?: number } })?.hp?.b === 220, 3000);
  assert.equal(vars()?.doonce, 1, 'the loss is on the record and the mark is not'); // read while they are here: the store lets a record go with its owner
  a.close(); // before the page has said the item's locals again
  await new Promise((r) => setTimeout(r, 400));
  const again = await TestClient.connect(server.port);
  t.after(() => again.close());
  await again.joinExisting('Runner');
  await again.waitEvent('RestoreDone');
  const sync = again.inbox.events.find((e) => e.name === 'GlobalScriptsSync')?.value as { items?: Record<string, Record<string, number>> } | undefined;
  assert.equal(sync?.items?.[RIG]?.doonce, 1, 'the login does not hand the mark back');
});

test('finding 2669: the same while the simulator does not rule the bars and the page says all three of them itself', async (t) => {
  const { server, a } = await world(t);
  const RIG = 'wraithguard_jury_rig', charId = server.roster.get(a.playerId)!.charId;
  const doc = () => server.playerStore.getCached(charId);
  const bars = (hp: number) => a.sendEvent('PlayerStatsDynamic', { hp: { c: hp, b: hp }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 100 } });
  a.sendEvent('PlayerInventory', { items: [{ id: RIG, n: 1 }] });
  bars(430);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(doc()?.stats?.dynamic?.hp?.b, 430, 'the page rules its bars here');
  bars(220); // nothing worn: some other loss
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(doc()?.itemVars?.[RIG]?.doonce, undefined, 'a loss without the gauntlet marks nothing');
  bars(430);
  a.sendEvent('GlobalVarUpdate', { name: 'wraithguardEquipped', value: 1 });
  await new Promise((r) => setTimeout(r, 300));
  bars(220);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(doc()?.stats?.dynamic?.hp?.b, 220);
  assert.equal(doc()?.itemVars?.[RIG]?.doonce, 1, 'the loss is on the record and the mark is not');
});

// OT3-300: a cure the owner's engine did WITHOUT a relayed effect (a shrine, a temple's cure or
// restore bought in dialogue, a quest script) reaches the avatar as an explicit AvatarRestore.
test('a fall of <attr>_damage reaches the peer as an explicit reduction; a rise does not', async (t) => {
  const { peer, a } = await world(t);
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 8, speed: 40, speed_damage: 0 });
  await new Promise((r) => setTimeout(r, 200));
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 2, speed: 40, speed_damage: 3 });
  const got = await peer.waitEvent('AvatarRestore', (v) => (v as { ad?: unknown }).ad !== undefined, 4000);
  const ad = (got.value as { id: number; ad: Record<string, { to: number; by: number }> });
  assert.equal(ad.id, a.playerId);
  assert.deepEqual(ad.ad, { strength: { to: 2, by: 6 } }, 'only the fall travels; the speed rise is the peer\'s own damage coming back');
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 2, speed: 40, speed_damage: 5 });
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(!peer.inbox.events.some((e) => e.name === 'AvatarRestore' && (e.value as { ad?: unknown }).ad),
    'a rise of damage sends no cure');
});

// OT3-1063 (finding 260): a friend's Cure Common Disease Other lands on the driving player's
// AVATAR (combat.ts resolveOwner) and is instant: only the peer's report of the cured spell can
// take it off the owner's book and out of the record.
test("a disease the world cured on the avatar leaves the record and the owner's book", async (t) => {
  const { server, peer, a } = await world(t);
  peer.sendEvent('AvatarEffectsBatch', { entries: [{ id: a.playerId, spellsAdd: ['ataxia'] }] });
  await a.waitEvent('SelfSpells');
  a.inbox.events.length = 0;
  peer.sendEvent('AvatarEffectsBatch', { entries: [{ id: a.playerId, spellsRemove: ['ataxia', 'never had it'] }] });
  const ev = await a.waitEvent('SelfSpells', (v) => Array.isArray((v as { remove?: unknown }).remove), 4000);
  assert.deepEqual((ev.value as { remove: string[] }).remove, ['ataxia'], 'only a spell the record held is cured');
  await server.flush();
  const doc = server.playerStore.getCached(server.roster.get(a.playerId)!.charId);
  assert.ok(!(doc?.spells ?? []).includes('ataxia'), 'the record no longer holds the disease');
  // A stale add of it, taken before the cure, does not give it back.
  a.inbox.events.length = 0;
  peer.sendEvent('AvatarEffectsBatch', { entries: [{ id: a.playerId, spellsAdd: ['ataxia'] }] });
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(!a.inbox.events.some((e) => e.name === 'SelfSpells'), 'a stale report did not bring it back');
});

test('a spell the owner drops is cured on the avatar; a peer report of it in flight does not bring it back', async (t) => {
  const { server, peer, a } = await world(t);
  // Order 1: the peer's bite report lands first, then the owner cures at a shrine.
  peer.sendEvent('AvatarEffectsBatch', { entries: [{ id: a.playerId, spellsAdd: ['ataxia'] }] });
  await a.waitEvent('SelfSpells');
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerSpellbook', { add: [], remove: ['ataxia'] });
  const cure = await peer.waitEvent('AvatarRestore', (v) => Array.isArray((v as { cure?: unknown }).cure), 4000);
  assert.deepEqual((cure.value as { cure: string[] }).cure, ['ataxia']);
  // Order 2: a report the peer took before the cure reached the body arrives after it.
  a.inbox.events.length = 0;
  peer.sendEvent('AvatarEffectsBatch', { entries: [{ id: a.playerId, spellsAdd: ['ataxia'] }] });
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(!a.inbox.events.some((e) => e.name === 'SelfSpells'), 'the stale report did not give the owner the disease back');
  await server.flush();
  // A spell the record never held is not "cured" (nothing to say to the peer).
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerSpellbook', { add: [], remove: ['never had it'] });
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!peer.inbox.events.some((e) => e.name === 'AvatarRestore'), 'no cure for a spell the record lacked');
});

// Combat fix (audit "Drain/Absorb Magicka is undone by the owner's client"): a magicka LOSS the
// world dealt the avatar (Damage/Absorb Magicka from an NPC or a duel partner) reaches the doc
// on the peer's report and the owner on SelfStats; the owner's next spend, carried as `d`, lands
// on top of it -- it is not re-raised to the client's pre-hit bar.
test('a magicka loss dealt on the peer sticks through the owner\'s next spend', async (t) => {
  const { peer, a } = await world(t);
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(100) }] });
  await a.waitEvent('SelfStats', (v) => (v as { mp?: { c?: number } })?.mp?.c === 50);
  // An Absorb Magicka on the avatar: 30 gone, on the peer.
  peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(100), mp: { c: 20, b: 50 } }] });
  await a.waitEvent('SelfStats', (v) => (v as { mp?: { c?: number } })?.mp?.c === 20);
  // The owner, whose last frame still showed 50, casts for 10 (c built from its stale bar).
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { mp: { c: 40, b: 50, d: -10 } });
  const spend = await peer.waitEvent('AvatarRestore',
    (v) => (v as { id?: number; mp?: unknown })?.id === a.playerId && (v as { mp?: unknown }).mp !== undefined);
  assert.equal((spend.value as { mp?: { c?: number; g?: number } }).mp?.c, 10, 'the spend lands on the damaged bar (20 - 10), not the stale 40');
  assert.equal((spend.value as { mp?: { g?: number } }).mp?.g, -10, 'the avatar is told the change, not a bar to overwrite with');
});

// OT3-1063 (finding 245): A FORTIFIED BAR. A friend's Fortify Magicka / Health (or the player's
// own) lifts the avatar's bar above its BASE; the peer reports it with its modified maximum `m`.
// A spend or a heal claimed from that bar was capped at the base: the spend came out as g = 0 (a
// free cast while fortified) and a heal under the fortified maximum but over the base was cut.
test('a spend and a heal on a bar fortified above its base land in full, up to the fortified maximum', async (t) => {
  const { peer, a } = await world(t);
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  // Fortify Magicka 50 (base 50: 100 of 100) and Fortify Health 50 (base 100; hurt to 90 of 150).
  peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(90),
    hp: { c: 90, b: 100, m: 150 }, mp: { c: 100, b: 50, m: 100 } }] });
  await a.waitEvent('SelfStats', (v) => (v as { mp?: { c?: number } })?.mp?.c === 100);
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { mp: { c: 90, b: 50, d: -10 } });
  const spend = await peer.waitEvent('AvatarRestore',
    (v) => (v as { id?: number; mp?: unknown })?.id === a.playerId && (v as { mp?: unknown }).mp !== undefined);
  assert.equal((spend.value as { mp?: { c?: number } }).mp?.c, 90, 'the cast costs 10 off the fortified 100');
  assert.equal((spend.value as { mp?: { g?: number } }).mp?.g, -10, 'the avatar pays for the cast');
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 120, b: 100, d: 30 } });
  const heal = await peer.waitEvent('AvatarRestore',
    (v) => (v as { id?: number; hp?: unknown })?.id === a.playerId && (v as { hp?: unknown }).hp !== undefined);
  assert.equal((heal.value as { hp?: { g?: number } }).hp?.g, 30, 'the potion heals 30 under the fortified 150, not 10 to the base');
});

test("finding 245: the peer's avatar report carries each bar's modified maximum", (t) => {
  const f = new URL('../../openmw/files/data/scripts/mp/avatars.lua', import.meta.url);
  if (!existsSync(f)) { t.skip('avatars.lua not in this tree'); return; }
  const s = readFileSync(f, 'utf8');
  // Finding 1125: from the active effects. This engine never sets a bar's modifier.
  srcMatch(s, /return \{ c = s\.current, b = s\.base, m = s\.base \+ fort, e = fort ~= drain and fort - drain or nil \}/);
  srcMatch(s, /hp = bar\(hp, 'health'\), mp = bar\(m, 'magicka'\), ft = bar\(ft, 'fatigue'\),/);
});
