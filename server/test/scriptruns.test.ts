// OT3-451 (mwscript #13, the OT3-440 census): the sim peer's causer-less script runs, filed by
// the scanner's class; a script the scanner calls unreferenced that runs anyway is counted apart.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Quests } from '../src/core/quests';
import { ContentTable } from '../src/core/content-table';
import { metrics, resetMetrics } from '../src/metrics';
import type { Player, Roster } from '../src/core/players';

function fake(id: number, system = false): Player {
  return { id, name: `P${id}`, accountKey: `p${id}`, charId: `p${id}`, inWorld: true, cellKey: '0,0', system,
    peer: { sendEvent: () => {} } } as unknown as Player;
}
const got = (event: string, by: 'script' | 'why', id: string) => metrics.census.get(event, by, id) ?? 0;

test('content table: the census class of each script, whatever [sharing] scriptClasses says', () => {
  const t = ContentTable.defaults();
  t.setScriptClasses({
    Lonely: { run: 'both', why: ['unreferenced'] },
    Drip: { run: 'both', why: ['ambient'] },
    Forced: { run: 'both', why: ['override', 'reads-player'] },
    Gate: { run: 'world', why: ['world-only'] },
    Quest: { run: 'client', why: ['reads-player'] },
  });
  assert.equal(t.censusClassOf('lonely'), 'unreferenced');
  assert.equal(t.censusClassOf('DRIP'), 'ambient');
  assert.equal(t.censusClassOf('forced'), 'both');
  assert.equal(t.censusClassOf('gate'), 'world');
  assert.equal(t.censusClassOf('quest'), 'client');
  assert.equal(t.censusClassOf('nothere'), undefined);
});

test('PeerScriptRuns: counted per script and class; unreferenced runs apart, one warn per id; peers only', () => {
  resetMetrics();
  const t = ContentTable.defaults();
  t.setScriptClasses({ lonely: { run: 'both', why: ['unreferenced'] }, gate: { run: 'world', why: ['world-only'] }, quest: { run: 'client', why: ['reads-player'] } });
  const players = new Map<number, Player>();
  const roster = { get: (id: number) => players.get(id), inWorld: () => [...players.values()] } as unknown as Roster;
  const peerP = fake(99, true), a = fake(1);
  players.set(99, peerP); players.set(1, a);
  const q = new Quests({ roster, scriptCensusClass: (id: string) => t.censusClassOf(id) } as unknown as ConstructorParameters<typeof Quests>[0]);
  const ev = (runs: unknown) => new Map<unknown, unknown>([['runs', runs]]) as never;

  assert.equal(q.handleEvent(peerP, 'PeerScriptRuns', ev(new Map<unknown, unknown>([['Lonely', 3], ['gate', 600], ['quest', 2], ['mystery', 1], ['BILL_TT_Bulfim_gra-Shugharz', 4]]))), true);
  assert.equal(got('peer_script_ran', 'script', 'gate'), 600);
  assert.equal(got('peer_script_ran', 'why', 'world'), 600);
  assert.equal(got('peer_script_ran', 'why', 'client'), 2);
  assert.equal(got('peer_script_ran', 'why', 'unclassified'), 5);
  assert.equal(got('peer_script_ran', 'script', 'bill_tt_bulfim_gra-shugharz'), 4);
  assert.equal(got('unreferenced_ran', 'script', 'lonely'), 3);
  assert.equal(got('unreferenced_ran', 'script', 'gate'), 0);

  // Bad rows are skipped one by one; a human cannot report; an oversized report is dropped whole.
  q.handleEvent(peerP, 'PeerScriptRuns', ev(new Map<unknown, unknown>([['lonely', 2], ['gate', -1], ['quest', 1.5], ['bad;id', 4], [7, 1]])));
  assert.equal(got('unreferenced_ran', 'script', 'lonely'), 5);
  assert.equal(got('peer_script_ran', 'script', 'gate'), 600);
  assert.equal(got('peer_script_ran', 'why', 'client'), 2);
  q.handleEvent(a, 'PeerScriptRuns', ev(new Map<unknown, unknown>([['lonely', 9]])));
  assert.equal(got('unreferenced_ran', 'script', 'lonely'), 5);
  const big = new Map<unknown, unknown>();
  for (let i = 0; i < 513; i++) big.set(`s${i}`, 1);
  q.handleEvent(peerP, 'PeerScriptRuns', ev(big));
  assert.equal(got('peer_script_ran', 'script', 's0'), 0);
  assert.equal(q.handleEvent(peerP, 'PeerScriptRuns', ev('nope')), true);
});
