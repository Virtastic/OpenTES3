// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-440: the effect census. A counter per script id and per cell for causer-less peer effects,
// unexpected client effects, fork refusals and capped phases; the label space stays bounded
// (top N ids, the rest "other"); tools/census-export.mjs ranks a scrape or a log.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Census, MAX_CENSUS_ID, census, metrics, renderMetrics, resetMetrics } from '../src/metrics';
import { PhaseCapture, type CaptureEvent } from '../src/phase/capture';
import { EffectCheck, buildEffectTables } from '../src/phase/effectcheck';
import { PhaseBudget, DEFAULT_PHASE_CAPS } from '../src/phase/budget';
import { PhaseForks, type ForkDeps } from '../src/phase/fork';
import type { CellFacts } from '../src/phase/facts';
// @ts-ignore -- a plain .mjs tool, no types
import { parseCensus, rank, subtract, formatTable, censusId } from '../tools/census-export.mjs';
import { tmpDataDir } from './helpers';

const CELL = 'Balmora, Guild of Mages';
const PHASED = 'c:100:1';
const PLAIN = 'c:200:1';
const got = (event: string, by: 'script' | 'cell' | 'record' | 'why', id: unknown) => metrics.census.get(event, by, id) ?? 0;

function capture(mode: 'drop' | 'hold') {
  let t = 1000;
  const applied: string[] = [];
  const cap = new PhaseCapture({
    isPhaseRef: (_c, r) => r === PHASED,
    facts: () => undefined,
    writeFacts: () => true,
    now: () => t,
    windowMs: 20,
    peerUnattributed: () => mode,
  });
  const peer = (kind: CaptureEvent['kind'], o: Partial<CaptureEvent> = {}): CaptureEvent =>
    ({ kind, origin: 'object', cellKey: CELL, refKey: PHASED, args: {}, fromId: 9, system: true, ...o });
  return { cap, peer, applied, tick: (ms: number) => { t += ms; } };
}

test('Census: a counter per id, lowercased and cut; ids beyond the top are summed as "other"', () => {
  const c = new Census('t_census_total', 'h', 3, 5);
  for (let i = 0; i < 4; i++) c.add('e', 'script', 'ThirskRubble');
  c.add('e', 'script', 'b', 2);
  c.add('e', 'script', 'a', 2);
  c.add('e', 'script', 'd');
  c.add('e', 'script', undefined);
  assert.equal(c.get('e', 'script', 'thirskrubble'), 4, 'ids are case-folded');
  assert.equal(c.get('e', 'script', undefined), 1, 'no id is the row "none"');
  assert.deepEqual(c.rows(), [
    { event: 'e', by: 'script', id: 'thirskrubble', n: 4 },
    { event: 'e', by: 'script', id: 'a', n: 2 },
    { event: 'e', by: 'script', id: 'b', n: 2 },
    { event: 'e', by: 'script', id: 'other', n: 2 },
  ], 'top 3 by count (ties by id), then the rest');
  c.add('e', 'script', 'sixth', 7);
  assert.equal(c.get('e', 'script', 'sixth'), undefined, 'past maxTracked a new id is not remembered');
  assert.equal(c.rows().find((r) => r.id === 'other')!.n, 9, '...but still counted');
  c.add('e', 'cell', 'other');
  assert.equal(c.get('e', 'cell', '_other'), 1, 'a real id "other" cannot pose as the rest');
  c.add('e', 'cell', 'X'.repeat(500));
  assert.equal(c.get('e', 'cell', 'x'.repeat(MAX_CENSUS_ID)), 1, 'a long id is cut');
  c.add('e', 'cell', 'bad', -1);
  c.add('e', 'cell', 'bad', NaN);
  assert.equal(c.get('e', 'cell', 'bad'), undefined);
  const total = (text: string) => text.split('\n').filter((l) => l.startsWith('t_census_total{')).length;
  assert.equal(total(c.toText()), 4 + 2, 'series: (top 3 + other) for script, 2 for cell');
  srcMatch(c.toText(), /t_census_total\{by="script",event="e",id="thirskrubble"\} 4/);
});

