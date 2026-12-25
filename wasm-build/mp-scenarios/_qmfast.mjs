// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// THE FAST QUEST MATRIX, the parts that need no harness (s2073 plays with them; the report tool
// _qmreport.mjs and server/bots/questmodel.ts read the same results). QUESTBOT.md "The fast matrix".
// Pinned by server/test/qm-fast.test.ts.
//
// Where the time of the slow matrix goes (s710, one new character per plan; f8a771dc, 128 plans):
// 32% is browsers starting (128 x 15.5 s solo, 256 x 15.7 s pair), and about half of the rest is
// fixed sleeps; one browser (or two) is all the machine carries at a time. What changes here:
//   bundles   one character plays about ten plans that cannot feel each other
//             (server/tools/quest-foot.mjs judges every pair from the game data)
//   crew      several characters in the one world at once, each on its own quests
//   states    a wait ends when the state is there
//   results   one file per plan, so a run can stop at any minute and go on later
// and what does not: every plan is still played by the same step code, through the same clicks, and
// a plan that fails in company is played again by a new character that has done nothing else.

// ---- WHAT TO PLAY FIRST ----------------------------------------------------------------------

/** The quest rows of the audit tables (docs/quest-audit/*.md): quest id -> { fixed: [finding or
 *  defect numbers], unrun } . A row counts when its first cell is one quest id. */
export function parseAudit(texts) {
  const out = new Map();
  for (const text of texts) for (const line of String(text).split('\n')) {
    const id = /^\|\s*`?([a-z0-9]+_[\w' -]*?|[a-z]{2,}\d*_[\w'-]+)`?\s*(?:\([^)]*\))?\s*\|/i.exec(line)?.[1]?.trim().toLowerCase();
    if (!id) continue;
    const row = out.get(id) ?? out.set(id, { fixed: [], unrun: false }).get(id);
    for (const m of line.matchAll(/\b(?:fixed|defects?|findings?)\s+((?:\d{2,4}(?:\s*(?:,|and|\+)\s*)?)+)/gi)) for (const n of m[1].match(/\d{2,4}/g) ?? []) if (!row.fixed.includes(Number(n))) row.fixed.push(Number(n));
    if (/\bunrun\b|never run|needs a run/i.test(line)) row.unrun = true;
  }
  return out;
}

/** Why a plan's code changed since the last full matrix run (2026-12-04): what the plan needs, and
 *  the server or engine part that carries it (`git log --since=2026-12-04`, 800 commits). */
export const CHURN = [
  ['kill', (p) => p.steps.some((s) => s.act === 'kill' || (s.seams ?? []).some((x) => x.k === 'dead')), 'deaths and their credit (worldstate.ts, 68 commits)'],
  ['escort', (p) => p.steps.some((s) => s.escort || s.follower), 'escorts (escort.ts, fork.ts)'],
  ['script', (p) => p.steps.some((s) => s.act === 'script'), 'quest scripts (global.lua, scan-quests.mjs, 85 commits)'],
];

/** Which tier a plan plays in, 1 first, and why. `ran`: did a matrix run play it before 2026-12-04? */
export function priorityOf(plan, audit, ran) {
  // Another ending of a quest whose own plan comes earlier (quest-plans.mjs otherWays): last.
  if (plan.quest) return { tier: 5, why: [`another way through ${plan.quest}`] };
  const row = audit.get(String(plan.id).toLowerCase());
  const why = [];
  if (row?.fixed.length) why.push(`fixed ${row.fixed.join(', ')}`);
  for (const [, test, what] of CHURN) if ((plan.steps ?? []).length && test(plan)) why.push(what);
  const changed = why.length > 0;
  if (!ran) why.unshift('never played by the matrix');
  return { tier: changed && !ran ? 1 : !ran ? 2 : changed ? 3 : 4, why };
}

// ---- TWO CHARACTERS: WHAT TO PLAY FIRST, AND WHERE ONE WAITS FOR THE OTHER ---------------------

/** What can go wrong only when a second character plays the same step, the riskiest first: a pair run
 *  plays the plans in this order and can be cut at any plan. A plan belongs to the first block it fits. */
export const PAIR_BLOCKS = [
  [1, 'one body for two: the victim is everybody\'s and must stand up for the second'],
  [2, 'somebody comes along: escorts, followers, a speaker who waits for them'],
  [3, 'a death of one\'s own: private fights, copies a quest set down, counted deaths'],
  [4, 'once only: greetings that open by themselves, chests, bodies, places that change'],
  [5, 'scripts that ask who is there, and people a quest switches on and off'],
  [6, 'things to carry or wear: keys, books, unique items'],
  [7, 'talk only'],
  [8, 'stopped alone in this folder already: the pair would stop there too'],
];
export function pairBlock(plan, foot, stoppedAlone = false) {
  if (stoppedAlone) return 8;
  const steps = plan.steps ?? [], seams = steps.flatMap((s) => s.seams ?? []), any = (f) => steps.some(f), has = (...k) => seams.some((m) => k.includes(m.k));
  if ((foot[plan.id]?.kills ?? []).some((k) => k.shared)) return 1;
  if (any((s) => s.escort || s.follows || s.follower || s.beside || s.led)) return 2;
  if (any((s) => s.act === 'kill' || s.falls) || has('dead')) return 3;
  if (any((s) => s.forced || s.firstTalk || s.helloGreets || s.forceGreets || s.spots || s.laid || s.oneOf) || has('put', 'talk')) return 4;
  if (any((s) => s.act === 'script' || s.enableable) || has('local', 'global', 'hour')) return 5;
  return has('item', 'worn', 'clothes', 'soul') ? 6 : 7;
}

