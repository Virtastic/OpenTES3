// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-308 / OT3-443 (package N13): the soak profiles of bots/run-playtest-soak.sh. Step lists,
// the config a step's server gets (the playtest config's game tables and nothing else of it),
// threshold parsing, the verdict's pass/fail lines, and the script's own --dry-run.
//
// deploy/ lives outside server/, so the tests that read it skip when it is absent (the peer image
// runs this suite against a copy of server/ alone).
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, type Config } from '../src/config';
import { getProfile, profileMeta, profileSteps, PROFILES, soakConfig, stepLine, FLEET, ISO_CELLKEYS, SPREAD100, TOWNS100 } from '../bots/soak-profiles';
import { assignGroups, parseGroups } from '../bots/soak-plan';
import { describeGates, evaluateStep, GATES, gatesFromJson, kindLine, parseGates, readRunInfo, report, SCALE_GATES, type StepInput } from '../bots/soak-verdict';

const SERVER = join(import.meta.dirname, '..');
const EXAMPLE = join(SERVER, '..', 'deploy', 'config.playtest.example.toml');
const noExample = existsSync(EXAMPLE) ? false : 'deploy/config.playtest.example.toml is not in this tree';

/** loadConfig on `toml` as the data dir's config.toml. The loader's JSON log lines are dropped. */
function load(toml: string): Config {
  const dir = tmpDir('omw-soak-profiles-');
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: unknown, ...rest: unknown[]): boolean =>
    typeof chunk === 'string' && chunk.startsWith('{"ts":') ? true : write(chunk as string, ...(rest as []))) as typeof process.stdout.write;
  try {
    writeFileSync(join(dir, 'config.toml'), toml, { mode: 0o600 });
    return loadConfig(dir);
  } finally {
    process.stdout.write = write;
    rmSync(dir, { recursive: true, force: true });
  }
}

test('playtest profile: ten and thirty in one town, thirty spread, thirty mixed, then isolation', () => {
  const steps = profileSteps('playtest');
  assert.deepEqual(steps.map((s) => `${s.name}:${s.kind}:${s.bots}`),
    ['town10:capacity:10', 'town30:capacity:30', 'spread30:capacity:30', 'mixed30:capacity:30', 'iso24:isolation:24']);
  assert.equal(stepLine(steps[0]!), 'town10|capacity|10|--onecell --cellkey -3,-2 --layout cluster --bots 10 --minutes 5');
  assert.equal(stepLine(steps[4]!), `iso24|isolation|24|--isolation --cellkeys ${ISO_CELLKEYS} --bots 24 --minutes 5 --admin-token auto`);
  assert.equal(getProfile('playtest').config, 'playtest');
  assert.equal(getProfile('hub').config, 'playtest');
  assert.deepEqual(profileSteps('hub', { isolation: false }).map((s) => stepLine(s)), [
    'hub25|capacity|25|--onecell --cellkey -3,-2 --layout cluster --bots 25 --minutes 10',
    'hub50|capacity|50|--onecell --cellkey -3,-2 --layout cluster --bots 50 --minutes 10',
  ]);
});

test('default and full profiles are the steps the script had before profiles', () => {
  assert.deepEqual(profileSteps('default').map(stepLine), [
    'cap15_spread|capacity|15|--cellkeys spread20 --layout spread --bots 15 --minutes 5',
    'cap30_spread|capacity|30|--cellkeys spread20 --layout spread --bots 30 --minutes 5',
    'cap30_hub|capacity|30|--onecell --cellkey -3,-2 --layout cluster --bots 30 --minutes 5',
    'cap30_mixed|capacity|30|--mixed 0.5 --bots 30 --minutes 5',
    'iso24|isolation|24|--isolation --cellkeys -24,19;-5,-5;10,1;-5,9;-22,17;-9,4 --bots 24 --minutes 5 --admin-token auto',
  ]);
  const full = profileSteps('full', { isolation: false });
  assert.equal(full.length, 9);
  assert.equal(stepLine(full[0]!), 'cap25_spread|capacity|25|--cellkeys spread20 --layout spread --bots 25 --minutes 10');
  assert.equal(stepLine(full[8]!), 'cap100_mixed|capacity|100|--mixed 0.5 --bots 100 --minutes 10');
  assert.equal(getProfile('default').config, 'minimal');
});

