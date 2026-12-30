// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-295: every staff action that names somebody goes through ONE resolver (core/admin.ts
// resolveTarget) with the outrank rule, online AND offline; every exit writes an explicit audit
// outcome (ok | refused | error) with why, the target's key and name at the time, the args and
// the reason; names with a space, a quote and a non-ASCII letter work.
import { tmpDir } from './tmpdirs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { AdminAudit } from '../src/core/admin-audit';
import { Admin, ADMIN_COMMANDS } from '../src/core/admin';
import type { Player } from '../src/core/players';

// The higher-ranked account's character has the awkward name on purpose.
const BOSS_NAME = 'Ra\'Virr Ñamo';
const PLEB_NAME = 'Jo "Q" Ëlle';
interface Acct { name: string; rank: number; dashboardRole?: 'owner' | 'moderator' | 'viewer'; chars: { id: string; name: string }[] }
const ACCOUNTS: Record<string, Acct> = {
  boss: { name: 'boss', rank: 2, chars: [{ id: 'boss#1', name: BOSS_NAME }] },
  own: { name: 'own', rank: 0, dashboardRole: 'owner', chars: [{ id: 'own#1', name: 'Owner Char' }] },
  pleb: { name: 'pleb', rank: 0, chars: [{ id: 'pleb#1', name: PLEB_NAME }] },
};
const DOCS = new Set(['boss#1', 'own#1', 'pleb#1', 'orph#1']); // orph#1: its account was erased

