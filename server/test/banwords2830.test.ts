// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2830: what a banned player reads. The reason was told once, at the moment of the ban; the end of a timed ban never; and a
// banned address was not told where to turn. Banned from the operator's page here, and the person really tries to come back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { desk } from './desk';
import { srcMatch } from './srcassert';
import { TestClient } from './helpers';
import { banWords } from '../src/persist/banstore';

test('2830: the reason, and for a timed ban its end, in one sentence each', () => {
  assert.equal(banWords({ reason: 'spam' }), 'spam');
  assert.equal(banWords({ reason: ' Shouting. ', until: Date.UTC(2026, 11, 26, 14, 5) }), 'Shouting. The ban ends on 2026-12-26 at 14:05 UTC');
  assert.equal(banWords({ reason: 'spam', until: '2027-01-02T03:04:05.000Z' }), 'spam. The ban ends on 2027-01-02 at 03:04 UTC');
});

test('2830: at the ban and at every try to come back: why, until when, and where to appeal', async (t) => {
  const d = await desk(t, { moderation: { appealContact: 'appeals@example.org' } });
  const END = /The ban ends on \d{4}-\d\d-\d\d at \d\d:\d\d UTC\. /, APPEAL = /appeal to the server operators: appeals@example\.org\.$/;
  for (const [name, terms, timed] of [['Alice', ['spam'], false], ['Bob', ['1d', 'spam'], true]] as const) {
    const c = await d.join(name);
    assert.equal((await d.cmd('ban', name, ...terms)).body.ok, true);
    const then = String((await c.waitDisconnect('BANNED')).detail);
    const again = await TestClient.connect(d.world.port);
    again.hello(); await again.waitJson('SessionHelloOk'); again.login(name, 'hunter22');
    const later = String((await again.waitDisconnect('BANNED')).detail);
    for (const said of [then, later]) {
      srcMatch(said, /^spam\. /, name); srcMatch(said, APPEAL, name);
      assert.equal(END.test(said), timed, `${name}: ${said}`);
    }
  }
  // An address: everybody behind it reads this, also who did nothing.
  assert.equal((await d.cmd('ipban', '127.0.0.1', '1h', 'proxy')).body.ok, true);
  const c = await TestClient.connect(d.world.port);
  const said = String((await c.waitDisconnect('BANNED')).detail);
  srcMatch(said, /^This internet address is banned: proxy\. /); srcMatch(said, END); srcMatch(said, APPEAL);
});
