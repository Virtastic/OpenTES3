// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1620, the other half: THE FRIEND WHO WAS NOT PAID WITH THE CREDIT CAN STILL HAND THEIRS IN. Two friends each have Tarer's
// book (MS_Apologies) or Odral's forged deed (HH_ReplaceDocs). The leader hands theirs in; the friend is credited with the stage and keeps
// their own. Then the friend talks to the same person, by the lines of the retail files and with the topics they were told and no others: at
// once, on a new page, or when the quest is finished for both and the party is over. They are paid once, and the leader no more.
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
type Talk = { npc?: string; topic?: string; cell?: string; pos?: number[]; choices?: { n: number }[] };
interface Bot { ok: boolean; result: string; topics: string[] }
const bot = (c: ModelClient): Bot => JSON.parse(String((c as unknown as { state: Record<string, string> }).state['bot'])) as Bot;

const HANDS = [
  { quest: 'ms_apologies', begin: 1, fetch: 5, stage: 10, after: 100, thing: 'bk_aedra_tarer_unique', pays: { p_cure_common_unique: 1, p_levitation_e: 1 } },
  { quest: 'hh_replacedocs', from: 10, stage: 50, thing: 'bk_landdeedfake_hhrd', pays: { 'amulet of domination': 1 } },
  { quest: 'hh_replacedocs', from: 10, stage: 55, thing: 'bk_landdeedfake_hhrd', pays: { 'murdrum ring': 1 } },
] as { quest: string; begin?: number; fetch?: number; from?: number; stage: number; after?: number; thing: string; pays: Record<string, number> }[];