const lower = (x) => String(x ?? '').toLowerCase();
/** Does a talk open, a fight begin or somebody's place change just because a character arrives there? */
const stirs = (s) => s.act !== 'talk' || !!(s.forced || s.firstTalk || s.helloGreets || s.forceGreets || s.spots || s.pcCell)
  || (s.seams ?? []).some((m) => ['journal', 'faction', 'vampire', 'dead', 'talk', 'put', 'global', 'hour'].includes(m.k));
/** Where a character waits while the other plays the step it has just done (OT3-898: not in that room):
 *    'next'  the place of its next step, where it goes anyway
 *    'home'  the start town: its next step begins with something that must come before the arrival (a stage, a
 *            taught topic, a rank), or with a fight, and a greeting that is said once would be spent
 *    null    where it stands: the last step, the same place, a script that wants it here, or people who came along
 *  `parked`: nobody plays, the body has to stand again first; nobody waits minutes in a lair. */
export function waitAt(step, next, { parked = false } = {}) {
  const withUs = [step, next].some((s) => s && (s.escort || s.follows || s.follower || s.beside || s.led));
  if (!next) return parked && !withUs ? 'home' : null;
  if (next.act !== 'talk' && next.act !== 'kill') return parked && !withUs && next.act === 'hook' ? 'home' : null;
  if (!next.cell || !Array.isArray(next.pos)) return null;
  const same = !!step?.cell && lower(step.cell) === lower(next.cell);
  if (withUs) return same || next.forced || next.firstTalk || next.helloGreets || next.forceGreets ? null : 'next';
  if (parked && (same || stirs(next))) return 'home';
  if (same) return null;
  return stirs(next) ? 'home' : 'next';
}

/** Where a step is played. A script step names no place of its own: it is where the first one has to die for it, or the thing
 *  or person is that its script waits for. One that only asks who comes near has none: the friend would set it off. */
export const stepPlace = (step) => [step, (step?.seams ?? []).find((s) => s.k === 'dead'), step?.falls?.[0], step?.reach?.touch || step?.reach?.strike ? step.reach : null]
  .find((x) => x?.cell && Array.isArray(x.pos)) ?? null;
/** A friend in the party goes along to the step the other plays, and is credited there or plays it after: not
 *  where somebody speaks to whoever arrives, or waits at one of several places, and not to a death that begins the
 *  quest: the friend has no quest to be credited in, and stands before a body that is not theirs (finding 1180). */
export const comesAlong = (step, begins = false) => !!stepPlace(step) && !(begins && deadly(step))
  && !(step.forced || step.firstTalk || step.helloGreets || step.forceGreets || step.spots);
/** Does somebody have to die for this step? */
export const deadly = (step) => step?.act === 'kill' || !!step?.falls || !!step?.reach?.strike?.dead || (step?.seams ?? []).some((s) => s.k === 'dead');
/** Did the server credit `name` with this stage (quests.ts creditParty)? Its line is there before the page knows. */
export const creditedIn = (text, name, quest, stage) => String(text ?? '').split('\n').some((l) => l.includes('"quest.party_credit"')
  && l.includes(`"to":${JSON.stringify(name)}`) && l.includes(`"index":${stage},`) && lower(/"questId":"([^"]*)"/.exec(l)?.[1]) === lower(quest));

/** Was this victim's death the character's own? The server says so for a copy in its phase
 *  (phase.phase_copy_death) and for a private fight (phase.fork_killed): nobody waits for that body. */
