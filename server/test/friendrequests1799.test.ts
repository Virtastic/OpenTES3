// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 1799): ten friends on their first evening add each other. The limit on requests from people who
// are not friends yet was six to one person in ten minutes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, type Friend } from './partygroup';

test('finding 1799: nine friends ask the tenth, and every request arrives; an eleventh and later are still held back', async (t) => {
  const w = await groupWorld(t, { limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 1000 } });
  const f: Friend[] = [];
  for (const n of ['Avis', 'Brannoc', 'Cyra', 'Dralas', 'Elone', 'Fathis', 'Galur', 'Hlava', 'Idros', 'Jeanne', 'Kaye', 'Llero']) f.push(await w.join(n));
  const tenth = f[9]!;
  const ask = (p: Friend) => w.server.social.requestFriend(p.me, tenth.name);
  assert.deepEqual(f.slice(0, 9).map(ask), Array(9).fill('sent'));
  assert.deepEqual(f.slice(10).map(ask), ['sent', 'too_many_requests']);
});
