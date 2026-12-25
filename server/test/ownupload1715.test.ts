// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1715: PROVING OWNERSHIP BY UPLOAD, WHEN IT DOES NOT WORK. The game page's own upload wizard is run here
// against a server that refuses a file, breaks off, asks to wait or has forgotten the sign-in: what is the last thing
// the player reads, and does the next try work?
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const url = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(url) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(url) ? readFileSync(url, 'utf8') : '';
const NEED = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((name) => ({ name, size: 1 << 20, required: true }));

class El {
  textContent = ''; className = ''; innerHTML = ''; checked = false; disabled = false; value = ''; files: unknown[] = []; style: Record<string, string> = {};
  onclick: (() => unknown) | null = null; onchange: (() => unknown) | null = null; shown = false; private kids = new Map<string, El>();
  classList = { add: () => { this.shown = true; }, remove: () => { this.shown = false; } };
  querySelector(s: string): El { if (!this.kids.has(s)) this.kids.set(s, new El()); return this.kids.get(s)!; }
  static at: El | null = null;
  appendChild() {} click() {} focus() { El.at = this; }
}
type Reply = { status?: number; body?: unknown } | 'broken';

function wizard(reply: (what: string, name: string) => Reply, online = true) {
  const from = html.indexOf('         function needs(f){'), to = html.indexOf('         (async function(){\n           var files;', from);
  assert.ok(from > 0 && to > from, 'the wizard is found');
  const els = new Map<string, El>(), $ = (id: string) => { if (!els.has(id)) els.set(id, new El()); return els.get(id)!; };
  const sent: string[] = [], ended: string[] = [];
  const answer = (what: string, name: string) => {
    sent.push(`${what} ${name}`.trim());
    const a = reply(what, name); if (a === 'broken') throw new TypeError('Failed to fetch');
    const status = a.status ?? 200; return { ok: status < 400, status, json: async () => a.body ?? { ok: true, url: `https://up/${name}`, files: NEED } };
  };
  const api = async (path: string, o: { body?: string } = {}) => answer(path.replace('/locker/', ''), (JSON.parse(o.body ?? '{}') as { name?: string }).name ?? '');
  const fetch = async (u: string) => answer('PUT', u.replace('https://up/', ''));
  const left: string[] = [], win: Record<string, unknown> = { __omwMPEnabled: online };
  const run = new Function('location', 'document', 'api', 'fetch', 'window', 'hashFile', 'append', 'signedOut', 'MEDIA_EXT_RE', 'setTimeout',
    `${html.slice(from, to)}; return runWizard;`)({ replace: (u: string) => left.push(u) }, { getElementById: $, createElement: () => new El() }, api, fetch, win, async () => 'ab', () => {},
    (w: string) => ended.push(w), /\.mp3$/, (f: () => void) => setImmediate(f)) as (n: unknown, h: string[]) => Promise<unknown>;
  const out: { v?: unknown } = {};
  void run(NEED, []).then((v) => { out.v = v; });
  const settle = async () => { for (let i = 0; i < 60; i++) await new Promise((r) => setImmediate(r)); };
  return { sent, ended, out, left, win, $, note: () => $('lkwiz-note').textContent, button: () => $('lkwiz-pick'), open: () => $('lkwiz').shown,
    pick: async () => { sent.length = 0; $('lkwiz-dir').files = NEED.map((f) => ({ name: f.name, size: f.size, webkitRelativePath: `Data Files/${f.name}` })); $('lkwiz-dir').onchange!(); await settle(); } };
}
const DETAIL = 'Tribunal.esm: yours is the edition nobody knows; this server accepts the one it knows';

test('1715: a refused file: what is wrong with it is what stays on the screen', opts, async () => {
  for (const at of ['authorize-upload', 'uploaded']) {
    const w = wizard((what, name) => (what === at && name === 'Tribunal.esm' ? { body: { ok: false, reason: 'not-recognized', detail: DETAIL } } : {}));
    await w.pick();
    assert.ok(w.note().includes(DETAIL), `${at}: ${w.note()}`);
    assert.equal(w.button().disabled, false); assert.equal(w.button().textContent, 'Try again');
  }
});

