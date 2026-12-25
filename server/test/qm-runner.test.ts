// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-865: the quest matrix runner's pure parts (wasm-build/mp-scenarios/_qmrun.mjs). The 349d6da7
// solo run blocked 89 of 128 plans, most of them on what EARLIER plans did to its one character,
// or on a talk that ran in a `dead` seam's victim cell; and its QUEST_OUT was a host path the
// container could not write.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createContext, runInContext } from 'node:vm';
import { tmpDir } from './tmpdirs';

const DIR = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios');
const LIB = join(DIR, '_qmrun.mjs');
const skip = existsSync(join(DIR, 's710-quest-matrix.mjs')) ? false : 'wasm-build/ is not in this build context';

type Seam = { k: string; [x: string]: unknown };
interface Lib {
  noteInWhy: (message: unknown, note: string, max?: number) => string;
  killSeamWhen: (s: object, seams: object[]) => string;
  severalKinds: (step: object) => boolean;
  creditsOf: (log: string, name: string, rec: string) => number;
  stagesReached: (plan: object, step: object) => number[];
  stageCame: (journal: unknown, plan: object, step: object) => string;
  freshPerPlan: (env: Record<string, string | undefined>) => boolean;
  seamOrder: (seams: Seam[] | undefined) => Seam[];
  alreadyPast: (journal: unknown, stage: number | undefined) => boolean;
  matrixPath: (env: Record<string, string | undefined>, root: string, runId: string, mode: string, p: object) => string;
  fallbackPath: (root: string, out: string, p: object) => string;
  approachSides: (side?: number, tries?: number) => number[];
  standing: (npc: P | null, me: P | null, reach: number) => { d: number; flat: number; dz: number; ok: boolean; fell: boolean } | null;
  describeStanding: (npc: (P & { puppet?: boolean; dead?: boolean; n?: number; hz?: number }) | null, me: P | null) => string;
  FELL_DZ: number;
  afterTalk: (r: { result?: string } | null, lock: { ref?: string; granted?: boolean } | null, npc: string, tries?: number, firstTalk?: boolean) => string;
  unseenAction: (o: { seen: boolean; dead?: boolean; disabled: boolean; enableable: boolean; tried?: string[] }) => string;
  fetchLine: (npc: string, target: { name: string; interior: boolean }, pos: number[]) => string;
  KILL_DAMAGE: number;
  KILL_REHIT_MS: number;
  killHit: (rec: string, damage?: number) => string;
  afterHit: (o: { tally: number; want: number; sinceHitMs: number }) => string;
  splitWhy: (message: unknown, max?: number) => { why: string; tail: string };
  stepPassed: (journal: unknown, step: { stage?: number; forced?: boolean } | undefined) => boolean;
  deathsOf: (log: unknown, name: string) => number;
  DROP_LINE: RegExp;
  dropLines: (text: unknown, seen: Set<string>, max?: number) => string[];
  killSpots: (seam: Record<string, unknown>) => { cell: string | null; pos: number[] | null; count: number }[];
  OFF_SPOT_DZ: number;
  offSpot: (npc: { z: number } | null, pos: number[] | undefined, dz?: number) => boolean;
  diedNote: (died: number, cell: string) => string;
  keepAliveOn: (env: Record<string, string | undefined>) => boolean;
  keepAliveHp: (selfStats: unknown) => number | null;
  toughenSteps?: (selfStats: unknown, o?: { keepAlive?: boolean; target?: number }) => number;
  TOUGH_HP?: number;
  keptAliveNote: (o: { refills?: number; low?: number; max?: number }) => string;
  diedSince: (d0: number, now: number) => boolean;
  restHoursTo: (h0: number, target: number) => number;
  hourNear: (h: unknown, target: number, slack?: number) => boolean;
  emptyVerdict: (plan: { orphan?: boolean } | null) => string;
  unofferedTopic: (step: { firstTalk?: boolean } | null, taughtBefore: boolean) => string;
  HIDDEN_MARKERS: Set<string>;
  seamWhen: (s: Seam) => string;
  viaFor: (here: string, cells: Record<string, { via?: string | null }>, probe: Record<string, { id?: string; dead?: boolean } | null>) => string | null;
  greetingInfo: (r: { info?: string; responses?: { type: string; info: string }[] } | null) => string;
  adoptOpenTalk: (o: { mode: unknown; lock: { ref?: string; granted?: boolean } | null; npc: string; firstTalk?: boolean; helloGreets?: string }) => boolean;
  talkAgainAfterDeath: (life: number, d0: number, now: number, max?: number) => boolean;
  leaveAhead: (step: { cell?: string } | null, next: { act: string; cell?: string; pos?: number[] } | undefined) => { cell: string; pos: number[] } | null;
  awayFrom: (here: string, want: string) => boolean;
  backToSpeaker: (o: { retried: boolean; arrived: number; now: number; cell: string; stepCell: string; why: string }) => string | null;
  DEATH_LOG_MS: number;
  followerReady: (locals: Locals | null) => boolean;
  followerNote: (locals: Locals | null) => string;
  SHARED_RESET_HOURS?: number;
  RESET_TRIPS_H?: number[];
  RESET_REAL_MS?: number;
  sharedReset?: (o: { dead: boolean; own: boolean; startH: number; nowH: number; trips?: number; at?: number[] }) => string;
  resetNote?: (o: { rec: string; startH: number; nowH: number; trips: number; ms: number; stood: boolean }) => string;
  REACH_FLOOR?: number;
  retryReach?: (reach: number | undefined, tooFar?: number) => number;
  aimAt?: (row: (P & Record<string, unknown>) | null, at: Partial<P> | null | undefined) => (P & Record<string, unknown>) | null;
  matrixTotals?: (rows: { verdict?: string; b?: { verdict?: string } }[], side?: string) => Record<string, number>;
  moodMissing?: (step: { mood?: number } | null, disposition?: number) => number;
  teachBeforeTrip?: (step: { topic?: string; firstTalk?: boolean; helloGreets?: string } | null) => boolean;
  HOSTILE_FIGHT?: number;
  CLEAR_MAX?: number;
  clearsFor?: (step: { act?: string; escort?: boolean } | null, keepAlive?: boolean) => boolean;
  planActors?: (plan: { steps?: { npc?: string; follower?: string; seams?: Seam[] }[] } | null) => Set<string>;
  hostilesAround?: (probe: Record<string, (Partial<P> & { dead?: boolean; far?: boolean; fight?: number }) | null> | null,
    o?: { escort?: string; keep?: string[]; tried?: string[]; minFight?: number; at?: P | null }) => string[];
  clearedNote?: (o: { escort: string; cell: string; killed?: string[]; failed?: string[] }) => string;
  PRESETS?: Record<string, { what: string; test: (p: Plan) => boolean }>;
  PRESET_NAMES?: string[];
  presetsOf?: (p: Plan) => string[];
  presetFilter?: (env: Record<string, string | undefined>) => ((p: Plan) => boolean) | null;
  soloSeconds?: (p: Plan) => number;
  NAMED_FILTERS?: Record<string, string>;
  questFilter?: (env: Record<string, string | undefined>) => RegExp | null;
  mergeMatrices?: (mode: string, parts: { preset: string; file: string; json: MatrixJson | null }[]) => Merged;
  mergedLine?: (m: Merged) => string;
  PRESET_GROUPS?: Record<string, readonly string[]>;
  expandPresets?: (names: string | string[]) => string[];
  PAIR_FACTOR?: number;
  estimatePresets?: (plans: Plan[], names?: string[]) => { slices: Est[]; total: Est };
  estimateTable?: (e: { slices: Est[]; total: Est }) => string;
}
type Est = { preset: string; plans: number; withSteps: number; steps: number; soloH: number; pairH: number };
type Plan = { id: string; quest?: string; kind: string; exp: string; steps?: unknown[] };
type StatRow = { id: string; verdict: string; b?: { verdict: string } };
type MatrixJson = { scriptClasses?: string; rows: StatRow[]; leaks?: string[] };
type Merged = { mode: string; plans: number; scriptClasses: string; totals: Record<string, number>; totalsB?: Record<string, number>;
  leaks: string[]; missing: string[]; duplicates: string[]; slices: Record<string, { plans?: number; missing?: boolean }>; rows: (StatRow & { preset: string })[] };
type Locals = { present?: boolean; scripted?: boolean; d?: number; vars?: Record<string, number> };
type P = { x: number; y: number; z: number };
const load = async () => await import(pathToFileURL(LIB).href) as Lib;

test('OT3-865: a fresh character per plan unless QUEST_FRESH turns it off', { skip }, async () => {
  const { freshPerPlan } = await load();
  assert.equal(freshPerPlan({}), true);
  assert.equal(freshPerPlan({ QUEST_FRESH: '1' }), true);
  for (const v of ['0', 'off', 'false', 'run', 'NO']) assert.equal(freshPerPlan({ QUEST_FRESH: v }), false, v);
});

test('OT3-865: a dead seam travels first, so the talk happens in the speaker\'s cell after the last trip', { skip }, async () => {
  const { seamOrder } = await load();
  // fg_killcronies 100: journal, then the kill in Vivec; the talk is with Persius in Ald-ruhn.
  const journal = { k: 'journal', quest: 'tg_bitterbribe', value: 100 };
  const kill = { k: 'dead', npc: 'lorbumol gro-aglakh', cell: 'vivec, guild of fighters', pos: [-147, -771, -501] };
  const disp = { k: 'disposition', npc: 'persius mercius', value: 60 };
  assert.deepEqual(seamOrder([journal, disp, kill]), [kill, journal, disp]);
  // A dead seam with no placed spot does not travel (killnpc: wherever the victim is).
  const nowhere = { k: 'dead', npc: 'x' };
  assert.deepEqual(seamOrder([journal, nowhere]), [journal, nowhere]);
  assert.deepEqual(seamOrder(undefined), []);
});

test('OT3-2599: what can decide who stands where is set before anybody is looked for', { skip }, async () => {
  const { seamWhen } = await load();
  // bm_moonsugar 10 looked for Severia Gratius, whom BM_Morale 100 brings; tr_assassins 10 for Helseth.
  assert.equal(seamWhen({ k: 'journal', quest: 'bm_morale', value: 100 }), 'before');
  for (const k of ['faction', 'vampire']) assert.equal(seamWhen({ k }), 'before', k);
  assert.equal(seamWhen({ k: 'global', name: 'x', value: 1 }), 'here');
  assert.equal(seamWhen({ k: 'hour', value: 21, shows: 'toralf' }), 'here', 'the hour that brings the speaker out comes before we look for them (co_13a 20)');
  for (const k of ['dead', 'talk']) assert.equal(seamWhen({ k, npc: 'x', cell: 'c', pos: [0, 0, 0] }), 'trip', k);
  for (const k of ['dead', 'disposition', 'local', 'item', 'hour', 'soul']) assert.equal(seamWhen({ k, npc: 'x' }), 'speaker', k);
});

// A page that answers the step player: `off` are the refs switched off for this character, `brings` the
// people a journal stage brings into the cell they are looked for in.
type Row = Record<string, unknown>;
interface World { state: Row; journal: Record<string, number>; probe: Record<string, Row>; logs: string[]; server: string[]; set: (q: string, n: number) => void; say: (cmd: string, r: Row) => void }
function page(o: { cell: string; off?: string[]; deaf?: string[]; door?: string; brings?: Record<string, string>; probe?: Record<string, Row>; on?: (x: string, w: World) => void }) {
  const state: Record<string, unknown> = { cell: o.cell, uiMode: 'none', selfStats: '40/40', actorProbeOff: '{}', journalEngine: '{}', pose: '{"x":0,"y":0,"z":0}' };
  const journal: Record<string, number> = {}, sent: string[] = [], logs: string[] = [], server: string[] = [], probe = o.probe ?? {};
  let seq = 0;
  const w: World = { state, journal, probe, logs, server, set: (q, n) => { journal[q] = n; state['journalEngine'] = JSON.stringify(journal); }, say: (cmd, r) => { state['bot'] = JSON.stringify({ seq: ++seq, cmd, ok: true, result: 'ok', topics: [], choices: [], responses: [], ...r }); } };
  Object.defineProperty(state, 'actorProbe', { get: () => JSON.stringify({ ...probe, ...Object.fromEntries(Object.entries(o.brings ?? {}).filter(([, q]) => (journal[q] ?? 0) > 0).map(([n]) => [n, { x: 0, y: 0, z: 0, dead: false, hp: 50, n: 1 }])) }) });
  const vm = createContext({ window: { omw: { state } } });
  const ev = async (x: string) => runInContext(x, vm);
  const c = { name: 'A', sent, eval: ev, logMatches: (re: RegExp) => logs.filter((l) => re.test(l)),
    waitFor: async (x: string, _ms?: number, what?: string) => { for (let n = 0; n < 40; n++) { if (await ev(x)) return; await new Promise((r) => setTimeout(r, 1)); } throw new Error(`timeout: ${what ?? x}`); },
    cmd: async (x: string) => {
      sent.push(x);
      if (x === 'bot:close' || x === 'bot:goodbye') w.say(x, {});
      o.on?.(x, w);
      if (x === 'door:enter' && o.door) state['cell'] = o.door;
      const q = /^quest:([^:]+):(\d+)$/.exec(x), m = /^mwscript:([^:]+):(.*)$/s.exec(x);
      if (q) { journal[q[1]!] = Number(q[2]); state['journalEngine'] = JSON.stringify(journal); }
      if (!m) return;
      if (o.off?.includes(m[1]!)) { logs.push(`[log] [mp] mpTestRunScript: no ref of ${m[1]}`); return; }
      logs.push(`[log] [mp] mpTestRunScript: ${m[1]} id=0x1 line=${m[2]}`);
      const to = /PositionCell .* "(.*)"$/.exec(m[2]!);
      if (to && !o.deaf?.includes(m[1]!)) state['cell'] = to[1]!.toLowerCase();
    } };
  return { c, sent, logs, ctx: { log: () => {}, sleep: () => new Promise((r) => setTimeout(r, 1)), serverLogTail: () => server.join('\n'), serverLogSince: () => ({ text: server.join('\n'), mark: 0 }) }, w };
}
const s710 = async () => { const m = await import(pathToFileURL(join(DIR, 's710-quest-matrix.mjs')).href); Object.assign(m.PACE, { states: false, move: 0, snap: 0, seam: 0, global: 1, poll: 1, wait: 50, holds: 60, back: 50, rise: 50, forced: 200 }); return m; };

test('OT3-2599: a script line whose door is switched off for this character goes to the next ref at once (co_9 20 stood 90 s at the Raven Rock mine)', { skip }, async () => {
  const { goTo } = await s710();
  const cells = { '-25,19': { via: 'ex_colony_minedoor' }, '-25,18': { via: 'ex_nord_door_01' } };
  const p = page({ cell: '-25,19', off: ['ex_colony_minedoor'] });
  assert.equal(await goTo(p.ctx, p.c, cells, 'raven rock, bar', [1, 2, 3]), 'move');
  assert.deepEqual(p.sent.filter((x) => x.startsWith('mwscript:')).map((x) => x.split(':')[1]), ['ex_colony_minedoor', 'ex_nord_door_01']);
  // It is not asked again there.
  p.sent.length = 0;
  await p.c.eval('window.omw.state.cell = "-25,19"');
  await goTo(p.ctx, p.c, cells, 'raven rock, bar', [1, 2, 3]);
  assert.deepEqual(p.sent.filter((x) => x.startsWith('mwscript:')).map((x) => x.split(':')[1]), ['ex_nord_door_01']);
});