test('Census: the registered metric never renders more than 200 ids + "other" per (event, by)', () => {
  resetMetrics();
  for (let i = 0; i < 450; i++) census('peer_dropped', { script: `s${i}`, cell: CELL }, i + 1);
  const lines = renderMetrics().split('\n').filter((l) => l.startsWith('omwmp_census_total{') && l.includes('by="script"'));
  assert.equal(lines.length, 201);
  assert.ok(lines.some((l) => l.includes('id="s449"')), 'the busiest id is named');
  assert.ok(!lines.some((l) => l.includes('id="s0"')), 'the quietest is not');
  const other = Number(lines.find((l) => l.includes('id="other"'))!.split(' ').pop());
  assert.equal(other, (250 * 251) / 2, 'the 250 quietest ids are summed');
  assert.equal(got('peer_dropped', 'cell', CELL), (450 * 451) / 2);
});

test('capture: a causer-less peer effect is counted under its script and its cell, whatever became of it', async () => {
  resetMetrics();
  const d = capture('drop');
  assert.equal(d.cap.capture(d.peer('disable', { script: 'ThirskRubble' }), () => d.applied.push('x')), 'dropped');
  assert.equal(d.cap.capture(d.peer('enable', { script: 'thirskrubble' }), () => d.applied.push('x')), 'dropped');
  assert.equal(d.cap.capture(d.peer('lock', { args: { level: 50 } }), () => d.applied.push('x')), 'dropped');
  assert.equal(got('peer_dropped', 'script', 'thirskrubble'), 2);
  assert.equal(got('peer_dropped', 'script', undefined), 1, 'a report naming no script is the row "none"');
  assert.equal(got('peer_dropped', 'cell', CELL), 3);
  assert.deepEqual(d.applied, [], 'no behaviour change: still dropped');

  // A ScriptEffect nobody was named for (no world path).
  assert.equal(d.cap.capture(d.peer('disable', { origin: 'effect', script: 'detritusScript' })), 'world');
  assert.equal(got('effect_unattributed', 'script', 'detritusscript'), 1);

  // A ref no quest table lists: the shared world at once.
  assert.equal(d.cap.capture(d.peer('disable', { refKey: PLAIN, script: 'barassScript' }), () => d.applied.push('x')), 'world');
  assert.equal(got('peer_nonphase', 'script', 'barassscript'), 1);
  assert.equal(got('peer_nonphase', 'cell', CELL), 1);
  assert.equal(d.cap.capture(d.peer('disable', { refKey: PLAIN, system: false, causerCharId: 'A' })), 'world');
  assert.equal(d.cap.capture(d.peer('disable', { refKey: PLAIN, causerCharId: 'A' })), 'world');
  assert.equal(d.cap.capture(d.peer('move', { refKey: PLAIN })), 'world');
  assert.equal(d.cap.capture(d.peer('death', { refKey: PLAIN })), 'world');
  assert.equal(got('peer_nonphase', 'cell', CELL), 1, 'a human, an attributed effect, a move and a death are not census rows');

  // hold mode: counted when it reaches the world.
  const h = capture('hold');
  assert.equal(h.cap.capture(h.peer('disable', { script: 'worldClock' }), () => h.applied.push('applied')), 'held');
  assert.equal(got('peer_world', 'script', 'worldclock'), 0);
  h.tick(50);
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(h.applied, ['applied']);
  assert.equal(got('peer_world', 'script', 'worldclock'), 1);
  assert.equal(got('peer_world', 'cell', CELL), 1);
  h.cap.close();
});

test('effectcheck: an unexpected client effect is counted by script, cell and target record', () => {
  resetMetrics();
  const tables = buildEffectTables({ stages: { 'q:10': [{ op: 'disable', target: 'ashamanu' }] } }, { q: { stages: [10] } });
  const ec = new EffectCheck({ mode: 'observe', allow: [], tables: () => tables, refId: (_c, r) => (r === 'c:2:0' ? 'Mod_NPC' : 'ashamanu'), journal: () => ({}) });
  const ev = (refKey: string, script?: string): CaptureEvent =>
    ({ kind: 'disable', origin: 'effect', cellKey: CELL, refKey, args: {}, fromId: 1, system: false, causerCharId: 'A', ...(script ? { script } : {}) });
  assert.equal(ec.check(ev('c:2:0', 'ModScript'), 'A'), 'ok', 'observe: applied anyway');
  assert.equal(ec.check(ev('c:2:0', 'modscript'), 'A'), 'ok');
  assert.equal(ec.check(ev('c:1:0', 'fine'), 'A'), 'ok');
  assert.equal(got('effect_unexpected', 'script', 'modscript'), 2);
  assert.equal(got('effect_unexpected', 'record', 'mod_npc'), 2);
  assert.equal(got('effect_unexpected', 'cell', CELL), 2);
  assert.equal(got('effect_unexpected', 'script', 'fine'), 0, 'a known effect is not a census row');
});

