// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-308: the playtest soak verdict (bots/soak-verdict.ts). Fixture rows for a clean step and
// for each kind of failure; missing data must FAIL, never pass.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GATES as GATES_DEFAULT, evaluateDir, evaluateStep, longestBelow, report, SCALE_GATES, scaleBlock, slotStats, type StepInput } from '../bots/soak-verdict';

const T0 = '2026-11-16T10:00:00.000Z';
const T1 = '2026-11-16T10:05:00.000Z';
const IN = '2026-11-16T10:02:00.000Z';
const BOOT = '2026-11-16T09:59:00.000Z';

function prom(o: { frames?: number; bpMove?: number; unexpected?: number; crashed?: number; spawned?: number; simulated?: number; drop?: string[] } = {}): string {
  const lines = [
    '# HELP omwmp_move_batch_frames_total x',
    `omwmp_move_batch_frames_total ${o.frames ?? 0}`,
    `omwmp_simpeer_crashed_total ${o.crashed ?? 0}`,
    `omwmp_simpeer_spawned_total ${o.spawned ?? 1}`,
    `omwmp_world_simulated ${o.simulated ?? 1}`,
    'omwmp_peer_up{region="world"} 1',
    ...(o.bpMove !== undefined ? [`omwmp_backpressure_dropped_total{kind="move"} ${o.bpMove}`] : []),
    ...(o.unexpected !== undefined ? [`omwmp_quest_effect_checks_total{kind="disable",result="unexpected_stage"} ${o.unexpected}`] : []),
  ];
  return lines.filter((l) => !(o.drop ?? []).some((d) => l.startsWith(d))).join('\n') + '\n';
}

const LOG = [
  `{"ts":"${BOOT}","level":"info","event":"sim.state","from":"off","to":"starting"}`,
  `{"ts":"${BOOT}","level":"info","event":"sim.state","from":"starting","to":"up"}`,
  `{"ts":"${BOOT}","level":"info","event":"content.authoritative","files":"builtin.omwscripts,Morrowind.esm"}`,
  'some engine stdout that is not json',
].join('\n');

const ROW = { n: 30, alive: 30, peerSimReal: 1, peerFrameP99: 41.2, loopP99Ms: 12.5, peerRssMb: 480 };
const ISO = { isolation: { violations: [], crossovers: 0, persistence: 0, failures: [], metrics: { effectUnexpected: 0, captured: 12 }, actions: { effects: 40 } } };

type Over = Partial<Omit<StepInput, 'meta'>> & { meta?: Partial<StepInput['meta']> };
function step(over: Over = {}): StepInput {
  return {
    meta: { step: 'cap30_spread', kind: 'capacity', bots: 30, exitCode: 0, startedAt: T0, endedAt: T1, ...over.meta },
    rows: over.rows ?? [ROW],
    log: over.log ?? LOG,
    before: over.before !== undefined ? over.before : prom({ frames: 0, bpMove: 0 }),
    after: over.after !== undefined ? over.after : prom({ frames: 10000, bpMove: 50 }),
  };
}
const failed = (s: StepInput) => evaluateStep(s).checks.filter((c) => !c.ok).map((c) => c.gate);

test('clean capacity and isolation steps pass; boot-time sim.state lines are outside the window', () => {
  const v = evaluateStep(step());
  assert.equal(v.pass, true, JSON.stringify(v.checks.filter((c) => !c.ok)));
  assert.equal(v.summary.bpPct, 0.5);
  const iso = evaluateStep(step({ meta: { kind: 'isolation', step: 'iso24', bots: 30 }, rows: [ROW, ISO] }));
  assert.equal(iso.pass, true, JSON.stringify(iso.checks.filter((c) => !c.ok)));
});

