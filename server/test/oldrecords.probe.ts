// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: IS A LOGIN REPAIR DONE AGAIN AT THE NEXT LOGIN? For every quest stage of the game files a character with
// the record of the live build (journal and log up to that stage, and no fact of it) comes in twice. The second time nothing may change.
// Not part of `npm test`: it reads the retail files, takes about eleven minutes and writes docs/sp-with-friends/old-records-two-logins.md.
//   cd server && OMW_TESTS_WAIT=1800 ../ci/capped.sh 4 -- npx tsx --test test/oldrecords.probe.ts
// OMW_MWDATA: the Data Files (default ../play/mwdata). OMW_TABLES: ready phase tables (default: scanned from them first).
// OMW_PROBE_OUT: another file for the table. OMW_PROBE_ONLY: one quest, or a few with commas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { HostileWorld, Soul, nap } from './hostileworld';
import type { Tools } from './hostile';
import { tmpDir } from './tmpdirs';
import { ContentTable } from '../src/core/content-table';
import { recentLogs } from '../src/log';
import type { PlayerDoc } from '../src/persist/playerstore';

const HERE = import.meta.dirname, MW = process.env.OMW_MWDATA ?? resolve(HERE, '../../play/mwdata');
const OUT = process.env.OMW_PROBE_OUT ?? resolve(HERE, '../../docs/sp-with-friends/old-records-two-logins.md');
const ONLY = process.env.OMW_PROBE_ONLY?.toLowerCase().split(',');
const WORKERS = 6;
type Row = { stage: string; repairs: string[]; acts: string[]; facts: string[]; second: string[] };

const tool = async (n: string): Promise<any> => await import(`../tools/${n}.mjs` as string);
const quest = (s: string): string => s.slice(0, s.lastIndexOf(':'));
const index = (s: string): number => Number(s.slice(s.lastIndexOf(':') + 1));
/** What a login changes by itself. */
const lasting = (doc: unknown): Record<string, unknown> => {
  const { positions: _p, lastSeen: _l, created: _c, online: _o, playMs: _m, savedAt: _s, ...rest } = structuredClone(doc) as Record<string, unknown>;
  return rest;
};
const factsOf = (doc: Record<string, unknown>): string[] => Object.values((doc['facts'] ?? {}) as Record<string, Record<string, { t: string }>>)
  .flatMap((m) => Object.values(m).map((f) => f.t)).sort();
const counted = (names: string[]): string => [...new Set(names)].map((n) => { const k = names.filter((x) => x === n).length; return k > 1 ? `${n} x${k}` : n; }).join(', ');

