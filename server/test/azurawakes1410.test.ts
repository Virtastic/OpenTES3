// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1410: THE END OF THE MAIN QUEST DID NOT BEGIN. AzuraEnd waits for Azura to be hidden and the quest to be at
// 20; then it shows her, and everything after (the movie, stage 50, her ring) hangs on that frame. The server showed her itself
// at stage 20, a friend's page showed her, and a new page found her shown with a script that had forgotten: she stood there and
// nothing happened, for good. Now nobody but the character's own script shows her.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { groupWorld, contentRef, settle } from './partygroup';
import type { Player } from '../src/core/players';
import { MW, ROOT } from './esmfacts';
import { frame, newWorld, parse, type Script } from './scriptplay';
import { TestClient } from './helpers';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

const wakesOnShow = sq.wakesOnShow as (text: string) => Record<string, number> | null;
const AZURA = 'begin AzuraEnd\nshort state\nif ( GetDisabled == 0 )\nif ( GetJournalIndex C3 < 20 )\ndisable\nendif\nendif\nif ( GetDisabled == 1 )\nif ( GetJournalIndex C3 == 20 )\nenable\nset state to 2\nendif\nendif\n'
  + 'if ( state == 2 )\nif ( GetDistance, Player < 250 )\n"ring"->Enable\njournal C3 50\nset state to -1\nendif\nendif\nend';

test('finding 1410: the scanner knows a script whose story begins when it shows its object', () => {
  assert.deepEqual(wakesOnShow(AZURA), { state: 2 });
  assert.equal(wakesOnShow(AZURA.replace('set state to -1', 'set state to -1\nStartCombat Player')), null, 'a fighter is there for everybody');
  assert.equal(wakesOnShow('begin x\nshort done\nif ( done == 0 )\nif ( GetDisabled == 1 )\nEnable\nset done to 1\nendif\nendif\nJournal q 10\nend'), null, 'a local that only says it is done');
  assert.equal(wakesOnShow(AZURA.replace('GetDisabled == 1', 'GetDistance player < 90')), null, 'shown or not, it goes on');
});

/** A page: it runs the retail script on Azura and tells the server what the engine tells it. */
type Cell = { cellKey: string; disabled: string[]; enabled: string[]; hold?: Record<string, boolean> };
type View = { full?: boolean; members?: Record<string, Record<string, Record<string, number>>> };
const KEY = 'c:30:1', HER_ROOM = '30,30'; // a room nobody has been in when the world starts, as the cavern in s1108
interface End { script: string; spirit: string; quest: string; at: number; done: number; wakes: Record<string, number> }
const ENDS: Record<string, End> = {
  Morrowind: { script: 'azuraend', spirit: 'azura spirit', quest: 'c3_destroydagoth', at: 20, done: 50, wakes: { state: 2 } },
  Tribunal: { script: 'tribend', spirit: 'azura spirit_trib', quest: 'tr_sothasil', at: 100, done: 110, wakes: { state: 5 } },
};
const row = (e: End, op: string, when?: object) => ({ op, cmd: op, args: [], source: `script:${e.script}`, site: `script:${e.script}:1`, ...(when ? { when: [when] } : {}), implicit: true, target: e.spirit });
/** The tables as the scanner writes them; `now` false: as they were before the finding. */
const tablesOf = (e: End, now: boolean) => ({
  'script-classes.json': { [e.script]: { run: 'client', why: ['reads-player'], attachedTo: [e.spirit], analysis: { readsPlayer: ['journal', 'player-ref'], globalsRead: [], globalsWritten: [],
    refWrites: ['disable', 'enable'], onActivate: false, onDeath: false, journalRead: [e.quest], actsFromZero: ['state', 'timer'], ...(now ? { wakesOnShow: e.wakes } : {}) } } },
  'client-local-refs.json': { [HER_ROOM]: { 'c:30:0': e.script } },
  'phase-quests.json': { [e.quest]: { stages: [10, e.at, e.done] } },
  'phase-ref-effects.json': { // the scanner's rows of the retail masters (pinned below)
    stages: { [`${e.quest}:${e.at}`]: [row(e, 'enable', { quest: e.quest, cmp: 'eq', value: e.at })] },
    unattributed: [row(e, 'disable'), row(e, 'disable', { quest: e.quest, cmp: 'lt', value: e.at })] },
});
const refsOf = (e: End) => ({ [HER_ROOM]: { 'c:30:0': { id: e.spirit, ops: ['disable', 'enable'], stages: [`${e.quest}:${e.at}`] } } });

