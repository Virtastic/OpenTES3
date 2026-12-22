// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2267 (finding 1022): whose world a player sees in a cell, and its phase key, is asked for every receiver of every NPC
// movement frame. In a cell the peer holds in the base phase only, the answer is "base" for everybody; outside the
// strongholds no plugin has a say; a cell name is taken apart once. Same answers, without the work.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { strongholds, strongholdAt } from '../src/plugins/builtin/strongholds';
import { CELL_MEMO_MAX, cellsAround, cellsVisible, parseExterior } from '../src/core/movement';
import { Counter, Histogram } from '../src/metrics';
import type { Player } from '../src/core/players';

type World = { viewerPhaseKey(p: Player, cellKey: string): string | undefined;
  partyWorld?: (p: Player, c: string) => string | undefined; playerPhaseKey?: (c: string, cell: string) => string | undefined;
  viewAs?: (p: Player, c: string) => { charId: string; readOnly: boolean } | undefined };

async function party(t: test.TestContext, names: string[]) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: 'peer-secret-1' }, phases: { maxActivePerCell: 2 }, limits: { maxConnsPerIp: 50, loginPerMinPerIp: 1000 } } });
  t.after(() => server.close());
  const clients: TestClient[] = [];
  for (const n of names) {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(n);
    clients.push(c);
  }
  const at = (n: string): Player => server.roster.inWorld().find((p) => p.name === n)!;
  await clients[0]!.waitUntil(() => names.every((n) => at(n) !== undefined), 'everybody is in');
  return { server, clients, players: names.map(at) };
}

test('a cell without phases: nobody\'s party, stronghold or facts are looked at', async (t) => {
  const { server, players } = await party(t, ['Ann', 'Ben']);
  const world = server.world as unknown as World;
  let asked = 0;
  const { partyWorld, playerPhaseKey } = world;
  world.partyWorld = (p, c) => { asked++; return partyWorld!(p, c); };
  world.playerPhaseKey = Object.assign((c: string, cell: string) => { asked++; return playerPhaseKey!(c, cell); }, { anyIn: (playerPhaseKey as { anyIn?: (c: string) => boolean }).anyIn });
  for (const p of players) for (const c of ['-2,-9', 'Balmora, Council Club']) assert.equal(world.viewerPhaseKey(p, c), undefined);
  assert.equal(asked, 0, 'lookups for cells without phases');
});

test('the stronghold plugin is asked in strongholds only', async (t) => {
  const { server, players } = await party(t, ['Ann', 'Ben']);
  let asked = 0;
  server.api.partyOnline = () => { asked++; return [players[1]!.id]; };
  server.api.journalOf = (id): Record<string, number> => { asked++; return id === players[1]!.id ? { hr_stronghold: 20 } : {}; };
  const world = server.world as unknown as World;
  assert.equal(world.viewAs!(players[0]!, 'Balmora, Council Club'), undefined);
  assert.equal(asked, 0);
  assert.deepEqual(world.viewAs!(players[0]!, 'Indarys Manor'), { charId: players[1]!.charId, readOnly: true }, 'a guest sees the owner\'s');
  assert.ok(asked > 0);
});

