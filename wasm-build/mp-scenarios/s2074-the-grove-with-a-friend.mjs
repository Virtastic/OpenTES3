// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2074: THE FOUR SPRIGGANS OF RAVEN ROCK'S GROVE WITH A FRIEND (OT3-1063 finding 2627, CO_10; about 12 minutes, script classes ON).
// Each spriggan counts her deaths in a variable of her own script, on each player's page. On 98b03052f (the quest matrix, two friends,
// blows 1 to 2 s after each rise) two of the four were ordered a third Resurrect by both pages: their count had gone back to 0, and
// CO_10 30 came only by a hook. s2172 plays the grove with one client. Here two friends in a party, no hook for 30, judged:
//   VERDICT 26271  THE COUNT IS KEPT: on both pages each of the four rises twice and no more; each page's script orders exactly two
//                  Resurrects of her (world.script_effect), the server's rescue (15 s after a death, finding 1464) none; and no page sets a
//                  spriggan's script variables back ("revive locals reset").
//                  NOT JUDGED: no rise came later than 1.5 s after the death on either page. The fault lives only there (actors.lua
//                  STATS_REVIVE_GUARD_S): on a quick line the old code passes too. Or a blow never landed and she still stands.
//   VERDICT 26272  THE QUEST GOES ON: CO_10 30 for both, written by the game, if need be after a second round of at most 150 s. 26271
//                  FAIL with 26272 PASS is a delay (more kills), both FAIL is a stop. On the old code with this line her count goes back after every rise.
// THE LINE: the server holds every message so that a round trip takes RTT_MS (OMWMP_NET_DELAY_MS, as in s2022 and s471), the simulator's
//   too: her script's second, page to server to simulator and back = about 1.8 s. No browser throttle: whether that slows the socket is unknown.
// CONTROL: the same file with the same delay on the simulator (server image) before the mend of 2627: 26271 FAIL that names "set back", and
//   lines "AFTER HER DEATH" with rises "(health)" later than 1.5 s. A red without "set back" is another fault, not this control.
//   After the mend: PASS, the rises just as late, "(revive)". "alive on its holder ... stood up" right behind "revive applied" is not the fault.
// PACE: a blow falls when she has stood for 8 s on both screens (12 s the first time); the two strike in turn. When only one of them has
//   seen her standing for 20 s, that one strikes: the log says so.
// Lines "PAGE <name>": what each page's own log says of the four (death taken, revive applied, stood up by her health, variables reset).
// Lines "AFTER HER DEATH": from each death on a page to the next word of a rise there.
//   Both pages' logs (without [gpu] lines) go to harness-out/s2074-<run>/page-a.log and page-b.log, the server's beside them. HARNESS_RETRY=0.
// SEAMS (logged): CO_10 20 and ColonySide 1 for both, toughen, health kept full, hitn: blows, snapto: to each of them.
// IMAGES: engine and peer of the release. RETAIL DATA with Bloodmoon + phase tables + managed peer + TEST_HOOKS. Pinned by
// server/test/s2074plan.test.ts. Unrun at commit time. First written by the release session (ecd10cb33).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOOT, partyUp, realTables, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { STEP, toughen } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { keepFull, maxHp, noDeath } from './_bm2.mjs';
import { noLuaErrors, refsOf, seamGlobal, seamStage, skipWithoutBloodmoon, tablesEnv } from './_solstheim.mjs';
import { stageNow, stageWithin } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';
import { GROVE, QUEST, SPRIGGANS, isRescue } from './s2172-the-grove-that-rises-twice.mjs';

export const managedPeer = true;
/** One round trip on every line; more than this between death and rise is where her health may stand her up (STATS_REVIVE_GUARD_S). */
export const RTT_MS = 400, LATE_MS = 1_500;
export const serverEnv = () => ({ ...tablesEnv(), OMWMP_NET_DELAY_MS: String(RTT_MS) });
export const bootTimeoutMs = 420_000;
export const timeoutMs = 22 * 60_000;
export const PACE = 8_000, FIRST_PACE = 12_000, ALONE = 20_000, PATIENCE = 25_000, EACH = 150_000, ROUND2 = 150_000;
const OUT = join(dirname(dirname(fileURLToPath(import.meta.url))), 'harness-out');