test('finding 1620: a friend with their own copy hands it in after the credit, by the lines of the game, and is paid once', { skip, timeout: 900_000 }, async (t) => {
  let tables = process.env.OMW_TEST_TABLES;
  if (!tables) {
    tables = tmpDataDir();
    execFileSync('sh', [fileURLToPath(new URL('../tools/build-tables.sh', import.meta.url)), MW!, tables], { stdio: 'ignore' });
  }
  const libs = await loadLibs(), plans = libs.plans.buildPlans(CONTENT.map((f) => join(MW!, f)), {}).plans as Plan[];
  const world: World & { close(): Promise<void> } = await openWorld(plans, MW!, tables, { libs, realChecks: true, scriptClasses: true });
  const who = (c: ModelClient) => world.server.roster.get(c.playerId)!;
  const packOf = (c: ModelClient, id: string): number => (world.server.playerStore.getCached(c.charId)?.inventory ?? []).reduce((n, i) => n + (lc(i.id) === id ? i.n : 0), 0);
  const stageOf = (c: ModelClient, q: string): number => Object.entries(world.server.playerStore.getCached(c.charId)?.journal ?? {}).find(([k]) => lc(k) === q)?.[1] ?? -1;
  const awake = (...cs: ModelClient[]): void => { for (const c of cs) who(c).lastInputAt = who(c).lastActivityAt = Date.now(); };
  const goTo = async (c: ModelClient, s: Talk): Promise<void> => { await c.go(s.cell!, s.pos as [number, number, number]); await until(() => lc(who(c).cellKey) === lc(c.cell), `${c.name} in ${s.cell}`); awake(c); };
  /** The talk of a plan's step, by a page that is taught nothing: undefined, or what the game answers instead. */
  const talk = async (c: ModelClient, s: Talk): Promise<string | undefined> => {
    await goTo(c, s);
    await c.cmd(`bot:talk:${lc(s.npc)}`);
    if (!bot(c).ok) return `talk: ${bot(c).result}`;
    if (s.topic) await c.cmd(`bot:topic:${lc(s.topic)}`);
    let why = bot(c).ok ? undefined : `topic: ${bot(c).result}`;
    for (const ch of why ? [] : s.choices ?? []) { await c.cmd(`bot:choice:${ch.n}`); if (!bot(c).ok) { why = `choice: ${bot(c).result}`; break; } }
    await c.cmd('bot:bye');
    return why;
  };
  let n = 0;
  try {
    for (const h of HANDS) for (const when of ['at once', 'on a new page', 'when the party is over'] as const) await t.test(`${h.quest} ${h.stage}, ${when}`, async () => {
      const plan = plans.find((p) => lc(p.id) === h.quest)!, at = (stage: number): Talk => plan.steps.find((s) => s.stage === stage) as Talk;
      const id = ++n, lead = await ModelClient.join(world, `handlead${id}`);
      let mate = await ModelClient.join(world, `handmate${id}`);
      const all = [lead, mate];
      try {
        lead.untaught = mate.untaught = true;
        world.server.social.partyInvite(who(lead), who(mate).accountKey);
        world.server.social.partyAccept(who(mate), who(lead).accountKey);
        if (h.begin !== undefined) { // nobody is credited with a quest they have not begun: the friend has asked Tarer too, and left it there
          assert.equal(await talk(mate, at(h.begin)), undefined, 'the friend begins the quest');
          assert.equal(await talk(lead, at(h.fetch!)), undefined, 'the leader agrees to go');
          await until(() => all.every((c) => stageOf(c, h.quest) === h.fetch), `both at ${h.fetch}`);
        }
        if (h.from !== undefined) for (const c of all) { await c.cmd(`quest:${h.quest}:${h.from}`); await c.cmd(`give:${h.thing}`); }
        await until(() => all.every((c) => packOf(c, h.thing) === 1), 'each has one');
        const topic = lc(at(h.stage).topic);
        if (h.from !== undefined) for (const c of all) { c.untaught = false; await c.cmd(`topic:${topic}`); c.untaught = true; } // Odral's errand began before this test
        await goTo(mate, at(h.stage));
        assert.equal(await talk(lead, at(h.stage)), undefined, 'the leader hands theirs in');
        await until(() => stageOf(mate, h.quest) === h.stage, 'the friend is credited');
        await nap(300);
        const pays = (c: ModelClient): Record<string, number> => Object.fromEntries(Object.keys(h.pays).map((i) => [i, packOf(c, i)]));
        const none = Object.fromEntries(Object.keys(h.pays).map((i) => [i, 0]));
        assert.deepEqual([pays(lead), packOf(lead, h.thing)], [h.pays, 0], 'the leader is paid');
        assert.deepEqual([pays(mate), packOf(mate, h.thing)], [none, 1], 'the friend has theirs still, and no pay yet');
        if (when === 'when the party is over') {
          if (h.after !== undefined) {
            await goTo(mate, at(h.after)); // the friend comes along, and the quest is over for both
            assert.equal(await talk(lead, at(h.after)), undefined, `the leader at ${h.after}`);
            await until(() => all.every((c) => stageOf(c, h.quest) === h.after), `both at ${h.after}`);
          }
          world.server.social.partyLeave(who(mate).accountKey);
        }
        if (when !== 'at once') {
          const was = mate;
          was.close(); await was.tc.closed;
          mate = await ModelClient.join(world, was.name, true);
          await mate.cameBack(was);
          mate.untaught = true;
          all[1] = mate;
        }
        const had = pays(lead);
        assert.equal(await talk(mate, at(h.stage)), undefined, 'the friend hands theirs in');
        await until(() => packOf(mate, h.thing) === 0, 'it is handed in');
        await nap(300);
        assert.deepEqual(pays(mate), h.pays, 'and paid, once');
        assert.deepEqual(pays(lead), had, 'the leader has no more than before');
        assert.notEqual(await talk(mate, at(h.stage)), undefined, 'asked again there is nothing');
        await nap(200);
        assert.deepEqual(pays(mate), h.pays, 'still once');
        t.diagnostic(`${h.quest} ${h.stage}, ${when}: the friend stood at ${stageOf(mate, h.quest)}`);
      } finally { for (const c of all) c.close(); }
    });
  } finally { await world.close(); }
});