function setup(opts: { online?: string[]; allow?: boolean; editThrows?: boolean } = {}) {
  const dir = tmpDir('staff-outrank-');
  const audit = new AdminAudit(dir);
  const fx = { edits: [] as string[], disconnects: [] as string[], sent: [] as string[], bans: [] as string[], mutes: [] as string[],
    restores: [] as string[], renames: [] as string[], cleared: [] as string[] };
  const players = new Map<string, Player>();
  for (const key of opts.online ?? []) {
    const a = ACCOUNTS[key]!;
    players.set(key, { id: players.size + 10, name: a.chars[0]!.name, accountKey: key, charId: a.chars[0]!.id, rank: 0,
      ip: `10.0.0.${players.size + 1}`, cellKey: 'Balmora', pose: { x: 1, y: 2, z: 3 },
      peer: { disconnect: () => fx.disconnects.push(key), sendEvent: (n: string) => fx.sent.push(`${key}:${n}`) } } as unknown as Player);
  }
  const ownerOf = (charKey: string) => Object.entries(ACCOUNTS).find(([, a]) => a.chars.some((c) => c.id === charKey))?.[0];
  const admin = new Admin({
    audit, allow: () => opts.allow !== false, motd: () => '', setMotd: () => {}, allowConsole: true,
    roster: {
      findByName: (n: string) => [...players.values()].find((p) => p.name.toLowerCase() === n.toLowerCase()),
      activeForAccount: (k: string) => players.get(k),
      activeForChar: (c: string) => [...players.values()].find((p) => p.charId === c),
      inWorld: () => [...players.values()],
    },
    accounts: {
      keyForUsername: (u: string) => (ACCOUNTS[u.toLowerCase()] ? u.toLowerCase() : undefined),
      get: async (k: string) => ACCOUNTS[k.toLowerCase()],
      setBanned: () => {},
      setRank: () => {},
    },
    bans: { banAccount: (n: string) => fx.bans.push(n), banIp: (ip: string) => fx.bans.push(ip), unbanAccount: () => true, unbanIp: () => false },
    resume: { revokeAccount: () => {} },
    moderation: { chat: { readRecent: async () => [] }, reports: { list: async () => [], setStatus: () => true },
      // OT3-278/497: /flags clear and /quarantine lift; a lift is an effect on the target.
      forgetAnomalies: () => {}, anomaliesFor: () => ({}),
      quarantine: { lift: (k: string) => { fx.cleared.push(`quarantine:${k}`); return true; }, get: () => undefined, list: () => [] } },
    setMuted: (k: string) => fx.mutes.push(k),
    setMentor: () => 'ok',
    // OT3-503: /layer move hands ONE player to another layer (an effect on the target).
    layers: { layer: 'vvardenfell', routed: () => ['vvardenfell', 'vvardenfell-l1'], whereIs: () => undefined, held: () => 0,
      handoff: (k: string) => { fx.disconnects.push(`layer:${k}`); return true; }, drain: () => 0 },
    handles: { lockMs: 1000, set: async (k: string) => { fx.renames.push(`handle:${k}`); return { ok: true, announced: 0, sessions: 0 }; } },
    ledger: () => {},
    restore: (k: string) => { fx.restores.push(k); return 1_700_000_000_000; },
    pvp: { staffEnd: () => { fx.edits.push('pvp'); return { duel: true, flag: false }; } },
    downed: { staffList: () => ({ down: [], parked: [], owed: [], protectedIds: [] }), staffRevive: () => { fx.edits.push('revive'); return true; },
      staffRespawn: () => { fx.edits.push('respawn'); return 'down'; }, staffUnprotect: () => true },
    questRepair: { inspect: () => ({ journal: {}, globals: {} }), setStage: () => true, clearSpawnCooldowns: () => {} },
    facts: {
      clear: async (c: string) => { fx.cleared.push(c); return { removed: [], kept: [], failed: [], waits: [], online: false }; },
      list: async (c: string) => ({ charId: c, online: false, total: 0, cellCount: 0, limits: { perCell: 1, cells: 1 }, maxInCell: 0, cells: [], quests: [] }),
    },
    chars: {
      resolve: async (who: string) => ACCOUNTS[who.toLowerCase()]?.chars[0]?.id ?? (DOCS.has(who) ? who : undefined),
      byName: (n: string) => Object.values(ACCOUNTS).flatMap((a) => a.chars).find((c) => c.name.toLowerCase() === n.toLowerCase())?.id
        ?? (n === 'Lost One' ? 'orph#1' : undefined),
      accountOf: ownerOf,
      nameOf: (k: string) => Object.values(ACCOUNTS).flatMap((a) => a.chars).find((c) => c.id === k)?.name,
      edit: (k: string, fn: (d: unknown) => void) => { if (opts.editThrows) throw new Error('disk full'); fx.edits.push(k); fn({ inventory: [{ id: 'iron_dagger', n: 5 }] }); },
      safePoint: () => ({ cellKey: 'Seyda Neen', x: 0, y: 0, z: 0 }),
      rename: async (k: string, n: string) => { fx.renames.push(`${k}=${n}`); return { old: 'x' }; },
    },
  } as never);
  return { admin, audit, fx, dir };
}

const actor = (rank: number, key = `staff${rank}`) => ({ id: 1, name: `Staff${rank}`, accountKey: key, charId: '', rank, cellKey: 'Vivec', pose: { x: 0, y: 0, z: 0 },
  peer: { disconnect: () => {}, sendEvent: () => {} } }) as unknown as Player;

