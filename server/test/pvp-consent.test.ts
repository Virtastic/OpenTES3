// OT3-163: players hurt each other only in an accepted duel, both flagged, or in the Arena.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { srcMatch } from './srcassert';
import { PvpConsent, DUEL_ASK_MS, DUEL_DOUBLE_MS, DUEL_MAX_MS, FLAG_COOLDOWN_MS } from '../src/core/pvp-consent';
import { pvp } from '../src/plugins/builtin/pvp';
import type { Player } from '../src/core/players';
import type { PluginApi } from '../src/plugins/api';
import { onLog, type LogEntry } from '../src/log';

function world(blocked = false, busy: boolean | ((id: number) => boolean) = false, dead: (id: number) => boolean = () => false) {
  let now = 1_000_000;
  const told: string[] = [];
  const mk = (id: number, name: string, cellKey: string) => ({ id, name, charId: name.toLowerCase(), cellKey, inWorld: true }) as unknown as Player;
  const ps = [mk(1, 'Alice', 'Balmora, Eight Plates'), mk(2, 'Bob', 'Balmora, Eight Plates'), mk(3, 'Carl', '12,4')];
  const c = new PvpConsent({
    findByName: (n) => ps.find((p) => p.name.toLowerCase() === n.toLowerCase()),
    byId: (id) => ps.find((p) => p.id === id),
    tell: (p, t) => told.push(`${p.name}: ${t.text}`),
    now: () => now,
    blocked: () => blocked,
    busy: (id) => typeof busy === 'function' ? busy(id) : busy,
    dead,
  });
  const ev = (p: Player, name: string, k: string, v: string) => c.handleEvent(p, name, new Map([[k, v]]) as never);
  return { c, ps, told, ev, tick: (ms: number) => { now += ms; } };
}

test('a duel needs both to ask; it ends on a death, and that death is waived', () => {
  const { c, ps: [a, b], ev, told } = world();
  ev(a!, 'DuelRequest', 'name', 'Bob');
  assert.equal(c.consent(1, 2), undefined, 'a challenge alone is not consent');
  ev(b!, 'DuelRequest', 'name', 'Alice');
  assert.equal(c.consent(1, 2), 'duel');
  assert.equal(c.consent(2, 1), 'duel');
  assert.equal(c.diedInDuel(2), true);
  assert.equal(c.diedInDuel(2), true, 'idempotent: respawn asks again');
  assert.equal(c.consent(1, 2), undefined, 'the duel is over');
  assert.ok(told.some((t) => /Alice won the duel/.test(t)));
});

test('the flag toggles only in town interiors, both must carry it, and it has a cooldown', () => {
  const { c, ps: [a, b, carl], ev, tick, told } = world();
  ev(carl!, 'PvpFlag', 'state', 'on');
  srcMatch(told.pop()!, /temple or a town building/);
  ev(a!, 'PvpFlag', 'state', 'on');
  assert.equal(c.consent(1, 2), undefined, 'one flag is not consent');
  ev(b!, 'PvpFlag', 'state', 'toggle');
  assert.equal(c.consent(1, 2), 'flag');
  ev(a!, 'PvpFlag', 'state', 'off');
  srcMatch(told.pop()!, /recently/);
  tick(FLAG_COOLDOWN_MS);
  ev(a!, 'PvpFlag', 'state', 'off');
  assert.equal(c.consent(1, 2), undefined);
});

test('the gate: no consent blocks; a duel bypasses zones, a flag does not', () => {
  const api = (consent: string | undefined, zone = 'none') => ({
    config: { rules: { pvp: true, pvpZone: zone, safeCells: [] } }, log: () => {},
    pvpConsent: () => consent, cellOfPlayer: () => '12,4', levelOfPlayer: () => 10,
  }) as unknown as PluginApi;
  const hit = (a: PluginApi) => pvp.onPlayerHit!(a, { id: 1, name: 'Alice', rank: 0 }, 2, 'CombatHit');
  assert.equal(hit(api(undefined, 'all')), false);
  assert.equal(hit(api('duel')), true);
  assert.equal(hit(api('arena')), true);
  assert.equal(hit(api('flag')), false, 'zone none still applies to the flag');
  assert.equal(hit(api('flag', 'all')), true);
});

