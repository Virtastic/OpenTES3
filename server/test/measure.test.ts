// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// docs/MEASUREMENTS.md: the report scripts (bots/measure.ts), the step budgets of the soak verdict
// (OT3-209 / OT3-441), the new profiles and the mwdata bandwidth tool.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bucketQuantile, censusReport, driftReport, growthReport, histogram, run, DRIFT_LINKS, GROWTH_DEFAULTS } from '../bots/measure';
import { parseProm, evaluateStep, STEP_BUDGETS, type StepInput } from '../bots/soak-verdict';
import { profileSteps, stepLine } from '../bots/soak-profiles';

const scrape = (lines: string[]) => ['# TYPE x counter', ...lines, 'omwmp_world_simulated 1'].join('\n');

test('census: counters present, ranked, effect_unexpected and capped players fail', () => {
  const ok = scrape(['omwmp_phase_capped_total 0', 'omwmp_census_total{event="peer_world",by="script",id="a"} 5',
    'omwmp_census_total{event="peer_world",by="script",id="b"} 9']);
  const r = censusReport([{ label: 'x', after: ok }]);
  assert.equal(r.pass, true);
  const script = (r.json['ranked'] as Record<string, { id: string }[]>)['script']!;
  assert.deepEqual(script.map((x) => x.id), ['b', 'a']);
  const bad = scrape(['omwmp_phase_capped_total 1', 'omwmp_census_total{event="effect_unexpected",by="script",id="s"} 2',
    'omwmp_census_total{event="phase_capped_players",by="cell",id="-24,19"} 3']);
  const f = censusReport([{ label: 'x', after: bad }]);
  assert.equal(f.pass, false);
  assert.equal(f.failures.length, 2);
  // a baseline is subtracted
  assert.equal(censusReport([{ label: 'x', after: bad, before: bad }]).pass, true);
  // a build without the counters, and no input, are FAILs
  assert.equal(censusReport([{ label: 'old', after: scrape(['omwmp_other_total 1']) }]).pass, false);
  assert.equal(censusReport([]).pass, false);
});

const hist = (name: string, labels: string, counts: [string, number][]) => counts.map(([le, n]) => `${name}_bucket{${labels},le="${le}"} ${n}`);

test('drift: quantiles come from the bucket deltas and thresholds judge them', () => {
  const body = scrape([
    ...hist('omwmp_client_puppet_drift_units', 'q="p95"', [['16', 2], ['64', 9], ['128', 10], ['+Inf', 10]]),
    ...hist('omwmp_client_puppet_drift_units', 'q="max"', [['64', 4], ['256', 10], ['+Inf', 10]]),
    'omwmp_client_puppet_interp_delay_seconds_sum 1.0', 'omwmp_client_puppet_interp_delay_seconds_count 10',
    'omwmp_client_puppet_buffer_resets_total 1']);
  const m = parseProm(body)!;
  const h = histogram(m, null, 'omwmp_client_puppet_drift_units', 'q="p95"');
  assert.equal(bucketQuantile(h, 0.5), 64);
  assert.equal(bucketQuantile(h, 0.95), 128);
  const clean = driftReport(body, null, DRIFT_LINKS['clean']!, 'clean');
  assert.equal(clean.pass, true, clean.failures.join(';'));
  assert.equal(driftReport(body, null, { ...DRIFT_LINKS['clean']!, maxP50: 32 }, 'clean').pass, false);
  assert.equal(driftReport(body, body, DRIFT_LINKS['clean']!, 'clean').pass, false, 'no windows after the baseline is subtracted');
  assert.equal(driftReport('', null, DRIFT_LINKS['clean']!, 'clean').pass, false);
});

