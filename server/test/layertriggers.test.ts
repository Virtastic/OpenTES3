// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-503 slice 4 (layers, OFF by default): what STARTS a layer handoff. A party join across
// layers moves the joiner to the leader's layer (refused at the leader's hard cap); staff move
// one player or drain the layer with /layer (rank, outrank, audit); the gateway asks a layer to
// hand off over the platform channel, or runs /layer there as the operator. Two in-process
// worlds on one shared dir stand for two layer processes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LeaseStore } from '../src/persist/leasestore';
import { SocialStore } from '../src/core/socialstore';
import { layerId } from '../src/gateway/layers';
import { layerCommand, layerRequests } from '../src/gateway/admin';
import { startServer, type RunningServer } from '../src/server';
import type { Player } from '../src/core/players';
import { TestClient, tmpDataDir } from './helpers';

const L0 = layerId(0);
const L1 = layerId(1);
const TOKEN = 'platform-token';
const tmp = (p: string): string => mkdtempSync(join(tmpdir(), p));

async function twoLayers(t: { after(fn: () => unknown): void }, layers: Record<string, unknown> = {}) {
  const sharedDir = tmp('omw-shared-');
  const cfg = { enabled: true, maxLayers: 2, leaseSec: 30, ...layers };
  const opts = {
    requireGameData: false, port: 0, host: '127.0.0.1', sharedDir, presenceMs: 300,
    configOverride: { login: { allowHarnessAuth: true }, gateway: { serverToken: TOKEN, layers: cfg } } as never,
  };
  const w0 = await startServer({ ...opts, dataDir: tmpDataDir(), worldId: L0 });
  t.after(() => w0.close());
  const w1 = await startServer({ ...opts, dataDir: tmpDataDir(), worldId: L1 });
  t.after(() => w1.close());
  const leases = new LeaseStore(sharedDir);
  t.after(() => leases.close());
  const worlds = { list: () => [{ id: L0, up: true, port: w0.port }, { id: L1, up: true, port: w1.port }] } as never;
  return { sharedDir, w0, w1, leases, worlds };
}

/** A finished character in `w` (the test host's auto-created slot is unflagged otherwise). */
async function enter(t: { after(fn: () => unknown): void }, w: RunningServer, name: string): Promise<{ c: TestClient; p: Player }> {
  const c = await TestClient.connect(w.port);
  t.after(() => c.close());
  await c.joinAsNew(name, 'hunter22');
  await c.waitEvent('PlayerList');
  const p = w.roster.inWorld().find((x) => x.name === name)!;
  w.accounts.completeCharacter((await w.accounts.get(name))!, p.charId);
  await w.accounts.flush();
  return { c, p };
}

const result = async (c: TestClient, op: string) =>
  (await c.waitEvent('SocialResult', (v) => (v as { op: string }).op === op)).value as { ok: boolean; detail: string };

test('party join across layers: refused at the leader\'s hard cap, else the joiner moves to the leader\'s layer', async (t) => {
  const { sharedDir, w0, w1, leases } = await twoLayers(t, { softCap: 1, hardCap: 1 });
  const leader = await enter(t, w0, 'Leadra');
  const joiner = await enter(t, w1, 'Joinor');
  const social = new SocialStore(sharedDir);
  t.after(() => social.close());
  // Layer 0 publishes Leadra's presence on its beat: one player there, at hardCap 1.
  await leader.c.waitUntil(() => social.presentEverywhere(Date.now(), 30_000).some((r) => r.world === L0), 'presence in layer 0');
  social.addPartyInvite(leader.p.accountKey, joiner.p.accountKey, Date.now(), 60_000);
  joiner.c.sendEvent('PartyAccept', { acct: leader.p.accountKey });
  assert.equal((await result(joiner.c, 'PartyAccept')).detail, 'layer_full', 'the party\'s layer is at its hard cap');
  assert.equal(social.partyOf(joiner.p.accountKey), undefined, 'and no party was formed');
  assert.ok(!joiner.c.isClosed);

  // Room again (the operator raised the cap): the accept forms the party and moves the joiner.
  w1.config.gateway.layers!.hardCap = 5;
  joiner.c.sendEvent('PartyAccept', { acct: leader.p.accountKey });
  assert.equal((await result(joiner.c, 'PartyAccept')).ok, true, 'the answer goes out before the move');
  const r = await joiner.c.waitJson('SessionRedirect');
  assert.equal(r['wsPath'], `/w/${L0}`);
  await joiner.c.waitDisconnect('REDIRECT');
  assert.deepEqual(social.partyOf(joiner.p.accountKey)?.members.sort(), [leader.p.accountKey, joiner.p.accountKey].sort());
  assert.equal(leases.holder('account', joiner.p.accountKey)?.owner, L0, 'the lease is the leader\'s layer\'s');
  // The joiner follows the redirect and is admitted in the leader's layer.
  const again = await TestClient.connect(w0.port);
  t.after(() => again.close());
  await again.joinExisting('Joinor', 'hunter22');
  await again.waitEvent('PlayerList');
  assert.ok(w0.roster.inWorld().some((x) => x.name === 'Joinor'));
});

