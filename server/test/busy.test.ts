// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-105 / OT3-278: present but not looking. The busy flag: window claims (renewed), hidden
// tabs (away), cell loads (arrival grace); combat and acting cancel it; the server bounds it
// (lapse, AFK); every edge of the peer flag told to the world peer, marks to viewers.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BusyFlags, PRESENCE_DEFAULTS as D, ACTING_MS } from '../src/core/busy';
import type { Player } from '../src/core/players';

function rig(config = {}) {
  let now = 1_000_000;
  const told: string[] = [];
  const marks: string[] = [];
  const p = { id: 7, name: 'Ann' } as unknown as Player;
  const busy = new BusyFlags({
    now: () => now, config,
    notify: (pl, b) => void told.push(`${pl.id}:${b}`),
    marks: (m) => void marks.push(JSON.stringify(m)),
  });
  const sweep = () => busy.sweep((id) => (id === 7 ? p : undefined));
  return { busy, p, told, marks, sweep, advance: (ms: number) => { now += ms; } };
}
const ui = (busy: boolean, kind?: string) => new Map<string, unknown>([['busy', busy], ...(kind ? [['kind', kind] as [string, unknown]] : [])]) as never;

test('UiBusy sets and clears; only a boolean counts; repeats do not re-notify', () => {
  const r = rig();
  assert.equal(r.busy.handleEvent(r.p, 'Other', new Map()), false);
  assert.equal(r.busy.handleEvent(r.p, 'UiBusy', ui(true)), true);
  assert.equal(r.busy.isBusy(7), true);
  r.busy.handleEvent(r.p, 'UiBusy', ui(true));
  r.busy.handleEvent(r.p, 'UiBusy', new Map([['busy', 'yes']]) as never);
  assert.deepEqual(r.told, ['7:true'], 'one edge');
  r.busy.handleEvent(r.p, 'UiBusy', ui(false));
  assert.equal(r.busy.isBusy(7), false);
  assert.deepEqual(r.told, ['7:true', '7:false']);
});

test('busy is not immunity: a hit ends it for recentCombatMs, a renewal inside that window does not bring it back', () => {
  const r = rig();
  r.busy.damaged(r.p);
  assert.deepEqual(r.told, [], 'a hit on a non-busy player says nothing');
  r.advance(D.recentCombatMs);
  r.busy.set(r.p, true);
  r.busy.damaged(r.p);
  assert.equal(r.busy.isBusy(7), false);
  assert.equal(r.busy.pvpShielded(7), false);
  r.advance(D.recentCombatMs / 2);
  r.busy.set(r.p, true); // the client's renewal while still in the window
  assert.equal(r.busy.isBusy(7), false, 'still in combat: opening the inventory mid-fight is no escape');
  r.advance(D.recentCombatMs / 2);
  r.sweep();
  assert.equal(r.busy.isBusy(7), true, 'out of combat and still in the window: busy again');
  assert.deepEqual(r.told, ['7:true', '7:false', '7:true']);
});

test('attacking or casting counts as combat too', () => {
  const r = rig();
  r.busy.acted(r.p);
  r.busy.set(r.p, true);
  assert.equal(r.busy.isBusy(7), false);
  r.advance(D.recentCombatMs);
  r.sweep();
  assert.equal(r.busy.isBusy(7), true);
});

test('a claim lapses without renewal; an honest renewal keeps it', () => {
  const r = rig();
  r.busy.set(r.p, true);
  for (let i = 0; i < 10; i++) { r.advance(20_000); r.busy.set(r.p, true); r.sweep(); }
  assert.equal(r.busy.isBusy(7), true, '200 s in a long dialogue, renewed every 20 s');
  r.advance(D.renewMs);
  assert.equal(r.busy.isBusy(7), false, 'lapsed before the sweep');
  r.sweep();
  assert.deepEqual(r.told, ['7:true', '7:false']);
});

