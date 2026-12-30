// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2745: TWO FRIENDS STOOD BEFORE VIVEC, AND THE TEMPLE FORGAVE ONLY THE ONE WHO SPOKE. His line gives Wraithguard and changes what the
// Temple, Redoran and Hlaalu think of the Nerevarine; the friend credited with the stage kept the old grudge for good. Here the rule, the server's own
// credit code, and the retail files: every line of the three games that changes such a view, so that the next one shows by itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW } from './sideplan';
import { storySkip } from './storyreplay';
import { creditServer } from './creditserver';
import { buildEffectTables } from '../src/phase/effectcheck';
import { creditedViews, isViewLine, type ViewLine } from '../src/core/factionviews';

/* eslint-disable @typescript-eslint/no-explicit-any */
const VIVEC: ViewLine[] = [
  { house: 'temple', views: { 'hlaalu|nerevarine': [0, 2], 'redoran|nerevarine': [-4, 2], 'temple|nerevarine': [-8, 6] } },
  { views: { 'hlaalu|nerevarine': [0, 2], 'redoran|nerevarine': [-4, 2], 'temple|nerevarine': [-8, 10] } },
];
const WAS = { 'hlaalu|nerevarine': 2, 'redoran|nerevarine': -2, 'temple|nerevarine': 2 };

test('finding 2745: what the line changes is added to what the friend has, as the line they would have heard does it', () => {
  assert.deepEqual(creditedViews(VIVEC, () => false, {}), WAS, 'on top of the game\'s own values');
  assert.deepEqual(creditedViews(VIVEC, (f) => f === 'temple', {}), { ...WAS, 'temple|nerevarine': -2 }, 'a member of the Temple hears another line');
  assert.deepEqual(creditedViews(VIVEC, () => false, { 'redoran|nerevarine': 0 }), { ...WAS, 'redoran|nerevarine': 2 }, 'Athyn Sarethi had put in his word before');
  assert.deepEqual(creditedViews([VIVEC[1]!, { views: {} }], () => false, {}), {}, 'one of the lines they could have heard changes nothing');
  assert.deepEqual(creditedViews([VIVEC[0]!], () => false, {}), {}, 'no line is for them');
  assert.ok(VIVEC.every(isViewLine));
  for (const bad of [{}, { views: { temple: [0, 1] } }, { views: { 'a|b': [0] } }, { views: { 'a|b"': [0, 1] } }, { views: { 'a|b': [0, 1.5] } }, { house: 1, views: {} }]) assert.equal(isViewLine(bad), false, JSON.stringify(bad));
});

/** Two friends before Vivec, a third at the same place who is far behind. */
function hall(...of: unknown[]) {
  const lines = of.length > 0 ? of[0] : VIVEC; // `undefined` is a table without the row
  const s = creditServer(['a', 'b', 'c'], buildEffectTables({}, { b8_meetvivec: { stages: [1, 5, 30, 50, 55], views: { 50: lines } } }));
  const told: [string, any][] = [];
  for (const l of ['a', 'b', 'c']) { const send = s.by(l).peer.sendEvent.bind(s.by(l).peer); (s.by(l).peer as any).sendEvent = (n: string, b: any) => { if (n === 'FactionViews') told.push([l, b]); send(n, b); }; }
  s.setJournal('a', 'B8_MeetVivec', 30); s.setJournal('b', 'B8_MeetVivec', 30); s.setJournal('c', 'B8_MeetVivec', 1);
  return { s, told, has: (l: string) => s.docOf(l)['factionReactions'] as Record<string, number> | undefined };
}

test('finding 2745: the credited friend has it on the record and is told, once; the one who spoke and the one who is not credited are left alone', () => {
  const { s, told, has } = hall();
  s.write('a', 'B8_MeetVivec', 50);
  assert.equal(s.stageOf('b', 'B8_MeetVivec'), 50);
  assert.deepEqual(has('b'), WAS);
  assert.deepEqual(told, [['b', { list: Object.entries(WAS).map(([k, v]) => ({ a: k.split('|')[0], b: k.split('|')[1], v })) }]]);
  assert.deepEqual([has('a'), has('c')], [undefined, undefined], 'the page of who spoke says it itself (OT3-278); who is behind still has to go to Vivec');
  s.setJournal('a', 'B8_MeetVivec', 30); s.setJournal('b', 'B8_MeetVivec', 30);
  s.write('a', 'B8_MeetVivec', 50);
  assert.deepEqual([has('b'), told.length], [WAS, 1], 'once per character');
});

test('finding 2745: a table without the row, or with a broken one, credits the stage as before', () => {
  for (const lines of [undefined, [], [{ views: { temple: 1 } }]]) {
    const { s, told, has } = hall(lines);
    s.write('a', 'B8_MeetVivec', 50);
    assert.deepEqual([s.stageOf('b', 'B8_MeetVivec'), has('b'), told.length], [50, undefined, 0]);
  }
});

test('finding 2745: over the retail files, every line that changes such a view is in the table, and the friend before Vivec has it', { skip: storySkip() }, async () => {
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as any;
  const { loadDialogue } = await import('../tools/dialogue-filter.mjs' as string) as any;
  const { scan, parseScript, load } = await import('../tools/scan-quests.mjs' as string) as any;
  const files = defaultContentList(MW!), t = scan(files), T = buildEffectTables(t.refEffects as never, t.quests as never);
  const lines = new Set<string>();
  for (const d of loadDialogue(files).dials.values()) for (const i of d.infos.values()) if (i.result) for (const g of parseScript(i.result).viewGives) if (Object.keys(g.views).length > 0) lines.add(`${g.quest}:${g.index}`);
  assert.deepEqual([...lines].sort(), ['b5_sarethihort:50', 'b8_meetvivec:50', 'hr_rescuesarethi:100']);
  assert.deepEqual([...T.stageViews!.keys()].sort(), [...lines].sort());
  // A stage a script writes has no row: right for the Moon-and-Star, which does it again for the friend's own ring. A second such script has to be looked at.
  const scripts = new Set<string>();
  for (const [id, text] of load(files).scripts) if (/modfactionreaction/i.test(text)) for (const g of parseScript(text).stagesSet) scripts.add(`${id} ${g.quest}:${g.index}`); // (it asks for the rank in an if of its own)
  assert.deepEqual([...scripts], ['moonandstar a2_6_incarnate:50']);
  assert.deepEqual(new Set(T.stageViews!.get('b8_meetvivec:50')!.map((l) => JSON.stringify(l))), new Set(VIVEC.map((l) => JSON.stringify(l))));
  const s = creditServer(['a', 'b'], T);
  for (const l of ['a', 'b']) s.setJournal(l, 'B8_MeetVivec', 30);
  s.write('a', 'B8_MeetVivec', 50);
  assert.deepEqual(s.docOf('b')['factionReactions'], WAS);
  // Athyn's word for the Nerevarine comes with the friend's own talk: Varvur's rescue told as a rescue changes no view, and the least counts.
  for (const l of ['a', 'b']) s.setJournal(l, 'HR_RescueSarethi', 70);
  s.write('a', 'HR_RescueSarethi', 100);
  assert.deepEqual(s.docOf('b')['factionReactions'], WAS);
});
