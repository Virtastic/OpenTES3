// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1105: the page keeps its chat over a reload and the game keeps it over a redial, and the server then
// sends the last 50 lines again: the whole conversation stood there twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

type Line = { channel?: string; text?: string; at?: number; replay?: boolean };
const says = (text: string) => (v: unknown) => (v as Line).text === text;

test('1105: a line that will be replayed says when it was said, live and in the replay alike', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { login: { allowHarnessAuth: true } } as never });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Ann', 'hunter22');
  a.sendEvent('ChatSend', { channel: 'world', text: 'first' });
  a.sendEvent('ChatSend', { channel: 'world', text: 'second' });
  a.sendEvent('ChatSend', { channel: 'say', text: 'near' });
  const live = [(await a.waitEvent('ChatMessage', says('first'))).value as Line, (await a.waitEvent('ChatMessage', says('second'))).value as Line];
  assert.equal(typeof live[0]!.at, 'number');
  assert.ok(live[1]!.at! > live[0]!.at!, 'no two lines share a moment');
  assert.equal(live[0]!.replay, undefined);
  assert.equal(((await a.waitEvent('ChatMessage', says('near'))).value as Line).at, undefined, 'say is never replayed');
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinAsNew('Bob', 'hunter22');
  const again = [(await b.waitEvent('ChatMessage', says('first'))).value as Line, (await b.waitEvent('ChatMessage', says('second'))).value as Line];
  assert.deepEqual(again.map((l) => l.at), live.map((l) => l.at));
  assert.ok(again.every((l) => l.replay === true));
});

const indexUrl = new URL('../../play/index.html', import.meta.url);
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
test('1105: the page shows what it kept and only what is new of the replay', html ? {} : { skip: 'play/ is not part of the server image' }, () => {
  const m = /\/\*CHATKEPT\*\/([\s\S]*?)\/\*END CHATKEPT\*\//.exec(html);
  assert.ok(m, 'CHATKEPT block present');
  const news = new Function(`${m[1]}; return omwChatNew;`)() as (prior: Line[], log: Line[]) => Line[];
  const L = (text: string, at?: number, replay?: boolean): Line => ({ text, ...(at ? { at } : {}), ...(replay ? { replay } : {}) });
  const prior = [L('one', 10), L('a whisper'), L('two', 20)];
  const log = [L('zero', 5, true), L('one', 10, true), L('two', 20, true), L('while away', 30, true), L('live', 40), L('a notice')];
  assert.deepEqual(news(prior, log).map((l) => l.text), ['while away', 'live', 'a notice']);
  assert.deepEqual(news([], log).map((l) => l.text), log.map((l) => l.text), 'a new tab gets the whole replay');
  assert.deepEqual(news([L('kept by the last release')], [L('x', 5, true)]).map((l) => l.text), ['x']);
  assert.deepEqual(news(prior, [L('two', 20)]).map((l) => l.text), ['two'], 'only a replayed line is ever dropped');
});

test('1831: the chat kept in the tab belongs to one character, and Exit leaves none behind', html ? {} : { skip: 'play/ is not part of the server image' }, () => {
  const from = html.indexOf('/*CHATOWN*/'), src = html.slice(from, html.indexOf('/*END CHATOWN*/', from));
  assert.ok(from > 0);
  const store = new Map<string, string>(), ss = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  const at = (mpaccount: string, mpchar: string) => {
    const window: Record<string, unknown> = { __omwBootParam: (k: string) => ({ mpaccount, mpchar } as Record<string, string>)[k] ?? '' };
    const f = new Function('window', 'sessionStorage', `${src}; return { who: omwChatWho(), prior: omwChatPrior, keep: omwChatKeep };`)(window, ss) as { who: string; prior(w: string): unknown[]; keep(w: string, l: unknown[]): void };
    return { window, prior: () => f.prior(f.who), leave: (l: unknown[]) => f.keep(f.who, l) };
  };
  const said = [{ channel: 'whisper', text: 'psst', at: 1 }];
  at('a', 'c1').leave(said);
  assert.deepEqual(at('a', 'c1').prior(), said, 'a reload keeps it');
  assert.deepEqual(at('a', 'c2').prior(), [], 'another character'); assert.deepEqual(at('b', 'c1').prior(), [], 'another account');
  store.clear(); const out = at('a', 'c1'); out.window['__omwLeaveWhy'] = 'exit'; out.leave(said);
  assert.equal(store.size, 0, 'the page going away after Exit writes nothing');
  ss.setItem('opentes3:chatlog', JSON.stringify(said)); assert.deepEqual(at('a', 'c1').prior(), [], 'lines of a page from before say not whose they are');
});

test('1834: a letter half written is there again after a reload, for the character who wrote it', html ? {} : { skip: 'play/ is not part of the server image' }, () => {
  const src = html.slice(html.indexOf('/*CHATOWN*/'), html.indexOf('/*END CHATOWN*/'));
  const store = new Map<string, string>(), ss = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  type Letter = { to: string; subject: string; body: string; gold: string; qty: Record<string, number> };
  const f = new Function('window', 'sessionStorage', `${src}; return { prior: omwLetterPrior, keep: omwLetterKeep };`)({}, ss) as { prior(w: string): Letter; keep(w: string, l: Letter): void };
  const none = { to: '', subject: '', body: '', gold: '', qty: {} };
  assert.deepEqual(f.prior('a/c1'), none);
  f.keep('a/c1', { to: 'Bob', subject: 'Hello', body: 'Meet me', gold: '50', qty: { sword: 1 } });
  assert.deepEqual(f.prior('a/c1'), { ...none, to: 'Bob', subject: 'Hello', body: 'Meet me' }, 'the words; not the gold and the things');
  for (const other of ['a/c2', 'b/c1']) { assert.deepEqual(f.prior(other), none, other); f.keep(other, none); }
  assert.equal(f.prior('a/c1').to, 'Bob', 'a character who writes nothing takes nothing away');
  f.keep('a/c1', none); assert.equal(store.size, 0, 'a letter that was sent does not come back');
  assert.match(html, /var mailDraft = omwLetterPrior\(chatWho\)/); assert.match(html, /addEventListener\('pagehide', function\(\)\{ omwLetterKeep\(chatWho, mailDraft\)/);
});