// Every staff action that acts ON somebody, the args that name the target, and whether it can
// reach an OFFLINE target. Built from ADMIN_COMMANDS below so a new command cannot be forgotten.
type Case = { cmd: string; args: (who: string) => string[]; offline: boolean; target: 'char' | 'account' };
const CASES: Case[] = [
  { cmd: 'kick', args: (w) => [w, 'spam'], offline: false, target: 'char' },
  { cmd: 'pvpoff', args: (w) => [w], offline: false, target: 'char' },
  { cmd: 'tp', args: (w) => [w], offline: false, target: 'char' },
  { cmd: 'send', args: (w) => [w, '@respawn'], offline: false, target: 'char' },
  { cmd: 'mentor', args: (w) => [w, 'revoke'], offline: false, target: 'char' },
  { cmd: 'give', args: (w) => [w, 'gold_001', '5', 'event prize'], offline: false, target: 'char' },
  { cmd: 'console', args: (w) => [w, 'print(1)'], offline: false, target: 'char' },
  { cmd: 'ipban', args: (w) => [w, '7d', 'evasion'], offline: false, target: 'char' },
  { cmd: 'mute', args: (w) => [w, 'perm', 'spam'], offline: true, target: 'account' },
  { cmd: 'unmute', args: (w) => [w], offline: true, target: 'account' },
  { cmd: 'ban', args: (w) => [w, '1d', 'griefing'], offline: true, target: 'account' },
  { cmd: 'handle', args: (w) => [w, 'NewHandle', '--', 'offensive'], offline: true, target: 'account' }, // OT3-323
  { cmd: 'unstick', args: (w) => [w, 'fell through'], offline: true, target: 'char' },
  { cmd: 'rename', args: (w) => [w, 'New Name', '--', 'offensive'], offline: true, target: 'char' },
  { cmd: 'restoreitem', args: (w) => [w, 'iron_dagger', '1', 'crash'], offline: true, target: 'char' },
  { cmd: 'deathcount', args: (w) => [w, 'mudcrab', '0', 'not theirs'], offline: true, target: 'char' }, // OT3-3623
  { cmd: 'takeitem', args: (w) => [w, 'iron_dagger', '1', 'dupe'], offline: true, target: 'char' },
  { cmd: 'restore', args: (w) => [w, '60', 'duped gold'], offline: true, target: 'char' },
  { cmd: 'quest', args: (w) => ['set', w, 'a1_1_findspymaster', '10'], offline: true, target: 'char' },
  { cmd: 'quest', args: (w) => ['set', w, 'a1_1_findspymaster', '10', 'live'], offline: true, target: 'char' }, // OT3-323
  { cmd: 'restoreitem', args: (w) => [w, 'iron_dagger', '1', 'live', 'crash'], offline: true, target: 'char' }, // OT3-323
  { cmd: 'downed', args: (w) => ['revive', w], offline: false, target: 'char' },
  { cmd: 'respawn', args: (w) => [w, 'stuck'], offline: true, target: 'char' },
  { cmd: 'facts', args: (w) => [w, 'clearall', '--', 'reset'], offline: true, target: 'char' },
  { cmd: 'flags', args: (w) => [w, 'clear'], offline: true, target: 'account' }, // OT3-278: clears flags, lifts a quarantine
  { cmd: 'quarantine', args: (w) => ['lift', w], offline: true, target: 'account' }, // OT3-497
  { cmd: 'layer', args: (w) => ['move', w, 'vvardenfell-l1', '--', 'rebalance'], offline: false, target: 'char' }, // OT3-503
];
// Exempt on purpose (and why): tpto moves only the actor; setrank is owner-only and an owner must
// be able to take back a rank 3; unban takes nothing from the target; chatlog, logins, inventory and the
// quest READ and records (OT3-719) are reads; the rest (phases: OT3-400's budget view) name nobody.
const EXEMPT = ['tpto', 'setrank', 'unban', 'chatlog', 'records', 'logins', 'help', 'list', 'motd', 'reports', 'triage', 'schedule', 'forks', 'refstate', 'inventory', 'live', 'restart', 'phases'];

test('the case list covers every command in ADMIN_COMMANDS', () => {
  const covered = new Set([...CASES.map((c) => c.cmd), ...EXEMPT]);
  assert.deepEqual(Object.keys(ADMIN_COMMANDS).filter((c) => !covered.has(c)), [], 'a new staff command needs an outrank case');
});