test('step options: one group, lengths, isolation size and cells; bad values are refused', () => {
  assert.deepEqual(profileSteps('playtest', { capacity: false }).map((s) => s.name), ['iso24']);
  assert.deepEqual(profileSteps('playtest', { isolation: false, minutes: 2 }).map((s) => s.args.at(-1)), ['2', '2', '2', '2']);
  const iso = profileSteps('playtest', { capacity: false, isoBots: 12, isoMinutes: 3, isoCellKeys: '-3,-2;10,1' })[0]!;
  assert.equal(stepLine(iso), 'iso12|isolation|12|--isolation --cellkeys -3,-2;10,1 --bots 12 --minutes 3 --admin-token auto');
  assert.throws(() => profileSteps('nope'), /unknown soak profile "nope"/);
  assert.throws(() => profileSteps('playtest', { capacity: false, isolation: false }), /nothing to run/);
  assert.throws(() => profileSteps('playtest', { minutes: 0 }), /--minutes/);
  assert.throws(() => profileSteps('playtest', { minutes: 2.5 }), /--minutes/);
  assert.throws(() => profileSteps('playtest', { isoBots: NaN }), /--iso-bots/);
  assert.throws(() => profileSteps('playtest', { isoCellKeys: 'balmora --server-password x' }), /--iso-cellkeys/);
  // Every profile's lines survive the script's split on | and on spaces.
  for (const name of Object.keys(PROFILES)) {
    for (const s of profileSteps(name)) {
      const [n, kind, bots, args] = stepLine(s).split('|');
      assert.equal(n, s.name);
      assert.equal(kind, s.kind);
      assert.equal(Number(bots), s.bots);
      assert.deepEqual(args!.split(' '), s.args);
    }
  }
});

test('step config without a base: the fleet keys only, and the real loader takes it', () => {
  const c = soakConfig(null, { token: 'abc123', osgStats: true });
  assert.deepEqual(c.kept, []);
  const cfg = load(c.toml);
  assert.equal(cfg.server.maxPlayers, FLEET.maxPlayers);
  assert.equal(cfg.login.allowHarnessAuth, true);
  assert.equal(cfg.limits.maxConnsPerIp, FLEET.maxConnsPerIp);
  assert.equal(cfg.limits.loginPerMinPerIp, FLEET.loginPerMinPerIp);
  assert.equal(cfg.metrics.enabled, true);
  assert.equal(cfg.metrics.token, 'abc123');
  assert.equal(cfg.simPeer.osgStatsFile, '/data/peer-osgstats.txt');
  assert.throws(() => soakConfig(null, { token: 'a"b' }), /metrics token/);
});

// OT3-656: FAR_ACTOR_TICK=0 is the A side of the capacity A/B (the peer's actor tiering off).
test('step config: --far-actor-tick sets [simPeer] farActorTick, and only when asked', () => {
  assert.equal(load(soakConfig(null, { token: 'abc123' }).toml).simPeer.farActorTick, 4, 'unset: the default stays');
  assert.equal(load(soakConfig(null, { token: 'abc123', farActorTick: 0 }).toml).simPeer.farActorTick, 0);
  assert.equal(load(soakConfig(null, { token: 'abc123', farActorTick: 8, osgStats: true }).toml).simPeer.farActorTick, 8);
  assert.throws(() => soakConfig(null, { token: 'abc123', farActorTick: 1 }), /far-actor-tick/);
});

// OT3-698: FAR_AI=1 is the B side of the far-AI A/B; the config's distance and stride stay.
test('step config: --far-ai sets [simPeer] farAi, and only when asked', () => {
  assert.equal(load(soakConfig(null, { token: 'abc123' }).toml).simPeer.farAi, false, 'unset: off, the default');
  const on = load(soakConfig(null, { token: 'abc123', farAi: true, farActorTick: 4 }).toml).simPeer;
  assert.equal(on.farAi, true);
  assert.equal(on.farActorTick, 4);
  assert.equal(on.farAiDistance, 3500, 'the default distance stays');
  const base = '[simPeer]\nfarAi = true\nfarAiEvery = 3\n';
  const off = load(soakConfig(base, { token: 'abc123', farAi: false }).toml).simPeer;
  assert.equal(off.farAi, false, 'the switch wins over the base');
  assert.equal(off.farAiEvery, 3, 'the base\'s stride stays');
});

test('step config from the playtest example: the decided game values stay, the deployment keys do not', { skip: noExample }, () => {
  const c = soakConfig(readFileSync(EXAMPLE, 'utf8'), { token: 'abc123' });
  srcNoMatch(c.toml, /<[A-Z][A-Z0-9_]*>/, 'no placeholder may reach the step config');
  const cfg = load(c.toml);
  const dflt = load('');
  // Decided for 2026-11-16 (playtest-profile.test.ts asserts the file itself).
  assert.equal(cfg.rules.downed, false);
  assert.equal(cfg.limits.probationHours, 0);
  assert.equal(cfg.limits.positionClaimCheck, 'observe'); // OT3-421
  assert.equal(cfg.limits.cureCheck, 'observe');
  assert.equal(cfg.sharing.killEffectCheck, 'observe');
  assert.ok(c.kept.includes('rules.downed = false'));
  assert.ok(c.kept.includes('limits.probationHours = 0'));
  // The front door of the example is gone: defaults, plus what a fleet needs.
  assert.deepEqual(cfg.limits.trustedProxies, dflt.limits.trustedProxies);
  assert.equal(cfg.engine.pin, dflt.engine.pin);
  assert.equal(cfg.engine.enforce, dflt.engine.enforce);
  assert.equal(cfg.auth.requireSso, dflt.auth.requireSso);
  assert.equal(cfg.auth.google.enabled, dflt.auth.google.enabled);
  assert.deepEqual(cfg.admin.allowFrom, dflt.admin.allowFrom);
  assert.equal(cfg.notifications.webhookUrl, dflt.notifications.webhookUrl);
  assert.deepEqual(cfg.locker.hosts, dflt.locker.hosts);
  assert.equal(cfg.server.maxPlayers, FLEET.maxPlayers);
  assert.equal(cfg.login.allowHarnessAuth, true);
  for (const t of ['auth', 'engine', 'admin', 'locker', 'notifications', 'server', 'login']) assert.ok(c.dropped.includes(t), `${t} left behind`);
});

