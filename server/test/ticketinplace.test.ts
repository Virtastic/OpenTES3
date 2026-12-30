// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Findings 1258, 1259, the page's half: a ticket that ran out before the first join is replaced for the running
// game, without a reload; and a player in line reads the server's words. The page's own code is cut out and run.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PAGE = join(import.meta.dirname, '..', '..', 'play', 'index.html');
const opts = existsSync(PAGE) ? {} : { skip: 'play/index.html is not part of the server image' };
const cut = (a: string, b: string) => {
  const src = readFileSync(PAGE, 'utf8'), from = src.indexOf(a), to = src.indexOf(b, from);
  assert.ok(from > 0 && to > from, a); return src.slice(from, to + b.length);
};

async function ask(want: string, answers: { status: number; ticket?: string }[]) {
  const said: string[] = [];
  const rebooted: string[] = [], asked: string[] = [], ticks: (() => void)[] = [], store = new Map<string, string>();
  const window: Record<string, unknown> = { omw: { state: { needFreshTicket: want } }, __omwLockerToken: 'LOCK', __omwLoading: { show: (t: string) => said.push(t) } };
  vm.runInNewContext(cut('(function watchTicketRescue(){', '})();'), {
    window, URL, JSON, Date, String, Promise, Math, AbortSignal, mpLog() {}, fatalOverlay: (t: string, _d: string, _r: boolean, o: { actionHref?: string }) => said.push(t + (o.actionHref ?? '')),
    sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
    setInterval: (f: () => void) => void ticks.push(f), setTimeout: (f: () => void) => setImmediate(f),
    fetch: async (u: string, o: { headers: { authorization: string } }) => {
      asked.push(`${u} ${o.headers.authorization}`); const a = answers.shift() ?? { status: 500 };
      return { ok: a.status === 200, status: a.status, json: async () => ({ ticket: a.ticket }) };
    },
    rebootIntoWorld: (u: string) => { rebooted.push(u); return Promise.resolve(); },
  });
  ticks[0]!(); ticks[0]!();
  for (let i = 0; i < 120; i++) await new Promise((r) => setImmediate(r));
  return { rebooted, asked, said, rescuing: window['__omwRescuing'], ticket: window['__omwLoginTicket'], spare: (window['__omwSpareTicket'] as { ticket: string } | undefined)?.ticket };
}

test('1259: before the first join the running game gets a new ticket and the page stays', opts, async () => {
  const W = '1|wss://play.example/w/vvardenfell|credential refused: login ticket expired or already used';
  const r = await ask(W + '|here', [{ status: 503 }, { status: 200, ticket: 'NEW' }]);
  assert.deepEqual(r.rebooted, []); assert.equal(r.ticket, 'NEW');
  assert.deepEqual(r.asked, Array(2).fill('https://play.example/auth/ticket Bearer LOCK'));
  const out = await ask(W + '|here', [{ status: 401 }]);
  assert.deepEqual([out.ticket, out.asked.length, out.rebooted.length], [undefined, 1, 0], 'a sign-in that ran out is not tried again');
  assert.equal((await ask(W, [{ status: 200, ticket: 'N' }])).rebooted.length, 1, 'after a join it is still a new page');
});

test('1258: a player in line reads the words of the server, not "The server is restarting"', opts, () => {
  const shown: string[] = [], state: Record<string, string> = { serverRestarting: '1', worldQueue: 'You are number 4 in line.' };
  let up = true;
  const ctx = vm.createContext({ window: { omw: { state }, __omwLoading: { show: (a: string, b: string) => { up = true; shown.push(`${a}: ${b}`); }, up: () => up, hide: () => { up = false; } } },
    uiHold() {}, setStatus: (s: string) => shown.push(s), everJoinedOnce: false, m: { state: 'Reconnecting' }, String });
  vm.runInContext(cut('/*DOWNWORDS*/', '/*END DOWNWORDS*/') + cut("  var lineShown = '';", 'words); }'), ctx); vm.runInContext('var netHold = false;', ctx);
  const poll = cut("    var mpSt = (m.state || '');", "state.worldQueue = ''; } catch (e) {} }\n      }\n    }");
  const tick = (s: string) => { (ctx as { m: { state: string } }).m.state = s; vm.runInContext(poll, ctx); };
  tick('Reconnecting'); tick('Connecting');
  state['worldQueue'] = 'You are number 3 in line.'; tick('Reconnecting');
  up = false; tick('Reconnecting'); // the boot screen's own timer took it down
  assert.deepEqual(shown, [4, 3, 3].map((n) => `Waiting for a place in the world: You are number ${n} in line.`));
  tick('Joined'); assert.equal(up, false); assert.equal(state['worldQueue'], '');
  state['serverRestarting'] = '1'; tick('Reconnecting');
  assert.match(shown.at(-1)!, /server is restarting/, 'a restart still says so');
});