test('a client claiming a window while it sends movement or attack input is not busy', () => {
  const r = rig();
  r.busy.set(r.p, true);
  r.busy.input(r.p, false);
  assert.equal(r.busy.isBusy(7), true, 'an idle input frame is not acting');
  r.busy.input(r.p, true);
  assert.equal(r.busy.isBusy(7), false);
  assert.equal(r.busy.counters.movedWhileBusy, 1);
  r.busy.set(r.p, true);
  assert.equal(r.busy.isBusy(7), false, 'a renewal while moving does not help');
  r.advance(ACTING_MS);
  r.sweep();
  assert.equal(r.busy.isBusy(7), true, 'stopped moving, still in the window');
});

test('busy with no activity becomes AFK; activity resets it; renewals are not activity', () => {
  const r = rig({ afkMs: 60_000 });
  r.busy.set(r.p, true);
  r.advance(40_000); r.busy.set(r.p, true);
  r.advance(19_999); r.busy.set(r.p, true);
  assert.equal(r.busy.isAfk(7), false);
  r.advance(1);
  assert.equal(r.busy.isAfk(7), true);
  assert.equal(r.busy.afkSince(7), 1_000_000 + 60_000);
  assert.equal(r.busy.inWindow(7), false, 'an AFK player is not present for party credit');
  r.busy.touch(r.p); // a dialogue line, a chat message
  assert.equal(r.busy.isAfk(7), false);
  r.sweep();
  assert.ok(r.marks.at(-1)!.includes('"busy"'));
});

test('hidden tab: busy at once, away (marked) after hiddenAwayMs out of combat, cleared on return', () => {
  const r = rig();
  r.busy.setHidden(r.p, true);
  assert.equal(r.busy.isBusy(7), true);
  assert.equal(r.busy.isAway(7), false);
  r.advance(D.hiddenAwayMs);
  assert.equal(r.busy.isAway(7), true);
  assert.equal(r.busy.pvpShielded(7), true, 'non-attackable by players');
  r.sweep();
  assert.deepEqual(JSON.parse(r.marks.at(-1)!), [{ id: 7, mark: 'away' }]);
  r.busy.setHidden(r.p, false);
  assert.equal(r.busy.isBusy(7), false);
  r.sweep();
  assert.deepEqual(JSON.parse(r.marks.at(-1)!), [], 'the empty set clears the mark');
  assert.deepEqual(r.told, ['7:true', '7:false']);
});

test('hidden tab in combat follows the combat rule; stuck movement keys are only counted', () => {
  const r = rig();
  r.busy.damaged(r.p);
  r.busy.setHidden(r.p, true);
  assert.equal(r.busy.isBusy(7), false, 'alt-tab mid-fight is no escape');
  r.advance(D.recentCombatMs);
  r.busy.input(r.p, true); // a key held down when the tab lost focus
  assert.equal(r.busy.isBusy(7), true);
  assert.equal(r.busy.counters.hiddenMoves, 1);
  const s = rig({ hiddenMoveCounts: true });
  s.busy.setHidden(s.p, true);
  s.busy.input(s.p, true);
  assert.equal(s.busy.isBusy(7), false, 'enforce mode');
});

test('OT3-580: a declared displacement ends busy (window or hidden); tiny jitter does not; the optional ceiling', () => {
  const r = rig();
  r.busy.set(r.p, true);
  r.busy.moved(r.p, 2); // standing in a window: jitter
  assert.equal(r.busy.isBusy(7), true);
  r.busy.moved(r.p, 100);
  assert.equal(r.busy.isBusy(7), false, 'walking with a window open is acting');
  assert.equal(r.busy.counters.movedWhileBusy, 1);
  const h = rig();
  h.busy.setHidden(h.p, true);
  h.busy.moved(h.p, 100);
  assert.equal(h.busy.pvpShielded(7), false, 'a hidden tab whose avatar walks is not away');
  h.advance(ACTING_MS + 1);
  assert.equal(h.busy.isBusy(7), true, 'standing still again: busy again');
  // [presence] maxBusyMin: renewals never extend one claim past the ceiling.
  const c = rig({ maxBusyMs: 60_000 });
  for (let t = 0; t < 4; t++) { c.busy.set(c.p, true); c.sweep(); c.advance(20_000); }
  assert.equal(c.busy.isBusy(7), false, 'past the ceiling');
  c.busy.set(c.p, false); c.busy.set(c.p, true);
  assert.equal(c.busy.isBusy(7), true, 'a new claim starts a new stretch');
  assert.equal(rig().busy.isBusy(7), false);
});

