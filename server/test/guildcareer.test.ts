// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: a whole career in every faction a player can rise in, with a friend beside them in the same
// faction, in a rival one or in none, under factionCheck = "enforce" (nothing honest may be refused):
// join, every promotion, thrown out, no way back without the guild's word, taken back, head of the line,
// a dropped connection in between, a simulator restart, a server restart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-1';
const GIVER = { __refnum: { index: 300, contentFile: 0 } };
const settle = (ms = 150) => new Promise((r) => setTimeout(r, ms));
// Ranks, and the most ranks one conversation gives (retail FACT records and dialogue results).
const LINES: Record<string, { ranks: number; steps?: number; rival: string }> = {
  'fighters guild': { ranks: 10, steps: 2, rival: 'thieves guild' },
  'mages guild': { ranks: 10, steps: 2, rival: 'telvanni' },
  'thieves guild': { ranks: 10, rival: 'fighters guild' },
  'imperial legion': { ranks: 10, rival: 'camonna tong' },
  'imperial cult': { ranks: 10, rival: 'temple' },
  temple: { ranks: 10, rival: 'imperial cult' },
  'morag tong': { ranks: 10, rival: 'camonna tong' },
  hlaalu: { ranks: 10, steps: 2, rival: 'redoran' },
  redoran: { ranks: 10, rival: 'hlaalu' },
  telvanni: { ranks: 10, steps: 3, rival: 'mages guild' },
  blades: { ranks: 10, rival: 'temple' },
  'clan aundae': { ranks: 10, rival: 'clan berne' },
  'clan berne': { ranks: 10, rival: 'clan quarra' },
  'clan quarra': { ranks: 10, rival: 'clan aundae' },
  'east empire company': { ranks: 9, steps: 10, rival: 'imperial cult' },
  ashlanders: { ranks: 10, rival: 'temple' },
  'twin lamps': { ranks: 1, rival: 'camonna tong' },
  nerevarine: { ranks: 2, rival: 'temple' },
};
type Standing = { rank: number; reputation?: number; expelled?: boolean };