test('OT3-571: a repeat challenge while one is pending, or one across a block, reaches nobody', () => {
  const { ps: [a], ev, told } = world();
  for (let i = 0; i < 5; i++) ev(a!, 'DuelRequest', 'name', 'Bob');
  assert.equal(told.filter((t) => t.startsWith('Bob: ') && /challenges you/.test(t)).length, 1, 'one challenge line, not five');
  const w = world(true);
  w.ev(w.ps[0]!, 'DuelRequest', 'name', 'Bob');
  assert.equal(w.told.filter((t) => t.startsWith('Bob: ')).length, 0, 'a blocked pair delivers nothing');
  srcMatch(w.told.at(-1)!, /nobody by that name/, 'and the block is not announced');
});

test('OT3-775: a refused challenge is logged with why (busy, too far, nobody, blocked, already asked)', () => {
  const got: LogEntry[] = [];
  const off = onLog((e) => { if (e.event === 'pvp.duel_refused') got.push(e); });
  try {
    const busyW = world(false, true);
    busyW.ev(busyW.ps[0]!, 'DuelRequest', 'name', 'Bob');
    const w = world();
    w.ev(w.ps[0]!, 'DuelRequest', 'name', 'Carl'); // another cell
    w.ev(w.ps[0]!, 'DuelRequest', 'name', 'Nobody');
    w.ev(w.ps[0]!, 'DuelRequest', 'name', 'Bob');
    w.ev(w.ps[0]!, 'DuelRequest', 'name', 'Bob'); // again while pending
    const bl = world(true);
    bl.ev(bl.ps[0]!, 'DuelRequest', 'name', 'Bob');
    const reasons = got.map((e) => String(e.reason));
    assert.deepEqual(reasons, ['busy', 'too_far', 'nobody', 'already_asked', 'blocked']);
    assert.equal(busyW.told.length, 1, 'the challenger is still told');
    assert.equal(w.c.consent(1, 2), undefined, 'nothing was started');
  } finally { off(); }
});

test('finding 969: the partner of a duel that ran out takes nothing with them from the next one', () => {
  for (const how of ['dies', 'leaves'] as const) {
    const { c, ps: [a, b, carl], ev, told, tick } = world();
    (carl as { cellKey?: string }).cellKey = a!.cellKey;
    ev(a!, 'DuelRequest', 'name', 'Bob');
    ev(b!, 'DuelRequest', 'name', 'Alice');
    tick(DUEL_MAX_MS + 1);
    assert.equal(c.consent(1, 2), undefined, 'ran out');
    ev(a!, 'DuelRequest', 'name', 'Carl');
    ev(carl!, 'DuelRequest', 'name', 'Alice');
    assert.equal(c.consent(1, 3), 'duel');
    told.length = 0;
    if (how === 'dies') assert.equal(c.diedInDuel(2), false, 'Bob was in no duel');
    else c.end(b!);
    assert.equal(c.consent(3, 1), 'duel', `Bob ${how}: Carl may still strike Alice`);
    assert.equal(c.consent(1, 3), 'duel', `Bob ${how}: ...and Alice may strike back`);
    assert.ok(c.inDuel(1) && c.inDuel(3));
    assert.deepEqual([...told], [], `Bob ${how}: nobody hears that he left a duel that was over`);
    // The one that runs still ends for both.
    c.end(carl!);
    assert.equal(c.consent(1, 3), undefined);
    assert.equal(told.filter((t) => t.startsWith('Alice: ')).length, 1);
  }
});

test('finding 975: both die of the same exchange: both deaths are duel deaths; a later one is not', () => {
  const start = () => {
    const w = world();
    w.ev(w.ps[0]!, 'DuelRequest', 'name', 'Bob');
    w.ev(w.ps[1]!, 'DuelRequest', 'name', 'Alice');
    assert.equal(w.c.diedInDuel(2), true);
    return w;
  };
  const w = start();
  w.tick(1_000); // the arrow that was in the air, the peer's next report
  assert.equal(w.c.diedInDuel(1), true, 'the winner fell to the same exchange');
  w.tick(30_000);
  assert.equal(w.c.diedInDuel(1), true, 'the respawn asks again');
  assert.equal(w.told.filter((t) => /won the duel/.test(t)).length, 2, 'one winner line for each, not a second duel');
  const late = start();
  late.tick(DUEL_DOUBLE_MS + 1);
  assert.equal(late.c.diedInDuel(1), false, 'a death of its own');
  const gone = start();
  gone.c.end(gone.ps[0]!); // the session id is given to the next player
  assert.equal(gone.c.diedInDuel(1), false);
});

