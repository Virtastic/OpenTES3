// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-700: the invite code (reversing OT3-40). The server generates it, keeps it in the
// dashboard's config layer, budgets guesses, and never logs it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DASHBOARD_FILE, loadConfig } from '../src/config';
import { onLog } from '../src/log';
import { checkInvite, ensureInviteCode, generateInviteCode, inviteRequired, inviteWaitSec, resetInviteBudgets, writeInviteCode } from '../src/auth/invite';
import { AccountStore } from '../src/core/accounts';
import { tmpDataDir } from './helpers';

test('a generated code is XXXX-XXXX-XXXX from an alphabet with no 0/O/1/I/L, and differs each time', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 50; i++) {
    const c = generateInviteCode();
    srcMatch(c, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    seen.add(c);
  }
  assert.equal(seen.size, 50);
});

test('a typed code ignores case, spaces, dashes and 0/O 1/l/I, and nothing else', () => {
  resetInviteBudgets();
  assert.equal(checkInvite('Ab0lI1xYz', ' aBOL1i XyZ ', ['k:typed']), 'ok');
  assert.equal(checkInvite('ABCD-EFGH-JKMN', 'abcdefghjkmn', ['k:typed2']), 'ok');
  assert.equal(checkInvite('Ab0lI1xYz', 'Ab0lI1xYq', ['k:typed3']), 'wrong');
});

test('no code is not a guess; an empty server code matches nothing (fails closed)', () => {
  resetInviteBudgets();
  for (let i = 0; i < 50; i++) assert.equal(checkInvite('right', undefined, ['k:none']), 'wrong');
  assert.equal(checkInvite('right', 'right', ['k:none']), 'ok', 'fifty code-less sign-ins spent nothing');
  assert.equal(checkInvite('', 'anything', ['k:empty']), 'wrong');
});

test('guesses run out per caller, then even the right code is refused', () => {
  resetInviteBudgets();
  for (let i = 0; i < 20; i++) assert.equal(checkInvite('right', `wrong-${i}`, ['ip:1.2.3.4']), 'wrong');
  assert.equal(checkInvite('right', 'right', ['ip:1.2.3.4']), 'locked');
  assert.equal(checkInvite('right', 'right', ['ip:5.6.7.8']), 'ok', 'another address has its own budget');
});

test('the server-wide budget caps guesses across addresses', () => {
  resetInviteBudgets();
  for (let i = 0; i < 600; i++) checkInvite('right', 'wrong', [`ip:10.0.${i >> 8}.${i & 255}`]);
  assert.equal(checkInvite('right', 'right', ['ip:10.9.1.1']), 'locked');
  resetInviteBudgets();
});

test('config: requireInvite, inviteCode, inviteHelpUrl, serveToInvited and serveToAll default off/empty', () => {
  const cfg = loadConfig(tmpDataDir());
  assert.equal(cfg.login.requireInvite, false);
  assert.equal(cfg.login.inviteCode, '');
  assert.equal(cfg.login.inviteHelpUrl, '');
  assert.equal(cfg.content.serveToInvited, false);
  assert.equal(cfg.content.serveToAll, false, 'OT3-1011: handing out the game is the operator\'s switch');
  assert.equal(inviteRequired(cfg), false);
});

