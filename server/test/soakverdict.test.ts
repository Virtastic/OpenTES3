// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-308: the playtest soak verdict (bots/soak-verdict.ts). Fixture rows for a clean step and
// for each kind of failure; missing data must FAIL, never pass.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluateDir, evaluateStep, report, type StepInput } from '../bots/soak-verdict';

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
