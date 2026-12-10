// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 321 (OT3-1063): a player report's reason (and the offline name typed for its target)
// reach the staff dashboard's Reports page and the moderation trail. They follow the chat text
// rule (sanitizeChatText): no bidi overrides, isolates, zero-width or C1 controls, no line breaks
// that fake a second report row. The dashboard also escapes every interpolation (html``); a
// static check holds the Reports page to that.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join as pjoin } from 'node:path';
import { startServer } from '../src/server';
import type { ReportDoc } from '../src/core/moderation';
import { TestClient, tmpDataDir } from './helpers';
import { srcMatch } from './srcassert';

function listReports(dataDir: string): ReportDoc[] {
  const db = new DatabaseSync(pjoin(dataDir, 'moderation.db'));
  try {
    return (db.prepare('SELECT doc FROM reports ORDER BY file').all() as { doc: string }[]).map((r) => JSON.parse(r.doc) as ReportDoc);
  } finally { db.close(); }
}

async function fileReport(c: TestClient, name: string, reason: string): Promise<string> {
  c.sendEvent('ReportPlayer', { name, reason });
  const r = await c.waitEvent('SocialResult', (v) => (v as { op?: string }).op === 'ReportPlayer');
  return String((r.value as { detail: string }).detail);
}

test('a report reason carries no bidi, zero-width, C1 controls or line breaks', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 32, loginPerMinPerIp: 120 } } });
  t.after(() => server.close());
  const g = await TestClient.connect(server.port); t.after(() => g.close());
  await g.joinAsNew('Griefer');
  const r = await TestClient.connect(server.port); t.after(() => r.close());
  await r.joinAsNew('Reporter');
  const evil = 'he said ‮exe.live‬ and​\u0085 spammed\n2026-12-10 Admin: closed <img src=x onerror=alert(1)>';
  assert.equal(await fileReport(r, 'Griefer', evil), 'ok');
  // A reason that is only controls is no reason.
  assert.equal(await fileReport(r, 'Griefer', '​‮⁦'), 'no_reason');
  await server.flush();
  const docs = listReports(dataDir);
  assert.equal(docs.length, 1);
  const reason = docs[0]!.reason;
  assert.ok(!/[\u0000-\u001f\u007f-\u009f​‎‏‪-‮⁦-⁩]/.test(reason), `controls survived: ${JSON.stringify(reason)}`);
  assert.equal(reason, 'he said exe.live and spammed 2026-12-10 Admin: closed <img src=x onerror=alert(1)>');
});

test('the dashboard Reports page escapes every player field (no raw() around player text)', () => {
  const app = readFileSync(pjoin(process.cwd(), 'web', 'app.js'), 'utf8');
  const page = app.slice(app.indexOf('async function pageReports'), app.indexOf('async function pageReports') + 1500);
  srcMatch(page, /<td>\$\{r\.reporter\}<\/td><td>\$\{r\.target \|\| '-'\}<\/td><td class="small">\$\{r\.reason\}<\/td>/,
    'reporter, target and reason are plain (escaped) interpolations');
  srcMatch(app, /const html = \(strings, \.\.\.vals\) => strings\.reduce\(\s*\(out, s, i\) => out \+ s \+ \(i < vals\.length \? \(vals\[i\]\?\.__raw \?\? esc\(vals\[i\]\)\) : ''\), ''\);/,
    'html`` escapes every interpolation unless raw()');
});
