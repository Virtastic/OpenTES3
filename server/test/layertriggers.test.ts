// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-503 slice 4 (layers, OFF by default): what STARTS a layer handoff. A party join across
// layers moves the joiner to the leader's layer (refused at the leader's hard cap); staff move
// one player or drain the layer with /layer (rank, outrank, audit); the gateway asks a layer to
// hand off over the platform channel, or runs /layer there as the operator. Two in-process
// worlds on one shared dir stand for two layer processes.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LeaseStore } from '../src/persist/leasestore';
import { SocialStore } from '../src/core/socialstore';
import { layerCores, layerId } from '../src/gateway/layers';
import { renderMetrics } from '../src/metrics';
import { gatewayAdminRoutes, layerCommand, layerRequests, platformMaintenance } from '../src/gateway/admin';
import { startDirectory } from '../src/gateway/directory';
import { AccountStore } from '../src/core/accounts';
import { AdminSessionStore } from '../src/auth/identities';
import { loadConfig } from '../src/config';
import { startServer, type RunningServer } from '../src/server';
import type { Player } from '../src/core/players';
import { TestClient, tmpDataDir } from './helpers';

const L0 = layerId(0);
const L1 = layerId(1);
const TOKEN = 'platform-token';
const tmp = (p: string): string => tmpDir(p);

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

// OT3-632, the whole of s540 on the server: the invite is SENT in the leader's layer (not written
// into the store by the test), reaches the friend in the other layer on that layer's heartbeat,
// the accept there forms the party in the shared store and redirects the joiner, and after the
// rejoin both stand in the leader's layer with a party of two on both screens.
test('invite across layers -> accept -> the joiner is redirected and plays in the leader\'s layer, party of two', async (t) => {
  const { sharedDir, w0, w1, leases } = await twoLayers(t, { softCap: 1, hardCap: 4 });
  const leader = await enter(t, w0, 'Leadrb');
  const joiner = await enter(t, w1, 'Joinob');
  const social = new SocialStore(sharedDir);
  t.after(() => social.close());
  social.addFriend(leader.p.accountKey, joiner.p.accountKey, Date.now());
  assert.equal(leases.holder('account', joiner.p.accountKey)?.owner, L1, 'the joiner starts in layer 1');

  leader.c.sendEvent('PartyInvite', { acct: joiner.p.accountKey });
  assert.equal((await result(leader.c, 'PartyInvite')).ok, true, 'the leader is told the invite went out');
  // Layer 1's heartbeat (presenceMs 300 here, 10 s live) pushes it to the invitee.
  const inv = (await joiner.c.waitEvent('PartyInviteReceived')).value as { fromAcct: string; fromName: string };
  assert.equal(w1.social.acctIn(inv.fromAcct), leader.p.accountKey, 'the invite names the leader by an id layer 1 maps back');

  joiner.c.sendEvent('PartyAccept', { acct: inv.fromAcct }); // what the client sends: the wire id
  assert.equal((await result(joiner.c, 'PartyAccept')).ok, true);
  assert.equal((await joiner.c.waitJson('SessionRedirect'))['wsPath'], `/w/${L0}`, 'the joiner is sent to the leader\'s layer');
  await joiner.c.waitDisconnect('REDIRECT');
  assert.equal(leases.holder('account', joiner.p.accountKey)?.owner, L0, 'the account lease moved with them');

  const again = await TestClient.connect(w0.port);
  t.after(() => again.close());
  await again.joinExisting('Joinob', 'hunter22');
  await again.waitEvent('PlayerList');
  assert.ok(w0.roster.inWorld().some((x) => x.name === 'Joinob'), 'the joiner plays in layer 0');
  assert.ok(!w1.roster.inWorld().some((x) => x.name === 'Joinob'), 'and no longer in layer 1');
  const two = (v: unknown): boolean => ((v as { members?: unknown[] }).members ?? []).length === 2;
  await leader.c.waitEvent('PartyState', two);
  await again.waitEvent('PartyState', two);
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

// Slice 5: the dashboard through the gateway (layers on): one row per layer with its lease
// count, every player labelled with the layer, the per-layer proxy, and the move/drain routes
// that run /layer in the right layer as the signed-in operator.
test('gateway dashboard: layer rows, layer proxy, move and drain routes', async (t) => {
  const sharedDir = tmp('omw-shared-');
  const worldsDir = join(sharedDir, 'worlds');
  mkdirSync(worldsDir);
  const config = loadConfig(sharedDir, undefined, sharedDir);
  const token = config.gateway.serverToken;
  const layersCfg = { enabled: true, maxLayers: 2, leaseSec: 30 };
  const opts = {
    requireGameData: false, port: 0, host: '127.0.0.1', sharedDir, presenceMs: 300,
    configOverride: { login: { allowHarnessAuth: true }, gateway: { serverToken: token, layers: layersCfg } } as never,
  };
  const w0 = await startServer({ ...opts, dataDir: tmpDataDir(), worldId: L0 });
  t.after(() => w0.close());
  const w1 = await startServer({ ...opts, dataDir: tmpDataDir(), worldId: L1 });
  t.after(() => w1.close());
  const r = await enter(t, w1, 'Rowan');
  const leases = new LeaseStore(sharedDir);
  t.after(() => leases.close());
  const info = (id: string, port: number, players: { id: number; name: string; cellKey: string; level: number }[]) => ({
    id, port, up: true, name: id, playerCount: players.length, connectedCount: players.length, maxPlayers: 200,
    peerCount: 0, startedAt: Date.now(), fastCrashes: 0, players,
  });
  const worlds = { list: () => [info(L0, w0.port, []), info(L1, w1.port, [{ id: 1, name: 'Rowan', cellKey: '0,0', level: 1 }])] } as never;
  const accounts = new AccountStore(sharedDir);
  t.after(() => accounts.close());
  const maintenance = platformMaintenance({ worlds, sharedDir, worldsDir, token: () => token });
  const admin = gatewayAdminRoutes({
    worlds, sharedDir, config: () => config, accounts, sessions: new AdminSessionStore(),
    version: 'test', publicBase: () => 'http://test', restart: () => {}, maintenance,
    layers: { isLayer: (id) => id === L0 || id === L1, leases },
  });
  const dir = await startDirectory({ worlds, host: '127.0.0.1', port: 0, admin, maintenance: () => maintenance.get() });
  t.after(() => dir.close());
  const base = `http://127.0.0.1:${dir.port}`;
  const owner = await fetch(`${base}/admin/api/setup/owner`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'owner@example.com', password: 'a-long-enough-passphrase' }),
  });
  assert.equal(owner.status, 200);
  const auth = { authorization: `Bearer ${((await owner.json()) as { token: string }).token}`, 'content-type': 'application/json' };
  const api = (path: string, init: RequestInit = {}) => fetch(`${base}/admin/api${path}`, { ...init, headers: auth });

  const o = (await (await api('/overview')).json()) as { world: { id: string }; layers: { id: string; playerCount: number; leases: number | null }[]; players: { name: string; layer?: string }[] };
  assert.equal(o.world.id, L0, 'the world card is layer 0');
  assert.deepEqual(o.layers.map((l) => [l.id, l.playerCount, l.leases]), [[L0, 0, 0], [L1, 1, 1]]);
  assert.deepEqual(o.players.map((p) => [p.name, p.layer]), [['Rowan', L1]]);

  const proxied = await api(`/layer/${L1}/overview`);
  assert.equal(proxied.status, 200, 'the per-layer proxy reaches layer 1');
  assert.equal((await api('/layer/vvardenfell-l9/overview')).status, 502, 'not a routed layer');

  const bad = await api('/layers/move', { method: 'POST', body: JSON.stringify({ account: 'rowan', to: L0 }) });
  assert.equal(bad.status, 400, 'a reason is required');
  const moved = await api('/layers/move', { method: 'POST', body: JSON.stringify({ account: 'rowan', to: L0, reason: 'balance' }) });
  const body = (await moved.json()) as { ok: boolean; message: string };
  assert.equal(body.ok, true, body.message);
  await r.c.waitJson('SessionRedirect');
  assert.equal(leases.holder('account', 'rowan')?.owner, L0);
  assert.equal(w1.admin.auditRecent(3, { cmd: 'layer' })[0]?.actorName, 'owner@example.com', 'audited under the operator in layer 1');
  const drain = await api('/layers/drain', { method: 'POST', body: JSON.stringify({ from: L1, to: L0, reason: 'retire' }) });
  assert.equal(drain.status, 200);
  assert.match(((await drain.json()) as { message: string }).message, /0 player\(s\) moved/);
});

