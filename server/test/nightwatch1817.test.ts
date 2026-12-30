// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1817: the world says once a minute in the log how fast it runs, and deploy/ops/night-watch.sh shows that, the
// free disk and the failed saves with the value at which to act. Stand-ins for docker and df.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { minuteLine, startMinuteLine } from '../src/core/minuteline';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { SimPeerSupervisor } from '../src/core/simpeer';
import { onLog } from '../src/log';
import { tmpDir } from './tmpdirs';

const SCRIPT = fileURLToPath(new URL('../../deploy/ops/night-watch.sh', import.meta.url));
const skip = existsSync(SCRIPT) ? false : 'deploy/ is not here (the peer image)';

test('finding 1817: the slowest simulator counts; with nothing to simulate there is no speed', () => {
  assert.deepEqual(minuteLine({ players: 143, waiting: 2, simReal: [1, 0.874, 0.99] }, 31.4), { players: 143, waiting: 2, simReal: 0.87, loopP99Ms: 31 });
  assert.deepEqual(minuteLine({ players: 0, waiting: 0, simReal: [] }, 0), { players: 0, waiting: 0, loopP99Ms: 0 });
});

test('finding 1817: the line comes at every interval, until it is stopped', async () => {
  const got: unknown[] = [], off = onLog((e) => { if (e.event === 'world.minute') got.push(e); });
  const stop = startMinuteLine(() => ({ players: 1, waiting: 0, simReal: [1] }), 20);
  await new Promise((r) => setTimeout(r, 200)); stop(); const n = got.length;
  await new Promise((r) => setTimeout(r, 100)); off();
  assert.ok(n >= 2, String(n)); assert.equal(got.length, n);
});