/** What a page's own log says of the four: [{ t (ms of the day), id, what }]. what: death | revive | health | reset. */
export function pageStory(lines) {
  const kinds = [[/OnDeath taken: "([^"]+)"/i, 'death'], [/revive applied(?: \(queued\))?: (\S+)/i, 'revive'], [/actor (\S+) REVIVED \(/i, 'revive'],
    [/actor (\S+) alive on its holder/i, 'health'], [/revive locals reset: "?([^\s"]+)/i, 'reset']];
  const out = [];
  for (const l of lines) {
    const at = /\[(\d\d):(\d\d):(\d\d)\.(\d+)/.exec(l);
    if (!at) continue;
    for (const [re, what] of kinds) {
      const m = re.exec(l), id = m?.[1].toLowerCase();
      if (id && SPRIGGANS.some((s) => s.id === id)) out.push({ t: ((+at[1] * 60 + +at[2]) * 60 + +at[3]) * 1000 + Number(at[4].padEnd(3, '0').slice(0, 3)), id, what });
    }
  }
  return out;
}
/** From each death of `id` to the first word of a rise after it: [{ ms, by }]; a death with no rise is left out. */
export function untilTheRise(story, id) {
  const own = story.filter((x) => x.id === id), out = [];
  own.forEach((x, i) => {
    if (x.what !== 'death') return;
    const next = own.slice(i + 1).find((y) => y.what !== 'reset');
    if (next && next.what !== 'death') out.push({ ms: (next.t - x.t + 86_400_000) % 86_400_000, by: next.what }); // over midnight too
  });
  return out;
}
/** What 26271 says. `four`: [{ id, reached, rows: [{ name, stood, deaths, up }] (one per page), orders: her resurrects of world.script_effect }],
 *  `resets`: ["<id> on <page>"], `rises`: untilTheRise of both pages. { wrong: [..], open: [..] }: wrong = FAIL; else open = NOT JUDGED. */
