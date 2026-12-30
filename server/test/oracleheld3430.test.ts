// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3430 (finding 1622): AWAY WHEN LALATIA SENT THE LEADER. Back beside the leader at Adusamsi's, the friend was credited with the goodbye (IC27_Oracle_A 40), and
// to whoever has that before being sent Lalatia never speaks of the errand. With [rules] partyHoldSteps the step waits, and the friend must then be able to play the
// errand from end to end: beside a leader who is past it, and in their own world. The retail files, the real server, modelled clients.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDataDir } from './helpers';
import { CONTENT, MW, skip } from './partydrops';
import { loadLibs, ModelClient, openWorld, type Plan } from '../bots/questmodel';

const lc = (s: unknown): string => String(s ?? '').toLowerCase();
const nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean, what: string, ms = 8_000): Promise<void> => { for (const end = Date.now() + ms; !ok(); await nap(10)) if (Date.now() > end) throw new Error(`timed out: ${what}`); };
type Talk = { npc?: string; cell?: string; pos?: number[]; stage?: number };
const ADA = 'adusamsi assurnarairan', RING = 'adusamsi\'s_ring';

test('OT3-3430: a friend the Oracle has not sent plays the errand after the leader', { skip, timeout: 1_800_000 }, async (t) => {
  let tables = process.env.OMW_TEST_TABLES;
  if (!tables) {
    tables = tmpDataDir();
    execFileSync('sh', [fileURLToPath(new URL('../tools/build-tables.sh', import.meta.url)), MW!, tables], { stdio: 'ignore' });
  }
  const libs = await loadLibs(), plans = libs.plans.buildPlans(CONTENT.map((f) => join(MW!, f)), {}).plans as Plan[];
  const at = (quest: string, stage: number): Talk => plans.find((p) => lc(p.id) === quest)!.steps.find((s) => s.stage === stage) as Talk;
  const ada = at('ic27_oracle_a', 40), sends = at('ic27_oracle', 1), thanks = at('ic27_oracle', 50);
  for (const partyTarget of ['leader', 'story'] as const) {
    const world = await openWorld(plans, MW!, tables, { libs, realChecks: true, scriptClasses: true, rules: { partyHoldSteps: true, partyTarget } });
    const who = (c: ModelClient) => world.server.roster.get(c.playerId)!;
    const doc = (c: ModelClient) => world.server.playerStore.getCached(c.charId);
    const stageOf = (c: ModelClient, q: string): number => Object.entries(doc(c)?.journal ?? {}).find(([k]) => lc(k) === q)?.[1] ?? -1;
    const rings = (c: ModelClient): number => (doc(c)?.inventory ?? []).reduce((n, i) => n + (lc(i.id) === RING ? i.n : 0), 0);
    const home = (world.data.at.get(ADA) ?? []).find((p) => p.refKey)!;
    const gone = (c: ModelClient): boolean => Object.values(doc(c)?.facts ?? {}).some((refs) => refs[home.refKey!] !== undefined);
    const goTo = async (c: ModelClient, s: Talk): Promise<void> => {
      await c.go(s.cell!, s.pos as [number, number, number]);
      await until(() => lc(who(c).cellKey) === lc(c.cell), `${c.name} in ${s.cell}`);
      who(c).lastInputAt = who(c).lastActivityAt = Date.now();
    };
    const talk = async (c: ModelClient, s: Talk): Promise<string> => {
      await goTo(c, s); await c.cmd(`bot:talk:${lc(s.npc)}`);
      const r = JSON.parse(String((c as unknown as { state: Record<string, string> }).state['bot'])) as { ok: boolean; result: string };
      await c.cmd('bot:bye'); await nap(300);
      return `${r.ok} ${r.result}`;
    };
    let n = 0;
    /** Both have met Adusamsi and have a ring; only the leader was sent. The leader gives theirs, and is thanked with the friend beside them. */
    const pair = async (hiddenFirst: boolean): Promise<[ModelClient, ModelClient]> => {
      const id = ++n, two: [ModelClient, ModelClient] = [await ModelClient.join(world, `helda${id}`), await ModelClient.join(world, `heldb${id}`)], [a, b] = two;
      for (const c of two) {
        for (const q of ['ic0_maran_token:5', 'ic0_stendarr_token:5', 'ic0_septim_token:5', 'ic0_akatosh_token:5', 'ic25_jonhawker:50', 'ic26_amanin:50', 'ic27_oracle_a:10', ...(c === a ? ['ic27_oracle:1'] : [])]) await c.cmd(`quest:${q}`);
        await c.cmd('faction:imperial cult:4');
        await c.cmd(`give:${RING}`);
        await until(() => stageOf(c, 'ic27_oracle_a') === 10 && rings(c) === 1, `${c.name} has met her`);
      }
      world.server.social.partyInvite(who(a), who(b).accountKey);
      world.server.social.partyAccept(who(b), who(a).accountKey);
      await goTo(b, ada);
      await goTo(a, ada);
      if (hiddenFirst) { // the page says that she is gone before it says the step
        const [, index, contentFile] = home.refKey!.split(':');
        a.tc.sendEvent('ObjectEnabled', { ref: { __refnum: { index: Number(index), contentFile: Number(contentFile) } }, cellKey: who(a).cellKey, enabled: false, script: `@dialogue:${ADA}` });
        await until(() => gone(a), 'gone for the leader');
        await a.cmd('quest:ic27_oracle_a:40');
      } else await talk(a, ada);
      await until(() => stageOf(a, 'ic27_oracle_a') === 40, 'the leader has served her');
      await nap(300);
      assert.deepEqual([stageOf(b, 'ic27_oracle_a'), rings(b), gone(b)], [10, 1, false], 'nothing of it is the friend\'s');
      await goTo(b, thanks);
      await talk(a, thanks); await talk(a, thanks);
      assert.deepEqual([stageOf(a, 'ic27_oracle'), stageOf(a, 'ic28_urjorad')], [50, 1], 'the leader is thanked and sent on');
      assert.deepEqual([stageOf(b, 'ic27_oracle'), stageOf(b, 'ic28_urjorad')], [-1, -1]);
      return two;
    };
    /** The rest of the errand for `b`, who stands beside `a` or not. */
    const played = async (a: ModelClient, b: ModelClient, beside: boolean): Promise<void> => {
      if (!beside) await goTo(a, ada);
      await talk(b, sends);
      assert.equal(stageOf(b, 'ic27_oracle'), 1, 'Lalatia sends them');
      if (beside) await goTo(a, ada); else await goTo(a, thanks);
      await goTo(b, ada);
      if (beside && partyTarget === 'leader') {
        await nap(2_500);
        assert.equal(await talk(b, ada), 'false no-npc', 'in the leader\'s world she is gone');
        assert.equal(stageOf(b, 'ic27_oracle_a'), 10);
        await goTo(a, thanks);
      }
      await until(() => world.server.partyPhase.worldOf(who(b), who(b).cellKey!) === b.charId, 'their own world', 20_000);
      await nap(300);
      assert.equal(await talk(b, ada), 'true ok', 'she stands there');
      assert.deepEqual([stageOf(b, 'ic27_oracle_a'), rings(b)], [40, 0]);
      await talk(b, thanks);
      assert.deepEqual([stageOf(b, 'ic27_oracle'), rings(b)], [50, 1], 'thanked, with the ring');
      await talk(b, thanks);
      assert.equal(stageOf(b, 'ic28_urjorad'), 1, 'and the line goes on');
    };
    try {
      for (const hiddenFirst of [false, true]) for (const beside of [true, false]) {
        await t.test(`partyTarget "${partyTarget}", ${beside ? 'beside the leader' : 'alone'}${hiddenFirst ? ', her going said first' : ''}`, async () => {
          const [a, b] = await pair(hiddenFirst);
          await played(a, b, beside);
          a.close(); b.close();
        });
      }
    } finally { await world.close(); }
  }
});