export function diedPrivately(text, npc) {
  const id = lower(npc);
  return String(text ?? '').split('\n').some((l) => (l.includes('"phase.phase_copy_death"') && lower(/"recordId":"([^"]*)"/.exec(l)?.[1]) === id)
    || (l.includes('"phase.fork_killed"') && lower(/"refId":"([^"]*)"/.exec(l)?.[1]) === id));
}
/** Did the server count this record's death at all? A step that stopped before the blow killed nobody. */
export const fell = (text, npc) => String(text ?? '').split('\n').some((l) => l.includes('"world.kill"') && lower(/"refId":"([^"]*)"/.exec(l)?.[1]) === lower(npc));
/** The victims of a step whose body is everybody's. */
export const sharedVictims = (step, footOfPlan) => {
  const shared = new Set((footOfPlan?.kills ?? []).filter((x) => x.shared).map((x) => x.npc));
  return [...new Set([step.act === 'kill' ? step.npc : null, ...(step.seams ?? []).filter((s) => s.k === 'dead').map((s) => s.npc), ...(step.falls ?? []).map((v) => v.npc)])].filter((n) => n && shared.has(n));
};
/** Both characters played the step the same way, so it must have paid both alike: not when a death, another
 *  line or another ending came between, or the body had paid one of them. */
export const paidAlike = (seams) => !seams.some((s) => /^(?:DIED|BACK|TOUGHENED|OTHER )|the kill brought it|had not paid it/.test(s));

// ---- BUNDLES: PLANS ONE CHARACTER CAN PLAY ONE AFTER ANOTHER ---------------------------------

const placeOf = (p) => String((p.steps ?? []).find((s) => s.cell)?.cell ?? '');
/** May `next` come after `prev` on one character? */
export const mayFollow = (foot, prev, next) => !foot[prev]?.last && !foot[next]?.clash?.[prev];
/** May two plans be under way at once on one character (either order)? */
export const mayMix = (foot, a, b) => mayFollow(foot, a, b) && mayFollow(foot, b, a);

/** Put plans together: at most `size` plans and `steps` steps to a character, plans of one place
 *  side by side, no plan after one it would feel. Plans keep their tier: a bundle is of one tier.
 *  `fill`: tiers whose plans also fill up the bundles of the tiers before them. An escort ends its bundle, so
 *  53 of them need 46; browsers start one at a time, and a start costs more than five plans of plain talk. */
export function pack(plans, foot, { size = 10, steps = 40, tierOf = () => 1, fill = [] } = {}) {
  const out = [], taken = new Set();
  const tiers = [...new Set(plans.map(tierOf))].sort((a, b) => a - b);
  for (const tier of tiers) {
    const mine = plans.filter((p) => tierOf(p) === tier && !taken.has(p.id))
      .sort((a, b) => Number(!!foot[a.id]?.last) - Number(!!foot[b.id]?.last) || placeOf(a).localeCompare(placeOf(b)) || a.id.localeCompare(b.id));
    const open = [];
    for (const p of mine) {
      const n = (p.steps ?? []).length;
      const at = (b) => { // where it fits in the bundle's order, or -1
        if (b.plans.length >= size || b.steps + n > steps) return -1;
        for (let i = b.plans.length; i >= 0; i--) {
          if (b.plans.slice(0, i).every((q) => mayFollow(foot, q.id, p.id)) && b.plans.slice(i).every((q) => mayFollow(foot, p.id, q.id))) return i;
        }
        return -1;
      };
      let best = null;
      for (const b of open) {
        const i = at(b);
        if (i < 0) continue;
        const near = b.plans.some((q) => placeOf(q) === placeOf(p)) ? 1 : 0;
        if (!best || near > best.near || (near === best.near && b.steps < best.b.steps)) best = { b, i, near };
      }
      if (best) { best.b.plans.splice(best.i, 0, p); best.b.steps += n; } else open.push({ plans: [p], steps: n });
    }
    for (const p of plans.filter((q) => fill.includes(tierOf(q)) && tierOf(q) > tier && !foot[q.id]?.last && !taken.has(q.id))) {
      const n = (p.steps ?? []).length;
      const b = open.filter((x) => x.plans.length < size && x.steps + n <= steps && x.plans.every((q) => mayMix(foot, q.id, p.id) || (foot[q.id]?.last && mayFollow(foot, p.id, q.id)))).sort((x, y) => x.steps - y.steps)[0];
      if (b) { b.plans.unshift(p); b.steps += n; taken.add(p.id); }
    }
    for (const b of open) out.push({ tier, plans: b.plans, ...actorsOf(b.plans, foot) });
  }
  return out;
}

/** The actors a bundle stands beside, and the ones whose death it makes everybody's. */
export function actorsOf(plans, foot) {
  const needs = new Set(), shared = new Set();
  for (const p of plans) { for (const n of foot[p.id]?.needs ?? []) needs.add(n); for (const k of foot[p.id]?.kills ?? []) if (k.shared) shared.add(k.npc); }
  return { needs, shared };
}

/** Which waiting bundle a free seat takes: the first whose people nobody else is using. A shared
 *  victim (Fight 80 or more) is one body for the whole world: no other seat may need it while it is
 *  being killed, nor until it stands again (`dead`: actor -> when, in ms). A speaker two bundles
 *  both need is avoided while there is another choice. { at, wakeAt }: at -1 = wait. */
export function nextBundle(queue, active, dead, now) {
  const meets = (a, b) => { for (const x of a) if (b.has(x)) return true; return false; };
  let soft = -1, wakeAt = Infinity;
  for (const [i, b] of queue.entries()) {
    const waits = [...b.needs].map((n) => dead.get(n) ?? 0).filter((t) => t > now);
    if (waits.length) { wakeAt = Math.min(wakeAt, Math.max(...waits)); continue; }
    if (active.some((x) => meets(b.shared, x.needs) || meets(x.shared, b.needs))) continue;
    if (!active.some((x) => meets(b.needs, x.needs))) return { at: i, wakeAt: now };
    if (soft < 0) soft = i;
  }
  return { at: soft, wakeAt };
}

// ---- ONE CHARACTER'S (OR TWO CHARACTERS') WAY THROUGH A BUNDLE ---------------------------------

/** Two friends see the world of the one who leads the party (character 0), so that one goes first where it matters: when the
 *  harness gives whoever goes first another quest's stage or shows them somebody (who is not in the leader's world otherwise:
 *  Hannat, Wulf, finding 2090), and when a
 *  plan begins with a death (the friend's private kill lies dead before the leader for some seconds). */
export const leaderFirst = (plan) => deadly(plan.steps[0]) || plan.steps.some((s) => s.enableable || (s.seams ?? []).some((x) => x.k === 'journal'));

/** The plans of a bundle as the seat plays them. Each plan has a leader and, in pair mode, a
 *  follower one step behind, who plays the same step after the leader (as s710 does). Two plans are
 *  under way at once, one led by each, so nobody stands and waits: `turn(who)` gives the next step
 *  of a character, or null when it must wait for the other. */
export class SeatPlay {
  constructor(plans, foot, { pair = false, together = false, now = () => Date.now() } = {}) {
    Object.assign(this, { foot, pair, together, now }); // together: a party, one plan at a time
    this.rows = plans.map((plan) => ({ plan, lead: null, at: [0, 0], stopped: [false, false], busy: null, readyAt: 0, done: false }));
  }
  who(row) { // whose turn it is in this plan (0 or 1), or null when it is over
    const n = row.plan.steps.length;
    const l = row.lead ?? 0, f = 1 - l;
    const more = (w) => !row.stopped[w] && row.at[w] < n;
    if (!this.pair) return more(l) ? l : null;
    if (more(l) && (row.at[l] <= row.at[f] || !more(f))) return l;
    return more(f) ? f : null;
  }
  /** { row, step, leader } for character `who`, or null. Marks it taken: call `finish` after it. */
  turn(who) {
    const now = this.now();
    const open = this.rows.filter((r) => r.lead !== null && !r.done);
    for (const r of open) if (r.busy === null && r.readyAt <= now && this.who(r) === who) return this.take(r, who);
    if (open.filter((r) => r.readyAt <= now).length >= (this.pair && !this.together ? 2 : 1)) return null;
    for (const [i, r] of this.rows.entries()) {
      if (r.lead !== null || (this.together && who === 1 && leaderFirst(r.plan))) continue;
      if (this.rows.slice(0, i).every((q) => q.done || mayMix(this.foot, q.plan.id, r.plan.id)) && open.every((q) => mayMix(this.foot, q.plan.id, r.plan.id))) { r.lead = who; return this.take(r, who); }
    }
    return null;
  }
  take(row, who) { row.busy = who; return { row, step: row.plan.steps[row.at[who]], leader: row.lead === who }; }
  /** After the step: `blocked` ends the plan for that character; `readyAt`: the other's same step
   *  can only be played from then on (a shared body that must stand again). */
  finish({ row }, who, { blocked = false, readyAt = 0 } = {}) {
    row.at[who]++;
    row.busy = null;
    if (blocked) row.stopped[who] = true;
    row.readyAt = readyAt;
    if (this.who(row) === null) row.done = true;
    return row.done;
  }
  get over() { return this.rows.every((r) => r.done); }
  /** When a parked plan goes on, if nothing else is left to do. */
  get wakeAt() { return Math.min(...this.rows.filter((r) => !r.done).map((r) => r.readyAt)); }
}

// ---- WHAT A RESULT MEANS ------------------------------------------------------------------------

/** The machine, the browser or the harness, not the game. */
const INFRA = /moved from "[^"]*" to "|Target closed|Session closed|WebSocket|page (?:was )?(?:closed|crashed)|MAIN THREAD IS BLOCKED|no answer from the browser|never became healthy|ECONN|Protocol error|CDP|tab was killed|journal synced|the peer holds the start cell|net::ERR|no ref to run a script line|stopped by the time box/i;
export const isRunnerFault = (row) => !!row?.blocked && (/^runner:/.test(row.why ?? '') || INFRA.test(row.why ?? ''));