test('budget: a capped phase is counted by cell, with the players near it', () => {
  resetMetrics();
  const b = new PhaseBudget({ ...DEFAULT_PHASE_CAPS, perCell: 1 }, { regionOf: () => 'r', now: () => 0 });
  const demand = new Map([[CELL, new Map([['K1', { near: 2, online: 2 }], ['K2', { near: 1, online: 1 }], ['K3', { near: 1, online: 1 }]])]]);
  b.reconcile(demand);
  assert.equal(b.cappedTotal, 2);
  assert.equal(got('phase_capped', 'cell', CELL), 2);
  assert.equal(got('phase_capped_players', 'cell', CELL), 2);
  assert.equal(metrics.phaseCappedPlayersTotal.get(), 2);
  b.reconcile(demand);
  assert.equal(got('phase_capped', 'cell', CELL), 2, 'a key that stays capped is counted once');
});

test('fork: a refused fork is counted by reason, cell and record', () => {
  resetMetrics();
  const facts = new Map<string, Record<string, CellFacts>>();
  let room = false;
  const deps: ForkDeps = {
    player: (id) => (id === 1 ? { id: 1, charId: 'B', cellKey: CELL } : undefined),
    online: () => [],
    facts: (c, cell) => facts.get(c)?.[cell],
    allFacts: (c) => facts.get(c),
    writeFacts: () => true,
    keyOf: () => 'K', wantedKeyOf: () => 'K',
    hasRoom: () => room,
    requestVariant: () => ({ ok: false, reason: 'cell_full' }),
    retireVariant: () => true,
    variantState: () => undefined,
    isStory: () => false,
    licensed: () => true,
  };
  const forks = new PhaseForks(deps);
  const req = { cellKey: CELL, refKey: 'c:50:1', recordId: 'Fargoth', playerId: 1 };
  assert.equal(forks.request(req), 'capped');
  room = true;
  assert.equal(forks.request(req), 'capped');
  assert.equal(got('fork_refused', 'why', 'budget'), 1);
  assert.equal(got('fork_refused', 'why', 'cell_full'), 1);
  assert.equal(got('fork_refused', 'cell', CELL), 2);
  assert.equal(got('fork_refused', 'record', 'fargoth'), 2);
  assert.equal(metrics.phaseForks.get({ result: 'capped' }), 2, 'the existing counter is unchanged');
});