test('finding 1706: the answer to a challenge counts while the challenger still has the panel open they asked from', () => {
  const { c, ps: [a, b], ev, told } = world(false, (id) => id === 1); // Alice pressed Duel in the Social panel
  ev(a!, 'DuelRequest', 'name', 'Bob');
  ev(b!, 'DuelRequest', 'name', 'Alice');
  assert.equal(c.consent(1, 2), 'duel', told.join(' | '));
  // Somebody who has not asked is still left alone behind their window.
  const w = world(false, (id) => id === 1);
  w.ev(w.ps[1]!, 'DuelRequest', 'name', 'Alice');
  assert.deepEqual(w.told, ['Bob: Alice is busy right now.']);
  // An ask that ran out is no ask.
  const late = world(false, (id) => id === 1);
  late.ev(late.ps[0]!, 'DuelRequest', 'name', 'Bob');
  late.tick(DUEL_ASK_MS + 1);
  late.ev(late.ps[1]!, 'DuelRequest', 'name', 'Alice');
  assert.equal(late.c.consent(1, 2), undefined);
});

test('finding 1707: no duel with a body on the ground: it turned an ordinary death into one that was agreed to', () => {
  let dead = 0;
  const { c, ps: [a, b], ev, told } = world(false, false, (id) => id === dead);
  dead = 2; // Bob fell to a guar and waits out the minute
  assert.equal(c.diedInDuel(2), false);
  ev(a!, 'DuelRequest', 'name', 'Bob');
  ev(b!, 'DuelRequest', 'name', 'Alice');
  assert.equal(c.inDuel(2), false, 'neither side can start it');
  assert.equal(c.diedInDuel(2), false, 'the respawn: still an ordinary death');
  assert.ok(!told.some((t) => /won the duel|challenges you/.test(t)), told.join(' | '));
  // Asked while both stood, answered after the fall: the same.
  const w = world(false, false, (id) => id === dead);
  dead = 0;
  w.ev(w.ps[0]!, 'DuelRequest', 'name', 'Bob');
  dead = 2;
  w.ev(w.ps[1]!, 'DuelRequest', 'name', 'Alice');
  assert.equal(w.c.inDuel(2), false);
});

test('finding 1708: a reload while the body lies there does not make a duel death an ordinary one', () => {
  const { c, ps, ev, tick } = world();
  ev(ps[0]!, 'DuelRequest', 'name', 'Bob');
  ev(ps[1]!, 'DuelRequest', 'name', 'Alice');
  assert.equal(c.diedInDuel(2), true);
  c.end(ps[1]!); // the page is reloaded: this session is over
  ps[1] = { ...ps[1]!, id: 7 } as Player; // and the character comes back under another number
  tick(55_000);
  assert.equal(c.diedInDuel(7), true, 'the respawn at the end of the minute');
  // The old number goes to somebody else: nothing comes with it (finding 350).
  ps.push({ ...ps[0]!, id: 2, name: 'Dora', charId: 'dora' } as Player);
  assert.equal(c.diedInDuel(2), false);
  tick(120_000);
  assert.equal(c.diedInDuel(7), false, 'and it is not kept for the next death');
});

test('finding 1707: the server tells the duel and the mail who lies dead, with [rules] downed off too', () => {
  const src = readFileSync(new URL('../src/server.ts', import.meta.url), 'utf8');
  const corpse = /\(downed\?\.isDowned\(id\) \?\? false\) \|\| deathWait\.isWaiting\(id\)/;
  srcMatch(src, new RegExp(`dead: \\(id\\) => ${corpse.source}`));
  srcMatch(src, new RegExp(`const mail = new Mail\\([\\s\\S]{0,1200}?downed: \\(id\\) => ${corpse.source}`));
});
