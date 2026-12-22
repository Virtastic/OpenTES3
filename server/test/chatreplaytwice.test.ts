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
