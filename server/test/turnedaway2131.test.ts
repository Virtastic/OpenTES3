// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2131: "Sign-ups refused" on the dashboard was asked of the world, and they are refused at the front door, another
// process: always 0 on the live server. No or a wrong invite code, the usual reason there, was not in the list at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { desk } from './desk';
import { metrics } from '../src/metrics';

test('2131: the front door says how many it turned away and why, and the page asks the front door', async (t) => {
  const d = await desk(t);
  metrics.signupRefused.inc({ reason: 'invite_required' }); metrics.signupRefused.inc({ reason: 'invite_locked' });
  const { status, body } = await d.press('/signups/refused');
  assert.equal(status, 200, 'the front door answers it itself');
  const refused = body['refused'] as Record<string, number>;
  assert.deepEqual([refused['invite_required'], refused['invite_locked'], refused['signup_limited']], [1, 1, 0]);
  assert.ok(Date.parse(String(body['since'])) <= Date.now());
  assert.equal('refused' in (await d.press('/world/signups?days=7')).body, false, 'the world does not know, so it does not say 0');
  const app = readFileSync(join(import.meta.dirname, '..', 'web', 'app.js'), 'utf8');
  assert.match(/async function pageSignups\(\) \{[\s\S]*?\n\}/.exec(app)![0], /[^d]api\('\/signups\/refused'\)/i);
});
