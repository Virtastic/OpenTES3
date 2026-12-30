// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1084: the front page while the server is away or the browser is old. "Morrowind Online" led to
// the proxy's bare 502 page during a restart, and a browser without AbortSignal.timeout (Safari before
// 16, Chrome before 103, Firefox before 100) got an empty page: the script stopped before it showed the
// cards, so the page that says which browser is needed was never reached.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const file = new URL('../../play/launcher.html', import.meta.url);
const opts = existsSync(file) ? {} : { skip: 'play/ is not part of the server image' };
const html = (): string => readFileSync(file, 'utf8');
type Answer = { status: number; body?: unknown } | 'down' | 'silent';
type El = { hidden: boolean; textContent: string; innerHTML: string; click?: () => void; [k: string]: unknown };

/** The chooser's own script on a page that has every element, with the network and browser given. */
function chooser(answer: () => Answer, abortSignal: unknown, search = '', session: string | null = null) {
  const page = html();
  const ask = page.slice(page.indexOf('function ask('), page.indexOf('/*BACKTODOOR*/'));
  const logic = /<script id="chooser-logic">([\s\S]*?)<\/script>/.exec(page)![1]!;
  const from = page.indexOf('// THE CHOOSER\'S PAGE WIRING');
  const wiring = page.slice(from, page.indexOf('</script>', from));
  const els = new Map<string, El>();
  const el = (id: string): El => {
    if (!els.has(id)) {
      const e: El = { hidden: id === 'chooser' || id === 'sp-source', textContent: '', innerHTML: '', disabled: false, dataset: {}, style: {},
        classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, focus() {}, setAttribute() {}, removeAttribute() {}, appendChild() {} };
      e.addEventListener = (t: string, f: () => void) => { if (t === 'click') e.click = f; };
      els.set(id, e);
    }
    return els.get(id)!;
  };
  const went: string[] = [], boots: unknown[] = [];
  const store = { getItem: (k: string) => (k === 'opentes3-mp-session' ? session : null), setItem() {}, removeItem() {} };
  const location = { pathname: '/', search, hash: '', origin: 'https://x', set href(u: string) { went.push(u); } };
  const fetch = (u: string): Promise<unknown> => {
    if (!u.startsWith('/worlds')) return Promise.reject(new TypeError('Failed to fetch'));
    asked++;
    const a = answer();
    if (a === 'silent') return new Promise(() => {});
    if (a === 'down') return Promise.reject(new TypeError('Failed to fetch'));
    return Promise.resolve({ ok: a.status < 400, status: a.status, json: () => (a.body ? Promise.resolve(a.body) : Promise.reject(new SyntaxError('Unexpected end of JSON input'))) });
  };
  const win: Record<string, unknown> = { __omwChooserMode: true, addEventListener() {} };
  let threw: unknown;
  const timers: { f: () => void; ms: number }[] = [], on: Record<string, () => void> = {}, doc = { visibilityState: 'visible' };
  let asked = 0;
  try {
    new Function('window', 'document', 'location', 'history', 'fetch', 'sessionStorage', 'localStorage', 'AbortSignal', 'setInterval', 'bootSingle', 'addEventListener', `${ask}\n${logic}\n${wiring}`)(
      win, Object.assign(doc, { getElementById: el, addEventListener(t: string, f: () => void) { on[t] = f; }, querySelector: () => null, querySelectorAll: () => [], createElement: () => el('new' + els.size) }),
      location, { replaceState() {} }, fetch, store, store, abortSignal, (f: () => void, ms: number) => timers.push({ f, ms }), (_s: string, o: unknown) => { boots.push(o); return true; }, () => {});
  } catch (e) { threw = e; }
  return { el, went, threw, boots, doc, on, asked: () => asked, tick: () => { for (const t of timers) t.f(); }, every: () => timers.map((t) => t.ms) };
}
const settle = (ms = 20): Promise<void> => new Promise((r) => setTimeout(r, ms));
const signal = { timeout: () => undefined };
const up: Answer = { status: 200, body: { worlds: [{ up: true, playerCount: 0, maxPlayers: 30 }], singlePlayer: true } };

test('1084: a browser without AbortSignal.timeout still shows the cards', opts, async () => {
  for (const a of [undefined, {}]) {
    const p = chooser(() => up, a);
    await settle();
    assert.equal(p.threw, undefined);
    assert.equal(p.el('chooser').hidden, false);
  }
});

test('1084: Morrowind Online while the server is away stays on the page and says so; it goes on when the server is back', opts, async () => {
  let now: Answer = { status: 502 };
  const p = chooser(() => now, signal);
  await settle();
  p.el('card-online').click!();
  await settle();
  assert.deepEqual(p.went, [], 'not to the bare 502 page');
  assert.match(p.el('online-st').textContent, /reach the server right now\. Try again/);
  now = up;
  p.el('card-online').click!();
  await settle();
  assert.deepEqual(p.went, ['/play']);
});

test('1084: a server that is up is one click away', opts, async () => {
  const p = chooser(() => up, signal);
  await settle();
  p.el('card-online').click!();
  await settle();
  assert.deepEqual(p.went, ['/play']);
});

