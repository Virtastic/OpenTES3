// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1622: THE ORACLE'S THANKS WERE LOST BY A FRIEND NOBODY HAD SENT. Lalatia sends a player to free Adusamsi (IC27_Oracle 1).
// Adusamsi says goodbye in three ways: IC27_Oracle_A 40 to whoever was sent, 45 to one who has the ice blade besides, 50 to whoever nobody
// sent. From 50 on Lalatia goes on to the next errand, without thanks or ring. A friend nobody had sent gave Adusamsi the ring, the one who
// was sent stood beside them and was credited with 50. Now 50 is the writer's own (SLIP_STAGES), and the one who was sent gives a ring too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDataDir } from './helpers';
import { CONTENT, MW, skip } from './partydrops';
import { loadLibs, ModelClient, openWorld, type Plan, type World } from '../bots/questmodel';

const lc = (s: unknown): string => String(s ?? '').toLowerCase();
const nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean, what: string): Promise<void> => { for (const end = Date.now() + 8_000; !ok(); await nap(10)) if (Date.now() > end) throw new Error(`timed out: ${what}`); };
type Talk = { npc?: string; cell?: string; pos?: number[]; stage?: number };
const said = (c: ModelClient) => JSON.parse(String((c as unknown as { state: Record<string, string> }).state['bot'])) as { ok: boolean; result: string };