// ---- A BROWSER THAT LEFT WEBGPU: a fault of the picture, never of the quest ----------------------

/** Did this character's browser leave the renderer? (Rows written before 2026-12-23 say it in words only.) */
export const leftWebgpu = (row) => !!row?.webgpu || /^runner: webgpu-\w+: the client fell back to/.test(row?.why ?? '');
const FAILED = /\[renderer\] webgpu failed: /, MISS = /\[gpu\] wgsl miss: (\S+) (\S+)/, GPU_ERROR = /\[gpu\].*(?:error|invalid|lost|refused|fail)/i;
/** The page's own word that WebGPU is over in this tab, or null (s2073 hands its page log on to the console). */
export const webgpuFailed = (c) => { try { return c.logMatches(FAILED).at(-1) ?? null; } catch { return null; } };
/** What the browser's console says about it. `lines` is the harness's own buffer, oldest first: it outlives
 *  the page's reload onto WebGL2. The tail ends just after the failure, or the new page's start would fill it. */
export function gpuNotes(lines, { tail = 40, max = 60 } = {}) {
  const once = (xs) => { const n = new Map(); for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1); return [...n].map(([x, k]) => (k > 1 ? `${x} (x${k})` : x)); };
  const cut = (l) => String(l).replace(/\s+/g, ' ').slice(0, 400), at = lines.findLastIndex((l) => FAILED.test(l));
  const upTo = (at < 0 ? lines : lines.slice(0, at + 6)).filter((l) => !/Local map: /.test(l)).map(cut);
  return {
    failed: once(lines.filter((l) => FAILED.test(l)).map(cut)),
    misses: once(lines.map((l) => MISS.exec(l)).filter(Boolean).map((m) => `${m[1]} ${m[2]}`)).slice(0, max),
    errors: once(lines.filter((l) => GPU_ERROR.test(l) && !MISS.test(l)).map(cut)).slice(0, max),
    tail: upTo.slice(-tail),
  };
}
/** A shader the bake lacks: none near it (the page leaves WebGPU), or drawn with the nearest one (finding 1354). */
export const SHADER_GAP = /\[gpu\] wgsl miss: |\[gpu\] wgsl fallback: .*\(nearest;/;
/** The milder gap (OT3-1801): the shader without one of its maps. Said in the report, not in the exit code. */
export const MAP_GAP = /\[gpu\] wgsl fallback: (?!.*\(nearest;)/;
const GPU_LINES = 20;
/** The "[gpu]" lines of a page's console a row keeps: each once, the shader gaps first, at most 20. `had`: the
 *  row's lines so far; `more` counts what did not fit. A page logs each gap once, so it stands with the plan
 *  whose step met it first. */
export function keepGpu(had, lines) {
  const cut = (l) => String(l).replace(/^\[\w+\]\s+(?=\[gpu\])/, '').replace(/\s+/g, ' ').slice(0, 400);
  const all = [...new Set([...(had?.lines ?? []), ...lines.filter((l) => /\[gpu\]/.test(l)).map(cut)])], first = [SHADER_GAP, MAP_GAP].flatMap((re) => all.filter((l) => re.test(l)));
  const kept = [...first, ...all.filter((l) => !first.includes(l))];
  return { lines: kept.slice(0, GPU_LINES), more: (had?.more ?? 0) + Math.max(0, kept.length - GPU_LINES) };
}
/** Every shader gap of a plan, in all its attempts and both characters. */
export const gapsOf = (attempts) => [...new Set((attempts ?? []).flatMap((a) => [a.row, a.row?.b]).flatMap((r) => [...(r?.gpu?.lines ?? []).filter((l) => SHADER_GAP.test(l)), ...(r?.gpu ? [] : (r?.webgpu?.misses ?? []).map((m) => `[gpu] wgsl miss: ${m}`))]))];
const spot = (x) => (x?.cell ? `"${x.cell}"${x.pos ? ` at ${x.pos.join(', ')}` : ''}` : 'a place nobody read');
/** One line for a list: the plan, the step, the place, what the page said, the shaders. */
export function webgpuLine(id, row, at = '') {
  const g = row.webgpu && typeof row.webgpu === 'object' ? row.webgpu : null;
  return `${id}@${row.blockedAt} (${row.by ?? row.name ?? 'A'}${at ? `, ${at}` : ''}) in ${spot(g?.at)}: ${g?.failed?.at(-1) ?? row.why}${g?.misses?.length ? `; missing: ${g.misses.join(', ')}` : ''}`;
}

/** The row that says it for both characters: a browser that left WebGPU first (whatever else stopped
 *  there proves nothing), then the one that blocked; a pass only when neither did. */
export const worst = (row) => (leftWebgpu(row) ? { ...row, blocked: false, webgpu: row.webgpu ?? true, by: row.name ?? 'A' }
  : leftWebgpu(row?.b) ? { ...row.b, blocked: false, webgpu: row.b.webgpu ?? true, by: row.b.name ?? 'B' } : worstOf(row));
const worstOf = (row) => (row?.blocked ? { ...row, by: row.name ?? 'A' } : row?.b?.blocked ? { ...row.b, by: row.b.name ?? 'B' } : row);

/** What a plan still needs: 'first' (never played), 'retry' (once, after a runner fault), 'alone'
 *  (it blocked for a character that had played other plans), or null. `attempts`: oldest first. */
export function needs(attempts) {
  const last = attempts?.at(-1);
  if (!last) return 'first';
  const w = worst(last.row);
  if (w.webgpu) return attempts.filter((a) => worst(a.row).webgpu).length < 2 ? 'retry' : null;
  if (!w.blocked) return null;
  if (isRunnerFault(w)) return attempts.filter((a) => isRunnerFault(worst(a.row))).length < 2 ? 'retry' : null;
  return last.before?.length ? 'alone' : null;
}

/** The INFO a block names as the one that answered. */
export const infoSaid = (why) => /answered by INFO (\d+)/.exec(String(why ?? ''))?.[1] ?? null;
/** Why a talk stopped, without the names and numbers of the run: the line that answered instead, the
 *  topic the speaker does not have, the greeting that ended it. Null for anything the game's rules
 *  alone cannot say (a fight, a script, a body that is not there). */
export function stopOf(why) {
  const w = String(why ?? ''), info = infoSaid(w);
  if (info) return `info ${info}`;
  const m = /does not offer "([^"]+)" even once taught/.exec(w) ?? /topic "([^"]+)": (?:goodbye|in-choice|no-response|not-offered)/.exec(w);
  return m ? `topic ${m[1]}` : null;
}

/** The class of a plan's result:
 *    pass       every step played (`seams`: with hooks, as the plan says)
 *    company    it blocked for a character that had played other plans, and passed alone
 *    defect     it blocked for a new character: look at it
 *    original   the original game has no way there either: nothing in its data sets a stage
 *    plan       the plan asks for what the original game's own rules do not give: questmodel, which
 *               has no engine, is answered at the same step with the same line (mend quest-plans.mjs)
 *    runner     the browser, the machine or the runner failed twice
 *    webgpu     the browser left WebGPU there twice: a fault of the picture, the plan is not judged
 *    open       it is not finished (needs() says what is missing)
 *  `model`: questmodel's row for the plan, when there is one. */
/** The stages the plan says nobody reaches in OpenMW either (quest-plans.mjs NOT_IN_OPENMW): said by themselves,
 *  neither passed nor called blocked in the original, which nobody has tried. */
export const openmwOnly = (plan) => (plan.skipped ?? []).filter((x) => String(x.why).startsWith('not reachable in OpenMW either'));
export function classOf(plan, attempts, model = null) {
  if (!(plan.steps ?? []).length && openmwOnly(plan).length) return { cls: 'openmw', why: openmwOnly(plan)[0].why };
  if (!(plan.steps ?? []).length) return { cls: 'original', why: plan.orphan ? 'nothing in the game data writes this journal' : 'no line, script or death of the game data reaches a stage' };
  if (!attempts?.length) return { cls: 'open', why: 'not played yet' };
  if (worst(attempts.at(-1).row).webgpu) {
    const w = worst(attempts.at(-1).row);
    return needs(attempts) ? { cls: 'open', why: `its browser left WebGPU, to be played again: ${w.why}` } : { cls: 'webgpu', why: w.why };
  }
  attempts = attempts.filter((a) => !worst(a.row).webgpu);
  const last = attempts.at(-1);
  const w = worst(last.row);
  if (!w.blocked) {
    const failed = attempts.slice(0, -1).map((a) => ({ a, w: worst(a.row) })).find((x) => x.w.blocked && !isRunnerFault(x.w));
    if (failed) return { cls: 'company', why: `after ${failed.a.before.join(', ')}: ${failed.w.why}` };
    return { cls: 'pass', why: last.row.seams?.length || last.row.b?.seams?.length ? 'with hooks' : 'by playing' };
  }
  const more = needs(attempts);
  if (more) return { cls: 'open', why: `${more === 'retry' ? 'runner fault, to be tried once more' : 'blocked in company, to be played alone'}: ${w.why}` };
  if (isRunnerFault(w)) {
    // Twice at the same step with the same words is no accident of the machine.
    const [x, y] = attempts.slice(-2).map((a) => worst(a.row));
    const same = x?.blockedAt === y?.blockedAt && !INFRA.test(w.why ?? '');
    return same ? { cls: 'defect', why: `twice at the same step: ${w.why}` } : { cls: 'runner', why: w.why };
  }
  const mw = model ? worst(model) : null;
  if (mw?.blocked && String(mw.blockedAt) === String(w.blockedAt) && stopOf(mw.why) && stopOf(mw.why) === stopOf(w.why)) return { cls: 'plan', why: `the game's own rules stop the talk there too: ${w.why}` };
  return { cls: 'defect', why: w.why };
}

// ---- ONE FILE PER PLAN --------------------------------------------------------------------------

/** A plan id as a file name ("rank:mages guild" -> "rank.mages-guild"). */
export const fileOf = (id) => `${String(id).toLowerCase().replace(/:/g, '.').replace(/[^a-z0-9_.]+/g, '-')}.json`;

/** Every result in `dir`/<mode>/, by plan id. A half-written file counts as none. */
export function readResults(dir, mode, { readdirSync, readFileSync, existsSync, join }) {
  const out = new Map();
  const d = join(dir, mode);
  if (!existsSync(d)) return out;
  for (const f of readdirSync(d)) {
    if (!f.endsWith('.json')) continue;
    try { const r = JSON.parse(readFileSync(join(d, f), 'utf8')); if (r?.id && Array.isArray(r.attempts)) out.set(r.id, r); } catch { /* cut off by a stop: played again */ }
  }
  return out;
}
/** Add one attempt to a plan's file (written beside it and moved, so a stop never leaves half). */
export function saveAttempt(dir, mode, plan, attempt, { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync, join }) {
  const d = join(dir, mode), f = join(d, fileOf(plan.id));
  mkdirSync(d, { recursive: true });
  let r = { id: plan.id, kind: plan.kind, exp: plan.exp, line: plan.line, planned: plan.class, mode, attempts: [] };
  if (existsSync(f)) try { r = JSON.parse(readFileSync(f, 'utf8')); } catch { /* as above */ }
  r.attempts.push(attempt);
  writeFileSync(`${f}.tmp`, JSON.stringify(r, null, 1) + '\n');
  renameSync(`${f}.tmp`, f);
  return r;
}

/** The server's log lines that belong to a failure: what it said about the character, the quest
 *  and the people of the step, and every warning, newest last. */
export function logExcerpt(text, { names = [], words = [], max = 40 } = {}) {
  const want = [...names, ...words].filter(Boolean).map((s) => String(s).toLowerCase());
  const lines = String(text ?? '').split('\n').filter((l) => l.trim());
  // Finding 1462: who the sim peer had switched off, and when it simulates them again; never crowded out.
  const off = lines.filter((l) => /as a puppet/.test(l)).slice(-3);
  const kept = lines.filter((l) => !off.includes(l) && (/"level":"(?:warn|error)"/i.test(l) || want.some((w) => l.toLowerCase().includes(w)))).slice(-(max - off.length));
  return lines.filter((l) => off.includes(l) || kept.includes(l)).map((l) => l.slice(0, 400));
}

/** The server's deaths per character, read once (s710 joined and searched the whole log each time,
 *  which grew with the run: several times a second for six characters). Feed it the new text. */
/** The records a step wants more than one of, and how many: [[record, n]]. A kill step's own victim counts with its seams
 *  (tr_shrinedead 50: a kill and four more). */
export function severalOf(step) {
  const n = new Map(), own = step?.act === 'kill' ? String(step.npc).toLowerCase() : null;
  for (const s of [...(step?.seams ?? []).filter((x) => x.k === 'dead'), ...(step?.falls ?? [])]) { const id = String(s.npc).toLowerCase(); n.set(id, Math.max(n.get(id) ?? 0, s.n ?? 1)); }
  if (own && n.has(own)) n.set(own, n.get(own) + 1);
  return [...n].filter(([, k]) => k > 1);
}
/** Finding 1645: two friends side by side share these deaths. `a`, `b`: what each counted during the step. */
export const countedShort = (a, b) => b > 0 && b < a;

export class DeathTally {
  constructor() { this.rest = ''; this.by = new Map(); }
  feed(text) {
    const lines = (this.rest + text).split('\n');
    this.rest = lines.pop();
    for (const l of lines) if (l.includes('"event":"player.death"')) { const n = /"name":"((?:[^"\\]|\\.)*)"/.exec(l)?.[1]; if (n) this.by.set(n, (this.by.get(n) ?? 0) + 1); }
  }
  of(name) { return this.by.get(String(name)) ?? 0; }
}

