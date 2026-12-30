// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1906: nothing hurts a character whose player still looks at a loading screen, and nobody can make a
// trick of it. [rules] arrivalShield, off unless the operator turns it on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ArrivalShield, DOOR_MAX_MS, LOGIN_MAX_MS, HOLD_MS, REST_MS } from '../src/core/arrivalshield';
import { BusyFlags } from '../src/core/busy';
import { Protection } from '../src/core/protection';
import type { Player } from '../src/core/players';
import { loadConfig } from '../src/config';
import { TestClient, tmpDataDir } from './helpers';
import { startServer } from '../src/server';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

function rig(over: { fighting?: Set<number>; down?: Set<number> } = {}) {
  let now = 1_000_000, seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const setTimer = (fn: () => void, ms: number) => { timers.set(++seq, { at: now + ms, fn }); return seq; };
  const clearTimer = (t: unknown) => { timers.delete(t as number); };
  const sent: { id: number; ms: number; at: number }[] = [];
  const protection = new Protection({ now: () => now, setTimer, clearTimer });
  const arrival = new ArrivalShield({
    now: () => now, setTimer, clearTimer, protection,
    fighting: (p) => over.fighting?.has(p.id) === true, down: (id) => over.down?.has(id) === true,
    toPeers: (body) => sent.push({ ...body, at: now }), changed: () => {},
  });
  const busy = new BusyFlags({ now: () => now, notify: () => {}, arrival });
  const player = (id: number, more: object = {}) => ({ id, name: `P${id}`, charId: `c${id}`, inWorld: true, ...more }) as unknown as Player;
  const advance = (ms: number) => {
    const until = now + ms;
    for (;;) {
      const next = [...timers].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      timers.delete(next[0]); now = next[1].at; next[1].fn();
    }
    now = until;
  };
  const says = (p: Player, on: boolean) => busy.handleEvent(p, 'UiBusy', new Map<string, never>([['busy', on as never], ['kind', 'loading' as never]]) as never);
  return { busy, protection, player, advance, sent, timers, door: (p: Player) => says(p, true), picture: (p: Player) => says(p, false), safe: (p: Player) => protection.is(p.id) };
}

test('1906: a login is safe until the page says the picture is there', () => {
  const r = rig(), p = r.player(1);
  r.busy.joined(p);
  r.advance(7_500);
  assert.equal(r.safe(p), true);
  const gaps = r.sent.slice(1).map((s, i) => s.at - r.sent[i]!.at);
  assert.ok(gaps.length > 1 && gaps.every((g) => g < HOLD_MS), `the peer hears of it again in time (its body of them may come late): ${gaps.join(', ')} ms`);
  r.picture(p);
  assert.equal(r.safe(p), false);
  assert.equal(r.sent.at(-1)!.ms, 0, 'and the peer hears the end');
  assert.equal(r.timers.size, 0);
});

test('1906: a page that never says it is ready: a minute at a login, 20 s at a door', () => {
  const r = rig(), p = r.player(1), q = r.player(2);
  r.busy.joined(p);
  r.advance(LOGIN_MAX_MS - 1); assert.equal(r.safe(p), true);
  r.advance(1); assert.equal(r.safe(p), false);
  r.door(q); r.advance(3_000); r.busy.arrived(q, true);
  r.advance(DOOR_MAX_MS - 3_001); assert.equal(r.safe(q), true);
  r.advance(1); assert.equal(r.safe(q), false, 'counted from the door, not from the arrival');
});

test('1906: whoever does something is there: walking, a key, a blow, a word', () => {
  const acts: ((r: ReturnType<typeof rig>, p: Player) => void)[] = [
    (r, p) => r.busy.moved(p, 20), (r, p) => r.busy.input(p, true), (r, p) => r.busy.acted(p), (r, p) => r.busy.touch(p)];
  for (const act of acts) {
    const r = rig(), p = r.player(1);
    r.busy.joined(p); r.advance(1_000);
    act(r, p);
    assert.equal(r.safe(p), false, String(act));
  }
  const r = rig(), p = r.player(1);
  r.busy.joined(p); r.advance(1_000);
  r.busy.moved(p, 40_000); r.busy.input(p, false);
  assert.equal(r.safe(p), true, 'being put where one logged out is no step, and an idle frame no key');
});

test('1906: the steps into the door do not end it, the new room\'s place neither', () => {
  const r = rig(), p = r.player(1);
  r.door(p); r.advance(100); r.busy.moved(p, 30);
  assert.equal(r.safe(p), true);
  r.advance(4_000); r.busy.arrived(p, true); r.busy.moved(p, 300);
  assert.equal(r.safe(p), true);
  r.busy.moved(p, 30);
  assert.equal(r.safe(p), false);
});