class Page {
  w = newWorld();
  own = new Map<string, number>();
  peerRuns: (() => Promise<void>) | undefined; // script classes off: the sim peer runs the script too, with nobody's journal
  keeps = true; // with script classes off a page files only what the server names
  constructor(readonly c: TestClient, readonly e: End, readonly s: Script) { this.w.inputs.set('getdistance player', 9000); }
  static members(p: Page, view: View): Page { for (const [k, v] of Object.entries(view.members?.[HER_ROOM]?.[KEY] ?? {})) p.own.set(k.toLowerCase(), v); return p; }
  stage(v: number): void { this.w.journal.set(this.e.quest, v); this.c.sendEvent('JournalEntry', { questId: this.e.quest, index: v }); }
  play(frames: number): void {
    for (let i = 0; i < frames; i++) {
      const shown = this.w.shown.get('self') ?? true, state = this.own.get('state') ?? 0, at = this.w.journal.get(this.e.quest) ?? 0;
      frame(this.s, this.own, this.w);
      const now = this.w.shown.get('self') ?? true, after = this.own.get('state') ?? 0;
      if (now !== shown) this.c.sendEvent('ObjectEnabled', { ref: contentRef(30), cellKey: HER_ROOM, enabled: now, script: this.e.script });
      if (after !== state && this.keeps) this.c.sendEvent('MemberVarUpdate', { ref: contentRef(30), name: 'state', value: after, cellKey: HER_ROOM });
      if ((this.w.journal.get(this.e.quest) ?? 0) > at) this.c.sendEvent('JournalEntry', { questId: this.e.quest, index: this.w.journal.get(this.e.quest)! });
    }
  }
  /** Into her room: some frames of the script pass before the record of the room is here (`first`), or none. */
  async enter(first: number): Promise<void> {
    this.c.inbox.events.length = 0;
    this.c.sendCellChange(HER_ROOM, 30 * 8192 + 4096, 30 * 8192 + 4096, 0);
    this.play(first);
    const s = (await this.c.waitEvent('WorldCellState', (v) => (v as Cell).cellKey === HER_ROOM)).value as Cell;
    if (s.disabled.includes(KEY)) this.w.shown.set('self', false);
    if (s.enabled.includes(KEY)) this.w.shown.set('self', true);
    if (s.hold && KEY in s.hold) this.w.shown.set('self', s.hold[KEY]!); // what GetDisabled answers in a leader's world
    this.play(3);
    if (this.peerRuns) {
      this.c.inbox.events.length = 0;
      await this.peerRuns();
      for (const x of this.c.inbox.events) if (x.name === 'ObjectEnabled') { this.w.shown.set('self', (x.value as { enabled: boolean }).enabled); this.play(1); }
    }
    this.play(3);
    await settle();
  }
  async leave(): Promise<void> { this.c.sendCellChange('40,40', 40 * 8192 + 4096, 40 * 8192 + 4096, 0); await settle(); }
  /** Up to her, and the whole ending. True: the stage that ends the quest is written. */
  async ending(): Promise<boolean> {
    this.w.inputs.set('getdistance player', 100);
    this.play(120);
    await settle();
    return this.w.journal.get(this.e.quest) === this.e.done;
  }
}

/** Every way a player comes to her. `on`, `off` (script classes): does the ending play with the tables of before the finding? Since
 *  finding 1647 the server shows, at a stage, also who stands in a room without a record: with the old tables nothing happens then. */
