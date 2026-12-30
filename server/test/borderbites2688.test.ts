// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2688 (OT3-3658): A CREATURE ACROSS A CELL BORDER BITES AND NOBODY SEES IT. The people of a neighbouring cell
// are sent every third or fifteenth time, by the distance to the middle of their cell, and the whole message was left
// out: a bite stands in one message alone, so two of three (fourteen of fifteen) were never drawn. Now a message that is
// left out still brings whose blow began or ended in it within 4,096 units, and whoever stands within 700 units of the player.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldState } from '../src/core/worldstate';
import { Roster, type Peer, type Player } from '../src/core/players';
import { CellStore } from '../src/persist/cellstore';
import { interestFromLimits } from '../src/core/movement';
import { loadConfig } from '../src/config';
import { Connection, mergeLossy } from '../src/net/connection';
import { startServer } from '../src/server';
import { packActorMoveBatch, unpackActorMoveBatch, type ActorEntry } from '../src/proto/movement';
import { MSG_ACTOR_MOVE_BATCH, packEnvelope, unpackEnvelope } from '../src/proto/envelope';
import { contentRefKey } from '../src/proto/ref';
import { TestClient, tmpDataDir } from './helpers';

const CELL = '0,0'; // x and y from 0 to 8192: its west border is x = 0
const HZ = 20;
const BITE = 8 | (2 << 6); // the use bit, and which blow (a slash)
interface Body { index: number; x: number; y: number; flags: number }
interface Got { at: number; seq: number; bytes: number; entries: ActorEntry[] }

async function rig() {
  const dir = tmpDataDir();
  const cells = new CellStore(dir);
  await cells.ready();
  const roster = new Roster();
  const world = new WorldState(roster, cells) as unknown as Record<string, unknown> & { handleActorMoveBatch(p: Player, b: Buffer): void };
  world.interest = interestFromLimits(loadConfig(dir).limits);
  const nobody: Peer = { sendEvent: () => undefined, sendBinary: () => true, sendBinaryFrame: () => true, disconnect: () => undefined } as unknown as Peer;
  const sim = roster.addAuthed('peer', 'sys', 0, nobody);
  sim.system = true;
  roster.joinWorld(sim);
  sim.cellKey = CELL;
  world.authority = { cellOfEpoch: (e: number) => (e === 7 ? CELL : undefined), holderOf: () => sim.id, currentEpoch: () => 7, noteActorFrame: () => undefined };
  let now = 0;
  const join = (name: string, cellKey: string, x: number, y: number) => {
    const got: Got[] = [];
    const peer = { ...nobody, sendBinaryFrame: (type: number, frame: Buffer) => {
      assert.equal(type, MSG_ACTOR_MOVE_BATCH);
      const env = unpackEnvelope(frame);
      got.push({ at: now, seq: env.seq, bytes: frame.length, entries: unpackActorMoveBatch(env.payload).entries });
      return true;
    } } as unknown as Peer;
    const p = roster.addAuthed(name, name, 0, peer);
    roster.joinWorld(p);
    p.cellKey = cellKey;
    p.pose = { x, y, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 };
    return { p, got };
  };
  const tick = (bodies: Body[], epoch = 7) => {
    now++;
    world.handleActorMoveBatch(sim, packActorMoveBatch(epoch, bodies.map((b) => (
      { ref: { index: b.index, contentFile: 0 }, pose: { x: b.x, y: b.y, z: 0, yaw: 0, pitch: 0, flags: b.flags, animVel: 0, counter: 0 } }))));
  };
  return { world, join, tick, now: () => now };
}

/** What the page plays (puppet.lua MP_Pose): a blow when the bit goes up, its end when it goes down. */
function played(got: Got[], index: number): { blows: number[]; ends: number; kinds: Set<number> } {
  const out = { blows: [] as number[], ends: 0, kinds: new Set<number>() };
  let up = false;
  for (const g of got) for (const e of g.entries) {
    if (e.ref.index !== index) continue;
    const use = (e.pose.flags & 8) !== 0;
    if (use && !up) { out.blows.push(g.at); out.kinds.add(e.pose.flags >> 6); }
    if (!use && up) out.ends++;
    up = use;
  }
  return out;
}
const times = (got: Got[], index: number) => got.filter((g) => g.entries.some((e) => e.ref.index === index)).length;