test('the same key as the long way, over random facts, parties, places and stronghold quests', async (t) => {
  const { server, clients, players } = await party(t, ['Ann', 'Ben', 'Cid', 'Dot']);
  const world = server.world as unknown as World;
  let seed = 1022;
  const rnd = (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
  const cells = ['-2,-9', '-1,-9', '5,5', 'Indarys Manor', 'Rethan Manor', 'Balmora, Council Club'];
  // What it was before: every step for every cell.
  const long = (p: Player, cellKey: string): string | undefined => {
    const v = strongholds.onCellView!(server.api, { id: p.id, name: p.name, rank: p.rank }, cellKey) as { hostId: number } | undefined;
    const host = v ? server.roster.get(v.hostId) : undefined;
    const charId = (host && !host.system ? host.charId : undefined) ?? world.partyWorld!(p, cellKey) ?? p.charId;
    return world.playerPhaseKey!(charId, cellKey);
  };
  const seen = new Map<string, number>();
  for (let step = 0; step < 400; step++) {
    const i = rnd(4), p = players[i]!;
    const what = rnd(6);
    if (what === 0) { const to = cells[rnd(3) === 0 ? rnd(cells.length) : rnd(2)]!; clients[i]!.sendCellChange(to, 0, 0, 0); await clients[i]!.waitUntil(() => p.cellKey === to, `${p.name} in ${to}`); }
    else if (what === 1) server.phaseFacts.set(p.charId, cells[rnd(cells.length)]!, `c:${rnd(3) + 1}:0`, { t: rnd(2) ? 'dead' : 'disabled' });
    else if (what === 2) server.phaseFacts.clear(p.charId, cells[rnd(cells.length)]!, `c:${rnd(3) + 1}:0`);
    else if (what === 3) server.playerStore.update(p.charId, (d) => { (d.journal ??= {})[['HR_Stronghold', 'HH_Stronghold', 'HT_AttackRethan'][rnd(3)]!] = [0, 10, 100][rnd(3)]!; });
    else if (what === 4 && !server.social.partyMembers(p.accountKey).some((m) => m !== p.accountKey)) {
      const to = (i + 1 + rnd(3)) % 4;
      clients[to]!.inbox.events.length = 0;
      clients[i]!.sendEvent('PartyInvite', { name: players[to]!.name });
      const got = await Promise.race([clients[to]!.waitEvent('PartyInviteReceived').then(() => true), new Promise((r) => setTimeout(() => r(false), 60))]);
      if (got) { clients[to]!.sendEvent('PartyAccept', { acct: p.accountKey }); await new Promise((r) => setTimeout(r, 20)); }
    } else if (what === 5 && rnd(10) === 0) { clients[i]!.sendEvent('PartyLeave', {}); await new Promise((r) => setTimeout(r, 20)); }
    for (const q of players) for (const c of cells) {
      const now = world.viewerPhaseKey(q, c);
      assert.equal(now, long(q, c), `step ${step}: ${q.name} in ${c}`);
      const owner = now === undefined ? 'base' : now === world.playerPhaseKey!(q.charId, c) ? 'own' : 'other';
      seen.set(owner, (seen.get(owner) ?? 0) + 1);
    }
  }
  t.diagnostic(JSON.stringify([...seen]));
  assert.ok(['base', 'own', 'other'].every((k) => (seen.get(k) ?? 0) > 50), `all three kinds came up: ${JSON.stringify([...seen])}`);
});

test('a cell name is parsed once, and what is remembered stays bounded', () => {
  const parse = (k: string): { x: number; y: number } | null => { const m = /^(-?\d+),(-?\d+)$/.exec(k); return m ? { x: parseInt(m[1]!, 10), y: parseInt(m[2]!, 10) } : null; };
  for (const k of ['0,0', '-2,-9', '-0,5', '12,-34', '1,2,3', ' 1,2', '1, 2', 'Balmora', '', 'constructor', '007,1', '99999999999,1']) {
    for (let again = 0; again < 2; again++) assert.deepEqual(parseExterior(k), parse(k), k);
    const e = parse(k), want: string[] = [];
    if (e) for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (dx || dy) want.push(`${e.x + dx},${e.y + dy}`);
    assert.deepEqual(cellsAround(k), want, k);
  }
  assert.equal(parseExterior('-2,-9'), parseExterior('-2,-9'), 'the same object');
  for (let i = 0; i < CELL_MEMO_MAX * 2 + 10; i++) { parseExterior(`${i},7`); cellsAround(`${i},7`); strongholdAt(`Room ${i}`); }
  assert.deepEqual(parseExterior('5,7'), { x: 5, y: 7 });
  assert.equal(cellsVisible('5,7', '6,8'), true);
  assert.equal(cellsVisible('5,7', '7,8'), false);
  assert.equal(strongholdAt('Indarys Manor')?.quest, 'hr_stronghold');
});

test('a counter with one label or none counts as before, and still refuses the wrong labels', () => {
  const one = new Counter('t_one', 'h', ['kind']), none = new Counter('t_none', 'h', []), two = new Counter('t_two', 'h', ['a', 'b']);
  const hist = new Histogram('t_hist', 'h', ['kind'], [1, 10]);
  for (const [l, n] of [[{ kind: 'x' }, 2], [{ kind: 'y' }, 3], [{ kind: 'x' }, 5], [{ other: 'x' }, 7], [{}, 7], [{ kind: 'x', other: 'y' }, 7]] as [Record<string, string>, number][]) { one.inc(l, n); hist.observe(l, n); }
  none.inc({}, 4); none.inc(); none.inc({ kind: 'x' }, 9);
  two.inc({ a: '1', b: '2' }, 3); two.inc({ b: '2', a: '1' }, 4); two.inc({ a: '1' }, 9);
  assert.deepEqual([one.get({ kind: 'x' }), one.get({ kind: 'y' }), one.get({ other: 'x' }), none.get(), two.get({ a: '1', b: '2' })], [7, 3, undefined, 5, 7]);
  assert.equal(one.toText(), '# HELP t_one h\n# TYPE t_one counter\nt_one{kind="x"} 7\nt_one{kind="y"} 3\n');
  assert.ok(hist.toText().includes('t_hist_sum{kind="x"} 7') && hist.toText().includes('t_hist_count{kind="y"} 1'));
});