test('1715: a line that breaks off is not called a file that is not genuine, and the next try sends only what is missing', opts, async () => {
  let up = false;
  const w = wizard((what, name) => (!up && what === 'PUT' && name === 'Bloodmoon.esm' ? 'broken' : {}));
  await w.pick();
  assert.match(w.note(), /broken off.*Bloodmoon\.esm.*internet connection/); assert.doesNotMatch(w.note(), /genuine/);
  up = true; await w.pick();
  assert.deepEqual(w.sent.filter((s) => s.startsWith('PUT')), ['PUT Bloodmoon.esm']);
  assert.ok(Array.isArray(w.out.v), 'and the game goes on');
});

test('1715: too many tries, and a sign-in that ran out, are said as such', opts, async () => {
  const slow = wizard((what) => (what === 'authorize-upload' ? { status: 429, body: { error: 'slow_down' } } : {}));
  await slow.pick(); assert.match(slow.note(), /Wait a minute/); assert.equal(slow.sent.filter((s) => s.startsWith('authorize-upload')).length, 1, 'and the rest is not tried as well');
  for (const at of ['attest', 'uploaded']) {
    const over = wizard((what) => (what === at ? { status: 401, body: { error: 'sign_in_first' } } : {}));
    await over.pick(); assert.deepEqual(over.ended, ['HTTP 401'], at); assert.equal(over.open(), false);
  }
});

test('1545: every file arrived, and the list asked for afterwards has no answer: the game goes on', opts, async () => {
  for (const list of ['broken', { status: 502 }, { status: 429, body: { error: 'slow_down' } }] as Reply[]) {
    const w = wizard((what) => (what === 'files' ? list : {}));
    await w.pick();
    assert.equal((w.out.v as unknown[] | undefined)?.length, NEED.length, 'not "No Morrowind files found"');
  }
});

test('1717: the check that finds no answer does not open the upload; one that finds a grant goes on', opts, async () => {
  const from = html.indexOf('         (async function(){\n           var files;'), end = "           'Something went wrong. Reload to try again.', e && e.message || e); });";
  const src = html.slice(from, html.indexOf(end, from) + end.length);
  assert.ok(from > 0 && src.length > end.length, 'the check is found');
  const run = async (files: { status: number; body: unknown } | 'down', needed: { status: number; body: unknown } | 'down') => {
    const out: string[] = [];
    const ask = async (p: string) => { const a = p.endsWith('files') ? files : needed; if (a === 'down') throw new Error('HTTP 503'); return { ok: a.status < 400, status: a.status, json: async () => a.body }; };
    const win: Record<string, unknown> = { __omwBootFrag: 'mphome=x&mp=x' };
    new Function('ask', 'api', 'lockerStop', 'signedOut', 'runWizard', 'needs', 'append', 'window', 'document', 'location', 'history', 'sessionStorage', 'fatalOverlay', 'TOKEN', src)(
      ask, ask, (t: string) => out.push(t), () => out.push('signed out'), async () => { out.push('UPLOAD'); return []; }, () => true, () => {}, win, { getElementById: () => null },
      { hash: '', pathname: '/index.html', search: '', reload: () => out.push('hosted') }, { replaceState() {} }, { getItem: () => null, setItem() {} }, (t: string) => out.push(t), 'tok');
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
    return out;
  };
  const list = { status: 200, body: { files: [] } }, need = (more: object) => ({ status: 200, body: { files: NEED, ...more } });
  assert.deepEqual(await run('down', need({ owned: false })), ['The server did not answer']);
  assert.deepEqual(await run({ status: 500, body: { error: 'internal' } }, need({ owned: false })), ['The server did not answer'], 'a refusal has no list either');
  assert.deepEqual(await run({ status: 401, body: { error: 'sign_in_first' } }, need({ owned: false })), ['signed out']);
  assert.deepEqual(await run(list, 'down'), ['Could not check your game files']);
  const old = { status: 200, body: { files: [{ name: 'Morrowind.esm' }] } }; // finding 1545: uploaded once, perhaps not proven
  assert.deepEqual(await run(old, 'down'), ['Could not check your game files']);
  assert.deepEqual(await run(old, { status: 401, body: {} }), ['signed out']);
  assert.deepEqual(await run(list, need({ owned: true, grant: 'invited' })), ['hosted']);
  assert.equal((await run(list, need({ owned: false })))[0], 'UPLOAD', 'an answer decides');
});

