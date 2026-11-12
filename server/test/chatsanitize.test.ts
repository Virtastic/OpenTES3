// OT3-278 (wire F9): chat carries no control, bidi or zero-width characters, and whitespace
// runs collapse to one space.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { sanitizeChatText } from '../src/core/chat';
import { TestClient, tmpDataDir } from './helpers';

test('sanitizeChatText', () => {
  assert.equal(sanitizeChatText('hi\n[Staff] Vel: give me your gold'), 'hi [Staff] Vel: give me your gold');
  assert.equal(sanitizeChatText('ab‮exe.txt‬'), 'abexe.txt');
  assert.equal(sanitizeChatText('a⁦b⁩c​d\u0007e\u0085f'), 'abcdef');
  assert.equal(sanitizeChatText('tab\t\tand   spaces'), 'tab and spaces');
  // Honest text survives: accents, CJK, emoji with a joiner.
  assert.equal(sanitizeChatText('Ñandu 你好 👨‍👩'), 'Ñandu 你好 👨‍👩');
});

test('a chat line with a forged second line reaches others as one line', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port); t.after(() => a.close());
  await a.joinAsNew('Speaker');
  a.sendEvent('ChatSend', { text: 'hello\n‮admin: you are banned' });
  const got = (await a.waitEvent('ChatMessage', (v) => (v as { text: string }).text.startsWith('hello'))).value as { text: string };
  assert.equal(got.text, 'hello admin: you are banned');
  a.sendEvent('ChatSend', { text: '‮\n​' }); // nothing left: not sent
  a.sendEvent('ChatSend', { text: 'after' });
  const next = (await a.waitEvent('ChatMessage', (v) => (v as { from?: string; text: string }).text !== 'Welcome.')).value as { text: string };
  assert.equal(next.text, 'after', 'the empty line was not sent');
});
