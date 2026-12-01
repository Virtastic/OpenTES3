// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1050, OT3-1051: s1450-s1454 are table-driven (wasm-build/mp-scenarios/_tribplay.mjs): every step
// names an NPC, a cell, a position, the INFO ids it expects and the stage or items it pays. A wrong
// one would fail a harness run after an hour of baking. This pins, without a browser: each scenario's
// shape and JOURNEY.md row, the _tribplay anchors, and on the retail masters (skipped without them)
// every step of every table: the INFO is in its topic, spoken by the NPC, filtered on the choice it
// is clicked with, writes the stage the step waits for and pays the items it claims; the NPC stands
// in the step's cell; each cell has a once-placed anchor static.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DIR } from './sideplan';

type Step = { q?: string; stage?: number; npc?: string; kill?: string; cell?: string; at?: number[]; talk?: [string | number, string][]; pre?: { quest?: [string, number]; gvar?: [string, number]; item?: [string, number]; disp?: [string, number] }[]; gets?: string[]; soft?: boolean };
const IDS: Record<string, string[]> = {
  s1450: ['BLADE'],
  s1451: ['SHRINE', 'MAZED', 'CHAMPION_A', 'CHAMPION_B', 'SHOWPOWER'],
  s1452: ['GUARD', 'PEOPLE', 'TEMPLE', 'CONSPIRACY_A', 'CONSPIRACY_B', 'JOURNALIST'],
  s1453: ['SET_X', 'SET_Y'],
  s1454: ['DONATE_RING', 'SELL_RING', 'SELL_STAFF', 'DONATE_STAFF'],
};

test('s1450-s1454: one scenario each, on _tribplay, documented in JOURNEY.md', () => {
  for (const id of Object.keys(IDS)) {
    const file = scenarioFile(id);
    if (skipWithout(file)) continue;
    const s = readFileSync(file!, 'utf8');
    assert.match(s, /export const managedPeer = true/, id);
    assert.match(s, /playTwo\(ctx, \{/, id);
    assert.match(journeyText(), journeyRow(id), `JOURNEY.md has the ${id} row`);
  }
});

test('_tribplay: every anchor the tables need is declared', async () => {
  if (skipWithout(scenarioFile('s1450'))) return;
  const { ANCH } = await import(pathToFileURL(join(DIR, '_tribplay.mjs')).href) as { ANCH: Record<string, string> };
  for (const id of Object.keys(IDS)) {
    if (!scenarioFile(id)) continue;
    const m = await scenarioExports(scenarioFile(id)!);
    for (const name of IDS[id]!) for (const st of [m[name]].flat() as Step[]) {
      if (st.cell) assert.ok(ANCH[st.cell], `${id} ${name}: no anchor for "${st.cell}"`);
    }
    if (m.START) assert.ok(ANCH[String(m.START).toLowerCase()], `${id}: no anchor for the start cell ${m.START}`);
  }
});

for (const id of Object.keys(IDS)) {
  test(`${id} on the retail masters: every step's INFOs, speakers, stages, items and cells`, { skip: scenarioFile(id) ? retailSkip(scenarioFile(id)) : 'scenario not in this commit' }, async () => {
    const { db } = await retail();
    const { ANCH } = await import(pathToFileURL(join(DIR, '_tribplay.mjs')).href) as { ANCH: Record<string, string> };
    const m = await scenarioExports(scenarioFile(id)!);
    const any = (infoId: string) => { for (const [topic, d] of db.dials) { const i = d.infos.get(infoId); if (i) return { topic, i }; } return undefined; };
    for (const name of IDS[id]!) for (const st of [m[name]].flat() as Step[]) {
      const tag = `${id} ${name} ${st.q ?? ''} ${st.stage ?? ''} ${st.npc ?? st.kill ?? ''}`;
      for (const p of st.pre ?? []) if (p.disp) assert.ok(placesOf(db, p.disp[0]).length > 0, `${tag}: disposition target ${p.disp[0]} is placed`);
      if (st.cell) {
        const who = st.npc ?? st.kill;
        if (who) assert.ok(placesOf(db, who).some((p) => p.cell === st.cell), `${tag}: ${who} is placed in "${st.cell}" (placed: ${JSON.stringify(placesOf(db, who).map((p) => p.cell))})`);
        assert.equal(placesOf(db, ANCH[st.cell]!).filter((p) => p.cell === st.cell).length, 1, `${tag}: anchor ${ANCH[st.cell]} is placed once in "${st.cell}"`);
      }
      if (!st.talk) continue;
      const results: string[] = [];
      let lastTopic = '';
      for (const [k, infoId] of st.talk) {
        const hit = any(infoId);
        assert.ok(hit, `${tag}: INFO ${infoId} exists`);
        if (hit!.i.actor) assert.equal(hit!.i.actor, st.npc, `${tag}: INFO ${infoId} speaker`);
        if (typeof k === 'string' && k !== 'greets') { assert.equal(hit!.topic, k, `${tag}: INFO ${infoId} topic`); lastTopic = k; }
        else if (typeof k === 'number') {
          assert.ok(hit!.i.conds.some((c) => c.fn === '50' && c.value === k), `${tag}: INFO ${infoId} answers choice ${k} (conds ${JSON.stringify(hit!.i.conds)})`);
          assert.equal(hit!.topic, lastTopic || hit!.topic, `${tag}: choice INFO ${infoId} is in the topic of its menu`);
        }
        results.push(hit!.i.result);
      }
      const all = results.join('\n');
      if (st.q && st.stage !== undefined) assert.match(all, new RegExp(`journal\\s+"?${st.q}"?\\s+${st.stage}\\b`, 'i'), `${tag}: a line writes ${st.q} ${st.stage}`);
      for (const g of st.gets ?? []) assert.match(all, new RegExp(`additem\\s+"?${g}"?\\s`, 'i'), `${tag}: a line pays ${g}`);
    }
  });
}