test('OT3-2599: where no ref takes the move, the character leaves through a load door and is moved from there; stuck for good, the row says what the page shows', { skip }, async () => {
  const { goTo } = await s710();
  const cells = { '-19,23': { via: 'ex_s_door_double_fixing' }, 'solstheim, thirsk': { name: 'Solstheim, Thirsk', interior: true, via: 'in_thirsk_door' } };
  const p = page({ cell: '-19,23', off: ['ex_s_door_double_fixing'], door: 'solstheim, thirsk' });
  assert.equal(await goTo(p.ctx, p.c, cells, "tel vos, aryon's chambers", [1, 2, 3]), 'move');
  assert.deepEqual(p.sent.map((x) => x.split(':').slice(0, 2).join(':')), ['mwscript:ex_s_door_double_fixing', 'door:enter', 'mwscript:in_thirsk_door']);
  // The door itself leads where we are going.
  const q = page({ cell: '-19,23', off: ['ex_s_door_double_fixing'], door: 'solstheim, thirsk' });
  await goTo(q.ctx, q.c, cells, 'solstheim, thirsk', [1, 2, 3]);
  assert.match(q.sent.at(-1)!, /^snapto:/);
  // A ref that takes the line and moves nobody: the next one, at once.
  const r = page({ cell: '-19,23', deaf: ['ex_s_door_double_fixing'] });
  await goTo(r.ctx, r.c, { ...cells, '-19,22': { via: 'barrel' } }, 'solstheim, thirsk', [1, 2, 3]);
  assert.deepEqual(r.sent.map((x) => x.split(':')[1]), ['ex_s_door_double_fixing', 'barrel']);
  const s = page({ cell: '-19,23', off: ['ex_s_door_double_fixing'] });
  await s.c.eval('window.omw.state.dialogueLock = "svenja"');
  await assert.rejects(goTo(s.ctx, s.c, cells, 'solstheim, thirsk', [1, 2, 3]), /could not be moved from "-19,23" to "solstheim, thirsk": no ref took the line \(window none, conversation svenja, health 40\/40/);
});

test('OT3-2599: a stage the plan takes for granted is set before the speaker is looked for, and what a death needs before the kill', { skip }, async () => {
  const { playStep } = await s710();
  const sent = async (step: object, brings: Record<string, string>) => {
    const p = page({ cell: 'here', brings });
    await playStep(p.ctx, p.c, {}, { id: 'q', steps: [step] }, step, 0).catch(() => {});
    return p.sent;
  };
  const seams = [{ k: 'journal', quest: 'bm_morale', value: 100 }], at = { npc: 'severia gratius', cell: 'fort', pos: [0, 0, 0] };
  for (const act of ['talk', 'kill']) {
    const s = await sent({ act, stage: 10, ...at, seams, script: 'x' }, { 'severia gratius': 'bm_morale' });
    const set = s.indexOf('quest:bm_morale:100'), looked = s.findIndex((x) => /^mwscript:.*PositionCell|^snapto:|^bot:|^hitn:/.test(x));
    assert.ok(set >= 0, `${act}: the stage is set (${s.join(' | ')})`);
    assert.ok(looked < 0 || set < looked, `${act}: before anybody is looked for (${s.join(' | ')})`);
  }
});


const HERE = { cell: 'here', pos: [0, 0, 0] }, body = (more: Row = {}) => ({ x: 0, y: 0, z: 0, dead: false, hp: 50, n: 1, ...more });
const play = async (p: ReturnType<typeof page>, step: Row, steps: Row[] = [step]) => { const { playStep } = await s710(); return (await playStep(p.ctx, p.c, {}, { id: 'q', steps }, step, 0)).seams as string[]; };

test('OT3-2599: what a script reads off a worn thing is put on, and an item that writes a stage is carried or used: no hook stands in (hh_disguisedarmor 50, bm_brodirgrove 30)', { skip }, async () => {
  let wears = '', has = 0;
  const on = (x: string, w: World) => {
    if (x === 'give:a helm' || x === 'give:book') has = 1;
    if (x.startsWith('count:')) w.state['count'] = String(has);
    if (x === 'use:a helm') { wears = 'a helm'; w.state['globalVars'] = '{"wearinghelm":1}'; }
    w.state['equippedIds'] = wears;
    if (x === 'bot:talk:spy') w.say(x, { info: 'hi', topics: ['secret'] });
    if (x === 'bot:topic:secret') { w.say(x, wears ? { info: 's' } : { info: 'never' }); if (wears) w.set('q', 50); }
    if (x === 'use:book') w.set('q', 30);
  };
  const p = page({ cell: 'here', probe: { spy: body() }, on });
  const seams = await play(p, { act: 'talk', stage: 50, npc: 'spy', ...HERE, topic: 'secret', expectInfo: 's', choices: [], seams: [{ k: 'worn', id: 'a helm', name: 'wearinghelm' }] });
  assert.ok(p.sent.includes('use:a helm') && !p.sent.some((x) => x.startsWith('gvar:')), p.sent.join(' | '));
  assert.ok(!seams.some((x) => /does not read 1/.test(x)), seams.join(' | '));
  has = 0;
  const b = page({ cell: 'here', on });
  assert.match((await play(b, { act: 'script', stage: 30, script: 'bookscript', item: 'book', use: true, seams: [] })).join(' | '), /^USED book; given/);
  assert.ok(!b.sent.some((x) => x.startsWith('quest:')));
});

test('OT3-2599: a weapon the speaker wants to see drawn is put on and drawn, asked again when the order is lost (co_5 60)', { skip }, async () => {
  let wears = false, orders = 0;
  const p = page({ cell: 'here', probe: { baro: body() }, on: (x, w) => {
    if (x.startsWith('count:')) w.state['count'] = '1';
    if (x === 'use:saber') { wears = true; w.state['equippedIds'] = 'saber'; }
    if (x === 'stance:weapon' && ++orders > 1) w.state['stance'] = 'weapon';
    if (x === 'bot:talk:baro') { const ok = wears && w.state['stance'] === 'weapon'; w.say(x, { info: ok ? 's' : 'never' }); if (ok) w.set('q', 60); }
  } });
  await play(p, { act: 'talk', stage: 60, npc: 'baro', ...HERE, topic: null, expectInfo: 's', choices: [], seams: [{ k: 'worn', id: 'saber', npc: 'baro', name: 'saberout', drawn: true }] });
  assert.deepEqual([orders, p.sent.some((x) => x.startsWith('lset:'))], [2, false]);
});

test('OT3-2599: a character already in the lair leaves it before it becomes a vampire', { skip }, async () => {
  const p = page({ cell: 'here', probe: { volrina: body() }, on: (x, w) => {
    if (/Player->Position /.test(x)) w.state['cell'] = '-2,-9';
    if (/StartScript Vampire_Quarra_PC/.test(x)) w.state['globalVars'] = '{"pcvampire":1}';
    if (x === 'bot:talk:volrina') { w.say(x, { info: 'v' }); w.set('q', 10); }
  } });
  await play(p, { act: 'talk', stage: 10, npc: 'volrina', ...HERE, topic: null, expectInfo: 'v', choices: [], seams: [{ k: 'vampire', clan: 'quarra' }] });
  const out = p.sent.findIndex((x) => /Player->Position /.test(x)), turned = p.sent.findIndex((x) => /Vampire_Quarra_PC/.test(x)), back = p.sent.findIndex((x, i) => i > turned && /PositionCell/.test(x));
  assert.ok(out >= 0 && out < turned && turned < back, p.sent.join(' | '));
});

test('OT3-2599: after the last of a counted fight the row says what the count reads, and no hook writes it (bm_frostgiant1 80)', { skip }, async () => {
  const run = async (credited: boolean) => {
    let dead = 0;
    const p = page({ cell: 'here', probe: { krish: body(), troll: body() }, on: (x, w) => {
      if (x.startsWith('hitn:')) { dead++; w.state['killCountOf'] = `troll=${dead}`; if (dead === 2 && credited) w.state['globalVars'] = '{"TrollsDead":2}'; }
      if (x === 'bot:talk:krish') { w.say(x, { info: 'k' }); w.set('q', 80); }
    } });
    const rows = await play(p, { act: 'talk', stage: 80, npc: 'krish', ...HERE, topic: null, expectInfo: 'k', choices: [], seams: [{ k: 'dead', npc: 'troll', n: 2, ...HERE, spots: [HERE, HERE], counts: { name: 'trollsdead', value: 2 } }] });
    assert.ok(!p.sent.some((x) => x.startsWith('gvar:')));
    return rows.join(' | ');
  };
  assert.match(await run(true), /trollsdead reads 2 by their script/);
  assert.match(await run(false), /COUNTED WRONG: trollsdead does not read 2/);
});

test('OT3-2599: an item the felled one of an earlier step carried is not given a second time (BM_MeadHall 50)', { skip }, async () => {
  const run = async (paid: number) => {
    const p = page({ cell: 'here', probe: { svenja: body() }, on: (x, w) => { if (x === 'give:heart') paid++; if (x.startsWith('count:')) w.state['count'] = String(paid); if (x === 'bot:talk:svenja') { w.say(x, { info: 'h' }); w.set('q', 50); } } });
    const rows = await play(p, { act: 'talk', stage: 50, npc: 'svenja', ...HERE, topic: null, expectInfo: 'h', choices: [], seams: [{ k: 'item', id: 'heart', n: 1, total: 1 }] }).catch((e: Error) => [e.message]);
    return [p.sent.filter((x) => x === 'give:heart').length, rows.join(' | ')] as const;
  };
  const [n, rows] = await run(1);
  assert.equal(n, 0); assert.match(rows, /the kill brought it/);
  assert.equal((await run(0))[0], 1);
});

test('OT3-2599: a first click the server refuses is made again after 3 s, once, and the row says so (co_7 30: Dralora)', { skip }, async () => {
  const run = async (refusals: number) => {
    let clicks = 0;
    const p = page({ cell: 'here', probe: { dral: body() }, on: (x, w) => { if (x !== 'bot:talk:dral') return; if (++clicks <= refusals) { w.state['dialogueLock'] = '{"ref":"dral","granted":false,"reason":"absent_in_phase"}'; w.say(x, { ok: false, result: 'timeout:the Dialogue window' }); } else { w.say(x, { info: 'd' }); w.set('q', 30); } } });
    const said = await play(p, { act: 'talk', stage: 30, npc: 'dral', ...HERE, topic: null, expectInfo: 'd', choices: [], seams: [] }).then((r) => r.join(' | '), (e: Error) => `BLOCKED ${e.message}`);
    return [clicks, said] as const;
  };
  const [n, said] = await run(1);
  assert.equal(n, 2); assert.match(said, /CLICKED dral A SECOND TIME after 3 s: the first click was refused \(absent_in_phase\)/);
  const twice = await run(9);
  assert.match(twice[1], /^BLOCKED/); assert.equal(twice[0], 2);
});

test('OT3-2599: who must be poisoned and blind gets both spells, no blow; a window that opens after the death is closed while the script works (co_12a 40, co_12 100)', { skip }, async () => {
  const on = new Set<string>();
  const p = page({ cell: 'here', probe: { falco: body() }, on: (x, w) => {
    const m = /^castspellat:(.+):falco$/.exec(x);
    if (m) on.add(m[1]!);
    if (m && on.size === 2) { w.probe['falco']!['dead'] = true; w.state['uiMode'] = 'Dialogue'; }
    if (x === 'bot:close') { w.state['uiMode'] = 'none'; if (on.size === 2) w.set('q', 40); }
  } });
  const said = (await play(p, { act: 'kill', stage: 40, npc: 'falco', ...HERE, script: 'colonyfalco', means: ['kwama_poison', "alad's caliginy"], seams: [] })).join(' | ');
  assert.match(said, /CAST kwama_poison and alad's caliginy at falco .* who fell/);
  assert.match(said, /CLOSED Dialogue while colonyfalco was at work/);
  assert.ok(!p.sent.some((x) => x.startsWith('hitn:')));
});

test('OT3-2599: a line that counts health in points gets just that many, by legal steps (cx_backpath 50 wants 230)', { skip }, async () => {
  const p = page({ cell: 'here', probe: { yagrum: body() }, on: (x, w) => {
    const m = /^sethpbase:(\d+)$/.exec(x);
    if (m) w.state['selfStats'] = `${m[1]}/${m[1]}`;
    if (x === 'bot:talk:yagrum') { w.say(x, { info: 'd' }); if (String(w.state['selfStats']).startsWith('230/')) w.set('q', 50); }
  } });
  await p.c.eval("window.omw.state.selfStats = '180/180'");
  const said = (await play(p, { act: 'talk', stage: 50, npc: 'yagrum', ...HERE, topic: null, expectInfo: 'd', choices: [], seams: [{ k: 'health', value: 230 }] })).join(' | ');
  assert.match(said, /health 230\/230/);
  assert.deepEqual(p.sent.filter((x) => x.startsWith('sethpbase:')), ['sethpbase:240', 'sethpbase:230']);
});

test('OT3-2599: a script that counts days gets them by rest; when a hook must stand in, what the script sets with the stage is set too (hr_stronghold 70)', { skip }, async () => {
  let day = 1;
  const step = { act: 'script', stage: 55, script: 'house', days: 3, also: [{ name: 'stronghold', value: 1 }], seams: [] };
  const p = page({ cell: 'here', on: (x, w) => { if (x === 'rest:24') { day++; w.state['gameTime'] = `{"month":7,"day":${day}}`; if (day === 4) w.set('q', 55); } } });
  assert.match((await play(p, step)).join(' | '), /^RESTED 3 days by rest:24 for house, which wrote 55$/);
  assert.ok(!p.sent.some((x) => /^(quest|gvar):/.test(x)));
});

test('OT3-2308: a script step goes where its script runs, fights down to the points it asks and never past them, activates a note, and says what a hook still did', { skip }, async () => {
  let hp = 900;
  const fight = page({ cell: 'here', probe: { ulfgar: body() }, on: (x, w) => { const m = /^hitn:ulfgar:(\d+)$/.exec(x); if (!m) return; hp -= Number(m[1]); if (hp <= 50) w.set('q', 90); } });
  const strike = { act: 'script', stage: 90, script: 'ulf', reach: { npc: 'ulfgar', ...HERE, strike: { below: 50 } }, seams: [] };
  assert.match((await play(fight, strike)).join(' | '), /^WENT to ulfgar for ulf, 19 blow\(s\) of 45: it wrote 90$/);
  assert.ok(hp > 0 && !fight.sent.some((x) => /^quest:/.test(x)));
  const note = page({ cell: 'here', on: (x, w) => { if (x === 'activate:note') w.set('q', 50); } });
  assert.match((await play(note, { act: 'script', stage: 50, script: 'n', reach: { npc: 'note', ...HERE, touch: true }, seams: [] })).join(' | '), /^WENT to note for n, activated it: it wrote 50$/);
});

test('OT3-2308: a man to be beaten with fists is, until his own script says so; only then is the local written for him (co_2 50)', { skip }, async () => {
  for (const gives of [true, false]) {
    let blows = 0;
    const p = page({ cell: 'here', probe: { hroldar: body() }, on: (x, w) => {
      if (x === 'hitnfat:hroldar:40') blows++;
      const m = /^lscript:hroldar:(.+)$/.exec(x);
      if (m) w.state['localScript'] = JSON.stringify({ nonce: m[1], present: true, scripted: true, vars: { beaten: gives && blows >= 3 ? 1 : 0 } });
      if (x.startsWith('quest:') || x.startsWith('mvar:') || (gives && blows >= 3)) w.set('q', 50);
    } });
    const said = (await play(p, { act: 'script', stage: 50, script: 'x', seams: [{ k: 'local', npc: 'hroldar', name: 'beaten', value: 1, beat: true }] })).join(' | ');
    assert.equal(p.sent.some((x) => x.startsWith('mvar:')), !gives);
    assert.match(said, gives ? /3 blow\(s\) with the fist, and the script set it/ : /did not: written by mvar:/);
  }
});

test('OT3-2599: a place whose body a friend has killed already is passed by while another place is left (fg_rathunt)', { skip }, async () => {
  const p = page({ cell: 'here', probe: { rat: body({ dead: true }), clerk: body() }, on: (x, w) => {
    if (/PositionCell .* 510 0 "there"/.test(x)) { w.state['cell'] = 'there'; w.probe['rat'] = body(); }
    if (x.startsWith('hitn:rat') && !w.probe['rat']!['dead']) { w.probe['rat']!['dead'] = true; w.state['killCountOf'] = 'rat=1'; w.set('q', 5); }
  } });
  const far = { cell: 'there', pos: [500, 500, 500] };
  const said = (await play(p, { act: 'script', stage: 5, script: 'x', seams: [{ k: 'dead', npc: 'rat', n: 1, ...HERE, spots: [HERE, far] }] })).join(' | ');
  assert.match(said, /PASSED BY here: dead there already/);
});

test('OT3-2599: two for one writ: the one the first calls in dies too, and 80 or 90 is the end, 85 is not (mt_writnavil 100)', { skip }, async () => {
  const dead: string[] = [];
  const on = (end: number) => (x: string, w: World) => {
    const m = /^hitn:([^:]+)/.exec(x);
    if (!m || dead.includes(m[1]!)) return;
    dead.push(m[1]!); w.state['killCountOf'] = `${m[1]}=1`; w.probe[m[1]!]!['dead'] = true;
    if (dead.length === 1) w.probe['ranes'] = body({ id: '@0x1' }); else w.set('q', end);
  };
  const step = { act: 'kill', stage: 80, oneOf: [80, 90], then: 'ranes', npc: 'navil', ...HERE, script: 'x', seams: [] };
  const p = page({ cell: 'here', probe: { navil: body() }, on: on(90) });
  assert.match((await play(p, step)).join(' | '), /KILL ranes by hitn: too/);
  assert.deepEqual(dead, ['navil', 'ranes']);
  dead.length = 0;
  await assert.rejects(play(page({ cell: 'here', probe: { navil: body() }, on: on(85) }), step), /did not set 80/);
});

test('OT3-2599: whom a script laid dead is found, not killed (ms_thief 60)', { skip }, async () => {
  const p = page({ cell: 'here', probe: { tadera: body({ dead: true }) }, on: (x, w) => { if (x === 'activate:tadera') w.set('q', 60); } });
  assert.match((await play(p, { act: 'kill', stage: 60, npc: 'tadera', ...HERE, script: 'x', laid: true, activate: true, seams: [] })).join(' | '), /FOUND tadera dead/);
  assert.ok(!p.sent.some((x) => x.startsWith('hitn:')));
});

test('OT3-2599: the planted thing is moved into the chest by hand, and the local is never written (mg_sabotage 100)', { skip }, async () => {
  let opened = false, inside = false;
  const p = page({ cell: 'here', probe: { cat: body() }, on: (x, w) => {
    if (x.startsWith('count:')) w.state['count'] = '1';
    if (x === 'chest:adopt:desk') w.state['chestAdopted'] = 'c:1:0';
    if (x === 'chest:open') opened = true;
    if (x === 'chest:put:gem') { inside = opened; w.state['chestPut'] = inside ? 'gem=moved:1' : 'gem=no-chest'; }
    if (x === 'bot:talk:cat') w.say(x, { info: 'hi', topics: ['fake'] });
    if (x === 'bot:topic:fake') { w.say(x, { info: inside ? 'g' : 'no' }); if (inside) w.set('q', 100); }
  } });
  const seams = await play(p, { act: 'talk', stage: 100, npc: 'cat', ...HERE, topic: 'fake', expectInfo: 'g', choices: [], seams: [{ k: 'put', container: 'desk', items: ['gem'], ...HERE, npc: 'cat', name: 'gemin' }] });
  assert.match(seams.join(' | '), /PUT gem into desk/);
  assert.ok(!p.sent.some((x) => /^mwscript:.*set /i.test(x)));
});

test('OT3-2599: the line a choice leads to may answer without the choice (co_2 40: Falco to a character good with bare hands)', { skip }, async () => {
  const on = (x: string, w: World) => { if (x === 'bot:talk:falco') w.say(x, { info: 'hi', topics: ['rid'] }); if (x === 'bot:topic:rid') { w.say(x, { info: 'straight' }); w.set('q', 40); } };
  const p = page({ cell: 'here', probe: { falco: body() }, on });
  const said = await play(p, { act: 'talk', stage: 40, npc: 'falco', ...HERE, topic: 'rid', expectInfo: 'menu', choices: [{ n: 1, expectInfo: 'yes', sameInfo: ['straight'] }], seams: [] });
  assert.match(said.join(' | '), /OTHER LINE, same result: INFO straight answered for choice 1/);
  assert.ok(!p.sent.some((x) => x.startsWith('bot:choice')));
});

test('OT3-2599: a death the page counted and the server takes back is said so before the talk (fg_corprusstalker 90)', { skip }, async () => {
  const talk = { act: 'talk', stage: 90, npc: 'berwen', ...HERE, topic: null, expectInfo: 'b', choices: [], seams: [{ k: 'dead', npc: 'stalker', ...HERE }] };
  const on = (again: boolean) => (x: string, w: World) => {
    if (x.startsWith('hitn:') && !w.probe['stalker']!['dead']) { w.state['killCountOf'] = 'stalker=1'; w.probe['stalker']!['dead'] = true; setTimeout(() => { w.state['killCountOf'] = 'stalker=0'; if (again) setTimeout(() => { w.state['killCountOf'] = 'stalker=1'; }, 15); }, 6); }
    if (x === 'bot:talk:berwen') { w.say(x, { info: 'b' }); w.set('q', 90); }
  };
  const p = page({ cell: 'here', probe: { berwen: body(), stalker: body() }, on: on(true) });
  assert.match((await play(p, talk)).join(' | '), /the count of stalker FELL BACK from 1 to 0/);
  const q = page({ cell: 'here', probe: { berwen: body(), stalker: body() }, on: on(false) });
  await assert.rejects(play(q, talk), /fell back from 1 to 0 and stayed there/);
  // Another one still stands (ms_badpets 150): it is struck too, not waited for.
  let blows = 0;
  const t = page({ cell: 'here', probe: { berwen: body(), stalker: body() }, on: (x, w) => {
    if (x.startsWith('hitn:')) { blows++; w.state['killCountOf'] = 'stalker=1'; if (blows === 1) setTimeout(() => { w.state['killCountOf'] = 'stalker=0'; }, 6); }
    if (x === 'bot:talk:berwen') { w.say(x, { info: 'b' }); w.set('q', 90); }
  } });
  assert.match((await play(t, talk)).join(' | '), /FELL BACK from 1 to 0 after the kill, one more was killed/);
});

test('OT3-2599: goods that did not reach the pack stop the step before the talk, by name (co_3a 20: six picks, no ref took the AddItem)', { skip }, async () => {
  const p = page({ cell: 'here', probe: { falco: body() }, on: (x, w) => { if (x.startsWith('count:')) w.state['count'] = '0'; } });
  await assert.rejects(play(p, { act: 'talk', stage: 20, npc: 'falco', ...HERE, topic: 'pick axes', expectInfo: 'six', choices: [], seams: [{ k: 'item', id: "miner's pick", n: 2 }] }), /the pack holds 0 of 2 miner's pick/);
  assert.ok(!p.sent.some((x) => x.startsWith('bot:talk')));
});

test('OT3-2599: creatures that rise are killed as often as the script waits for, and no hook stands in; one that stays down is said so and the hook does (co_10 30)', { skip }, async () => {
  const step = { act: 'script', stage: 30, script: 'sprig4', seams: [], falls: ['s1', 's4'].map((npc) => ({ npc, ...HERE, n: 3 })) };
  const run = async (rises: boolean) => {
    const n: Record<string, number> = {};
    const p = page({ cell: 'here', probe: { s1: body(), s4: body() }, on: (x, w) => {
      const m = /^hitn:([^:]+)/.exec(x)?.[1];
      if (!m || w.probe[m]!['dead']) return;
      n[m] = (n[m] ?? 0) + 1; w.state['killCountOf'] = `${m}=${n[m]}`; w.probe[m]!['dead'] = true;
      if (rises && n[m]! < 3) setTimeout(() => { w.probe[m]!['dead'] = false; }, 5);
      if (n['s1'] === 3 && n['s4'] === 3) w.set('q', 30);
    } });
    return { said: (await play(p, step)).join(' | '), n, sent: p.sent };
  };
  const on = await run(true);
  assert.equal(on.said, 'KILLED s1 3 times | KILLED s4 3 times');
  const off = await run(false);
  assert.match(off.said, /^KILLED s1 1 of 3 times: it did not stand up again \| .*SCRIPT sprig4 did not set 30/);
  // With script classes on their script raises them: then it is a fault, and no hook calls the row passed.
  const was = process.env.HARNESS_SCRIPT_CLASSES;
  process.env.HARNESS_SCRIPT_CLASSES = '1';
  try {
    assert.equal((await run(true)).said, 'KILLED s1 3 times | KILLED s4 3 times');
    await assert.rejects(run(false), /did not write 30 \(journal nothing\): KILLED s1 1 of 3 times.*no hook stands in/);
  } finally { if (was === undefined) delete process.env.HARNESS_SCRIPT_CLASSES; else process.env.HARNESS_SCRIPT_CLASSES = was; }
});

test('OT3-2599: a character killed among creatures that rise travels again and goes on where the count stood (co_10 30 in a party: dead after one blow, both stopped)', { skip }, async () => {
  const fight = async (deaths: number) => {
    let n = 0, blows = 0;
    const p = page({ cell: 'here', probe: { s1: body() }, on: (x, w) => {
      if (x.startsWith('mwscript:') && /PositionCell/.test(x)) w.state['away'] = false;
      if (!/^hitn:s1/.test(x) || w.probe['s1']!['dead'] || w.state['away']) return;
      if (++blows >= 2 && blows < 2 + deaths) { w.server.push('{"event":"player.death","id":2,"name":"A"}'); w.state['away'] = true; w.state['cell'] = 'shrine'; return; } // the others struck first
      n++; w.state['killCountOf'] = `s1=${n}`; w.probe['s1']!['dead'] = true;
      if (n < 3) setTimeout(() => { w.probe['s1']!['dead'] = false; }, 5); else w.set('q', 30);
    } });
    const ctx = { ...p.ctx, sleep: () => p.ctx.sleep() };
    const { playStep } = await s710();
    const step = { act: 'script', stage: 30, script: 'sprig4', seams: [], falls: [{ npc: 's1', ...HERE, n: 3 }] };
    const said = await playStep(ctx, p.c, {}, { id: 'q', steps: [step] }, step, 0).then((r: { seams: string[] }) => r.seams.join(' | '), (e: Error) => `STOPPED ${e.message}`) as string;
    return { said, hooked: p.sent.some((x) => x.startsWith('quest:')) };
  };
  const once = await fight(1);
  assert.match(once.said, /^DIED at s1, death 2 \(player\.death; respawned in "shrine"\): travelled again.*KILLED s1 3 times$/); assert.equal(once.hooked, false);
  assert.match((await fight(9)).said, /^STOPPED .*the character died/, 'not for ever');
});

test('OT3-2599: a talk a fighting speaker has begun by script goes on; closed, it is a fight and no word more (a2_2_6thhouse 49, both friends)', { skip }, async () => {
  const gares = async (fight: number) => {
    const p = page({ cell: 'here', probe: { gares: { ...body(), fight } }, on: (x, w) => {
      const lock = (granted: boolean): void => { w.state['dialogueLock'] = JSON.stringify(granted ? { ref: 'gares', granted } : { ref: 'gares', granted, reason: 'busy_combat' }); };
      if (x === 'bot:close' || x === 'bot:goodbye') { w.state['uiMode'] = 'none'; lock(false); if (fight >= 80) w.state['angry'] = true; }
      if (x === 'bot:topics') w.say(x, { topics: ['friendship'] });
      if (x === 'bot:talk:gares' && !w.state['angry']) { lock(true); w.state['uiMode'] = 'Dialogue'; w.say(x, { info: 'hi', topics: ['friendship'] }); }
      if (x === 'bot:topic:friendship') { w.say(x, { info: 'f' }); w.set('q', 49); }
    } });
    p.w.state['uiMode'] = 'Dialogue'; p.w.state['dialogueLock'] = '{"ref":"gares","granted":true}'; // his script, as they came near
    await play(p, { act: 'talk', stage: 49, npc: 'gares', ...HERE, topic: 'friendship', expectInfo: 'f', choices: [], seams: [] });
    return p.sent;
  };
  const sent = await gares(90);
  assert.ok(sent.indexOf('bot:topic:friendship') >= 0 && !sent.slice(0, sent.indexOf('bot:topic:friendship')).some((x) => x === 'bot:close' || x === 'bot:goodbye' || x.startsWith('bot:talk')), sent.join(' | '));
  assert.ok((await gares(30)).includes('bot:talk:gares'), 'a peaceful one is spoken to anew, as before');
});

test('OT3-2599: a spell the speaker\'s script asks for is given, never its local (bm_skaalattack 50)', { skip }, async () => {
  const on = (x: string, w: World) => { if (x === 'bot:talk:korst') w.say(x, { info: 'hi', topics: ['ill'] }); if (x === 'bot:topic:ill') { w.say(x, { info: 'k' }); w.set('q', 50); } if (x === 'bot:talk:drathas') w.say(x, { info: 'r' }); };
  const p = page({ cell: 'here', probe: { korst: body(), drathas: body() }, on, off: [] });
  await p.c.eval('window.omw.state.via = 1');
  await play(p, { act: 'talk', stage: 50, npc: 'korst', ...HERE, topic: 'ill', expectInfo: 'k', choices: [], seams: [{ k: 'spell', id: 'wolf blood', npc: 'korst', name: 'ill' }] });
  assert.ok(p.sent.some((x) => /->AddSpell "wolf blood"/.test(x)) && !p.sent.some((x) => x.startsWith('mvar:')), p.sent.join(' | '));
});

test('OT3-2599: another line with the same result goes on and is named; one with another result stops (mg_paydues 100)', { skip }, async () => {
  const on = (x: string, w: World) => { if (x === 'bot:talk:ranis') w.say(x, { info: 'hi', topics: ['dues'] }); if (x === 'bot:topic:dues') { w.say(x, { info: 'plain' }); w.set('q', 100); } };
  const step = { act: 'talk', stage: 100, npc: 'ranis', ...HERE, topic: 'dues', expectInfo: 'warm', choices: [], seams: [] };
  assert.match((await play(page({ cell: 'here', probe: { ranis: body() }, on }), { ...step, sameInfo: ['plain'] })).join(' | '), /OTHER LINE, same result: INFO plain answered for warm/);
  const other = { ...step, sameInfo: ['else'] };
  await assert.rejects(play(page({ cell: 'here', probe: { ranis: body() }, on: (x, w) => { on(x, w); w.set('q', 0); } }), other), /answered by INFO plain, the plan wants warm/);
});

test('OT3-2599: somebody calm only beside a companion is talked to beside them; still hostile there, the row calls it a defect of the game (bm_smugglers 90)', { skip }, async () => {
  const { playStep } = await s710();
  const step = { act: 'talk', stage: 90, npc: 'spur', ...HERE, topic: 'deal', expectInfo: 'd', choices: [], seams: [], beside: 'lus', within: 512 };
  const p = page({ cell: 'here', probe: { spur: body({ fight: 30 }), lus: body({ x: 100 }) }, on: (x, w) => { if (x === 'bot:talk:spur') w.say(x, { info: 'hi', topics: ['deal'] }); if (x === 'bot:topic:deal') { w.say(x, { info: 'd' }); w.set('q', 90); } } });
  const got = (await playStep(p.ctx, p.c, {}, { id: 'q', steps: [step] }, step, 0)).seams.join(' | ');
  assert.match(got, /BESIDE lus came along/);
  assert.match(got, /CALM spur: Fight 30, lus 100 u away/);
});

test('OT3-2599: after the second death beside the speaker nobody goes back (bm_smugglers 90 died 12 times)', { skip }, async () => {
  const { notTalkable, notTalkableNote } = await import(pathToFileURL(LIB).href);
  assert.deepEqual([notTalkable(3, 4), notTalkable(3, 5), notTalkable(0, 12)], [false, true, true]);
  assert.equal(notTalkableNote('spur', 2, 90), 'hostile, not talkable here: the character died 2 times in the talk to spur (Fight 90)');
});

test('OT3-2599: a talk that opens no window says what the page knew (va_vamphunter 10: calm, granted, no window)', { skip }, async () => {
  const p = page({ cell: 'here', probe: { dhau: body({ fight: 30, id: '@0x2' }) }, on: (x, w) => { if (x === 'bot:talk:dhau') { w.logs.push('[log] [mp] dialogue granted: dhau'); w.say(x, { ok: false, result: 'noopen' }); } if (x.startsWith('lscript:')) w.state['localScript'] = JSON.stringify({ nonce: x.split(':')[2], vars: { met: 1 } }); } });
  await assert.rejects(play(p, { act: 'talk', stage: 10, npc: 'dhau', ...HERE, topic: null, expectInfo: 'g', choices: [], seams: [] }), (e: Error) => {
    for (const want of [/noopen/, /window none/, /0 u away, alive/, /Fight 30/, /a copy of this character's own/, /"met":1/, /dialogue granted: dhau/]) assert.match(e.message, want);
    return true;
  });
});

test('OT3-865: a stage an earlier line already passed is not a block', { skip }, async () => {
  const { alreadyPast } = await load();
  assert.equal(alreadyPast(10, 5), true); // b5_sarethihort: the stage-5 line also set 10
  assert.equal(alreadyPast(5, 5), false);
  assert.equal(alreadyPast(null, 5), false);
  assert.equal(alreadyPast(undefined, 5), false);
  assert.equal(alreadyPast(50, undefined), false); // a rank or readmission step has no stage
});

test('OT3-865: the matrix path, and the checkout fallback when the path cannot be written', { skip }, async () => {
  const { matrixPath, fallbackPath } = await load();
  const p = { join, isAbsolute, basename };
  assert.equal(matrixPath({ QUEST_OUT: '/home/u/logs/qm.json' }, '/repo', 'r1', 'solo', p), '/home/u/logs/qm.json');
  assert.equal(matrixPath({ QUEST_OUT: 'out/qm.json' }, '/repo', 'r1', 'solo', p), '/repo/out/qm.json');
  assert.equal(matrixPath({}, '/repo', 'r1', 'pair', p), '/repo/quest-matrix/r1-pair.json');
  assert.equal(matrixPath({ HARNESS_SCRIPT_CLASSES: '1' }, '/repo', 'r1', 'solo', p), '/repo/quest-matrix/r1-solo-classes.json');
  assert.equal(fallbackPath('/repo', '/home/u/logs/qm-solo-349d6da7.json', p), '/repo/quest-matrix/qm-solo-349d6da7.json');
});

test('OT3-865: s710 uses the helpers, and the harness hands QUEST_OUT to the container', { skip }, async () => {
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  srcMatch(src, /from '\.\/_qmrun\.mjs'/);
  srcMatch(src, /seamOrder\(step\.seams\)/);
  srcMatch(src, /fallbackPath\(/);
  const sh = readFileSync(join(DIR, '..', '..', 'ci', 'jenkins', 'run-harness.sh'), 'utf8');
  srcMatch(sh, /QUEST_OUT_MOUNT/);
  srcMatch(sh, /\$\{SCRIPT_MOUNTS\} \$\{QUEST_OUT_MOUNT\}/);
  srcMatch(sh, /QUEST_OUT QUEST_FRESH QUEST_KEEPALIVE QUEST_PRESET; do/);
});

test('OT3-870: the approach measures what the Activate measures (3D), and a body out of the world is not followed', { skip }, async () => {
  const { standing, FELL_DZ } = await load();
  const me = { x: 0, y: 0, z: 0 };
  // 80f43aa0 pair, Eydis Fire-Eye: near on the flat, ~300 u at the Activate -> not there yet.
  const eydis = standing({ x: 100, y: 0, z: -284 }, me, 160)!;
  assert.equal(Math.round(eydis.flat), 100);
  assert.equal(Math.round(eydis.d), 301);
  assert.equal(eydis.ok, false);
  assert.equal(eydis.fell, false);
  assert.equal(eydis.dz, -284);
  // Lorbumol: 848955 u at the Activate, the same flat spot: a body falling out of the world.
  const lorbumol = standing({ x: 40, y: 30, z: -848955 }, me, 160)!;
  assert.equal(lorbumol.fell, true);
  assert.ok(FELL_DZ > 300 && FELL_DZ < 5_000);
  assert.equal(standing({ x: 60, y: 0, z: 8 }, me, 160)!.ok, true);
  assert.equal(standing(null, me, 160), null);
  assert.equal(standing({ x: 1, y: 1, z: 1 }, null, 160), null);
});

test('OT3-870: each try stands on another side, never the other player\'s', { skip }, async () => {
  const { approachSides } = await load();
  const a = approachSides(0, 3);
  assert.equal(a.length, 3);
  assert.equal(a[0], 0);
  assert.equal(new Set(a.map((x) => x.toFixed(3))).size, 3);
  // B takes side PI: none of A's sides comes within a quarter turn of it, and the reverse.
  for (const x of a) assert.ok(Math.abs(Math.cos(x) - Math.cos(Math.PI)) > 0.5, `A side ${x}`);
  for (const x of approachSides(Math.PI, 5)) assert.ok(Math.cos(x) < -0.4, `B side ${x}`);
  assert.equal(approachSides(1, 0).length, 1);
});

test('OT3-870: a failed approach says where the NPC and we stand, and which body', { skip }, async () => {
  const { describeStanding } = await load();
  const line = describeStanding({ x: 10.4, y: -20, z: -290, puppet: true, n: 2 }, { x: 0, y: 0, z: 0 });
  srcMatch(line, /npc \(10,-20,-290\) \[puppet 2 bodies\]/);
  srcMatch(line, /us \(0,0,0\)/);
  srcMatch(line, /dz -290/);
  srcMatch(describeStanding(null, { x: 0, y: 0, z: 0 }), /not in the probe/);
  srcMatch(describeStanding({ x: 0, y: 0, z: 0, dead: true }, null), /\[local dead\], us \(\?\)$/);
});

test('OT3-903: a puppet drawn off its spot says where its holder has it (hz)', { skip }, async () => {
  const { describeStanding } = await load();
  // f8a771dc solo a2_4_milo_hola_go: Blatta Hateria drawn at -147 under her deck; the row could
  // not say whether the peer's body was there too.
  const line = describeStanding({ x: 20566, y: -101316, z: -147, puppet: true, hz: 74.4 }, { x: 20630, y: -101315, z: 74 });
  srcMatch(line, /npc \(20566,-101316,-147\) \[puppet holder z 74\]/);
  srcMatch(describeStanding({ x: 0, y: 0, z: 0, puppet: true }, null), /\[puppet\]/, 'no hz (an older engine): nothing said');
  srcMatch(describeStanding({ x: 0, y: 0, z: 0, hz: 5 }, null), /\[local\]/, 'a local body has no holder');
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  srcMatch(src, /drawn at z \$\{Math\.round\(row\.z\)\}\$\{Number\.isFinite\(row\.hz\) \? `, its holder's at z/);
});

test('OT3-903: the matrix says what moved a placed NPC off its spot, from the peer and the client, pass or fail', { skip }, async () => {
  const { dropLines, DROP_LINE } = await load();
  const peer = [
    '[mp] actor authority GRANTED for 2,-13 epoch 3',
    '[mp] npc blatta hateria (o:1234): the grant snapshot of 2,-13 has it at (20576,-101309,-154), 240 under its spot -> put on its spot (20570,-101315,86) instead',
    '[mp] npc blatta hateria (o:1234) fell off its spot in 2,-13: body at (20570,-101315,-154) swimming, placed at (20570,-101315,86), 240 below; cell held 12s; no mp move in the last 120s: it fell -> put back on its spot (1 in 120s)',
    '[mp] npc blatta hateria (o:1234): the dialogue face-turn (onGround) dropped it from z 74 to -154 (228 down)',
    '[mp] npc blatta hateria (o:1234): a snap move puts it under its own spot: to (20570,-101315,-154), placed at (20570,-101315,86), 240 below',
    '[mp] puppet far-gap snap: 300 u off (flat 20, dz 280) for 2.1 s (o:9)',
  ].join('\n');
  const seen = new Set<string>();
  const got = dropLines(peer, seen);
  assert.equal(got.length, 4, got.join(' | '));
  srcMatch(got[0] ?? '', /grant snapshot/);
  srcMatch(got[1] ?? '', /it fell/);
  assert.deepEqual(dropLines(peer, seen), [], 'a line is said once, however often the tail is read again');
  const client = '[log] [mp] puppet far-gap snap: 228 u off (flat 4, dz 228: off its holder\'s floor) for 2.0 s (o:5)  (x3)';
  const c1 = dropLines(client, seen);
  assert.equal(c1.length, 1);
  assert.ok(!/\(x3\)$/.test(c1[0] ?? ''), 'the deduplicated tail\'s count is not part of the line');
  assert.deepEqual(dropLines(client.replace('(x3)', '(x4)'), seen), [], '...so the same line with a new count is not said again');
  assert.ok(!DROP_LINE.test('[mp] puppet far-gap snap: 300 u off (flat 290, dz 10) for 2.1 s (o:9)'), 'a flat far gap is no drop');
  assert.equal(dropLines(Array.from({ length: 30 }, (_, i) => `x ${i} fell off its spot`).join('\n'), new Set(), 5).length, 5, 'bounded per call');
  assert.deepEqual(dropLines(undefined, new Set()), []);
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  srcMatch(src, /dropLines\(ctx\.peerLogTail \? ctx\.peerLogTail\(20_000\) : '', dropSeen\)/, 's710 reads the peer log after every plan');
  srcMatch(src, /dropLines\(cl\.logTail \? cl\.logTail\(5_000\) : '', dropSeen\)/, '...and each client console');
});

test('OT3-870: after a too-far, approach again; anything unknown fails', { skip }, async () => {
  const { afterTalk } = await load();
  assert.equal(afterTalk({ result: 'too-far:303' }, null, 'eydis fire-eye'), 'approach');
  assert.equal(afterTalk({ result: 'no-npc' }, null, 'x'), 'fail');
  assert.equal(afterTalk(null, null, 'x'), 'fail');
});

test('OT3-870: moveNear measures with standing(), turns with approachSides(), warps last', { skip }, async () => {
  const src = readFileSync(join(DIR, '_dialogue.mjs'), 'utf8');
  srcMatch(src, /from '\.\/_qmrun\.mjs'/);
  srcMatch(src, /approachSides\(side, tries\)/);
  srcMatch(src, /standing\(t, me, reach\)/);
  srcMatch(src, /WARP beside/);
  srcMatch(src, /afterTalk\(r, lock, npc, opened, !!opts\.firstTalk\)/);
  srcNoMatch(src, /const flat = /); // the flat-only measure is gone
});

test('OT3-872: a window left open is closed and the NPC Activated again; a ForceGreeting that keeps opening is the talk', { skip }, async () => {
  const { afterTalk } = await load();
  // 80f43aa0: Hlireni Indavel's and Duldrar Saren's own conversations were up at the Activate.
  const hlireni = { ref: 'hlireni indavel', granted: true };
  assert.equal(afterTalk({ result: 'window-open:Dialogue' }, hlireni, 'hlireni indavel', 1), 'clear');
  assert.equal(afterTalk({ result: 'window-open:Dialogue' }, hlireni, 'Hlireni Indavel', 2), 'adopt');
  // Persius Mercius: Lorbumol's dialogue left open across the dead seam's trip (lock released).
  const lorbumol = { ref: 'lorbumol gro-aglakh', granted: false };
  assert.equal(afterTalk({ result: 'window-open:Dialogue' }, lorbumol, 'persius mercius', 1), 'clear');
  assert.equal(afterTalk({ result: 'window-open:Dialogue' }, lorbumol, 'persius mercius', 3), 'clear');
  // Another kind of window is closed, never adopted.
  assert.equal(afterTalk({ result: 'window-open:Barter' }, hlireni, 'hlireni indavel', 2), 'clear');
  assert.equal(afterTalk({ result: 'window-open:Dialogue' }, null, 'x', 2), 'clear');
  // OT3-1417: a firstTalk greeting that opened during the Activate is adopted at once (closing it
  // spends TalkedToPC); somebody else's, or without firstTalk, is still closed.
  const dralas = { ref: 'dralas gilu', granted: true };
  assert.equal(afterTalk({ result: 'window-open:Dialogue' }, dralas, 'dralas gilu', 1, true), 'adopt');
  assert.equal(afterTalk({ result: 'window-open:Dialogue' }, dralas, 'dralas gilu', 1), 'clear');
  assert.equal(afterTalk({ result: 'window-open:Dialogue' }, lorbumol, 'persius mercius', 1, true), 'clear');
});

test('OT3-872: a speaker not at its spot is enabled, fetched, or reported disabled for the character', { skip }, async () => {
  const { unseenAction } = await load();
  assert.equal(unseenAction({ seen: true, disabled: false, enableable: true }), 'ok');
  // Sondaale of Shimmerene: Startup disables her, a line enables her.
  assert.equal(unseenAction({ seen: false, disabled: true, enableable: true }), 'enable');
  assert.equal(unseenAction({ seen: false, disabled: false, enableable: true, tried: ['enable'] }), 'fetch');
  // Mehra Milo: enabled, moved to the holding cells by Caius's line -> fetched once.
  assert.equal(unseenAction({ seen: false, disabled: false, enableable: false }), 'fetch');
  assert.equal(unseenAction({ seen: false, disabled: false, enableable: false, tried: ['fetch'] }), 'gone');
  // Disabled here for this character and nothing enables it: blocked, not fetched.
  assert.equal(unseenAction({ seen: false, disabled: true, enableable: false }), 'disabled');
  assert.equal(unseenAction({ seen: false, disabled: true, enableable: true, tried: ['enable'] }), 'disabled');
});

test('OT3-872: the fetch line: PositionCell, outdoors too, by the name of any outdoor cell (Position leaves whoever is indoors where they are: Pemenie, mv_traderabandoned 100)', { skip }, async () => {
  const { fetchLine } = await load();
  assert.equal(fetchLine('mehra milo', { name: 'Vivec, Library of Vivec', interior: true }, [-1.4, 2.6, -300]),
    '"mehra milo"->PositionCell -1 3 -290 0 "Vivec, Library of Vivec"');
  assert.equal(fetchLine('alvela saram', { name: '3,-13', interior: false }, [30000, -105000, 600]),
    '"alvela saram"->PositionCell 30000 -105000 610 0 "Seyda Neen"');
});

test('OT3-872: s710 closes leftover windows, brings an unseen NPC, and says which greeting gave no topics', { skip }, async () => {
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  srcMatch(src, /await clearWindows\(ctx, c, 'from the last step'\)/);
  assert.equal((src.match(/seams\.push\(\.\.\.await bringNpc\(ctx, c, cells, step\)\)/g) ?? []).length, 4); // the kill step; the talk's trip again after a death at the Activate (OT3-889), in the conversation (OT3-898), and back to the speaker after the arrival (OT3-911)
  srcMatch(src, /brought = begun \? \[\] : await bringNpc\(ctx, c, cells, step\);/); // the talk step, retried after a death (OT3-884)
  srcMatch(src, /unseenAction\(\{ seen, dead, disabled: !!off\[step\.npc\]/);
  srcMatch(src, /greeting INFO \$\{r\.info/);
  srcNoMatch(src, /enableIfUnseen/);
  const dlg = readFileSync(join(DIR, '_dialogue.mjs'), 'utf8');
  srcMatch(dlg, /await clearWindows\(ctx, c, `before talking to/);
});

test('OT3-881: a kill is blows through the holder (hitn:), never a client-side killnpc: of our puppet', { skip }, async () => {
  const { killHit, afterHit, KILL_DAMAGE, KILL_REHIT_MS } = await load();
  // One blow under the server's cap: [limits] maxHitDamage in config.default.toml (a blow over it is
  // dropped as "damage.health over cap" and the victim never dies).
  const cfg = readFileSync(join(process.cwd(), 'config.default.toml'), 'utf8');
  const cap = Number(/^maxHitDamage\s*=\s*(\d+)/m.exec(cfg)?.[1]);
  assert.ok(cap > 0 && KILL_DAMAGE <= cap, `KILL_DAMAGE ${KILL_DAMAGE} over maxHitDamage ${cap}`);
  assert.equal(killHit('dovres verethi'), `hitn:dovres verethi:${KILL_DAMAGE}`);
  assert.equal(killHit(' rat_cave_fgrh ', 40.4), 'hitn:rat_cave_fgrh:40');
  assert.throws(() => killHit(''), /no record/);
  // The tally is the character's GetDeadCount (WorldKillCount): done at `want`, a blow in flight is
  // waited for, a lost one is struck again.
  assert.equal(afterHit({ tally: 1, want: 1, sinceHitMs: 0 }), 'done');
  assert.equal(afterHit({ tally: 3, want: 2, sinceHitMs: 99_999 }), 'done');
  assert.equal(afterHit({ tally: 0, want: 1, sinceHitMs: KILL_REHIT_MS - 1 }), 'wait');
  assert.equal(afterHit({ tally: 0, want: 1, sinceHitMs: KILL_REHIT_MS }), 'hit');
  assert.equal(afterHit({ tally: 0, want: 1, sinceHitMs: Date.now() }), 'hit'); // the first blow (hitAt 0)
  // s710: the dead seam, the kill step and the escort's clear (OT3-936) kill through the holder;
  // killnpc: is gone (s40 pins that a client kill of a peer-owned NPC reaches no one, so it can
  // never move a quest).
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  srcNoMatch(src, /c\.cmd\(`killnpc:/);
  assert.equal((src.match(/await killThroughHolder\(ctx, c, /g) ?? []).length, 7); // and whom a script waits to see dead, whom the first victim's script calls in, and one more when a death was counted twice
  srcMatch(src, /await c\.cmd\(killHit\(rec\)\)/);
  srcMatch(src, /afterHit\(\{ tally: await deadCount\(c, rec\), want/);
});

test('OT3-881: a blocked row keeps what the runner said; the client log tail goes to the scenario log', { skip }, async () => {
  const { splitWhy } = await load();
  const head = 'timeout (30000ms) waiting for: qm-a: seam {"k":"dead"}: GetDeadCount dovres verethi reached 1';
  const diag = ' (killCountOf dovres verethi=0; probe row {"dead":false,"hp":104})';
  const tail = '[log] [09:48:19.536 I] [mp] actor dovres verethi alive on its holder (hp 104.0), dead here: stood up\n' + 'x'.repeat(3_000);
  const r = splitWhy(`${head}\n--- last logs ---\n${tail}${diag}`);
  assert.equal(r.why, head); // the 400-character slice of head + tail lost everything after the tail
  assert.equal(r.tail.length, 1_500);
  assert.ok(r.tail.endsWith(diag));
  assert.deepEqual(splitWhy(head + diag), { why: head + diag, tail: '' });
  assert.equal(splitWhy('y'.repeat(2_000)).why.length, 900);
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  assert.equal((src.match(/const w = splitWhy\(e\.message\)/g) ?? []).length, 2); // A and B
  srcNoMatch(src, /why = String\(e\.message\)\.slice\(0, 400\)/);
});

test('OT3-884: a greeting the last kill step\'s script forced is passed once the journal reads its stage; the kill waits for its stage or later', { skip }, async () => {
  const { stepPassed } = await load();
  // FG_Vas: ulyneFollow writes 70 and ForceGreetings; Ulyne's greeting writes 80 before we look.
  assert.equal(stepPassed(80, { stage: 80, forced: true }), true);
  assert.equal(stepPassed(85, { stage: 80, forced: true }), true);
  assert.equal(stepPassed(70, { stage: 80, forced: true }), false);
  assert.equal(stepPassed(80, { stage: 80 }), false); // not forced: our talk plays it
  assert.equal(stepPassed(null, { stage: 0, forced: true }), false);
  assert.equal(stepPassed(undefined, { stage: 80, forced: true }), false);
  assert.equal(stepPassed(10, { stage: 5 }), true); // alreadyPast still holds
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  srcMatch(src, /if \(stepPassed\(at, step\)\)/);
  const kill = src.slice(src.indexOf("if (step.act === 'kill') {"), src.indexOf('// talk. The seams that travel'));
  srcMatch(kill, /await afterDeath\(ctx, c, plan, step, seams\)/);
  srcNoMatch(kill, /waitFor\(stageExpr\(plan\.id, step\.stage\), STAGE_MS/);
});

test('OT3-884: a dead seam over several cells kills cell by cell, as many as stand in each (FG_RatHunt: 1 in the house, 2 in the storage)', { skip }, async () => {
  const { killSpots } = await load();
  const seam = { k: 'dead', npc: 'rat_cave_fgrh', n: 3, cell: 'house', pos: [755, 3, 27],
    spots: [{ cell: 'storage', pos: [122, -169, 72] }, { cell: 'house', pos: [755, 3, 27] }, { cell: 'storage', pos: [245, -119, 72] }] };
  assert.deepEqual(killSpots(seam), [{ cell: 'house', pos: [755, 3, 27], count: 1 }, { cell: 'storage', pos: [122, -169, 72], count: 2 }]);
  assert.deepEqual(killSpots({ k: 'dead', npc: 'x', cell: 'c', pos: [1, 2, 3] }), [{ cell: 'c', pos: [1, 2, 3], count: 1 }]);
  assert.deepEqual(killSpots({ k: 'dead', npc: 'x', n: 2 }), [{ cell: null, pos: null, count: 2 }]);
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  const dead = src.slice(src.indexOf("case 'dead': {"), src.indexOf('default: break; // unsupported'));
  srcMatch(dead, /const spots = killSpots\(s\)/);
  srcMatch(dead, /for \(const spot of route\)/);
  srcMatch(dead, /goTo\(ctx, c, cells, spot\.cell, spot\.pos\)/);
});

test('OT3-884: a character a seam\'s victim killed is seen dying in the server log and travels again (a1_sleepers_neldris: Dagoth Hlevul)', { skip }, async () => {
  const { deathsOf } = await load();
  const log = [
    '{"ts":"2026-11-21T15:03:49.098Z","level":"info","event":"player.death","id":2,"name":"qm-a-mwqjeo8w"}',
    '{"ts":"2026-11-21T15:03:49.099Z","level":"info","event":"respawn.sent","id":2,"cellKey":"-2,-9","via":"configured","weakened":false}',
    '{"ts":"2026-11-21T15:05:00.000Z","level":"info","event":"player.death","id":3,"name":"qm-b-mwqjeo8w"}',
  ].join('\n');
  assert.equal(deathsOf(log, 'qm-a-mwqjeo8w'), 1);
  assert.equal(deathsOf(log, 'qm-b-mwqjeo8w'), 1);
  assert.equal(deathsOf(log, 'qm-a'), 0); // a prefix of another name is not that character
  assert.equal(deathsOf('', 'x'), 0);
  assert.equal(deathsOf(undefined, 'x'), 0);
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  const talk = src.slice(src.indexOf('const ordered = seamOrder(step.seams);'));
  assert.ok(talk.indexOf('let died = deaths();') < talk.indexOf('for (const s of trips)'), 'the count is taken before the seams travel');
  srcMatch(talk, /if \(now > died && tries < 2\)/);
  srcMatch(talk, /DIED \(player\.death/);
});

test('OT3-889: a death since the last step is a seam, a death in a step heads its block, and the kill and the talk travel again', { skip }, async () => {
  const { diedNote, unseenAction } = await load();
  // fb598a53 pair: fg_telasero A died to Telasero's dreamers after step 70 and "fetched" Sondaale
  // through Seyda Neen's door; b2_ahemmusasafe A died as Hlireni's window opened ("closed-again").
  assert.equal(diedNote(0, '-2,-9'), '');
  assert.equal(diedNote(-1, '-2,-9'), '');
  srcMatch(diedNote(1, '-2,-9'), /^\[the character died once since the last step \(player\.death\); it stands in "-2,-9" now\] $/);
  srcMatch(diedNote(2, 'x'), /died 2 times/);
  // ...and the note goes FIRST: the why keeps 900 characters of the head.
  const why = diedNote(1, '-2,-9') + 'talk to hlireni indavel: ' + 'x'.repeat(2000);
  assert.ok(why.slice(0, 900).includes('died once'));
  // B's escort lay dead (Sondaale of Shimmerene, "no-npc"): blocked as dead, never talked to.
  assert.equal(unseenAction({ seen: true, dead: true, disabled: false, enableable: true }), 'dead');
  assert.equal(unseenAction({ seen: true, dead: false, disabled: false, enableable: true }), 'ok');
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  const step = src.slice(src.indexOf('async function playStep('), src.indexOf('async function playStepHere('));
  srcMatch(step, /const before = c\.qmDeaths \?\? now;/);
  srcMatch(step, /DIED \(player\.death x\$\{now - before\} since the last step/);
  srcMatch(step, /const note = diedNote\(deathCount\(ctx, c\) - before/);
  srcMatch(step, /if \(note \|\| kept\) e\.message = note \+ \(kept \? `\[\$\{kept\}\] ` : ''\) \+ e\.message;/); // OT3-892: the death note stays first
  srcMatch(step, /finally \{\s*c\.qmDeaths = deathCount\(ctx, c\);/);
  // The kill stops striking once the character died (b6_omanihort A: 12 blows from Seyda Neen) ...
  const kill = src.slice(src.indexOf('async function killThroughHolder('), src.indexOf('/** A living actor of that record'));
  srcMatch(kill, /died0 = deathCount\(ctx, c\), written = ''\) \{/); // OT3-892: the caller's count, else its own
  srcMatch(kill, /diedSince\(died0, deathCount\(ctx, c\)\)/);
  srcMatch(kill, /\{ died: true \}/);
  // ... and the dead seam visits the spot again, once.
  const dead = src.slice(src.indexOf("case 'dead': {"), src.indexOf('default: break; // unsupported'));
  srcMatch(dead, /if \(!\(e\.died \|\| diedSince\(died0, deathCount\(ctx, c\)\)\) \|\| again >= 1\) throw e;/);
  // ms_trerayna_bounty on fa9f1157: the kill had counted and the character fell in the same fight; the second try must not
  // wait for another living victim beside the character's own corpse.
  const enough = dead.indexOf('if (again > 0 && ((k = await deadCount(c, s.npc)) >= n || await written())) break;');
  assert.ok(enough > 0 && enough > dead.indexOf('await goTo(') && enough < dead.indexOf('await c.waitFor(held.written ? `(${standing('), 'the count is asked again before the wait');
  srcMatch(dead, /DIED during the kill/);
  // The talk travels again after a death at it, twice at most.
  const talk = src.slice(src.indexOf('for (let again = 0, fetched = false, asked = false; ; again++)'));
  srcMatch(talk, /if \(again < 2 && deathCount\(ctx, c\) > d0\)/);
  srcMatch(talk, /await goTo\(ctx, c, cells, step\.cell, step\.pos, side\);/);
  // bringNpc: a dead body is "dead", not seen (OT3-933: after the shared reset wait, when it is not ours).
  srcMatch(src, /if \(act === 'dead'\) \{[\s\S]{0,600}?throw new Blocked\(r \? r\.note : `\$\{step\.npc\} lies dead in /);
});

test('OT3-889: a speaker drawn on another floor than its placed spot is fetched back to it (Blatta Hateria under her deck)', { skip }, async () => {
  const { offSpot, OFF_SPOT_DZ } = await load();
  assert.equal(OFF_SPOT_DZ, 150);
  // a2_4_milo_hola_go solo, fb598a53: placed on the deck at z 86, drawn at -154 (in the harbour).
  assert.equal(offSpot({ z: -154 }, [20570, -101315, 86]), true);
  assert.equal(offSpot({ z: 80 }, [20570, -101315, 86]), false); // on her deck
  assert.equal(offSpot({ z: 86 - 150 }, [0, 0, 86]), false); // the limit itself is the same floor
  assert.equal(offSpot(null, [0, 0, 0]), false);
  assert.equal(offSpot({ z: 0 }, undefined), false);
  assert.equal(offSpot({ z: 0 }, [1, 2]), false);
  assert.equal(offSpot({ z: Number.NaN }, [0, 0, 0]), false);
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  const talk = src.slice(src.indexOf('for (let again = 0, fetched = false, asked = false; ; again++)'));
  srcMatch(talk, /if \(!fetched && \/could not get within\/\.test\(e\.message\) && offSpot\(row, step\.pos\)\)/);
  srcMatch(talk, /fetchLine\(step\.npc, target, step\.pos\)/);
  srcMatch(talk, /FETCH \$\{step\.npc\} back to its spot/);
});

test('OT3-888: an hour seam rests to the hour across midnight; the step is met within an hour of it (A1_SleepersAwake: sleeperOn at 22:00)', { skip }, async () => {
  const { restHoursTo, hourNear } = await load();
  assert.equal(restHoursTo(9, 22), 13);
  assert.equal(restHoursTo(23, 22), 23);
  assert.equal(restHoursTo(22.2, 22), 0);
  assert.equal(restHoursTo(21.8, 22), 0);
  assert.equal(restHoursTo(9.1, 0), 15); // 14.9 h, rounded up to the quarter
  assert.equal(hourNear(23.5, 22), false);
  assert.equal(hourNear(22.9, 22), true);
  assert.equal(hourNear(0.5, 23.8), true); // across midnight
  assert.equal(hourNear(NaN, 22), false);
  assert.equal(hourNear(undefined, 22), false);
});

test('OT3-888: a plan nothing writes is orphan, not no-path; a firstTalk topic is never asked in a second conversation', { skip }, async () => {
  const { emptyVerdict, unofferedTopic } = await load();
  assert.equal(emptyVerdict({ orphan: true }), 'orphan');
  assert.equal(emptyVerdict({}), 'no-path');
  assert.equal(emptyVerdict(null), 'no-path');
  assert.equal(unofferedTopic({ firstTalk: true }, true), 'fail');
  assert.equal(unofferedTopic({ firstTalk: true }, false), 'teach-and-retalk'); // known before: the old way
  assert.equal(unofferedTopic({}, false), 'teach-and-retalk');
});

test('OT3-892: a death before the first blow or before the victim is seen travels again; the character is kept alive, and the row says so', { skip }, async () => {
  const { keepAliveOn, keepAliveHp, keptAliveNote, diedSince } = await load();
  // On by default; QUEST_KEEPALIVE=0 lets the level-1 character die as it would.
  assert.equal(keepAliveOn({}), true);
  assert.equal(keepAliveOn({ QUEST_KEEPALIVE: '0' }), false);
  assert.equal(keepAliveOn({ QUEST_KEEPALIVE: 'off' }), false);
  // The refill: a living character below its maximum goes back to it; full, dead or unreported: nothing.
  assert.equal(keepAliveHp('12.5/40'), 40);
  assert.equal(keepAliveHp('39.9/40'), 40);
  assert.equal(keepAliveHp('40/40'), null);
  assert.equal(keepAliveHp('0/40'), null); // a corpse is stood up by the respawn, never "healed" (OT3-322)
  assert.equal(keepAliveHp('-3/40'), null);
  assert.equal(keepAliveHp(''), null);
  assert.equal(keepAliveHp('x/y'), null);
  // The seam names how often and how low, or is absent.
  assert.equal(keptAliveNote({ refills: 0, low: 40, max: 40 }), '');
  srcMatch(keptAliveNote({ refills: 3, low: 7.6, max: 40 }), /^KEPT ALIVE: 3 sethp refill\(s\), lowest health 8\/40 /);
  // 2771453d pair A, fg_tenimbounty: Rels Tenim killed the character before the first blow, which
  // OT3-889's "hits > 0" and its own start count missed: counted from before the trip, it is a death.
  assert.equal(diedSince(3, 4), true);
  assert.equal(diedSince(3, 3), false);
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  const kill = src.slice(src.indexOf('async function killThroughHolder('), src.indexOf('/** A living actor of that record'));
  srcNoMatch(kill, /hits > 0 &&/);
  srcMatch(kill, /if \(act === 'hit' && diedSince\(died0, deathCount\(ctx, c\)\)\)/);
  // The dead seam: the count is taken before goTo, and the standing wait sits inside the retry
  // (a2_1_kurapli_zallay A: Zallay killed it before "seen standing", which then timed out in Seyda Neen).
  const dead = src.slice(src.indexOf("case 'dead': {"), src.indexOf('default: break; // unsupported'));
  const d0 = dead.indexOf('const died0 = deathCount(ctx, c);');
  assert.ok(d0 > 0 && d0 < dead.indexOf('await goTo(ctx, c, cells, spot.cell, spot.pos)'), 'died0 before the trip');
  assert.ok(dead.indexOf('try {') < dead.indexOf('await c.waitFor(held.written ? `(${standing(s.npc)'), 'the standing wait inside the retry');
  srcMatch(dead, /killThroughHolder\(ctx, c, s\.npc, k \+ 1, `seam \$\{label\}`, died0, held\.written\)/);
  // A kill step travels again after a death too, once.
  const step = src.slice(src.indexOf("if (step.act === 'kill') {"), src.indexOf('async function killStep('));
  srcMatch(step, /const died0 = deathCount\(ctx, c\);\s*try \{\s*await killStep\(ctx, c, cells, step, side, seams, died0, todo, reachedExpr\(plan, step\)\);/);
  srcMatch(step, /if \(again >= 1 \|\| !\(e\.died \|\| diedSince\(died0, deathCount\(ctx, c\)\)\)\)/);
  srcMatch(step, /DIED at the kill of/);
  // keepAlive runs around every step and its seam rides the row (or the block).
  const play = src.slice(src.indexOf('async function playStep('), src.indexOf('async function playStepHere('));
  srcMatch(play, /const stopKeepAlive = KEEPALIVE \? keepAlive\(ctx, c\) : async \(\) => '';/);
  srcMatch(play, /return \{ seams: \[\.\.\.pre, \.\.\.got\.seams, \.\.\.\(kept \? \[kept\] : \[\]\)\] \};/);
  srcMatch(play, /const hp = keepAliveHp\(stats\);\s*if \(hp !== null\) \{ await c\.cmd\(`sethp:\$\{hp\}`, 10_000\); st\.refills\+\+; \}/);
  srcMatch(src, /const KEEPALIVE = keepAliveOn\(process\.env\);/);
});

test('OT3-891: a script line runs on a ref the hook can find: never a hidden marker or a leveled spawn; outdoors a neighbour\'s via', { skip }, async () => {
  const { viaFor, HIDDEN_MARKERS } = await load();
  // pair on 2771453d: 0,-7's via was prisonmarker ("nearestContentRef prisonmarker: none of 9 cells; saw []").
  const cells = { '0,-7': { via: 'prisonmarker' }, "balmora, caius cosades' house": { via: 'in_hlaalu_loaddoor_01' } };
  assert.equal(viaFor('0,-7', cells, {}), null);
  assert.equal(viaFor('0,-7', cells, { 'dralas gilu': { id: '0x1031f86' } }), 'dralas gilu');
  // solo: 0,-8 has no via; the probe's mudcrab is a leveled spawn ("saw [@0xb7@0,-8 ... content=nil]").
  assert.equal(viaFor('0,-8', cells, { mudcrab: { id: '@0xb7' } }), null);
  assert.equal(viaFor('0,-8', cells, { mudcrab: { id: '@0xb7' }, 'dead one': { id: '0x10', dead: true }, 'ra:x': { id: '0x11' }, 'fargoth': { id: '0x12' } }), 'fargoth');
  // A neighbouring exterior cell's via is in the 3x3 the hook searches; two cells away is not.
  const fixed = { '0,-7': { via: 'ex_nord_door_01' } };
  assert.equal(viaFor('0,-8', fixed, { mudcrab: { id: '@0xb7' } }), 'ex_nord_door_01');
  assert.equal(viaFor('0,-9', fixed, {}), null);
  assert.equal(viaFor("balmora, caius cosades' house", cells, {}), 'in_hlaalu_loaddoor_01');
  assert.equal(viaFor('somewhere', {}, {}), null);
  for (const m of ['prisonmarker', 'divinemarker', 'templemarker', 'northmarker']) assert.ok(HIDDEN_MARKERS.has(m));
  // the move's console is read after the wait, not before the line was sent
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  const go = src.slice(src.indexOf('async function goTo('), src.indexOf('/** Meet one seam'));
  srcMatch(go, /within\([\s\S]*throw new Error\([^\n]*console: \$\{c\.logMatches/);
  srcMatch(src, /viasFor\(here, cells,/);
});

test('OT3-891: the greeting is the first response that is no voice bark; a first conversation already open is the talk', { skip }, async () => {
  const { greetingInfo, adoptOpenTalk } = await load();
  // solo on 2771453d: the "greeting" named was 1282210422208319210, an Attack voice said after it.
  const r = { info: '1282210422208319210', responses: [{ type: 'greeting', info: '1357629128158639483' }, { type: 'voice', info: '1282210422208319210' }] };
  assert.equal(greetingInfo(r), '1357629128158639483');
  assert.equal(greetingInfo({ info: '5', responses: [] }), '5');
  assert.equal(greetingInfo({ info: '5', responses: [{ type: 'voice', info: '6' }] }), '5');
  assert.equal(greetingInfo(null), '');
  const lock = { ref: 'grand inquisitor', granted: true };
  assert.equal(adoptOpenTalk({ mode: 'Dialogue', lock, npc: 'Grand Inquisitor', firstTalk: true }), true);
  assert.equal(adoptOpenTalk({ mode: 'Dialogue', lock, npc: 'grand inquisitor', firstTalk: false }), false);
  assert.equal(adoptOpenTalk({ mode: 'Dialogue', lock: { ref: 'brelo athelvis', granted: true }, npc: 'grand inquisitor', firstTalk: true }), false);
  assert.equal(adoptOpenTalk({ mode: 'Dialogue', lock: { ref: 'grand inquisitor', granted: false }, npc: 'grand inquisitor', firstTalk: true }), false);
  assert.equal(adoptOpenTalk({ mode: 'Inventory', lock, npc: 'grand inquisitor', firstTalk: true }), false);
  assert.equal(adoptOpenTalk({ mode: 'none', lock: null, npc: 'grand inquisitor', firstTalk: true }), false);
  const dlg = readFileSync(join(DIR, '_dialogue.mjs'), 'utf8');
  srcMatch(dlg, /if \(adoptOpenTalk\(\{ mode: [^\n]*firstTalk: !!opts\.firstTalk, helloGreets: opts\.helloGreets \}\)\)/);
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  srcMatch(src, /talkTo\(ctx, c, step\.npc, \{ side, firstTalk: !!step\.firstTalk \|\| await theirsAndHostile\(c, step\), helloGreets: step\.helloGreets, stop: enough \}\)/);
  srcMatch(src, /greeting INFO \$\{greetingInfo\(greet\)/);
});

test('OT3-898: a death inside the conversation talks again; in pair A leaves for its next cell before B plays', { skip }, async () => {
  const { talkAgainAfterDeath, leaveAhead } = await load();
  // solo b2_ahemmusasafe 30 on 358f964e: died between the answer and choice 2 ("no-dialogue").
  assert.equal(talkAgainAfterDeath(0, 3, 4), true);
  assert.equal(talkAgainAfterDeath(1, 4, 5), true);
  assert.equal(talkAgainAfterDeath(2, 5, 6), false, 'twice at most');
  assert.equal(talkAgainAfterDeath(0, 3, 3), false, 'no death: the block stands');
  // pair fg_telasero on 358f964e: A stood in Telasero through B's 75 and saw Sondaale die.
  const s75 = { act: 'talk', cell: 'telasero, lower level', pos: [7831, 7545, -824] };
  const s100 = { act: 'talk', cell: 'sadrith mora, wolverine hall: fighter\'s guild', pos: [55, 61, 10] };
  assert.deepEqual(leaveAhead(s75, s100), { cell: s100.cell, pos: s100.pos });
  assert.equal(leaveAhead(s75, { act: 'talk', cell: 'Telasero, Lower Level', pos: [1, 2, 3] }), null, 'the same cell');
  assert.equal(leaveAhead(s75, { act: 'script' }), null, 'a script step may need A where it stands');
  assert.equal(leaveAhead(s75, undefined), null, 'the last step');
  assert.deepEqual(leaveAhead(s75, { act: 'kill', cell: '1,2', pos: [0, 0, 0] }), { cell: '1,2', pos: [0, 0, 0] });
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  srcMatch(src, /talkAgainAfterDeath\(life, dLife, deathCount\(ctx, c\)\)/);
  srcMatch(src, /r = await converse\(ctx, c, cells, plan, step, side, seams, taughtEarly, enough\)/);
  srcMatch(src, /const ahead = b \? leaveAhead\(step, plan\.steps\[plan\.steps\.indexOf\(step\) \+ 1\]\) : null;/);
});

test('OT3-896: a conversation a Hello ForceGreeting opened before the Activate is the talk; a pair row says why B blocked', { skip }, async () => {
  const { adoptOpenTalk } = await load();
  // The Grand Inquisitor's window on 2771453d/358f964e: vanilla's Hall of Processing Hello line
  // (247923152300814562: Dunmer, that cell, TalkedToPC 0, result ForceGreeting), no script of his.
  const lock = { ref: 'grand inquisitor', granted: true };
  assert.equal(adoptOpenTalk({ mode: 'Dialogue', lock, npc: 'grand inquisitor', helloGreets: '247923152300814562' }), true);
  // Hlireni Indavel's stage-20 step is no firstTalk; before OT3-896 her forced window was closed.
  const hl = { ref: 'hlireni indavel', granted: true };
  assert.equal(adoptOpenTalk({ mode: 'Dialogue', lock: hl, npc: 'hlireni indavel', firstTalk: false, helloGreets: '25270130051054127635' }), true);
  assert.equal(adoptOpenTalk({ mode: 'Dialogue', lock: hl, npc: 'hlireni indavel', firstTalk: false }), false);
  assert.equal(adoptOpenTalk({ mode: 'Dialogue', lock: { ref: 'fieryra', granted: true }, npc: 'hlireni indavel', helloGreets: '25270130051054127635' }), false);
  assert.equal(adoptOpenTalk({ mode: 'Dialogue', lock: { ref: 'hlireni indavel', granted: false }, npc: 'hlireni indavel', helloGreets: '25270130051054127635' }), false);
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  // 358f964e pair: "B=blocked@100" for a2_4_miloprisonsafe with no reason anywhere in the log.
  srcMatch(src, /\$\{rowB\?\.blocked \? ` B why: \$\{rowB\.why\}` : ''\}/);
});

test('OT3-909: a dead seam that killed the character travels again toughened (Dren\'s villa: Galos Farethi\'s katana outhits 35 health)', { skip }, async () => {
  const { toughenSteps, TOUGH_HP } = await load();
  assert.equal(typeof toughenSteps, 'function', '_qmrun.mjs exports toughenSteps');
  assert.ok(TOUGH_HP! >= 155, 'the toughened maximum holds two full katana chops (~60 each) between refills');
  assert.equal(toughenSteps!('0/35'), 3, 'a level-1 corpse: 35 -> 215 in three 60-point steps');
  assert.equal(toughenSteps!('35/35'), 3, 'stood up by the respawn');
  assert.equal(toughenSteps!(''), 3, 'no report yet: a level-1 maximum is assumed');
  assert.equal(toughenSteps!('100/215'), 0, 'already toughened (a second seam of the plan)');
  assert.equal(toughenSteps!('50/180'), 1);
  assert.equal(toughenSteps!('0/35', { keepAlive: false }), 0, 'QUEST_KEEPALIVE=0 lets it die as a level-1 character');
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  // The retry of the dead seam (OT3-889/892) toughens before it travels again, from where the
  // respawn stands; before OT3-909 it went back at 35 health and died at the same blow.
  const retry = src.slice(src.indexOf('DIED during the kill'), src.indexOf("if (k < n) throw new Error(`timeout: ${c.name}: seam ${label}: GetDeadCount"));
  srcMatch(retry, /toughenSteps\(String\(await c\.eval\('window\.omw\.state\.selfStats\|\|""'\)\), \{ keepAlive: KEEPALIVE \}\)/);
  srcMatch(retry, /await toughen\(ctx, c, tough\)/);
  srcMatch(src, /^import \{ toughen \} from '\.\/_journey\.mjs';$/m);
  // ... and so does the kill step's retry after a death (the same cells' defenders).
  const step = src.slice(src.indexOf("if (step.act === 'kill') {"), src.indexOf('OT3-910: a block says what the follower'));
  assert.ok(step.indexOf('DIED at the kill of') < step.indexOf('await toughen(ctx, c, tough)'), 'the kill step toughens after its death, before it travels again');
  srcMatch(step, /toughenSteps\(String\(await c\.eval\('window\.omw\.state\.selfStats\|\|""'\)\), \{ keepAlive: KEEPALIVE \}\)/);
});

const MW909 = [process.env.OMW_MWDATA, join(process.cwd(), '..', 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
test('OT3-909: Morrowind.esm arms Dren\'s villa with a blow a level-1 character cannot take', { skip: skip || (MW909 ? false : 'no play/mwdata') }, async () => {
  // @ts-expect-error plain ESM tool, no types
  const { readRecords, zstr } = await import('../tools/esm-reader.mjs');
  const esm = join(MW909!, 'Morrowind.esm');
  const placed = new Set<string>();
  const carries: Record<string, string[]> = {};
  let katanaChop = 0;
  for (const r of readRecords(esm) as Iterable<{ type: string; subs: [string, Buffer][] }>) {
    const sub = (k: string) => r.subs.find(([n]) => n === k)?.[1];
    const name = sub('NAME') ? (zstr(sub('NAME')) as string).toLowerCase() : '';
    if (r.type === 'CELL' && name === "dren plantation, dren's villa") {
      let fresh = false;
      for (const [k, v] of r.subs) {
        if (k === 'FRMR') fresh = true;
        else if (k === 'NAME' && fresh) { placed.add((zstr(v) as string).toLowerCase()); fresh = false; }
      }
    } else if (r.type === 'NPC_' && (name === 'galos farethi' || name === 'orvas dren druglord')) {
      carries[name] = r.subs.filter(([k]) => k === 'NPCO').map(([, v]) => (zstr(v.subarray(4)) as string).toLowerCase());
    } else if (r.type === 'WEAP' && name === 'daedric katana') {
      katanaChop = sub('WPDT')![23]!; // chop max (WPDT: weight, value, type, health, speed, reach, enchant, chop min/max)
    }
  }
  assert.ok(placed.has('orvas dren druglord') && placed.has('galos farethi'), 'the druglord and Galos Farethi stand in the villa');
  assert.ok(carries['galos farethi']?.includes('daedric katana'), 'Galos Farethi carries a daedric katana');
  assert.ok(katanaChop > 35, `one katana chop (max ${katanaChop}, before strength) outhits a level-1 maximum of 35`);
  assert.ok(katanaChop * 1.5 < 215 / 2, 'and TOUGH_HP holds two of them at a strength of 100');
});

test('OT3-911: a talk goes back to its speaker after a death or a move since the arrival, once', { skip }, async () => {
  const { awayFrom, backToSpeaker, DEATH_LOG_MS } = await load();
  // solo a1_sleepers_neldris 1 on f8a771dc: respawned in Seyda Neen after arriving at Neldris (6,-7),
  // its player.death not logged yet when the talk failed.
  assert.equal(awayFrom('-2,-9', '6,-7'), true);
  assert.equal(awayFrom('6,-6', '6,-7'), false, 'a neighbouring exterior: the speaker wanders, the hook spans the 3x3');
  assert.equal(awayFrom('Telasero, Lower Level', 'telasero, lower level'), false);
  assert.equal(awayFrom('-2,-9', 'telasero, lower level'), true);
  assert.equal(awayFrom('', '6,-7'), false, 'no cell read: no claim');
  const neldris = { retried: false, arrived: 0, now: 0, cell: '-2,-9', stepCell: '6,-7', why: 'talk to neldris llervu: [qm-a13] timeout (60000ms) waiting for: qm-a13 sees "neldris llervu"' };
  assert.equal(backToSpeaker(neldris), 'away');
  assert.equal(backToSpeaker({ ...neldris, now: 1 }), 'died', 'the death logged by the failure');
  assert.equal(backToSpeaker({ ...neldris, retried: true, now: 1 }), null, 'once per talk');
  // pair fg_telasero 75: in the speaker's cell, no new death since the arrival, no living Sondaale.
  const sondaale = { retried: false, arrived: 1, now: 1, cell: 'telasero, lower level', stepCell: 'telasero, lower level', why: 'talk to sondaale of shimmerene: [qm-a87] talking to "sondaale of shimmerene" failed: no-npc | dialogueLock={"why":"windowclosed"}' };
  assert.equal(backToSpeaker(sondaale), 'lost');
  assert.equal(backToSpeaker({ ...sondaale, why: '"the greeting" was answered by INFO 1, the plan wants 2' }), null, 'a wrong answer is the plan\'s, not a lost speaker');
  assert.ok(DEATH_LOG_MS >= 15_000, 'covers the refused first report and its resend (core/playerstate.ts deathRefusedAt)');
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  srcMatch(src, /backToSpeaker\(\{ retried: backed, arrived, now: deathCount\(ctx, c\), cell: await cellNow\(c\), stepCell: step\.cell, why: e\.message \}\)/);
  srcMatch(src, /if \(awayFrom\(await cellNow\(c\), step\.cell\)\) await travelBack\('away'/);
  srcMatch(src, /arrived = now;\n    break;/, 'the arrival count is the travel loop\'s, after its own death check');
});

test('OT3-910: a kill whose stage needs a follower checks, on this client, that the follower\'s script sees Follow', { skip }, async () => {
  const { followerReady, followerNote } = await load();
  // ulyneFollow sets followNow 1 while GetCurrentAiPackage == 3 (the holder's package on our puppet)
  // and 0 in its else branch: solo f8a771dc fg_vas@70 killed Daris Adram with the puppet not following.
  const following = { present: true, scripted: true, d: 120, vars: { follownow: 1, nolore: 0, distancecheck: 0, timer: 0.5 } };
  const fighting = { present: true, scripted: true, d: 300, vars: { follownow: 0, nolore: 0, distancecheck: 0, timer: 0 } };
  assert.equal(followerReady(following), true);
  assert.equal(followerReady(fighting), false);
  assert.equal(followerReady(null), false, 'no lscript: answer');
  assert.equal(followerReady({ present: false, vars: {} }), false);
  assert.equal(followerReady({ present: true, scripted: true, vars: {} }), false, 'followNow never set: the script never saw Follow');
  assert.equal(followerNote(fighting), 'followNow 0, 300 u from us');
  assert.equal(followerNote({ present: true, scripted: true, vars: {} }), 'followNow unset');
  assert.equal(followerNote(null), 'no lscript: answer');
  assert.equal(followerNote({ present: false }), 'no ref of it on this engine');
  assert.equal(followerNote({ present: true, scripted: false }), 'its local script is not running on this engine');
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  const kill = src.slice(src.indexOf('async function killStep('), src.indexOf('/** A talk step'));
  // Before the trip (the recruit's cell), after the fetch (the victim's), then the follow ordered again.
  assert.ok(kill.indexOf('followerWait(ctx, c, step.follower, 30_000)') < kill.indexOf('await goTo('), 'the follower is waited for before the trip');
  assert.ok(kill.indexOf('followerWait(ctx, c, step.follower, 10_000)') > kill.indexOf('FETCH follower'), 'and checked after the fetch');
  srcMatch(kill, /mwscript:\$\{step\.follower\}:AiFollow Player 0 0 0 0 0 0 0 0 0/);
  assert.ok(kill.indexOf('AiFollow Player') < kill.indexOf('killThroughHolder('), 'before the death is spent');
  // A block names what the follower's script saw.
  srcMatch(src, /follower \$\{step\.follower\}: \$\{followerNote\(await followerLocals\(c, step\.follower\)\)\}/);
});

test('OT3-933: a victim another character killed in the shared world is waited for until the 2 h reset, with a trip out and back', { skip }, async () => {
  const { sharedReset, resetNote, SHARED_RESET_HOURS, RESET_TRIPS_H, RESET_REAL_MS } = await load();
  assert.equal(typeof sharedReset, 'function', '_qmrun.mjs exports sharedReset');
  // The runner's reset is the server's: worldstate.ts UNIQUE_RESET_HOURS.
  const ws = readFileSync(join(process.cwd(), 'src', 'core', 'worldstate.ts'), 'utf8');
  assert.equal(SHARED_RESET_HOURS, Number(/const UNIQUE_RESET_HOURS = (\d+(?:\.\d+)?);/.exec(ws)?.[1]));
  assert.ok(RESET_TRIPS_H![0]! > SHARED_RESET_HOURS!, 'the first trip comes after the reset is due');
  assert.ok(RESET_REAL_MS! >= 2 * SHARED_RESET_HOURS! * 3600_000 / 30, 'the real-time cap covers the reset at timescale 30, twice');
  // pair B on f8a771dc: A killed Nerer Beneran one step ahead; B's probe shows the corpse.
  const b = { dead: true, own: false, startH: 100, nowH: 100 };
  assert.equal(sharedReset!(b), 'wait');
  assert.equal(sharedReset!({ ...b, nowH: 101.9 }), 'wait');
  assert.equal(sharedReset!({ ...b, nowH: 102.2 }), 'trip', 'due: the cell entry is when the server forgets the death');
  assert.equal(sharedReset!({ ...b, nowH: 102.2, trips: 1 }), 'wait', 'the second trip half an hour later');
  assert.equal(sharedReset!({ ...b, nowH: 102.7, trips: 1 }), 'trip');
  assert.equal(sharedReset!({ ...b, nowH: 103, trips: 2 }), 'over');
  assert.equal(sharedReset!({ ...b, nowH: NaN }), 'wait', 'no clock: the real-time cap decides');
  assert.equal(sharedReset!({ ...b, dead: false }), 'none', 'it stands');
  assert.equal(sharedReset!({ ...b, own: true }), 'none', "this character's own kill: its `dead` fact keeps it down");
  srcMatch(resetNote!({ rec: 'nerer beneran', startH: 100, nowH: 102.25, trips: 1, ms: 271_000, stood: true }), /^WAITED for the shared reset of nerer beneran \(another character's kill lay dead here; game hours \+2\.25, 1 trip\(s\) out and back, 271 s\): it stood again$/);
  srcMatch(resetNote!({ rec: 'daris adram', startH: 1, nowH: 3.7, trips: 2, ms: 1, stood: false }), /did not stand again after the 2 h shared reset/);
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  // The dead seam's standing wait falls back to the reset (it was a bare 60 s timeout), and so does
  // bringNpc's "lies dead" (fg_vas B's Daris Adram), once.
  const seam = src.slice(src.indexOf("case 'dead': {"), src.indexOf("default: break; // unsupported"));
  srcMatch(seam, /seen standing in \$\{spot\.cell \?\? 'this cell'\}`\)\.catch\(async \(e\) => \{\n\s+if \(\(k = await deadCount\(c, s\.npc\)\) >= n \|\| await missed\(\)\) return;[^\n]*\n\s+const r = await awaitSharedReset\(ctx, c, cells, s\.npc, k \+ 1, spot\);/);
  srcMatch(seam, /if \(!r\.stood\) throw new Blocked/);
  const bring = src.slice(src.indexOf('async function bringNpc('), src.indexOf('class Blocked'));
  srcMatch(bring, /tried\.includes\('reset'\) \? null : await awaitSharedReset\(ctx, c, cells, step\.npc, 1, \{ cell: step\.cell, pos: step\.pos \}\)/);
  const wait = src.slice(src.indexOf('async function awaitSharedReset('), src.indexOf('function loadPlans('));
  assert.ok(wait.indexOf('await goTo(ctx, c, cells, START.cell, START.pos)') < wait.indexOf('await goTo(ctx, c, cells, spot.cell, spot.pos)'), 'out to the retail start, then back to the spot');
  srcMatch(wait, /Date\.now\(\) - t0 > RESET_REAL_MS \? 'over'/);
});

test('OT3-934: after a too-far Activate the next approach aims at the body the Activate measured, within a tighter reach', { skip }, async () => {
  const { retryReach, aimAt, REACH_FLOOR, standing } = await load();
  assert.equal(typeof retryReach, 'function', '_qmrun.mjs exports retryReach');
  assert.equal(retryReach!(undefined, 0), 160, 'the first approach keeps moveNear\'s default');
  assert.equal(retryReach!(undefined, 1), 96);
  assert.equal(retryReach!(undefined, 2), REACH_FLOOR);
  assert.equal(retryReach!(undefined, 9), REACH_FLOOR, 'never under the floor');
  assert.equal(retryReach!(220, 1), 132, 'a caller\'s own reach shrinks the same way');
  assert.equal(retryReach!(60, 3), 60, 'and a reach already under the floor is kept');
  // pair B on f8a771dc: the probe drew Adaves Therayn 157 u away (within 160, so moveNear stood
  // still) while the Activate measured her body at (1726,-257,-383), 246 u away.
  const me = { x: 1509, y: -257, z: -267 };
  const probe = { x: 1649, y: -265, z: -337, puppet: true };
  const npcAt = { x: 1726, y: -257, z: -383 };
  assert.equal(standing(probe, me, 160)!.ok, true, 'the old approach: already "within reach", no move');
  const aim = aimAt!(probe, npcAt)!;
  assert.deepEqual([aim.x, aim.y, aim.z, aim.puppet], [1726, -257, -383, true], 'the measured body, the row\'s other fields kept');
  assert.equal(standing(aim, me, retryReach!(undefined, 1))!.ok, false, 'the retry moves');
  assert.equal(aimAt!(probe, null), probe);
  assert.equal(aimAt!(probe, { x: 1, y: Number.NaN, z: 0 }), probe, 'no finite measure: the probe');
  const dlg = readFileSync(join(DIR, '_dialogue.mjs'), 'utf8');
  const talk = dlg.slice(dlg.indexOf('export async function talkTo('), dlg.indexOf('export const teachTopic'));
  srcMatch(talk, /await moveNear\(ctx, c, npc, tooFar \? \{ \.\.\.opts, at: aim, reach: retryReach\(opts\.reach, tooFar\) \} : opts\);/);
  srcMatch(talk, /if \(next === 'approach'\) \{\n\s+tooFar\+\+;\n\s+aim = r\.npcAt \?\? null;/);
  const near = dlg.slice(dlg.indexOf('export async function moveNear('), dlg.indexOf('const lockOf'));
  assert.ok(near.indexOf('t = aimAt(t, at);') > 0 && near.indexOf('t = aimAt(t, at);') < near.indexOf('let s = standing(t, me, reach);'), 'moveNear measures against the aim');
});

test('OT3-645: a pair matrix totals the second character too (f8a771dc: A "blocked 2" hid 15 B blocks)', { skip }, async () => {
  const { matrixTotals } = await load();
  assert.equal(typeof matrixTotals, 'function', '_qmrun.mjs exports matrixTotals');
  const rows = [
    { verdict: 'orphan' }, // fg_sanit: no step, no B row
    { verdict: 'seams', b: { verdict: 'blocked@100' } }, // fg_beneranbounty
    { verdict: 'blocked@75', b: { verdict: 'blocked@100' } }, // fg_telasero
    { verdict: 'blocked@50', b: { verdict: 'seams' } }, // b6_omanihort
    { verdict: 'seams', b: { verdict: 'seams' } },
  ];
  assert.deepEqual(matrixTotals!(rows), { orphan: 1, seams: 2, blocked: 2 });
  assert.deepEqual(matrixTotals!(rows, 'b'), { orphan: 1, blocked: 2, seams: 2 });
  assert.deepEqual(matrixTotals!([], 'b'), {});
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  srcMatch(src, /const totalsB = b \? matrixTotals\(rows, 'b'\) : undefined;/);
  srcMatch(src, /totals, \.\.\.\(totalsB \? \{ totalsB \} : \{\}\), leaks, rows/);
  srcMatch(src, /MATRIX TOTALS \$\{JSON\.stringify\(totals\)\}\$\{totalsB \? ` B \$\{JSON\.stringify\(totalsB\)\}` : ''\}/);
});

test('OT3-935: a topic whose first conversation can open on its own is taught before the trip to the speaker', { skip }, async () => {
  const { teachBeforeTrip, adoptOpenTalk } = await load();
  assert.equal(typeof teachBeforeTrip, 'function', '_qmrun.mjs exports teachBeforeTrip');
  // a2_4_miloprisonsafe 100 (the plan quest-plans.mjs writes): both flags.
  const milo = { act: 'talk', npc: 'grand inquisitor', topic: 'proper authorization', firstTalk: true, helloGreets: '247923152300814562' };
  assert.equal(teachBeforeTrip!(milo), true);
  assert.equal(teachBeforeTrip!({ topic: 'x', firstTalk: true }), true, 'a firstTalk step: its later greetings end the talk');
  assert.equal(teachBeforeTrip!({ topic: 'x', helloGreets: '25270130051054127635' }), true, 'a Hello ForceGreeting opens the window on arrival');
  assert.equal(teachBeforeTrip!({ topic: 'x' }), false, 'an Activate-opened talk: taught in the old place, reopened if missing');
  assert.equal(teachBeforeTrip!({ firstTalk: true, helloGreets: '1' }), false, 'no topic, nothing to teach');
  assert.equal(teachBeforeTrip!(null), false);
  // B on f8a771dc adopted the window (OT3-896) and it offered [] -- built before the teach.
  assert.equal(adoptOpenTalk({ mode: 'Dialogue', lock: { ref: 'grand inquisitor', granted: true }, npc: 'grand inquisitor', firstTalk: true }), true);
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  const talk = src.slice(src.indexOf('async function playTalk('), src.indexOf('async function converse('));
  const teach = talk.indexOf('const taughtEarly = teachBeforeTrip(step)');
  assert.ok(teach > 0, 'playTalk teaches before the trip');
  const trip = talk.indexOf('await goTo(ctx, c, cells, step.cell, step.pos, side)');
  assert.ok(trip > teach, 'the teach comes before the first trip to the speaker\'s cell');
  assert.ok(talk.indexOf('for (const s of trips) seams.push(await applySeam(') > teach, 'and before a dead seam\'s trip');
  srcMatch(talk, /r = await converse\(ctx, c, cells, plan, step, side, seams, taughtEarly, enough\)/);
  const conv = src.slice(src.indexOf('async function converse('), src.indexOf('const verdictOf ='));
  srcMatch(conv, /let taughtBefore = !!taughtEarly;/);
  srcMatch(conv, /if \(!taughtBefore && step\.topic && step\.firstTalk\)/, 'no second teach after the early one');
  srcMatch(conv, /after its window had opened: its list was built without it/, 'a late teach says why the list lacks it');
});

test('OT3-936: an escort is kept alive: the hostiles around it die through the holder before the talk (Telasero\'s dreamers and Sondaale)', { skip }, async () => {
  const { HOSTILE_FIGHT, CLEAR_MAX, clearsFor, planActors, hostilesAround, clearedNote, killHit } = await load();
  assert.equal(typeof hostilesAround, 'function', '_qmrun.mjs exports hostilesAround');
  assert.equal(HOSTILE_FIGHT, 80);
  assert.ok(CLEAR_MAX! >= 4, 'a lair of a handful is cleared');
  // fg_telasero as quest-plans.mjs writes it on the retail masters.
  const pos = [7831, 7545, -824];
  const cell = 'telasero, lower level';
  const plan = { id: 'fg_telasero', steps: [
    { act: 'talk', stage: 10, npc: 'hrundi', cell: "sadrith mora, wolverine hall: fighter's guild", seams: [] },
    { act: 'talk', stage: 30, npc: 'sondaale of shimmerene', cell, pos, escort: true, seams: [] },
    { act: 'talk', stage: 50, npc: 'sondaale of shimmerene', cell, pos, escort: true, seams: [] },
    { act: 'script', stage: 70, script: 'sondaalefollow', seams: [] },
    { act: 'talk', stage: 75, npc: 'sondaale of shimmerene', cell, pos, escort: true, seams: [] },
    { act: 'talk', stage: 100, npc: 'hrundi', cell: "sadrith mora, wolverine hall: fighter's guild", seams: [] },
  ] };
  assert.equal(clearsFor!(plan.steps[1]!), true, 'a talk with the escort clears');
  assert.equal(clearsFor!(plan.steps[1]!, false), false, 'QUEST_KEEPALIVE=0: the escort dies as beside a player who does not fight');
  assert.equal(clearsFor!(plan.steps[0]!), false, 'Hrundi is no escort');
  assert.equal(clearsFor!(plan.steps[3]!), false, 'a script step does not travel or talk');
  assert.equal(clearsFor!(null), false);
  const keep = [...planActors!(plan)];
  assert.deepEqual(keep.sort(), ['hrundi', 'sondaale of shimmerene']);
  assert.ok(planActors!({ steps: [{ npc: 'A', follower: 'Ulyne Henim', seams: [{ k: 'dead', npc: 'Daris Adram' }] }] }).has('daris adram'), 'a dead seam\'s victim is its own seam\'s, never a clear\'s');
  // The probe in Telasero's lower level (the dreamers Fight 90, the escort 30, the other player's
  // puppet under a generated record, a rat far off, a dreamer A already killed).
  const probe = {
    'sondaale of shimmerene': { x: 7831, y: 7545, z: -824, fight: 30 },
    dreamer: { x: 9000, y: 7545, z: -824, fight: 90 },
    dreamer_f_01: { x: 7900, y: 7545, z: -824, fight: 90 },
    dreamer_02: { x: 8200, y: 7545, z: -824, fight: 90, dead: true },
    rat_cave_fgt: { x: 7831, y: 7545, z: -824, fight: 90, far: true },
    'Generated:0x1': { x: 7831, y: 7545, z: -824, fight: 100 },
    hrundi: { x: 7831, y: 7545, z: -824, fight: 100 },
    'in_strong_vaultdoor00': null,
    townsfolk: { x: 7800, y: 7545, z: -824, fight: 79 },
    unknown: { x: 7800, y: 7545, z: -824 },
  };
  assert.deepEqual(hostilesAround!(probe, { escort: 'sondaale of shimmerene', keep }), ['dreamer_f_01', 'dreamer'],
    'living, Fight >= 80, near, nearest to the escort first; never the escort, a plan actor, a player, a corpse');
  assert.deepEqual(hostilesAround!(probe, { escort: 'sondaale of shimmerene', keep, tried: ['dreamer_f_01'] }), ['dreamer'], 'a kill that failed is not tried again');
  assert.deepEqual(hostilesAround!({}, { escort: 'x' }), []);
  assert.deepEqual(hostilesAround!(null), []);
  assert.equal(killHit('dreamer_f_01'), 'hitn:dreamer_f_01:1000', 'the kill seams\' blow');
  assert.equal(clearedNote!({ escort: 'sondaale of shimmerene', cell, killed: [] }), '', 'nothing stood: no seam');
  srcMatch(clearedNote!({ escort: 'sondaale of shimmerene', cell, killed: ['dreamer_f_01', 'dreamer'], failed: ['dreamer_02 (timeout)'] }),
    /^CLEARED around the escort sondaale of shimmerene in "telasero, lower level" \(Fight >= 80: .*\): killed dreamer_f_01, dreamer by hitn: through the holder; not killed: dreamer_02 \(timeout\)$/);
  // s710: after the arrival and the seams, before the conversation, through killThroughHolder.
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  const talk = src.slice(src.indexOf('async function playTalk('), src.indexOf('async function clearAround('));
  const clear = talk.indexOf('if (clearsFor(step, KEEPALIVE)) { const cleared = await clearAround(ctx, c, plan, step); if (cleared) seams.push(cleared); }');
  assert.ok(clear > 0, 'playTalk clears around an escort, under the keep-alive switch');
  assert.ok(clear > talk.indexOf('arrived = now;'), 'after the arrival (bringNpc saw the escort)');
  assert.ok(clear > talk.indexOf('for (const s of ordered.slice(trips.length)) seams.push(await applySeam('), 'after the step\'s own seams');
  assert.ok(clear < talk.indexOf('await converseUntil('), 'before the conversation');
  const fn = src.slice(src.indexOf('async function clearAround('), src.indexOf('const lockNow ='));
  srcMatch(fn, /hostilesAround\(probe, \{ escort: step\.npc, keep, tried \}\)/);
  srcMatch(fn, /await killThroughHolder\(ctx, c, rec, \(await deadCount\(c, rec\)\) \+ 1, /, 'the kill seams\' kill, through the holder');
  srcMatch(fn, /for \(let n = 0; n < CLEAR_MAX; n\+\+\)/);
});

test('OT3-936: the planner marks every talk with an escort (a follow script, or a line of the plan that starts the follow)', { skip }, async () => {
  // @ts-expect-error plain ESM tool, no types
  const { followsPlayer, startsFollow, markEscorts } = await import('../tools/quest-plans.mjs');
  assert.equal(typeof markEscorts, 'function', 'quest-plans.mjs exports markEscorts');
  // sondaaleFollow (Morrowind.esm), shortened.
  const sondaaleFollow = 'Begin sondaaleFollow\nif ( GetJournalIndex FG_Telasero >= 70 )\n\treturn\nendif\nif ( GetCurrentAiPackage == 3 )\n\tset followNow to 1\nendif\nEnd';
  assert.equal(followsPlayer(sondaaleFollow), true);
  assert.equal(followsPlayer('Begin x\n; if ( GetCurrentAiPackage == 3 )\nEnd'), false, 'a comment is no follow');
  assert.equal(followsPlayer('if ( GetCurrentAiPackage == 0 )'), false, 'a wander');
  assert.equal(startsFollow('AiFollow Player 0 0 0 0 0\nJournal FG_Telasero 50'), true);
  assert.equal(startsFollow('Journal X 10\nAiEscort, "Player", 0, 1, 2, 3'), true);
  assert.equal(startsFollow('"sondaale of shimmerene"->AiWander 256 0 0'), false);
  const plans: { id: string; steps: { act: string; escort?: boolean; [k: string]: unknown }[] }[] = [
    { id: 'fg_telasero', steps: [
      { act: 'talk', stage: 10, npc: 'hrundi', expectInfo: 'h1', choices: [] },
      { act: 'talk', stage: 30, npc: 'sondaale of shimmerene', expectInfo: 's30', choices: [] },
      { act: 'talk', stage: 50, npc: 'sondaale of shimmerene', expectInfo: 's50', choices: [{ n: 1, expectInfo: 's50c' }] },
      { act: 'script', stage: 70, script: 'sondaalefollow' },
      { act: 'talk', stage: 75, npc: 'sondaale of shimmerene', expectInfo: 's75', choices: [] },
    ] },
    // a speaker with no follow script whose own line starts the follow (choice result)
    { id: 'x_rescue', steps: [{ act: 'talk', stage: 10, npc: 'pilgrim', expectInfo: 'p1', choices: [{ n: 1, expectInfo: 'p2' }] }, { act: 'talk', stage: 20, npc: 'pilgrim', expectInfo: 'p3', choices: [] }] },
    { id: 'x_plain', steps: [{ act: 'talk', stage: 10, npc: 'pilgrim', expectInfo: 'q1', choices: [] }] },
  ];
  const results: Record<string, string> = { s50c: 'AiFollow Player 0 0 0 0 0', p2: 'Journal x_rescue 15\nAiFollow, player, 0, 0, 0, 0' };
  markEscorts(plans, { followers: new Set(['sondaale of shimmerene']), resultOf: (id: string) => results[id] });
  const flags = (i: number) => plans[i]!.steps.map((s) => !!s.escort);
  assert.deepEqual(flags(0), [false, true, true, false, true], 'every talk with Sondaale, not Hrundi, not the script step');
  assert.deepEqual(flags(1), [true, true], 'a line of the plan that starts the follow marks every talk with that speaker');
  assert.deepEqual(flags(2), [false], 'the same speaker in a plan whose path starts no follow');
});

const MW936 = [process.env.OMW_MWDATA, join(process.cwd(), '..', 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
test('OT3-936: on the retail masters fg_telasero\'s talks with Sondaale are escort steps, Hrundi\'s are not', { skip: skip || (MW936 ? false : 'no play/mwdata') }, async () => {
  // @ts-expect-error plain ESM tool, no types
  const { buildPlans } = await import('../tools/quest-plans.mjs');
  // @ts-expect-error plain ESM tool, no types
  const { defaultContentList } = await import('../tools/content-args.mjs');
  const t = buildPlans(defaultContentList(MW936!), { quests: /^fg_telasero$/ });
  const plan = t.plans.find((p: { id: string }) => p.id === 'fg_telasero');
  assert.ok(plan, 'fg_telasero is planned');
  const talks = plan.steps.filter((s: { act: string }) => s.act === 'talk').map((s: { npc: string; stage: number; escort?: boolean }) => `${s.npc}@${s.stage}${s.escort ? ' escort' : ''}`);
  assert.deepEqual(talks, ['hrundi@10', 'sondaale of shimmerene@30 escort', 'sondaale of shimmerene@50 escort', 'sondaale of shimmerene@75 escort', 'hrundi@100']);
});

test('OT3-645: the full matrix runs in named slices (QUEST_PRESET): every kind of plan lands in exactly one', { skip }, async () => {
  const { PRESETS, PRESET_NAMES, presetsOf, presetFilter, soloSeconds } = await load();
  assert.equal(typeof presetsOf, 'function', '_qmrun.mjs exports presetsOf');
  assert.deepEqual(PRESET_NAMES, ['main', 'guilds', 'houses', 'imperial', 'tribunal', 'bloodmoon', 'misc']);
  const q = (id: string, exp = 'morrowind') => ({ id, kind: 'quest', exp });
  const cases: [Plan, string][] = [
    [q('a1_sleepers_neldris'), 'main'], [q('b2_ahemmusasafe'), 'main'], [q('b2a_kausi'), 'main'], [q('c3_destroydagoth'), 'main'], [q('c0_act_c'), 'main'],
    [q('fg_telasero'), 'guilds'], [q('mg_escortscholar1'), 'guilds'], [q('tg_killhardheart'), 'guilds'], [q('mt_writ_oran'), 'guilds'],
    [{ id: 'rank:fighters guild', kind: 'rank', exp: 'any' }, 'guilds'], [{ id: 'readmit:temple', kind: 'readmit', exp: 'any' }, 'guilds'],
    [q('hh_twinlamps1'), 'houses'], [q('hr_koalcave'), 'houses'], [q('ht_theranaclothes'), 'houses'], [q('tt_pilgrimage'), 'houses'],
    [q('ic0_imperialcult'), 'imperial'], [q('ic29_crusher'), 'imperial'], [q('il_rescuepilgrim'), 'imperial'], [q('eb_deed'), 'imperial'], [q('blades_dagoth'), 'imperial'],
    [q('ms_crimsonplague', 'tribunal'), 'tribunal'], [q('tr_blade', 'tribunal'), 'tribunal'], [q('merc_calvus', 'tribunal'), 'tribunal'],
    [q('bm_wildhunt', 'bloodmoon'), 'bloodmoon'], [q('co_estate', 'bloodmoon'), 'bloodmoon'],
    [q('ms_fargothring'), 'misc'], [q('mv_traderabandoned'), 'misc'], [q('town_sadrith'), 'misc'], [q('11111 test journal'), 'misc'], [q('dwarvenmystery'), 'misc'],
    [q('icarus'), 'misc'], [q('a_new_mod_quest', 'mymod'), 'misc'],
  ];
  for (const [plan, want] of cases) assert.deepEqual(presetsOf!(plan), [want], `${plan.id} (${plan.exp}) is ${want}'s only`);
  assert.equal(presetFilter!({}), null, 'no preset: every plan');
  assert.equal(presetFilter!({ QUEST_PRESET: 'all' }), null);
  assert.equal(presetFilter!({ QUEST_PRESET: ' Tribunal ' })!(q('ms_crimsonplague', 'tribunal')), true);
  assert.equal(presetFilter!({ QUEST_PRESET: 'tribunal' })!(q('ms_fargothring')), false, 'ms_* of Morrowind is misc\'s');
  assert.throws(() => presetFilter!({ QUEST_PRESET: 'factions' }), /QUEST_PRESET "factions" is none of main, guilds/);
  for (const n of PRESET_NAMES!) assert.ok(PRESETS![n]!.what.length > 10, `${n} says what it holds`);
  assert.equal(soloSeconds!({ id: 'x', kind: 'quest', exp: 'morrowind', steps: [] }), 0, 'a plan with no step is a row only');
  assert.equal(Math.round(soloSeconds!({ id: 'x', kind: 'quest', exp: 'morrowind', steps: [1, 2, 3] })), 50);
  // s710 selects by the preset, with the filter, for the played plans and the step-less rows alike,
  // and the harness hands QUEST_PRESET (and QUEST_KEEPALIVE, OT3-892, never passed before) to it.
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  srcMatch(src, /const PRESET = presetFilter\(process\.env\);/);
  srcMatch(src, /const selected = \(p\) => KINDS\.has\(p\.kind\) && \(!PRESET \|\| PRESET\(p\)\) && \(!FILTER \|\| FILTER\.test\(p\.id\)\);/);
  srcMatch(src, /all\.filter\(\(p\) => selected\(p\) && p\.steps\.length > 0\)/);
  srcMatch(src, /all\.filter\(\(x\) => selected\(x\) && x\.steps\.length === 0\)/);
  srcMatch(src, /preset: process\.env\.QUEST_PRESET \?\? '', totals,/);
  const sh = readFileSync(join(DIR, '..', '..', 'ci', 'jenkins', 'run-harness.sh'), 'utf8');
  srcMatch(sh, /QUEST_OUT QUEST_FRESH QUEST_KEEPALIVE QUEST_PRESET; do/);
});

test('OT3-645: the slices merge into one matrix with A\'s and B\'s totals; a missing slice or a duplicate row is named', { skip }, async () => {
  const { mergeMatrices, mergedLine } = await load();
  assert.equal(typeof mergeMatrices, 'function', '_qmrun.mjs exports mergeMatrices');
  const main: MatrixJson = { scriptClasses: '', leaks: [], rows: [
    { id: 'a1_dreams', verdict: 'seams', b: { verdict: 'seams' } },
    { id: 'b6_omanihort', verdict: 'blocked@50', b: { verdict: 'seams' } },
  ] };
  const guilds: MatrixJson = { scriptClasses: '', leaks: ['fg_x 10: A moved B journal 0 -> 10'], rows: [
    { id: 'fg_sanit', verdict: 'orphan' },
    { id: 'fg_telasero', verdict: 'seams', b: { verdict: 'blocked@100' } },
    { id: 'a1_dreams', verdict: 'played', b: { verdict: 'played' } }, // overlap: listed, not counted
  ] };
  const m = mergeMatrices!('pair', [{ preset: 'main', file: 'm.json', json: main }, { preset: 'guilds', file: 'g.json', json: guilds }, { preset: 'misc', file: 'x.json', json: null }]);
  assert.equal(m.plans, 4);
  assert.deepEqual(m.totals, { seams: 2, blocked: 1, orphan: 1 });
  assert.deepEqual(m.totalsB, { seams: 2, orphan: 1, blocked: 1 });
  assert.deepEqual(m.missing, ['misc']);
  assert.deepEqual(m.duplicates, ['a1_dreams (main, guilds)']);
  assert.deepEqual(m.leaks, ['[guilds] fg_x 10: A moved B journal 0 -> 10']);
  assert.equal(m.slices.guilds!.plans, 3);
  assert.equal(m.slices.misc!.missing, true);
  assert.deepEqual(m.rows.map((r) => `${r.id}:${r.preset}`), ['a1_dreams:main', 'b6_omanihort:main', 'fg_sanit:guilds', 'fg_telasero:guilds']);
  assert.equal(mergedLine!(m), 'MATRIX pair 4 plans: {"seams":2,"blocked":1,"orphan":1} B {"seams":2,"orphan":1,"blocked":1}; leaks 1; MISSING slices misc; DUPLICATE rows 1');
  const solo = mergeMatrices!('solo', [{ preset: 'main', file: 'm.json', json: { scriptClasses: '1', rows: [{ id: 'a', verdict: 'played' }] } }]);
  assert.equal(solo.totalsB, undefined, 'solo has no B');
  assert.equal(mergedLine!(solo), 'MATRIX solo 1 plans (script classes 1): {"played":1}; leaks 0');
});

test('OT3-645: ci/jenkins/run-quest-matrix.sh plays every slice solo then pair, and merges them (dry run, merge only)', { skip }, async () => {
  const sh = join(DIR, '..', '..', 'ci', 'jenkins', 'run-quest-matrix.sh');
  assert.ok(existsSync(sh), 'the script exists');
  const out = tmpDir('qm645-');
  const env = { ...process.env, SRC: join(DIR, '..', '..'), HOST_SRC: join(DIR, '..', '..'), HARNESS_SCRIPT_CLASSES: '' };
  const dry = spawnSync('bash', [sh, '--dry-run', '--out', out], { env, encoding: 'utf8' });
  assert.equal(dry.status, 0, dry.stderr);
  const runs = dry.stdout.split('\n').filter((l) => l.startsWith('RUN '));
  const order = ['main', 'guilds', 'houses', 'imperial', 'tribunal', 'bloodmoon', 'misc'];
  assert.deepEqual(runs.map((l) => /QUEST_MODE=(\w+) QUEST_PRESET=(\w+)/.exec(l)!.slice(1).join(' ')), [...order.map((p) => `solo ${p}`), ...order.map((p) => `pair ${p}`)]);
  for (const l of runs) srcMatch(l, /SCENARIOS=s710 HARNESS_LANES=1 HARNESS_RETRY=0 /, 'one slice per harness run, one lane, no retry');
  srcMatch(runs[0]!, new RegExp(`QUEST_OUT=${out}/qm-solo-main\\.json `));
  const bad = spawnSync('bash', [sh, '--dry-run', '--out', out, '--presets', 'main factions'], { env, encoding: 'utf8' });
  assert.equal(bad.status, 2, 'an unknown preset stops before anything runs');
  // A finished slice is not run again; the merge reads what is there.
  writeFileSync(join(out, 'qm-solo-main.json'), JSON.stringify({ scriptClasses: '', leaks: [], rows: [{ id: 'a1_dreams', verdict: 'seams' }] }));
  writeFileSync(join(out, 'qm-solo-guilds.json'), JSON.stringify({ scriptClasses: '', leaks: [], rows: [{ id: 'fg_telasero', verdict: 'blocked@75' }, { id: 'rank:temple', verdict: 'seams' }] }));
  const again = spawnSync('bash', [sh, '--dry-run', '--out', out, '--modes', 'solo', '--presets', 'main guilds tribunal'], { env, encoding: 'utf8' });
  assert.deepEqual(again.stdout.split('\n').filter((l) => l.startsWith('RUN ')).map((l) => /QUEST_PRESET=(\w+)/.exec(l)![1]), ['tribunal']);
  const merged = spawnSync('bash', [sh, '--merge-only', '--out', out, '--modes', 'solo', '--presets', 'main guilds'], { env, encoding: 'utf8' });
  assert.equal(merged.status, 0, merged.stdout + merged.stderr);
  srcMatch(readFileSync(join(out, 'summary.txt'), 'utf8'), /^MATRIX solo 3 plans: \{"seams":2,"blocked":1\}; leaks 0$/m);
  const j = JSON.parse(readFileSync(join(out, 'qm-solo-merged.json'), 'utf8'));
  assert.deepEqual(j.presets, ['main', 'guilds']);
  const short = spawnSync('bash', [sh, '--merge-only', '--out', out, '--modes', 'solo', '--presets', 'main guilds misc'], { env, encoding: 'utf8' });
  assert.equal(short.status, 1, 'a slice with no JSON fails the run');
  srcMatch(short.stdout, /MISSING slices misc/);
});

const MW645 = [process.env.OMW_MWDATA, join(process.cwd(), '..', 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
test('OT3-645: on the retail masters the slices hold every plan exactly once: 772 of the game and 405 for its other endings (OT3-2308)', { skip: skip || (MW645 ? false : 'no play/mwdata') }, async () => {
  const { PRESET_NAMES, presetsOf, soloSeconds } = await load();
  // @ts-expect-error plain ESM tool, no types
  const { buildPlans } = await import('../tools/quest-plans.mjs');
  // @ts-expect-error plain ESM tool, no types
  const { defaultContentList } = await import('../tools/content-args.mjs');
  const plans: Plan[] = buildPlans(defaultContentList(MW645!), { endings: true }).plans;
  assert.deepEqual([plans.filter((p) => !p.quest).length, plans.filter((p) => p.quest).length], [772, 405]);
  assert.equal(new Set(plans.map((p) => p.id)).size, plans.length);
  const by: Record<string, Plan[]> = Object.fromEntries(PRESET_NAMES!.map((n) => [n, []]));
  const wrong: string[] = [];
  for (const p of plans) {
    const in_ = presetsOf!(p);
    if (in_.length !== 1) wrong.push(`${p.id} (${p.kind} ${p.exp}): ${JSON.stringify(in_)}`);
    else by[in_[0]!]!.push(p);
  }
  assert.deepEqual(wrong.slice(0, 10), [], `every plan in exactly one slice (${wrong.length} not)`);
  const counts = Object.fromEntries(PRESET_NAMES!.map((n) => [n, by[n]!.length]));
  assert.deepEqual(counts, { main: 123, guilds: 204, houses: 186, imperial: 183, tribunal: 113, bloodmoon: 133, misc: 235 });
  for (const n of PRESET_NAMES!) {
    const h = by[n]!.reduce((a, p) => a + soloSeconds!(p), 0) / 3600;
    assert.ok(h < 4.5, `${n}: ${h.toFixed(2)} h solo by the f8a771dc fit`);
  }
  assert.ok(by.guilds!.some((p) => p.kind === 'rank') && by.guilds!.some((p) => p.kind === 'readmit'), 'the rank-ups and readmissions are played');
});

test('OT3-438: QUEST_FILTER names a set (phase1) or is a regex on the plan id, case-insensitive', { skip }, async () => {
  const { NAMED_FILTERS, questFilter } = await load();
  assert.equal(typeof questFilter, 'function', '_qmrun.mjs exports questFilter');
  assert.equal(questFilter!({}), null);
  assert.equal(questFilter!({ QUEST_FILTER: '  ' }), null);
  assert.equal(questFilter!({ QUEST_FILTER: 'phase1' })!.source, NAMED_FILTERS!.phase1);
  assert.equal(questFilter!({ QUEST_FILTER: 'Phase1' })!.source, NAMED_FILTERS!.phase1);
  const lit = questFilter!({ QUEST_FILTER: '^fg_' })!;
  assert.ok(lit.test('FG_RatHunt') && !lit.test('mg_bcshrooms'), 'a literal regex, case-insensitive');
  const p1 = questFilter!({ QUEST_FILTER: 'phase1' })!;
  for (const id of ['a1_2_antabolisinformant', 'b8_meetvivec', 'b2b_dutadalk', 'c3_destroydagoth', 'cx_backpath', 'fg_rathunt', 'mg_bcshrooms', 'co_1', 'hh_indesp1'])
    assert.ok(p1.test(id), `phase1 holds ${id}`);
  for (const id of ['co_10', 'mg_escortscholar1', 'hh_indesp2', 'tr_dbattack', 'bm_smugglers', 'ms_fargothring'])
    assert.ok(!p1.test(id), `phase1 leaves out ${id} (not a first contract)`);
  const s710 = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  srcMatch(s710, /const FILTER = questFilter\(process\.env\)/, 's710 reads QUEST_FILTER through questFilter');
});

const MW438 = [process.env.OMW_MWDATA, join(process.cwd(), '..', 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
test('OT3-438: on the retail masters phase1 is the main slice, the Fighters Guild line and one first contract per other faction', { skip: skip || (MW438 ? false : 'no play/mwdata') }, async () => {
  const { NAMED_FILTERS, PRESETS, questFilter } = await load();
  // @ts-expect-error plain ESM tool, no types
  const { buildPlans } = await import('../tools/quest-plans.mjs');
  // @ts-expect-error plain ESM tool, no types
  const { defaultContentList } = await import('../tools/content-args.mjs');
  const plans: Plan[] = buildPlans(defaultContentList(MW438!)).plans;
  const quests = plans.filter((p) => p.kind === 'quest');
  const f = questFilter!({ QUEST_FILTER: 'phase1' })!;
  const sel = new Set(quests.filter((p) => f.test(p.id)).map((p) => p.id));
  const main = quests.filter((p) => PRESETS!.main!.test(p));
  assert.deepEqual(main.filter((p) => !sel.has(p.id)).map((p) => p.id), [], 'every main-slice plan is in phase1');
  assert.ok(main.some((p) => p.id === 'cx_backpath'), 'CX_BackPath (the Wraithguard back path) is in the main slice');
  const fg = quests.filter((p) => /^fg_/.test(p.id));
  assert.deepEqual(fg.filter((p) => !sel.has(p.id)).map((p) => p.id), [], 'the whole Fighters Guild line');
  const firsts = ['mg_bcshrooms', 'tg_diamonds', 'il_widowland', 'ic1_marshmerrow', 'tt_compassion', 'mt_writoran', 'hr_mudcrabnest', 'ht_muck', 'hh_indesp1', 'co_1'];
  const rest = [...sel].filter((id) => !main.some((p) => p.id === id) && !/^fg_/.test(id)).sort();
  assert.deepEqual(rest, [...firsts].sort(), 'beyond main and fg_, exactly the first contracts s480-s488 and s987 play');
  assert.equal(sel.size, main.length + fg.length + firsts.length);
  // Every alternative of the named filter selects a plan: no dead prefix like the old `ee_`.
  const alts = NAMED_FILTERS!.phase1!.replace(/^\^\(|\)$/g, '').split('|');
  for (const a of alts) assert.ok(quests.some((p) => new RegExp(`^(${a})`, 'i').test(p.id)), `phase1's "${a}" selects no plan`);
  assert.ok(!quests.some((p) => /^ee_/i.test(p.id)), 'no retail plan id starts ee_ (the old filter\'s East Empire guess; the Company is co_*)');
});

test('OT3-1030: QUEST_PRESET=fullgame is every slice (every plan, every kind); names expand to slices; the estimate sums them', { skip }, async () => {
  const { PRESET_GROUPS, PRESET_NAMES, expandPresets, presetFilter, estimatePresets, estimateTable, PAIR_FACTOR } = await load();
  assert.equal(typeof expandPresets, 'function', '_qmrun.mjs exports expandPresets');
  assert.deepEqual([...PRESET_GROUPS!.fullgame!], PRESET_NAMES, 'fullgame is every slice, in run order');
  assert.deepEqual(expandPresets!('fullgame'), PRESET_NAMES);
  assert.deepEqual(expandPresets!(' FullGame '), PRESET_NAMES);
  assert.deepEqual(expandPresets!('all'), PRESET_NAMES);
  assert.deepEqual(expandPresets!('misc main main'), ['main', 'misc'], 'each once, in PRESETS order');
  assert.deepEqual(expandPresets!(['tribunal', 'bloodmoon']), ['tribunal', 'bloodmoon']);
  assert.throws(() => expandPresets!('main factions'), /preset "factions" is none of main, guilds.*fullgame/);
  const f = presetFilter!({ QUEST_PRESET: 'fullgame' })!;
  assert.equal(typeof f, 'function');
  const q = (id: string, exp = 'morrowind', kind = 'quest') => ({ id, kind, exp });
  for (const p of [q('a1_dreams'), q('mg_guildmaster'), q('ht_archmagister'), q('ic29_crusher'), q('tr_assassins', 'tribunal'), q('bm_wildhunt', 'bloodmoon'), q('ms_fargothring'),
    q('rank:temple', 'any', 'rank'), q('readmit:morag tong', 'any', 'readmit'), q('a_new_mod_quest', 'mymod')])
    assert.equal(f(p), true, `fullgame selects ${p.id} (${p.kind} ${p.exp})`);
  assert.throws(() => presetFilter!({ QUEST_PRESET: 'fullgam' }), /QUEST_PRESET "fullgam" is none of .*fullgame/);
  assert.ok(PAIR_FACTOR! > 2 && PAIR_FACTOR! < 2.1, 'pair is about twice solo (f8a771dc: 12517 s / 6129 s)');
  const plans = [{ ...q('a1_dreams'), steps: [1, 2] }, { ...q('fg_sanit'), steps: [] }, { ...q('bm_trial', 'bloodmoon'), steps: [1, 2, 3] }];
  const e = estimatePresets!(plans, ['fullgame']);
  assert.deepEqual(e.slices.map((r) => r.preset), PRESET_NAMES);
  assert.deepEqual([e.total.plans, e.total.withSteps, e.total.steps], [3, 2, 5]);
  assert.equal(Math.round(e.total.soloH * 3600), Math.round(15 + 2 * 11.7 + 15 + 3 * 11.7));
  assert.ok(Math.abs(e.total.pairH - e.total.soloH * PAIR_FACTOR!) < 1e-9);
  const t = estimateTable!(e).split('\n');
  assert.equal(t.length, 2 + PRESET_NAMES!.length + 1, 'header, rule, one row per slice, the total');
  srcMatch(t.at(-1)!, /^\| \*\*total\*\* \| 3 \| 2 \| 5 \| /);
});

test('OT3-1030: run-quest-matrix.sh --presets fullgame plays every slice solo then pair; a group or slice typo stops it', { skip }, async () => {
  const sh = join(DIR, '..', '..', 'ci', 'jenkins', 'run-quest-matrix.sh');
  const out = tmpDir('qm1030-');
  const env = { ...process.env, SRC: join(DIR, '..', '..'), HOST_SRC: join(DIR, '..', '..'), HARNESS_SCRIPT_CLASSES: '' };
  const runs = (r: { stdout: string }) => r.stdout.split('\n').filter((l) => l.startsWith('RUN ')).map((l) => /QUEST_MODE=(\w+) QUEST_PRESET=(\w+)/.exec(l)!.slice(1).join(' '));
  const order = ['main', 'guilds', 'houses', 'imperial', 'tribunal', 'bloodmoon', 'misc'];
  const full = spawnSync('bash', [sh, '--dry-run', '--out', out, '--presets', 'fullgame'], { env, encoding: 'utf8' });
  assert.equal(full.status, 0, full.stderr);
  assert.deepEqual(runs(full), [...order.map((p) => `solo ${p}`), ...order.map((p) => `pair ${p}`)]);
  const def = spawnSync('bash', [sh, '--dry-run', '--out', out], { env, encoding: 'utf8' });
  assert.deepEqual(runs(def), runs(full), 'the default is the whole game');
  const mixed = spawnSync('bash', [sh, '--dry-run', '--out', out, '--modes', 'pair', '--presets', 'bloodmoon tribunal'], { env, encoding: 'utf8' });
  assert.deepEqual(runs(mixed), ['pair tribunal', 'pair bloodmoon'], 'slices run in PRESETS order');
  const typo = spawnSync('bash', [sh, '--dry-run', '--out', out, '--presets', 'fullgam'], { env, encoding: 'utf8' });
  assert.equal(typo.status, 2, 'an unknown name stops before anything runs');
  srcMatch(typo.stderr, /preset "fullgam" is none of/);
  srcMatch(readFileSync(sh, 'utf8'), /--estimate\) ESTIMATE=1/, 'the script prints the estimate on --estimate');
});

const MW1030 = [process.env.OMW_MWDATA, join(process.cwd(), '..', 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
test('OT3-1030: on the retail masters fullgame selects all 772 plans; the estimate is 2518 steps, about 11 h solo and 23 h pair, one plan to a character', { skip: skip || (MW1030 ? false : 'no play/mwdata') }, async () => {
  const { presetFilter, estimatePresets, PRESET_NAMES } = await load();
  // @ts-expect-error plain ESM tool, no types
  const { buildPlans } = await import('../tools/quest-plans.mjs');
  // @ts-expect-error plain ESM tool, no types
  const { defaultContentList } = await import('../tools/content-args.mjs');
  const plans: Plan[] = buildPlans(defaultContentList(MW1030!)).plans;
  const f = presetFilter!({ QUEST_PRESET: 'fullgame' })!;
  assert.equal(plans.filter((p) => f(p)).length, plans.length, 'fullgame leaves no plan out');
  assert.equal(plans.length, 772);
  const e = estimatePresets!(plans, ['fullgame']);
  assert.deepEqual(e.slices.map((r) => [r.preset, r.plans]), PRESET_NAMES!.map((n) => [n, { main: 104, guilds: 160, houses: 133, imperial: 144, tribunal: 59, bloodmoon: 67, misc: 105 }[n]]));
  assert.deepEqual([e.total.plans, e.total.withSteps, e.total.steps], [772, 757, 2518]);
  assert.ok(e.total.soloH > 10.5 && e.total.soloH < 12, `solo ${e.total.soloH.toFixed(2)} h`);
  assert.ok(e.total.pairH > 21 && e.total.pairH < 24, `pair ${e.total.pairH.toFixed(2)} h`);
  for (const r of e.slices) assert.ok(r.pairH < 12, `${r.preset}: ${r.pairH.toFixed(2)} h pair fits one 720-minute s710 budget`);
});

test('OT3-2483: a speaker near a cell border is met inside their own cell (co_7: Dralora Favelnim for B; bm_bearhunt1: Rolf Long-Tooth for A)', { skip }, async () => {
  const { besideSpot } = await load() as unknown as { besideSpot: (key: string, pos: number[], side?: number) => [number, number] };
  const cellOf = ([x, y]: number[]) => `${Math.floor(x! / 8192)},${Math.floor(y! / 8192)}`;
  for (const side of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    assert.equal(cellOf(besideSpot('-24,19', [-196552, 161584, 880], side)), '-24,19', `Dralora, side ${side}`);
    assert.equal(cellOf(besideSpot('-22,23', [-172076, 196573, 984], side)), '-22,23', `Rolf, side ${side}`);
  }
  assert.deepEqual(besideSpot('-25,19', [-197322, 160351, 869], Math.PI), [-197382, 160351], 'away from a border: 60 units to the side, as before');
  assert.deepEqual(besideSpot('raven rock, bar', [10, 20, 30], 0), [70, 20], 'a room has no such border');
});

test('OT3-2599: a line behind a roll of Random100 is asked for often enough (hospitality_papers comes on 61 to 69 only: 25 askings missed it one time in ten)', { skip }, async () => {
  const { ROLLS } = await import(join(DIR, 's710-quest-matrix.mjs')) as { ROLLS?: number };
  assert.ok((1 - 9 / 100) ** (ROLLS ?? 0) < 0.002, `${ROLLS} askings miss it with a chance of ${((1 - 9 / 100) ** (ROLLS ?? 0)).toFixed(4)}`);
});

test('OT3-2599: a character with a past is liked less than a new one: what the line asks for is made up, no more, and nothing when the window does not say (b8_meetvivec 25: 45 where 70 is asked)', { skip }, async () => {
  const { moodMissing } = await load();
  assert.equal(typeof moodMissing, 'function', '_qmrun.mjs exports moodMissing');
  assert.deepEqual([moodMissing!({ mood: 70 }, 45), moodMissing!({ mood: 70 }, 70), moodMissing!({ mood: 70 }, 100), moodMissing!({ mood: 70 }, undefined), moodMissing!({}, 0), moodMissing!(null, 0)], [25, 0, 0, 0, 0, 0]);
});

const BEASTS = { id: 'q', finished: [100, 105], skipped: [{ stage: 60, why: 'no setter' }, { stage: 70, why: 'another branch (INFO 1)' }], steps: [{ act: 'script', stage: 40 }, { act: 'talk', stage: 50 }, { act: 'talk', stage: 100 }] };

test('OT3-2599: a stage a script writes is reached when the journal is past it on the plan\'s own way, not when it is on another (bm_beasts 40)', { skip }, async () => {
  const { stageCame, stagesReached } = await load();
  const at = (j: unknown): string => stageCame(j, BEASTS, BEASTS.steps[0]!);
  assert.deepEqual(stagesReached(BEASTS, BEASTS.steps[0]!), [40, 50, 100]);
  assert.deepEqual([undefined, null, 30, 40, 50, 60, 100].map(at), ['no', 'no', 'no', 'here', 'past', 'past', 'past']);
  assert.deepEqual([70, 90, 105].map(at), ['other', 'other', 'other'], 'another branch, a number the plan does not know, another end');
});

test('OT3-2599: the note on the journal stays in the row, before the page\'s last lines', { skip }, async () => {
  const { noteInWhy, splitWhy } = await load();
  const w = splitWhy(noteInWhy(`${'x'.repeat(2000)}\n--- last logs ---\ntail`, '; the journal of q stands at 50'));
  assert.ok(w.why.endsWith('; the journal of q stands at 50')); assert.equal(w.why.length, 900);
  assert.equal(noteInWhy('short', '; n'), 'short; n');
});

const script = async (to: number | undefined, plan: Row = BEASTS) => {
  let held = 0;
  const p = page({ cell: 'here', on: (x, w) => { if (x === 'give:arrow') held = 1; if (x.startsWith('count:')) w.state['count'] = String(held); if (x === 'use:arrow' && to) w.set('q', to); } });
  const { playStep } = await s710(), step = { act: 'script', stage: 40, script: 'arrow_script', item: 'arrow', use: true, seams: [] };
  const said = await playStep(p.ctx, p.c, {}, plan, step, 0).then((r: { seams: string[] }) => r.seams.join(' | '), (e: Error) => `BLOCKED ${e.message}`) as string;
  return { said, hooked: p.sent.some((x) => x.startsWith('quest:')) };
};
test('OT3-2599: a script that writes the next stage at once has done its step; one that goes another way, or writes nothing, still stops, and the row says where the journal stands', { skip }, async () => {
  const past = await script(50);
  assert.ok(!past.said.startsWith('BLOCKED') && !past.hooked, past.said);
  for (const to of [70, 105]) {
    const r = await script(to);
    assert.match(r.said, new RegExp(`^BLOCKED .*(went another way|did not write 40).*${to}`));
    assert.match(r.said, new RegExp(`the journal of q stands at ${to}`));
    assert.equal(r.hooked, false, 'and nothing sets it back');
  }
  const none = await script(undefined);
  assert.match(none.said, /^BLOCKED .*did not write 40.*the journal of q stands at nothing/);
});

test('OT3-2599: what brings the victims out is set before they are looked for, and a death somebody else dealt is no stop when the script has written its stage (tr_mhattack 30)', { skip }, async () => {
  const { killSeamWhen, severalKinds } = await load();
  const hulkin = { k: 'dead', npc: 'hulkin', n: 2, ...HERE }, verm = { k: 'dead', npc: 'verm', n: 2, ...HERE }, on = { k: 'global', name: 'fabattack', value: 1 };
  assert.deepEqual([killSeamWhen(on, [verm, on]), killSeamWhen(on, [on]), killSeamWhen(verm, [verm, on])], ['before', 'here', 'trip']);
  assert.deepEqual([severalKinds({ npc: 'hulkin', seams: [verm] }), severalKinds({ npc: 'hulkin', seams: [hulkin, on] })], [true, false]);
  const run = async (writes: boolean) => {
    const dead: Record<string, number> = { hulkin: 0, verm: 0 };
    const p = page({ cell: 'here', probe: {}, on: (x, w) => {
      const fall = (k: string): void => { dead[k]!++; w.state['killCountOf'] = `${k}=${dead[k]}`; if (dead[k]! >= 2) delete w.probe[k]; };
      if (x === 'gvar:fabattack:1') { w.probe['hulkin'] = body(); w.probe['verm'] = body(); w.state['globalVars'] = '{"fabattack":1}'; fall('hulkin'); } // a guard is at it already
      const m = /^hitn?:([^:]+)/.exec(x);
      if (m && dead[m[1]!]! < 2) fall(m[1]!);
      if (dead['verm']! >= 2 && dead['hulkin']! < 2) fall('hulkin'); // the guards' last one
      if (writes && dead['verm']! >= 2 && dead['hulkin']! >= 2) w.set('q', 30);
    } });
    const step = { act: 'kill', stage: 30, npc: 'hulkin', ...HERE, script: 'check', seams: [verm, on] };
    const said = await play(p, step).then((r) => r.join(' | '), (e: Error) => `BLOCKED ${e.message}`);
    const set = p.sent.indexOf('gvar:fabattack:1'), hit = p.sent.findIndex((x) => /^hitn?:/.test(x));
    return { said, first: set >= 0 && (hit < 0 || set < hit), hooked: p.sent.some((x) => x.startsWith('quest:')) };
  };
  const good = await run(true);
  assert.ok(!good.said.startsWith('BLOCKED'), good.said);
  assert.deepEqual([good.first, good.hooked], [true, false]);
  const bad = await run(false);
  assert.match(bad.said, /^BLOCKED .*the journal of q stands at nothing/);
});

test('OT3-2599: a script that waits for several kinds of dead: a guard fells the next one right after the character\'s own kill, and both still count (bm_skaalattack 20)', { skip }, async () => {
  const p = page({ cell: 'here', probe: { wolfa: body(), wolfb: body() }, on: (x, w) => {
    const fall = (k: string): void => { if (!w.probe[k]) return; delete w.probe[k]; w.state['killCountOf'] = `${k}=1`; if (!w.probe['wolfa'] && !w.probe['wolfb']) w.set('q', 20); };
    if (/^hitn?:wolfa/.test(x)) { fall('wolfa'); setTimeout(() => fall('wolfb'), 20); } // the page names only the last that died
  } });
  const dead = (npc: string): Row => ({ k: 'dead', npc, ...HERE });
  const said = await play(p, { act: 'script', stage: 20, script: 'wolfscript', seams: [dead('wolfa'), dead('wolfb')] }).then((r) => r.join(' | '), (e: Error) => `BLOCKED ${e.message}`);
  assert.ok(!said.startsWith('BLOCKED') && !/FELL BACK/.test(said), said);
  assert.ok(!p.sent.some((x) => /^hitn?:wolfb/.test(x) || x.startsWith('quest:')), p.sent.join(' | '));
});

// Seven werewolves, and the guards fell the last but one in the moment of the character's own blow: the page writes its mirror once, with one name.
const siege = async (o: { writes?: boolean; credited?: boolean; act?: string }) => {
  const wolves = Array.from({ length: 7 }, (_, i) => `wolf${i + 1}`), left = new Set(wolves);
  const p = page({ cell: 'here', probe: Object.fromEntries(wolves.map((k) => [k, body()])), on: (x, w) => {
    const fall = (k: string, seen: boolean): void => {
      if (!left.delete(k)) return;
      w.probe[k]!['dead'] = true;
      if (seen) w.state['killCountOf'] = `${k}=1`;
      if (seen || o.credited) w.server.push(`{"event":"phase.phase_copy_death","recordId":"${k}","chars":1,"names":["A"]}`, '{"event":"quest.ondeath_grant","credited":1,"to":["A"]}', `{"event":"world.kill","refId":"${k}","count":1}`);
      else w.server.push(`{"event":"phase.phase_copy_death","recordId":"${k}","chars":1,"names":["B"]}`, '{"event":"quest.ondeath_grant","credited":1,"to":["B"]}', `{"event":"world.kill","refId":"${k}","count":1}`);
      if (o.writes && !left.size) w.set('q', 20);
    };
    const m = /^hitn?:([^:]+)/.exec(x);
    if (m?.[1] === 'wolf6') fall('wolf7', false);
    if (m) fall(m[1]!, true);
    if (/^gvar:|^snapto:/.test(x)) w.state['gameTime'] = JSON.stringify({ abs: (JSON.parse(String(w.state['gameTime'] ?? '{"abs":0}')) as { abs: number }).abs + 3 });
  } });
  p.w.state['gameTime'] = '{"abs":10}';
  const seams = wolves.map((npc) => ({ k: 'dead', npc, ...HERE }));
  const step = o.act === 'kill' ? { act: 'kill', stage: 20, npc: 'wolf7', ...HERE, script: 'wolfscript', seams } : { act: 'script', stage: 20, script: 'wolfscript', seams };
  const { playStep } = await s710();
  const ctx = { ...p.ctx, sleep: (ms: number) => { if (ms >= 5_000) p.w.state['gameTime'] = JSON.stringify({ abs: (JSON.parse(String(p.w.state['gameTime'])) as { abs: number }).abs + 1 }); return p.ctx.sleep(); } }; // the reset wait's clock
  const said = await playStep(ctx, p.c, {}, { id: 'q', steps: [step] }, step, 0).then((r: { seams: string[] }) => r.seams.join(' | '), (e: Error) => `BLOCKED ${e.message}`) as string;
  return { said, hooked: p.sent.some((x) => x.startsWith('quest:')) };
};
test('OT3-2599: once the script has written its stage nobody waits for a victim the page\'s mirror missed (bm_skaalattack 20: two dead in one moment)', { skip }, async () => {
  for (const act of ['script', 'kill']) {
    const r = await siege({ writes: true, credited: true, act });
    assert.ok(!r.said.startsWith('BLOCKED') && !r.hooked, `${act}: ${r.said}`);
    assert.match(r.said, /STAGE 20 WRITTEN: 1 of 1 wolf7 credited by the server, 0 by the page's mirror/, act);
  }
});
test('OT3-2599: ... a stage that is not written still stops the step, no hook stands in, and "not this character\'s kill" is said only on the server\'s word', { skip }, async () => {
  const mine = await siege({ credited: true });
  assert.match(mine.said, /^BLOCKED .*did not write 20 .*though the server credited every victim/); assert.equal(mine.hooked, false);
  assert.ok(!/not this character's kill/.test(mine.said), mine.said);
  const theirs = await siege({});
  assert.match(theirs.said, /^BLOCKED .*wolf7 lies dead here, not this character's kill/); assert.equal(theirs.hooked, false);
});
test('OT3-2599: whose death it was, by the server\'s log: a copy\'s by its names, a shared body\'s by the grant right before the kill', { skip }, async () => {
  const { creditsOf } = await load();
  const copy = (rec: string, ...n: string[]): string => `{"event":"phase.phase_copy_death","recordId":"${rec}","chars":${n.length},"names":${JSON.stringify(n)}}`;
  const grant = (...n: string[]): string => `{"event":"quest.ondeath_grant","credited":${n.length},"to":${JSON.stringify(n)}}`, kill = (rec: string): string => `{"event":"world.kill","refId":"${rec}","count":1}`;
  const log = [copy('Wolf', 'qm-s1'), grant('qm-s1'), kill('Wolf'), copy('wolf', 'qm-s1-x'), grant('qm-s1-x'), kill('wolf'), grant('qm-s1'), kill('rat'), grant(), kill('rat')].join('\n');
  assert.deepEqual([creditsOf(log, 'qm-s1', 'wolf'), creditsOf(log, 'qm-s1', 'rat'), creditsOf(log, 'qm-s1-x', 'wolf'), creditsOf(log, 'qm-s2', 'wolf'), creditsOf('', 'qm-s1', 'wolf')], [1, 1, 1, 0, 0]);
});

const beaten = async (to: number | undefined, after = 20) => {
  let blows = 0, shut = false;
  const p = page({ cell: 'here', probe: { hroldar: body() }, on: (x, w) => {
    if (x === 'hitnfat:hroldar:40' && ++blows === 3) { w.state['uiMode'] = 'Dialogue'; if (to) setTimeout(() => { if (!shut) w.set('q', to); }, after); } // the greeting comes with the server's word
    if ((x === 'bot:close' || x === 'bot:goodbye') && !w.journal['q']) shut = true;
    if (x === 'bot:close' || x === 'bot:goodbye') w.state['uiMode'] = 'none';
    if (x === 'bot:talk:hroldar') w.say(x, { info: 'something else' });
    const m = /^lscript:hroldar:(.+)$/.exec(x);
    if (m) w.state['localScript'] = JSON.stringify({ nonce: m[1], present: true, scripted: true, vars: { beaten: blows >= 3 ? 1 : 0 } });
  } });
  const step = { act: 'talk', stage: 50, npc: 'hroldar', ...HERE, topic: null, expectInfo: 'h', choices: [], forced: true, seams: [{ k: 'local', npc: 'hroldar', name: 'beaten', value: 1, beat: true }] };
  const said = await play(p, step, [step, { act: 'kill', stage: 60, npc: 'hroldar' }]).then((r) => r.join(' | '), (e: Error) => `BLOCKED ${e.message}`);
  return { said, clicked: p.sent.includes('bot:talk:hroldar'), hooked: p.sent.some((x) => x.startsWith('quest:')) };
};
test('OT3-2599: the talk a beaten man begins himself is heard out, not shut and asked for again (co_2 50)', { skip }, async () => {
  const r = await beaten(50);
  assert.match(r.said, /HEARD the talk hroldar began when beaten: the journal stands at 50/);
  assert.deepEqual([r.clicked, r.hooked], [false, false]);
});
test('OT3-2599: a window that opens without the stage, or a later stage in its place, is no talk heard (co_2 50)', { skip }, async () => {
  const none = await beaten(undefined);
  assert.match(none.said, /^BLOCKED .*the journal of q stands at nothing/);
  assert.deepEqual([none.clicked, none.hooked], [true, false]);
  const later = await beaten(60);
  assert.doesNotMatch(later.said, /HEARD the talk/);
});

// spur strikes the character down, before the page has said that he is calm beside lus. `calm`: how he is once they are back.
const struckBesideSpur = (o: { calm: boolean; left?: boolean }) => {
  let reads = 0, deaths = 0;
  const p = page({ cell: 'here', on: (x, w) => {
    const up = /^sethpbase:(\d+)$/.exec(x);
    if (up) w.state['selfStats'] = `${up[1]}/${up[1]}`;
    if (/^mwscript:.*Player->PositionCell .*"here"$/.test(x)) { w.probe['spur'] = body({ fight: o.calm ? 30 : 90 }); if (!o.left) w.probe['lus'] = body({ x: 100 }); }
    if (/lus.*PositionCell/i.test(x)) { w.probe['lus'] = body({ x: 100 }); setTimeout(() => { w.state['cell'] = 'here'; }, 0); }
    if (x === 'bot:talk:spur') w.say(x, { info: 'hi', topics: ['deal'] });
    if (x === 'bot:topic:deal') { w.say(x, { info: 'd' }); w.set('q', 90); }
  } });
  p.w.probe['lus'] = body({ x: 100 });
  p.w.probe['spur'] = Object.defineProperty(body(), 'fight', { enumerable: true, get: () => {
    if (++reads === 12) setTimeout(() => { // well inside the wait for his calm
      deaths++;
      p.w.server.push('{"event":"player.death","id":2,"name":"A"}');
      p.w.state['cell'] = 'fort';
      delete p.w.probe['spur']; delete p.w.probe['lus'];
    }, 0);
    return 90;
  } });
  const step = { act: 'talk', stage: 90, npc: 'spur', ...HERE, topic: 'deal', expectInfo: 'd', choices: [], seams: [], beside: 'lus', within: 512 };
  return { p, deaths: () => deaths, run: async () => { const { playStep } = await s710(); return ((await playStep(p.ctx, p.c, { fort: { name: 'fort', interior: true, via: 'door' }, here: { name: 'here', interior: true, via: 'door' } }, { id: 'q', steps: [step] }, step, 0)).seams as string[]).join(' | '); } };
};

test('OT3-2599: struck down before the speaker is calm, the character goes back and finds the companion where they left them (bm_smugglers 90)', { skip }, async () => {
  const s = struckBesideSpur({ calm: true }), said = await s.run();
  assert.equal(s.deaths(), 1);
  assert.match(said, /TOUGHENED to max 2\d\d before going to spur.*SEEN beside spur: .*Fight 90.*DIED \(player\.death x1 .*BESIDE lus came along.*CALM spur: Fight 30, lus 100 u away/);
  assert.doesNotMatch(said, /FETCH/);
  assert.ok(!s.p.sent.some((x) => x.startsWith('quest:') || /lus.*PositionCell/i.test(x)), 'no stage set, nobody fetched');
  // Nobody there on the way back: they are fetched as before, and the row says so.
  const gone = struckBesideSpur({ calm: true, left: true });
  assert.match(await gone.run().catch((e: Error) => e.message), /FETCH follower lus/);
});

test('OT3-2599: still hostile beside the companion after the way back is a stop, and no stage is set (bm_smugglers 90)', { skip }, async () => {
  const s = struckBesideSpur({ calm: false });
  await assert.rejects(s.run(), /STILL HOSTILE: spur has Fight 90 with lus 100 u away, within the 512 their script asks: a defect of the game; their locals .*SEEN beside spur: .*near, Fight 90/);
  assert.ok(!s.p.sent.some((x) => x.startsWith('quest:')));
});
