// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063, pass 212: THE TRADER IS ATTACKED, OR DIES, WHILE A FRIEND'S TRADE WINDOW IS OPEN. Brannoc trades and Avis fights:
// in a party the friend's trade is refused as a whole and given back, a stranger's goes through, and wherever in the trade the
// blow or the death falls, every request is answered and the record holds what the page shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, contentRef, GROUP_CELL as CELL } from './partygroup';

const T = 50, ref = contentRef(T), GOLD = 'gold_001', STOCK = [{ id: 'iron dagger', n: 3 }];
let opSeq = 0, deathNo = 900;
type Answer = { ok: boolean; reason?: string };

// `copy`: Avis's blow makes a copy of the trader to fight; else the trader everybody sees dies.
// `at`: the death comes 0 before the window closes, 1 after the trade is told, 2 after the goods are asked for.
for (const together of [true, false]) for (const copy of [true, false]) {
  test(`the trader ${copy ? 'is attacked and his copy dies' : 'dies'} while a ${together ? 'friend' : 'stranger'} trades`, async (t) => {
    for (const at of [0, 1, 2]) for (const buy of [true, false]) {
      const what = JSON.stringify({ at, buy });
      const w = await groupWorld(t);
      const a = await w.join('Avis'), b = await w.join('Brannoc');
      if (together) w.party(a, b);
      const pack = new Map([[GOLD, 200], ['steel mace', 2]]);
      const add = (id: string, n: number): void => { const v = (pack.get(id) ?? 0) + n; if (v) pack.set(id, v); else pack.delete(id); };
      const tell = (): void => b.c.sendEvent('PlayerInventory', { items: [...pack].map(([id, n]) => ({ id, n })) });
      tell();
      w.peer.sendEvent('ContainerOpen', { ref, cellKey: CELL, contents: STOCK, gold: 300 });
      await settle(200);
      b.c.sendEvent('DialogueLock', { ref, cellKey: CELL, want: true });
      b.c.sendEvent('ContainerOpen', { ref, cellKey: CELL, contents: STOCK, gold: 300 });
      await b.c.waitEvent('ContainerState');
      if (copy) { w.blow(a, T); await settle(250); assert.equal(w.server.forks.size, 1, 'the fight started'); }
      const die = async (): Promise<void> => {
        if (copy) w.copyDies(w.server.forks.all()[0]!.phase, T, a);
        else w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref, deathNo: ++deathNo, killerPlayerId: a.id, killedRecordId: 'townsman' });
        await settle(150);
      };
      const ask = async (body: Record<string, unknown>): Promise<Answer> => {
        const opId = ++opSeq;
        b.c.sendEvent('ContainerOpRequest', { ref, cellKey: CELL, opId, ...body });
        return (await b.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as Answer;
      };
      const [id, n, gold] = buy ? ['iron dagger', 2, -40] as const : ['steel mace', -2, 80] as const;
      if (at === 0) await die();
      add(GOLD, gold); add(id, n);
      b.c.sendEvent('BarterDone', { ref, cellKey: CELL, got: buy ? [{ id, n }] : [], gave: buy ? [] : [{ id, n: -n }], gold });
      if (at === 1) await die();
      const answer = ask({ op: buy ? 'take' : 'put', itemId: id, n: Math.abs(n) });
      if (at === 2) await die();
      const r = await answer;
      assert.equal(r.ok, !(together && copy), `${what}: the goods (${r.reason})`);
      if (r.ok) assert.equal((await ask({ op: 'gold', goldDelta: -gold })).ok, true, `${what}: the purse`);
      else { add(GOLD, -gold); add(id, -n); } // as the page gives a refused trade back
      tell();
      await settle(300);
      const held = w.server.playerStore.getCached(b.charId)?.inventory ?? [];
      assert.deepEqual(Object.fromEntries(held.map((i) => [i.id, i.n])), Object.fromEntries(pack), `${what}: the record`);
      await w.stop();
    }
  });
}
