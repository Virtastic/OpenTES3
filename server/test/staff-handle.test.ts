// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-323: staff /handle -- an offensive account handle replaced live (no disconnect), validated
// like a player's own change, re-announced through Roster.renameLive, locked so the player cannot
// change it back, the old handle held for nobody, audited.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { AccountStore } from '../src/core/accounts';
import { Roster, type Player } from '../src/core/players';
import { tmpDataDir } from './helpers';
import { staffRig } from './staff-drill.test';

async function rig() {
  const store = new AccountStore(tmpDataDir());
  const mk = async (name: string, handle: string) => {
    const a = await store.createSso(name);
    assert.ok(typeof a !== 'string');
    assert.equal(await store.setUsername(a, handle), 'ok');
    return a;
  };
  await mk('acc1', 'RudeName');
  await mk('acc2', 'TakenOne');
  return store;
}

test('accounts.staffSetUsername: same rules as the player\'s change, no cooldown, then the player is locked out and the old handle is held', async () => {
  const store = await rig();
  const a = (await store.get('acc1'))!;
  assert.deepEqual(await store.staffSetUsername(a, 'x!', Date.now() + 1000), { ok: false, why: 'badformat' });
  assert.deepEqual(await store.staffSetUsername(a, 'TakenOne', Date.now() + 1000), { ok: false, why: 'taken' });
  assert.deepEqual(await store.staffSetUsername(a, 'RudeName', Date.now() + 1000), { ok: false, why: 'same' });
  // The player just set it (7-day cooldown running): staff are not held by that.
  assert.deepEqual(await store.staffSetUsername(a, 'Calm', Date.now() + 86_400_000), { ok: true, old: 'RudeName' });
  assert.equal((await store.get('acc1'))!.username, 'Calm');
  assert.equal(store.keyForUsername('calm'), 'acc1');
  assert.equal(await store.setUsername((await store.get('acc1'))!, 'RudeName'), 'cooldown', 'locked: not back to the old one');
  assert.equal(await store.setUsername((await store.get('acc2'))!, 'RudeName'), 'cooldown');
  const b = (await store.get('acc2'))!;
  assert.deepEqual(await store.staffSetUsername(b, 'RudeName', Date.now() + 1000), { ok: false, why: 'taken' }, 'the old handle is held for nobody to claim');
  // An expired lock alone does not lift the 7-day player cooldown; a lock in the past is ignored.
  const fresh = new AccountStore(tmpDataDir());
  const c = await fresh.createSso('acc3');
  assert.ok(typeof c !== 'string');
  assert.deepEqual(await fresh.staffSetUsername(c, 'Neutral1', Date.now() - 1), { ok: true });
  assert.equal(await fresh.setUsername((await fresh.get('acc3'))!, 'Other1'), 'cooldown', 'the ordinary rename cooldown still runs from the staff change');
});

test('/handle: rank 1, outrank, live rename through Roster.renameLive (no disconnect), @reset, audited', async () => {
  const store = await rig();
  const roster = new Roster();
  const sent: string[] = [];
  const disconnects: string[] = [];
  const x = staffRig({
    accounts: store,
    handles: {
      lockMs: 30 * 86_400_000,
      set: async (key: string, handle: string, lockUntil: number) => {
        const r = await store.staffSetUsername((await store.get(key))!, handle, lockUntil);
        if (!r.ok) return r;
        const live = x.players.filter((p) => p.accountKey === key);
        let announced = 0;
        for (const p of live) if (roster.renameLive(p, handle)) announced++;
        return { ok: true, ...(r.old ? { old: r.old } : {}), announced, sessions: live.length };
      },
    },
  }, ['RudeName', 'Other']);
  const [rude, other] = x.players;
  rude!.accountKey = 'acc1';
  other!.accountKey = 'acc2';
  // renameLive announces to roster.inWorld(): put both into a real roster.
  for (const p of x.players) {
    p.peer.sendEvent = ((n: string, b: Record<string, unknown>) => sent.push(`${p.name}<-${n}:${JSON.stringify(b)}`)) as never;
    p.peer.disconnect = (() => disconnects.push(p.name)) as never;
    (roster as unknown as { inWorld(): Player[] }).inWorld = () => x.players;
  }
  assert.equal((await x.run('handle RudeName Calm')).outcome, 'error', 'a reason is required');
  const r = await x.run('handle RudeName Calm -- slur in the handle');
  assert.equal(r.outcome, 'ok', r.message);
  srcMatch(r.message, /Handle of acc1 is now Calm \(was RudeName\); shown live to everyone \(1 session/);
  assert.deepEqual(disconnects, []);
  assert.equal(rude!.name, 'Calm');
  assert.ok(sent.some((l) => l.startsWith('Other<-PlayerJoinWorld') && l.includes('"name":"Calm"')), 'everyone sees the new name now');
  assert.ok(sent.some((l) => l.startsWith('Calm<-ChatMessage') && l.includes('slur in the handle')));
  const row = x.rows().find((e) => e.cmd === 'handle')!;
  assert.equal(row.fields?.old, 'RudeName');
  assert.equal(row.reason, 'slur in the handle');
  assert.equal(row.targetKey, rude!.charId);
  assert.equal((await x.run('handle Calm TakenOne -- x')).outcome, 'error', 'uniqueness');
  assert.equal((await x.run('handle Calm admin -- x')).outcome, 'error', 'reserved words / format');
  const reset = await x.run('handle Calm @reset -- still bad');
  assert.equal(reset.outcome, 'ok', reset.message);
  srcMatch(rude!.name, /^Wanderer\d{5}$/);
  const player = { ...x.staff, rank: 0 } as Player;
  assert.equal((await x.admin.execRec(player, 'handle', ['Other', 'Nope', '--', 'x'])).outcome, 'refused');
});
