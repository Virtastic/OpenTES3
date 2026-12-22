// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-450: inspect another player -- [social] inspect decides who may; the answer is only what is
// already visible on the body; a stranger cannot use it to learn who is online; rate limited.

import { unwire } from './helpers';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { Social, INSPECT_CAP, type InspectMode } from '../src/core/social';
import { SocialStore } from '../src/core/socialstore';
import type { Player, Roster } from '../src/core/players';

interface Sent { name: string; body: Record<string, unknown> }

function world(inspect?: InspectMode) {
  const store = new SocialStore(':memory:');
  const players = new Map<string, Player>();
  const sent = new Map<string, Sent[]>();
  let now = 1_700_000_000_000;
  const add = (acct: string, cellKey = '0,0'): Player => {
    const box: Sent[] = [];
    sent.set(acct, box);
    const p = {
      id: players.size + 1, name: acct.toUpperCase(), accountKey: acct, inWorld: true, cellKey,
      peer: { sendEvent: (n: string, b: Record<string, unknown>) => void box.push({ name: n, body: unwire(social, b) }) },
    } as unknown as Player;
    players.set(acct, p);
    return p;
  };
  const roster = {
    activeForAccount: (a: string) => players.get(a),
    inWorld: () => [...players.values()].filter((p) => p.inWorld),
    findByName: (n: string) => [...players.values()].find((p) => p.name === n),
  } as unknown as Roster;
  const social = new Social({
    store, roster,
    displayName: (a) => a,
    resolveName: (n) => (players.has(n) ? n : undefined),
    now: () => now,
    ...(inspect ? { inspect } : {}),
    inspectOf: (p) => ({ level: 7, race: 'Dark Elf', class: `class-of-${p.accountKey}`, equipped: ['iron_cuirass', 'common_shirt_01'] }),
  });
  const result = (acct: string) => (sent.get(acct) ?? []).filter((e) => e.name === 'InspectResult').at(-1)?.body;
  const tick = (ms: number) => { now += ms; };
  return { store, social, add, players, result, tick, stop: () => { social.stop(); store.close(); } };
}

function party(w: ReturnType<typeof world>, a: Player, b: Player): void {
  assert.equal(w.social.partyInvite(a, b.accountKey), 'ok');
  assert.equal(w.social.partyAccept(b, a.accountKey), 'ok');
}

test('inspect: the default (party) lets a party member look, with only what is on the body', () => {
  const w = world();
  const a = w.add('a'); const b = w.add('b'); w.add('c');
  assert.equal(w.social.inspect(a, 'b'), 'not_allowed', 'not in a party yet');
  party(w, a, b);
  assert.equal(w.social.inspect(a, 'b'), 'ok');
  const r = w.result('a')!;
  assert.deepEqual(Object.keys(r).sort(), ['acct', 'class', 'equipped', 'level', 'name', 'race'], 'no pack, sheet or journal');
  assert.equal(r.name, 'B');
  assert.equal(r.class, 'class-of-b');
  assert.deepEqual(r.equipped, ['iron_cuirass', 'common_shirt_01']);
  assert.equal(w.social.inspect(a, 'c'), 'not_allowed', 'a stranger is not party');
  assert.equal(w.social.inspect(a, 'a'), 'self');
  w.stop();
});

test('inspect: off refuses everyone; friends adds friends; all adds strangers in sight only', () => {
  const off = world('off');
  const a0 = off.add('a'); const b0 = off.add('b'); party(off, a0, b0);
  assert.equal(off.social.inspect(a0, 'b'), 'disabled');
  off.stop();

  const fr = world('friends');
  const a = fr.add('a'); fr.add('f'); fr.add('s');
  fr.store.addFriend('a', 'f', 0);
  assert.equal(fr.social.inspect(a, 'f'), 'ok');
  assert.equal(fr.social.inspect(a, 's'), 'not_allowed', 'a stranger in the same cell is still a stranger');
  fr.stop();

  const all = world('all');
  const x = all.add('x', '0,0'); all.add('near', '0,0'); all.add('far', '20,20');
  assert.equal(all.social.inspect(x, 'near'), 'ok');
  all.tick(2_000);
  assert.equal(all.social.inspect(x, 'far'), 'not_allowed', 'out of sight');
  all.stop();
});

