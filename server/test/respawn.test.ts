// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// WHERE YOU COME BACK, which is a gameplay decision rather than a technicality.
//
// It used to be an unconditional teleport to [rules] respawnCellKey, whose shipped default WAS
// the EXAMPLE SUITE demo's village — a coordinate from a different game world. The default is
// "" now (where you fell, backlog 355); the fixture keeps the village as an operator's choice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { respawn } from '../src/plugins/builtin/respawn';
import type { PluginApi, PluginPlayer } from '../src/plugins/api';
import type { Config } from '../src/config';

const DEAD: PluginPlayer = { id: 1, name: 'Faller', rank: 0 };

function fakeApi(over: {
  positions?: Record<number, { cellKey: string; x: number; y: number; z: number }>;
  respawnCellKey?: string;
  simPeer?: boolean;
  party?: number[];
}) {
  const events: { target: 'all' | number; name: string; body: unknown }[] = [];
  const chats: { target: 'all' | number; text: string }[] = [];
  const logs: { event: string; fields?: Record<string, unknown> }[] = [];
  const api = {
    config: {
      rules: {
        respawnCellKey: over.respawnCellKey ?? '26,25',
        respawnX: 216831, respawnY: 204909, respawnZ: 513,
      },
      simPeer: { enabled: over.simPeer ?? false },
    } as unknown as Config,
    log: (_l: string, event: string, fields?: Record<string, unknown>) => { logs.push({ event, fields }); },
    sendEvent: (target: 'all' | number, name: string, body: unknown) => { events.push({ target, name, body }); },
    chat: (target: 'all' | number, msg: { text: string }) => { chats.push({ target, text: msg.text }); },
    posOfPlayer: (id: number) => over.positions?.[id],
    players: () => Object.keys(over.positions ?? {}).map((id) => ({ id: Number(id), name: `P${id}`, rank: 0 })),
    partyOnline: () => over.party ?? [],
  } as unknown as PluginApi;
  return { api, events, chats, logs };
}

// OT3-176: the cell and the party hear it; a stranger elsewhere never does.
test('a death is told to the cell and the party, not the server', () => {
  const at = (cellKey: string) => ({ cellKey, x: 0, y: 0, z: 0 });
  const { api, chats } = fakeApi({ positions: { 1: at('a'), 2: at('a'), 3: at('b'), 4: at('c') }, party: [3] });
  respawn.onPlayerDeath!(api, DEAD);
  const told = chats.filter((c) => /Faller has fallen/.test(c.text)).map((c) => c.target).sort();
  assert.deepEqual(told, [1, 2, 3]);
  assert.ok(!chats.some((c) => c.target === 'all'));
});

// OT3-524 (s131's geometry): a drowning on the seabed west of town (-3,-9) is NOT told to someone
// standing in Seyda Neen (-2,-9) who is not in the party -- a neighbouring cell is another cell.
// Once they are in a party, they hear it wherever they stand.
test('a death a cell away reaches a party member, never a non-party player there', () => {
  const seabed = { cellKey: '-3,-9', x: -19264, y: -72128, z: -1135 };
  const town = { cellKey: '-2,-9', x: -11000, y: -71000, z: 100 };
  const fell = (party: number[]) => {
    const { api, chats } = fakeApi({ positions: { 1: seabed, 2: town }, party });
    respawn.onPlayerDeath!(api, DEAD);
    return chats.filter((c) => /Faller has fallen/.test(c.text)).map((c) => c.target);
  };
  assert.ok(!fell([]).includes(2), 'not in the party, not in the cell: not told');
  assert.ok(fell([2]).includes(2), 'in the party: told');
});

// NEGATIVE CONTROL: alone, the operator's configured point is still honoured exactly as before.
test('solo: the configured respawn point is used', () => {
  const { api, events } = fakeApi({ positions: { 1: { cellKey: 'x', x: 9, y: 9, z: 9 } } });
  respawn.onPlayerDeath!(api, DEAD);
  const res = events.find((e) => e.name === 'PlayerResurrect');
  assert.deepEqual(res!.body, { cellKey: '26,25', x: 216831, y: 204909, z: 513, restoreHp: true });
});

// ...and with NO configured point, you come back where you fell rather than nowhere. Not ideal,
// but recoverable — and strictly better than a teleport to a coordinate from another game.
test('no configured point: back where you fell', () => {
  const here = { cellKey: 'balmora, guild of mages', x: 5, y: 6, z: 7 };
  const { api, events, logs } = fakeApi({ respawnCellKey: '', positions: { 1: here } });
  respawn.onPlayerDeath!(api, DEAD);
  assert.deepEqual(events[0]!.body, { ...here, restoreHp: true });
  // "" is the SHIPPED default (backlog 355): a valid choice, not a misconfiguration.
  assert.equal(logs.filter((l) => l.event.startsWith('respawn.') && l.event !== 'respawn.sent').length, 0,
    'where-you-fell is the default and must not warn');
});