const WAYS: [string, { on: boolean; off: boolean }, (h: Ways) => Promise<Page>][] = [
  ['the stage first, then her room (s1108)', { on: false, off: false }, async (h) => { const p = await h.start(); p.stage(h.e.at); await settle(); await p.enter(h.first); return p; }],
  ['the stage first, then her room, where others have been before', { on: false, off: false }, async (h) => { const p = await h.start(); p.stage(h.e.at); await settle(); await p.enter(h.first); return p; }],
  ['through her room, then the stage, then back', { on: true, off: true }, async (h) => { const p = await h.start(); await p.enter(3); await p.leave(); p.stage(h.e.at); await settle(); await p.enter(3); return p; }],
  ['through her room, the stage, a relogin, then back', { on: false, off: false }, async (h) => { const p = await h.start(); await p.enter(3); await p.leave(); p.stage(h.e.at); await settle(); const q = await h.relog(p); await q.enter(h.first); return q; }],
  ['she has appeared, a relogin before she speaks', { on: true, off: false }, async (h) => { const p = await h.start(); await p.enter(3); await p.leave(); p.stage(h.e.at); await settle(); await p.enter(3); assert.equal(p.w.shown.get('self'), true); const q = await h.relog(p); await q.enter(h.first); return q; }],
];
const namesOf = (c: TestClient): string[] => Object.values((c.inbox.events.find((x) => x.name === 'OwnScripts')?.value as { ids?: Record<string, string> } | undefined)?.ids ?? {});
interface Ways { e: End; first: number; start: () => Promise<Page>; relog: (p: Page) => Promise<Page> }

const skip = MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Data Files';
let loaded: Map<string, string> | undefined;
const retail = async (): Promise<Map<string, string>> => {
  const { defaultContentList } = await import(join(ROOT, 'server', 'tools', 'content-args.mjs')) as { defaultContentList(d: string): string[] };
  return loaded ??= (sq.load as (f: string[]) => { scripts: Map<string, string> })(defaultContentList(MW!)).scripts;
};

for (const [game, e] of Object.entries(ENDS)) for (const on of [true, false]) test(`finding 1410: ${game}'s ending plays however she is reached (script classes ${on ? 'on' : 'off'})`, { skip }, async (t) => {
  const s = parse(e.script, (await retail()).get(e.script)!);
  const wrong: string[] = [];
  for (const now of [false, true]) for (const first of [0, 3]) {
    const w = await groupWorld(t, { sharing: { scriptClasses: on } }, refsOf(e), tablesOf(e, now));
    let n = 0;
    for (const [way, before, go] of WAYS) {
      const name = `Avis${'abcdefgh'[n++]}`;
      const connect = async (login: (c: TestClient) => Promise<unknown>): Promise<Page> => {
        const c = await TestClient.connect(w.server.port);
        t.after(() => c.close());
        await login(c);
        const view = (await c.waitEvent('PhaseView', (v) => (v as View).full === true, 5000)).value as View;
        const page = Page.members(new Page(c, e, s), view);
        if (!on) page.peerRuns = async () => { w.peer.sendEvent('ObjectEnabled', { ref: contentRef(30), cellKey: HER_ROOM, enabled: false, script: e.script }); await settle(1200); };
        page.keeps = on || namesOf(c).includes(e.script);
        return page;
      };
      const page = await go({ e, first,
        start: () => connect(async (c) => { await c.joinAsNew(name); c.sendEvent('ChargenComplete', {}); }),
        relog: async (p) => { p.c.close(); await settle(400); const q = await connect((c) => c.joinExisting(name)); q.w.journal = new Map(p.w.journal); return q; } });
      const ends = await page.ending();
      if (ends !== (now || before[on ? 'on' : 'off'])) wrong.push(`${way}; ${first} frames before the room's record; ${now ? 'now' : 'as it was'}: ${ends ? 'plays' : 'nothing happens'}`);
      page.c.close();
    }
  }
  assert.deepEqual(wrong, []);
});

