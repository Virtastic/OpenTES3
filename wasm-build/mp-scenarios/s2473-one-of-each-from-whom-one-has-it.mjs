// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2473: WHAT SOMEBODY HAS GIVEN ME IN TALK IS NOT ON THEIR BODY FOR ME AS WELL (OT3-2622, finding 1389, second part).
//   138901  Sottilde and the code book (FG_Sottilde), two strangers. A brings it to Eydis Fire-Eye, B gives it back to Sottilde. Later she is dead for both: A has none, B has the one of her body.
//   138902  Brerama Selas and the Shishi report (HR_ShishiReport), two strangers beside her. A has it from her, B never spoke to her. She falls in the world both share: A has one, B has one.
// CONTROLS, else NOT JUDGED: her death paid B (138901; on a build with the mend a B who is not paid because of the talk is a FAIL: what was given back counts again); B finds the report on the body (138902).
// SEAMS (logged): the stages before by quest:, the guilds by faction:, her liking by ModDisposition, the ways by PositionCell, hitn: blows, health kept full. The words are asked and answered by real clicks.
// NOT PLAYED: Brallion, the Grand Inquisitor and Severia Gratius, who go by the same rule; a line that is dropped in the talk; the thing sold (all handedover1389.test.ts).
// The mend is SERVER ONLY. RETAIL DATA + phase tables + managed peer + TEST_HOOKS, script classes on. About 14 and 14 minutes, guesses. Unrun at commit time. server/test/s2473plan.test.ts.
import { slay } from './_daedric.mjs';
import { converse, jump, reaches, seam, stageByHook } from './_trib.mjs';
import { ensureDisposition } from './_mq.mjs';
import { LONG, countOf, countUntil } from './_journey.mjs';
import { SCRIPT_CLASSES_RULES, deadExpr, srvEvents, standingExpr } from './_phase.mjs';
import { Unjudged, inTree, low, ofPlayer, players, runParts, strong, tablesEnv, until } from './_parts.mjs';
import { HOME, INFO, POST, TASK } from './s1872-redoran-at-shishi-with-a-stranger.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;
export const CLAIMS = { 138901: 'who had the code book from Sottilde has no second one of her body', 138902: 'who had the report from Brerama Selas finds none on her body, and the other one does' };
export const NEEDS = { 138901: ['server/src/core/questloot.ts', 'noteTalk(charId: string, recordId: string, item: string, had: boolean)'], 138902: ['server/src/core/questloot.ts', 'this.d.offBody?.(p, cellKey, refKey, i)'] };
export const { ORDER, EXTRA } = inTree([138901, 138902], NEEDS);
export const LIMIT_MS = { 138901: 28 * 60_000, 138902: 28 * 60_000 };
export const BOOK = { quest: 'fg_sottilde', topic: 'code book', item: 'bk_sottildescodebook', who: 'sottilde', club: 'Balmora, South Wall Cornerclub', beside: { x: 300, y: -10, z: 14 }, liking: 70,
  giver: 'eydis fire-eye', hall: 'Balmora, Guild of Fighters', office: { x: 300, y: 60, z: 144 },
  gives: '19824177531142629010', menuB: '26462204504029542', back: '1261860021830039', menuA: '23811170001381413375', paid: '1903183792713931014' };
export const LOOKS = {
  138901: [[BOOK.quest], [BOOK.who, BOOK.giver], /quest\.corpse_loot|phase\.(fork|private_corpse)/],
  138902: [[TASK.quest], [TASK.ally], /quest\.corpse_loot|world\.kill|phase\.|contain/],
};

/** 138901, what B's end says: null = paid as he should be, { skip } or { fail }. `n`: books in the pack, `had`: the server said that B had it already. */
export const judgeBack = ({ n, had }) => (n === 1 ? null : had && n === 0 ? { fail: 'gave the book back and has none of her body' } : { skip: `her death did not pay B (${n} books)` });

const events = (ctx, name, from, item) => srvEvents(ctx, name, 1e9).slice(from).filter((e) => low(e.item) === item);
const counts = (ctx) => ({ paid: srvEvents(ctx, 'quest.corpse_loot', 1e9).length, had: srvEvents(ctx, 'quest.corpse_loot_had', 1e9).length });

