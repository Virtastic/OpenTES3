// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2039: no player is ever told who acted at the desk. The owner signs in with an e-mail address; every command of the
// table and every button is pressed through the front door, and every byte the players receive is searched for that address.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_COMMANDS } from '../src/core/admin';
import { ACTION_ROLE } from '../src/net/admin/routes';
import { desk, OWNER, lines } from './desk';
import type { TestClient } from './helpers';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The commands that act on somebody or tell somebody something, with arguments that work. Each target is a player of its own. */
const RUN: Record<string, string[][]> = {
  help: [[]], list: [[]], reports: [[]], phases: [[]], motd: [['Welcome all'], []], schedule: [['1d', 'later'], ['list'], ['cancel', '1']],
  triage: [['1', 'claim'], ['1', 'close']], chatlog: [['P1']], records: [['P1']], logins: [['P1']], inventory: [['P1']],
  quest: [['P1'], ['set', 'P1', 'a1_1_findspymaster', '10', 'live'], ['set', 'P2', 'a1_1_findspymaster', '10'], ['clear', 'P3', 'a1_1_findspymaster']],
  facts: [['P1'], ['P1', 'clearall', '--', 'why']], mentor: [['P1', 'revoke'], ['P1', 'restore']], flags: [['P1'], ['P1', 'clear']],
  quarantine: [['list'], ['lift', 'P1']], mute: [['P1', '5'], ['P1', 'perm']], unmute: [['P1']], pvpoff: [['P1']], kick: [['P4']],
  unstick: [['P5', 'wall']], downed: [[], ['revive', 'P1'], ['unprotect', 'P1']], respawn: [['P1']], refstate: [['-2,-9', 'c:1:Morrowind.esm'], ['-2,-9', 'c:1:Morrowind.esm', 'clear', '--', 'why']],
  forks: [[], ['end', 'abc', '--', 'why']], rename: [['P6', 'Other Name', '--', 'why']], handle: [['P7', 'NewHandle', '--', 'why'], ['P8', '@reset', '--', 'why']],
  restoreitem: [['P1', 'iron_dagger', '1', 'live', 'lost'], ['P9', 'iron_dagger', '1', 'lost']], takeitem: [['P9', 'iron_dagger', '1', 'twice']],
  deathcount: [['P9', 'mudcrab', '0', 'not theirs']],
  tp: [['P1']], tpto: [['P1']], send: [['P1', '@respawn'], ['P1', 'P15']], give: [['P1', 'gold_001', '5', 'lost']], restore: [['P10', '1', 'why']],
  ban: [['P11', '1h', 'spam'], ['P12', 'spam']], unban: [['P11']], ipban: [['10.9.9.9', 'spam']], live: [[], ['maxPlayers', '99'], ['rules.downed', 'off'], ['rules.downed', 'on']],
  layer: [[]], setrank: [['P1', '0']], console: [['P1', 'print(1)']], restart: [['30', '--', 'update'], ['status'], ['cancel']],
};
const BUTTONS: Record<string, [string, string]> = { mute: ['p2', ''], unmute: ['p2', ''], kick: ['p13', ''], ban: ['p14', 'spam'], unban: ['p14', ''], broadcast: ['', 'Hello all'],
  resetCell: ['-2,-9', ''], respawnHere: ['p1', ''] };
const NOT_A_BUTTON = ['handleChanged', 'layerHandoff', 'layerDrain']; // the gateway's own, no operator's name in them