test('finding 1622: whoever the Oracle sent for Adusamsi is thanked, whoever of the party gives the ring', { skip, timeout: 900_000 }, async (t) => {
  let tables = process.env.OMW_TEST_TABLES;
  if (!tables) {
    tables = tmpDataDir();
    execFileSync('sh', [fileURLToPath(new URL('../tools/build-tables.sh', import.meta.url)), MW!, tables], { stdio: 'ignore' });
  }
  const libs = await loadLibs(), plans = libs.plans.buildPlans(CONTENT.map((f) => join(MW!, f)), {}).plans as Plan[];
  const world: World & { close(): Promise<void> } = await openWorld(plans, MW!, tables, { libs, realChecks: true, scriptClasses: true });
  const who = (c: ModelClient) => world.server.roster.get(c.playerId)!;
  const stageOf = (c: ModelClient, q: string): number => Object.entries(world.server.playerStore.getCached(c.charId)?.journal ?? {}).find(([k]) => lc(k) === q)?.[1] ?? -1;
  const rings = (c: ModelClient): number => (world.server.playerStore.getCached(c.charId)?.inventory ?? []).reduce((n, i) => n + (lc(i.id) === 'adusamsi\'s_ring' ? i.n : 0), 0);
  const at = (quest: string, stage: number): Talk => plans.find((p) => lc(p.id) === quest)!.steps.find((s) => s.stage === stage) as Talk;
  const goTo = async (c: ModelClient, s: Talk): Promise<void> => {
    await c.go(s.cell!, s.pos as [number, number, number]);
    await until(() => lc(who(c).cellKey) === lc(c.cell), `${c.name} in ${s.cell}`);
    who(c).lastInputAt = who(c).lastActivityAt = Date.now();
  };
  const talk = async (c: ModelClient, s: Talk): Promise<string> => { await goTo(c, s); await c.cmd(`bot:talk:${lc(s.npc)}`); const r = said(c); await c.cmd('bot:bye'); await nap(300); return `${r.ok} ${r.result}`; };
  /** What the two know before, and who has a ring in the pack. The first leads the party. */
  let n = 0;
  const pair = async (sent: [boolean, boolean], ring: [boolean, boolean]): Promise<[ModelClient, ModelClient]> => {
    const id = ++n, two: [ModelClient, ModelClient] = [await ModelClient.join(world, `oraone${id}`), await ModelClient.join(world, `oratwo${id}`)];
    for (const k of [0, 1] as const) {
      const c = two[k];
      for (const q of ['ic0_maran_token:5', 'ic0_stendarr_token:5', 'ic0_septim_token:5', 'ic0_akatosh_token:5', 'ic25_jonhawker:50', 'ic26_amanin:50', 'ic27_oracle_a:10', ...(sent[k] ? ['ic27_oracle:1'] : [])]) await c.cmd(`quest:${q}`);
      await c.cmd('faction:imperial cult:4');
      if (ring[k]) await c.cmd('give:adusamsi\'s_ring');
      await until(() => stageOf(c, 'ic27_oracle_a') === 10 && rings(c) === Number(ring[k]), `${c.name} has met her`);
    }
    world.server.social.partyInvite(who(two[0]), who(two[1]).accountKey);
    world.server.social.partyAccept(who(two[1]), who(two[0]).accountKey);
    await goTo(two[1], ada);
    await goTo(two[0], ada);
    return two;
  };
  const ada = at('ic27_oracle_a', 40), lalatia = at('ic27_oracle', 50);
  /** Lalatia thanks `c` and hands on the ring; asked again, not a second time. */
  const thanked = async (c: ModelClient): Promise<void> => {
    const had = rings(c);
    await talk(c, lalatia);
    assert.deepEqual([stageOf(c, 'ic27_oracle'), rings(c)], [50, had + 1], `${c.name}: her thanks and the ring`);
    await talk(c, lalatia);
    assert.deepEqual([stageOf(c, 'ic27_oracle'), rings(c)], [50, had + 1], `${c.name}: once`);
  };
  const cases: Record<string, () => Promise<ModelClient[]>> = {
    'the one who was sent gives it: the friend is credited': async () => {
      const [a, b] = await pair([true, false], [true, false]);
      await talk(a, ada);
      assert.deepEqual([stageOf(a, 'ic27_oracle_a'), stageOf(b, 'ic27_oracle_a')], [40, 40]);
      await thanked(a);
      return [a, b];
    },
    'both were sent, one gives it: both are thanked': async () => {
      const [a, b] = await pair([true, true], [true, false]);
      await talk(a, ada);
      assert.deepEqual([stageOf(a, 'ic27_oracle_a'), stageOf(b, 'ic27_oracle_a')], [40, 40]);
      for (const c of [a, b]) await thanked(c);
      return [a, b];
    },
    'both were sent, each has a ring: one goodbye, one thanks each': async () => {
      const [a, b] = await pair([true, true], [true, true]);
      await talk(a, ada);
      assert.deepEqual([stageOf(b, 'ic27_oracle_a'), await talk(b, ada)], [40, 'false no-npc'], 'she has gone for both');
      for (const c of [a, b]) await thanked(c);
      return [a, b];
    },
    'the leader was not sent and gives it; the other gives theirs once they are in their own world': async () => {
      const [a, b] = await pair([false, true], [true, true]);
      await talk(a, ada);
      assert.deepEqual([stageOf(a, 'ic27_oracle_a'), stageOf(b, 'ic27_oracle_a')], [50, 10], 'her word to the unsent one is theirs alone');
      const beside = await talk(b, ada);
      t.diagnostic(`beside the leader: ${beside}, ${stageOf(b, 'ic27_oracle_a')}`);
      if (stageOf(b, 'ic27_oracle_a') === 10) {
        world.server.social.partyLeave(who(b).accountKey);
        await nap(500);
        assert.equal(await talk(b, ada), 'true ok', 'she is there in their own world');
      }
      assert.equal(stageOf(b, 'ic27_oracle_a'), 40);
      await thanked(b);
      return [a, b];
    },
    'the leader was sent, the other one gives it first; the leader gives theirs': async () => {
      const [a, b] = await pair([true, false], [true, true]);
      await talk(b, ada);
      assert.deepEqual([stageOf(b, 'ic27_oracle_a'), stageOf(a, 'ic27_oracle_a')], [50, 10], 'her word to the unsent one is theirs alone');
      assert.equal(await talk(a, ada), 'true ok', 'she is still there for the leader');
      assert.equal(stageOf(a, 'ic27_oracle_a'), 40);
      await thanked(a);
      return [a, b];
    },
    'nobody was sent: each says it themselves': async () => {
      const [a, b] = await pair([false, false], [true, true]);
      await talk(a, ada);
      assert.deepEqual([stageOf(a, 'ic27_oracle_a'), stageOf(b, 'ic27_oracle_a')], [50, 10]);
      world.server.social.partyLeave(who(b).accountKey);
      await nap(500);
      await talk(b, ada);
      assert.equal(stageOf(b, 'ic27_oracle_a'), 50);
      return [a, b];
    },
    'sent only after the friend had given it: they give theirs and are thanked': async () => {
      const [a, b] = await pair([false, false], [true, true]);
      await talk(a, ada);
      assert.equal(stageOf(b, 'ic27_oracle_a'), 10);
      world.server.social.partyLeave(who(b).accountKey);
      await nap(500);
      await talk(b, at('ic27_oracle', 1));
      assert.equal(stageOf(b, 'ic27_oracle'), 1, 'Lalatia sends them');
      await talk(b, ada);
      assert.equal(stageOf(b, 'ic27_oracle_a'), 40);
      await thanked(b);
      return [a, b];
    },
  };
  try {
    for (const [what, play] of Object.entries(cases)) await t.test(what, async () => { for (const c of await play()) c.close(); });
  } finally { await world.close(); }
});