test('export: a scrape is ranked most first, ties by id, "other" last; a baseline is subtracted', () => {
  resetMetrics();
  census('peer_dropped', { script: 'thirskrubble', cell: 'a' }, 5);
  census('peer_world', { script: 'thirskrubble', cell: 'a' }, 2);
  census('peer_dropped', { script: 'zeta', cell: 'b' }, 3);
  census('effect_unexpected', { script: 'alpha', cell: 'b', record: 'r"1' }, 3);
  census('peer_dropped', { script: undefined, cell: 'b' }, 1);
  const older = renderMetrics();
  const rows = parseCensus(older);
  assert.deepEqual(rank(rows, 'script').map((r: { rank: number; id: string; total: number }) => [r.rank, r.id, r.total]),
    [[1, 'thirskrubble', 7], [2, 'alpha', 3], [3, 'zeta', 3], [4, 'none', 1]]);
  assert.deepEqual(rank(rows, 'script')[0].events, { peer_dropped: 5, peer_world: 2 });
  assert.deepEqual(rank(rows, 'cell').map((r: { id: string; total: number }) => [r.id, r.total]), [['a', 7], ['b', 7]]);
  assert.deepEqual(rank(rows, 'record').map((r: { id: string }) => r.id), ['r"1'], 'an escaped label value survives');
  assert.deepEqual(rank(rows, 'script', { event: 'peer_dropped' }).map((r: { id: string }) => r.id), ['thirskrubble', 'zeta', 'none']);
  assert.deepEqual(rank(rows, 'script', { top: 1 }).map((r: { rank: number; id: string; total: number }) => [r.rank, r.id, r.total]),
    [[1, 'thirskrubble', 7], [0, 'other', 7]], '--top folds the rest into "other"');

  census('peer_dropped', { script: 'zeta', cell: 'b' }, 10);
  const delta = subtract(parseCensus(renderMetrics()), rows);
  assert.deepEqual(rank(delta, 'script').map((r: { id: string; total: number }) => [r.id, r.total]), [['zeta', 10]]);

  const table = formatTable('script', rank(rows, 'script'));
  const lines = table.trimEnd().split('\n');
  srcMatch(lines[0]!, /^#\s+script\s+total\s+effect_unexpected\s+peer_dropped\s+peer_world$/);
  srcMatch(lines[2]!, /^1\s+thirskrubble\s+7\s+0\s+5\s+2$/);
  assert.equal(censusId('  ThirskRubble '), 'thirskrubble');
});

test('export: a log file gives the same ranking; the CLI prints it', () => {
  const L = (event: string, f: Record<string, unknown>) => JSON.stringify({ ts: 't', level: 'info', event, ...f });
  const log = [
    L('phase.peer_unattributed_dropped', { kind: 'disable', cellKey: 'A', refKey: 'c:1:1', script: 'ThirskRubble' }),
    'openmw-mp-1  | ' + L('phase.peer_unattributed_dropped', { kind: 'enable', cellKey: 'A', refKey: 'c:1:1', script: 'thirskrubble' }),
    L('phase.world_unattributed', { kind: 'disable', cellKey: 'B', refKey: 'c:2:1', script: null }),
    L('phase.capture_unattributed', { kind: 'kill', cellKey: 'B', refKey: 'c:2:1', script: 'detritusscript' }),
    L('phase.effect_unexpected', { charId: 'x', kind: 'disable', target: 'mod_npc', cellKey: 'B', refKey: 'c:3:1', script: 'modscript', mode: 'observe' }),
    L('phase.fork_capped', { cellKey: 'B', refKey: 'c:4:1', attacker: 3, why: 'budget' }),
    L('phase.capped', { cellKey: 'B', key: 'K', players: 3, region: 'r', suppressed: 4 }),
    L('player.join', { name: 'someone' }),
    'not json at all {',
  ].join('\n');
  const rows = parseCensus(log);
  assert.deepEqual(rank(rows, 'script').map((r: { id: string; total: number }) => [r.id, r.total]),
    [['thirskrubble', 2], ['detritusscript', 1], ['modscript', 1], ['none', 1]]);
  assert.deepEqual(rank(rows, 'why').map((r: { id: string; total: number }) => [r.id, r.total]), [['budget', 1]]);
  assert.deepEqual(rank(rows, 'record').map((r: { id: string }) => r.id), ['mod_npc']);
  const cells = rank(rows, 'cell');
  assert.deepEqual(cells.map((r: { id: string }) => r.id), ['b', 'a', 'other']);
  assert.deepEqual(cells[0].events, { peer_world: 1, effect_unattributed: 1, effect_unexpected: 1, fork_refused: 1, phase_capped: 1, phase_capped_players: 3 });
  assert.deepEqual(cells[2].events, { phase_capped: 4 }, 'the phase.capped lines the rate limit skipped');

  const file = join(tmpDataDir(), 'server.log');
  writeFileSync(file, log);
  const out = execFileSync(process.execPath, ['tools/census-export.mjs', '--by', 'script', '--top', '2', file], { encoding: 'utf8' });
  const lines = out.trimEnd().split('\n');
  assert.equal(lines.length, 5, 'header, rule, 2 ranked rows, other');
  srcMatch(lines[2]!, /^1\s+thirskrubble\s+2\b/);
  srcMatch(lines[4]!, /^\s+other\s+2\b/);
  const json = JSON.parse(execFileSync(process.execPath, ['tools/census-export.mjs', '--json', '--event', 'fork_refused', file], { encoding: 'utf8' }));
  assert.deepEqual(json.why, [{ rank: 1, id: 'budget', total: 1, events: { fork_refused: 1 } }]);
  assert.deepEqual(json.script, []);
});