test('a record of the live build at every quest stage: the second login changes nothing', { timeout: 1_800_000, skip: !existsSync(`${MW}/Morrowind.esm`) && 'no retail files' }, async () => {
  const tables = process.env.OMW_TABLES ?? tmpDir('omw-oldrec-');
  if (!process.env.OMW_TABLES) execFileSync(process.execPath, [resolve(HERE, '../tools/scan-quests.mjs'), '--out-dir', tables, '--data-dir', MW], { stdio: 'ignore' });
  const d = await tool('dialogue-filter');
  const w = new HostileWorld({ db: d.loadDialogue((await tool('content-args')).defaultContentList(MW)), answer: d.answer } as unknown as Tools, tables,
    { sharing: { scriptClasses: true }, persist: { progressFlushMs: 200, stuckRepair: 'apply' } });
  await w.start();
  const et = (await ContentTable.load(w.dataDir, tables, { personalDayCounters: true } as never)).effectTables!;
  const written = [...et.stageWriters.keys()];
  const stages = [...new Set([...et.stageEnables.keys(), ...et.stageActs.keys(), ...written])].filter((s) => !ONLY || ONLY.includes(quest(s)));
  const steps = (s: string): number[] => written.filter((x) => quest(x) === quest(s)).map(index).filter((i) => i <= index(s)).sort((a, b) => a - b);
  const rows: Row[] = [], errors: string[] = [], todo = [...stages], ps = w.server.playerStore;

  await Promise.all(Array.from({ length: WORKERS }, async (_, n) => {
    const u = new Soul(w, `Probe${String.fromCharCode(65 + n)}`);
    await u.create('Balmora, Caius Cosades\' House');
    const base = structuredClone(ps.getCached(u.charId)) as unknown as Record<string, unknown>;
    const login = async (): Promise<Record<string, unknown>> => { await u.back(false); await nap(120); await u.settle(); await nap(80); return lasting(ps.getCached(u.charId)); };
    const said = (event: string, since: number): Record<string, unknown>[] => (recentLogs(2000, event) as unknown as (Record<string, unknown> & { ts: number | string })[])
      .filter((e) => e['charId'] === u.charId && new Date(e.ts).getTime() >= since);
    const repairs = (since: number): string[] => said('players.stuck_repair', since).flatMap((e) => ((e['repairs'] ?? []) as { finding: number; what: string }[]).map((r) => `${r.finding}: ${r.what}`));
    const acts = (since: number): string[] => said('phase.stage_act', since).map((e) => String(e['op']));
    for (let s = todo.shift(); s; s = todo.shift()) {
      try {
        await u.gone(); await nap(150);
        const stored = await ps.get(u.charId) as PlayerDoc;
        for (const [cell, m] of Object.entries(stored.facts ?? {})) for (const ref of Object.keys(m)) w.server.phaseFacts.clear(u.charId, cell, ref);
        if (factsOf(ps.getCached(u.charId) as never).length) errors.push(`${s}: facts of the stage before were left`);
        ps.update(u.charId, (doc) => {
          const at = doc as unknown as Record<string, unknown>, { facts: _f, ...clean } = structuredClone(base);
          for (const k of Object.keys(at)) if (!(k in base) && k !== 'facts') delete at[k];
          Object.assign(at, clean, { journal: { [quest(s!)]: index(s!) }, journalLog: steps(s!).map((i) => ({ q: quest(s!), i, d: 1, m: 7, dm: 16 })) });
        }, 'now');
        let since = Date.now();
        const one = await login();
        const row: Row = { stage: s, repairs: repairs(since), acts: acts(since), facts: factsOf(one), second: [] };
        await u.gone(); await nap(150);
        since = Date.now();
        const two = await login();
        for (const k of new Set([...Object.keys(one), ...Object.keys(two)])) if (!isDeepStrictEqual(one[k], two[k])) row.second.push(`field ${k}`);
        row.second.push(...repairs(since).map((r) => `repair ${r}`), ...acts(since).map((a) => `placing ${a}`));
        rows.push(row);
      } catch (e) {
        errors.push(`${s}: ${String(e).slice(0, 200)}`);
        try { await u.back(false); } catch { /* the next stage tries again */ }
      }
    }
    await u.gone();
  }));
  await w.stop();

  rows.sort((a, b) => quest(a.stage).localeCompare(quest(b.stage)) || index(a.stage) - index(b.stage));
  const did = rows.filter((r) => r.repairs.length || r.acts.length || r.facts.length || r.second.length), twice = rows.filter((r) => r.second.length);
  const quiet = new Map<string, number[]>();
  for (const r of rows) if (!did.includes(r)) quiet.set(quest(r.stage), [...(quiet.get(quest(r.stage)) ?? []), index(r.stage)]);
  const cell = (x: string[]): string => counted(x).replaceAll('|', '/') || '-';
  writeFileSync(OUT, `# Records of the live build: two logins at every quest stage

Written by \`server/test/oldrecords.probe.ts\` on ${new Date().toISOString().slice(0, 10)}; do not edit it by hand. To make it again on another head, in \`server/\`:
\`OMW_TESTS_WAIT=1800 ../ci/capped.sh 4 -- npx tsx --test test/oldrecords.probe.ts\`

**What is tried.** For each stage that a line or a script of the three game files writes: a character whose journal stands there, with
the log up to it and without any fact, as a record can be that was written before the repairs existed. It logs in, leaves, and logs in again, on a
real server with the retail tables, login repairs and script classes on. The page is a scripted one: what the game's own scripts do on a page is not tried.
Every record holds one quest and nothing else.

**Result.** ${rows.length} of ${stages.length} stages ran, ${errors.length} failed to run. The first login repaired or placed something at ${did.length} of them.
**The second login changed something at ${twice.length}.**

| stage | repairs at the first login (finding: what) | placed late | facts after it | second login |
|---|---|---|---|---|
${did.map((r) => `| ${r.stage} | ${cell(r.repairs)} | ${cell(r.acts)} | ${cell(r.facts)} | ${r.second.length ? `**${cell(r.second)}**` : 'nothing'} |`).join('\n')}

Nothing to do at either login, ${rows.length - did.length} stages of these quests: ${[...quiet.keys()].join(', ')}.
${errors.length ? `\nNot run:\n${errors.map((e) => `- ${e}`).join('\n')}\n` : ''}`);
  assert.deepEqual(errors, []);
  assert.equal(rows.length, stages.length);
  assert.deepEqual(twice.map((r) => `${r.stage}: ${counted(r.second)}`), [], 'a second login does nothing again');
});
