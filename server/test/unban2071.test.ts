// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2071: a ban is two marks (bans.db and the account), and "unban" on the Accounts page took only the first. Pressed
// here as the operator presses it, and the person really tries to come back each time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { desk } from './desk';
import { TestClient } from './helpers';

type Desk = Awaited<ReturnType<typeof desk>>;
async function signIn(d: Desk, name: string): Promise<string> {
  const c = await TestClient.connect(d.world.port);
  c.hello(); await c.waitJson('SessionHelloOk'); c.login(name, 'hunter22');
  await c.waitUntil(() => c.inbox.json.some((m) => m.t === 'SessionWelcome' || m.t === 'SessionDisconnect' || (m.t === 'SessionAuthResult' && m.ok === false)), 'an answer', 8000);
  const no = c.inbox.json.find((m) => m.t === 'SessionDisconnect');
  c.close();
  return no ? `${String(no.code)}` : 'in';
}
const row = async (d: Desk, name: string) => ((await d.press(`/accounts?q=${name}`)).body.accounts as { name: string; banned: boolean }[]).find((a) => a.name === name)?.banned;

test('finding 2071: unban on the Accounts page lets the person in, for good and for a timed ban', async (t) => {
  const d = await desk(t);
  for (const [name, terms] of [['Alice', ['spam']], ['Bob', ['1d', 'spam']]] as const) {
    const c = await d.join(name);
    assert.equal((await d.cmd('ban', name, ...terms)).body.ok, true);
    await c.closed;
    assert.equal(await signIn(d, name), 'BANNED', `${name}: the ban holds over a new sign-in`);
    assert.equal(await row(d, name), true, `${name}: the Accounts page shows the ban, so there is a button to lift it`);
    const r = await d.press('/action', { kind: 'unban', target: name });
    assert.equal(r.body.ok, true, String(r.body.message));
    assert.equal(await row(d, name), false, `${name}: the page no longer says banned`);
    assert.equal(await signIn(d, name), 'in', `${name}: may play again`);
    assert.equal((await d.press('/action', { kind: 'unban', target: name })).body.ok, false, 'a second press says there is nothing to lift');
  }
});

test('finding 2071: a ban holds over a restart, and somebody left with half a ban can be let in from either page', async (t) => {
  const d = await desk(t);
  for (const n of ['Carl', 'Dora']) { const c = await d.join(n); await d.cmd('ban', n, 'spam'); await c.closed; }
  await d.restartWorld();
  assert.equal(await signIn(d, 'Carl'), 'BANNED', 'the ban holds over a restart');
  // What the old button left behind: no row, the mark on the account.
  const { BanStore } = await import('../src/persist/banstore');
  const b = new BanStore(d.sharedDir); b.unbanAccount('Carl'); b.unbanAccount('Dora'); await b.close();
  await d.restartWorld();
  assert.equal(await signIn(d, 'Carl'), 'BANNED');
  assert.equal((await d.cmd('unban', 'Carl')).body.ok, true, 'the Players page');
  assert.equal(await signIn(d, 'Carl'), 'in');
  assert.equal((await d.press('/action', { kind: 'unban', target: 'Dora' })).body.ok, true, 'the Accounts page');
  assert.equal(await signIn(d, 'Dora'), 'in');
});

test('finding 2071: the name people see is enough to lift a ban, and an account of that very name comes first', async (t) => {
  const d = await desk(t);
  const c = await d.join('Eve');
  assert.equal((await d.cmd('handle', 'Eve', 'Nightshade', '--', 'why')).body.ok, true);
  assert.equal((await d.cmd('ban', 'Nightshade', 'spam')).body.ok, true);
  await c.closed;
  assert.equal(await signIn(d, 'Eve'), 'BANNED');
  assert.equal((await d.cmd('unban', 'Nightshade')).body.message, 'Unbanned Eve.', 'the handle the operator banned is the one they lift, and the answer says whose account it was');
  assert.equal(await signIn(d, 'Eve'), 'in');
});
