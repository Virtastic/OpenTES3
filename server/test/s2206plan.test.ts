// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2206 (findings 1700 and 1697): a series passes only when a report met the gap and nothing was undone; its spy on a made page; its
// hook; the retail things it stands on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR } from './esmfacts';
import { srcMatch } from './srcassert';

const FILE = join(SCEN_DIR, 's2206-a-repair-is-not-undone.mjs');
const opts = { skip: !existsSync(FILE) };
interface Round { want: number; early: number | null; late: number | null; met: boolean }
interface Plan {
  judgeSeries(r: Round[], record: number | null, o?: object): void; met(o: object): boolean; waitFor(last: number, now: number): number; spy(w: object): number;
  ROUNDS: number; MEET: number; REPAIR: { from: number; step: number }; CHARGE: { from: number; step: number }; FULL: { cuirass: number; robe: number };
  STAR_CHARGE: number; CUIRASS: string; HAMMER: string; ROBE: string; GEM: string; STAR: string; SMALL: string; GREAT: string; LEAD_MS: number;
}
const plan = async () => await import(FILE) as Plan;

test('s2206: a series that held passes; one undone, a gap never met and another record do not', opts, async () => {
  const p = await plan();
  const good: Round[] = [1, 2, 3, 4].map((i) => ({ want: i * 100, early: i * 100, late: i * 100 + 0.4, met: i > 1 }));
  p.judgeSeries(good, 400);
  const but = (i: number, o: object) => good.map((r, k) => (k === i ? { ...r, ...o } : r));
  assert.throws(() => p.judgeSeries(but(2, { late: 200 }), 400), /undone 1 of 4 times: 300 was 300 at once and 200 after 6 s \(met\)/);
  assert.throws(() => p.judgeSeries(but(0, { early: null }), 400), /undone 1/);
  assert.throws(() => p.judgeSeries(but(3, { met: false }), 400), /2 times in 4, 3 are needed: nothing was tested/);
  assert.throws(() => p.judgeSeries(good, 300), /the server's record has 300/);
  assert.throws(() => p.judgeSeries(good, null), /the server's record has null/);
});

test('s2206: met is a report after the change and before its declaration', opts, async () => {
  const p = await plan(), at = { asked: 1000, from: 1100 };
  assert.equal(p.met({ ...at, reports: [900, 1500], declared: [400, 2400] }), true);
  assert.equal(p.met({ ...at, reports: [1500], declared: [1300, 3300] }), false, 'declared first');
  assert.equal(p.met({ ...at, reports: [1500], declared: [1050, 3050] }), false, 'nobody knows whether that one had it');
  assert.equal(p.met({ ...at, reports: [1050], declared: [2400] }), false, 'the report may have come before the change');
  assert.equal(p.met({ ...at, reports: [1500], declared: [] }), false);
  assert.equal(p.waitFor(1000, 1600), 2000 - 600 - p.LEAD_MS);
  assert.equal(p.waitFor(1000, 2900), 2000 * 2 - 1900 - p.LEAD_MS);
});

test('s2206: the spy notes a report and a declaration, and nothing else', opts, async () => {
  const p = await plan();
  let tick = () => {}, now = 5;
  class WebSocket { sent: unknown[] = []; send(d: unknown) { this.sent.push(d); return 7; } }
  const w: Record<string, any> = { WebSocket, performance: { now: () => now }, setInterval: (f: () => void) => { tick = f; }, omw: { state: {} } };
  p.spy(w); p.spy(w);
  const frame = (name: string) => Uint8Array.from([1, 1, 0, 0, 0, 0, name.length, ...Buffer.from(name), 9, 9]);
  const s = new WebSocket();
  tick();
  w['omw'].state.selfItemStates = 'false'; now = 10; tick(); tick();
  now = 20;
  assert.equal(s.send(frame('PlayerInventory')), 7);
  s.send(frame('PlayerInventoryX')); s.send('PlayerInventory'); s.send(new Uint8Array(3));
  s.send(frame('PlayerInventory').buffer);
  assert.deepEqual({ ...w['__s2206'] }, { reports: [10], declared: [20, 20], star: [] });
  assert.equal(s.sent.length, 5);
});

test('s2206: the hooks are there, in the regions a release leaves out; the frame and the mirror are the ones the spy reads', opts, () => {
  const lua = (f: string) => join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', f);
  if (!existsSync(lua('player.lua'))) return;
  for (const [file, words] of [['player.lua', ["'^mendone:", "'^rechargeone:"]], ['global.lua', ['mpTestMend = ', 'mpTestRecharge = ']]] as const) {
    let inTest = false;
    const kept: string[] = [], out: string[] = [];
    for (const l of readFileSync(lua(file), 'utf8').split('\n')) {
      if (/^[ \t]*-- @testhook begin/.test(l)) inTest = true;
      (inTest ? out : kept).push(l);
      if (/^[ \t]*-- @testhook end/.test(l)) inTest = false;
    }
    for (const w of words) assert.ok(out.join('\n').includes(w) && !kept.join('\n').includes(w), `${file}: ${w}`);
  }
  assert.ok(readFileSync(lua('player.lua'), 'utf8').includes("mp.set('selfItemStates', tostring(data and data.any == true))"));
  assert.ok(readFileSync(lua('global.lua'), 'utf8').includes("mp.sendEvent('PlayerInventory', {"));
  assert.ok(readFileSync(lua('avatars.lua'), 'utf8').includes('local AVATAR_ITEMSTATES_EVERY = 2.0'));
  srcMatch(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8'), /\n\| s2206 \| s2206-a-repair-is-not-undone\.mjs \|/);
});

test('s2206: the things and the souls in the retail game, and room for every round', { skip: opts.skip || !MW }, async () => {
  const p = await plan(), { readRecords, sub, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs'));
  const seen: Record<string, number | string> = {};
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) {
    if (!['ARMO', 'REPA', 'CLOT', 'ENCH', 'MISC', 'CREA'].includes(r.type)) continue;
    const id = zstr(sub(r, 'NAME')).toLowerCase();
    if (r.type === 'ARMO' && id === p.CUIRASS) seen['cuirass'] = sub(r, 'AODT')!.readInt32LE(12);
    if (r.type === 'REPA' && id === p.HAMMER) seen['uses'] = sub(r, 'RIDT')!.readInt32LE(8);
    if (r.type === 'CLOT' && id === p.ROBE) seen['ench'] = zstr(sub(r, 'ENAM')).toLowerCase();
    if (r.type === 'ENCH' && id === 'flameguard_en') seen['charge'] = sub(r, 'ENDT')!.readInt32LE(8);
    if (r.type === 'MISC' && (id === p.GEM || id === p.STAR)) seen[id] = 1;
    if (r.type === 'CREA' && (id === p.SMALL || id === p.GREAT)) seen[id] = 1;
  }
  assert.deepEqual([seen['cuirass'], seen['ench'], seen['charge']], [p.FULL.cuirass, 'flameguard_en', p.FULL.robe]);
  for (const id of [p.GEM, p.STAR, p.SMALL, p.GREAT]) assert.equal(seen[id], 1, id);
  assert.ok(Number(seen['uses']) > p.ROUNDS, `the hammer has ${seen['uses']} uses`);
  assert.ok(p.REPAIR.from + p.REPAIR.step * p.ROUNDS < p.FULL.cuirass - 100, 'worn still after the last repair, for the one without a cause');
  assert.ok(p.CHARGE.from + p.CHARGE.step * p.ROUNDS < p.STAR_CHARGE - 10 && p.STAR_CHARGE < p.FULL.robe - 3, 'the robe is never full: it is what makes the body report every 2 s');
});
