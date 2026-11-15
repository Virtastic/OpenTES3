// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-502 (peer cluster Stage 3): a sim peer on another host signs in with ITS OWN token, serves
// one peer key, and never defines the world's content list (peers/remotepeer.ts). Off by default.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RemotePeers, hashPeerToken, parseRemotePeers, remotePinDecision } from '../src/peers/remotepeer';
import { loadConfig } from '../src/config';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import type { ManifestEntry } from '../src/proto/session';

const TOKEN = 'far-peer-token-0123456789';
const HASH = hashPeerToken(TOKEN);
const list = (...names: string[]): ManifestEntry[] => names.map((name, idx) => ({ name, idx, size: 1000 + idx }) as ManifestEntry);

test('[[simPeer.remotePeers]]: off by default, validated at boot', () => {
  const dir = tmpDataDir();
  assert.deepEqual(loadConfig(dir).simPeer.remotePeers, [], 'no remote peer unless configured');
  assert.equal(loadConfig(dir).simPeer.wsUrl, '', 'local peers dial loopback unless told otherwise');
  const ok = parseRemotePeers([{ key: 'world', account: 'peer-east', tokenSha256: HASH.toUpperCase() }], ['world']);
  assert.deepEqual(ok, [{ key: 'world', account: 'peer-east', tokenSha256: HASH }]);
  const bad = (entry: Record<string, unknown>, re: RegExp, keys = ['c0', 'c1']): void => {
    assert.throws(() => parseRemotePeers([entry], keys), re);
  };
  bad({ key: 'c9', account: 'peer-east', tokenSha256: HASH }, /one of this world's peer keys/);
  bad({ key: 'c0', account: 'x', tokenSha256: HASH }, /account must be/);
  bad({ key: 'c0', account: 'simpeer-c0', tokenSha256: HASH }, /must not start with "simpeer-"/);
  bad({ key: 'c0', account: 'peer-east', tokenSha256: TOKEN }, /never the token itself/);
  bad({ key: 'c0', account: 'peer-east', tokenSha256: HASH, token: TOKEN }, /no setting "token"/);
  assert.throws(() => parseRemotePeers([{ key: 'c0', account: 'a1', tokenSha256: HASH }, { key: 'c0', account: 'a2', tokenSha256: HASH }], ['c0', 'c1']), /already bound/);
  assert.throws(() => parseRemotePeers([{ key: 'c0', account: 'a1', tokenSha256: HASH }, { key: 'c1', account: 'A1', tokenSha256: HASH }], ['c0', 'c1']), /listed twice/);
  assert.throws(() => loadConfig(dir, { simPeer: { remotePeers: [{ key: 'nowhere', account: 'peer-east', tokenSha256: HASH }] as never } }), /remotePeers/);
  assert.throws(() => loadConfig(dir, { simPeer: { wsUrl: 'http://example.org' } as never }), /wsUrl/);
});

test('a token proves one account and yields its one key', () => {
  const rp = new RemotePeers([{ key: 'c1', account: 'Peer-East', tokenSha256: HASH }]);
  assert.equal(rp.verify('peer-east', TOKEN), 'c1', 'the account name is case-insensitive');
  assert.equal(rp.verify('peer-east', TOKEN + 'x'), undefined);
  assert.equal(rp.verify('peer-east', ''), undefined);
  assert.equal(rp.verify('peer-east', undefined), undefined);
  assert.equal(rp.verify('peer-west', TOKEN), undefined, 'a token is no use under another name');
  assert.equal(rp.verify('peer-east', HASH), undefined, 'the stored hash is not a credential');
  assert.equal(rp.verify('peer-east', 'x'.repeat(2000)), undefined);
  assert.equal(rp.isRemoteKey('c1'), true);
  assert.equal(rp.isRemoteKey('c0'), false);
});

test('a remote peer never defines the content list: it matches the pinned one or is turned away', () => {
  const world = list('builtin.omwscripts', 'Morrowind.esm', 'Tribunal.esm');
  const gate = (over: Partial<{ isAuthoritative: boolean; peerPinned: boolean; sessionList: readonly ManifestEntry[] | null }> = {}) =>
    ({ isAuthoritative: true, peerPinned: true, sessionList: world, ...over });
  assert.equal(remotePinDecision(gate({ isAuthoritative: false, sessionList: null }), world).action, 'wait', 'no list yet: retry, never adopt');
  assert.equal(remotePinDecision(gate({ isAuthoritative: false }), world).action, 'wait', 'a player-adopted list is not authoritative');
  assert.equal(remotePinDecision(gate(), world).action, 'match');
  assert.equal(remotePinDecision(gate({ peerPinned: false }), world).action, 'pin', 'a remembered list may be live-pinned once the token is proven');
  assert.equal(remotePinDecision(gate(), list('builtin.omwscripts', 'Morrowind.esm')).action, 'refuse', 'a missing file');
  assert.equal(remotePinDecision(gate(), list('builtin.omwscripts', 'Tribunal.esm', 'Morrowind.esm')).action, 'refuse', 'another order');
  assert.equal(remotePinDecision(gate(), [...world.slice(0, 2), { ...world[2]!, size: 999 }]).action, 'refuse', 'another edition by size');
  assert.equal(remotePinDecision(gate(), undefined).action, 'refuse');
  const hashed = world.map((e, i) => ({ ...e, sha256: String(i).repeat(64) }));
  assert.equal(remotePinDecision(gate({ sessionList: hashed }), hashed.map((e, i) => (i === 1 ? { ...e, sha256: 'f'.repeat(64) } : e))).action, 'refuse', 'another edition by sha256');
  assert.equal(remotePinDecision(gate({ sessionList: hashed }), world).action, 'match', 'a list without hashes still matches by name, order and size');
  assert.equal(remotePinDecision(gate(), world.map((e) => ({ ...e, name: e.name.toUpperCase() }))).action, 'match', 'names compare case-insensitively');
});

test('on the wire: the remote account takes its token only; the shared password and players are refused', async (t) => {
  const PASS = 'local-peer-secret';
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 },
      simPeer: { remotePeers: [{ key: 'world', account: 'peer-east', tokenSha256: HASH }] as never } } });
  t.after(() => server.close());

  // The shared [server] password does not open the remote account, even for a system connection.
  const wrong = await TestClient.connect(server.port);
  t.after(() => wrong.close());
  wrong.system = true;
  wrong.hello();
  await wrong.waitJson('SessionHelloOk');
  wrong.sendJson({ t: 'SessionRegister', account: 'peer-east', password: PASS, serverPassword: PASS });
  await wrong.waitDisconnect('AUTH_FAILED');

  // A player cannot take the name either (it would lock the peer out, or pose as it).
  const player = await TestClient.connect(server.port);
  t.after(() => player.close());
  player.hello();
  await player.waitJson('SessionHelloOk');
  player.register('Peer-East', 'hunter22');
  await player.waitDisconnect('AUTH_FAILED');

  // Its own token signs it in as a system peer.
  const far = await TestClient.simPeer(server.port, TOKEN, 'peer-east');
  t.after(() => far.close());
  assert.ok(far.playerId > 0, 'the remote peer is admitted with its token');

  // ...and again after a reconnect (the account now exists: login, not register).
  far.close();
  const again = await TestClient.connect(server.port);
  t.after(() => again.close());
  again.system = true;
  again.hello();
  await again.waitJson('SessionHelloOk');
  again.sendJson({ t: 'SessionLoginRequest', account: 'peer-east', password: TOKEN, serverPassword: TOKEN });
  await again.waitJson('SessionWelcome');

  // The local peer's shared-password path is untouched.
  const local = await TestClient.simPeer(server.port, PASS, 'simpeer-local');
  t.after(() => local.close());
  assert.ok(local.playerId > 0);
});
