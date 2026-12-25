// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2280 (OT3-3341, finding 2280) without a browser: the door and the book it clicks are where the retail masters put them, lead where it
// says, and carry the scripts the finding is about.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { journeyRow, journeyText, retail, retailSkip, scenarioFile } from './sideplan';

const file = scenarioFile('s2280');
interface Thing { rec: string; script: string; cell: string; at: { x: number; y: number; z: number }; to?: string }

test('s2280: the chapel\'s door and the yearbook, as the masters place them', { skip: retailSkip(file) }, async () => {
  const { DOOR, BOOK } = await import(file!) as { DOOR: Thing; BOOK: Thing }, { db, doors } = await retail();
  srcMatch(journeyText(), journeyRow('s2280'), 'JOURNEY.md has the s2280 row');
  const door = doors.find((d) => d.id === DOOR.rec && d.cell === DOOR.cell.toLowerCase());
  assert.deepEqual([door?.pos, door?.dest.toLowerCase()], [[DOOR.at.x, DOOR.at.y, DOOR.at.z], DOOR.to!.toLowerCase()]);
  assert.ok([...db.placed.values()].some((p) => p.id.toLowerCase() === BOOK.rec && p.cell.toLowerCase() === BOOK.cell.toLowerCase()), 'the book lies in the manor');
  for (const o of [DOOR, BOOK]) {
    srcMatch(db.scripts.get(o.script) ?? '', /set\s+do\w+\s+to\s+1[\s\S]*activate/i, `${o.script} remembers its click`);
    assert.ok((db.attached.get(o.script) ?? []).some((id) => id.toLowerCase() === o.rec), `${o.rec} carries ${o.script}`);
  }
});

/** A client that is only what the scenario asks of one: moves, clicks and the book's window. `dead`: a click after the relog does nothing. */
function game(o: { dead: boolean; early?: boolean; lost?: boolean }) {
  const said: string[] = [], lines: string[] = [], boots: string[] = [];
  let cell = '', stage = 0, logins = 0;
  const client = () => {
    const state: Record<string, string> = { journalSynced: 'true', restored: '1', cell, uiMode: 'none', journalEngine: JSON.stringify({ tr_mazedband: stage }), pose: '{}' };
    const answers = logins++ === 0 ? !o.early : !o.dead, again = logins > 1, ask = (e: string): unknown => new Function('window', `return (${e});`)({ omw: { state } });
    return {
      name: 'cd-a', close() {}, luaErrors: () => [], logMatches: (re: RegExp) => lines.filter((l) => re.test(l)), eval: async (e: string) => ask(e),
      waitFor: async (e: string, _ms: number, what: string) => { if (!ask(e)) throw new Error(`timeout: ${what}`); },
      cmd: async (c: string) => {
        const to = /PositionCell (\S+) (\S+) (\S+) 0 "([^"]+)"/.exec(c), rec = /^activate:(.+)$/.exec(c)?.[1], quest = /^quest:(\w+):(\d+)$/.exec(c);
        if (to) { state.cell = cell = to[4]!; state.pose = JSON.stringify({ x: +to[1]!, y: +to[2]!, z: +to[3]! }); lines.push('[mp] mpTestRunScript: x id=1'); }
        if (quest) { stage = +quest[2]!; state.journalEngine = JSON.stringify({ [quest[1]!]: stage }); }
        if (/^svc:close/.test(c)) state.uiMode = 'none';
        if (rec === undefined) return;
        if (o.lost && again) { lines.push(`[mp] mpTestActivate: no ref of ${rec}`); return; }
        lines.push(`[mp] mpTestActivate: ${rec} id=1`);
        if (!answers) return;
        if (rec.startsWith('bk_')) state.uiMode = 'Book'; else if (stage >= 90) state.cell = cell = 'Mournhold Temple: High Chapel';
      },
    };
  };
  const ctx = { runId: 'x', log: (l: string) => said.push(l), sleep: async () => {}, launchClient: async (_l: string, _q: string, boot: { startCell: string }) => { boots.push(boot.startCell); cell ||= boot.startCell; return client(); } };
  return { ctx, boots, said, verdict: () => said.filter((l) => l.startsWith('VERDICT 2280')) };
}

test('s2280: a dead click after the relog is a FAIL of its own thing, everything else is NOT JUDGED', { skip: retailSkip(file) }, async () => {
  const run = (await import(file!) as { journey: (ctx: unknown) => Promise<void> }).journey;
  const play = async (o: Parameters<typeof game>[0]): Promise<string> => { const g = game(o), e = await run(g.ctx).then(() => 'passed', () => 'threw'); return [e, ...g.verdict()].join('\n'); };
  srcMatch(await play({ dead: false }), /^passed\nVERDICT 2280 PASS: the door.*\nVERDICT 2280 PASS: the book/);
  srcMatch(await play({ dead: true }), /^threw\nVERDICT 2280 FAIL: the door does not answer.*\nVERDICT 2280 FAIL: the book does not answer/);
  srcMatch(await play({ dead: true, early: true }), /^threw\nVERDICT 2280 NOT JUDGED:.*the door: before the relog.*\nVERDICT 2280 NOT JUDGED:.*the book: before the relog/);
  srcMatch(await play({ dead: true, lost: true }), /^threw\nVERDICT 2280 NOT JUDGED: the door: no ex_mh.*\nVERDICT 2280 NOT JUDGED: the book: no bk_/);
});

test('s2280: the page after the relog has no start room of its own, and every click says where A stood and what the hook answered', { skip: retailSkip(file) }, async () => {
  const { BOOK, journey } = (await import(file!)) as { BOOK: Thing; journey: (ctx: unknown) => Promise<void> }, g = game({ dead: false });
  await journey(g.ctx);
  assert.deepEqual(g.boots, [BOOK.cell, '']);
  const clicks = g.said.filter((l) => l.startsWith(`the click on ${BOOK.rec}: `));
  assert.equal(clicks.length, 2);
  for (const l of clicks) srcMatch(l, /A at 240,-240,527, 138 units from it; the hook: .*mpTestActivate: bk_yellowbook426 id=1$/);
});
