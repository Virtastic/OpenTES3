// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2831: the operator's page promises "the message is shown instead". The world's half: who is inside and who dials get the
// staff's words marked as maintenance, and are told to go on asking (recovering), before their first join as well. The page's half:
// ticketinplace.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { desk } from './desk';
import { TestClient } from './helpers';

for (const [message, detail] of [[' Back at nine ', 'maintenance: Back at nine'], ['', 'maintenance']] as const)
  test(`2831: maintenance reaches who is inside and who dials: "${detail}"`, async (t) => {
    const d = await desk(t), c = await d.join('Alice');
    assert.equal((await d.press('/maintenance', { on: true, message })).status, 200);
    const inside = await c.waitDisconnect('SHUTDOWN'); // the door tells the world a moment later
    const dial = await TestClient.connect(d.world.port);
    for (const m of [inside, await dial.waitDisconnect('SHUTDOWN')]) assert.deepEqual([m.detail, m.recovering], [detail, true]);
  });