for (const [game, e] of Object.entries(ENDS)) for (const on of [true, false]) test(`finding 1410: a character stuck before the update walks up to her and gets ${game}'s ending, a friend after them too (script classes ${on ? 'on' : 'off'})`, { skip }, async (t) => {
  const s = parse(e.script, (await retail()).get(e.script)!);
  const w = await groupWorld(t, { sharing: { scriptClasses: on } }, refsOf(e), tablesOf(e, true));
  const names = ['Avis', 'Brannoc'], ids: string[] = [];
  for (const n of names) { const f = await w.join(n); f.c.sendEvent('ChargenComplete', {}); await settle(); ids.push(f.charId); f.c.close(); }
  await settle(400);
  // As live stores them today: the stage, and "she is shown" written by the server at that stage. With classes on the script's zero is filed too.
  for (const id of ids) w.server.playerStore.update(id, (d) => {
    d.journal = { ...d.journal, [e.quest]: e.at };
    d.facts = { ...d.facts, [HER_ROOM]: { [KEY]: { t: 'enabled', by: `stage:${e.quest}:${e.at} gated`, at: Date.now() - 86_400_000 } } } as typeof d.facts;
    if (on) d.memberVars = { ...d.memberVars, [HER_ROOM]: { [KEY]: { state: 0, timer: 0 } } };
  });
  const friends: { me: Player; page: Page }[] = [];
  for (const n of names) { // the first login after the update, both before anyone walks there
    const c = await TestClient.connect(w.server.port);
    t.after(() => c.close());
    await c.joinExisting(n);
    const view = (await c.waitEvent('PhaseView', (v) => (v as View).full === true, 5000)).value as View;
    const page = Page.members(new Page(c, e, s), view);
    page.w.journal.set(e.quest, e.at);
    page.keeps = on || namesOf(c).includes(e.script);
    friends.push({ me: w.server.roster.inWorld().find((p) => p.name === n)!, page });
  }
  const [a, b] = friends as [typeof friends[0], typeof friends[0]];
  assert.equal(w.server.social.partyInvite(a.me, b.me.accountKey), 'ok');
  assert.equal(w.server.social.partyAccept(b.me, a.me.accountKey), 'ok');
  for (const [who, f] of [['the first', a], ['the friend, after the first has finished', b]] as const) {
    await f.page.enter(0);
    assert.equal(await f.page.ending(), true, who);
  }
});

test('finding 1410 on the retail masters: Azura at both endings, played', { skip }, async () => {
  const scripts = await retail();
  assert.deepEqual(Object.fromEntries([...scripts].map(([id, text]) => [id, wakesOnShow(text)]).filter(([, w]) => w !== null)), { azuraend: { state: 2 }, treesriekscript: { alive: 1 }, tribend: { state: 5 } });
  const { defaultContentList } = await import(join(ROOT, 'server', 'tools', 'content-args.mjs')) as { defaultContentList(d: string): string[] };
  type Row = { op: string; when?: object[]; target: string };
  const fx = (sq.scan as (f: string[]) => { refEffects: { stages: Record<string, Row[]>; unattributed: Row[] } })(defaultContentList(MW!)).refEffects;
  for (const e of Object.values(ENDS)) {
    const mine = (rows: Row[]) => rows.filter((r) => r.target === e.spirit).map((r) => [r.op, r.when ?? null]);
    assert.deepEqual([Object.keys(fx.stages).filter((k) => mine(fx.stages[k]!).length > 0), mine(fx.stages[`${e.quest}:${e.at}`]!), mine(fx.unattributed)],
      [[`${e.quest}:${e.at}`], [['enable', [{ quest: e.quest, cmp: 'eq', value: e.at }]]], [['disable', null], ['disable', [{ quest: e.quest, cmp: 'lt', value: e.at }]]]], 'the rows the tests above are made of');
  }
  const s = parse('azuraend', scripts.get('azuraend')!);
  for (const [shown, ends] of [[true, false], [false, true]] as const) { // as the server has it on arrival
    const w = newWorld(), own = new Map<string, number>();
    w.journal.set('c3_destroydagoth', 20);
    w.shown.set('self', shown);
    w.inputs.set('getdistance player', 100);
    for (let i = 0; i < 40; i++) frame(s, own, w);
    assert.equal(w.journal.get('c3_destroydagoth') === 50 && w.shown.get('ring of azura') === true, ends, shown ? 'shown already: nothing ever happens' : 'hidden: the ending');
  }
});
