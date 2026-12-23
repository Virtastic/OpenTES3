// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Findings 2072 and 2073: a report on the dashboard with all that is needed to judge it and to close it, and a list of
// players in which somebody can be found. The pages themselves were pressed once in a real Chromium (see the findings).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch, srcNoMatch } from './srcassert';
import { desk } from './desk';

const app = readFileSync(join(process.cwd(), 'web', 'app.js'), 'utf8');
const page = (name: string) => new RegExp(`async function ${name}\\(\\) \\{[\\s\\S]*?\\n\\}`).exec(app)![0];

test('finding 2072: a player\'s report reaches the desk with place and chat, and is taken, closed and opened again from it', async (t) => {
  const d = await desk(t);
  const loud = await d.join('Bramble'), quiet = await d.join('Hazel');
  loud.sendEvent('ChatSend', { channel: 'global', text: 'you are all fools' });
  await quiet.waitUntil(() => quiet.inbox.events.some((e) => e.name === 'ChatMessage' && JSON.stringify(e.value).includes('fools')), 'the line is heard');
  quiet.sendEvent('ReportPlayer', { name: 'Bramble', reason: 'insults everybody' });
  await quiet.waitEvent('SocialResult', (v) => (v as { op: string }).op === 'ReportPlayer');
  type Row = { id: number; reporter: string; target: string; cell: string; status: string; context: { name: string; text: string }[] };
  const only = async () => ((await d.press('/world/reports?limit=100')).body.reports as Row[])[0]!;
  const r = await only();
  assert.deepEqual([r.reporter, r.target, r.cell, r.status], ['Hazel', 'Bramble', '-2,-9', 'open']);
  assert.ok(r.context.some((l) => l.name === 'Bramble' && l.text === 'you are all fools'));
  for (const [verb, state] of [['claim', 'assigned'], ['close', 'closed'], ['open', 'open']]) {
    assert.equal((await d.press('/world/command', { cmd: 'triage', args: [String(r.id), verb] })).body.ok, true);
    assert.equal((await only()).status, state);
  }
  const src = page('pageReports');
  for (const f of ['r.id', 'r.cell', 'r.status', 'r.assignee', 'r.context', 'l.text']) assert.ok(src.includes(f), `the page shows ${f}`);
  srcMatch(src, /args: \[b\.dataset\.id, b\.dataset\.triage\]/);
});

test('finding 2073: the list of players can be searched and read again, and a kick leaves the page where it is', () => {
  const src = page('pageConsole');
  for (const id of ['plFind', 'plAgain', 'plRows']) assert.ok(src.includes(`id="${id}"`), id);
  srcMatch(src, /if \(kind !== 'respawnHere'\) await again\(\);/);
  srcNoMatch(src, /\broute\(\)/);
});
