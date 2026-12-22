// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1103: World, Global and guild lines are cut at 256 characters by the server. The chat field took 1024 and
// said nothing, so the end of a long line was gone for everybody, the writer's own copy included.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
const opts = html ? {} : { skip: 'play/ is not part of the server image' };
function fns(): { max(chan: string): number; split(t: string, max: number): [string, string] } {
  const m = /\/\*CHATLEN\*\/([\s\S]*?)\/\*END CHATLEN\*\//.exec(html);
  assert.ok(m, 'CHATLEN block present');
  return new Function(`${m[1]}; return { max: omwChatMax, split: omwChatSplit };`)() as ReturnType<typeof fns>;
}

test('1103: the field holds as much as the channel carries, and the server agrees', opts, async (t) => {
  const { max } = fns();
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { login: { allowHarnessAuth: true } } as never });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Ann', 'hunter22');
  for (const channel of ['world', 'say']) {
    const n = max(channel);
    a.sendEvent('ChatSend', { channel, text: channel[0]!.repeat(n) });
    const got = (await a.waitEvent('ChatMessage', (v) => (v as { text: string }).text.startsWith(channel[0]!.repeat(9)))).value as { text: string };
    assert.equal(got.text.length, n, `${channel}: the whole line arrives`);
  }
  assert.equal(max('global'), max('world'));
  assert.equal(max('f:mages guild'), max('world'));
});

test('1103: a line typed for another channel is sent up to a space, and the rest stays in the field', opts, () => {
  const { split } = fns();
  assert.deepEqual(split('short', 256), ['short', '']);
  const words = 'word '.repeat(80).trim(); // 399 characters
  const [now, rest] = split(words, 256);
  assert.ok(now.length <= 256 && now.endsWith('word') && rest.startsWith('word'), `${now.length}`);
  assert.equal(`${now} ${rest}`, words, 'nothing is lost');
  const [one, two] = split('x'.repeat(300), 256);
  assert.deepEqual([one.length, two.length], [256, 44], 'no space to cut at');
});

test('1103: the field is set per channel and a long line keeps its rest', opts, () => {
  assert.ok(html.includes('tx.maxLength = omwChatMax(chChan);'));
  assert.ok(!/cmd\('chatx:[^\n]*tx\.value = '';/.test(html), 'no send clears what it did not send');
});