// An operator who set the Example Suite village on real content chose it: honoured, no warning.
test('a configured point is honoured on real content too', () => {
  const { api, events, logs } = fakeApi({ simPeer: true, positions: { 1: { cellKey: 'x', x: 9, y: 9, z: 9 } } });
  respawn.onPlayerDeath!(api, DEAD);
  const res = events.find((e) => e.name === 'PlayerResurrect');
  assert.deepEqual(res!.body, { cellKey: '26,25', x: 216831, y: 204909, z: 513, restoreHp: true });
  assert.equal(logs.filter((l) => l.event.includes('demo')).length, 0);
});

// A drowning fell UNDER the water: put back on the seabed with full health it drowns again on
// the next breath (backlog 485: six deaths in three minutes). An exterior's water is at z = 0,
// so where-you-fell below it comes back at the surface of the same spot. An interior's water
// level is in the cell water table (OT3-534, cellwater.test.ts); WITHOUT that table (this fake
// api has no dryPoint), where you fell indoors stays where you fell.
test('no configured point, drowned outside: back at the surface of the same spot', () => {
  const seabed = { cellKey: '-3,-9', x: -19264, y: -72128, z: -1135 };
  const { api, events, logs } = fakeApi({ respawnCellKey: '', positions: { 1: seabed } });
  respawn.onPlayerDeath!(api, DEAD);
  assert.deepEqual(events[0]!.body, { ...seabed, z: 32, restoreHp: true });
  assert.equal(logs.find((l) => l.event === 'respawn.sent')!.fields!.via, 'surfaced');
});
test('no configured point, below zero indoors: where you fell, untouched', () => {
  const deep = { cellKey: 'vivec, underworks', x: 5, y: 6, z: -700 };
  const { api, events } = fakeApi({ respawnCellKey: '', positions: { 1: deep } });
  respawn.onPlayerDeath!(api, DEAD);
  assert.deepEqual(events[0]!.body, { ...deep, restoreHp: true });
});

// OT3-174: party revive and the nearest visited shrine.
function partyApi(over: {
  shrines?: { cellKey: string; x: number; y: number; z: number; ex?: number; ey?: number }[];
  outside?: { x: number; y: number };
  fell?: { cellKey: string; x: number; y: number; z: number };
  party?: number[];
}) {
  const f = fakeApi({ respawnCellKey: '', positions: over.fell ? { 1: over.fell } : {} });
  Object.assign(f.api, {
    partyOnline: (id: number) => (id === 1 ? over.party ?? [] : []),
    shrinesOf: () => ({ shrines: over.shrines ?? [], outside: over.outside }),
    maxHealthOf: () => 80,
  });
  return f;
}
const BALMORA = { cellKey: 'Balmora, Temple', x: 1, y: 2, z: 3, ex: -20000, ey: -12000 };
const ALDRUHN = { cellKey: 'Ald-ruhn, Temple', x: 4, y: 5, z: 6, ex: -16000, ey: 52000 };

test('unrevived, alone: back at the nearest visited shrine', () => {
  const { api, events } = partyApi({ shrines: [BALMORA, ALDRUHN], fell: { cellKey: '-2,6', x: -15000, y: 50000, z: 100 } });
  respawn.onPlayerDeath!(api, DEAD);
  const res = events.find((e) => e.name === 'PlayerResurrect');
  assert.deepEqual(res!.body, { cellKey: 'Ald-ruhn, Temple', x: 4, y: 5, z: 6, restoreHp: true });
});

test('dying indoors measures from the last outdoor spot they left', () => {
  const { api, events } = partyApi({
    shrines: [ALDRUHN, BALMORA], outside: { x: -21000, y: -11000 },
    fell: { cellKey: 'Balmora, Caius Cosades\' House', x: 0, y: 0, z: 0 },
  });
  respawn.onPlayerDeath!(api, DEAD);
  assert.equal((events.find((e) => e.name === 'PlayerResurrect')!.body as { cellKey: string }).cellKey, 'Balmora, Temple');
});

