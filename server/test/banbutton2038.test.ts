// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2038: the Players page's ban button sent no reason, /ban refuses a ban without one, so the button never banned
// anybody. What the page builds from its own dialog is pressed here, for every span the dialog offers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { desk } from './desk';

const app = readFileSync(join(process.cwd(), 'web', 'app.js'), 'utf8');

test('finding 2038: every ban the dialog can build is carried out, and the player reads the reason', async (t) => {
  const spans = [...(/id="banSpan"[\s\S]*?<\/select>/.exec(app)?.[0] ?? '').matchAll(/<option value="(\w+)"/g)].map((m) => m[1]!);
  assert.deepEqual(spans, ['1h', '1d', '7d', 'perm']);
  const banDetail = new Function(`${/const banDetail = .*;/.exec(app)![0]} return banDetail;`)() as (span: string, why: string) => string;
  srcMatch(app, /needs: '#banWhy'/, 'the dialog cannot be sent without a reason');
  srcMatch(app, /body: \{ kind, target, \.\.\.\(detail \? \{ detail \} : \{\}\) \}/, 'and the reason goes with the press');
  const d = await desk(t);
  assert.equal((await d.press('/world/action', { kind: 'ban', target: 'nobody' })).status, 400, 'why it never worked');
  for (const [i, span] of spans.entries()) {
    const c = await d.join(`Rude${i}`);
    const r = await d.press('/world/action', { kind: 'ban', target: `rude${i}`, detail: banDetail(span, ' shouting at everybody ') });
    assert.equal(r.body.ok, true, `${span}: ${JSON.stringify(r.body)}`);
    assert.equal(/ until /.test(String(r.body.message)), span !== 'perm', String(r.body.message));
    await c.closed;
    const said = c.inbox.json.find((m) => m.t === 'SessionDisconnect')!;
    assert.equal(said.code, 'BANNED');
    srcMatch(String(said.detail), /^shouting at everybody/);
  }
});