for (const c of CASES) {
  const need = ADMIN_COMMANDS[c.cmd]!.minRank;
  // The lower-ranked staff member: at the command's minimum, below or equal to the target.
  const lower = actor(Math.max(1, need));
  // Target: the admin account (rank 2) for rank-1/2 commands, the dashboard owner (3) for console.
  const victim = need >= 3 ? 'own' : 'boss';
  const name = ACCOUNTS[victim]!.chars[0]!.name;
  const who = c.target === 'account' ? victim : name;

  test(`/${c.cmd}: refused on a higher-ranked account's ONLINE character, audited as refused`, async () => {
    const { admin, audit, fx } = setup({ online: [victim] });
    const out = await admin.exec(lower, c.cmd, c.args(who));
    srcMatch(out, /not below your rank/, out);
    assert.deepEqual([fx.edits, fx.disconnects, fx.bans, fx.mutes, fx.restores, fx.renames, fx.cleared, fx.sent], [[], [], [], [], [], [], [], []], 'no effect');
    const row = audit.recent()[0]!;
    assert.equal(row.outcome, 'refused');
    assert.equal(row.why, 'outrank');
    assert.equal(row.cmd, c.cmd);
  });

  if (!c.offline) continue;
  test(`/${c.cmd}: refused on a higher-ranked account's OFFLINE character, audited as refused`, async () => {
    const { admin, audit, fx } = setup();
    // Offline: by character name, and (character tools) by account and by raw character key too.
    const names = c.target === 'account' ? [victim] : [name, victim, ACCOUNTS[victim]!.chars[0]!.id];
    for (const w of names) {
      const out = await admin.exec(lower, c.cmd, c.args(w));
      srcMatch(out, /not below your rank/, `${c.cmd} ${w}: ${out}`);
      const row = audit.recent()[0]!;
      assert.equal(row.outcome, 'refused');
      assert.equal(row.why, 'outrank');
    }
    assert.deepEqual([fx.edits, fx.bans, fx.mutes, fx.restores, fx.renames, fx.cleared], [[], [], [], [], [], []], 'no effect');
  });
}

test('a dashboard owner (account rank 0, role owner) is protected offline too', async () => {
  const { admin, fx } = setup();
  srcMatch(await admin.exec(actor(2), 'unstick', ['Owner Char', 'x']), /they are the owner/);
  assert.deepEqual(fx.edits, []);
});

test('the same actions work on a lower-ranked character named with a space, a quote and a non-ASCII letter', async () => {
  for (const online of [true, false]) {
    const { admin, audit, fx } = setup({ online: online ? ['pleb'] : [] });
    const staff = actor(3, 'boss3');
    for (const c of CASES) {
      if (!online && !c.offline) continue;
      const who = c.target === 'account' ? 'pleb' : PLEB_NAME;
      const out = await admin.exec(staff, c.cmd, c.args(who));
      const row = audit.recent()[0]!;
      assert.equal(row.outcome, 'ok', `/${c.cmd} (${online ? 'online' : 'offline'}): ${out}`);
      assert.equal(row.targetName, c.target === 'account' ? 'pleb' : PLEB_NAME);
      assert.equal(row.targetKey, c.target === 'account' && !online ? 'pleb' : 'pleb#1');
      assert.deepEqual(row.fields?.args, c.args(who));
    }
    assert.ok(fx.edits.length > 0);
  }
});

test('an orphaned character (its account erased) has standing 0 and is marked in the audit', async () => {
  const { admin, audit, fx } = setup();
  srcMatch(await admin.exec(actor(1), 'unstick', ['Lost One', 'stuck']), /Moved Lost One/);
  assert.deepEqual(fx.edits, ['orph#1']);
  const row = audit.recent()[0]!;
  assert.equal(row.outcome, 'ok');
  assert.equal(row.fields?.orphan, true);
  assert.equal(row.targetKey, 'orph#1');
});

