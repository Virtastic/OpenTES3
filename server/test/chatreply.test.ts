// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-450: "/r <text>" answers the last player who whispered you. The server has no slash
// commands, so before this a typed "/r ..." went out to World chat. Executes the page's parser.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
type Reply = { to: string; text: string } | null;
const reply = (): ((line: string, lines: unknown[]) => Reply) => {
  const m = /\/\*REPLY\*\/([\s\S]*?)\/\*END REPLY\*\//.exec(html);
  assert.ok(m, 'block present');
  return new Function(`${m[1]}; return omwReply;`)() as (line: string, lines: unknown[]) => Reply;
};

test('/r and /reply answer the newest incoming whisper, not our own echoes', opts, () => {
  const r = reply();
  const log = [
    { channel: 'whisper', from: 'Ann', text: 'hi' },
    { channel: 'world', from: 'Bob', text: 'yo' },
    { channel: 'whisper', from: 'Cat', text: 'psst' },
    { channel: 'whisper', from: 'Me', to: 'Cat', text: 'what' }, // our echo: skipped
    { channel: 'server', text: 'notice' },
  ];
  assert.deepEqual(r('/r on my way', log), { to: 'Cat', text: 'on my way' });
  assert.deepEqual(r('/REPLY  ok ', log), { to: 'Cat', text: 'ok' });
  assert.deepEqual(r('/r', log), { to: 'Cat', text: '' }, 'alone it only opens the reply');
});

test('nobody whispered yet: no target; other lines are not replies', opts, () => {
  const r = reply();
  assert.deepEqual(r('/r hello', [{ channel: 'world', from: 'Bob', text: 'x' }]), { to: '', text: 'hello' });
  assert.equal(r('/me waves', []), null);
  assert.equal(r('/rest', []), null);
  assert.equal(r('hello /r', []), null);
});

test('sendChat routes a reply as a whisper and never as the literal line', opts, () => {
  const i = html.indexOf('function sendChat(){');
  assert.ok(i > 0);
  const body = html.slice(i, html.indexOf('\n  }\n', i));
  srcMatch(body, /var rp = omwReply\(t, chatLines\(\)\);/);
  srcMatch(body, /chChan = 'whisper'; if \(rp\.to\) chWhisper = rp\.to;/);
  srcMatch(body, /t = rp\.text;\n\s*\}\n\s*var to = \(chChan === 'whisper'\)/, 'the stripped text is what is sent');
});
