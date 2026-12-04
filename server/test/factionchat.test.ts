// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-650 (OT3-424): faction chat channels. Membership is the character's own faction
// standing (PlayerDoc.factions), read at every send and every delivery: a member hears the
// channel, a non-member does not, and a character EXPELLED from the faction loses the channel
// with the update that expels them (acceptance of OT3-650). Lines are filtered and logged like
// the public channels and replayed to members on join.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { FactionChannels, factionChannelsOf, factionScope, factionStanding } from '../src/core/factionchat';
import type { Player, Roster } from '../src/core/players';

test('standing: rank >= 1, not expelled, any case; the unverified cap applies as on nameplates', () => {
  const f = { 'Fighters Guild': { rank: 3 }, 'mages guild': { rank: 2, expelled: true }, 'thieves guild': { rank: 0 }, 'temple': { rank: 4 } };
  assert.deepEqual(factionStanding(f, undefined, 'fighters guild'), { id: 'Fighters Guild', rank: 3 });
  assert.equal(factionStanding(f, undefined, 'Mages Guild'), undefined, 'expelled');
  assert.equal(factionStanding(f, undefined, 'thieves guild'), undefined, 'rank 0 is not a member');
  assert.equal(factionStanding(f, undefined, 'nope'), undefined);
  assert.equal(factionStanding(undefined, undefined, 'temple'), undefined);
  assert.deepEqual(factionStanding(f, { temple: 1 }, 'temple'), { id: 'temple', rank: 1 }, 'an unverified rise shows the verified rank');
  assert.equal(factionStanding(f, { temple: 0 }, 'temple'), undefined, 'an unverified join is no membership');
  assert.deepEqual(factionChannelsOf(f, undefined).map((c) => c.id), ['Fighters Guild', 'temple']);
  assert.equal(factionScope('Fighters Guild'), 'faction:fighters guild');
});

test('FactionChannels.tick tells a player their channels once, again when they change, and never a bot or the peer', () => {
  const docs = new Map<number, Record<string, { rank: number; expelled?: boolean }>>();
  const sent: { id: number; channels: unknown }[] = [];
  const mk = (id: number, extra: Partial<Player> = {}): Player => ({ id, accountKey: `a${id}`, name: `p${id}`, inWorld: true,
    peer: { sendEvent: (n: string, b: { channels: unknown }) => { if (n === 'FactionChannels') sent.push({ id, channels: b.channels }); } },
    ...extra } as unknown as Player);
  const players = [mk(1), mk(2, { bot: true } as Partial<Player>), mk(3, { system: true } as Partial<Player>)];
  const fc = new FactionChannels({ roster: { inWorld: () => players } as unknown as Roster, factionsOf: (p) => docs.get(p.id) });
  docs.set(1, { 'fighters guild': { rank: 1 } });
  assert.equal(fc.tick(), 1);
  assert.deepEqual(sent.at(-1), { id: 1, channels: [{ id: 'fighters guild', rank: 1 }] });
  assert.equal(fc.tick(), 0, 'unchanged: nothing sent');
  docs.set(1, { 'fighters guild': { rank: 1, expelled: true } });
  assert.equal(fc.tick(), 1);
  assert.deepEqual(sent.at(-1), { id: 1, channels: [] }, 'expelled: the channel goes');
  assert.ok(sent.every((s) => s.id === 1), 'no bot, no peer');
});

// ------------------------------------------------------------------- over the wire

const NPC_REF = { __refnum: { index: 300, contentFile: 0 } };
const settle = () => new Promise((r) => setTimeout(r, 200));
type Msg = { channel?: string; text?: string; faction?: string; rank?: number; from?: string };
const heard = (c: TestClient, text: string) =>
  c.inbox.events.filter((e) => e.name === 'ChatMessage' && (e.value as Msg).text === text);

/** A dialogue held: the cause a join (PCJoinFaction in a dialogue result) needs (quests.ts). */
async function joinFaction(c: TestClient, factionId: string): Promise<void> {
  c.sendEvent('DialogueLock', { ref: NPC_REF, cellKey: '0,0', want: true });
  await c.waitEvent('DialogueLockResult');
  c.sendEvent('FactionUpdate', { factionId, rank: 1, reputation: 0 });
  c.sendEvent('DialogueLock', { ref: NPC_REF, cellKey: '0,0', want: false });
}