test('audit outcome on each path: minrank, veto, outrank, args, notfound, exception, ok', async () => {
  const cases: [string, ReturnType<typeof setup>, Player, string, string[], string, string][] = [];
  const s = setup({ online: ['boss', 'pleb'] });
  cases.push(['minrank', s, actor(0), 'kick', [PLEB_NAME], 'refused', 'minrank']);
  cases.push(['outrank', s, actor(1), 'kick', [BOSS_NAME], 'refused', 'outrank']);
  cases.push(['args', s, actor(1), 'kick', [], 'error', 'args']);
  cases.push(['notfound', s, actor(1), 'unstick', ['Nobody At All', 'x'], 'error', 'notfound']);
  cases.push(['ok', s, actor(1), 'kick', [PLEB_NAME, 'bye'], 'ok', '']);
  cases.push(['veto', setup({ allow: false }), actor(3), 'kick', [PLEB_NAME], 'refused', 'veto']);
  cases.push(['exception', setup({ editThrows: true }), actor(1), 'unstick', [PLEB_NAME, 'x'], 'error', 'exception']);
  for (const [label, { admin, audit }, a, cmd, args, outcome, why] of cases) {
    const r = await admin.execRec(a, cmd, args);
    assert.equal(r.outcome, outcome, `${label}: ${r.message}`);
    const row = audit.recent()[0]!;
    assert.equal(row.outcome, outcome, label);
    assert.equal(row.why, why, label);
  }
});

test('every action records actor, target key AND name at the time, args, reason, outcome', async () => {
  const { admin, audit } = setup({ online: ['pleb'] });
  await admin.exec(actor(2, 'adm'), 'restore', [PLEB_NAME, '30', 'duped', 'gold']);
  const row = audit.recent()[0]!;
  assert.equal(row.actor, 'adm');
  assert.equal(row.targetKey, 'pleb#1');
  assert.equal(row.targetName, PLEB_NAME);
  assert.equal(row.reason, 'duped gold', 'restore records the reason (it did not)');
  assert.deepEqual(row.fields?.args, [PLEB_NAME, '30', 'duped', 'gold']);
  assert.equal(row.fields?.reason, 'duped gold');
  assert.equal(row.outcome, 'ok');
});

test('migration 002: old rows stay readable, vetoed/failed map to refused/error', () => {
  const dir = tmpDir('audit-mig-');
  const db = new DatabaseSync(join(dir, 'admin_audit.db'));
  db.exec(`CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, appliedAt TEXT NOT NULL DEFAULT '');
    INSERT INTO schema_migrations (name) VALUES ('001-admin-audit');
    CREATE TABLE admin_audit (rowid INTEGER PRIMARY KEY, ts INTEGER NOT NULL, actor TEXT NOT NULL, actor_name TEXT NOT NULL,
      cmd TEXT NOT NULL, target TEXT NOT NULL, args TEXT NOT NULL, reason TEXT NOT NULL, outcome TEXT NOT NULL, result TEXT NOT NULL);
    CREATE INDEX admin_audit_ts ON admin_audit (ts);`);
  const ins = db.prepare('INSERT INTO admin_audit (ts, actor, actor_name, cmd, target, args, reason, outcome, result) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  ins.run(1, 'a', 'A', 'kick', 'Bob', 'Bob x', 'x', 'ok', 'Kicked Bob: x');
  ins.run(2, 'a', 'A', 'ban', 'Bob', 'Bob', '', 'refused', '/ban requires rank 2');
  ins.run(3, 'a', 'A', 'kick', 'Bob', 'Bob', '', 'vetoed', 'not permitted');
  ins.run(4, 'a', 'A', 'kick', 'Bob', 'Bob', '', 'failed', 'internal error');
  db.close();
  const audit = new AdminAudit(dir);
  const rows = audit.recent();
  assert.deepEqual(rows.map((r) => [r.outcome, r.why]), [['error', 'exception'], ['refused', 'veto'], ['refused', 'minrank'], ['ok', '']]);
  assert.equal(rows[3]!.targetKey, 'Bob');
  assert.deepEqual(rows[3]!.fields, {});
  assert.equal(audit.recent(10, { outcome: 'refused' }).length, 2);
  audit.write({ ts: 5, actor: 'b', actorName: 'B', cmd: 'kick', target: 'x', args: 'x', reason: '', outcome: 'ok', result: 'ok', fields: { args: ['x'] } });
  assert.deepEqual(new AdminAudit(dir).recent(1)[0]!.fields, { args: ['x'] }, 'reopen: the migration is not re-run');
  assert.equal(audit.recent(10, { cmd: 'ban' }).length, 1);
});