test('boot: requireInvite with no code generates one into the dashboard layer, logging only that it did', () => {
  const dir = tmpDataDir();
  writeFileSync(join(dir, 'config.toml'), '[login]\nrequireInvite = true\n', 'utf8');
  const cfg = loadConfig(dir);
  assert.equal(cfg.login.inviteCode, '');
  const lines: string[] = [];
  const off = onLog((e) => lines.push(JSON.stringify(e)));
  try { ensureInviteCode(dir, cfg); } finally { off(); }
  const code = cfg.login.inviteCode;
  srcMatch(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.ok(lines.some((l) => l.includes('auth.invite_code_generated')));
  assert.ok(!lines.some((l) => l.includes(code)), 'the code itself is never logged');
  assert.ok(existsSync(join(dir, DASHBOARD_FILE)));
  // The next boot reads it back, and does not make another.
  const again = loadConfig(dir);
  assert.equal(again.login.inviteCode, code);
  ensureInviteCode(dir, again);
  assert.equal(again.login.inviteCode, code);
  assert.equal(inviteRequired(again), true);
});

test('boot: no code is generated while requireInvite is off', () => {
  const dir = tmpDataDir();
  const cfg = loadConfig(dir);
  ensureInviteCode(dir, cfg);
  assert.equal(cfg.login.inviteCode, '');
  assert.equal(existsSync(join(dir, DASHBOARD_FILE)), false);
});

test('rotation writes a new code and keeps the rest of the dashboard layer', () => {
  const dir = tmpDataDir();
  writeFileSync(join(dir, DASHBOARD_FILE), '[login]\nrequireInvite = true\ninviteCode = "AAAA-BBBB-CCCC"\n[server]\nname = "Kept"\n', 'utf8');
  const cfg = loadConfig(dir);
  const code = writeInviteCode(dir, cfg);
  assert.ok(code && code !== 'AAAA-BBBB-CCCC');
  const back = loadConfig(dir);
  assert.equal(back.login.inviteCode, code);
  assert.equal(back.server.name, 'Kept');
  srcMatch(readFileSync(join(dir, DASHBOARD_FILE), 'utf8'), /requireInvite = true/);
});

test('accounts: invitedAt is absent by default and setInvited writes it through (no migration needed)', async () => {
  const dir = tmpDataDir();
  const accounts = new AccountStore(dir);
  try {
    await accounts.createSso('Fresh');
    assert.equal((await accounts.get('fresh'))?.invitedAt, undefined, 'an existing account is not invited');
    assert.equal(await accounts.setInvited('fresh', true), true);
    const at = (await accounts.get('fresh'))?.invitedAt;
    assert.ok(at);
    // Another process (a fresh store on the same file) sees it.
    const other = new AccountStore(dir);
    assert.equal((await other.get('fresh'))?.invitedAt, at);
    await other.close();
    assert.equal(await accounts.setInvited('fresh', false), true);
    assert.equal((await accounts.get('fresh'))?.invitedAt, undefined);
    assert.equal(await accounts.setInvited('nobody', true), false);
  } finally { await accounts.close(); }
});

// Finding 1250: live, 14 people in 12 days presented a code that was refused, six of them the same 20
// characters: "```" + the 14 of a code + "```" is what Discord's Copy Text gives for a code in a block.
test('1250: the right code is read out of what people paste', () => {
  const CODE = 'ABCD-EFGH-JKMN';
  for (const given of ['```ABCD-EFGH-JKMN```', '`ABCD-EFGH-JKMN`', '**ABCD-EFGH-JKMN**', '"ABCD-EFGH-JKMN".', 'Code: ABCD-EFGH-JKMN',
    'invite code: abcd efgh jkmn', 'ABCD\u2013EFGH\u2013JKMN', '\u200bABCD-EFGH-JKMN\u200b', 'https://play.example.test/play?invite=ABCD-EFGH-JKMN',
    'https://play.example.test/play?invite=ABCD-EFGH-JKMN&x=1', '<https://play.example.test/play?invite=ABCD-EFGH-JKMN>']) {
    resetInviteBudgets();
    assert.equal(checkInvite(CODE, given, ['k:paste']), 'ok', given);
  }
});

test('1250: one try is one guess, and nothing is easier to guess than before', () => {
  const CODE = 'ABCD-EFGH-JKMN';
  for (const given of ['ABCD-EFGH-JKMM ABCD-EFGH-JKMN', 'ABCD-EFGH-JKMN: ABCD-EFGH-JKMM', 'code: x invite=ABCD-EFGH-JKMM ABCD-EFGH-JKMN',
    'ABCDEFGHJKM', 'xABCD-EFGH-JKMN', '-', '```', 'Code:', 'https://play.example.test/play?invite=']) {
    resetInviteBudgets();
    assert.equal(checkInvite(CODE, given, ['k:one']), 'wrong', given);
  }
  // A code somebody wrote into config.toml by hand keeps its signs: they are part of the secret.
  resetInviteBudgets();
  assert.equal(checkInvite('a:b!c', 'a:b!c', ['k:hand']), 'ok');
  assert.equal(checkInvite('a:b!c', 'abc', ['k:hand']), 'wrong');
  assert.equal(checkInvite('!!!', '???', ['k:hand']), 'wrong', 'a code of signs only is not matched by any other signs');
});

test('1251: a locked caller learns how long until the next try', () => {
  resetInviteBudgets();
  for (let i = 0; i < 20; i++) checkInvite('right', `wrong-${i}`, ['ip:198.51.100.1']);
  assert.equal(checkInvite('right', 'right', ['ip:198.51.100.1']), 'locked');
  const s = inviteWaitSec(['ip:198.51.100.1']);
  assert.ok(s > 160 && s <= 180, `one try every three minutes: ${s}`);
  assert.equal(inviteWaitSec(['ip:198.51.100.2']), 0);
  assert.equal(checkInvite('right', 'right', ['ip:198.51.100.1']), 'locked', 'asking gives nothing back');
});

test('1252: right codes are not guesses, and a code that was not compared costs its sender nothing', () => {
  resetInviteBudgets();
  for (let i = 0; i < 2000; i++) assert.equal(checkInvite('right', 'right', ['ip:192.0.2.1', `id:${i}`]), 'ok');
  for (let i = 0; i < 600; i++) checkInvite('right', 'wrong', [`ip:10.0.${i >> 8}.${i & 255}`]);
  for (let i = 0; i < 40; i++) assert.equal(checkInvite('right', 'right', ['ip:192.0.2.7']), 'locked');
  assert.ok(inviteWaitSec(['ip:192.0.2.7']) <= 6, 'only the wait of the whole server is left, not one of their own');
  resetInviteBudgets();
});
