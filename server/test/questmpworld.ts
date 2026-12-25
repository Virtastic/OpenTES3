// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 760+: a small world for the tests of many characters at one quest at one time
// (questmp*.test.ts): the real server, a scripted sim peer that holds one cell, and fake clients.
import type test from 'node:test';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

export const CELL = '0,0';
const EXTERIOR = CELL;
export const PEER_PASS = 'peer-secret-1';
// Wire refs: Morrowind.esm is content file 1 (helpers.ts MANIFEST); the tables below key it as the
// scanner does (file 0).
export const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });
export const K = (i: number) => `c:${i}:1`;
export type Body = Record<string, unknown>;
export const evs = (c: TestClient, name: string): Body[] => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as Body);
export const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));

/** `actors`: ref index -> record id of the cell's quest actors (phase-refs.json). */
export async function questWorld(t: test.TestContext, actors: Record<number, string>, opts: {
  storyKills?: Record<string, { quest: string; index: number }[]>; tables?: Record<string, unknown>;
  content?: Body; config?: Record<string, unknown>; dataDir?: string; cell?: string; peerName?: string } = {}) {
  const CELL = opts.cell ?? EXTERIOR;
  const dataDir = opts.dataDir ?? tmpDataDir();
  writeFileSync(pathJoin(dataDir, 'content-table.json'), JSON.stringify(opts.content ?? {}));
  writeFileSync(pathJoin(dataDir, 'phase-refs.json'), JSON.stringify({ [CELL]: Object.fromEntries(Object.entries(actors).map(([i, id]) => [`c:${i}:0`, { id }])) }));
  writeFileSync(pathJoin(dataDir, 'story-kills.json'), JSON.stringify(opts.storyKills ?? {}));
  for (const [name, body] of Object.entries(opts.tables ?? {})) writeFileSync(pathJoin(dataDir, name), JSON.stringify(body));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dataDir;
  const sharing = { scriptClasses: process.env.OMW_SCRIPT_CLASSES !== 'off', ...(opts.config?.['sharing'] as object | undefined) }; // on, as the game ships (OT3-2755)
  const server = await startServer({
    requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 }, ...(opts.config ?? {}), sharing },
  });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  let open = true;
  const close = async (): Promise<void> => { if (!open) return; open = false; await server.flush(); await server.close(); };
  t.after(close);
  const peer = await TestClient.simPeer(server.port, PEER_PASS, opts.peerName);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === CELL)).value as { epoch: number }).epoch;
  /** `token`: the page is back on its old session (SessionResume). */
  const join = async (name: string, existing = false, token?: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const back = async () => {
      c.hello();
      await c.waitJson('SessionHelloOk');
      c.sendJson({ t: 'SessionResume', token });
      const w = await c.waitJson('SessionWelcome');
      c.sendJson({ t: 'SessionReady' });
      return w;
    };
    const hi = token !== undefined ? await back() : existing ? await c.joinExisting(name) : (await c.joinAsNew(name)).welcome;
    c.sendEvent('ChargenComplete', {}); // as every page past creation does (finding 1586)
    c.sendCellChange(CELL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), `${name} arrived`);
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    return { c, charId: me.charId, id: me.id, name, token: hi['sessionToken'] as string };
  };
  type Who = Awaited<ReturnType<typeof join>>;
  let hits = 0;
  /** A player's first blow, withheld by the peer: the outcome it is told. */
  const blow = async (p: Who, index: number, hp = 70): Promise<string> => {
    const token = ++hits;
    peer.sendEvent('ActorForkRequest', { cellKey: CELL, epoch, ref: R(index), recordId: actors[index] ?? 'npc', playerId: p.id, hp: { c: hp, b: 100 }, token });
    return String(((await peer.waitEvent('ActorForkResult', (v) => (v as Body)['token'] === token)).value as Body)['why'] ?? '');
  };
  const fact = (p: Who, index: number, cellKey = CELL) => server.playerStore.getCached(p.charId)?.facts?.[cellKey]?.[K(index)];
  /** What the peer was last sent for the cell. */
  const peerState = (): Body | undefined => evs(peer, 'WorldCellState').filter((b) => b['cellKey'] === CELL).at(-1);
  /** The peer reads the cell again (the live one is sent it by server.ts retagCell). */
  const reread = async (): Promise<Body | undefined> => { peer.sendEvent('ResyncRequest', { cellKey: CELL }); await settle(300); return peerState(); };
  const party = async (a: Who, b: Who): Promise<void> => {
    const of = (w: Who) => server.roster.get(w.id)!;
    server.social.partyInvite(of(a), of(b).accountKey);
    server.social.partyAccept(of(b), of(a).accountKey);
    await settle(200);
  };
  return { server, peer, epoch, dataDir, join, blow, fact, peerState, reread, party, close };
}
