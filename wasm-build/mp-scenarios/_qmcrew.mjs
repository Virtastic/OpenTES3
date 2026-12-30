// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// THE CREW OF THE FAST QUEST MATRIX: several characters in one world, each on its own bundle of
// quests, playing s710's steps (playStep, unchanged). Used by s2073 with real browsers and by
// server/bots/questmodel.ts with protocol clients that answer by the retail dialogue rules, so the
// crew's own logic runs over all 772 plans on the CPU before a browser sees it.
// _qmfast.mjs has the decisions (what first, who with whom, what a result means); this file has the
// people, the clock and the files. QUESTBOT.md "The fast matrix".
import * as fs from 'node:fs';
import { join } from 'node:path';
import { DeathTally, SeatPlay, actorsOf, comesAlong, countedShort, creditedIn, deadly, diedPrivately, fell, logExcerpt, needs, nextBundle, pack, paidAlike, stepPlace, readResults, gpuNotes, keepGpu, saveAttempt, severalOf, sharedVictims, strays, waitAt, webgpuFailed, webgpuLine, worst } from './_qmfast.mjs';
import { keepAliveHp, questOf, splitWhy, stepPassed } from './_qmrun.mjs';
import { Blocked, PACE, goTo, pageSays, playStep, verdictOf } from './s710-quest-matrix.mjs';
import { closeAll, countOf, stageOf } from './_dialogue.mjs';

const IO = { ...fs, join };
const W = { key: 'w', code: 'KeyW', keyCode: 87 };
/** Where nothing of a quest happens: Seyda Neen, s710's own START. */
const HOME = { cell: '-2,-9', pos: [-12288, -69632, 77] };
/** While a character waits nobody else looks after it (s710's keepAlive runs inside a step only). */
async function heal(c) {
  const hp = keepAliveHp(await c.eval('window.omw.state.selfStats||""').catch(() => ''));
  if (hp !== null) await c.cmd(`sethp:${hp}`, 10_000).catch(() => {});
}
const valueIn = (j, quest) => Number(Object.entries(j ?? {}).find(([q]) => q.toLowerCase() === quest)?.[1] ?? NaN);
const whereIs = async (c) => { try { const d = JSON.parse(String(await c.eval('JSON.stringify({ c: String(window.omw.state.cell || "").toLowerCase(), p: window.omw.state.pose || "null" })'))), p = JSON.parse(d.p); return { cell: d.c, pos: p && [p.x, p.y, p.z].map(Math.round) }; } catch { return null; } };
/** Are both in one room? Waits up to `ms` for it. Whoever is on the way out of it is not in it (`qmGoing`: bm_skaalattack 30, the friend's
 *  page still named the hall they were leaving, and the first wolf counted for the leader alone); whoever has only just come in is given a
 *  moment, for the page knows its new room before the server does. */
async function inOneRoom(c, o, sleep, ms) {
  for (let end = Date.now() + ms, looks = 0, waited = false; ; await sleep(100)) {
    const same = !o.qmGoing && (await whereIs(o))?.cell === (await whereIs(c))?.cell && !o.qmGoing;
    looks = same ? looks + 1 : 0;
    if (same && (!waited || looks >= 8)) return true;
    if (Date.now() > end) return same;
    waited = true;
  }
}
/** The leader does not strike or speak before the friend has come after them into the room: whoever is a door behind has no share
 *  in a death or a stage (finding 693: the server is right; fg_rathunt's rats are in two rooms). Returns what puts `c` back. */
export function waitsFor(c, o, sleep, { ms = 25_000, say = () => {} } = {}) {
  const own = Object.hasOwn(c, 'cmd'), cmd = c.cmd;
  let alone = false;
  c.cmd = async (line, ...rest) => {
    if (!alone && /^(?:hitn|hitnfat|castspellat|activate|bot:(?:talk|topic|choice)):/.test(String(line))) {
      alone = !(await inOneRoom(c, o, sleep, ms));
      if (alone) say(`${o.name} did not come after ${c.name} in ${ms / 1000} s: this step goes on without them`);
    }
    return cmd.call(c, line, ...rest);
  };
  return () => { if (own) c.cmd = cmd; else delete c.cmd; };
}
/** Of the seams of steps a character was credited with, those they have not and the other, `o`, still has: each once. */
async function lacking(c, o, seams) {
  if (!seams.length) return [];
  const read = async (key) => { try { return JSON.parse(String(await c.eval(`window.omw.state.${key}||"{}"`))) ?? {}; } catch { return {}; } };
  const j = await read('journalEngine'), g = await read('globalVars'), out = new Map();
  for (const s of seams) {
    if (s.k === 'item' && (s.id === 'gold_001' || (await countOf(c, s.id).catch(() => 0)) >= (s.total ?? s.n ?? 1))) continue;
    if (s.k === 'item' && !(await countOf(o, s.id).catch(() => 0))) continue; // a line has taken it since (the airship captain's journal)
    if (s.k === 'journal' && valueIn(j, String(s.quest).toLowerCase()) >= s.value) continue;
    if (s.k === 'global' && valueIn(g, String(s.name).toLowerCase()) === s.value) continue;
    out.set(`${s.k} ${s.id ?? s.quest ?? s.name ?? s.npc}`, s);
  }
  return [...out.values()];
}
/** A shared victim stands again after 2 game hours: 4 minutes at the game's 30-fold clock. */
export const STANDS_AGAIN_MS = 245_000;
/** ... and at once for somebody there whose own quest still asks for that death (finding 1470: 4 s after it, on a 2 s pass).
 *  The one a step behind is that somebody, so nobody waits longer: if it lies there still, that is the finding, and the
 *  step's own wait (s710 awaitSharedReset) goes on until the 2 hours are over and says so in its row. */