test('growth: bytes per character per month, cell doc size and flush time', () => {
  const probe = (total: number, max: number) => JSON.stringify({ totalBytes: total, files: { 'world/world.db': total }, cells: { n: 3, totalBytes: 1000, p50: 10, p95: 20, max }, players: { characters: 30 } });
  const flush = scrape(hist('omwmp_persist_flush_seconds', 'store="cells"', [['0.05', 9], ['0.1', 10], ['+Inf', 10]]));
  const one = { step: 'growth30', bots: 30, minutes: 60, before: probe(1_000_000, 1000), after: probe(1_000_000 + 30 * 60 * 1000, 5000), metricsBefore: scrape(['omwmp_world_simulated 1']), metricsAfter: flush };
  const r = growthReport([one], GROWTH_DEFAULTS);
  assert.equal(r.pass, true, r.failures.join(';'));
  const row = (r.json['steps'] as { mbPerCharPerMonth: number }[])[0]!;
  assert.ok(Math.abs(row.mbPerCharPerMonth - (1000 * 600) / 1048576) < 1e-6);
  assert.equal(growthReport([{ ...one, after: probe(1_000_000 + 30 * 60 * 1e6, 5000) }]).pass, false, 'too much growth');
  assert.equal(growthReport([{ ...one, after: probe(2_000_000, 600 * 1024) }]).pass, false, 'cell doc too big');
  assert.equal(growthReport([{ ...one, after: null }]).pass, false, 'no probe');
  assert.equal(growthReport([]).pass, false);
});

test('measure.ts reads a soak out dir and writes census.json / growth.json', () => {
  const out = tmpDir('measure-');
  const d = join(out, '01_growth30');
  mkdirSync(d);
  writeFileSync(join(d, 'meta.json'), JSON.stringify({ step: 'growth30', kind: 'capacity', bots: 2, exitCode: 0, startedAt: '2026-01-01T00:00:00Z', endedAt: '2026-01-01T00:10:00Z' }));
  writeFileSync(join(d, 'metrics.before.txt'), scrape(['omwmp_phase_capped_total 0']));
  writeFileSync(join(d, 'metrics.after.txt'), scrape(['omwmp_phase_capped_total 0', 'omwmp_census_total{event="peer_world",by="script",id="a"} 1']));
  writeFileSync(join(d, 'db.before.json'), JSON.stringify({ totalBytes: 100, files: {} }));
  writeFileSync(join(d, 'db.after.json'), JSON.stringify({ totalBytes: 200, files: {}, cells: { n: 1, totalBytes: 1, p50: 1, p95: 1, max: 1 } }));
  assert.equal(run(['census', out]).pass, true);
  const g = run(['growth', out]);
  assert.equal(g.failures.some((f) => /flush/.test(f)), true, 'no flush histogram is an unjudged gate');
  assert.throws(() => run(['nope']));
});

test('step budgets: peer RSS (OT3-209) and capped players (OT3-441) are gates; cost per cell is reported', () => {
  assert.equal(STEP_BUDGETS['s1_phased100']?.peerRssMaxMb, 512);
  assert.equal(STEP_BUDGETS['ravenrock']?.cappedPlayersMax, 0);
  const base = (step: string, rss: number, capped: number): StepInput => ({
    meta: { step, kind: 'capacity', bots: 4, exitCode: 0, startedAt: '2026-01-01T00:00:00.000Z', endedAt: '2026-01-01T00:01:00.000Z' },
    rows: [{ n: 4, alive: 4, peerSimReal: 1, peerFrameP99: 10, loopP99Ms: 5, peerRssMb: rss, peerHeldCells: 4, peerActors: 40, peerCpuPct: 80 }],
    log: '{"ts":"2026-01-01T00:00:30.000Z","event":"x"}',
    before: scrape(['omwmp_simpeer_crashed_total 0', 'omwmp_simpeer_spawned_total 0', 'omwmp_peer_up 1', 'omwmp_phase_capped_players_total 0', 'omwmp_move_batch_frames_total 0']),
    after: scrape(['omwmp_simpeer_crashed_total 0', 'omwmp_simpeer_spawned_total 0', 'omwmp_peer_up 1', `omwmp_phase_capped_players_total ${capped}`, 'omwmp_move_batch_frames_total 100']),
  });
  const ok = evaluateStep(base('s1_phased100', 400, 0));
  assert.equal(ok.pass, true, ok.checks.filter((c) => !c.ok).map((c) => `${c.gate}: ${c.value}`).join('; '));
  assert.equal(ok.cost.rssMbPerCell, 100);
  assert.equal(ok.cost.cpuPctPerActor, 2);
  const fat = evaluateStep(base('s1_phased100', 700, 0));
  assert.equal(fat.pass, false);
  assert.ok(fat.checks.some((c) => !c.ok && /RSS/.test(c.gate)));
  const capped = evaluateStep(base('ravenrock', 100, 2));
  assert.ok(capped.checks.some((c) => !c.ok && /capped/.test(c.gate)));
  assert.equal(evaluateStep(base('ravenrock', 100, 0)).pass, true);
});

