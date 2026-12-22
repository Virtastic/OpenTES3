// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1111: the chat field is emptied when a line is sent. When the server refused it (too fast, a mistyped whisper
// name, no party) the player was told why, and had to type it again. The refusal carries the line; the page puts it back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { handleChatSend, type ChatContext } from '../src/core/chat';
import type { Player } from '../src/core/players';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
const opts = html ? {} : { skip: 'play/ is not part of the server image' };

function world(over: Partial<ChatContext> = {}) {
  const got: Record<string, unknown>[] = [];
  const p = { id: 1, name: 'Ann', accountKey: 'ann', inWorld: true, cellKey: '0,0',
    peer: { sendEvent: (_n: string, b: Record<string, unknown>) => void got.push(b) } } as unknown as Player;
  const ctx = { roster: { inWorld: () => [p], activeForAccount: () => undefined, findByName: () => undefined },
    worldOf: () => ['ann'], ...over } as unknown as ChatContext;
  const send = (channel: string, text: string, to = ''): Record<string, unknown> => {
    handleChatSend(ctx, { onChat: () => true }, p, new Map([['channel', channel], ['text', text], ['to', to]]));
    return got.at(-1)!;
  };
  return { send };
}

test('1111: a refused line comes back with the refusal, a delivered one does not', () => {
  const w = world({ globalCooldownMs: 60_000 });
  assert.equal(w.send('global', 'first').line, undefined);
  const wait = w.send('global', 'selling a dagger, <b>cheap</b>');
  assert.deepEqual([wait.code, wait.line], ['srv.chat.global_wait', 'selling a dagger, <b>cheap</b>']);
  const nobody = w.send('whisper', 'are you there?', 'Bbo');
  assert.deepEqual([nobody.code, nobody.line], ['srv.chat.whisper_nobody', 'are you there?']);
  const party = w.send('party', 'over here');
  assert.deepEqual([party.code, party.line], ['srv.chat.no_party', 'over here']);
  let last: Record<string, unknown> = {};
  for (let i = 0; i < 12 && last.code === undefined; i++) last = w.send('world', `line ${i}`);
  assert.deepEqual([last.code, last.line], ['srv.chat.wide_wait', 'line 8']);
});

test('1111: the page puts it back unless something else was typed since', opts, () => {
  const m = /\/\*CHATBACK\*\/([\s\S]*?)\/\*END CHATBACK\*\//.exec(html);
  assert.ok(m, 'CHATBACK block present');
  const back = new Function(`${m[1]}; return omwChatBack;`)() as (lines: unknown[], typed: string, left: string) => string;
  const refused = { channel: 'server', text: 'wait 5 s', refused: 'hello all' };
  assert.equal(back([refused], '', ''), 'hello all');
  assert.equal(back([refused], 'the rest', 'the rest'), 'hello all the rest', 'the first half of a line too long for one');
  assert.equal(back([refused], 'new words', ''), 'new words', 'what is typed now is not touched');
  assert.equal(back([{ channel: 'world', from: 'Bob', text: 'x', refused: 'y' }], '', ''), '', 'only a server line does this');
  assert.equal(back([{ channel: 'server', text: 'x' }], '', ''), '');
  assert.equal(back([refused, { ...refused, refused: 'and this' }], '', ''), 'hello all and this', 'two at once, in order');
  assert.match(html, /omwChatBack\(/g);
});
