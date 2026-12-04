// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1668 / finding 185: s1578 seeds the pre-OT3-792 dummy locals (hircine2Script speech 11) in the
// Huntsman's Hall's shared record BEFORE anyone enters, runs with [sharing] scriptClasses on, and
// asserts a fresh character's engine does not read them and the box comes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1578-stale-shared-client-local.mjs');
const skip = existsSync(DIR) ? false : 'wasm-build/ is not in this build context';

test('s1578: scriptClasses on, seed before the first client, stale speech asserted absent', { skip }, async () => {
  assert.ok(existsSync(FILE), 's1578 is missing');
  const m = await import(pathToFileURL(FILE).href) as { serverRules?: string; managedPeer?: boolean; STALE?: Record<string, number> };
  assert.match(String(m.serverRules ?? ''), /\[sharing\]\s*\nscriptClasses = true/);
  assert.equal(m.managedPeer, true);
  assert.deepEqual(m.STALE, { speech: 11, messageon: 1 });
  const s = readFileSync(FILE, 'utf8');
  const seed = s.indexOf('seedStale(ctx, ref)'), launch = s.indexOf('ctx.launchClient(');
  assert.ok(seed > 0 && seed < launch, 'the seed is filed before any client loads the hall');
  assert.match(s, /assert\.notEqual\(Number\(v0\.speech\), STALE\.speech/);
  assert.match(s, /waitBox\(ctx, a, \{ buttons: 3/);
});

test('s1578 seedStale writes the dummy locals into world.db cells, keeping the rest of the doc', { skip }, async () => {
  const m = await import(pathToFileURL(FILE).href) as { seedStale: (ctx: unknown, ref: string) => void };
  const data = mkdtempSync(join(tmpdir(), 's1578-'));
  try {
    mkdirSync(join(data, 'world'));
    const db = new DatabaseSync(join(data, 'world', 'world.db'));
    db.exec('CREATE TABLE cells (cellKey TEXT PRIMARY KEY, doc TEXT NOT NULL)');
    db.prepare('INSERT INTO cells VALUES (?, ?)').run("solstheim, mortrag glacier: huntsman's hall", JSON.stringify({ placed: { x: 1 }, memberVars: { 'c:9:1': { t: 2 } } }));
    db.close();
    m.seedStale({ serverDataDir: data }, 'c:3:7');
    const r = new DatabaseSync(join(data, 'world', 'world.db'), { readOnly: true });
    const rows = r.prepare('SELECT doc FROM cells').all() as { doc: string }[];
    r.close();
    assert.equal(rows.length, 1);
    const doc = JSON.parse(rows[0]!.doc);
    assert.deepEqual(doc.placed, { x: 1 });
    assert.deepEqual(doc.memberVars, { 'c:9:1': { t: 2 }, 'c:3:7': { speech: 11, messageon: 1 } });
  } finally { rmSync(data, { recursive: true, force: true }); }
});