test('2058: a player without the files has a way back, before and after a try, and the keyboard is in the box', opts, async () => {
  assert.match(html, /<button class="wz-btn wz-alt" id="lkwiz-back" type="button">/);
  for (const [online, to] of [[true, '/join#characters'], [false, '/']] as const) {
    El.at = null;
    const w = wizard((what) => (what === 'PUT' ? 'broken' : {}), online);
    assert.equal(El.at, w.$('eula-own'), 'the first thing to answer has the keyboard');
    if (online) { await w.pick(); assert.match(w.note(), /broken off/); }
    w.$('lkwiz-back').onclick!();
    assert.deepEqual(w.left, [to]); assert.equal(w.win.__omwAllowLeave, true, 'and the page does not ask whether to leave');
  }
});

test('2059: the upload says what the server does: three files, checked, not kept', opts, () => {
  const box = html.slice(html.indexOf('<div id="lkhelp"'), html.indexOf('</div>', html.indexOf('id="lkwiz-note"')));
  const own = box.replace(/<p class="wz-eula-lead">[\s\S]*?<\/p>|<div class="wz-eula"[\s\S]*?<\/div>|<!--[\s\S]*?-->/g, ''); // the terms are the maintainer's
  const run = html.slice(html.indexOf('         async function runWizard('), html.indexOf('         (async function(){\n           var files;'));
  for (const wrong of [/private locker/, /lives in your account/, /what we store/, /music, videos and voices/]) { assert.doesNotMatch(own, wrong); assert.doesNotMatch(run, wrong); }
  assert.match(own, /checks them and does not keep them/);
  assert.doesNotMatch(run, /'(?:hashing…|authorizing…|verifying…|over quota)'/, 'the words beside a file are plain');
});

test('2059: Firefox hands over the whole folder; only the files in the list are read and sent', opts, async () => {
  const w = wizard(() => ({})), more = ['Music/Explore/a.mp3', 'Video/b.mp3', 'Sound/Vo/c.mp3', 'Other.esm'];
  w.$('lkwiz-dir').files = [...NEED.map((f) => f.name), ...more].map((n) => ({ name: n.split('/').pop(), size: 9, webkitRelativePath: `Data Files/${n}` }));
  w.$('lkwiz-dir').onchange!(); await new Promise((r) => setTimeout(r, 100));
  assert.ok(Array.isArray(w.out.v)); assert.deepEqual(w.sent.filter((s) => /mp3|Other/.test(s)), []);
});

test('2160: what the server could not read back is a broken upload, not a file that is not genuine; the way to the original files is named', opts, async () => {
  const cut = wizard((what, name) => (what === 'uploaded' && name === 'Morrowind.esm' ? { body: { ok: false, reason: 'incomplete' } } : {}));
  await cut.pick();
  assert.match(cut.note(), /broken off/); assert.doesNotMatch(cut.note(), /genuine|not a file the server knows/);
  const changed = wizard((what, name) => (what === 'uploaded' && name === 'Tribunal.esm' ? { body: { ok: false, reason: 'not-recognized', detail: DETAIL } } : {}));
  await changed.pick();
  assert.match(changed.note(), /Verify integrity of game files/); assert.match(changed.note(), /GOG Galaxy/);
});