test('2831: what keeps a player out has its own words, renewed while they wait; only a restart is called one', opts, () => {
  const shown: string[] = [], state: Record<string, string> = {};
  const ctx = vm.createContext({ window: { omw: { state }, __omwLoading: { show: (a: string, b: string) => shown.push(`${a}: ${b}`), up: () => true, hide: () => shown.push('gone') } },
    uiHold() {}, setStatus: (s: string) => shown.push(s), everJoinedOnce: true, m: { state: 'Joined' }, String });
  vm.runInContext(cut('/*DOWNWORDS*/', '/*END DOWNWORDS*/') + cut("  var lineShown = '';", 'words); }') + '\nvar netHold = false;', ctx);
  const poll = cut("    var mpSt = (m.state || '');", "state.worldQueue = ''; } catch (e) {} }\n      }\n    }");
  const tick = (s: string) => { (ctx as { m: { state: string } }).m.state = s; vm.runInContext(poll, ctx); };
  // net.lua's mirrors: a passing refusal sets serverRestarting, and serverRecovering where the server says so.
  const told = (lastError: string, recovering = '') => Object.assign(state, { lastError, serverRestarting: '1', serverRecovering: recovering });
  told('SHUTDOWN server shutting down'); tick('Reconnecting'); tick('Connecting');
  told('SHUTDOWN maintenance: Back at nine, New York time', '1'); tick('Reconnecting'); tick('Connecting'); tick('Reconnecting');
  told('SHUTDOWN maintenance', '1'); tick('Reconnecting');
  told('IP_CAP too many connections from your address'); tick('Reconnecting');
  tick('Joined');
  assert.deepEqual(shown, ['The server is restarting: Putting you back in…',
    'Closed for maintenance: Back at nine, New York time. You will be let in automatically when the server opens again.',
    'Closed for maintenance: You will be let in automatically when the server opens again.',
    'Too many games at once: Too many games are open from your internet address. Close one of them, and this one goes on by itself.', 'gone']);
  shown.length = 0;
  told('BACKLOG outbound buffer overflow (client is not reading)'); tick('Reconnecting'); assert.match(shown.at(-1)!, /^Reconnecting: /); tick('Joined');
  told('SHUTDOWN the world is recovering', '1'); tick('Reconnecting'); assert.match(shown.at(-1)!, /^The world is recovering: /);
  told('SHUTDOWN maintenance: later', '1'); tick('Reconnecting'); assert.match(shown.at(-1)!, /^Closed for maintenance: later\. /);
});

test('1718: back after ten minutes: only a refusal is a refusal, and nobody is told they change world', opts, async () => {
  const W = '1|wss://play.example/w/vvardenfell|resume refused, no ticket in hand';
  const late = await ask(W, [{ status: 502 }, { status: 429 }, { status: 503 }, { status: 502 }, { status: 200, ticket: 'NEW' }]);
  assert.deepEqual([late.rebooted.length, late.spare, late.rescuing], [1, 'NEW', true], 'asked until it answered; the new page uses that ticket');
  assert.deepEqual(late.said, []);
  const over = await ask(W, [{ status: 401 }]);
  assert.deepEqual([over.rebooted.length, over.asked.length, over.rescuing], [0, 1, false]);
  assert.deepEqual(over.said, ['Your session has ended/play#mperror=not_signed_in']);
  const silent = await ask(W, []);
  assert.equal(silent.rebooted.length, 0); assert.ok(silent.asked.length <= 20); assert.deepEqual(silent.said, ['The server did not answer']);
  assert.match(cut('async function rebootIntoWorld(', "'Getting you a seat…');"), /if \(!window\.__omwRescuing\) window\.__omwLoading\.show\('Changing world'/);
});

test('1718: while the page still asks, the game\'s own 10 s limit neither ends the session nor gives the controls back', opts, () => {
  const watch = cut("                 if (s === 'Failed' && window.__omwRescuing) return;", "handled = true;");
  const win: Record<string, unknown> = { __omwRescuing: true };
  const ends = () => new Function('s', 'window', `var handled = false; (function(){ ${watch} } })(); return handled;`)('Failed', win) as boolean;
  assert.equal(ends(), false); win['__omwRescuing'] = false; assert.equal(ends(), true);
  const held: boolean[] = [], ctx = vm.createContext({ window: { omw: { state: {} }, __omwRescuing: true, __omwLoading: { show() {}, up: () => true, hide: () => held.push(false) } }, uiHold: (h: boolean) => held.push(h), setStatus() {}, everJoinedOnce: true, netHold: true, m: { state: 'Failed' }, lineShown: '', String });
  vm.runInContext(cut("    var mpSt = (m.state || '');", "state.worldQueue = ''; } catch (e) {} }\n      }\n    }"), ctx);
  assert.deepEqual(held, []);
});

test('1830: while the connection is away its screen takes the clicks, not a button of a window behind it', opts, () => {
  const cls = new Set<string>();
  const ctx = vm.createContext({ window: { omw: { state: { serverRestarting: '1' } }, __omwLoading: { show() {}, up: () => true, hide() {} } }, uiHold() {}, setStatus() {}, everJoinedOnce: true, netHold: false, m: { state: 'Reconnecting' }, lineShown: '', String,
    document: { getElementById: (id: string) => ({ classList: { toggle: (c: string, on: boolean) => { assert.equal(id, 'loading'); if (on) cls.add(c); else cls.delete(c); } } }) } });
  const poll = cut("    var mpSt = (m.state || '');", "state.worldQueue = ''; } catch (e) {} }\n      }\n    }");
  vm.runInContext('function showDown() {}', ctx);
  vm.runInContext(poll, ctx); assert.deepEqual([...cls], ['held']);
  (ctx as { m: { state: string } }).m.state = 'Joined'; vm.runInContext(poll, ctx); assert.deepEqual([...cls], [], 'and lets go when the player is back');
  const css = readFileSync(PAGE, 'utf8'), at = (t: string) => { const i = css.indexOf(t); assert.ok(i > 0, t); return i; };
  assert.ok(at(' #loading{pointer-events:none}') < at(' #loading.held{pointer-events:auto}') && at(' #loading.held{pointer-events:auto}') < at(' #loading.hide{opacity:0;pointer-events:none}'));
});