test('OT3-535 decision 4: the shipped 10-minute ceiling ends the shield, never the AFK clock or mark', () => {
  const r = rig(); // PRESENCE_DEFAULTS: maxBusyMs 10 min, afkMs 10 min
  for (let t = 0; t < 33; t++) { r.busy.set(r.p, true); r.sweep(); r.advance(20_000); } // 11 min in a window, renewed
  r.busy.set(r.p, true);
  assert.equal(r.busy.isBusy(7), false, 'past the ceiling: no longer shielded');
  assert.equal(r.busy.pvpShielded(7), false);
  assert.equal(r.busy.isAfk(7), true, 'still AFK: quiet in a window for longer than afkMin');
  assert.equal(r.busy.markOf(7), 'afk');
});

test('arrival grace: from the door to arrivalGraceMs after the arrival, whatever the fight before; ends on own attack', () => {
  const r = rig();
  r.busy.damaged(r.p);
  r.busy.handleEvent(r.p, 'UiBusy', ui(true, 'loading'));
  assert.equal(r.busy.isBusy(7), true, 'loading: protected though just hit');
  assert.equal(r.busy.pvpShielded(7), true);
  r.advance(5_000);
  r.busy.arrived(r.p, true);
  r.advance(D.arrivalGraceMs - 1);
  assert.equal(r.busy.isArriving(7), true);
  r.advance(1);
  assert.equal(r.busy.isArriving(7), false);
  r.sweep();
  assert.equal(r.busy.markOf(7), undefined, 'others see no mark for an arrival');

  const a = rig();
  a.busy.loading(a.p);
  a.advance(1_000);
  a.busy.arrived(a.p, true);
  a.busy.acted(a.p);
  assert.equal(a.busy.isBusy(7), false, 'the first attack ends it');
});

test('arrival grace is capped from the start of the load; no announced load, no grace', () => {
  const r = rig();
  r.busy.loading(r.p);
  r.advance(D.arrivalCapMs - 1_000);
  r.busy.arrived(r.p, true);
  r.advance(1_000);
  assert.equal(r.busy.isBusy(7), false, 'capped at arrivalCapMs from the door');
  const o = rig();
  o.busy.arrived(o.p, true);
  assert.equal(o.busy.isBusy(7), false, 'a border crossing or an older client: no grace');
  o.busy.loading(o.p);
  o.busy.arrived(o.p, false);
  assert.equal(o.busy.isArriving(7), true, 'a same-cell PlayerCellChange does not end the load');
  o.busy.arrived(o.p, true);
  o.advance(D.arrivalGraceMs);
  assert.equal(o.busy.isBusy(7), false);
});

test('pvpShield = false: busy shields from nothing (it never shielded from NPCs: OT3-535 decision 4)', () => {
  const r = rig({ pvpShield: false });
  r.busy.set(r.p, true);
  assert.equal(r.busy.isBusy(7), true);
  assert.equal(r.busy.pvpShielded(7), false);
});

