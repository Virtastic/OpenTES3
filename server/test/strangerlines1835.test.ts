// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1835: one stranger could fill somebody's chat with whispers, spoken lines and
// emotes, five a second, for as long as they liked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleChatSend, type ChatContext } from '../src/core/chat';
import type { Player } from '../src/core/players';

function room(t: { mock: { timers: { enable(o: object): void; tick(ms: number): void } } }, friends: (a: string, b: string) => boolean = () => false) {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000_000 });
  const got: { to: string; channel: string; text: string; echo: boolean; line?: string }[] = [];
  const mk = (id: number, name: string): Player => ({ id, name, accountKey: name.toLowerCase(), inWorld: true, cellKey: '0,0',
    peer: { sendEvent: (_: string, m: { channel: string; text: string; to?: string; line?: string }) => got.push({ to: name, channel: m.channel, text: m.text, echo: m.to !== undefined, ...(m.line ? { line: m.line } : {}) }) } }) as unknown as Player;
  const all = ['Pest', 'Ann', 'Ben'].map((n, i) => mk(i + 1, n));
  const ctx = {
    roster: { activeForAccount: (k: string) => all.find((p) => p.accountKey === k), findByName: (n: string) => all.find((p) => p.name === n),
      inWorld: () => all, interest: { near: (_: string, f: (p: Player) => void) => all.forEach(f) } },
    sayProximity: true, knowEachOther: friends,
  } as unknown as ChatContext;
  const say = (p: Player, text: string, channel = 'say', to = '') =>
    handleChatSend(ctx, { onChat: () => true }, p, new Map([['text', text], ['channel', channel], ['to', to]]) as never);
  const heard = (n: string, channel: string) => got.filter((g) => g.to === n && g.channel === channel && !g.echo).length;
  return { got, all, say, heard, tick: (ms: number) => t.mock.timers.tick(ms) };
}

test('a stranger who gets no answer is held to a few whispers, and the line comes back to them', (t) => {
  const r = room(t as never);
  const [pest, ann] = r.all as [Player, Player];
  for (let i = 0; i < 60; i++) { r.say(pest, `line ${i}`, 'whisper', 'ann'); r.tick(1000); }
  assert.ok(r.heard('Ann', 'whisper') <= 12, `${r.heard('Ann', 'whisper')} of 60 whispers in a minute arrived`);
  assert.ok(r.got.some((g) => g.to === 'Pest' && g.line === 'line 59'), 'the refused line is given back');
  // An answer lifts it: two people talking are never slowed.
  r.say(ann, 'yes?', 'whisper', 'pest');
  const before = r.heard('Ann', 'whisper');
  for (let i = 0; i < 30; i++) r.say(pest, `talk ${i}`, 'whisper', 'ann');
  assert.equal(r.heard('Ann', 'whisper') - before, 30);
});

test('people who know each other whisper freely', (t) => {
  const r = room(t as never, () => true);
  for (let i = 0; i < 30; i++) r.say(r.all[0]!, `x ${i}`, 'whisper', 'ann');
  assert.equal(r.heard('Ann', 'whisper'), 30);
});

test('spoken lines and emotes nearby: a pasted paragraph, then one every two seconds', (t) => {
  const r = room(t as never);
  for (let i = 0; i < 300; i++) { r.say(r.all[0]!, i % 2 ? '/wave' : `noise ${i}`); r.tick(200); }
  assert.ok(r.heard('Ann', 'say') <= 51, `${r.heard('Ann', 'say')} of 300 lines in a minute were heard`);
  r.tick(20_000);
  const before = r.heard('Ann', 'say');
  for (let i = 0; i < 5; i++) r.say(r.all[0]!, `hello ${i}`);
  assert.equal(r.heard('Ann', 'say') - before, 5, 'ordinary talk is not slowed');
});