test('layerCores: each layer its own contiguous share of [simPeer] cpuCores', () => {
  assert.equal(layerCores(undefined, 0, 2), undefined, 'no pinning stays no pinning');
  assert.deepEqual(layerCores([2, 3, 4, 5], 0, 1), [2, 3, 4, 5], 'one layer keeps them all');
  assert.deepEqual(layerCores([2, 3, 4, 5], 0, 2), [2, 3]);
  assert.deepEqual(layerCores([2, 3, 4, 5], 1, 2), [4, 5]);
  assert.deepEqual([0, 1, 2].map((i) => layerCores([1, 2, 3, 4, 5, 6, 7], i, 3)), [[1, 2, 3], [4, 5], [6, 7]], 'the first layers take the extra');
  assert.deepEqual([0, 1, 2].map((i) => layerCores([8, 9], i, 3)), [[8], [9], [8]], 'fewer cores than layers: one each, shared');
});

test('staff tools name the layer: metrics per layer, /list header, a target in another layer', async (t) => {
  const { w0, w1 } = await twoLayers(t);
  await enter(t, w1, 'Faraway');
  await enter(t, w0, 'Nearby');
  const text = renderMetrics();
  assert.match(text, new RegExp(`omwmp_layer_players\\{layer="${L1}"\\} 1`));
  assert.match(text, new RegExp(`omwmp_layer_leases\\{layer="${L0}"\\} 1`));
  const staff = { id: -1, name: 'Mod', accountKey: 'mod', charId: '', rank: 1, inWorld: false, peer: { disconnect: () => {} } } as unknown as Player;
  assert.match(await w0.admin.exec(staff, 'list', []), new RegExp(`^Layer ${L0} \\(1 here`));
  const kick = await w0.admin.exec(staff, 'kick', ['Faraway', 'x']);
  assert.match(kick, new RegExp(`No player named "Faraway"\\. They play in layer ${L1}`));
  assert.match(await w0.admin.exec(staff, 'kick', ['Ghost', 'x']), /^No player named "Ghost"\.$/, 'nobody anywhere: the plain refusal');
});