// The second is 8,700 units from the middle of the other cell, where one message in fifteen is due, and 4,000 from the creature.
for (const [who, x, y, cx, cy] of [['a step from the border', -100, 4000, 3000, 4000], ['on the far side of the next cell', -3900, 600, 100, 700]] as const) {
  test(`somebody ${who} is shown every bite of a creature in the other cell`, async () => {
    const { join, tick } = await rig();
    const a = join('A', '-1,0', x, y);
    const bitten: number[] = [];
    for (let i = 1; i <= 10 * HZ; i++) {
      const bites = i % 19 === 7; // 19: every place in the row of three and of fifteen comes up
      if (bites) bitten.push(i);
      tick([{ index: 1, x: cx, y: cy, flags: bites ? BITE : 0 }, { index: 2, x: 4000, y: 4000, flags: 0 }]);
    }
    const p = played(a.got, 1);
    assert.equal(bitten.length, 11);
    assert.deepEqual(p.blows, bitten, 'each at once, in the message it began in');
    assert.equal(p.ends, bitten.length);
    assert.deepEqual([...p.kinds], [2], 'and with its kind');
    assert.equal(played(a.got, 2).blows.length, 0);
    assert.ok(times(a.got, 2) <= 10 * HZ / 3 + 1, `whoever stands by at 3,000 units is still thinned (${times(a.got, 2)})`);
  });
}

test('a bite farther off than 4,096 units takes no message of its own', async () => {
  const { join, tick } = await rig();
  const a = join('A', '-1,0', -1200, 4000);
  for (let i = 1; i <= 60; i++) tick([{ index: 1, x: 3000, y: 4000, flags: i % 7 === 0 ? BITE : 0 }]);
  assert.equal(a.got.length, 20, 'every third, as before');
});

test('a blow that is drawn out goes out when it begins and when it ends, not all the while', async () => {
  const { join, tick } = await rig();
  const a = join('A', '-1,0', -3900, 600); // every fifteenth
  for (let i = 1; i <= 60; i++) tick([{ index: 1, x: 100, y: 700, flags: i >= 20 && i < 40 ? BITE : 0 }]);
  const p = played(a.got, 1);
  assert.deepEqual([p.blows, p.ends], [[20], 1]);
  assert.ok(a.got.length <= 60 / 15 + 1 + 2, `${a.got.length} messages`);
});

test('whoever is within 700 units is sent every time, the rest of their cell every third', async () => {
  const { join, tick } = await rig();
  const near = join('Near', '-1,0', -100, 4000);
  const off = join('Off', '-1,0', -3000, 4000);
  const own = join('Own', CELL, 3000, 4000);
  for (let i = 0; i < 60; i++) tick([{ index: 1, x: 200, y: 4000, flags: 0 }, { index: 2, x: 3000, y: 4000, flags: 0 }]);
  assert.deepEqual([times(near.got, 1), times(near.got, 2)], [60, 20]);
  assert.deepEqual([times(off.got, 1), times(off.got, 2)], [20, 20]);
  assert.deepEqual([times(own.got, 1), times(own.got, 2)], [60, 60]);
  const seqOf = new Map(own.got.map((g) => [g.at, g.seq]));
  for (const g of [...near.got, ...off.got]) assert.equal(g.seq, seqOf.get(g.at), 'one number for a batch, whole or cut');
});

test('beyond the cull nothing is sent, a bite neither', async () => {
  const { join, tick } = await rig();
  const far = join('Far', '-1,-1', -8000, -8000); // 17,000 from the middle
  for (let i = 1; i <= 30; i++) tick([{ index: 1, x: 3000, y: 4000, flags: i % 5 === 0 ? BITE : 0 }]);
  assert.equal(far.got.length, 0);
});

test('a creature that left the cell in the middle of a bite and comes back: its next bite is told too', async () => {
  const { join, tick } = await rig();
  const a = join('A', '-1,0', -3900, 600);
  const other: Body = { index: 2, x: 4000, y: 4000, flags: 0 };
  tick([{ index: 1, x: 100, y: 700, flags: BITE }, other]);
  for (let i = 0; i < 40; i++) tick([other]);
  const before = times(a.got, 1);
  tick([{ index: 1, x: 100, y: 700, flags: BITE }, other]);
  assert.equal(times(a.got, 1), before + 1);
});

