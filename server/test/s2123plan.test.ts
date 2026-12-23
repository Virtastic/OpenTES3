// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2123 (findings 1271, 1272, 1273) against the retail masters, without a browser: Hroldar stands where the run looks for him,
// comes at CO_9a 10, speaks the greeting it waits for, and his death writes 80 for who has the note. The parts after him (1851, 1854,
// 1853, 1620, 1560, 1561, 1562): the server's own credit code gives and refuses each stage as the run expects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { creditServer } from './creditserver';
import { srcMatch } from './srcassert';
import { Quests } from '../src/core/quests';
import { buildEffectTables } from '../src/phase/effectcheck';
import { MW, code, dist, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const file = scenarioFile('s2123'), gone = skipWithout(file);
const skip = gone || (MW && existsSync(join(MW, 'Bloodmoon.esm')) && existsSync(join(MW, 'Tribunal.esm')) ? false : 'no retail Tribunal.esm + Bloodmoon.esm');

test('s2123: on the managed peer, 25 minutes at most, with a JOURNEY.md row', { skip: gone }, async () => {
  const m = await scenarioExports(file!);
  assert.equal(m['managedPeer'], true);
  assert.ok(Number(m['timeoutMs']) <= 1_500_000);
  assert.deepEqual(Object.keys(m['CLAIMS'] as object), ['1271', '1272', '1273', '1560', '1561', '1562', '1563', '1620', '1851', '1853', '1854', '1856', '1857']);
  srcMatch(journeyText(), journeyRow('s2123'), 'JOURNEY.md has the s2123 row');
});

test('s2123: Hroldar, his greeting, his death and the places', { skip }, async () => {
  const { db } = await retail();
  const m = await scenarioExports(file!) as { HROLDAR: string; GREETS: string; SHRINE: string; FORT: string; VIA: Record<'in' | 'out', string>; AT: Record<'a' | 'b' | 'shrine', { x: number; y: number; z: number }> };
  const f = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => unknown; answer: (db: unknown, q: object) => { info: string | null; result?: string } };
  const said = f.answer(f.loadDialogue(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x))), { npc: m.HROLDAR, topic: 'greeting', cell: m.FORT, state: { journal: { co_9a: 10 } } });
  assert.equal(said.info, m.GREETS);
  srcMatch(code(said.result!), /Journal CO_9a 20/i);
  const s = code(scriptOn(db, m.HROLDAR).text);
  srcMatch(s, /GetJournalIndex "CO_9a" == 10 \)\s*Enable/i);
  srcMatch(s, /OnDeath == 1 \)\s*if \( GetJournalIndex "CO_9a" >= 70 \)\s*Journal CO_9a 80/i);
  const [home, ...more] = placesOf(db, m.HROLDAR);
  assert.equal(more.length, 0);
  assert.equal(home!.cell, m.FORT);
  for (const k of ['a', 'b'] as const) assert.ok(dist(home!.pos!, m.AT[k]) < 600, `${k} beside him`);
  assert.ok(placesOf(db, m.VIA.in).some((p) => p.cell === m.SHRINE.toLowerCase() && dist(p.pos!, m.AT.shrine) < 300));
});

test('s2123: the leader is away for longer than the two minutes the server gives, and not for the ten of a restart (1563)', { skip: gone }, async () => {
  const m = await scenarioExports(file!) as { LEAD_GRACE_MS: number; LEAD_WAIT_MS: number };
  const src = (f: string) => readFileSync(join(process.cwd(), 'src', f), 'utf8');
  assert.equal(Number(/'partyLeadGraceSec', (\d+)\)/.exec(src('config.ts'))![1]) * 1000, m.LEAD_GRACE_MS);
  assert.ok(m.LEAD_WAIT_MS >= m.LEAD_GRACE_MS + 4_000, 'two of its passes more'); // sweepAwayLeads: every 2 s
  assert.ok(m.LEAD_WAIT_MS < Quests.RESTART_LOAD_MS);
  const s = readFileSync(file!, 'utf8'), order = ['social:PartyLead:', 'ctx.serverRestart(', 'await b.close()', 'backAt = Date.now()', 'whileAway(1562', 'backAt + LEAD_WAIT_MS', "'both back'"].map((k) => s.indexOf(k));
  assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1]!)), order.join(', '));
});

type Beats = { HELD: [number, string, number, number, string, string, number?][]; TAKEN: Record<string, [string, number, number[]]>; RATKEY: string;
  APOLOGIES: { quest: string; from: number; to: number; book: string; pay: string[] }; deadLineAt(w: unknown, name: string, ms: number): number };

test("s2123: what is the leader's own stays theirs, and every other step it plays is credited", { skip }, async () => {
  const m = await scenarioExports(file!) as unknown as Beats;
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => { refEffects: never; quests: never } };
  const t = scan(defaultContentList(MW!)), tables = buildEffectTables(t.refEffects, t.quests);
  const two = (q: string, at: number, leader = at) => {
    const s = creditServer(['a', 'b'], tables);
    for (const [l, side] of [['a', 1], ['b', 2]] as const) { s.setJournal(l, q, l === 'a' ? leader : at); s.docOf(l)['globals'] = { colonyside: side }; }
    return s;
  };
  for (const [n, q, from, to, , , leader] of m.HELD) assert.equal(two(q, from, leader).write('a', q, to).b!.stage, from, `${n}: ${q} ${to}`);
  for (const [n, [q, from, steps]] of Object.entries(m.TAKEN)) {
    const s = two(q, from), got: Record<string, number> = {};
    for (const to of steps) { const b = s.write('a', q, to).b!; assert.equal(b.stage, to, `${n}: ${q} ${to}`); Object.assign(got, b.items); }
    if (n === '1560') assert.equal(got[m.RATKEY], 1, 'the key comes with the credit');
  }
  const p = m.APOLOGIES, paid = (book: boolean) => {
    const s = two(p.quest, p.from);
    s.docOf('b')['inventory'] = book ? [{ id: p.book, n: 1 }] : [];
    return s.write('a', p.quest, p.to).b!;
  };
  assert.deepEqual(paid(false).items, Object.fromEntries(p.pay.map((i) => [i, 1])), 'without a book the pay comes with the credit');
  assert.deepEqual([paid(true).stage, paid(true).items], [p.to, {}], 'with one it does not');
});

test('s2123: the dead line swallows the step and all that follows, and the page is loaded again once', { skip: gone }, async () => {
  const m = await import(pathToFileURL(join(dirname(file!), '_deadline.mjs')).href) as unknown as Pick<Beats, 'deadLineAt'>;
  const sent: unknown[] = [], timers: [() => void, number][] = [];
  let reloads = 0;
  const w = { WebSocket: { prototype: { send(d: unknown) { sent.push(d); } } }, setTimeout: (fn: () => void, ms: number) => timers.push([fn, ms]), location: { reload: () => { reloads++; } } };
  const frame = (name: string) => { const b = Buffer.alloc(10 + name.length, 'x'); b[6] = name.length; b.write(name, 7, 'latin1'); return b; };
  m.deadLineAt(w, 'JournalEntry', 1500);
  for (const d of ['JournalEntry', frame('PlayerInput'), frame('JournalEntryX')]) w.WebSocket.prototype.send(d);
  assert.equal(sent.length, 3);
  for (const d of [frame('JournalEntry'), frame('PlayerInput'), 'text', frame('JournalEntry')]) w.WebSocket.prototype.send(d);
  assert.equal(sent.length, 3, 'nothing goes out any more');
  assert.deepEqual(timers.map((t) => t[1]), [1500]);
  timers[0]![0]();
  assert.equal(reloads, 1);
});
