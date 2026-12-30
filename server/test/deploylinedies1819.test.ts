// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Findings 1819 and 2035: the laptop's line dies somewhere in the deploy, for good or for a moment. What the script says must be
// true, and from every place there must be one command that goes on and one that goes back.
// OMW_EVERY_CALL=1 cuts at every ssh call, before and after it was carried out (about 60 deploys; run once by hand).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { CONFIG, FakeHost, NEW, OLD, OLDER, both, skipNoDeploy as skip } from './fakehost';

const callsOf = (() => { let c: string[] | undefined; return () => (c ??= new FakeHost().deploy().calls.split('\n').filter((l) => /^ssh \d+:/.test(l))); })();
/** The number of the ssh call that carries this out. */
const callOf = (what: RegExp) => { const l = callsOf().find((c) => what.test(c)); assert.ok(l, `${what} in\n${callsOf().join('\n')}`); return Number(/^ssh (\d+)/.exec(l!)![1]); };
const up = (h: FakeHost) => { const s = h.serves(); return s.engine === s.peer && s.engine !== 'stopped' && h.pin() === s.engine; };

function check(at: string, where: string) {
  for (const way of ['on', 'back'] as const) {
    const h = new FakeHost(); const r = h.deploy([], { FAKE_DIE_AT: at });
    const ctx = `${where}, ${way}: ${JSON.stringify(h.serves())} pin ${h.pin()}\n${r.out.slice(-1800)}`;
    if (r.status === 0) { srcMatch(r.out, /retention step failed/); assert.ok(up(h) && h.serves().peer === NEW, ctx); }   // only the tidying after the gates
    else if (r.status === 1) assert.ok(up(h) && h.serves().peer === OLD, `exit 1 says that the old version runs: ${ctx}`);
    if (r.status === 4) assert.ok(up(h) && h.serves().peer === NEW, `exit 4 says that the new version runs: ${ctx}`);
    assert.ok([0, 1, 3, 4].includes(r.status!), ctx);
    if (r.status! > 1) { srcMatch(r.out, /Go on:/); srcMatch(r.out, new RegExp(`Go back: .*--rollback (${OLD}|<)`)); }
    const next = way === 'on' ? h.deploy() : h.deploy(['--rollback', OLD]);
    assert.equal(next.status, 0, `${where}, ${way}:\n${next.out.slice(-1800)}`);
    const want = way === 'on' ? NEW : OLD;
    assert.deepEqual(h.serves(), both(want), `${where}, ${way}`); assert.equal(h.pin(), want, `${where}, ${way}: the pin`); assert.deepEqual(h.tagged('prod'), both(want), `${where}, ${way}`);
    if (way === 'on') assert.deepEqual(h.tagged('prev'), both(OLD), `${where}: still a way back`);
    else assert.equal(h.config(), CONFIG, `${where}: the config is as it was`);
  }
}
const steps: [string, RegExp][] = [['the stop', / stop -t 60/], ['the backup', /backup-sqlite/], ['the pin', /-s -- set /], ['the start of the game', /opentes3-mp && .* up -d/], ['the start of the front page', /opentes3 && .* up -d/]];
for (const [name, re] of steps) test(`finding 1819: the line dies for good at ${name}`, skip, () => {
  check(`${callOf(re)}:before`, `${name}, not carried out`);
  check(`${callOf(re)}:after`, `${name}, carried out`);
});
test('finding 1819: the line dies at every single call', process.env.OMW_EVERY_CALL ? skip : { skip: 'by hand: OMW_EVERY_CALL=1' }, () => {
  const [a, b] = (process.env.OMW_EVERY_CALL!.includes('-') ? process.env.OMW_EVERY_CALL! : '1-99').split('-').map(Number);
  for (let n = a!; n <= Math.min(b!, callsOf().length); n++) for (const how of ['before', 'after']) check(`${n}:${how}`, `call ${n} ${how}: ${callsOf()[n - 1]!.slice(0, 90)}`);
});

test('finding 1819: a line that is back after a moment: the old version runs again by itself, with its pin', skip, () => {
  for (const [name, re] of steps.slice(0, 3)) for (const how of ['before', 'after']) {
    const h = new FakeHost(); const r = h.deploy([], { FAKE_DIE_AT: `${callOf(re)}:${how}:2`, LINE_WAIT: '20' });
    assert.equal(r.status, 1, `${name}: ${r.out.slice(-1500)}`); assert.deepEqual(h.serves(), both(OLD), name); assert.equal(h.pin(), OLD, name);
    srcMatch(r.out, /the version from before runs again and answers/);
  }
});

test('finding 1819: a container that will not stop: the old version runs on, and the script says so', skip, () => {
  const h = new FakeHost(); const r = h.deploy([], { FAKE_FAIL: 'stop-peer' });
  assert.equal(r.status, 1, r.out); assert.deepEqual(h.serves(), both(OLD)); srcMatch(r.out, /could not stop the game container/);
});

test('finding 1819: the gates cannot be asked because our own line is gone: a healthy new version is not rolled back', skip, () => {
  const h = new FakeHost(); h.gate = 1;
  const r = h.deploy([], { FAKE_DIE_AT: `${callsOf().length}:before` });   // the last call is the tidying after the gates
  assert.equal(r.status, 4, r.out); assert.deepEqual(h.serves(), both(NEW)); srcMatch(r.out, /host-gate\.sh play\.example\.org/); srcNoMatch(r.out, /ROLLBACK to/);
});