test('downed with a party: a party heal stands them up in place; a stranger\'s does not', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fell = { cellKey: '-2,6', x: -15000, y: 50000, z: 100 };
  const { api, events, chats } = partyApi({ shrines: [BALMORA], fell, party: [2] });
  respawn.onPlayerDeath!(api, DEAD);
  respawn.onPlayerDeath!(api, DEAD); // the client's 5 s resend
  assert.equal(events.filter((e) => e.name === 'PlayerResurrect').length, 0, 'no respawn while downed');
  assert.ok(chats.some((c) => c.target === 2 && /Faller is down/.test(c.text)), 'the party is told');
  assert.notEqual(respawn.onPlayerRevive!(api, { id: 9, name: 'Stranger', rank: 0 }, 1), true);
  assert.equal(respawn.onPlayerRevive!(api, { id: 2, name: 'Friend', rank: 0 }, 1), true);
  assert.deepEqual(events.find((e) => e.name === 'PlayerResurrect')!.body, { ...fell, standUp: true, hp: 20 });
  t.mock.timers.tick(30_000);
  assert.equal(events.filter((e) => e.name === 'PlayerResurrect').length, 1, 'the timer was cancelled');
});

test('downed and never revived: the shrine after the window, with all items', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { api, events } = partyApi({ shrines: [BALMORA], fell: { cellKey: '-3,-2', x: -20500, y: -12500, z: 0 }, party: [2] });
  respawn.onPlayerDeath!(api, DEAD);
  t.mock.timers.tick(29_999);
  assert.equal(events.length, 0);
  t.mock.timers.tick(1);
  const res = events.find((e) => e.name === 'PlayerResurrect')!.body as Record<string, unknown>;
  assert.equal(res.cellKey, 'Balmora, Temple');
  assert.equal(res.restoreHp, true); // nothing about inventory crosses: items stay where they are
  assert.equal(respawn.onPlayerRevive!(api, { id: 2, name: 'Friend', rank: 0 }, 1), undefined, 'too late to revive');
});

// OT3-175: first death free; a second within 5 min (level 5+) comes back weakened; a re-sent
// PlayerDeath is not a second death; below level 5 never.
test('a repeat death within 5 minutes returns weakened, from level 5', (t) => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const run = (level: number, name: string) => {
    const { api, events } = fakeApi({ positions: { 1: { cellKey: 'x', x: 9, y: 9, z: 9 } } });
    (api as { levelOfPlayer?: () => number }).levelOfPlayer = () => level;
    const who = { ...DEAD, name };
    const weak = () => {
      events.length = 0;
      respawn.onPlayerDeath!(api, who);
      return (events.find((e) => e.name === 'PlayerResurrect')!.body as { weakened?: boolean }).weakened === true;
    };
    return weak;
  };
  const vet = run(10, 'Vet');
  assert.equal(vet(), false, 'first death');
  now += 5_000;
  assert.equal(vet(), false, 'a resend is the same death');
  now += 60_000;
  assert.equal(vet(), true, 'second death within 5 min');
  now += 6 * 60_000;
  assert.equal(vet(), false, 'after 5 min it is free again');
  const sprout = run(3, 'Sprout');
  sprout(); now += 60_000;
  assert.equal(sprout(), false, 'below level 5 never');
});

// The last friendly settlement visited beats the nearest shrine.
test('back outside the last friendly settlement visited, ahead of any shrine', () => {
  const { api, events } = partyApi({ shrines: [BALMORA], fell: { cellKey: '-2,6', x: -15000, y: 50000, z: 100 } });
  Object.assign(api, { settlementOf: () => ({ name: 'balmora', cellKey: '-2,-9', x: -11000, y: -71000, z: 120 }) });
  respawn.onPlayerDeath!(api, DEAD);
  const res = events.find((e) => e.name === 'PlayerResurrect');
  assert.deepEqual(res!.body, { cellKey: '-2,-9', x: -11000, y: -71000, z: 120, restoreHp: true });
});

test('settlementOf: temple-town interiors count; templeless towns, ruins and caves do not', async () => {
  const { settlementOf } = await import('../src/net/connection');
  assert.equal(settlementOf('Balmora, Council Club'), 'balmora');
  assert.equal(settlementOf('seyda neen, arrille\'s tradehouse'), undefined, 'no temple in Seyda Neen');
  assert.equal(settlementOf('Gnisis, Madach Tradehouse'), 'gnisis');
  assert.equal(settlementOf('Mournhold, Royal Palace: Courtyard'), 'mournhold');
  assert.equal(settlementOf('Mournhold Temple: Reception Area'), 'mournhold temple');
  assert.equal(settlementOf('Arkngthand, Hall of Centrifuge'), undefined);
  assert.equal(settlementOf('Addamasartus'), undefined);
});