test('1906 no trick: not in a fight, not down, not on top of another protection, not in the opening', () => {
  const on = new Set([1]);
  for (const over of [{ fighting: on }, { down: on }]) {
    const r = rig(over), p = r.player(1);
    r.busy.joined(p); r.door(p);
    assert.equal(r.safe(p), false, JSON.stringify(Object.keys(over)));
  }
  const r = rig(), p = r.player(1);
  r.busy.damaged(p); r.door(p);
  assert.equal(r.safe(p), false, 'struck a moment ago');
  r.protection.protect(2, 3_000); r.busy.joined(r.player(2)); r.advance(3_001);
  assert.equal(r.protection.is(2), false, 'the revive\'s own window, not a longer one');
  r.busy.joined(r.player(3, { inChargen: true }));
  assert.equal(r.protection.is(3), false);
});

test('1906 no trick: a page reloaded in a lost fight', () => {
  const fighting = new Set([1]), r = rig({ fighting }), p = r.player(1);
  r.busy.joined(p); r.busy.forget(p); // left in the fight
  fighting.clear();
  const again = r.player(9, { charId: 'c1' });
  r.advance(60_000); r.busy.joined(again);
  assert.equal(r.safe(again), false);
  r.busy.forget(again); r.advance(600_000);
  const later = r.player(10, { charId: 'c1' });
  r.busy.joined(later);
  assert.equal(r.safe(later), true, 'ten minutes later it is an ordinary login');
});

test('1906 no trick: reloading again and again, and a door said but never gone through', () => {
  const r = rig(), p = r.player(1);
  r.busy.joined(p); r.advance(5_000); r.busy.forget(p);
  assert.equal(r.protection.is(1), false);
  const again = r.player(2, { charId: 'c1' });
  r.advance(2_000); r.busy.joined(again);
  assert.equal(r.safe(again), false, 'one login in two minutes');
  const d = r.player(3);
  r.door(d); r.advance(2_000); r.busy.moved(d, 30);
  assert.equal(r.safe(d), false);
  r.advance(1_000); r.door(d);
  assert.equal(r.safe(d), false, 'a door that led nowhere costs the next ones');
});

test('1906 no trick: from door to door', () => {
  const r = rig(), p = r.player(1);
  r.door(p); r.busy.arrived(p, true); r.picture(p);
  r.advance(REST_MS - 1); r.door(p);
  assert.equal(r.safe(p), false);
  r.advance(1); r.door(p);
  assert.equal(r.safe(p), true);
  r.advance(1_000); r.door(p); r.advance(DOOR_MAX_MS - 1_000);
  assert.equal(r.safe(p), false, 'saying it twice makes it no longer');
});

test('1906: off unless the operator turns it on', () => {
  assert.equal(loadConfig(tmpDataDir()).rules.arrivalShield, false);
});

const ROOT = join(import.meta.dirname, '..', '..');
test('1906: the page says when its screen is gone, and the game passes it on', { skip: !existsSync(join(ROOT, 'play', 'index.html')) && 'not in the server image' }, () => {
  assert.match(readFileSync(join(ROOT, 'play', 'index.html'), 'utf8'), /done=true;\s*hush\(\);\s*try \{ if \(window\.omw && window\.omw\.send\) window\.omw\.send\('picture'\)/);
  assert.match(readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'player.lua'), 'utf8'),
    /if cmd == 'picture' and mp\.status\(\)\.state == 'Joined' then\s*mp\.sendEvent\('UiBusy', \{ busy = false, kind = 'loading' \}\)/);
});

for (const on of [true, false]) test(`1906: over the wire, ${on ? 'on: the peer hears of the login, and of its end by the picture' : 'off: the peer hears nothing'}`, async (t) => {
  const PASS = 'peer-secret-arrival';
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(t), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 }, ...(on ? { rules: { arrivalShield: true } } : {}) } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const id = (await c.joinAsNew('Comer')).welcome['playerId'] as number;
  c.playerId = id;
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === id);
  const told = (over: boolean) => peer.waitEvent('AvatarProtect', (v) => (v as { id: number }).id === id && ((v as { ms: number }).ms === 0) === over);
  if (on) await told(false);
  c.sendEvent('UiBusy', { busy: false, kind: 'loading' });
  if (on) { await told(true); return; }
  c.sendEvent('ChatSend', { text: 'here' });
  await c.waitEvent('ChatMessage');
  assert.ok(!peer.inbox.events.some((e) => e.name === 'AvatarProtect'));
});