/** Journal entries that moved on `now` against `before` and that no quest in `mine` explains.
 *  `others`: quest -> who else set it lately. Theirs is a leak; nobody's is the line's own doing. */
export function strays(before, now, mine, others) {
  const out = [];
  for (const [q, v] of Object.entries(now ?? {})) {
    const id = q.toLowerCase();
    if (mine.has(id) || Number((before ?? {})[q]) === Number(v)) continue;
    out.push({ quest: id, from: (before ?? {})[q] ?? null, to: Number(v), leakFrom: others.get(id) ?? null });
  }
  return out;
}

// ---- HOW LONG -----------------------------------------------------------------------------------

/** The hours of a selection. Before any fast run the numbers are the model's (talk 6 s, a seam 0.7 s,
 *  a kill 12 s, a script stage 14 s, a shared body that stands up for the second 20 s); a run writes its own
 *  seconds into the result files, and measuredPace makes the rest of the estimate from them. */
export const STEP_S = { talk: 6, kill: 12, script: 14, hook: 2, seam: 0.7, dead: 10, boot: 35, body: 20 }; // boot: 837 attempts on fa9f1157 (WebGPU, solo, 2026-12-23) started about 225 browsers in 128 min, one after the other
export const planSeconds = (p, s = STEP_S) => (p.steps ?? []).reduce((a, x) => a + (s[x.act] ?? s.talk) + (x.seams ?? []).reduce((b, m) => b + (m.k === 'dead' ? s.dead : s.seam), 0), 0);
export function estimateFast(bundles, { seats = 6, pair = false, s = STEP_S } = {}) {
  const teams = pair ? Math.max(1, Math.floor(seats / 2)) : seats;
  // Two characters with two plans under way: each step is played twice, by two people at once.
  // A shared victim stands up for whoever's quest wants it (finding 1470); the waits of a bundle overlap, so it has one of them.
  const work = bundles.map((b) => b.plans.reduce((a, p) => a + planSeconds(p, s), 0) * (pair ? 1.15 : 1) + (pair && b.shared?.size ? s.body ?? 0 : 0));
  const free = Array(teams).fill(0);
  for (const w of [...work].sort((a, b) => b - a)) { free.sort((a, b) => a - b); free[0] += w; }
  const boots = bundles.length * (pair ? 2 : 1) * s.boot;
  // Browsers start one at a time, beside the play: they set the pace only when they are the longer.
  return { bundles: bundles.length, boots: bundles.length * (pair ? 2 : 1), playH: work.reduce((a, b) => a + b, 0) / 3600, hours: (Math.max(Math.max(0, ...free), boots) + teams * (pair ? 2 : 1) * s.boot) / 3600 };
}
/** The plans a mode still has to play: never played, or to be played once more. */
export const leftOf = (plans, results) => plans.filter((p) => { const a = results.get(p.id)?.attempts; return (p.steps ?? []).length > 0 && (!a?.length || needs(a) !== null); });
/** The step times of the plans played to their end here, against the assumed ones (null under `min` plans). */
export function measuredPace(plans, results, min = 10) {
  let real = 0, assumed = 0, n = 0;
  for (const p of plans) {
    for (const a of results.get(p.id)?.attempts ?? []) {
      if (worst(a.row)?.blocked || worst(a.row)?.webgpu || !a.stepSeconds?.length) continue;
      real += a.stepSeconds.filter(([who]) => who === 'A').reduce((x, [, , s]) => x + s, 0);
      assumed += planSeconds(p);
      n++;
    }
  }
  if (n < min || !assumed) return null;
  const ratio = real / assumed;
  return { plans: n, ratio, s: Object.fromEntries(Object.entries(STEP_S).map(([k, v]) => [k, k === 'boot' || k === 'body' ? v : v * ratio])) };
}