test('OT3-3654: a new build whose simulator does not start is not healthy, whatever /healthz says: back to the old one; a failed start is not waited for', skip, () => {
  for (const [env, says] of [[{}, /peer=healthy simulator:starting engine=ok/], [{ FAKE_SIM_LOST: '1', HEALTH_TIMEOUT: '600' }, /simulator:starting event:simpeer\.spawn_failed[\s\S]*not waiting any longer/]] as const) {
    const h = new FakeHost(); const r = h.deploy([], { FAKE_NO_SIM: `sha256:${NEW}f0`, ...env });
    assert.equal(r.status, 1, r.out.slice(-1500)); assert.deepEqual(h.serves(), both(OLD)); assert.equal(h.pin(), OLD);
    srcMatch(r.out, says); srcMatch(r.out, /the new containers did not become healthy/); srcMatch(r.out, /run the old build and answer, and its simulator runs/);
  }
});
test('OT3-3654: the way back is not done before the old build has its simulator', skip, () => {
  const h = new FakeHost(); assert.equal(h.deploy().status, 0);
  const r = h.deploy(['--rollback', OLD], { FAKE_NO_SIM: `sha256:${OLD}f0` });
  assert.equal(r.status, 3, r.out); srcMatch(r.out, /simulator starting\)/);
});

test('finding 1819: a second deploy while one runs is refused', skip, async () => {
  const h = new FakeHost(); const { spawn } = await import('node:child_process'); const { join } = await import('node:path');
  const holder = spawn('flock', [join(h.dir, '.opentes3-deploy-vps.lock'), 'sleep', '30'], { detached: true });
  await new Promise((r) => setTimeout(r, 500));
  try { const r = h.deploy(); assert.equal(r.status, 1, r.out); srcMatch(r.out, /running on this machine already/); assert.deepEqual(h.serves(), both(OLD)); }
  finally { process.kill(-holder.pid!); }
});

test('finding 2035: --rollback after a good release, twice, and what it refuses', skip, () => {
  const h = new FakeHost(); assert.equal(h.deploy().status, 0);
  const no = h.deploy(['--rollback', OLDER]); assert.equal(no.status, 1, no.out); assert.deepEqual(h.serves(), both(NEW), 'not to a build nobody named'); srcNoMatch(no.calls, / stop /);
  const r = h.deploy(['--rollback', OLD]); assert.equal(r.status, 0, r.out);
  assert.deepEqual(h.serves(), both(OLD)); assert.equal(h.config(), CONFIG);
  srcMatch(r.calls, /stop -t 60[\s\S]*after-rollback\.mjs --copy[\s\S]*tag opentes3:prev opentes3:prod[\s\S]*up -d/);
  const again = h.deploy(['--rollback', OLD]); assert.equal(again.status, 0, again.out); srcNoMatch(again.calls, / stop /, 'the second time nothing is stopped');
});

test('finding 2035: --rollback before the release has begun goes nowhere: :prev is still one version further back', skip, () => {
  const h = new FakeHost(); const r = h.deploy(['--rollback', OLD]);
  assert.equal(r.status, 0, r.out); assert.deepEqual(h.serves(), both(OLD)); srcNoMatch(r.calls, / stop /); assert.deepEqual(h.tagged('prod'), both(OLD));
});

test('finding 2035: the old version does not come up: exit 3', skip, () => {
  const h = new FakeHost(); assert.equal(h.deploy().status, 0);
  const r = h.deploy(['--rollback', OLD], { FAKE_UNHEALTHY: `sha256:${OLD}f0` }); assert.equal(r.status, 3, r.out); srcMatch(r.out, /THE SITE IS DOWN/);
});

test('finding 2035: the line goes in the middle of the way back: the server finishes it alone', skip, () => {
  const h = new FakeHost(); assert.equal(h.deploy().status, 0);
  const r = h.deploy(['--rollback', OLD], { FAKE_DEAF: '1' });
  assert.equal(r.status, 3, r.out); srcMatch(r.out, /finishes by itself/); assert.deepEqual(h.serves(), both(OLD)); assert.equal(h.config(), CONFIG);
  assert.equal(r.calls.match(/ stop -t 60/g)?.length, 2, 'asked twice, stopped once');
});

test('finding 2128: after the stop the script says whether the game ended cleanly or was killed, and goes on in any case', skip, () => {
  const cases: [string, Record<string, string>, RegExp][] = [
    ['clean', {}, /the game stopped cleanly/],
    ['killed after the grace', { FAKE_ENDED: '137 false' }, /WARN: the game was KILLED.*137 false 0\)[\s\S]*\/quest set <player> BM_Ceremony2 50/],
    ['out of memory', { FAKE_ENDED: '137 true' }, /WARN: the game was KILLED.*137 true 0\)/],
    ['the world killed by its gateway, which ends with 0', { FAKE_WORLD_KILLED: '1' }, /WARN: the game was KILLED.*0 false 1\)/],
    ['the log does not say (OT3-3656)', { FAKE_FAIL: 'logs' }, /WARN: nobody could say whether the game stopped cleanly \(0 false no-last-word\)/],
    ['docker does not say', { FAKE_ENDED: 'what?' }, /WARN: nobody could say whether the game stopped cleanly/],
  ];
  for (const [name, env, says] of cases) {
    const h = new FakeHost(); const r = h.deploy([], env);
    assert.equal(r.status, 0, `${name}: ${r.out.slice(-1500)}`);
    assert.deepEqual(h.serves(), both(NEW), name);
    srcMatch(r.out, says);
    if (name !== 'clean') srcNoMatch(r.out, /stopped cleanly$/m);
    srcMatch(r.calls, /stop -t 60[\s\S]*State\.ExitCode[\s\S]*backup-sqlite/);   // while the container is still there
  }
});