test('each capacity gate fails on its own', () => {
  assert.deepEqual(failed(step({ rows: [{ ...ROW, peerSimReal: 0.9 }] })), ['peer sim/real >= 0.95']);
  assert.deepEqual(failed(step({ rows: [{ ...ROW, peerFrameP99: 100 }] })), ['peer frame p99 < 100 ms']);
  // The peer is paced at 50 ms a frame: a p99 a little above the pace passes (OT3-587).
  assert.deepEqual(failed(step({ rows: [{ ...ROW, peerFrameP99: 58 }] })), []);
  assert.deepEqual(failed(step({ rows: [{ ...ROW, loopP99Ms: 75 }] })), ['node event-loop p99 < 50 ms']);
  assert.deepEqual(failed(step({ after: prom({ frames: 1000, bpMove: 20 }) })), ['backpressure move drops < 2 %']);
  assert.deepEqual(failed(step({ meta: { exitCode: 1 } })), ['soak.ts exit 0 (its own drop/leak/latency gate)']);
  assert.deepEqual(failed(step({ rows: [{ ...ROW, alive: 29 }] })), ['step row present, all bots alive']);
  assert.deepEqual(failed(step({ after: prom({ frames: 100, unexpected: 3 }) })), ['zero unexpected quest effects (metric)']);
});

test('peer crash, restart or outage fails the step', () => {
  assert.ok(failed(step({ after: prom({ frames: 100, crashed: 1 }) })).includes('no peer crash or restart (metrics)'));
  assert.ok(failed(step({ after: prom({ frames: 100, spawned: 2 }) })).includes('no peer crash or restart (metrics)'));
  assert.ok(failed(step({ after: prom({ frames: 100, simulated: 0 }) })).includes('no peer crash or restart (metrics)'));
  const outage = `${LOG}\n{"ts":"${IN}","level":"warn","event":"sim.state","from":"up","to":"restarting"}`;
  assert.deepEqual(failed(step({ log: outage })), ['no sim.state change / peer trouble during the step (log)']);
  const crash = `${LOG}\n{"ts":"${IN}","level":"error","event":"simpeer.crashed","signal":"SIGKILL"}`;
  assert.deepEqual(failed(step({ log: crash })), ['no sim.state change / peer trouble during the step (log)']);
});

test('a quest.peer_journal_unattributed line fails the step, wherever it is in the log', () => {
  const l = `${LOG}\n{"ts":"${BOOT}","level":"info","event":"quest.peer_journal_unattributed","questId":"a","index":10,"credited":0}`;
  assert.deepEqual(failed(step({ log: l })), ['zero quest.peer_journal_unattributed log lines']);
});

test('isolation: violations, self-check failures, unread counters and an unloaded table fail', () => {
  const iso = (r: Record<string, unknown>) => step({ meta: { kind: 'isolation' }, rows: [ROW, { isolation: { ...ISO.isolation, ...r } }] });
  assert.deepEqual(failed(iso({ violations: [{ kind: 'crossover' }], crossovers: 1 })), ['zero isolation violations']);
  assert.deepEqual(failed(iso({ failures: ['read-back of x failed'] })), ['isolation self-checks clean']);
  assert.deepEqual(failed(iso({ metrics: { effectUnexpected: null, captured: 12 } })), ['zero unexpected quest effects (iso report)']);
  assert.deepEqual(failed(iso({ metrics: { effectUnexpected: 0, captured: 0 } })), ['effects were captured as facts (table loaded)']);
  assert.deepEqual(failed(step({ meta: { kind: 'isolation' } })), ['isolation report present']);
});

test('missing data fails, never passes', () => {
  // NaN serialises to null in --json: no peer sample.
  assert.deepEqual(failed(step({ rows: [{ ...ROW, peerSimReal: null, peerFrameP99: null }] })), ['peer sim/real >= 0.95', 'peer frame p99 < 100 ms']);
  assert.ok(failed(step({ rows: [] })).includes('step row present, all bots alive'));
  assert.ok(failed(step({ after: null })).includes('metrics scraped before and after'));
  assert.ok(failed(step({ before: 'not prometheus' })).includes('metrics scraped before and after'));
  assert.ok(failed(step({ after: prom({ frames: 100, drop: ['omwmp_simpeer_crashed_total'] }) })).includes('peer series present'));
  assert.ok(failed(step({ log: '' })).includes('server log present'));
  assert.ok(failed(step({ meta: { startedAt: '' } })).includes('no sim.state change / peer trouble during the step (log)'));
  // Drops with no frame count to divide by is not a 0 %.
  assert.ok(failed(step({ after: prom({ frames: 0, bpMove: 5 }) })).includes('backpressure move drops < 2 %'));
});