test('a party inside one layer moves nobody', async (t) => {
  const { sharedDir, w0 } = await twoLayers(t);
  const a = await enter(t, w0, 'Samea');
  const b = await enter(t, w0, 'Sameb');
  const social = new SocialStore(sharedDir);
  t.after(() => social.close());
  social.addPartyInvite(a.p.accountKey, b.p.accountKey, Date.now(), 60_000);
  b.c.sendEvent('PartyAccept', { acct: a.p.accountKey });
  assert.equal((await result(b.c, 'PartyAccept')).ok, true);
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(!b.c.isClosed);
  assert.equal(b.c.inbox.json.some((m) => m['t'] === 'SessionRedirect'), false);
});

test('/layer: status, where, move (outrank, reason, audit), drain (rank 2)', async (t) => {
  const { w0, w1, leases } = await twoLayers(t);
  const x = await enter(t, w1, 'Movex');
  const y = await enter(t, w1, 'Movey');
  const staff = (rank: number, name = 'Staffer') => ({ id: -1, name, accountKey: name.toLowerCase(), charId: '', rank, inWorld: false,
    peer: { disconnect: () => {}, send: () => {}, sendEvent: () => {} } }) as unknown as Player;

  assert.match(await w1.admin.exec(staff(1), 'layer', []), new RegExp(`This is layer ${L1}; it holds 2 account lease`));
  assert.match(await w0.admin.exec(staff(1), 'layer', ['where', 'Movex']), new RegExp(`plays in layer ${L1}`));
  assert.match(await w1.admin.exec(staff(1), 'layer', ['move', 'Movex', L0]), /^usage/, 'a reason is required');
  assert.match(await w1.admin.exec(staff(1), 'layer', ['move', 'Movex', layerId(6), '--', 'x']), /not a layer this server routes/);
  // Equal rank is refused (the outrank rule), as for /kick.
  (y.p as { rank: number }).rank = 1; // a moderator in game
  const r1 = await w1.admin.execRec(staff(1), 'layer', ['move', 'Movey', L0, '--', 'rebalance']);
  assert.equal(r1.outcome, 'refused');
  assert.equal(r1.why, 'outrank');
  (y.p as { rank: number }).rank = 0;

  const moved = await w1.admin.execRec(staff(1), 'layer', ['move', 'Movex', L0, '--', 'rebalance']);
  assert.equal(moved.outcome, 'ok', moved.message);
  assert.equal((await x.c.waitJson('SessionRedirect'))['wsPath'], `/w/${L0}`);
  assert.equal(leases.holder('account', x.p.accountKey)?.owner, L0);
  const row = w1.admin.auditRecent(5, { cmd: 'layer' }).find((r) => r.outcome === 'ok');
  assert.ok(row, 'the move is in admin_audit');
  assert.equal(row.reason, 'rebalance');
  assert.equal(row.fields?.['to'], L0);

  assert.equal((await w1.admin.execRec(staff(1), 'layer', ['drain', L0, '--', 'retire'])).why, 'minrank', 'drain is rank 2');
  const drained = await w1.admin.exec(staff(2), 'layer', ['drain', L0, '--', 'retire layer 1']);
  assert.match(drained, /1 player\(s\) moved/);
  await y.c.waitJson('SessionRedirect');
  assert.equal(leases.holder('account', y.p.accountKey)?.owner, L0);
});

test('/layer is unavailable with layers off (the default)', async (t) => {
  const w = await startServer({ requireGameData: false, port: 0, host: '127.0.0.1', dataDir: tmpDataDir(), sharedDir: tmp('omw-shared-') });
  t.after(() => w.close());
  const staff = { id: -1, name: 'S', accountKey: 's', charId: '', rank: 3, inWorld: false, peer: { disconnect: () => {} } } as unknown as Player;
  const r = await w.admin.execRec(staff, 'layer', ['drain', L1, '--', 'x']);
  assert.equal(r.outcome, 'error');
  assert.match(r.message, /Layers are off/);
});

test('the gateway asks a layer to hand off (platform channel), and runs /layer drain as the operator', async (t) => {
  const { w1, leases, worlds } = await twoLayers(t);
  const a = await enter(t, w1, 'Gatea');
  const b = await enter(t, w1, 'Gateb');
  const req = layerRequests({ worlds, token: () => TOKEN });
  assert.equal((await req.handoff(L1, 'nobody', L0)).ok, false, 'not online there');
  const r = await req.handoff(L1, a.p.accountKey, L0);
  assert.equal(r.ok, true, r.message);
  await a.c.waitJson('SessionRedirect');
  assert.equal(leases.holder('account', a.p.accountKey)?.owner, L0);
  const row = w1.admin.auditRecent(5, { cmd: 'layer' })[0];
  assert.equal(row?.actorName, '(platform)', 'audited as the platform');

  // An operator's drain from the dashboard: /layer drain in that layer under their own name.
  const ownerKey = 'opsowner';
  const out = await layerCommand(worlds, L1, TOKEN, { accountKey: ownerKey, accountName: 'OpsOwner', role: 'owner' }, ['drain', L0, '--', 'rolling restart']);
  assert.equal(out.status, 200);
  assert.match(String((out.body as { message: string }).message), /1 player\(s\) moved/);
  await b.c.waitJson('SessionRedirect');
  const drainRow = w1.admin.auditRecent(5, { cmd: 'layer' })[0];
  assert.equal(drainRow?.actorName, 'OpsOwner');
  assert.equal(drainRow?.reason, 'rolling restart');
  // A viewer may not: the world's own role gate on /admin/api/command.
  const viewer = await layerCommand(worlds, L1, TOKEN, { accountKey: 'v', accountName: 'V', role: 'viewer' }, ['status']);
  assert.equal(viewer.status, 403);
});
