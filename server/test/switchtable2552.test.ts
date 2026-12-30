// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 2552, 2332: a switch that is on while the table it goes by is missing (tables of an older build) says so once, at the start.
import test from 'node:test';
import assert from 'node:assert/strict';
import { onLog } from '../src/log';
import { groupWorld, GROUP_CELL } from './partygroup';

const kills = (harm: boolean) => ({ 'story-kills.json': { sick: [{ quest: 'cure', index: 200, source: 'info:t:1', ...(harm ? { harm: true } : {}) }] }, 'victim-refs.json': { [GROUP_CELL]: { 'c:50:0': 'sick' } } });
const WORDS = { 'story-talk.json': { sick: [['cure', 0, 99]] } }, PARTS = { 'story-parts.json': { sick: [['cure', 0, 99]] } };
const ON = { partyTarget: 'story', partyAway: 'together', partyKill: 'needed', partyFailure: 'killer' };
const HARM = 'the `harm` marks of story-kills.json', KILLS = ['victim-refs.json', 'story-kills.json'], TALK = ['story-talk.json', 'story-parts.json'];

for (const [name, rules, tables, want] of [
  ['the switches as they ship', {}, kills(false), {}],
  ['those that need no table', { partyHoldSteps: true, helperGold: 'step' }, kills(false), {}],
  ['tables of an older build', ON, { ...kills(false), ...WORDS }, { partyTarget: ['story-parts.json'], partyAway: ['story-parts.json'], partyFailure: [HARM] }],
  ['the kill rule alone', { partyTarget: 'needed' }, WORDS, { partyTarget: KILLS }],
  ['nothing to go by', ON, { 'story-talk.json': {} }, { partyTarget: [...KILLS, ...TALK], partyAway: [...KILLS, ...TALK], partyKill: ['story-talk.json'], partyFailure: [HARM] }],
  ['all on, with everything', ON, { ...kills(true), ...WORDS, ...PARTS }, {}],
] as const) test(`a switch without its table is said once: ${name}`, async (t) => {
  const said: [string, unknown][] = [];
  t.after(onLog((e) => { if (e.event === 'rules.switch_without_table') said.push([String(e['switch']).split(' ')[1]!, e['missing']]); }));
  await groupWorld(t, { rules }, {}, tables);
  assert.equal(said.length, Object.keys(want).length, 'one line for each');
  assert.deepEqual(Object.fromEntries(said), want);
});