test('step config from a filled-in config: no secret, host or proxy key is copied', () => {
  const base = [
    '[server]', 'maxPlayers = 30', 'password = "peer-secret"',
    '[limits]', 'trustedProxies = ["10.9.0.0/16"]', 'cdnClientIpHeader = "x-real"', 'cdnRanges = ["10.8.0.0/16"]',
    'maxConnsPerIp = 2', 'loginPerMinPerIp = 1', 'harness = true', 'probationHours = 0',
    '[rules]', 'downed = false', 'pvp = false',
    '[simPeer]', 'binary = "/opt/own/openmw"', 'startCell = "Balmora"',
    '[admin]', 'dashboardToken = "dash-secret"', 'allowFrom = ["192.0.2.1"]',
    '[metrics]', 'enabled = true', 'token = "old-metrics-secret"',
    '[gateway]', 'serverToken = "gw-secret"',
    '[auth.google]', 'enabled = true', 'clientId = "cid"', 'clientSecret = "oauth-secret"',
    '[notifications]', 'webhookUrl = "https://hooks.example.org/secret-path"',
    '[locker]', 'hosts = ["play.example.org"]', 'secretAccessKey = "s3-secret"',
  ].join('\n');
  const c = soakConfig(base, { token: 'run-token' });
  for (const leak of ['secret', 'example.org', '10.9.0.0', '10.8.0.0', 'x-real', '192.0.2.1', '/opt/own', 'cid', 'harness =']) {
    assert.ok(!c.toml.includes(leak), `"${leak}" must not be in the step config:\n${c.toml}`);
    assert.ok(!c.kept.join('\n').includes(leak), `"${leak}" must not be in the kept list`);
  }
  const cfg = load(c.toml);
  assert.equal(cfg.rules.downed, false);
  assert.equal(cfg.limits.probationHours, 0);
  assert.equal(cfg.limits.maxConnsPerIp, FLEET.maxConnsPerIp); // the fleet value, not the base's 2
  assert.equal(cfg.limits.harness, false);
  assert.equal(cfg.simPeer.startCell, 'Balmora');
  assert.equal(cfg.metrics.token, 'run-token');
  assert.deepEqual(c.kept, ['limits.probationHours = 0', 'rules.downed = false', 'rules.pvp = false', 'simPeer.startCell = "Balmora"']);
});

test('step config: a placeholder left in a game table, or a file that is not TOML, is refused', () => {
  assert.throws(() => soakConfig('[rules]\nrespawnCellKey = "<RESPAWN_CELL>"\n', { token: 't' }), /<PLACEHOLDER> in rules\.respawnCellKey/);
  assert.throws(() => soakConfig('[rules\ndowned = ', { token: 't' }), /not valid TOML/);
});

test('thresholds: defaults, overrides, and refusal of unknown names and values out of range', () => {
  assert.deepEqual(parseGates(undefined), GATES);
  assert.deepEqual(parseGates(''), GATES);
  assert.deepEqual(parseGates('simRealMin=0.9, loopP99MaxMs=80'), { ...GATES, simRealMin: 0.9, loopP99MaxMs: 80 });
  assert.deepEqual(GATES, { simRealMin: 0.95, peerFrameP99MaxMs: 100, loopP99MaxMs: 50, bpDropMaxPct: 2 });
  for (const bad of ['simReal=0.9', 'simRealMin', 'simRealMin=abc', 'simRealMin=0', 'simRealMin=-1', 'bpDropMaxPct=101', 'peerFrameP99MaxMs=0', 'constructor=1', 'simRealMin=0.9;loopP99MaxMs=1']) {
    assert.throws(() => parseGates(bad), /threshold/, bad);
  }
  assert.deepEqual(gatesFromJson(JSON.parse(JSON.stringify(GATES))), GATES);
  assert.throws(() => gatesFromJson({ ...GATES, simRealMin: '0.95' }), /simRealMin/);
  assert.throws(() => gatesFromJson({ simRealMin: 0.95 }), /peerFrameP99MaxMs/);
  assert.throws(() => gatesFromJson(null), /not an object/);
  assert.equal(describeGates(GATES),
    'peer sim_real_ratio >= 0.95, peer frame p99 < 100 ms, node event-loop p99 < 50 ms, backpressure move drops < 2 %, cross-character writes = 0');
  const m = profileMeta('default', { gates: 'simRealMin=0.9' });
  assert.deepEqual(m, { profile: 'default', config: 'minimal', base: null, gates: { ...GATES, simRealMin: 0.9 } });
  assert.throws(() => profileMeta('playtest'), /--base/);
  assert.equal(profileMeta('playtest', { base: '/x/config.toml' }).config, 'playtest');
});

// ---------------------------------------------------------------- the verdict with thresholds