test('wire: a faction line reaches its members only, carries the rank, is filtered; expelled = no channel; replayed on join', async (t) => {
  const dataDir = tmpDataDir();
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify({ factions: { 'fighters guild': 10, 'mages guild': 10 } }));
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, chatFilterWords: ['nwah'] } } as never });
  t.after(() => server.close());
  const join1 = async (name: string) => {
    const c = await TestClient.connect(server.port);
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await settle();
    return c;
  };
  const a = await join1('Arena');
  const b = await join1('Brand');
  const c = await join1('Corva');
  await joinFaction(a, 'fighters guild');
  await joinFaction(b, 'fighters guild');
  await joinFaction(c, 'mages guild');
  await settle();
  // The channel list arrives on the 2 s tick.
  const list = (await a.waitEvent('FactionChannels', (v) => ((v as { channels?: unknown[] }).channels ?? []).length > 0, 6_000)).value as
    { channels: { id: string; rank: number }[] };
  assert.deepEqual(list.channels, [{ id: 'fighters guild', rank: 1 }]);

  a.sendEvent('ChatSend', { text: 'muster at Balmora, nwah', channel: 'faction', to: 'Fighters Guild' });
  const got = (await b.waitEvent('ChatMessage', (v) => (v as Msg).channel === 'faction')).value as Msg;
  assert.equal(got.faction, 'fighters guild');
  assert.equal(got.rank, 1);
  assert.equal(got.from, 'Arena');
  assert.equal(got.text, 'muster at Balmora, ****', 'filtered like the public channels');
  await a.waitEvent('ChatMessage', (v) => (v as Msg).channel === 'faction'); // the speaker's own copy
  await settle();
  assert.equal(heard(c, 'muster at Balmora, ****').length, 0, 'a mage does not hear the Fighters Guild');

  c.sendEvent('ChatSend', { text: 'let me in', channel: 'faction', faction: 'fighters guild' });
  await c.waitEvent('ChatMessage', (v) => /not a member/i.test((v as Msg).text ?? ''));
  assert.equal(heard(a, 'let me in').length, 0);

  // B is expelled (PCExpell needs no cause): the channel is gone at once, both ways.
  b.sendEvent('FactionUpdate', { factionId: 'fighters guild', rank: 1, reputation: 0, expelled: true });
  await settle();
  a.sendEvent('ChatSend', { text: 'he is gone', channel: 'faction', faction: 'fighters guild' });
  await a.waitEvent('ChatMessage', (v) => (v as Msg).text === 'he is gone');
  await settle();
  assert.equal(heard(b, 'he is gone').length, 0, 'an expelled member no longer hears the channel');
  b.sendEvent('ChatSend', { text: 'still here', channel: 'faction', faction: 'fighters guild' });
  await b.waitEvent('ChatMessage', (v) => /not a member/i.test((v as Msg).text ?? ''));
  await b.waitEvent('FactionChannels', (v) => ((v as { channels?: unknown[] }).channels ?? []).length === 0, 6_000);

  // A comes back: the channel's lines are replayed; B (expelled) gets none of them.
  a.close(); b.close();
  await settle();
  const a2 = await TestClient.connect(server.port);
  await a2.joinExisting('Arena');
  const replay = (await a2.waitEvent('ChatMessage', (v) => (v as Msg).text === 'he is gone')).value as Msg;
  assert.equal(replay.channel, 'faction');
  assert.equal(replay.faction, 'fighters guild');
  const b2 = await TestClient.connect(server.port);
  await b2.joinExisting('Brand');
  await b2.waitEvent('PlayerList');
  await settle();
  assert.equal(heard(b2, 'he is gone').length, 0, 'no replay of a channel the character was expelled from');
  a2.close(); b2.close(); c.close();
});

// ------------------------------------------------------------------- the page (play/index.html)

const indexUrl = new URL('../../play/index.html', import.meta.url);
const pageOpts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };

test('page: a faction tab per channel, named from the mirror; a line shows the faction and the speaker\'s rank name', pageOpts, () => {
  const html = readFileSync(indexUrl, 'utf8');
  const m = /\/\*FACTIONCHAN\*\/([\s\S]*?)\/\*END FACTIONCHAN\*\//.exec(html);
  assert.ok(m, 'helper block present');
  const state: Record<string, string> = {};
  const pj = (s: string) => { try { return JSON.parse(s); } catch { return null; } };
  const h = new Function('pj', 'mpState', 'CLABEL', `${m[1]}; return { chanLabel, chanTab, rankNameOf };`)(
    pj, () => state, { world: '[World]' }) as { chanLabel(c: string): string; chanTab(c: string): string; rankNameOf(f: string, r: number): string };
  state['factionChannels'] = JSON.stringify([{ id: 'fighters guild', name: 'Fighters Guild', rank: 2, rankName: 'Apprentice', ranks: ['Associate', 'Apprentice', 'Journeyman'] }]);
  assert.equal(h.chanLabel('f:fighters guild'), '[Fighters Guild]');
  assert.equal(h.chanTab('f:Fighters Guild'), 'Fighters Guild', 'ids compare without regard to case');
  assert.equal(h.rankNameOf('fighters guild', 3), 'Journeyman', '1-based rank');
  assert.equal(h.rankNameOf('fighters guild', 0), '');
  assert.equal(h.chanLabel('f:mages guild'), '[mages guild]', 'an unknown faction keeps its id');
  assert.equal(h.chanLabel('world'), '[World]');
  srcMatch(html, /cmd\('chatx:faction:'\+chChan\.slice\(2\)\+':'\+t\)/, 'a faction tab sends on the faction channel with its id');
});