test('finding 2039: nothing a player receives carries the name of whoever acts at the desk', async (t) => {
  assert.deepEqual(Object.keys(ADMIN_COMMANDS).filter((c) => !RUN[c]), [], 'a new command: add it here');
  assert.deepEqual(Object.keys(ACTION_ROLE).filter((k) => !BUTTONS[k] && !NOT_A_BUTTON.includes(k)), [], 'a new button: add it here');
  const d = await desk(t, { rules: { downed: true }, admin: { allowConsole: true } });
  const all: { name: string; c: TestClient }[] = [];
  const got: string[] = [];
  const join = async (n: string) => {
    const c = await d.join(n); all.push({ name: n, c });
    (c as unknown as { ws: { on(e: 'message', f: (b: Buffer) => void): void } }).ws.on('message', (b) => { got.push(`${n}: ${b.toString('latin1')}`); });
    return c;
  };
  for (let i = 1; i <= 15; i++) await join(`P${i}`);
  const p1 = all[0]!.c;
  p1.sendEvent('PartyInvite', { name: 'P2' });
  let down = false;
  for (const [cmd, runs] of Object.entries(RUN)) for (const args of runs) {
    if (cmd === 'downed' && args[0] === 'revive') { p1.sendEvent('PlayerDeath', {}); await wait(200); }
    const r = await d.cmd(cmd, ...args);
    if (cmd === 'downed' && args[0] === 'revive') down = r.body.ok === true;
    if (process.env.DESK_SHOW) console.log(`DESK /${cmd} ${args.join(' ')} -> ${r.body.ok} ${String(r.body.message).split('\n')[0]!.slice(0, 150)}`);
    assert.equal(r.status, 200, `/${cmd} ${args.join(' ')}: ${JSON.stringify(r.body)}`);
    assert.doesNotMatch(String(r.body.message), /internal error|^usage/, `/${cmd} ${args.join(' ')}`);
  }
  assert.ok(down, 'the down and the standing up were real');
  await d.cmd('live', 'maxPlayers', '300');
  for (const [kind, [target, detail]] of Object.entries(BUTTONS)) {
    const r = await d.press('/world/action', { kind, target, ...(detail ? { detail } : {}) });
    assert.equal(r.body.ok, true, `${kind}: ${JSON.stringify(r.body)}`);
  }
  await wait(300);
  srcHas(lines(all[14]!.c), 'Hello all'); // P15: nobody's target
  assert.equal((await d.press('/maintenance', { on: true, message: '' })).status, 200);
  await wait(500);
  assert.ok(all.every((x) => x.c.isClosed), 'maintenance sent everybody away');
  assert.ok(got.length > 100, `${got.length} frames read`);
  const leaks = got.filter((g) => /owner@|example\.com/i.test(g)).map((g) => g.replace(/[^\x20-\x7e]+/g, ' ').slice(0, 200));
  assert.deepEqual(leaks.slice(0, 5), [], `${leaks.length} of ${got.length} frames name the operator`);
  const audit = (await d.press('/world/audit?limit=300')).body.rows as { actorName: string }[];
  assert.ok(audit.length > 40 && audit.every((x) => x.actorName === OWNER.name), 'the audit still says who');
});

test('finding 2039: an account that signs in with an e-mail address is never shown by it to the others', async (t) => {
  const d = await desk(t);
  const got: string[] = [];
  const c = await d.join('Watcher');
  (c as unknown as { ws: { on(e: 'message', f: (b: Buffer) => void): void } }).ws.on('message', (b) => { got.push(b.toString('latin1')); });
  const s = await d.join('somebody@example.net');
  s.sendEvent('ChatSay', { text: 'hello there', channel: 'global' });
  await wait(400);
  assert.ok(got.some((g) => /Outlander-[0-9a-f]{6}/.test(g)), 'they are seen under a made-up name');
  assert.deepEqual(got.filter((g) => /somebody|example\.net/.test(g)).map((g) => g.replace(/[^\x20-\x7e]+/g, ' ').slice(0, 200)), []);
  const shown = /Outlander-[0-9a-f]{6}/.exec(got.join(' '))![0];
  c.sendEvent('FriendRequest', { name: shown });
  await s.waitUntil(() => s.inbox.events.some((e) => /Friend/.test(e.name) && JSON.stringify(e.value).includes('Watcher')), 'the friend request reaches them by the name that is shown');
  const r = await d.press('/world/action', { kind: 'kick', target: 'somebody@example.net' });
  assert.equal(r.body.ok, true, 'and the desk still finds them');
});
function srcHas(got: string[], what: string): void { assert.ok(got.some((g) => g.includes(what)), `${what} reached the player`); }