export function judgeCount({ four, resets, rises }) {
  const wrong = resets.map((r) => `her count was set back: ${r}`), open = [];
  for (const { id, reached, rows, orders } of four) {
    const saved = orders.filter(isRescue).length;
    if (saved) wrong.push(`${id}: the server's rescue had to raise her ${saved} time(s)`);
    const by = rows.map((r) => ({ ...r, n: orders.filter((e) => !isRescue(e) && e.from === r.name).length }));
    for (const r of by) if (r.n > 2 || r.stood > 3) wrong.push(`${id}: ${r.n} Resurrect orders from ${r.name}, who saw her stand ${r.stood} times`);
    if (by.some((r) => r.n > 2 || r.stood > 3)) continue;
    if (!reached) open.push(`${id}: the two never came to her`);
    else if (by.every((r) => r.up)) open.push(`${id}: she still stands on both pages, the last blow did not land`);
    else for (const r of by) if (r.n !== 2 || r.stood !== 3 || r.deaths !== 3) wrong.push(`${id}: ${r.n} Resurrect orders from ${r.name}, not 2; ${r.name} saw her stand ${r.stood} times and fall ${r.deaths} times`);
  }
  if (!rises.some((r) => r.ms > LATE_MS)) open.push(`no rise came later than ${LATE_MS / 1000} s after the death on either page: the old code passes here too`);
  return { wrong, open };
}
/** Who strikes now: 0, 1 or -1 (nobody). `s` = for each page how long she has stood (ms, -1: she does not), `turn` whose turn it is. */
export function striker(s, turn, pace, sinceBlow) {
  if (sinceBlow < pace) return -1;
  if (s.every((ms) => ms >= pace)) return turn;
  return s.some((ms) => ms >= 0 && ms < pace) ? -1 : s.findIndex((ms) => ms >= ALONE);
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: no phase tables (the scanner needs retail data)'); return; }
  if (!ctx.startSimPeer(GROVE)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, {
    26271: 'each of the four rises twice and no more on both pages, also when the word comes late, and her script keeps its count',
    26272: 'CO_10 30 is written by the game for both friends',
  });
  const all = (event) => srvEvents(ctx, event, 1e9), keyOf = (id) => refsOf(GROVE, id)[0];
  const times = [], note = (id, what) => times.push({ t: Date.now(), id, what });
  await v.play(async () => {
    const pages = await v.need('both into the grove', async () => {
      const boot = { ...BOOT, startCell: GROVE };
      ctx.log(`the server holds every message: ${RTT_MS} ms for a round trip, on the pages' lines and on the simulator's`);
      const a = await ctx.launchClient('grove-a', '', boot), b = await ctx.launchClient('grove-b', '', boot);
      for (const c of [a, b]) {
        await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
        await waitClasses(c);
      }
      await partyUp(ctx, a, [[b, 'grove-b']]);
      for (const c of [a, b]) {
        maxHp[c.name] = await toughen(ctx, c, 6);
        await seamGlobal(ctx, c, 'ColonySide', 1, "Falco's side");
      }
      return [a, b];
    });
    const stops = pages.map((c) => keepFull(ctx, c));
    const seen = new Map(); // id -> per page { up, since, stood, deaths }; and the last blow, whose turn it is
    const of = (id) => {
      if (!seen.has(id)) seen.set(id, { reached: false, blow: 0, turn: 0, blows: 0, rows: pages.map(() => ({ up: false, since: Date.now(), stood: 0, deaths: 0 })) });
      return seen.get(id);
    };
    /** Reads her on both pages, notes a change, and strikes her when it is time. */
    const watch = async (id) => {
      const x = of(id), ups = await Promise.all(pages.map((c) => c.eval(standingExpr(id)))), now = Date.now();
      ups.forEach((up, i) => {
        const r = x.rows[i];
        if (r.up === up) return;
        Object.assign(r, { up, since: now, stood: r.stood + (up ? 1 : 0), deaths: r.deaths + (up ? 0 : 1) });
        note(id, `${pages[i].name}: ${up ? 'stands' : 'down'}`);
      });
      const first = id === SPRIGGANS[0].id && x.blows === 0;
      const who = striker(x.rows.map((r) => (r.up ? now - r.since : -1)), x.turn, first ? FIRST_PACE : PACE, now - x.blow);
      if (who >= 0) {
        await pages[who].cmd(`hitn:${id}:900`);
        const split = x.rows.some((r) => !r.up);
        Object.assign(x, { blow: now, turn: 1 - who, blows: x.blows + 1 });
        note(id, `${pages[who].name} strikes, 900${split ? ' (she stands only on this page)' : ''}`);
      }
      return x;
    };
    const go = (at, what) => Promise.all(pages.map((c, i) => snapTo(ctx, c, { ...at, x: at.x + i * 120 }, { cell: GROVE, within: 900, what })));
    try {
      await v.need('the errand', async () => { for (const c of pages) await seamStage(ctx, c, QUEST, 20, "Falco's errand"); });
      const threeTimes = async ({ id, at }) => {
        await go(at, id);
        let x = of(id);
        x.reached = true;
        for (const c of pages) await c.waitFor(standingExpr(id), 60_000, `${c.name}: ${id} never stood there (after the one before her)`);
        x = await watch(id);
        for (const until = Date.now() + EACH; Date.now() < until; await ctx.sleep(400)) {
          x = await watch(id);
          if (x.rows.every((r) => !r.up && Date.now() - r.since > (r.deaths >= 3 ? 8_000 : PATIENCE))) break;
          if (x.rows.some((r) => r.stood > 3)) break; // a third rise: shown, and on the old code it never ends
        }
        ctx.log(`${id}: ${x.rows.map((r, i) => `${pages[i].name} saw her stand ${r.stood} times and fall ${r.deaths} times`).join(', ')}; ${x.blows} blows`);
      };
      for (const s of SPRIGGANS) await threeTimes(s).catch((e) => ctx.log(`${s.id}: ${String(e.message).split('\n')[0].slice(0, 300)}`));
      const reads = () => Promise.all(pages.map(async (c) => Number(await stageNow(c, QUEST)))), t2 = Date.now();
      const before = [...seen.values()].reduce((n, x) => n + x.blows, 0);
      for (; Date.now() - t2 < ROUND2 && (await reads()).some((n) => !(n >= 30)); await ctx.sleep(400)) {
        for (const s of SPRIGGANS) {
          const was = of(s.id).rows.some((r) => r.up), x = await watch(s.id);
          if (!was && x.rows.some((r) => r.up)) await go(s.at, s.id).catch(() => {});
        }
      }
      ctx.log(`the second round: ${[...seen.values()].reduce((n, x) => n + x.blows, 0) - before} blows in ${Math.round((Date.now() - t2) / 1000)} s, ${QUEST} reads ${(await reads()).join(' and ')}`);
      const at30 = await Promise.all(pages.map((c) => stageWithin(c, QUEST, 30, STEP))), now = (await reads()).join(' and ');
      const left = SPRIGGANS.filter((s) => !of(s.id).reached || of(s.id).rows.every((r) => r.up && r.stood <= 3)).map((s) => s.id);
      if (at30.every(Boolean)) v.ok(26272, 'CO_10 30 for both');
      else if (left.length) v.skip(26272, `${QUEST} reads ${now}, but the two never came to ${left.join(', ')}, or the last blow there did not land`);
      else v.fail(26272, `${QUEST} reads ${now}, not 30 for both, also after the second round`);
      const stories = pages.map((c) => pageStory(c.logMatches(/bm_spriggan_co/i)));
      const { wrong, open } = judgeCount({
        four: SPRIGGANS.map(({ id }) => ({ id, reached: of(id).reached, rows: of(id).rows.map((r, i) => ({ ...r, name: pages[i].name })),
          orders: all('world.script_effect').filter((e) => e.kind === 'resurrect' && e.key === keyOf(id)) })),
        resets: stories.flatMap((st, i) => st.filter((e) => e.what === 'reset').map((e) => `${e.id} on ${pages[i].name}`)),
        rises: stories.flatMap((st) => SPRIGGANS.flatMap(({ id }) => untilTheRise(st, id))),
      });
      if (wrong.length) v.fail(26271, [...wrong, ...open].join('; '));
      else if (open.length) v.skip(26271, open.join('; '));
      else v.ok(26271, 'two orders from each page for each of the four, no count set back, and at least one rise came late');
      for (const c of pages) noDeath(ctx, c.name, 'in the grove');
    } finally {
      for (const stop of stops) await stop();
      for (const { id } of SPRIGGANS) {
        for (const e of all('world.script_effect')) if (e.kind === 'resurrect' && e.key === keyOf(id)) times.push({ t: Date.parse(e.ts), id, what: `server: a Resurrect order (${isRescue(e) ? 'the rescue' : 'her script'})` });
        for (const e of all('phase.risen')) if ((e.refKey ?? e.key) === keyOf(id)) times.push({ t: Date.parse(e.ts), id, what: 'server: rises' });
      }
      for (const x of times.sort((p, q) => p.t - q.t)) ctx.log(`TIME ${new Date(x.t).toISOString().slice(11, 23)} ${x.id.slice(-3)} ${x.what}`);
      for (const c of pages) {
        const story = pageStory(c.logMatches(/bm_spriggan_co/i));
        for (const e of story) ctx.log(`PAGE ${c.name} ${new Date(e.t).toISOString().slice(11, 23)} ${e.id.slice(-3)} ${e.what}`);
        for (const { id } of SPRIGGANS) ctx.log(`AFTER HER DEATH ${c.name} ${id}: ${untilTheRise(story, id).map((r) => `${(r.ms / 1000).toFixed(2)} s (${r.by})`).join(', ') || 'no rise'}`);
      }
      try {
        const dir = join(OUT, `s2074-${ctx.runId}`);
        mkdirSync(dir, { recursive: true });
        pages.forEach((c, i) => writeFileSync(join(dir, `page-${'ab'[i]}.log`), c.logMatches(/^(?!\[log\] \[gpu\])/).join('\n')));
        writeFileSync(join(dir, 'server.log'), String(ctx.serverLogTail(1e9)));
      } catch (e) { ctx.log(`the logs were not kept: ${e.message}`); }
    }
    for (const c of pages) noLuaErrors(c);
  });
  ctx.log('PASS: two friends felled the grove three times over, every count was kept, and Raven Rock goes on for both');
}