test('inspect: a stranger cannot probe presence; blocks and private are refused', () => {
  const w = world('all');
  const a = w.add('a', '0,0'); const off = w.add('off', '0,0'); w.add('blk', '0,0'); w.add('priv', '0,0');
  (off as { inWorld: boolean }).inWorld = false;
  assert.equal(w.social.inspect(a, 'off'), 'not_allowed', 'offline answers like out of sight');
  assert.equal(w.social.inspect(a, 'nobody'), 'not_allowed');
  w.store.addBlock('blk', 'a', 0);
  assert.equal(w.social.inspect(a, 'blk'), 'no_such_player', 'a block is not announced');
  w.store.setPresenceMode('priv', 'private');
  assert.equal(w.social.inspect(a, 'priv'), 'not_allowed');
  // A party member who went offline is plainly offline (the party frame shows it anyway).
  const p = w.add('pm', '0,0'); party(w, a, p);
  (p as { inWorld: boolean }).inWorld = false;
  assert.equal(w.social.inspect(a, 'pm'), 'not_online');
  w.stop();
});

test('inspect: rate limited per inspector (1 s apart, a cap per minute); over the wire by name', () => {
  const w = world();
  const a = w.add('a'); const b = w.add('b'); party(w, a, b);
  assert.equal(w.social.inspect(a, 'b'), 'ok');
  assert.equal(w.social.inspect(a, 'b'), 'too_many_requests', 'too soon');
  for (let i = 1; i < INSPECT_CAP; i++) { w.tick(1_000); assert.equal(w.social.inspect(a, 'b'), 'ok'); }
  w.tick(1_000);
  assert.equal(w.social.inspect(a, 'b'), 'too_many_requests', 'the minute cap');
  w.tick(60_000);
  // The handler resolves a name (Players tab) and reports a refusal as SocialResult.
  assert.equal(w.social.handleEvent(a, 'InspectPlayer', new Map([['name', 'B']])), true);
  assert.equal(w.result('a')?.name, 'B');
  w.stop();
});

// The Social page's party card: your own row (PartyState lists you among the members) offers no
// inspect or summon, by identity when the row carries a playerId, by name before it does.
const indexUrl = new URL('../../play/index.html', import.meta.url);
const pageOpts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
test('page: your own party row offers neither inspect nor summon', pageOpts, () => {
  const html = readFileSync(indexUrl, 'utf8');
  const m = /\/\*PARTYSELF\*\/([\s\S]*?)\/\*END PARTYSELF\*\//.exec(html);
  assert.ok(m, 'helper block present');
  const isSelf = new Function(`${m[1]}; return partyRowIsSelf;`)() as (pm: unknown, id: string, name: string) => boolean;
  assert.equal(isSelf({ name: 'Ana', playerId: 7 }, '7', 'ana'), true);
  assert.equal(isSelf({ name: 'Ana', playerId: 8 }, '7', 'ana'), false, 'identity wins over a shared name');
  assert.equal(isSelf({ name: 'ANA' }, '7', 'ana'), true, 'offline / no playerId: by name');
  assert.equal(isSelf({ name: 'Bo' }, '', 'ana'), false);
  assert.equal(isSelf({ name: '' }, '', ''), false, 'no self name known: nobody is you');
  for (const op of ['InspectPlayer', 'SummonRequest']) {
    const line = html.split('\n').find((l) => l.includes(`cmd('social:${op}:'+pm.acct)`));
    assert.ok(line && /if \(!mine && pm\.online/.test(line), `${op} is gated on not your own row`);
  }
  srcMatch(html, /var mine = partyRowIsSelf\(pm, selfId, selfName\);/);
});