test('the last temple town beats even the operator\'s configured point', () => {
  const { api, events } = fakeApi({ positions: { 1: { cellKey: '-2,6', x: 0, y: 0, z: 0 } } });
  Object.assign(api, { settlementOf: () => ({ name: 'balmora', cellKey: '-3,-2', x: 1, y: 2, z: 3 }) });
  respawn.onPlayerDeath!(api, DEAD);
  const res = events.find((e) => e.name === 'PlayerResurrect');
  assert.equal((res!.body as { cellKey: string }).cellKey, '-3,-2');
});

test('rules.respawnDelaySec delays solo respawn, ignores resends, and cancels on disconnect', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { api, events, chats } = fakeApi({ positions: { 1: { cellKey: '-2,-9', x: 1, y: 2, z: 3 } } });
  api.config.rules.respawnDelaySec = 5;
  respawn.onPlayerDeath!(api, DEAD);
  // Resend while cooling down must not duplicate chat or reset timer.
  respawn.onPlayerDeath!(api, DEAD);
  assert.equal(events.filter((e) => e.name === 'PlayerResurrect').length, 0, 'not respawned yet');
  assert.equal(chats.filter((c) => c.target === 1 && /respawn in 5 s/i.test(c.text)).length, 1, 'told once');
  t.mock.timers.tick(4999);
  assert.equal(events.filter((e) => e.name === 'PlayerResurrect').length, 0, 'still waiting at 4999 ms');
  t.mock.timers.tick(1);
  assert.equal(events.filter((e) => e.name === 'PlayerResurrect').length, 1, 'respawned at 5000 ms');

  // Disconnect cancels a pending cooldown cleanly.
  events.length = 0;
  respawn.onPlayerDeath!(api, DEAD);
  respawn.onPlayerDisconnect!(api, DEAD);
  t.mock.timers.tick(10_000);
  assert.equal(events.filter((e) => e.name === 'PlayerResurrect').length, 0, 'cancelled on disconnect');
});

test('rules.deathPenalty = "weakened" weakens every non-duel respawn from level 1', async () => {
  const { deathPenalty } = await import('../src/plugins/builtin/death-penalty');
  const logs: Array<{ level: string; event: string }> = [];
  const { api, events, chats } = fakeApi({ positions: { 1: { cellKey: '-2,-9', x: 1, y: 2, z: 3 } } });
  api.config.rules.deathPenalty = 'weakened';
  api.log = (level, event) => { logs.push({ level, event }); };
  (api as { levelOfPlayer?: () => number }).levelOfPlayer = () => 1;
  respawn.onPlayerDeath!(api, DEAD);
  deathPenalty.onPlayerDeath!(api, DEAD);
  const res = events.find((e) => e.name === 'PlayerResurrect')!.body as { weakened?: boolean };
  assert.equal(res.weakened, true, 'first death at level 1 is weakened under deathPenalty=weakened');
  assert.ok(chats.some((c) => c.target === 1 && /return weakened/i.test(c.text)), 'penalty chat line sent');
  assert.equal(logs.some((l) => l.event === 'death_penalty.unknown_mode'), false, 'death-penalty plugin recognizes weakened');

  // Duel death is still exempt.
  events.length = 0;
  (api as { diedInDuel?: () => boolean }).diedInDuel = () => true;
  respawn.onPlayerDeath!(api, DEAD);
  const duelRes = events.find((e) => e.name === 'PlayerResurrect')!.body as { weakened?: boolean };
  assert.equal(duelRes.weakened, undefined, 'duel death stays exempt');
});

test('config parses rules.respawnDelaySec (0..300) and rules.deathPenalty = "weakened"', async () => {
  const { loadConfig } = await import('../src/config');
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'ot3-cfg-'));
  try {
    const cfgDir = (name: string, body: string) => {
      const d = join(dir, name);
      mkdirSync(d, { recursive: true });
      writeFileSync(join(d, 'config.toml'), body);
      return d;
    };
    const ok = loadConfig(cfgDir('ok', '[rules]\nrespawnDelaySec = 5\ndeathPenalty = "weakened"\n'));
    assert.equal(ok.rules.respawnDelaySec, 5);
    assert.equal(ok.rules.deathPenalty, 'weakened');
    assert.throws(() => loadConfig(cfgDir('neg', '[rules]\nrespawnDelaySec = -1\n')), /respawnDelaySec/);
    assert.throws(() => loadConfig(cfgDir('hi', '[rules]\nrespawnDelaySec = 301\n')), /respawnDelaySec/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
