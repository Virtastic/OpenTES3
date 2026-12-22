// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2127: deploy/ops/scan-before-push.py reads what a push to the public repository would publish. Every bait here is
// put together at run time, so that this file holds none itself.
import { tmpDir } from './tmpdirs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCAN = resolve(import.meta.dirname, '..', '..', 'deploy', 'ops', 'scan-before-push.py');
const has = (c: string) => spawnSync(c, ['--version']).status === 0;
const skip = !existsSync(SCAN) ? 'no deploy/ here' : !has('git') || !has('python3') ? 'needs git and python3' : false;

const TOKEN = 'gh' + 'p_' + 'a1B2'.repeat(10);
const ADDRESS = [81, 2, 69, 142].join('.');
const SECRET = 'live-' + 'gateway-word';
const NAME = 'Zorbulas' + 'Quennik';

function repo() {
  const dir = tmpDir('scanpush-');
  const git = (...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { encoding: 'utf8' });
  const commit = (msg: string, files: Record<string, string>) => {
    for (const [f, body] of Object.entries(files)) writeFileSync(join(dir, f), body);
    git('add', '-A'); git('commit', '-qm', msg);
  };
  git('init', '-q');
  commit('base', { 'a.txt': 'start\n' });
  git('tag', 'base');
  const scan = (...a: string[]) => {
    const r = spawnSync('python3', ['-I', SCAN, 'base..HEAD', '--repo', dir, ...a], { encoding: 'utf8', env: { ...process.env, PATH: `${join(dir, '.git', 'bin')}:${process.env.PATH}` } });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  return { dir, git, commit, scan };
}

test('a clean range may go', { skip }, () => {
  const r = repo();
  r.commit('a normal change', { 'a.txt': 'start\nlocal 127.0.0.1 and 10.0.0.4\n' });
  const s = r.scan();
  assert.equal(s.code, 0, s.out);
  assert.match(s.out, /nothing that forbids a push/);
});

test('a token stops the push, also when a later commit took it out, and is never printed', { skip }, () => {
  const r = repo();
  r.commit('oops', { 'a.txt': `start\nkey ${TOKEN}\n` });
  r.commit('out again', { 'a.txt': 'start\n' });
  const s = r.scan();
  assert.equal(s.code, 1, s.out);
  assert.match(s.out, /STOP {2}GitHub token: 1\n\s+\w+ a\.txt:2/);
  assert.ok(!s.out.includes(TOKEN), 'the output holds the token');
});

test('commit messages, game files and addresses are read too', { skip }, () => {
  const r = repo();
  r.commit(`tried it with ${TOKEN}`, { 'Morrowind.esm': 'x', 'note.md': `seen from ${ADDRESS}\n` });
  const s = r.scan();
  assert.equal(s.code, 1, s.out);
  assert.match(s.out, /GitHub token: 1\n\s+\w+ \(commit message\)/);
  assert.match(s.out, /STOP {2}game file, database or key file: 1/);
  assert.match(s.out, /LOOK {2}public address.*: 1\n\s+\w+ note\.md:1/);
  assert.ok(!s.out.includes(ADDRESS));
});

test('--live finds the words of the running server and prints none of them', { skip }, () => {
  const r = repo();
  const bin = join(r.dir, '.git', 'bin'), data = join(r.dir, '.git', 'data');
  mkdirSync(bin); mkdirSync(data);
  // ssh -o BatchMode=yes ALIAS CMD, and sudo -n CMD..., both run here.
  writeFileSync(join(bin, 'ssh'), '#!/bin/sh\nshift 3\nexec sh -c "$1"\n'); writeFileSync(join(bin, 'sudo'), '#!/bin/sh\nshift\nexec "$@"\n');
  chmodSync(join(bin, 'ssh'), 0o755); chmodSync(join(bin, 'sudo'), 0o755);
  writeFileSync(join(data, 'config.toml'), `[server]\npassword = "${SECRET}"\n`);
  const db = new DatabaseSync(join(data, 'players.db'));
  db.exec('create table logins (character text, ip text)');
  db.prepare('insert into logins values (?, ?)').run(NAME, ADDRESS);
  db.close();
  r.commit('a note', { 'note.md': `${NAME} fell through the floor\n`, 'x.toml': `word ${SECRET}\n`, 'y.md': `from ${ADDRESS}\n` });
  const s = r.scan('--live', 'box', '--data', data);
  assert.equal(s.code, 1, s.out);
  assert.match(s.out, /STOP {2}live value of password: 1\n\s+\w+ x\.toml:1/);
  assert.match(s.out, /STOP {2}name of a player: 1\n\s+\w+ note\.md:1/);
  assert.match(s.out, /STOP {2}address of a player: 1\n\s+\w+ y\.md:1/);
  for (const w of [SECRET, NAME, ADDRESS]) assert.ok(!s.out.includes(w), 'a private word was printed');
});

test('--live says so when the server could not be read, instead of passing', { skip }, () => {
  const r = repo();
  const bin = join(r.dir, '.git', 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'ssh'), '#!/bin/sh\nexit 255\n'); chmodSync(join(bin, 'ssh'), 0o755);
  r.commit('a normal change', { 'a.txt': 'start\nmore\n' });
  const s = r.scan('--live', 'box');
  assert.equal(s.code, 1, s.out);
  assert.match(s.out, /comparison was NOT made/);
});