const T0 = '2026-11-16T10:00:00.000Z';
const T1 = '2026-11-16T10:05:00.000Z';
const PROM = (frames: number, bp: number): string => [
  `omwmp_move_batch_frames_total ${frames}`, 'omwmp_simpeer_crashed_total 0', 'omwmp_simpeer_spawned_total 1',
  'omwmp_world_simulated 1', 'omwmp_peer_up{region="world"} 1', `omwmp_backpressure_dropped_total{kind="move"} ${bp}`,
].join('\n') + '\n';
const LOG = '{"ts":"2026-11-16T09:59:00.000Z","level":"info","event":"sim.state","from":"starting","to":"up"}';
const ISO = (violations: unknown[]) => ({ isolation: { violations, crossovers: violations.length, persistence: 0, failures: [], metrics: { effectUnexpected: 0, captured: 12 }, actions: { effects: 40 } } });
function step(name: string, kind: 'capacity' | 'isolation', row: Record<string, unknown>, extra: Record<string, unknown>[] = []): StepInput {
  return {
    meta: { step: name, kind, bots: 10, exitCode: 0, startedAt: T0, endedAt: T1 },
    rows: [{ n: 10, alive: 10, peerSimReal: 1, peerFrameP99: 30, loopP99Ms: 10, peerRssMb: 400, ...row }, ...extra],
    log: LOG, before: PROM(0, 0), after: PROM(10000, 50),
  };
}

test('a step is judged against the thresholds the run was started with', () => {
  const slow = step('town10', 'capacity', { peerSimReal: 0.92, peerFrameP99: 121, loopP99Ms: 55 });
  assert.deepEqual(evaluateStep(slow).checks.filter((c) => !c.ok).map((c) => c.gate),
    ['peer sim/real >= 0.95', 'peer frame p99 < 100 ms', 'node event-loop p99 < 50 ms']);
  const loose = parseGates('simRealMin=0.9,peerFrameP99MaxMs=130,loopP99MaxMs=60');
  assert.equal(evaluateStep(slow, loose).pass, true);
  assert.ok(evaluateStep(slow, loose).checks.some((c) => c.gate === 'peer sim/real >= 0.9'));
  // 0.5 % of move frames dropped: under the default 2 %, over a 0.25 % threshold.
  assert.deepEqual(evaluateStep(step('town10', 'capacity', {}), parseGates('bpDropMaxPct=0.25')).checks.filter((c) => !c.ok).map((c) => c.gate),
    ['backpressure move drops < 0.25 %']);
});

test('the report ends with the thresholds, one line per kind, and the verdict', () => {
  const good = [evaluateStep(step('town10', 'capacity', {})), evaluateStep(step('town30', 'capacity', { peerSimReal: 0.97, peerFrameP99: 44 })),
    evaluateStep(step('iso24', 'isolation', {}, [ISO([])]))];
  const text = report(good, { profile: 'playtest', config: 'playtest', gates: GATES }).split('\n');
  assert.deepEqual(text.slice(-4), [
    `THRESHOLDS (profile playtest, playtest config): ${describeGates(GATES)}`,
    'CAPACITY: PASS (2 of 2 steps; worst sim_real_ratio 0.97, frame p99 44 ms, loop p99 10 ms, move drops 0.5 %)',
    'ISOLATION: PASS (1 of 1 steps; cross-character writes 0)',
    'VERDICT: PASS (3 steps)',
  ]);
  const bad = [evaluateStep(step('town10', 'capacity', { peerSimReal: 0.5 })), evaluateStep(step('iso24', 'isolation', {}, [ISO([{ kind: 'crossover' }, { kind: 'crossover' }])]))];
  const lines = report(bad).split('\n').slice(-3);
  assert.equal(lines[0], 'CAPACITY: FAIL (0 of 1 steps; worst sim_real_ratio 0.5, frame p99 30 ms, loop p99 10 ms, move drops 0.5 %)');
  assert.equal(lines[1], 'ISOLATION: FAIL (0 of 1 steps; cross-character writes 2)');
  assert.equal(lines[2], 'VERDICT: FAIL (town10, iso24)');
  // "0" says what it is about: s100 and s200 stand where the quests only add something to a pack.
  const iso = (kinds: Record<string, number>) => { const r = ISO([]); return evaluateStep(step('s100', 'isolation', {}, [{ isolation: { ...r.isolation, actions: { effects: 40, kinds } } }])); };
  const s100 = iso({ disable: 0, kill: 0, lock: 0, unlock: 0, additem: 40 });
  assert.equal(kindLine([s100], 'isolation'), 'ISOLATION: PASS (1 of 1 steps; cross-character writes 0 (looked at: journal, globals, additem; NOT looked at: disable, kill, lock, unlock))');
  assert.match(s100.checks.find((c) => c.gate === 'zero isolation violations')!.value, /NOT looked at: disable, kill, lock, unlock/);
  assert.match(kindLine([s100, iso({ disable: 1, kill: 2, lock: 3, unlock: 4, additem: 0 })], 'isolation')!, /looked at: journal, globals, disable, kill, lock, unlock, additem\)\)$/);
  // No isolation report: the count was not read, and that is not a zero.
  assert.equal(kindLine([evaluateStep(step('iso24', 'isolation', {}))], 'isolation'), 'ISOLATION: FAIL (0 of 1 steps; cross-character writes not read)');
  assert.equal(kindLine(good, 'capacity')!.startsWith('CAPACITY: PASS'), true);
  assert.equal(kindLine([], 'capacity'), null);
});