export const RISES_MS = 8_000;
/** What only a dead or stuck browser says: the character is given up, not the plan. */
const GONE = /could not be moved from "|Target closed|Session closed|WebSocket|page (?:was )?(?:closed|crashed)|MAIN THREAD IS BLOCKED|no answer from the browser|tab was killed|net::ERR|Protocol error/i;
// A page that lives and does not follow: a seam or a trip that timed out. Three plans went to one such character
// (qm-s132 on fa9f1157): the next plan gets a new one.
const STUCK = /timeout.*(?:\bseam\b|\bmoved from ")/is;
/** The longest time, over 2 s, the server says its event loop was blocked in this piece of its log; 0 for none. */
export const stalledMs = (text) => Math.max(0, ...[...String(text).matchAll(/"server\.loop_stalled"[^\n]*?"lateMs":(\d+)/g)].map((m) => Number(m[1])).filter((n) => n > 2_000));

/** What a launch says when the picture is not drawn by what the run asked for. A software adapter is the
 *  machine's fault, not a plan's: the run stops at once. A fallback stops it too when no browser has come up
 *  right yet; later it is one more browser that did not come up. A browser that changes renderer while it plays
 *  gives its plan back unjudged ("webgpu" in its file, with what the page said, _qmfast.mjs gpuNotes); three
 *  plans in a row, with none played to its end between them, stop the run. */
const SOFTWARE = /software (?:adapter|one)|no Vulkan ICD|software GL/i;
const WRONG = /fell back to|made no renderer decision|chose webgpu|HARNESS_GPU=\w+ but/i;
export const stopsTheRun = (message, upBefore) => SOFTWARE.test(message) || (!upBefore && WRONG.test(message));

/** Where a character is, twice a second while it plays a step, until its page leaves WebGPU: the reload
 *  takes the page's own word for it away. */
function follow(c) {
  const seen = [];
  const read = async () => {
    const d = JSON.parse(String(await c.eval('JSON.stringify({ c: window.omw.state.cell || "", p: window.omw.state.pose || "null", r: (window.__omwRenderer || {}).chosen || "" })')));
    const p = JSON.parse(d.p), pos = p && [p.x, p.y, p.z].map(Math.round);
    if (!d.c || d.r === 'webgl2') return;
    const last = seen.at(-1);
    if (last && last.cell === d.c && String(last.pos) === String(pos)) last.t = Date.now(); else seen.push({ cell: d.c, pos, t: Date.now() });
    if (seen.length > 8) seen.shift();
  };
  const timer = setInterval(() => { read().catch(() => {}); }, 500);
  timer.unref?.();
  read().catch(() => {});
  return { seen, timer };
}

/** Memory another browser may use, in GB (the machine's, inside a container too). */
export function availableGB(read = () => fs.readFileSync('/proc/meminfo', 'utf8')) {
  try { return Number(/MemAvailable:\s+(\d+)/.exec(read())?.[1]) / 1048576; } catch { return Infinity; }
}

/**
 * Play `plans` until all are done or the time is up.
 *   ctx      the harness's ctx (log, sleep, serverLogSince or serverLogTail)
 *   launch   async (label) -> a joined client (cmd, eval, waitFor, close, name)
 *   foot     quest-foot.mjs's footprints; cells: the plans' cells
 *   dir      where the result files go: <dir>/<mode>/<plan>.json
 *   check    async (character) -> why its browser is no longer what the run asked for, or null
 *   early    say what became of the first so many plans, so that a void run is seen early
 *   clientGB what one more browser may take; under `minFps` for three plans in a row there is one team fewer
 *   orderOf  the block a plan is played in (tierOf unless given), fill: the blocks that fill up bundles (pack)
 *   classes  'on' or 'off': the script classes, written into each result
 *   travel   s710's goTo, or a test's
 *   mode     solo, pair (two strangers) or party (two friends: `together(chars)` puts them in one party, they go
 *            to each step together, and a stage the server credits to the friend is theirs and no leak)
 *   playOne  s710's playStep, or a test's; standsAgainMs: 2 game hours by the server's clock
 * Resolves { played, leaks, results, seconds }.
 */
export async function runCrew(ctx, { plans, cells, foot, mode = 'solo', seats = 6, minutes = 110, size = 10, dir, launch, tierOf = () => 1, orderOf = tierOf, fill = [], classes, travel = goTo, together = async () => {}, head = '', freeGB = 8, clientGB = 1.5, minFps = 8, check = async () => null, stopAfterFaults = 3, early = 10, log = ctx.log, playOne = playStep, standsAgainMs = STANDS_AGAIN_MS }) {
  const party = mode === 'party', pair = party || mode === 'pair', teams = pair ? Math.max(1, Math.floor(seats / 2)) : Math.max(1, seats), hands = pair ? 2 : 1;
  const t0 = Date.now(), until = t0 + minutes * 60_000;
  let halt = null, up = 0, most = 0, now = 0, teamsNow = teams, lows = 0;
  const changed = new Set(), first = []; // the plans in a row in which a browser left the renderer
  const timeUp = () => halt !== null || Date.now() >= until;
  const results = readResults(dir, mode, IO);
  const solo1 = (p, why) => ({ tier: 0, plans: [p], why, ...actorsOf([p], foot) });
  // What an earlier run left open comes first, each on a character of its own.
  const open = plans.filter((p) => p.steps.length).map((p) => ({ p, n: needs(results.get(p.id)?.attempts) })).filter((x) => x.n);
  const queue = [...open.filter((x) => x.n !== 'first').map((x) => solo1(x.p, x.n)), ...pack(open.filter((x) => x.n === 'first').map((x) => x.p), foot, { size, tierOf: orderOf, fill })];
  log(`crew: ${open.length} of ${plans.length} plans to play (${mode}), ${queue.length} bundles, ${teams} team(s) of ${hands}, ${minutes} min`);

  // The server's log, read once: deaths per character, and the lines since a plan began.
  const tally = new DeathTally();
  let mark = 0;
  const feed = () => { if (!ctx.serverLogSince) return; const r = ctx.serverLogSince(mark); mark = r.mark; tally.feed(r.text); };
  const my = { ...ctx, hopMs: PACE.states ? 200 : undefined, deathsOf: ctx.serverLogSince ? (name) => { feed(); return tally.of(name); } : undefined };
  const logMark = () => ctx.serverLogSince?.(Number.MAX_SAFE_INTEGER).mark ?? 0;
  const logFrom = (m) => (ctx.serverLogSince ? ctx.serverLogSince(m).text : ctx.serverLogTail?.(2_000) ?? '');

  // Browsers start one at a time (the harness queues them); the next team's start while this one plays.
  const ready = [];
  let label = 0, starting = 0, faults = 0;
  const startOne = () => {
    starting++;
    const name = `qm-${party ? 'f' : pair ? 'p' : 's'}${label++}`;
    const p = launch(name).then((c) => { faults = 0; up++; most = Math.max(most, ++now); const close = c.close.bind(c); let gone = false; c.close = () => { if (!gone) { gone = true; now--; } return close(); }; return c; }, (e) => { faults++; if (stopsTheRun(String(e.message), up > 0)) halt ??= String(e.message).split('\n')[0].slice(0, 400); log(`  (${name} did not come up: ${String(e.message).slice(0, 300)})`); return null; });
    p.finally(() => { starting--; });
    ready.push(p);
  };
  const people = async () => {
    const got = [];
    while (got.length < hands) {
      if (halt) throw new Error(`the run stops: ${halt}`);
      if (faults >= stopAfterFaults) throw new Error(`${faults} browsers in a row did not come up: the runner stops`);
      if (!ready.length) startOne();
      const c = await ready.shift();
      if (c) got.push(c);
    }
    return got;
  };
  const prepare = () => { // the next team's browsers, once there is a bundle for them
    while (queue.length > 0 && !timeUp() && ready.length < hands && availableGB() > freeGB + clientGB * hands) startOne();
  };

  const active = [], dead = new Map(), leaks = [], setBy = new Map(); // quest -> { name, at }: who set it last
  let played = 0, credits = 0;
  const others = (name) => new Map([...setBy].filter(([, x]) => x.name !== name && Date.now() - x.at < 120_000).map(([q, x]) => [q, x.name]));

  const save = (st, bundle) => {
    const { plan, a, b } = st;
    const said = (r) => (r.webgpu ? 'webgpu' : verdictOf(r)), row = { ...a, verdict: said(a), ...(b ? { b: { ...b, verdict: said(b) } } : {}) };
    const w = worst(row);
    const attempt = { at: new Date().toISOString(), head, ...(classes ? { classes } : {}), names: st.names, before: st.before, bundle: bundle.why ?? 'bundle', seconds: Math.round((Date.now() - st.t0) / 1000), stepSeconds: st.secs, ...(st.renderer ? { renderer: st.renderer } : {}), ...(st.fps ? { fps: st.fps, browsers: st.browsers } : {}), row, ...(st.leaks.length ? { leaks: st.leaks } : {}), ...(st.notes.length ? { notes: st.notes } : {}), ...(party ? { credits: b.seams.filter((s) => s.startsWith('CREDITED')).length } : {}) };
    if (w.blocked || w.webgpu || st.leaks.length) {
      const step = plan.steps.find((s) => (s.stage ?? s.act) === w.blockedAt);
      attempt.serverLog = logExcerpt(logFrom(st.mark), { names: st.names, words: [plan.id, step?.npc] });
      attempt.clientLog = w.webgpu ? w.webgpu.tail.join('\n') : st.tail;
    }
    const r = saveAttempt(dir, mode, plan, attempt, IO);
    results.set(plan.id, r);
    if (!w.webgpu) played++;
    leaks.push(...st.leaks.map((l) => `${plan.id}: ${l}`));
    const n = needs(r.attempts);
    log(`MATRIX ${row.verdict} ${plan.id} [${plan.kind} ${plan.exp} ${plan.line} planned=${plan.class}]${b ? ` B=${row.b.verdict}` : ''} ${attempt.seconds} s${party ? `, ${attempt.credits} credited` : ''}${st.before.length ? ` after ${st.before.length}` : ' alone'}${w.blocked || w.webgpu ? ` why (${w.by}): ${w.why}` : ''}${n ? ` -> to be played again (${n})` : ''}`);
    if (w.webgpu) {
      log(`WEBGPU ${webgpuLine(plan.id, w)}`);
      for (const x of w.webgpu.trail) log(`    ${x.ago} s before: ${x.cell} ${x.pos?.join(', ') ?? ''}`);
      for (const x of [...w.webgpu.errors, ...w.webgpu.tail]) log(`    | ${x}`);
    }
    if (n) queue.unshift(solo1(plan, n));
    credits += attempt.credits ?? 0;
    if (first.length < early && first.push(w.blocked || w.webgpu ? `${plan.id} ${row.verdict}${row.b ? `/${row.b.verdict}` : ''}: ${String(w.why ?? '').slice(0, 160)}` : null) === early) {
      const bad = first.filter(Boolean);
      log(`FIRST ${early} PLANS: ${early - bad.length} played to the end, ${bad.length} stopped${bad.length ? `: ${bad.join(' | ')}` : ''}${party ? `; ${credits} stages credited to the friend` : ''}`);
      if (party && !credits) halt ??= `not one stage of the first ${early} plans was credited to the friend: the two are no party or never stood together, and the run would prove nothing`;
    }
  };

  /** One team, one bundle. */
  async function play(bundle, chars) {
    const seat = new SeatPlay(bundle.plans, foot, { pair, together: party });
    const book = new Map(); // plan id -> what we know of this attempt
    const journal = chars.map(() => ({}));
    const mine = new Set(bundle.plans.flatMap((p) => [questOf(p).toLowerCase(), ...(foot[p.id]?.sets ?? [])]));
    const readJournal = async (c) => JSON.parse(String(await c.eval('window.omw.state.journalEngine||"{}"')) || '{}');
    for (const [i, c] of chars.entries()) journal[i] = await readJournal(c).catch(() => ({}));
    const saved = new Set();
    // What this character's own count says of each record: the page shows the last one only.
    const kills = chars.map(() => new Map());
    const tally = party ? setInterval(() => chars.forEach((c, i) => void c.eval('window.omw.state.killCountOf||""').then((x) => { const m = /^(.*)=(\d+)$/.exec(String(x)); if (m) kills[i].set(m[1].toLowerCase(), Number(m[2])); }, () => {})), 200) : null;
    let broken = false;

    const doStep = async (t, who) => {
      const { row, step, leader } = t, { plan } = row, c = chars[who], o = chars[1 - who];
      let st = book.get(plan.id);
      if (!st) {
        st = { plan, t0: Date.now(), mark: logMark(), names: [], before: [], secs: [], leaks: [], notes: [], purse: [], extra: [],
          a: { id: plan.id, kind: plan.kind, exp: plan.exp, line: plan.line, planned: plan.class, seams: [], stage: null }, b: pair ? { seams: [], stage: null } : null };
        book.set(plan.id, st);
      }
      const r = leader ? st.a : st.b;
      if (!leader) st.passing = null; // not known yet
      // What the plan before left on this character: a bounty of 1,000 and more has a greeting of its own at nearly
      // everybody (tt_compassion 10 after b8_meetvivec's ordinator, ic1_marshmerrow 1). A new plan starts clean.
      if (r.name !== c.name && seat.rows.some((x) => x.lead !== null && x !== row)) await c.cmd('bounty:0').catch(() => {});
      r.name = c.name;
      if (!st.names.includes(c.name)) st.names.push(c.name);
      const k = row.at[who], from = Date.now(), logAt = logMark();
      const theirs = pair ? await stageOf(o, questOf(plan)).catch(() => null) : null;
      let had = pair ? await stageOf(c, questOf(plan)).catch(() => null) : null;
      if (party && !leader && had !== step.stage && creditedIn(logFrom(st.began?.[k] ?? logAt), c.name, questOf(plan), step.stage)) {
        for (const end = Date.now() + 10_000; had !== step.stage && Date.now() < end; await ctx.sleep(100)) had = await stageOf(c, questOf(plan)).catch(() => null);
      }
      if (party && leader) {
        (st.began ??= {})[k] = logAt;
        // Both stand at the first place of the step before anything is said or struck: who comes after a death has no share in it.
        const spot = (step.seams ?? []).find((s) => s.k === 'dead' && s.cell && s.pos) ?? stepPlace(step) ?? step;
        if (comesAlong(step, k === 0)) {
          await travel(my, c, cells, spot.cell, spot.pos, 0).catch(() => {});
          await inOneRoom(c, o, ctx.sleep, 25_000);
        } else if (k === 0 && deadly(step)) { // nobody beside it: who is near holds the body, and would have to leave first
          for (const end = Date.now() + 25_000; Date.now() < end && (await whereIs(o))?.cell !== HOME.cell;) await ctx.sleep(200);
        }
      }
      // In a party: the friend's step gave this one the stage as well since its own last step (creditParty). It is not played again.
      const credited = party && !leader && had !== null && had === step.stage && had !== (st.last ?? null);
      const past = credited || (pair && stepPassed(had, step)); // an earlier line did this one too: nothing is said or paid now
      const purse = pair && !past ? await countOf(c, 'gold_001').catch(() => null) : null;
      st.passing = credited;
      let blocked = false, clean = true;
      const trail = follow(c);
      const unpaired = party && leader && !row.stopped[1 - who] && comesAlong(step, k === 0) ? waitsFor(c, o, ctx.sleep, { say: (x) => { log(`  (${plan.id} ${step.stage ?? step.act}: ${x})`); st.notes.push(x); } }) : null;
      const several = party && leader ? severalOf(step) : [], countOfKills = (i, id) => kills[i].get(id) ?? 0, hadKills = several.map(([id]) => [countOfKills(0, id), countOfKills(1, id)]);
      try {
        // What the harness put into the other's hands for a credited step (Alen's note, another quest's stage) this one has not:
        // a player fetches it, here it comes with the first step they play themselves.
        if (credited) (st.missed ??= []).push(...(step.seams ?? []).filter((s) => ['item', 'journal', 'global', 'faction', 'dead', 'worn'].includes(s.k)));
        // The page shows the count of the last record that fell only; the friend had their share of an earlier one (Remasa Othril, then a rat).
        const shared = !credited && party && !leader ? (step.seams ?? []).filter((s) => s.k === 'dead' && (kills[who].get(String(s.npc).toLowerCase()) ?? 0) >= (s.n ?? 1)) : [];
        r.seams.push(...shared.map((s) => `SHARED ${s.npc}: died for this character too, with ${o.name}`));
        const need = !credited && party && !leader ? await lacking(c, o, st.missed ?? []) : [];
        if (!credited && !leader) st.missed = [];
        const short = credited && st.purse[k] > 0 ? Math.min(10, Math.ceil(st.purse[k] / 100)) : 0;
        for (let i = 0; i < short; i++) await c.cmd('give:gold_100').catch(() => {}); // the stage is credited, the money is not: a player has some
        const got = credited ? { seams: [`CREDITED ${step.stage} by ${o.name}'s step${short ? `; ${short * 100} gold given, as the step paid the other ${st.purse[k]}` : ''}`] } : await playOne(my, c, cells, plan, need.length || shared.length ? { ...step, seams: [...need, ...(step.seams ?? [])].filter((s) => !shared.includes(s) && !(s.k === 'dead' && (kills[who].get(String(s.npc).toLowerCase()) ?? 0) >= (s.n ?? 1))) } : step, who === 0 ? 0 : Math.PI).catch((e) => {
          // The server's credit came a moment after this step was begun, and the speaker is a stage further on (bm_skaalattack 50).
          if (e instanceof Blocked && party && !leader && creditedIn(logFrom(st.began?.[k] ?? logAt), c.name, questOf(plan), step.stage)) return { seams: [`CREDITED ${step.stage} by ${o.name}'s step, while it was being played`] };
          throw e;
        });
        r.seams.push(...got.seams);
        clean = paidAlike(got.seams);
        r.stage = step.stage ?? r.stage;
        for (const [i, [id, n]] of several.entries()) { // both counts, told by their own pages: a credited step says nothing of them
          for (const end = Date.now() + 5_000; Date.now() < end && Math.min(countOfKills(0, id), countOfKills(1, id)) < n;) await ctx.sleep(200);
          const got2 = [0, 1].map((x) => countOfKills(x, id) - hadKills[i][x]), short2 = countedShort(got2[who], got2[1 - who]);
          log(`KILLS ${plan.id} ${id} A ${countOfKills(0, id)} B ${countOfKills(1, id)} of ${n}${short2 ? `: ${o.name} WAS COUNTED SHORT` : got2[1 - who] > 0 ? '' : got2[who] > 0 ? ': not shared' : ': none fell in this step'}`);
          if (short2) st.short ??= { stage: step.stage, why: `${o.name} counts ${got2[1 - who]} of the ${got2[who]} ${id} that fell with both of them there (GetDeadCount, finding 1645)` };
        }
      } catch (e) {
        const w = splitWhy(e.message);
        // The page's own last lines; the renderer's reports, some kilobytes every five seconds, pushed them out.
        const said = c.logMatches(/^/).filter((l) => !/\[gpu\]/.test(l)).slice(-40).map((l) => String(l).slice(0, 300)), stuck = !(e instanceof Blocked) && STUCK.test(e.message);
        if (said.length || w.tail) st.tail = said.length ? said.join('\n') : w.tail;
        if (c.stuck) st.tail = `${c.stuckWhy ?? c.stuck.split('\n').slice(0, 3).join('\n')}\n${st.tail ?? ''}`; // what the page was doing (stall-evidence.mjs)
        if (!(e instanceof Blocked) && !/\bwindow \w+, conversation/.test(w.why)) w.why += `; the page: ${await pageSays(c)}`;
        // The world stood still for seconds while this step waited for an answer (tt_rilmsshoes 100: 13 s): the plan is played again.
        const still = stalledMs(logFrom(logAt));
        if (still) w.why = `the server's event loop stood still for ${Math.round(still / 100) / 10} s during this step (server.loop_stalled): ${w.why}`;
        Object.assign(r, { blocked: true, blockedAt: step.stage ?? step.act, why: e instanceof Blocked && !still ? w.why : `runner: ${w.why}` });
        blocked = true;
        if (GONE.test(e.message) || stuck) broken = true; else await closeAll(c).catch(() => {});
      }
      unpaired?.();
      clearInterval(trail.timer);
      // What the page's renderer said during this step.
      const gpuSaid = c.logMatches(/\[gpu\]/);
      r.gpu = keepGpu(r.gpu, gpuSaid.slice(c.qmGpuAt ?? 0));
      c.qmGpuAt = gpuSaid.length;
      // The page says it in its console a moment before it reloads: whatever the step stopped at is that then.
      const wrong = webgpuFailed(c) ?? (broken ? null : await check(c).catch(() => null));
      if (wrong) { // the picture's fault, not the plan's
        blocked = broken = true;
        changed.add(plan.id);
        const places = trail.seen.slice(-4), ago = (x) => Math.round((Date.now() - x.t) / 1000);
        const where = places.at(-1) ?? { cell: step.cell ?? '', pos: step.pos };
        delete r.blocked;
        Object.assign(r, { blockedAt: step.stage ?? step.act, why: wrong, webgpu: { ...gpuNotes(c.logMatches(/^/)), at: { cell: where.cell, pos: where.pos }, trail: places.map((x) => ({ cell: x.cell, pos: x.pos, ago: ago(x) })) } });
        if (changed.size >= stopAfterFaults) halt ??= `${changed.size} plans in a row in which a browser left the renderer this run is for (${plan.id} last): ${wrong}`;
        log(`  (${c.name}, ${plan.id}: ${wrong}: this browser goes, the plan is not judged)`);
      }
      st.secs.push([leader ? 'A' : 'B', step.act, Math.round((Date.now() - from) / 100) / 10]);
      if (!broken) {
        // What this step did to the OTHER character of the pair: its journal for the quest must not
        // move while it plays another quest, and the same step must move both purses alike.
        if (pair) {
          const now = await stageOf(o, questOf(plan)).catch(() => theirs);
          if ((now ?? null) !== (theirs ?? null)) {
            const mineNow = await stageOf(c, questOf(plan)).catch(() => null), what = `${c.name}'s step ${step.act} ${step.stage ?? ''} moved ${o.name}'s journal ${theirs ?? null} -> ${now ?? null}`;
            // A stage this step did not give its own player is a script of the other's, come late.
            // One answer may write two stages, and the second be each one's own (the airship's 90, then its reward at 100): the friend has the first.
            if (party && (now === mineNow || creditedIn(logFrom(logAt), o.name, questOf(plan), now))) { /* the server's credit */ }
            else if (now === mineNow || now === step.stage || !(Number(now) > Number(theirs ?? -1))) st.leaks.push(what);
            else st.notes.push(`${what}, while ${c.name}'s own reads ${mineNow ?? null}: a script of ${o.name}'s that came late?`);
          }
          const after = await countOf(c, 'gold_001').catch(() => null);
          if (!blocked && clean && purse !== null && after !== null) {
            const d = after - purse;
            if (st.purse[k] === undefined) { st.purse[k] = d; if (after === 0) (st.poor ??= {})[k] = true; }
            else if (party) { /* the credit, the helper's gold and the share of a body come on top */ }
            // A line that takes more than there is takes what there is.
            else if (st.purse[k] !== null && st.purse[k] !== d && !(Math.min(d, st.purse[k]) < 0 && (after === 0 || st.poor?.[k]))) st.leaks.push(`the same step ${step.act} ${step.stage ?? ''} moved one purse by ${st.purse[k]} and the other by ${d}`);
          } else st.purse[k] = null;
        }
        // And nobody else's quest may arrive in this character's journal.
        const j = await readJournal(c).catch(() => journal[who]);
        // A line that writes another quest's journal writes it for each of the two who hears it. What the first got
        // at this step, and the other had not got with it, is the other's own when it comes at the same step.
        const partner = pair ? await readJournal(o).catch(() => null) : null, first = st.extra[k] ?? [];
        for (const s of strays(journal[who], j, mine, others(c.name))) {
          const same = first.some((x) => x.quest === s.quest && x.to === s.to);
          const spill = !party && partner !== null && !same && valueIn(partner, s.quest) === s.to && valueIn(journal[1 - who], s.quest) !== s.to;
          if (pair && !same) (st.extra[k] ??= []).push(...(spill ? [] : [{ quest: s.quest, to: s.to }]));
          if (spill) st.leaks.push(`${c.name}'s step ${step.act} ${step.stage ?? ''} moved ${s.quest} to ${s.to} in ${o.name}'s journal too`);
          if (s.leakFrom && !same && !(party && s.leakFrom === o.name)) st.leaks.push(`${c.name}'s journal ${s.quest} moved ${s.from} -> ${s.to}, a quest ${s.leakFrom} was playing`);
          else st.notes.push(`${c.name}'s journal ${s.quest} moved ${s.from} -> ${s.to}: no line of this bundle is known to write it`);
        }
        for (const [q, v] of Object.entries(j)) if (Number(journal[who][q]) !== Number(v)) setBy.set(q.toLowerCase(), { name: c.name, at: Date.now() });
        journal[who] = j;
      }
      // A victim whose death is everybody's: nobody else can use the body until it stands again. One that died as
      // this character's own copy leaves nobody waiting, and a step that was passed over killed nobody.
      const died = past ? [] : sharedVictims(step, foot[plan.id]), said = died.length ? logFrom(logAt) : '';
      const killed = died.filter((n) => !diedPrivately(said, n) && !(blocked && said && !fell(said, n)));
      for (const n of killed) dead.set(n, Date.now() + standsAgainMs);
      const friendAt = party ? await stageOf(o, questOf(plan)).catch(() => null) : null, friendHasIt = party && friendAt !== null && Number(friendAt) >= step.stage;
      if (!leader && !broken) st.last = await stageOf(c, questOf(plan)).catch(() => null);
      // Whose quest has not begun is not known to want it: the whole time then.
      const asked = plan.steps.slice(0, k).some((s) => s.stage !== undefined) || (step.seams ?? []).some((s) => s.k === 'journal');
      const wait = asked ? Math.min(RISES_MS, standsAgainMs) : standsAgainMs;
      if (leader && killed.length) (st.fell ??= {})[k] = logAt; // it may stand up before the second's step begins
      const rose = !leader && died.length ? logFrom(st.fell?.[k] ?? logAt) : '';
      if (rose) r.seams.push(...died.filter((n) => rose.split('\n').some((l) => l.includes('"world.wanted_rises"') && l.toLowerCase().includes(`"refid":"${n}"`))).map((n) => `ROSE ${n}: for this character's quest, after the other's kill (finding 1470)`));
      const over = seat.finish(t, who, { blocked, readyAt: killed.length && leader && pair && !friendHasIt && !row.stopped[1 - who] ? Date.now() + wait : 0 });
      // Every other plan these characters have begun, also the one the pair's other half leads meanwhile (OT3-2186).
      st.before = seat.rows.filter((r) => r.lead !== null && r !== row).map((r) => r.plan.id);
      if (over && st.short && !st.b.blocked) Object.assign(st.b, { blocked: true, blockedAt: st.short.stage, why: st.short.why });
      if (over && !broken) changed.clear();
      if (over || (blocked && broken)) {
        st.renderer = c.renderer?.tag;
        st.fps = broken ? 0 : Math.round(Number(await c.eval('window.__fps||0').catch(() => 0)) || 0);
        st.browsers = now;
        if (st.fps) lows = st.fps < minFps ? lows + 1 : 0;
        if (lows >= 3 && teamsNow > 1) { teamsNow--; lows = 0; log(`  (${st.fps} fps with ${now} browsers, under ${minFps} for three plans in a row: ${teamsNow} team(s) from now on)`); }
      }
      if (over || (blocked && broken)) { saved.add(plan.id); save(st, bundle); } // a plan the other half of a lost pair was in the middle of is not over: it goes back
    };

    const act = async (who) => {
      const go = async (...to) => { const c = chars[who]; c.qmGoing = true; try { return await travel(my, c, cells, ...to, who ? Math.PI : 0); } finally { c.qmGoing = false; } };
      let ahead = null, with_ = '', healed = 0, stirred = 0;
      while (!seat.over && !broken && !halt) {
        const late = timeUp() && seat.rows.every((r) => r.lead === null || r.done);
        if (late || Date.now() > until + 15 * 60_000) return;
        const t = timeUp() && !seat.rows.some((r) => r.lead !== null && !r.done && seat.who(r) === who) ? null : seat.turn(who);
        if (t) { ahead = null; await doStep(t, who); continue; }
        // Nothing to do until the other is done, or until a body stands again: not in the room the step is played in
        // (OT3-898), and nowhere where waiting would begin the next step too early (waitAt).
        const parked = (r) => r.busy === null && r.readyAt > Date.now() && seat.who(r) === 1 - who;
        // The step they play together comes first: with another plan parked, the friend went home for it and back again at every turn.
        const theirs = party ? seat.rows.find((r) => r.busy === 1 - who && !r.stopped[who] && r.at[who] === r.at[1 - who]) : null, step = theirs?.plan.steps[theirs.at[who]];
        const mineNext = pair && !step ? seat.rows.find((r) => r.lead !== null && !r.done && (r.busy === 1 - who || parked(r)) && !r.stopped[who] && r.at[who] > r.at[1 - who]) : null;
        if (mineNext && party && book.get(mineNext.plan.id)?.passing === null) { await ctx.sleep(100); continue; }
        if (mineNext && ahead !== mineNext) {
          ahead = mineNext;
          const { steps } = mineNext.plan, next = steps[mineNext.at[who]], their = steps[mineNext.at[1 - who]], withUs = !deadly(their) && [their, next].some((s) => s && (s.escort || s.follows || s.follower || s.beside || s.led));
          // What was not credited the friend plays alone: together they see the world of the one who leads the party, where the
          // victim is dead by now, or the speaker gone (Bedal Alen, warned, has left). A companion is fetched again by the next step.
          const where = party && !withUs && !book.get(mineNext.plan.id)?.passing ? 'home' : waitAt(steps[mineNext.at[who] - 1], next, { parked: parked(mineNext) });
          const spot = where === 'next' ? next : where === 'home' ? HOME : null;
          if (spot) await go(spot.cell, spot.pos).catch(() => {});
        }
        // They go together: where the step is, and before that wherever the other goes for it (a victim in another cell).
        if (step && comesAlong(step, theirs.at[who] === 0)) {
          const at = await whereIs(chars[1 - who]), its = stepPlace(step), place = at?.cell && at.pos ? at : { cell: String(its.cell).toLowerCase(), pos: its.pos };
          if (ahead !== step || (place.cell !== with_ && place.cell !== HOME.cell)) {
            const first = ahead !== step && (step.seams ?? []).every((s) => !s.cell || !s.pos), to = first ? { cell: its.cell, pos: its.pos } : place;
            ahead = step; with_ = String(to.cell).toLowerCase();
            if ((await whereIs(chars[who]))?.cell !== with_) await go(to.cell, to.pos).catch((e) => log(`  (${theirs.plan.id} ${step.stage ?? step.act}: ${chars[who].name} could not come to "${to.cell}": ${String(e.message).slice(0, 300)})`));
          }
        }
        if (step && theirs.at[who] === 0 && deadly(step) && ahead !== step) { ahead = step; if ((await whereIs(chars[who]))?.cell !== HOME.cell) await go(HOME.cell, HOME.pos).catch(() => {}); }
        // Party credit asks for a friend at the keyboard within 5 minutes (quests.ts PARTY_CREDIT_AFK_MS): a real key, now and then.
        if (party && Date.now() - stirred > 90_000) { stirred = Date.now(); await chars[who].keyHold?.(W, 250).catch(() => {}); }
        if (Date.now() - healed > 1_000) { healed = Date.now(); await heal(chars[who]); }
        await ctx.sleep(seat.rows.some((r) => r.busy !== null) ? 100 : 1_000);
      }
    };
    await Promise.all(chars.map((_, i) => act(i))).finally(() => clearInterval(tally));
    // What a lost browser left goes back to the queue, to new characters; what the end of the time
    // left has no file yet, and the next run finds it.
    const left = bundle.plans.filter((p) => !saved.has(p.id));
    if (left.length && broken && !timeUp()) queue.unshift({ ...bundle, plans: left, ...actorsOf(left, foot) });
    return { broken };
  }

  const team = async (i) => {
    for (;;) {
      if (timeUp() || i >= teamsNow) return;
      if (i > 0 && availableGB() < freeGB + clientGB * hands) { await ctx.sleep(5_000); if (!queue.length && !active.length) return; continue; }
      const pick = nextBundle(queue, active, dead, Date.now());
      if (pick.at < 0) { if (!queue.length && !active.length) return; await ctx.sleep(1_000); continue; }
      const [bundle] = queue.splice(pick.at, 1);
      active.push(bundle);
      let chars = [];
      try {
        chars = await people();
        prepare();
        if (timeUp()) return;
        if (party) await together(chars);
        const from = Date.now();
        await play(bundle, chars);
        const fps = await chars[0].eval('window.__fps||0').catch(() => 0);
        log(`  (team ${i}: ${bundle.plans.length} plans in ${Math.round((Date.now() - from) / 1000)} s, ${chars.map((c) => c.name).join(' and ')}, ${fps} fps, ${Math.round(availableGB())} GB free; ${queue.length} bundles left)`);
      } finally {
        active.splice(active.indexOf(bundle), 1);
        for (const c of chars) c.close();
      }
    }
  };
  const ends = await Promise.allSettled(Array.from({ length: teams }, (_, i) => team(i)));
  for (const p of ready) p.then((c) => c?.close(), () => {});
  for (const e of ends) if (e.status === 'rejected') log(`  (a team stopped: ${e.reason?.stack ?? e.reason})`);
  return { halt, most, played, leaks, results, seconds: Math.round((Date.now() - t0) / 1000), failed: ends.filter((e) => e.status === 'rejected').map((e) => String(e.reason?.message ?? e.reason)) };
}