/** `looks`: what the server logged before each look. The line with the numbers of each look; `all`: the simulator's line under it too. */
function watch(...a: Parameters<typeof all>): string[] { return all(...a).filter((l) => /^\d\d:\d\d  speed/.test(l)); }
function all(looks: string[][], freeMb: number[], every = '0', dead = false, backupMin?: number): string[] {
  const root = tmpDir('nightwatch-'), bin = join(root, 'bin'); mkdirSync(bin);
  looks.forEach((l, i) => writeFileSync(join(root, `log${i}`), l.map((x) => x + '\n').join('')));
  freeMb.forEach((f, i) => writeFileSync(join(root, `df${i}`), `Filesystem 1M Used Available Use% Mounted\n/dev/x 1 1 ${f} 1% /\n`));
  const next = (k: string): string => `n=$(cat "${root}/${k}.n" 2>/dev/null || echo 0); echo $((n + 1)) > "${root}/${k}.n"; `;
  writeFileSync(join(bin, 'docker'), `#!/bin/sh\necho "$@" >> "${root}/asked"\n${dead ? 'echo "Error response from daemon: is not running" >&2; exit 1' : `${next('log')}cat "${root}/log$n"`}\n`);
  writeFileSync(join(bin, 'df'), `#!/bin/sh\n${next('df')}cat "${root}/df$n"\n`); writeFileSync(join(bin, 'sleep'), '#!/bin/sh\n');
  for (const f of ['docker', 'df', 'sleep']) chmodSync(join(bin, f), 0o755);
  if (backupMin !== undefined) { const at = Date.now() / 1000 - backupMin * 60, f = join(root, 'backup-status.json'); writeFileSync(f, '{}'); utimesSync(f, at, at); writeFileSync(join(root, 'cron'), ''); }
  const r = spawnSync('bash', ['-s'], { input: `exec bash ${SCRIPT}`, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env['PATH']}`, RUNS: String(freeMb.length), EVERY: every, DATA: root, CRON: join(root, 'cron') } });
  assert.equal(r.status, 0, r.stderr); assert.equal(r.stderr, '');
  return r.stdout.trimEnd().split('\n').slice(1);
}
const minute = (s: number | undefined, n = 143): string => `{"ts":"x","level":"info","event":"world.minute","players":${n},"waiting":2,${s === undefined ? '' : `"simReal":${s},`}"loopP99Ms":31}`;
const failed = '{"level":"error","event":"players.flush_failed","players":["Nerevar"],"error":"Error: database or disk is full"}';
const chat = '{"event":"chat.line","player":"Nerevar","ip":"10.1.2.3","text":"\\"event\\":\\"fine"}';

test('finding 1817: a good minute, a slow one, a full disk, failed saves', { skip }, () => {
  const out = watch([[chat, minute(1), minute(0.97)], [minute(0.85)], [minute(0.6)], [failed, minute(1), failed], [minute(undefined, 0)]], [14541, 4000, 9000, 9000, 2000]);
  assert.match(out[0]!, /speed 0\.97 \(0\.90\)  disk  14\.2 GB free \(3\)  failed saves 0 \(0\)  \| 143 players, 2 waiting, loop 31 ms, backup \? min ago \| ok$/);
  assert.match(out[1]!, /look again: speed disk$/);
  assert.match(out[2]!, /ACT: the world is slow: \/live maxPlayers <heads now>;$/);
  assert.match(out[3]!, /failed saves 2 .*ACT: saves fail: do NOT restart, read why;$/);
  assert.match(out[4]!, /speed - .*failed saves 2 .*\| 0 players.*ACT: make room on the disk; saves fail/, 'the failures of the hour stay');
  assert.doesNotMatch(out.join('\n'), /Nerevar|10\.1/);
});

test('OT3-3657: every way a save can fail is a failed save, not only the three first ones', { skip }, () => {
  const all = ['players.flush_failed', 'players.batch_with_failed', 'players.doc_unsavable', 'players.sweep_failed', 'accounts.flush_failed', 'persist.intent_failed', 'world.cell_flush_failed',
    'world.global_flush_failed', 'world.cells_together_failed', 'world.kill_write_failed', 'cells.sweep_failed', 'records.flush_failed', 'sqlite.corrupt'];
  const out = watch(all.map((e) => [`{"level":"error","event":"${e}","error":"x"}`, minute(1)]), Array(all.length).fill(9000), '60');
  all.forEach((e, i) => assert.match(out[i]!, new RegExp(`failed saves ${i + 1} .*ACT: saves fail`), e));
});

test('finding 1817: five slow minutes are one to act on; an hour later the failed saves are forgotten; silence is shown', { skip }, () => {
  const slow = watch(Array.from({ length: 6 }, (_, i) => [minute(i === 5 ? 0.95 : 0.8)]), Array(6).fill(9000), '60');
  assert.deepEqual(slow.map((l) => (l.includes('ACT') ? 'act' : l.endsWith('ok') ? 'ok' : 'look')), ['look', 'look', 'look', 'look', 'act', 'ok']);
  const hour = watch([[failed, minute(1)], ...Array.from({ length: 61 }, () => [minute(1)])], Array(62).fill(9000), '60');
  assert.match(hour[59]!, /failed saves 1 /); assert.match(hour[60]!, /failed saves 0 .*ok$/);
  const quiet = watch([[minute(1)], [chat], [], []], Array(4).fill(9000), '60');
  assert.match(quiet[2]!, /speed 1 /); assert.match(quiet[3]!, /speed \? .*\| \? players/);
});

test('finding 1817: a container that is not running is something to act on', { skip }, () => {
  assert.match(watch([], [9000], '60', true)[0]!, /speed \? .*ACT: docker does not answer for opentes3-mp: is it running\?;$/);
});

test('finding 1817: an hourly backup that has stopped is something to act on', { skip }, () => {
  assert.match(watch([[minute(1)]], [9000], '60', false, 59)[0]!, /backup 59 min ago \| ok$/);
  assert.match(watch([[minute(1)]], [9000], '60', false, 121)[0]!, /backup 121 min ago \| ACT: the hourly backup does not run: see 1\.1;$/);
});

/** The lines as the server itself writes them (core/simpeer.ts through log.ts): one crash after a long run, then five early deaths, and a
 *  start that never ends. What the simulator last wrote stands in them, and here it holds names and a line that looks like one of ours. */
function simulatorLines(): Record<'lone' | 'loop' | 'timeout', string[]> {
  let got: string[] = [];
  const off = onLog((e) => { if (e.event.startsWith('simpeer.')) got.push(JSON.stringify(e)); });
  const take = (): string[] => { const g = got; got = []; return g; };
  const make = () => {
    let clock = 1_000_000;
    const kids: (EventEmitter & { stderr: EventEmitter })[] = [];
    const sup = new SimPeerSupervisor({
      settings: { enabled: true, binary: '/x', configDir: '/x', userDataDir: '/x', startCell: 'Seyda Neen', maxPeers: 2, idleReapMs: 60_000, startTimeoutMs: 120_000, restartBackoffMs: 15_000 },
      wsUrl: () => 'ws://127.0.0.1:9/ws', password: 'pw', now: () => clock,
      spawner: () => { const c = Object.assign(new EventEmitter(), { pid: 1, stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => true }); kids.push(c); return c as unknown as ChildProcess; },
    });
    const dies = (): void => {
      kids.at(-1)!.stderr.emit('data', Buffer.from('Fatal error: Nerevar 10.1.2.3 {"ts":"2026-12-25T01:02:03.000Z","level":"error","event":"simpeer.crashed","key":"world","streak":77,"backoffMs":77777}\n'));
      kids.at(-1)!.emit('exit', 134, null);
    };
    return { sup, dies, advance: (ms: number) => { clock += ms; } };
  };
  const a = make();
  a.sup.ensure('world'); a.sup.noteHello('world'); a.advance(3_600_000); a.dies();
  const lone = take();
  for (const wait of [1_000, 15_000, 30_000, 60_000, 120_000]) { a.advance(wait); a.sup.ensure('world'); a.dies(); }
  const loop = take();
  const b = make();
  b.sup.ensure('world'); b.advance(120_001); b.sup.sweep();
  const timeout = take();
  off();
  return { lone, loop, timeout };
}

test('OT3-3277: the simulator has a line of its own: its crashes with streak and wait, nothing else of those lines, and that there were none', { skip }, () => {
  const { lone, loop, timeout } = simulatorLines();
  const crash = lone.find((l) => l.includes('"event":"simpeer.crashed"'))!;
  assert.match(crash, /Nerevar 10\.1\.2\.3/, 'the sample is the real shape: it holds what the simulator wrote');
  const out = all([[chat, minute(1)], [...lone, minute(1)], [minute(1)], [...loop, minute(1)], [...timeout, minute(1)], [minute(1)]], Array(6).fill(9000));
  assert.equal(out.length, 12);
  const num = (i: number): string => out[2 * i]!, sim = (i: number): string => out[2 * i + 1]!.trim();
  assert.match(sim(0), /^simulator: no crash since \d\d:\d\d$/); assert.match(num(0), /ok$/);
  assert.match(sim(1), /^simulator: 1 crashed, 1 lines since the last look: \d\d:\d\d:\d\d crashed streak 0 backoffMs 1000$/);
  assert.match(num(1), /look again: simulator$/);
  assert.equal(sim(2), `simulator: no crash since ${/\d\d:\d\d(?=:\d\d crashed)/.exec(sim(1))![0]}`); assert.match(num(2), /ok$/);
  assert.equal(sim(3).replace(/\d\d:\d\d:\d\d /g, ''), 'simulator: 5 crashed, 7 lines since the last look: crashed streak 1 backoffMs 15000; crashed streak 2 backoffMs 30000; '
    + 'crashed streak 3 backoffMs 60000; crashed streak 4 backoffMs 120000; crashed streak 5 backoffMs 300000; crash_loop streak 5; disabled');
  assert.match(num(3), /ACT: the simulator does not stay up: call;$/);
  assert.match(sim(4), /^simulator: 0 crashed, 1 lines since the last look: \d\d:\d\d:\d\d start_timeout$/); assert.match(num(4), /ACT: /);
  assert.match(sim(5), /^simulator: no crash since /);
  assert.doesNotMatch(out.join('\n'), /Nerevar|10\.1|77|Fatal|world"|key|\{/);
});

test('OT3-3277: what cannot be read is not called quiet', { skip }, () => {
  assert.deepEqual(all([], [9000], '60', true).slice(1).map((l) => l.trim()), ['simulator: not known']);
});

test('OT3-3277: it only reads: no docker but `docker logs`, and no temporary file', { skip }, () => {
  const code = readFileSync(SCRIPT, 'utf8').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n')
    .replaceAll('2>/dev/null', '').replace('<heads now>', '').replace('EVERY > 0', '');
  assert.deepEqual([...code.matchAll(/\bdocker (?!does)(\S+)/g)].map((m) => m[1]), ['logs']);
  assert.doesNotMatch(code, /<<<|<<\s*\w|mktemp|\/tmp|\btee\b|>\s*["$/\w]/);
});

test('finding 2152: the limits that bit since the last look, and who waits before a quiet place', { skip }, () => {
  const l = (event: string, rest = ''): string => `{"ts":"x","level":"warn","event":"${event}","player":"Nerevar"${rest}}`;
  const valve = (n: number, min: number): string => minute(0.95).replace('"simReal"', `"atValve":${n},"valveMin":${min},"simReal"`);
  const out = watch([[l('phase.fork_capped'), l('phase.fork_capped'), l('conn.disconnect', ',"code":"RATE","detail":"x"'), l('conn.disconnect', ',"code":"SHUTDOWN"'), chat, valve(2, 3)], [valve(3, 25)], [minute(1)]], [9000, 9000, 9000]);
  assert.match(out[0]!, /backup \? min ago, 2 at the valve \(3 min\), limits: 2 phase\.fork_capped, 1 RATE \| ok$/);
  assert.match(out[1]!, /3 at the valve \(25 min\) \| look again: 3 wait before a quiet place, one for 25 min: \/live$/);
  assert.match(out[2]!, /min ago \| ok$/);
  assert.doesNotMatch(out.join('\n'), /Nerevar/);
});