test('wiring: connection feeds input, visibility, arrival and activity; combat and duels honour the shield', () => {
  const conn = readFileSync(new URL('../src/net/connection.ts', import.meta.url), 'utf8');
  assert.match(conn, /!this\.isSystem && this\.ctx\.busy\?\.handleEvent/);
  assert.match(conn, /this\.ctx\.busy\?\.setHidden\(player, hidden\)/);
  assert.match(conn, /this\.ctx\.busy\?\.input\(player,/);
  assert.match(conn, /this\.ctx\.busy\?\.moved\(player,/); // OT3-580
  assert.match(conn, /this\.ctx\.busy\?\.arrived\(player,/);
  const ps = readFileSync(new URL('../src/core/playerstate.ts', import.meta.url), 'utf8');
  assert.match(ps, /hp\.c < hpBefore\) \{? ?ctx\.onDamaged\?\.\(p\)/); // the combat-linger note shares the branch (braces)
  const srv = readFileSync(new URL('../src/server.ts', import.meta.url), 'utf8');
  assert.match(srv, /busy\.sweep\(\(id\) => roster\.get\(id\)\)/);
  // OT3-535 decision 4: busy is SOCIAL ONLY. The peers are never sent PlayerBusy (their AI
  // skipped a busy avatar as a fresh target), and the ceiling ships at 10 minutes.
  assert.doesNotMatch(srv, /sendEvent\('PlayerBusy'/);
  assert.equal(D.maxBusyMs, 10 * 60_000);
  assert.match(srv, /sendEvent\('PlayerBusyMarks'/);
  assert.match(srv, /pvpShielded: \(id\) => busy\.pvpShielded\(id\)/);
  assert.match(srv, /onAttack: \(p\) => busy\.acted\(p\)/);
  assert.match(srv, /busy: \(id\) => busy\.pvpShielded\(id\)/);
});

// ---------------------------------------------------------------- combat and duels honour it

import { Combat } from '../src/core/combat';
import { PvpConsent } from '../src/core/pvp-consent';
import type { Roster } from '../src/core/players';

function combatRig() {
  const r = rig();
  const sent = new Map<number, string[]>();
  const fp = (id: number) => ({ id, name: `P${id}`, accountKey: `p${id}`, inWorld: true, cellKey: '0,0',
    peer: { sendEvent: (name: string) => { (sent.get(id) ?? sent.set(id, []).get(id)!).push(name); } } } as unknown as Player);
  const ps = new Map([[1, fp(1)], [7, fp(7)]]);
  const combat = new Combat({
    roster: { get: (id: number) => ps.get(id) } as unknown as Roster, maxHitDamage: 1000, worldPeer: () => undefined,
    holderOf: () => undefined, epochOf: () => 1,
    allowPlayerHit: () => true, knowsSource: () => 'item' as const,
    pvpShielded: (id) => r.busy.pvpShielded(id),
    onAttack: (p) => r.busy.acted(p),
  });
  const hit = (from: number, to: number) => combat.handleEvent(ps.get(from)!, 'CombatHit', new Map<string, unknown>([
    ['target', new Map<string, unknown>([['playerId', to]])], ['damage', new Map<string, unknown>([['health', 10]])],
    ['strength', 1], ['sourceType', 'weapon'], ['successful', true]]) as never);
  const got = (id: number) => (sent.get(id) ?? []).filter((e) => e === 'CombatHit').length;
  return { r, ps, hit, got };
}

test('combat: a PvP hit on a busy player is refused; their own attack ends their shield and lands', () => {
  const c = combatRig();
  c.r.busy.loading(c.ps.get(7)!); // arriving
  c.hit(1, 7);
  assert.equal(c.got(7), 0, 'refused while arriving');
  c.hit(7, 1);
  assert.equal(c.got(1), 1, 'the arriving player attacks: it lands');
  c.hit(1, 7);
  assert.equal(c.got(7), 1, 'and they are fair game again');
});

test('duel: a busy player cannot be challenged', () => {
  const r = rig();
  const told: string[] = [];
  const a = { id: 1, name: 'Alice', cellKey: 'c', inWorld: true } as unknown as Player;
  const b = { id: 7, name: 'Ann', cellKey: 'c', inWorld: true } as unknown as Player;
  const pc = new PvpConsent({ findByName: (n) => [a, b].find((x) => x.name === n), byId: (id) => [a, b].find((x) => x.id === id),
    tell: (p, t) => void told.push(`${p.name}: ${t.text}`), now: () => 0, busy: (id) => r.busy.pvpShielded(id) });
  r.busy.set(b, true);
  pc.handleEvent(a, 'DuelRequest', new Map([['name', 'Ann']]) as never);
  assert.deepEqual(told, ['Alice: Ann is busy right now.']);
});

// ---------------------------------------------------------------- trade requests (OT3-278)

import { Trades, ASK_COOLDOWN_MS, ASK_PER_TARGET } from '../src/core/trade';

test('trade requests: per-sender cooldown, per-target cap, block, busy target and combat refuse; nothing reaches the target', () => {
  let now = 0;
  const flags = { blocked: false, combat: new Set<number>(), busy: new Set<number>() };
  const mk = (id: number) => ({ id, name: `N${id}`, charId: `c${id}`, accountKey: `a${id}`, cellKey: 'x', inWorld: true }) as unknown as Player;
  const ps = [1, 2, 3, 4, 5].map(mk);
  const sent: { to: number; event: string; why?: unknown }[] = [];
  const tr = new Trades({
    findByName: (n) => ps.find((p) => p.name === n), inventoryOf: () => [], setInventory: () => {}, ledger: () => {}, now: () => now,
    send: (p, event, body) => void sent.push({ to: p.id, event, why: body.why }),
    blocked: () => flags.blocked, inCombat: (id) => flags.combat.has(id), busy: (id) => flags.busy.has(id),
  });
  const ask = (from: number, to: number) => tr.handleEvent(ps[from - 1]!, 'TradeRequest', new Map([['name', `N${to}`]]) as never);
  const asks = (to: number) => sent.filter((e) => e.to === to && e.event === 'TradeAsk').length;
  ask(1, 2);
  assert.equal(asks(2), 1, 'control');
  ask(1, 2);
  assert.equal(asks(2), 1, 'a repeat inside the cooldown is refused');
  assert.equal(sent.at(-1)!.why, 'cooldown');
  now += ASK_COOLDOWN_MS;
  ask(1, 2);
  assert.equal(asks(2), 2, 'after the cooldown it goes');
  for (let i = 3; i <= 2 + ASK_PER_TARGET; i++) ask(i, 2);
  assert.equal(asks(2), 2 + ASK_PER_TARGET - 1, 'at most ASK_PER_TARGET live asks per target');
  const before = asks(3);
  flags.blocked = true; ask(1, 3); flags.blocked = false;
  flags.combat.add(1); ask(1, 3); flags.combat.clear();
  flags.combat.add(3); ask(1, 3); flags.combat.clear();
  flags.busy.add(3); ask(1, 3); flags.busy.clear();
  assert.equal(asks(3), before, 'block, either side fighting, a busy target: refused');
  ask(1, 3);
  assert.equal(asks(3), before + 1, 'control');
});

test('OT3-278 wiring: a downed player\'s take/loot/container ops are refused, a drop or barter close only counted', () => {
  const conn = readFileSync(new URL('../src/net/connection.ts', import.meta.url), 'utf8');
  const set = /const DOWNED_ITEM_EVENTS = new Set\(\[([^\]]*)\]\)/.exec(conn)?.[1] ?? '';
  for (const n of ['ObjectTakeRequest', 'ContainerOpen', 'ContainerOpRequest']) assert.ok(set.includes(`'${n}'`), n);
  assert.match(conn, /this\.ctx\.downed\?\.isDowned\(this\.player\.id\) && DOWNED_ITEM_EVENTS\.has\(name\)/);
  assert.match(conn, /name !== 'ObjectSpawnRequest' && name !== 'BarterDone'/);
  assert.ok(conn.indexOf('DOWNED_ITEM_EVENTS.has(name)') < conn.indexOf('this.ctx.world.handleEvent(this.player, name, value)'), 'before the world handles it');
});

// OT3-322 (review 2026-11-13): a load claim right after one's own attack is no shield.
test('an attacker cannot shield themselves with a loading claim after each swing', () => {
  const r = rig();
  r.busy.acted(r.p); // swung at someone
  r.busy.handleEvent(r.p, 'UiBusy', ui(true, 'loading'));
  assert.equal(r.busy.pvpShielded(7), false, 'shielded right after attacking');
  r.busy.arrived(r.p, true);
  assert.equal(r.busy.isArriving(7), false, 'an arrival grace without an accepted load');
  r.advance(D.recentCombatMs);
  r.busy.handleEvent(r.p, 'UiBusy', ui(true, 'loading'));
  assert.equal(r.busy.isArriving(7), true, 'out of combat a load protects again');
});