test('1084: /?play=online while the server is away shows the cards with the reason', opts, async () => {
  const p = chooser(() => 'down', signal, '?play=online');
  await settle();
  assert.deepEqual(p.went, []);
  assert.equal(p.el('chooser').hidden, false);
  assert.match(p.el('online-st').textContent, /reach the server/);
});

test('1084: with scripts blocked the front page says what it needs', opts, () => {
  assert.match(html(), /<noscript>[\s\S]*?JavaScript[\s\S]*?<\/noscript>/);
  assert.match(readFileSync(new URL('../web/play.html', import.meta.url), 'utf8'), /<noscript>[\s\S]*?JavaScript[\s\S]*?<\/noscript>/);
});

test('1084: Play while the server restarts names the reason, not the parser\'s words', opts, async () => {
  const page = html();
  const ASK = page.slice(page.indexOf('function ask('), page.indexOf('/*BACKTODOOR*/')); // the time limit (finding 1713)
  const boot = page.slice(page.indexOf('async function bootGame('), page.indexOf('// Exit from the game lands on'));
  const said = async (fetch: () => Promise<unknown>): Promise<string> => {
    const out: string[] = [];
    const bootGame = new Function('window', 'fetch', 'location', 'launcherError', 'signInEnded', 'CapacityError', `${ASK}; ${boot}; return bootGame;`)(
      {}, fetch, { protocol: 'https:', host: 'x' }, (_t: string, m: string) => out.push(m), () => {}, class extends Error {}) as (...a: unknown[]) => Promise<void>;
    await bootGame({ gwHttp: '', gwUrl: 'wss://x/ws', lockerToken: 'tok', account: 'a' }, '', { id: 'c-1', name: 'n' });
    return out.join('|');
  };
  const plain = 'The server did not answer. It may be restarting. Try again in a minute.';
  assert.equal(await said(async () => ({ ok: false, status: 502, json: async () => JSON.parse('') as unknown })), plain);
  assert.equal(await said(async () => { throw new TypeError('Failed to fetch'); }), plain);
  assert.equal(await said(async () => ({ ok: false, status: 400, json: async () => ({ error: 'This character is locked.' }) })), 'This character is locked.', 'the server\'s own reason stays');
});

test('1717: a signed-in player whose files the server did not vouch for in time is not told their account has no invite', opts, async () => {
  const p = chooser(() => up, signal, '', JSON.stringify({ account: 'a', lockerToken: 'tok' })); // every other request: no answer
  await settle();
  p.el('card-sp').click!();
  assert.equal(p.el('src-hosted').hidden, false); assert.equal(p.el('src-verify').hidden, true);
  p.el('src-hosted').click!();
  assert.equal((p.boots[0] as { lockerToken?: string }).lockerToken, 'tok', 'and the check behind the button decides');
});

// Finding 1949: the word on the Online card was asked for once. "Restarting, back in a moment" stayed until the player reloaded.
test('1949: a server that is away, restarting, full or closed is asked again by itself, and the card says when it is open', opts, async () => {
  const one = (w: object, more: object = {}): Answer => ({ status: 200, body: { worlds: [{ up: true, playerCount: 1, maxPlayers: 256, ...w }], ...more } });
  const cases: [string, Answer, RegExp][] = [
    ['restarting', one({ up: false }), /Restarting/], ['proxy 502', { status: 502 }, /reach the server/], ['no line', 'down', /reach the server/],
    ['maintenance', one({}, { maintenance: true }), /maintenance/], ['recovering', one({ recovering: true }), /Recovering/],
    ['full', one({ playerCount: 256 }), /Full right now\. You can wait in line\./]];
  for (const [what, bad, words] of cases) {
    let now = bad;
    const p = chooser(() => now, signal);
    await settle();
    assert.match(p.el('online-st').textContent, words, what);
    assert.ok(p.every().some((ms) => ms >= 10_000 && ms <= 30_000), `${what}: asked again within half a minute, not more often than every 10 s`);
    now = one({});
    p.tick(); await settle();
    assert.equal(p.el('online-st').textContent, 'Open · 1 playing', what);
    assert.match(String(p.el('online-st').className), /up/, what);
    const n = p.asked(); p.tick(); await settle();
    assert.equal(p.asked(), n, `${what}: and no longer once it is open`);
  }
});

test('1949: pages opened in the same second do not ask in the same second', opts, async () => {
  const beats = new Set<number>();
  for (let i = 0; i < 20; i++) { const p = chooser(() => 'down', signal); await settle(1); for (const ms of p.every()) beats.add(Math.floor(ms / 1000)); }
  assert.ok(beats.size >= 5, `the asks fall in ${beats.size} different seconds of ten`);
});

test('1949: a tab nobody looks at does not ask; coming back to it does, at once', opts, async () => {
  let now: Answer = { status: 502 };
  const p = chooser(() => now, signal);
  await settle();
  p.doc.visibilityState = 'hidden';
  const n = p.asked(); p.tick(); await settle();
  assert.equal(p.asked(), n);
  now = up; p.doc.visibilityState = 'visible'; p.on.visibilitychange?.(); await settle();
  assert.match(p.el('online-st').textContent, /^Open/);
});
