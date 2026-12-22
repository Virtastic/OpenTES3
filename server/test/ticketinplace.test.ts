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
  const rebooted: string[] = [], asked: string[] = [], ticks: (() => void)[] = [], store = new Map<string, string>();
  const window: Record<string, unknown> = { omw: { state: { needFreshTicket: want } }, __omwLockerToken: 'LOCK' };
  vm.runInNewContext(cut('(function watchTicketRescue(){', '})();'), {
    window, URL, JSON, Date, String, Promise, AbortSignal, mpLog() {},
    sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
    setInterval: (f: () => void) => void ticks.push(f), setTimeout: (f: () => void) => setImmediate(f),
    fetch: async (u: string, o: { headers: { authorization: string } }) => {
      asked.push(`${u} ${o.headers.authorization}`); const a = answers.shift() ?? { status: 500 };
      return { ok: a.status === 200, status: a.status, json: async () => ({ ticket: a.ticket }) };
    },
    rebootIntoWorld: (u: string) => { rebooted.push(u); return Promise.resolve(); },
  });
  ticks[0]!(); ticks[0]!();
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  return { rebooted, asked, ticket: window['__omwLoginTicket'] };
}

test('1259: before the first join the running game gets a new ticket and the page stays', opts, async () => {
  const W = '1|wss://play.example/w/vvardenfell|credential refused: login ticket expired or already used';
  const r = await ask(W + '|here', [{ status: 503 }, { status: 200, ticket: 'NEW' }]);
  assert.deepEqual(r.rebooted, []); assert.equal(r.ticket, 'NEW');
  assert.deepEqual(r.asked, Array(2).fill('https://play.example/auth/ticket Bearer LOCK'));
  const out = await ask(W + '|here', [{ status: 401 }]);
  assert.deepEqual([out.ticket, out.asked.length, out.rebooted.length], [undefined, 1, 0], 'a sign-in that ran out is not tried again');
  assert.equal((await ask(W, [])).rebooted.length, 1, 'after a join it is still a new page');
});

test('1258: a player in line reads the words of the server, not "The server is restarting"', opts, () => {
  const shown: string[] = [], state: Record<string, string> = { serverRestarting: '1', worldQueue: 'You are number 4 in line.' };
  let up = true;
  const ctx = vm.createContext({ window: { omw: { state }, __omwLoading: { show: (a: string, b: string) => { up = true; shown.push(`${a}: ${b}`); }, up: () => up, hide: () => { up = false; } } },
    uiHold() {}, setStatus: (s: string) => shown.push(s), everJoinedOnce: false, m: { state: 'Reconnecting' }, String });
  vm.runInContext(cut("  var lineShown = '';", 'words); }'), ctx); vm.runInContext('var netHold = false;', ctx);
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