for (const [faction, line] of Object.entries(LINES)) {
  for (const side of ['same', 'rival', 'none'] as const) {
    test(`${faction}: a whole career, a friend in ${side === 'same' ? 'the same faction' : side === 'rival' ? line.rival : 'none'}`, async (t) => {
      const dataDir = tmpDataDir();
      const factions = Object.fromEntries([...Object.entries(LINES).map(([f, l]) => [f, l.ranks]), ['camonna tong', 10]]);
      const factionSteps = Object.fromEntries(Object.entries(LINES).filter(([, l]) => l.steps).map(([f, l]) => [f, l.steps]));
      writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify({ factions, factionSteps }));
      const boot = () => startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
        configOverride: { server: { password: PASS }, limits: { factionCheck: 'enforce', maxConnsPerIp: 16 } } as never });
      let server = await boot();
      const open: TestClient[] = [];
      t.after(async () => { for (const c of open) c.close(); await server.close(); });
      const enter = async (name: string, isNew: boolean) => {
        const c = await TestClient.connect(server.port);
        open.push(c);
        const w = isNew ? (await c.joinAsNew(name)).welcome : await c.joinExisting(name);
        c.playerId = w['playerId'] as number;
        await c.waitEvent('PlayerList');
        c.sendCellChange('0,0', 0, 0, 0);
        await settle();
        return { c, charId: String(w['characterId']) };
      };
      let peer = await TestClient.simPeer(server.port, PASS);
      open.push(peer);
      let me = await enter('Member', true);
      const friend = await enter('Friend', true);
      const of = (charId: string, f = faction) => server.playerStore.getCached(charId)?.factions?.[f] as Standing | undefined;
      const talk = async (c: TestClient, want: boolean) => {
        c.sendEvent('DialogueLock', { ref: GIVER, cellKey: '0,0', want });
        const r = (await c.waitEvent('DialogueLockResult')).value as { granted?: boolean };
        assert.equal(r.granted === true, want, 'the same person talks to both');
      };
      const say = (c: TestClient, s: Standing, f = faction) => c.sendEvent('FactionUpdate', { factionId: f, ...s });
      const silent = () => { (server as unknown as { quests: { factionCause(): boolean } }).quests.factionCause = () => false; };

      // The friend stands at the same person the whole time.
      const theirs = side === 'same' ? faction : side === 'rival' ? line.rival : undefined;
      await talk(friend.c, true);
      if (theirs) { say(friend.c, { rank: 1, reputation: 3 }, theirs); await settle(); assert.equal(of(friend.charId, theirs)?.rank, 1); }

      await talk(me.c, true);
      say(me.c, { rank: 1, reputation: 0 });
      const top = Math.max(1, line.ranks - (line.steps ?? 1));
      for (let rank = 2; rank <= top; rank++) say(me.c, { rank, reputation: rank * 5 });
      await settle();
      assert.equal(of(me.charId)?.rank, top, 'a promotion was refused');

      say(me.c, { rank: top, reputation: 40, expelled: true }); // their own crime
      await settle();
      assert.equal(of(me.charId)?.expelled, true);
      me.c.close(); // the line drops while they are out
      await settle();
      me = await enter('Member', false);
      assert.deepEqual(of(me.charId), { rank: top, reputation: 40, expelled: true });
      await talk(me.c, true);
      say(me.c, { rank: top, reputation: 40, expelled: false });
      await settle();
      assert.equal(of(me.charId)?.expelled, false, 'not taken back');

      say(me.c, { rank: line.ranks, reputation: 90, expelled: false }); // head of the line, in one conversation
      await settle();
      const head = { rank: line.ranks, reputation: 90, expelled: false };
      assert.deepEqual(of(me.charId), head);
      say(me.c, { rank: line.ranks + 1, reputation: 90, expelled: false });
      await settle();
      assert.deepEqual(of(me.charId), head, 'a rank past the last');

      peer.close(); // the simulator restarts: the new one is told who heads the guild
      await settle();
      peer = await TestClient.simPeer(server.port, PASS, 'simpeer-again');
      open.push(peer);
      const st = (await peer.waitEvent('AvatarState', (v) => (v as { id?: number }).id === me.c.playerId)).value as { factions?: Record<string, Standing> };
      assert.equal(st.factions?.[faction]?.rank, line.ranks);

      if (side === 'same') { // the friend gets there after them, by the same steps
        for (let rank = 2; rank <= top; rank++) say(friend.c, { rank, reputation: rank * 5 });
        say(friend.c, { rank: line.ranks, reputation: 80 });
        await settle();
        assert.deepEqual(of(friend.charId), { rank: line.ranks, reputation: 80 }, 'one head shut the other out');
        assert.deepEqual(of(me.charId), head);
      }

      const meId = me.charId, friendId = friend.charId;
      for (const c of open) c.close();
      await server.close(); // a server restart
      server = await boot();
      me = await enter('Member', false);
      const again = await enter('Friend', false);
      assert.equal(me.charId, meId);
      assert.deepEqual(of(meId), head);
      const f = theirs ? of(friendId, theirs) : undefined;
      if (side === 'same') assert.equal(f?.rank, line.ranks);
      else {
        assert.equal(of(friendId), undefined, 'the friend was drawn into the faction');
        if (theirs) assert.deepEqual(f, { rank: 1, reputation: 3 }, 'the friend\'s own standing moved');
      }
      silent(); // nobody talks: no rank and no pardon out of nowhere
      say(again.c, { rank: 1 }, faction === 'morag tong' ? 'hlaalu' : 'morag tong');
      await settle();
      assert.equal(of(friendId, faction === 'morag tong' ? 'hlaalu' : 'morag tong'), undefined);
    });
  }
}