test('profiles ravenrock, growth and loss have only their own steps', () => {
  const rr = profileSteps('ravenrock');
  assert.deepEqual(rr.map(stepLine), ['ravenrock|isolation|15|--isolation --cellkeys -24,19;-25,19 --bots 15 --minutes 5 --admin-token auto']);
  assert.deepEqual(profileSteps('growth').map((s) => s.name), ['growth30']);
  assert.equal(profileSteps('growth')[0]!.args.at(-1), '60');
  assert.deepEqual(profileSteps('loss').map((s) => s.name), ['loss30_town', 'loss30_spread']);
});

test('mwdata-bench: ranged chunks of a manifest from N clients, short or refused chunks fail', async () => {
  const { createServer } = await import('node:http');
  // @ts-ignore -- a plain .mjs tool, no types
  const { runBench, planChunks, parseArgs } = await import('../tools/mwdata-bench.mjs');
  const files: Record<string, Buffer> = { 'Morrowind.bsa': Buffer.alloc(5000, 1), 'Morrowind.esm': Buffer.alloc(1500, 2) };
  let refuse = false;
  const srv = createServer((req, res) => {
    const u = new URL(req.url!, 'http://x');
    if (u.pathname === '/mwdata-manifest.json') { res.end(JSON.stringify(Object.entries(files).map(([p, b]) => ({ p, s: b.length, m: 1 })))); return; }
    const f = files[decodeURIComponent(u.pathname.slice('/mwdata/'.length))];
    const m = /^bytes=(\d+)-(\d+)$/.exec(String(req.headers.range));
    if (!f || !m || refuse) { res.writeHead(404); res.end(); return; }
    const [a, b] = [Number(m[1]), Math.min(Number(m[2]), f.length - 1)];
    res.writeHead(206, { 'content-range': `bytes ${a}-${b}/${f.length}` });
    res.end(f.subarray(a, b + 1));
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try {
    assert.equal(planChunks([{ p: 'a.esm', s: 10, m: 1 }, { p: 'b.bsa', s: 25, m: 1 }], 10).map((c: { url: string; start: number }) => `${c.url}@${c.start}`).join(' '),
      '/mwdata/b.bsa@0 /mwdata/b.bsa@10 /mwdata/b.bsa@20 /mwdata/a.esm@0');
    const o = parseArgs(['--base', base, '--clients', '3', '--chunk-kb', '1', '--mb', '0', '--seconds', '20', '--min-client-mbps', '0.0001']);
    const r = await runBench(o);
    assert.equal(r.pass, true, r.failures.join(';'));
    assert.equal(r.totalBytes, 3 * 6500, 'every client walked the whole library');
    refuse = true;
    const bad = await runBench(o);
    assert.equal(bad.pass, false);
    assert.throws(() => parseArgs(['--clients', '2']));
  } finally { srv.close(); }
});