test('a ghost across the border: the bite is told under its own number, and nobody else of the cell with it', async () => {
  const { world, join, tick } = await rig();
  const a = join('A', '-1,0', -1000, 4000);
  const gids = new Map([[contentRefKey(1, 0), 900]]);
  world.phaseStream = { tagSet: () => ['K'], judgeCell: (c: string) => c };
  world.noteEscortPoses = () => undefined;
  (world as unknown as { ghosts: unknown }).ghosts = { groupsFor: () => [{ gids, players: [a.p] }] };
  const bitten: number[] = [];
  for (let i = 1; i <= 60; i++) {
    if (i % 7 === 0) bitten.push(i);
    tick([{ index: 1, x: 3000, y: 4000, flags: i % 7 === 0 ? BITE : 0 }, { index: 2, x: 4000, y: 4000, flags: i % 5 === 0 ? BITE : 0 }], 7 + 2 ** 24);
  }
  assert.deepEqual(played(a.got, 900).blows, bitten);
  assert.ok(a.got.every((g) => g.entries.every((e) => e.ref.index === 900 && e.ref.contentFile === -2)));
});

test('a line that is behind: two messages folded into one keep the blow, with its kind, and nothing else of the older', () => {
  const entry = (flags: number, x: number, animVel: number, counter: number): ActorEntry => (
    { ref: { index: 1, contentFile: 0 }, pose: { x, y: 0, z: 0, yaw: 0, pitch: 0, flags, animVel, counter } });
  const older = packEnvelope(MSG_ACTOR_MOVE_BATCH, 1, packActorMoveBatch(7, [entry(BITE | 1, 1, 200, 0)]));
  const newer = packEnvelope(MSG_ACTOR_MOVE_BATCH, 2, packActorMoveBatch(7, [entry(16, 2, 90, 0)]));
  const was = Buffer.from(newer);
  const one = (b: Buffer) => unpackActorMoveBatch(unpackEnvelope(b).payload).entries[0]!.pose;
  const got = one(mergeLossy(older, newer));
  assert.equal(got.flags, 16 | BITE, 'the newer stance, the older blow; not the older run');
  assert.equal(got.x, 2);
  assert.equal(got.animVel, 90, 'the byte a creature\'s stride stands in is the newer one');
  assert.ok(newer.equals(was), 'the frame every recipient shares is not written');
  assert.equal(one(mergeLossy(older, newer, undefined, false)).flags, 16, 'a hidden tab: not kept');
});

// That the last message has the dead one without the use bit is the simulator's part: finding 2689 (actors.lua actorPose).
// The death goes out at once and the pending poses after it: a blow from before it, arriving behind it, would stand the body up again.
for (const dies of [true, false]) {
  for (const last of ['is in the newer message', 'is not in it any more'] as const) {
    test(`a line that is behind: a creature bites, ${dies ? 'dies' : 'lives on'} and ${last}: the bite is ${dies ? 'gone' : 'kept'}`, async (t) => {
      const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
        configOverride: { limits: { maxConnsPerIp: 200, loginPerMinPerIp: 10_000 }, server: { password: 'peer-secret-2688' } } });
      t.after(() => server.close());
      let stalled = 0;
      Connection.bufferedAmountReader = (conn) => (conn.player?.name === 'behind' ? stalled : undefined);
      t.after(() => { Connection.bufferedAmountReader = undefined; });
      const peer = await TestClient.simPeer(server.port, 'peer-secret-2688', 'peer2688');
      t.after(() => peer.close());
      const a = await TestClient.connect(server.port);
      t.after(() => a.close());
      await a.joinAsNew('behind');
      await a.waitEvent('PlayerList');
      peer.sendCellChange('93,93', 0, 0, 0);
      const epoch = ((await peer.waitEvent('ActorAuthorityGrant')).value as { epoch: number }).epoch;
      a.sendCellChange('93,93', 0, 0, 0);
      await a.waitEvent('ActorAuthorityInfo');
      const at = (index: number, flags: number): ActorEntry => ({ ref: { index, contentFile: 0 }, pose: { x: index, y: 0, z: 0, yaw: 0, pitch: 0, flags, animVel: 0, counter: 0 } });
      a.inbox.actorBatches.length = 0;
      stalled = 300_000; // over the soft limit: poses wait, events go
      peer.sendActorMoveBatch(epoch, [at(1, BITE | 16), at(2, BITE | 16)]);
      peer.sendEvent('ActorDeath', { cellKey: '93,93', epoch, ref: { __refnum: { index: dies ? 1 : 3, contentFile: 0 } }, deathNo: 1, killedRecordId: 'rat' });
      await a.waitEvent('ActorDeath');
      peer.sendActorMoveBatch(epoch, [at(1, BITE | 16), at(2, BITE | 16)]); // the simulator says it for half a second after a death as well
      peer.sendActorMoveBatch(epoch, last === 'is in the newer message' ? [at(1, 16), at(2, 16)] : [at(2, 16)]);
      peer.sendJson({ t: 'SessionPing', clientTime: 1 });
      await peer.waitJson('SessionPong');
      stalled = 0;
      const flags = new Map((await a.waitActorBatch()).batch.entries.map((e) => [e.ref.index, e.pose.flags]));
      assert.equal(flags.get(1), dies ? 16 : BITE | 16);
      assert.equal(flags.get(2), BITE | 16, 'the bite of the one beside it is kept');
    });
  }
}