// ---- THE REPORT ---------------------------------------------------------------------------------

export const CLASSES = ['defect', 'company', 'webgpu', 'runner', 'plan', 'original', 'openmw', 'open', 'pass'];
const TITLE = { defect: 'Defects: blocked for a new character', company: 'Blocked only after other plans', runner: 'Runner faults (failed twice)', webgpu: 'Not judged: the browser left WebGPU there twice',
  plan: 'Faults of the plan: the original game answers with that line too', original: 'Blocked in the original game too', openmw: 'Not reachable in OpenMW either', open: 'Not finished', pass: 'Passed' };
/** What drew the picture, how many browsers there were and how fast: the lines under the report's table. */
export function playedOn(rows, { minFps = 8 } = {}) {
  const last = rows.map((r) => ({ id: r.id, a: r.attempts.at(-1) })).filter((x) => x.a);
  if (!last.length) return [];
  const by = new Map();
  for (const { a } of last) { const t = a.renderer ?? 'renderer not recorded'; by.set(t, (by.get(t) ?? 0) + 1); }
  const fps = last.map((x) => x.a.fps).filter((n) => n > 0).sort((x, y) => x - y), slow = last.filter((x) => x.a.fps > 0 && x.a.fps < minFps).map((x) => x.id);
  const how = new Set(last.map(({ a }) => a.classes ?? 'not recorded'));
  return [`Script classes: ${[...how].join(', ')}${how.size > 1 ? ' -- NOT ONE SETTING: these results do not belong together' : ''}`, `Renderer: ${[...by].map(([t, n]) => `**${t}** (${n} plans)`).join(', ')}${by.size > 1 ? ' -- NOT ONE RENDERER: these results do not belong together' : ''}`,
    ...(fps.length ? [`Browsers at once: at most ${Math.max(...last.map((x) => x.a.browsers ?? 0))}. Frames a second as each plan ended: lowest ${fps[0]}, middle ${fps[fps.length >> 1]}.`] : []),
    ...(slow.length ? [`Under ${minFps} frames a second, so a blocked one proves nothing: ${slow.join(', ')}`] : [])];
}
/** The report of one mode: { totals, rows, text }. `results`: readResults; `models`: plan id -> row. */
export function report(plans, results, { mode, models = new Map(), leaks = [] } = {}) {
  const rows = plans.map((p) => { const r = results.get(p.id); return { id: p.id, line: p.line, exp: p.exp, ...classOf(p, r?.attempts, models.get(p.id) ?? null), attempts: r?.attempts ?? [] }; });
  const totals = Object.fromEntries(CLASSES.map((c) => [c, rows.filter((r) => r.cls === c).length]));
  const all = [...leaks, ...rows.flatMap((r) => r.attempts.flatMap((a) => (a.leaks ?? []).map((l) => `${r.id}: ${l}`)))];
  const out = [`# Quest matrix, ${mode}: ${plans.length} plans`, '', '| class | plans |', '|---|---|', ...CLASSES.map((c) => `| ${TITLE[c]} | ${totals[c]} |`), `| Leaks (one character moved another's state) | ${all.length} |`, ''];
  out.push(...playedOn(rows), '');
  for (const l of all) out.push(`- LEAK ${l}`);
  // What moved without anybody known to have moved it: no leak by itself, but somebody should look.
  const notes = [...new Set(rows.flatMap((r) => r.attempts.flatMap((a) => (a.notes ?? []).map((n) => `${r.id}: ${n}`))))];
  if (notes.length) out.push('', `Journal entries to look at (${notes.length}):`, '', ...notes.map((n) => `- ${n}`));
  // Every time a browser left WebGPU, also where the plan was played later: a real player's page does the same.
  const webgpu = rows.flatMap((r) => r.attempts.map((a) => ({ a, w: worst(a.row) })).filter((x) => x.w.webgpu).map((x) => ({ line: webgpuLine(r.id, x.w, x.a.at), w: x.w })));
  if (webgpu.length) out.push('', '## The browser left WebGPU (no fault of the quest)', '', ...webgpu.flatMap(({ line, w }) => [`- ${line}`, ...(w.webgpu.errors ?? []).slice(0, 6).map((e) => `  - \`${e.replace(/`/g, "'")}\``)]));
  // A verdict of its own, beside the quest's: the picture there was not the one the game asked for.
  const gaps = rows.map((r) => ({ id: r.id, lines: gapsOf(r.attempts) })).filter((x) => x.lines.length);
  const unread = rows.filter((r) => r.attempts.some((a) => /webgpu/i.test(a.renderer ?? '') && !a.row?.gpu)).length;
  out.push('', `## Shader gap: ${gaps.length} plans`, '', ...gaps.flatMap((g) => [`- **${g.id}**`, ...g.lines.map((l) => `  - \`${l.replace(/`/g, "'")}\``)]));
  const maps = rows.map((r) => ({ id: r.id, lines: [...new Set(r.attempts.flatMap((a) => [a.row, a.row?.b]).flatMap((x) => x?.gpu?.lines ?? []).filter((l) => MAP_GAP.test(l)))] })).filter((x) => x.lines.length);
  out.push('', `Drawn without a map: ${maps.length} plans`, '', ...maps.flatMap((g) => [`- ${g.id}`, ...g.lines.map((l) => `  - \`${l.replace(/`/g, "'")}\``)]));
  if (unread) out.push(`- not read for ${unread} plans played on WebGPU before the rows kept the page's [gpu] lines`);
  const never = plans.flatMap((p) => openmwOnly(p).map((x) => `- **${p.quest ?? p.id} ${x.stage}**: ${x.why}`));
  if (never.length) out.push('', '## Stages not reachable in OpenMW either (not played, not passed)', '', ...new Set(never));
  for (const c of CLASSES.filter((x) => x !== 'pass')) {
    const mine = rows.filter((r) => r.cls === c);
    if (!mine.length) continue;
    out.push('', `## ${TITLE[c]}`, '');
    for (const r of mine) {
      if (c === 'open' && !r.attempts.length) continue;
      const w = worst(r.attempts.at(-1)?.row ?? {});
      out.push(`- **${r.id}**${w?.blockedAt !== undefined ? ` at ${w.blockedAt} (${w.by})` : ''}: ${r.why}`);
      if (c === 'defect' || c === 'runner') for (const l of r.attempts.at(-1)?.serverLog?.slice(-12) ?? []) out.push(`  - \`${l.replace(/`/g, "'").slice(0, 300)}\``);
    }
    if (c === 'open') { const n = mine.filter((r) => !r.attempts.length).length; if (n) out.push(`- ${n} plans not played yet`); }
  }
  return { totals, leaks: all, gaps, maps, unread, webgpu: webgpu.map((x) => x.line), rows, text: out.join('\n') + '\n' };
}