test('evaluateDir reads step directories; an empty results dir is a FAIL verdict', () => {
  const out = tmpDir('soakverdict-');
  try {
    assert.match(report(evaluateDir(out)), /VERDICT: FAIL \(no steps found\)/);
    const d = join(out, '01_cap30_spread');
    mkdirSync(d);
    const s = step();
    writeFileSync(join(d, 'meta.json'), JSON.stringify(s.meta));
    writeFileSync(join(d, 'rows.jsonl'), JSON.stringify(ROW) + '\n{"torn');
    writeFileSync(join(d, 'server.log'), s.log);
    writeFileSync(join(d, 'metrics.before.txt'), s.before!);
    writeFileSync(join(d, 'metrics.after.txt'), s.after!);
    const v = evaluateDir(out);
    assert.equal(v.length, 1);
    assert.equal(v[0]!.pass, true);
    assert.match(report(v), /VERDICT: PASS \(1 steps\)/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

// OT3-500: Stage-1 steps run 2-4 regions (a region's peer starts inside the step) and a border
// step with a fight.
test('regions: region peer starts and unsimulated warnings in the warm-up pass; later ones and crashes fail', () => {
  const at = (ms: number) => new Date(Date.parse(T0) + ms).toISOString();
  const unsim = (ms: number) => `{"ts":"${at(ms)}","level":"warn","event":"simpeer.cells_unsimulated","region":"east"}`;
  const two = { meta: { regions: 2, step: 's1_regions2_spread30' } };
  assert.deepEqual(failed(step({ ...two, log: `${LOG}\n${unsim(30_000)}`, after: prom({ frames: 10000, bpMove: 50, spawned: 3 }) })), []);
  assert.ok(failed(step({ ...two, log: `${LOG}\n${unsim(200_000)}` })).some((g) => g.startsWith('no sim.state change')));
  assert.ok(failed(step({ ...two, after: prom({ frames: 10000, bpMove: 50, spawned: 4 }) })).some((g) => g.includes('region peer starts')));
  assert.ok(failed(step({ ...two, after: prom({ frames: 10000, bpMove: 50, crashed: 1 }) })).some((g) => g.includes('region peer starts')));
  // One region keeps the old rule: any start in the step is a restart.
  assert.ok(failed(step({ after: prom({ frames: 10000, bpMove: 50, spawned: 2 }) })).some((g) => g.startsWith('no peer crash or restart')));
});

test('border: needs a routed blow, no non-holder stream, and no lost border blow', () => {
  const border = (extra: string[], log = LOG) => step({
    meta: { kind: 'border', regions: 2, step: 's1_border' }, log,
    after: prom({ frames: 10000, bpMove: 50 }) + extra.join('\n') + '\n',
  });
  assert.deepEqual(failed(border(['omwmp_combat_border_routed_total 7'])), []);
  assert.deepEqual(failed(border([])), ['a fight crossed the border (border hits routed > 0)']);
  assert.ok(failed(border(['omwmp_combat_border_routed_total 7', 'omwmp_actor_batch_rejected_total{reason="not_holder"} 2']))
    .includes('zero actor batches from a non-holder or stale epoch (one simulator per actor)'));
  const drop = (why: string) => `{"ts":"${IN}","level":"warn","event":"combat.dropped","name":"AvatarBorderHit","why":"${why}"}`;
  assert.deepEqual(failed(border(['omwmp_combat_border_routed_total 7'], `${LOG}\n${drop('sender is canonical')}`)), []);
  assert.deepEqual(failed(border(['omwmp_combat_border_routed_total 7'], `${LOG}\n${drop('not a peer near the target')}`)),
    ['zero border blows lost (AvatarBorderHit drops)']);
});

// ---------------------------------------------------------------- OT3-699: the 100-player verdict

type Regions = Record<string, { simReal?: number; frameP99?: number; held?: number; up?: number }>;
const sample = (s: number, regions: Regions, o: Record<string, unknown> = {}) =>
  ({ sample: { s, win: true, regions, loopP99Ms: 20, peerRssMb: 1200, nodeRssMb: 400, peers: 1, alive: 100, queued: 0, ...o } });
/** One sample every 10 s for one slot. */
const series = (vals: number[], region = 'world', o: Record<string, unknown> = {}) =>
  vals.map((v, i) => sample(100 + i * 10, { [region]: { simReal: v, frameP99: 70, held: 9, up: 1 } }, o));
const ROW100 = { n: 100, alive: 100, peerSimReal: 0.95, peerFrameP99: 80, loopP99Ms: 30, loopP99MaxMs: 30, peerRssMb: 1300, nodeRssMb: 420,
  botCpuPct: 55, inWorld: 100, observable: 100, seenMoving: 100, admit: { refusals: 3, botsRefused: 2, stillQueued: 0, longestWaitS: 15 } };
const VALVE = 'omwmp_sim_busy_refused_total{why="cells"} 4\nomwmp_sim_busy_refused_total{why="sim_real"} 1\n';
const BUSY_LOG = LOG + `\n{"ts":"${IN}","level":"warn","event":"sim.busy_refused","region":"world","why":"cells","cellKey":null,"loads":[{"r":"world","cells":72,"sr":0.93}]}`;
function scaleStep(o: { samples?: Record<string, unknown>[]; row?: Record<string, unknown>; log?: string } = {}): StepInput {
  return step({
    meta: { step: 'hub100', bots: 100, cpus: '6.5', cpuset: '2,3,4,5,6,7,8' },
    rows: [...(o.samples ?? series(Array(54).fill(0.97))), { ...ROW100, ...o.row }],
    log: o.log ?? BUSY_LOG,
    after: prom({ frames: 10000, bpMove: 50 }) + VALVE,
  });
}
const scaleFailed = (st: StepInput) => evaluateStep(st, undefined, SCALE_GATES).checks.filter((c) => !c.ok).map((c) => c.gate);

test('longestBelow: one sample is one interval; a stretch is first to last plus one; recovery ends it', () => {
  const pts = (vals: number[]) => vals.map((v, i) => ({ s: i * 10, v }));
  assert.equal(longestBelow(pts([1, 1, 1]), 0.8), 0);
  assert.equal(longestBelow(pts([1, 0.7, 1]), 0.8), 10);
  assert.equal(longestBelow(pts([1, 0.7, 0.7, 0.7, 1]), 0.8), 30);
  assert.equal(longestBelow(pts([0.7, 0.7, 1, 0.7, 0.7, 0.7, 0.7]), 0.8), 40);
  assert.equal(longestBelow(pts([1, 0.8, 1]), 0.8), 0, 'at the floor is not under it');
  assert.equal(longestBelow([], 0.8), 0);
});

test('slotStats: per slot over the window samples only; a slot with no sim/real is left out', () => {
  const rows = [
    ...series([0.9, 1.0], 'c0').map((r) => r.sample),
    { ...sample(5, { c0: { simReal: 0.1 } }).sample, win: false }, // settle: not judged
    sample(130, { c1: { up: 1 } }).sample,
  ];
  const st = slotStats(rows as never, 0.8);
  assert.deepEqual(st.map((x) => `${x.region}:${x.samples}:${x.avg.toFixed(2)}:${x.min}`), ['c0:2:0.95:0.9']);
});

test('scale100: a clean step passes; refusals are listed, not failed; the block fits one screen', () => {
  const v = evaluateStep(scaleStep(), undefined, SCALE_GATES);
  assert.equal(v.pass, true, JSON.stringify(v.checks.filter((c) => !c.ok)));
  assert.equal(v.scale!.valve.cells, 4);
  assert.equal(v.scale!.valve.simReal, 1);
  assert.equal(v.scale!.valve.refusals, 3);
  assert.equal(v.scale!.valve.log.length, 1);
  const block = scaleBlock(v);
  assert.ok(block.length <= 24, block.join('\n'));
  assert.match(block[0]!, /^== hub100: PASS {2}\(100 bots; 1 peer region\(s\), --cpus 6\.5 on cpus 2,3,4,5,6,7,8; 1 slot\(s\) reporting, 54 window samples\)/);
  assert.match(block.join('\n'), /world +54 +0\.970 +0\.970 +0 s/);
  assert.match(block.join('\n'), /valve: server refused cells 4 \/ sim_real 1; bots 3 refusals over 2 bots, 0 still queued, longest wait 15 s/);
  assert.match(block.join('\n'), /region=world why=cells cell=null loads=\[\{"r":"world","cells":72,"sr":0\.93\}\]/);
  const text = report([v], { profile: 'scale100', config: 'playtest', gates: GATES_DEFAULT, scale: SCALE_GATES });
  assert.match(text, /== hub100: PASS/);
  assert.match(text, /THRESHOLDS \(profile scale100, playtest config\): every peer slot: mean sim\/real >= 0\.9/);
  assert.match(text, /VERDICT: PASS \(1 steps\)/);
  // Many refusals are still not a failure by themselves.
  assert.equal(evaluateStep(scaleStep({ row: { admit: { refusals: 400, botsRefused: 60, stillQueued: 0, longestWaitS: 300 } } }), undefined, SCALE_GATES).pass, true);
});

test('scale100: the end-of-step thresholds are info; the per-slot timeline judges sim/real', () => {
  // The end value alone (0.5) would fail the default gate; over the window the slot held.
  const st = scaleStep({ row: { peerSimReal: 0.5, peerFrameP99: 400 } });
  assert.equal(evaluateStep(st, undefined, SCALE_GATES).pass, true);
  assert.ok(failed(st).includes('peer sim/real >= 0.95'), 'without scale gates the same step fails');
  // One slot's mean under 0.9 fails, and names the slot.
  const two = [...series(Array(54).fill(0.97), 'c0'), ...series(Array(54).fill(0.85), 'c1')];
  const v = evaluateStep(scaleStep({ samples: two }), undefined, SCALE_GATES);
  const c = v.checks.find((x) => /mean sim\/real/.test(x.gate))!;
  assert.equal(c.ok, false);
  assert.match(c.value, /c0 0\.970.*; c1 0\.850/);
});

test('scale100: under the floor for 30 s passes, for 40 s fails', () => {
  const dip = (n: number) => series([...Array(20).fill(1), ...Array(n).fill(0.75), ...Array(20).fill(1)]);
  assert.deepEqual(scaleFailed(scaleStep({ samples: dip(3) })), []);
  assert.deepEqual(scaleFailed(scaleStep({ samples: dip(4) })), ['no peer slot under sim/real 0.8 for more than 30 s']);
});

test('scale100: loop p99, peer RSS, bots, harness load and missing samples each fail on their own', () => {
  const loud = series(Array(54).fill(0.97));
  (loud[30]!.sample as Record<string, unknown>)['loopP99Ms'] = 120;
  assert.deepEqual(scaleFailed(scaleStep({ samples: loud })), ['node event-loop p99 < 100 ms (worst 10-s sample of the window)']);
  assert.deepEqual(scaleFailed(scaleStep({ row: { loopP99MaxMs: 101 } })), ['node event-loop p99 < 100 ms (worst 10-s sample of the window)']);
  assert.deepEqual(scaleFailed(scaleStep({ samples: series(Array(54).fill(0.97), 'world', { peerRssMb: 17000 }) })), ['peer RSS total < 16384 MB (worst sample)']);
  const BOTS = 'every bot connected, in the world and moving at the end';
  assert.ok(scaleFailed(scaleStep({ row: { alive: 99, admit: { refusals: 9, botsRefused: 1, stillQueued: 1, longestWaitS: 600 } } })).includes(BOTS));
  assert.deepEqual(scaleFailed(scaleStep({ row: { seenMoving: 98 } })), [BOTS]);
  assert.deepEqual(scaleFailed(scaleStep({ row: { inWorld: Number.NaN } })), [BOTS]);
  assert.deepEqual(scaleFailed(scaleStep({ row: { botCpuPct: 95 } })), ['bot process CPU < 90 % (else the harness may be the limit)']);
  const none = scaleFailed(scaleStep({ samples: [] }));
  assert.ok(none.includes('every peer slot: mean sim/real >= 0.9 over the window'), none.join());
  assert.ok(none.includes('no peer slot under sim/real 0.8 for more than 30 s'), none.join());
  // A peer crash still fails (the existing check stays).
  assert.ok(scaleFailed({ ...scaleStep(), after: prom({ frames: 10000, crashed: 1 }) + VALVE }).some((g) => /no peer crash/.test(g)));
});

// ---------------------------------------------------------------- OT3-704: the valve's queue as the outcome
// run-playtest-soak.sh --expect-queue: one peer, spread100 needs more areas than the valve's budget.
const QBOTS = 'every admitted bot in the world and moving at the end; every other bot queued, none dropped';
const QVALVE = 'the queue is the admission valve\'s (held cells or sim/real refusals on the server), not maxPlayers';
/** 70 admitted (in the world, moving), 30 queued by the valve at the end. */
const QROW = { alive: 70, inWorld: 70, observable: 60, seenMoving: 60, admit: { refusals: 300, botsRefused: 34, stillQueued: 30, longestWaitS: 580 } };
const queueStep = (o: { row?: Record<string, unknown>; samples?: Record<string, unknown>[]; after?: string; expect?: number } = {}): StepInput => {
  const st = scaleStep({ row: { ...QROW, ...o.row }, ...(o.samples ? { samples: o.samples } : {}) });
  return { ...st, meta: { ...st.meta, step: 'spread100', expectQueue: o.expect ?? 1 }, ...(o.after !== undefined ? { after: o.after } : {}) };
};

test('expect-queue: admitted bots in the world, the rest queued by the valve, the slot held: PASS', () => {
  const v = evaluateStep(queueStep(), undefined, SCALE_GATES);
  assert.equal(v.pass, true, JSON.stringify(v.checks.filter((c) => !c.ok)));
  assert.match(v.checks.find((c) => c.gate === QBOTS)!.value, /alive 70\/100, in a cell \(\/status\) 70, .*still queued 30/);
  assert.match(scaleBlock(v)[0]!, /queue expected/);
  // Nothing queued at all is fine too (the valve had room).
  assert.equal(evaluateStep(queueStep({ row: { alive: 100, inWorld: 100, admit: { refusals: 0, botsRefused: 0, stillQueued: 0, longestWaitS: 0 } } }), undefined, SCALE_GATES).pass, true);
});

test('expect-queue: without the flag the same queue fails, as before', () => {
  assert.ok(scaleFailed(queueStep({ expect: 0 })).includes('every bot connected, in the world and moving at the end'));
});

test('expect-queue: a dropped bot, an admitted bot out of the world or not moving, each fail', () => {
  const QALIVE = 'step row present, every bot alive or in the valve\'s queue';
  assert.deepEqual(scaleFailed(queueStep({ row: { alive: 69, inWorld: 69 } })), [QALIVE, QBOTS], 'one bot neither in the world nor queued');
  assert.deepEqual(scaleFailed(queueStep({ row: { inWorld: 68 } })), [QBOTS], 'admitted but not in a cell');
  assert.deepEqual(scaleFailed(queueStep({ row: { seenMoving: 55 } })), [QBOTS], 'admitted but not moving');
  assert.deepEqual(scaleFailed(queueStep({ row: { admit: { refusals: 1 } } })), [QALIVE, QBOTS], 'no queue count: not judged as a pass');
  assert.deepEqual(scaleFailed(queueStep({ row: { alive: 0, inWorld: 0, observable: 0, seenMoving: 0, admit: { refusals: 1, botsRefused: 100, stillQueued: 100, longestWaitS: 600 } } })),
    [QBOTS], 'nobody let in is not a valve, it is a closed door');
});

test('expect-queue: a queue the valve did not make (maxPlayers, or no metrics) fails', () => {
  assert.deepEqual(scaleFailed(queueStep({ after: prom({ frames: 10000, bpMove: 50 }) })), [QVALVE]);
});

test('expect-queue: the queue does not excuse a slow world: the per-slot gates still judge', () => {
  const failedGates = scaleFailed(queueStep({ samples: series(Array(54).fill(0.7)) }));
  assert.ok(failedGates.includes('every peer slot: mean sim/real >= 0.9 over the window'), failedGates.join());
  assert.ok(failedGates.includes('no peer slot under sim/real 0.8 for more than 30 s'), failedGates.join());
});