// What it costs: thirty players round one place where four cells meet, fifteen people in the cell of the fight, six of
// them biting once a second, half a minute. Counted as the server sends it. `was`: the same places by the old rule.
test('a crowd of thirty: messages and bytes, before and after', async () => {
  const { join, tick, now } = await rig();
  const seconds = 30, limits = interestFromLimits(loadConfig(tmpDataDir()).limits);
  const crowd = Array.from({ length: 30 }, (_, i) => {
    const turn = i * 2.399963, far = 150 * Math.sqrt(i + 1) * (i % 3 === 0 ? 6 : 1.5); // a sunflower: some close, some up to 5,000 off
    const x = Math.cos(turn) * far, y = Math.sin(turn) * far;
    return { ...join(`P${i}`, `${Math.floor(x / 8192)},${Math.floor(y / 8192)}`, x, y), x, y };
  });
  const bodies: Body[] = Array.from({ length: 15 }, (_, i) => (
    i < 6 ? { index: i + 1, x: 100 + 110 * i, y: 120 + 70 * i, flags: 0 } : { index: i + 1, x: 1200 + 700 * (i - 6), y: 900 + 640 * (i - 6), flags: 0 }));
  const whole = 6 + 5 + 28 * bodies.length;
  const was = { messages: 0, bytes: 0 };
  const bites = new Map<number, number>();
  for (let t = 1; t <= seconds * HZ; t++) {
    for (const b of bodies) {
      b.flags = b.index <= 6 && (t + 3 * b.index) % HZ === 0 ? BITE : 0;
      if (b.flags) bites.set(b.index, (bites.get(b.index) ?? 0) + 1);
    }
    tick(bodies);
    for (const c of crowd) {
      const d2 = (c.x - 4096) ** 2 + (c.y - 4096) ** 2;
      const st = c.p.cellKey === CELL || d2 <= limits.nearR2 ? 1 : d2 <= limits.midR2 ? limits.midStride : limits.farStride;
      if ((now() + c.p.id) % st === 0) { was.messages++; was.bytes += whole; }
    }
  }
  const is = { messages: 0, bytes: 0 };
  for (const c of crowd) for (const g of c.got) { is.messages++; is.bytes += g.bytes; }
  const across = crowd.filter((c) => c.p.cellKey !== CELL);
  const close = across.filter((c) => bodies.some((b) => Math.hypot(b.x - c.x, b.y - c.y) <= 700)).length;
  const a = (n: number) => (n / crowd.length / seconds).toFixed(1);
  console.log(`crowd of 30 (${crowd.length - across.length} in the cell, ${across.length} across a border, ${close} of them within 700 of somebody): `
    + `a player gets ${a(was.messages)} messages and ${a(was.bytes)} bytes a second before, ${a(is.messages)} and ${a(is.bytes)} after`);
  assert.ok(across.length >= 15 && close >= 5 && close < across.length, 'a crowd on both sides, near and far');
  let seen = 0;
  for (const c of across) for (const b of bodies) {
    const n = bites.get(b.index);
    if (n === undefined || Math.hypot(b.x - c.x, b.y - c.y) > 4096) continue;
    assert.equal(played(c.got, b.index).blows.length, n, `${c.p.name}: bites of ${b.index}`);
    seen++;
  }
  assert.ok(seen >= 60, `${seen}`);
  assert.ok(is.messages <= crowd.length * seconds * HZ, 'never more messages than batches');
  assert.ok(is.bytes < was.bytes * 1.35, `bytes: ${is.bytes} against ${was.bytes}`);
});