export const PARTS = {
  async 138901(ctx, P) {
    const { quest, topic, item, who, club, beside, liking, giver, hall, office } = BOOK;
    const { a, b } = await P.setup('both have the book from her; A brings it to Eydis, B gives it back', async () => {
      const { cs: [a, b] } = await players(ctx, P, 'book', club, 2);
      await strong(ctx, P, [a, b]);
      seam(ctx, a, 'Fighters Guild, rank 1, by faction:');
      await a.cmd('faction:fighters guild:1');
      for (const c of [a, b]) {
        if (await countOf(c, item)) throw new Unjudged(`${c.name} had the book before`);
        await stageByHook(ctx, c, quest, 10, "Eydis's errand");
        await c.waitFor(standingExpr(who), LONG, `${c.name} sees ${who}`);
        await ensureDisposition(ctx, c, who, liking);
        await converse(ctx, c, who, [{ topic, expectInfo: BOOK.gives }]);
        await reaches(c, quest, 50, `${who}'s word`);
        if (await countUntil(ctx, c, item, (n) => n === 1, 15_000) !== 1) throw new Unjudged(`${c.name} did not get the book`);
        await ctx.sleep(3_000); // the pack's own report, while they are known to have it
      }
      await converse(ctx, b, who, [{ topic, expectInfo: BOOK.menuB }, { choice: 1, expectInfo: BOOK.back }]);
      if (await countUntil(ctx, b, item, (n) => n === 0, 15_000) !== 0) throw new Unjudged('B still has the book');
      await jump(ctx, a, who, hall, office, 'to Eydis');
      await a.waitFor(standingExpr(giver), LONG, 'A sees Eydis');
      await converse(ctx, a, giver, [{ topic, expectInfo: BOOK.menuA }, { choice: 1, expectInfo: BOOK.paid }]);
      await reaches(a, quest, 100, 'the book handed in');
      if (await countUntil(ctx, a, item, (n) => n === 0, 15_000) !== 0) throw new Unjudged('A still has the book');
      await ctx.sleep(8_000);
      return { a, b };
    });
    const last = async (c) => {
      const was = counts(ctx);
      await slay(ctx, c, who);
      await until(ctx, () => events(ctx, 'quest.corpse_loot', was.paid, item).length + events(ctx, 'quest.corpse_loot_had', was.had, item).length > 0, 20_000);
      await ctx.sleep(6_000);
      const said = events(ctx, 'quest.corpse_loot_had', was.had, item)[0] ?? null, got = { n: await countOf(c, item), had: said !== null, by: said?.by ?? null, paid: events(ctx, 'quest.corpse_loot', was.paid, item).length };
      ctx.log(`   ${c.name}, after her death: ${JSON.stringify(got)}`);
      return got;
    };
    const back = judgeBack(await P.setup("she dies in B's fight", () => last(b)));
    if (back?.skip) throw new Unjudged(back.skip);
    ofPlayer(ctx, P, 138901, b, back?.fail ?? null, 'gave the book back and has the one of her body');
    const got = await P.setup("she dies in A's fight", async () => {
      await jump(ctx, a, giver, club, beside, 'back to the cornerclub');
      await a.waitFor(standingExpr(who), LONG, `A sees ${who}`);
      return await last(a);
    });
    if (!got.n && !got.had) throw new Unjudged("her death in A's fight was settled for nobody");
    ofPlayer(ctx, P, 138901, a, got.n > 0 && `had the book from her, brought it to Eydis, and has ${got.n} again`, `no second book (the server knew it by the ${got.by})`);
  },

  async 138902(ctx, P) {
    const { quest, before, giver, ally, topic, item } = TASK;
    const { a, b } = await P.setup('A has the report from her, B has never spoken to her, and she falls', async () => {
      const { cs: [a, b] } = await players(ctx, P, 'report', HOME.name, 2);
      await strong(ctx, P, [a, b], 6);
      seam(ctx, a, 'Redoran, rank 3, by faction:');
      await a.cmd('faction:redoran:3');
      await stageByHook(ctx, a, before, 100, "Theldyn's errand before this one");
      await converse(ctx, a, giver, [{ topic, expectInfo: INFO.take }]);
      await reaches(a, quest, 10, "Theldyn's errand");
      const [x, y, z] = POST.at;
      await jump(ctx, a, giver, POST.name, { x, y, z }, 'to Brerama');
      await a.waitFor(standingExpr(ally), 120_000, `A sees ${ally}`);
      await converse(ctx, a, ally, [{ topic, expectInfo: INFO.report }]);
      await reaches(a, quest, 30, 'her report');
      if (await countUntil(ctx, a, item, (n) => n === 1, 15_000) !== 1) throw new Unjudged('A did not get the report');
      await ctx.sleep(4_000);
      if (await countOf(b, item)) throw new Unjudged('B had the report before');
      await jump(ctx, b, giver, POST.name, { x: x - 60, y, z }, 'to Brerama as well');
      await b.waitFor(standingExpr(ally), LONG, `B sees ${ally}`);
      const forks = srvEvents(ctx, 'phase.fork', 1e9).length;
      await a.cmd(`hitn:${ally}:1`); // both strike her: the death is of both
      await ctx.sleep(1_500);
      await slay(ctx, b, ally);
      if (srvEvents(ctx, 'phase.fork', 1e9).length > forks) throw new Unjudged('she fell in a fight of one of them, not in the world both share');
      await a.waitFor(deadExpr(ally), 20_000, `A sees ${ally} dead`);
      await ctx.sleep(3_000);
      return { a, b };
    });
    const search = async (c) => {
      await c.eval('window.omw.state.lootTest = ""; 1');
      await c.cmd(`loot:${ally}:${item}`);
      await c.waitFor('String(window.omw.state.lootTest||"").length > 0', 30_000, `${c.name}: the body is searched`);
      const said = String(await c.eval('window.omw.state.lootTest'));
      if (!/^moved:/.test(said)) throw new Unjudged(`${c.name} could not search the body (${said})`);
      await ctx.sleep(5_000); // a refused one goes back
      return { said, n: await countOf(c, item) };
    };
    // B first: the first opening of a body is the slow one, and a look into one that is not filled yet says "moved:0" too. Each searches a copy of their own.
    const { ofA, ofB } = await P.setup('both search the body', async () => { const ofB = await search(b); return { ofA: ofB.n === 1 ? await search(a) : null, ofB }; });
    ctx.log(`   A ${JSON.stringify(ofA)}, B ${JSON.stringify(ofB)}`);
    if (ofB.n !== 1) throw new Unjudged(`B, who never spoke to her, has ${ofB.n} reports after searching the body`);
    ofPlayer(ctx, P, 138902, a, ofA.n !== 1 && `had the report from her, searched her body and has ${ofA.n}`, 'one report, and none for A on the body');
  },
};

export default (ctx) => runParts(ctx, '-3,-2', { id: 's2473', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2473_ONLY);