test('profile.json: absent = defaults; present = its thresholds; unreadable is refused', () => {
  const out = tmpDir('soakprofile-');
  try {
    assert.deepEqual(readRunInfo(out), { profile: 'default', config: 'minimal', gates: GATES });
    writeFileSync(join(out, 'profile.json'), JSON.stringify(profileMeta('playtest', { base: '/x/config.toml', gates: 'simRealMin=0.9' })));
    assert.deepEqual(readRunInfo(out), { profile: 'playtest', config: 'playtest', gates: { ...GATES, simRealMin: 0.9 } });
    writeFileSync(join(out, 'profile.json'), '{"profile":"playtest","config":"playtest","gates":{"simRealMin":0}}');
    assert.throws(() => readRunInfo(out), /profile\.json/);
    writeFileSync(join(out, 'profile.json'), '{"torn');
    assert.throws(() => readRunInfo(out), /profile\.json/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- OT3-699: scale100

test('scale100: hub100, towns100, spread100 at 100 bots, 10 minutes, queueing joins, no isolation step', () => {
  const steps = profileSteps('scale100');
  assert.deepEqual(steps.map((x) => `${x.name}:${x.kind}:${x.bots}`), ['hub100:capacity:100', 'towns100:capacity:100', 'spread100:capacity:100']);
  for (const x of steps) {
    const a = x.args.join(' ');
    srcMatch(a, /--bots 100 --minutes 10/);
    srcMatch(a, /--admit-retry --no-join-probe$/, `${x.name}: a refused entry queues; no 101st joiner`);
  }
  srcMatch(steps[0]!.args.join(' '), /^--onecell --cellkey -3,-2 --layout cluster/);
  assert.equal(steps[1]!.args[1], TOWNS100);
  assert.equal(steps[2]!.args[1], SPREAD100);
  // The towns are 40/35/25; the spread keeps that ratio over 60 and puts 40 on 25 separate areas.
  assert.deepEqual(parseGroups(TOWNS100).map((g) => `${g.name}:${g.count}`), ['seyda:40', 'balmora:35', 'vivecfq:25']);
  const sp = parseGroups(SPREAD100);
  assert.deepEqual(sp.map((g) => `${g.name}:${g.count}`), ['seyda:24', 'balmora:21', 'vivecfq:15', 'spread25:40']);
  assert.equal(sp.filter((g) => g.name !== 'spread25').reduce((a, g) => a + g.count, 0), 60);
  for (const spec of [TOWNS100, SPREAD100]) assert.equal(assignGroups(parseGroups(spec)).length, 100);
  assert.deepEqual(profileSteps('scale100', { minutes: 2 }).map((x) => x.args.includes('2')), [true, true, true]);
  assert.throws(() => profileSteps('scale100', { capacity: false }), /nothing to run/);
  assert.equal(getProfile('scale100').config, 'playtest');
});

test('scale100 config: maxPlayers 100 and the valve at 72 cells / 0.8 win over the base and the fleet; the real loader takes it', () => {
  const base = '[server]\nmaxPlayers = 30\n[simPeer]\nadmitHeldCellsPerPeer = 72\nadmitMinSimReal = 0.9\n[rules]\ndowned = false\n';
  const c = soakConfig(base, { token: 'tok', overrides: getProfile('scale100').overrides });
  const cfg = load(c.toml);
  assert.equal(cfg.server.maxPlayers, 100);
  assert.equal(cfg.simPeer.admitHeldCellsPerPeer, 72);
  assert.equal(cfg.simPeer.admitMinSimReal, 0.8);
  assert.equal(cfg.limits.maxConnsPerIp, FLEET.maxConnsPerIp, 'the fleet keys stay');
  assert.equal(cfg.login.allowHarnessAuth, true);
  // Without the profile's keys the fleet cap applies, as before.
  assert.equal(load(soakConfig(base, { token: 'tok' }).toml).server.maxPlayers, FLEET.maxPlayers);
  for (const name of Object.keys(PROFILES)) if (!['scale100', 'scale200', 'questcrowd', 'xmas'].includes(name)) assert.equal(getProfile(name).overrides, undefined, name);
});

test('scale200: the places of scale100 with twice the players, the same valve and verdict', () => {
  const steps = profileSteps('scale200');
  assert.deepEqual(steps.map((x) => `${x.name}:${x.kind}:${x.bots}`), ['towns200:capacity:200', 'spread200:capacity:200']);
  const before = [TOWNS100, SPREAD100];
  for (const [i, x] of steps.entries()) {
    srcMatch(x.args.join(' '), /--bots 200 --minutes 10 --admit-retry --no-join-probe$/);
    const now = parseGroups(x.args[1]!);
    assert.equal(assignGroups(now).length, 200, `${x.name}: the groups add up`);
    assert.deepEqual(now.map((g) => `${g.name}:${g.count / 2}`), before[i]!.split(','), `${x.name}: scale100's places, doubled`);
  }
  const p = getProfile('scale200');
  assert.equal(p.scale, SCALE_GATES);
  const c = load(soakConfig(null, { token: 'tok', overrides: p.overrides }).toml);
  assert.ok(c.server.maxPlayers >= 200);
  assert.equal(c.simPeer.admitHeldCellsPerPeer, 72);
});

test('questcrowd: 30, 100 and 200 isolation bots over the towns and the quest cells, inside one peer\'s 72 cells', () => {
  const steps = profileSteps('questcrowd');
  assert.deepEqual(steps.map((s) => `${s.name}:${s.kind}:${s.bots}`), ['quest30:isolation:30', 'quest100:isolation:100', 'quest200:isolation:200']);
  for (const s of steps) {
    const at = (flag: string) => s.args[s.args.indexOf(flag) + 1]!;
    const groups = parseGroups(at('--groups'));
    assert.equal(assignGroups(groups).length, s.bots, `${s.name}: the groups add up to the bots`);
    assert.equal(at('--bots'), String(s.bots));
    assert.ok(s.args.includes('--isolation') && !s.args.includes('--admit-retry'), `${s.name}: soak.ts refuses --isolation with --admit-retry`);
    const held = new Set(groups.flatMap((g) => g.keys.slice(0, g.count)).flatMap((k) => {
      const [x, y] = k.split(',').map(Number) as [number, number];
      return [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => `${x + dx},${y + dy}`));
    }));
    assert.ok(held.size < 72, `${s.name}: ${held.size} held cells must stay under the valve`);
  }
  const p = getProfile('questcrowd');
  assert.equal(p.scale, SCALE_GATES);
  const c = load(soakConfig(null, { token: 'tok', overrides: p.overrides }).toml);
  assert.equal(c.server.maxPlayers, 220);
  assert.equal(c.simPeer.admitHeldCellsPerPeer, 72);
});

test('scale100 meta: profile.json carries the 100-player thresholds and readRunInfo returns them', () => {
  const m = profileMeta('scale100', { base: '/x/config.toml' });
  assert.deepEqual(m.scale, { ...SCALE_GATES });
  assert.equal(profileMeta('playtest', { base: '/x' }).scale, undefined);
  const out = tmpDir('soakscale-');
  try {
    writeFileSync(join(out, 'profile.json'), JSON.stringify(m));
    assert.deepEqual(readRunInfo(out).scale, { ...SCALE_GATES });
    writeFileSync(join(out, 'profile.json'), JSON.stringify({ ...m, scale: { ...SCALE_GATES, simRealFloor: 'x' } }));
    assert.throws(() => readRunInfo(out), /scale\.simRealFloor/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- the script's --dry-run

const SCRIPT = join(SERVER, 'bots', 'run-playtest-soak.sh');
const has = (cmd: string): boolean => spawnSync('sh', ['-c', `command -v ${cmd}`], { stdio: 'ignore' }).status === 0;
const noDry = noExample || (!existsSync(join(SERVER, 'node_modules', '.bin', 'tsx')) ? 'no node_modules/.bin/tsx'
  : !has('bash') || !has('free') || !existsSync('/proc/loadavg') ? 'needs bash, free and /proc/loadavg' : false);

test('run-playtest-soak.sh --dry-run --profile playtest prints the plan and touches nothing', { skip: noDry, timeout: 120_000 }, () => {
  const out = join(tmpdir(), `soak-dry-${process.pid}-does-not-exist`);
  const run = (args: string[]) => spawnSync('bash', [SCRIPT, '--dry-run', '--image', 'openmw-mp:none', '--out', out, ...args],
    { encoding: 'utf8', env: { ...process.env, MWDATA_DIR: '', ISO_CELLKEYS: '', OSG_STATS: '0', PHASE_TABLES: '', SOAK_CONTENT: '' } });
  const r = run(['--profile', 'playtest', '--capacity', '--minutes', '1']);
  const text = r.stdout + r.stderr;
  assert.equal(r.status, 0, text);
  assert.equal(existsSync(out), false, 'a dry run writes nothing');
  srcMatch(text, /profile playtest; config: .*deploy\/config\.playtest\.example\.toml/);
  srcMatch(text, /thresholds: peer sim_real_ratio >= 0\.95/);
  assert.deepEqual([...text.matchAll(/=== step \d\/4: (\w+) \(capacity, (\d+) bots\)/g)].map((m) => `${m[1]!}:${m[2]!}`),
    ['town10:10', 'town30:30', 'spread30:30', 'mixed30:30']);
  srcMatch(text, /limits\.probationHours = 0/);
  srcMatch(text, /rules\.downed = false/);
  srcMatch(text, /left behind: .*\[auth\]/);
  srcMatch(text, /bots\/soak\.ts --attach 18737 .* --onecell --cellkey -3\\?,-2 --layout cluster --bots 10 --minutes 1/);
  srcMatch(text, /bots\/soak-verdict\.ts/);
  // OT3-501: the cluster measurement (docs/PEER-CLUSTER-RUNBOOK.md). One step, the cluster table
  // after the playtest keys, the valve kept, and the bots held back until every slot is up.
  const cl = spawnSync('bash', [SCRIPT, '--dry-run', '--image', 'openmw-mp:none', '--out', out, '--profile', 'playtest', '--capacity', '--only', 'spread30', '--cluster', '3'],
    { encoding: 'utf8', env: { ...process.env, MWDATA_DIR: '', ISO_CELLKEYS: '', OSG_STATS: '0', PHASE_TABLES: '', SOAK_CONTENT: '', PIN_CORES: '2,3,4' } });
  const ct = cl.stdout + cl.stderr;
  assert.equal(cl.status, 0, ct);
  assert.deepEqual([...ct.matchAll(/=== step \d\/1: (\w+) \(capacity, (\d+) bots\)/g)].map((m) => `${m[1]!}:${m[2]!}`), ['spread30:30']);
  srcMatch(ct, /\+\s+\[simPeer\.cluster\]\n\+\s+enabled = true\n\+\s+peers = 3\n\+\s+spares = 0/);
  srcMatch(ct, /\+\s+cpuCores = \[2, 3, 4\]/);
  srcMatch(ct, /simPeer\.admitHeldCellsPerPeer = 72/);
  srcMatch(ct, /omwmp_world_simulated 1, omwmp_peer_up 1 on all 3 cluster slots/, 'no bot attaches before every slot is up');
  srcNoMatch(text, /omwmp_peer_up/, 'a one-peer step waits as before');
  assert.equal(run(['--profile', 'playtest', '--cluster', '1']).status, 2, 'a cluster is at least 2 peers');
  // A typo in the profile, or a threshold nobody meant, stops before anything is planned.
  const typo = run(['--profile', 'playtset']);
  assert.equal(typo.status, 2, typo.stdout + typo.stderr);
  srcMatch(typo.stderr, /unknown soak profile "playtset"/);
  const gate = run(['--profile', 'playtest', '--gates', 'simRealMin=95']);
  assert.equal(gate.status, 2, gate.stdout + gate.stderr);
  srcMatch(gate.stderr, /simRealMin=95 is outside/);
});

test('run-playtest-soak.sh --dry-run --profile scale100 --cpus 6.5 --cpuset auto: the budget on the container, the bots off it', { skip: noDry, timeout: 120_000 }, () => {
  const out = join(tmpdir(), `soak-dry100-${process.pid}-does-not-exist`);
  const run = (args: string[]) => spawnSync('bash', [SCRIPT, '--dry-run', '--image', 'openmw-mp:none', '--out', out, ...args],
    { encoding: 'utf8', env: { ...process.env, MWDATA_DIR: '', ISO_CELLKEYS: '', OSG_STATS: '0', PHASE_TABLES: '', SOAK_CONTENT: '', SOAK_MEM: '', MIN_FREE_GB: '' } });
  // The run asks for 6.5; a smaller host (CI) gets a budget it has, the same code path.
  const CPUS = availableParallelism() >= 7 ? '6.5' : '1.5';
  const r = run(['--profile', 'scale100', '--cpus', CPUS]);
  const text = r.stdout + r.stderr;
  assert.equal(r.status, 0, text);
  assert.equal(existsSync(out), false, 'a dry run writes nothing');
  assert.deepEqual([...text.matchAll(/=== step \d\/3: (\w+) \(capacity, (\d+) bots\)/g)].map((m) => `${m[1]!}:${m[2]!}`),
    ['hub100:100', 'towns100:100', 'spread100:100']);
  srcMatch(text, /thresholds: every peer slot: mean sim\/real >= 0\.9/);
  srcMatch(text, /set by profile scale100 .*\[server\] maxPlayers = 100; \[simPeer\] admitHeldCellsPerPeer = 72, admitMinSimReal = 0\.8/);
  srcMatch(text, new RegExp(`docker create .*--memory 18g --memory-swap 18g --cpus ${CPUS.replace('.', '\\.')} -p`));
  srcNoMatch(text, /--cpuset-cpus|taskset/, 'no cpuset asked: a CFS quota only');
  srcMatch(text, /--groups seyda:40\\?,balmora:35\\?,vivecfq:25 --layout cluster --bots 100 --minutes 10 --admit-retry --no-join-probe/);
  srcNoMatch(text, /--queue-ok/, 'a queued bot fails the step unless --expect-queue is asked');
  // OT3-704: --expect-queue hands the queueing steps --queue-ok (the verdict judges the queue).
  const q = run(['--profile', 'scale100', '--cpus', CPUS, '--only', 'spread100', '--expect-queue']);
  assert.equal(q.status, 0, q.stdout + q.stderr);
  srcMatch(q.stdout + q.stderr, /--admit-retry --no-join-probe --queue-ok/);
  // Nonsense budgets stop before anything is planned.
  for (const bad of [['--cpus', '0'], ['--cpus', 'six'], ['--cpuset', 'auto'], ['--cpus', '1', '--cpuset', '2;3']]) {
    const b = run(['--profile', 'scale100', ...bad]);
    assert.equal(b.status, 2, `${bad.join(' ')}: ${b.stdout}${b.stderr}`);
  }
  // With a cpuset the container is pinned and the bots run everywhere else (needs the cores and taskset).
  const need = Math.ceil(Number(CPUS));
  const sys = '/sys/devices/system/cpu';
  const cores = existsSync(sys) ? new Set(readdirSync(sys).filter((d) => /^cpu\d+$/.test(d)).flatMap((d) => {
    const f = join(sys, d, 'topology', 'thread_siblings_list');
    return existsSync(f) ? [readFileSync(f, 'utf8').trim().split(/[,-]/)[0]!] : [];
  })).size : 0;
  if (cores - 2 < need || !has('taskset')) return;
  const pinned = run(['--profile', 'scale100', '--cpus', CPUS, '--cpuset', 'auto', '--only', 'spread100', '--cluster', '4:1']);
  const pt = pinned.stdout + pinned.stderr;
  assert.equal(pinned.status, 0, pt);
  const set = /--cpuset-cpus ([0-9\\,]+) --cpus /.exec(pt)?.[1]?.replace(/\\/g, '');
  assert.ok(set, pt);
  assert.equal(set.split(',').length, need, 'ceil(--cpus) cores');
  const bots = /taskset -c ([0-9\\,]+) npx tsx bots\/soak\.ts/.exec(pt)?.[1]?.replace(/\\/g, '');
  assert.ok(bots, pt);
  for (const c of set.split(',')) assert.ok(!bots.split(',').includes(c), `cpu ${c} is the server's and the bots'`);
  srcMatch(pt, /peers = 4/);
  srcMatch(pt, /=== step 1\/1: spread100/);
});

test('xmas (OT3-2245): the groups add up, the live cap and valve, a quest of every faction', () => {
  const steps = profileSteps('xmas');
  assert.deepEqual(steps.map((s) => [s.name, s.bots]), [['t100', 100], ['t200', 200], ['t256', 256], ['e100', 100], ['e200', 200], ['e256', 256], ['eq256', 256], ['s100', 100], ['s200', 200], ['o200', 200], ['o100', 100]]);
  for (const s of steps) assert.equal(parseGroups(s.args[s.args.indexOf('--groups') + 1]!).reduce((a, g) => a + g.count, 0), s.bots, s.name);
  for (const s of steps.filter((x) => x.kind === 'isolation')) assert.equal(s.args[s.args.indexOf('--iso-journal') + 1]!.split(',').length, 19, s.name);
  assert.ok(steps.find((s) => s.name === 'eq256')!.args.includes('--admit-retry'));
  // Where new players start, and twelve where a quest locks, kills and hides (OT3-2912): more, and the peer's frame is not the crowd's.
  const placesOf = (n: string) => { const a = steps.find((s) => s.name === n)!.args; return parseGroups(a[a.indexOf('--groups') + 1]!).map((g) => g.name); };
  assert.deepEqual([placesOf('s100'), placesOf('s200'), placesOf('o200'), placesOf('o100')], [['seyda', 'balmora', 'storycells'], ['seyda', 'balmora', 'storycells'], ['seyda'], ['seyda']]);
  for (const n of ['s100', 's200']) {
    const args = steps.find((s) => s.name === n)!.args;
    for (const q of ['ms_nuccius', 'da_boethiah', 'co_6', 'bm_skaalattack']) assert.ok(args[args.indexOf('--iso-quests') + 1]!.split(',').includes(q), `${n} plays ${q}`);
  }
  const c = getProfile('xmas').overrides!;
  assert.deepEqual([c['server']!['maxPlayers'], c['simPeer']!['admitHeldCellsPerPeer'], c['simPeer']!['admitMinSimReal']], [256, 72, 0.9]);
});

test('xmas: script classes on whatever the example config says, SCRIPT_CLASSES=0 for the other half of the pair, sim/real 0.95', () => {
  const p = getProfile('xmas');
  assert.equal(p.scale!.simRealAvgMin, 0.95);
  assert.equal(SCALE_GATES.simRealAvgMin, 0.9, 'the other profiles keep their own mark');
  const base = '[sharing]\nscriptClasses = false\nphases = true\n';
  const classes = (o: object) => load(soakConfig(base, { token: 'tok', ...o }).toml).sharing.scriptClasses;
  assert.deepEqual([classes({}), classes({ overrides: p.overrides }), classes({ scriptClasses: false, overrides: p.overrides }), classes({ scriptClasses: true })], [false, true, false, true]);
  const run = readFileSync(join(import.meta.dirname, '../bots/run-playtest-soak.sh'), 'utf8');
  assert.match(run, /CFGARGS\+=\(--script-classes "\$SCRIPT_CLASSES"\)/, 'the runner hands the switch on');
});

test('OT3-2245: the soak gives the world the heap the gateway gives it, which is no flag', () => {
  const at = (f: string) => readFileSync(join(import.meta.dirname, '..', f), 'utf8');
  assert.doesNotMatch(at('src/gateway/worlds.ts'), /max-old-space-size/);
  assert.doesNotMatch(at('bots/run-playtest-soak.sh'), /max-old-space-size/);
});
