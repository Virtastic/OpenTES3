// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2393: THE LINE DROPS IN THE MIDDLE OF A SCRIPTED WALK, AND THE SAME PAGE STAYS OPEN (OT3-3508, finding 2527). A page files a script's numbers only while its player stands in the
// object's own cell. Whoever goes on in the next cell has newer ones than the server; after a dropped line the same page was told its own old ones and took them.
//   252701  The Ristaag, alone. Its script (trackerScript, on a static in -22,23) notes who has arrived, and Rolf's first stop lies in the next cell. A stands west of the edge until the server's
//           record says that somebody has arrived, goes over it before the last one does, and there the script takes the notes back for the second walk. The line drops, the page is back, A goes back
//           west. WANTED: the notes are still taken back, and on the second walk Rolf speaks at its end. RED: "has arrived" again; at the second walk's first step all is over, Rolf still at his first
//           stop, 1,580 units from where he was sent. NOT JUDGED: the record held no old note when the line dropped (all three arrived at once).
//   252702  A friend moves the quest on while the line is silent, and that must arrive. Both in the Ald Skar Inn, a party, HR_Stronghold 220. A tells Fathusa Girethi "not exactly" (agreedWife 2);
//           A's line falls silent; B convinces her (232, agreedWife 1), and A beside B is credited. The line drops, the same page is back. WANTED: she says to A that she will come, also after A has been
//           in another room. RED: the page holds on to its own 2 and she does not understand A for ever.
// CONTROL: 252701 must be red on images without the mend (engine). 252702 holds there: the old page took everything; it guards the other side of the mend.
// SEAMS (logged): the stages before, Sattir's death told (40, 45), the evening, the ways between the cells, the topic, her disposition, the silent line (_deadline.mjs), netdrop:. Rolf's walks, the talks and the credit are played.
// THE MEND IS ON ot3-jan-walk (client Lua: engine image): until it is in this tree 252701 is played only when named, S2393_ONLY=252701.
// RETAIL DATA with Bloodmoon, phase tables, managed peer, TEST_HOOKS. About 9 and 6 minutes, a guess from s2066. Unrun at commit time. Pinned by server/test/s2393plan.test.ts.
import { SCRIPT_CLASSES_RULES, partyUp, standingExpr } from './_phase.mjs';
import { LONG, STEP } from './_journey.mjs';
import { choose, closeAll, teachTopic } from './_dialogue.mjs';
import { converse } from './_contract.mjs';
import { ensureDisposition } from './_mq.mjs';
import { snapTo } from './_dayone.mjs';
import { localsOf } from './_mwread.mjs';
import { STORY_RULES, Story, engineHas, storyEnv } from './_story.mjs';
import { fallSilent, sameBack } from './_deadline.mjs';
import { seam, stageByHook, stageNow, stageWithin } from './_trib.mjs';
import { Unjudged, inTree, ofPlayer, players, recordOf, runParts, strong, until } from './_parts.mjs';
import { ANCHORS as WAY, STOPS } from './s2066-the-ristaag-walked-by-two-friends.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES;
export const serverEnv = storyEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 38 * 60_000;
export const CLAIMS = {
  252701: 'the line dropped in the middle of the hunt, and the hunt goes on where it was',
  252702: "a friend's step from the time without a line arrives",
};
export const NEEDS = { 252701: ['openmw/files/data/scripts/mp/quests.lua', 'function quests.judgeRecord(obj, data)'] };
export const { ORDER, EXTRA } = inTree([252701, 252702], NEEDS);
export const LIMIT_MS = { 252701: 20 * 60_000, 252702: 14 * 60_000 };

export const HUT = "Skaal Village, Shaman's Hut", WOODS = '-22,23', DEN = '-21,23', ROLF = 'rolf long-tooth', KORST = 'korst wind-eye', TRACKER = { rec: 'active_bm_tracker1', key: 'c:25978:3' }, HUNT = 'bm_bearhunt1';
export const NOTES = ['rolfdone', 'greriddone'], EDGE = -172032, SIDE = 70, AT_ROLF = { x: -172348, y: 196352, z: 938 };
/** The numbers of a script in a record, by their names in small letters: a record keeps them as the script writes them. The keys above count the game's files as the server does (Morrowind 1, Bloodmoon 3). */
export const keptOf = (doc, cell, key) => Object.fromEntries(Object.entries(doc?.memberVars?.[cell]?.[key] ?? {}).map(([k, n]) => [k.toLowerCase(), Number(n)]));
export const TALK = { korst: '7585277012213828179', rolf: '26117263882304727628', second: '33121380253777860' };
export const INN = 'Ald-ruhn, Ald Skar Inn', WIFE = { rec: 'fathusa girethi', key: 'c:78889:1', local: 'agreedwife', at: [-222, -721, -491] }, HOME = 'hr_stronghold', TOPIC = 'need wives';
export const INFO = { asks: '17992260512256100', refused: '3101724920537421943', agreed: '11617186981117310441', comes: '2210139511171132635' };
/** Another room for a moment, and the way back into the inn. */
export const AWAY = { cell: 'Ald-ruhn, Guild of Mages', at: [2154, -296, -616] };
export const ANCHORS = { ...WAY };
export const LOOKS = { 252701: [[HUNT], [ROLF], /party_credit|member|authPath|session\.resum|conn\.close/], 252702: [[HOME], [WIFE.rec], /party_credit|quest\.journal|conn\.close/] };

/** What the hunt says after the line came back. `record`: the server's notes as the line dropped, `before` and `after`: the page's own, then and back in the woods. null = right. */
export function judgeNotes({ record, before, after }) {
  const level = NOTES.every((n) => record[n] === 0 && before[n] === 0); // the page files from the next cell too (finding 2650): the record is not behind, and nothing old can come back. The hunt is judged all the same
  if (!level && !NOTES.some((n) => record[n] === 1 && before[n] === 0)) return [false, `the record was not behind the page when the line dropped (record ${JSON.stringify(record)}, page ${JSON.stringify(before)})`];
  const old = NOTES.filter((n) => after[n] !== 0);
  return old.length ? [true, `${old.join(' and ')} read ${old.map((n) => after[n]).join(' and ')} again after the line came back: the script takes a walk for done that has not begun`] : null;
}
/** Where Rolf spoke at the end of the second way. */
export const judgeWay = (at) => {
  const off = at ? Math.round(Math.hypot(at.x - STOPS.second[0], at.y - STOPS.second[1])) : null;
  return off !== null && off <= 400 ? null : `${ROLF} spoke ${off ?? '?'} units from the stop he was sent to: he did not walk this way`;
};

/** The second walk as Story.trail saw it. The real fault says the end at once, before he has gone a step; a longer walk on which nobody saw him says nothing about where he spoke. */
export const wayUnseen = ({ path, secs }) => path.length === 0 && secs > 10;

const notesOf = async (c) => { const r = await localsOf(c, TRACKER.rec); if (!r.scripted) throw new Unjudged(`the page has no script on ${TRACKER.rec} (${JSON.stringify(r)})`); return r.vars; };
/** The two notes and the state, which rests in `statereset` while the script waits for its player. */
const pick3 = (v) => ({ rolfdone: v.rolfdone, greriddone: v.greriddone, state: v.state === -1 ? v.statereset : v.state });
const cellIs = (c, cell) => c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(cell)}`, STEP, `${c.name} stands in ${cell}`);
const alone = (ctx, a, anchors) => Object.assign(new Story(ctx, { anchors, start: '' }, { add: (m) => ctx.log(`   (${m})`) }), { a, b: a });

export const PARTS = {
  252701: async (ctx, P) => {
    const { cs: [a] } = await P.setup("one player in the shaman's hut", () => players(ctx, P, 'hunt', HUT, 1));
    const S = alone(ctx, a, ANCHORS), stop = { x: STOPS.first[0], y: STOPS.first[1] + 130, z: 811 }; // a little short of it: he needs the place himself
    const side = async (sign, cell) => { await a.waitFor('String(window.omw.state.restoreHold||"") !== "1"', 20_000, 'the page lets A go').catch(() => {}); await snapTo(ctx, a, { x: EDGE + sign * SIDE, y: stop.y, z: stop.z + 45 }, { cell: null, what: `the ${sign < 0 ? 'west' : 'east'} side of the edge` }); await cellIs(a, cell); };
    const recorded = async (ms) => (await recordOf(ctx, a.name, (d) => NOTES.some((n) => keptOf(d, WOODS, TRACKER.key)[n] === 1), ms).then((d) => d && keptOf(d, WOODS, TRACKER.key)));

    await P.setup('behind Rolf to his first stop', async () => {
      await strong(ctx, P, [a], 4);
      await stageByHook(ctx, a, 'bm_ceremony1', 100, 'the totem brought back');
      await teachTopic(a, 'ristaag');
      await a.waitFor(standingExpr(KORST), LONG, `A sees ${KORST}`);
      await converse(ctx, a, KORST, [{ topic: 'ristaag', expectInfo: TALK.korst }]); // his line brings the three hunters into the woods
      await closeAll(a).catch(() => {});
      await S.restTo(a, 21.5); // Rolf talks at night only
      await S.move(a, WOODS, AT_ROLF);
      await a.waitFor(standingExpr(ROLF), LONG, `A sees ${ROLF}`);
      await converse(ctx, a, ROLF, [{ topic: 'ristaag', expectInfo: TALK.rolf }, { topic: 'ensure our success', expectInfo: TALK.second }]);
      await closeAll(a).catch(() => {});
      if (!await S.at(a, HUNT, 25)) throw new Unjudged(`Rolf did not take A along (${HUNT} ${await stageNow(a, HUNT)})`);
      // Near the stop A no longer goes behind him: the ground there lies over the edge, where nothing is filed.
      await S.trail(a, ROLF, async () => { const r = await engineHas(a, ROLF).catch(() => null); return r !== null && r !== undefined && r.y < stop.y + 330; }, { ms: 420_000, beside: ['sattir the bold', 'grerid axe-wife'] });
      await side(-1, WOODS);
    });
    const { record, before } = await P.setup('over the edge before the last hunter arrives', async () => {
      const note = await recorded(90_000);
      if (!note) throw new Unjudged('nobody\'s arrival came into the record while A stood west of the edge');
      await side(1, DEN);
      ctx.log(`   the first arrival is in the record (${JSON.stringify(note)}); A stands in ${DEN}, the script reads ${JSON.stringify(pick3(await notesOf(a)))}`);
      let now;
      if (!await until(ctx, async () => { now = pick3(await notesOf(a)); return now.state >= 20; }, 180_000, 1_000)) throw new Unjudged(`the last hunter never arrived (${JSON.stringify(now)})`);
      await S.at(a, HUNT, 30, STEP);
      await closeAll(a).catch(() => {});
      await ctx.sleep(6_000); // whatever is still filed is in the record then
      const r = pick3(keptOf(await recordOf(ctx, a.name), WOODS, TRACKER.key));
      ctx.log(`   the script took the notes back: the page ${JSON.stringify(now)}, the server's record ${JSON.stringify(r)}`);
      const wrong = judgeNotes({ record: r, before: now, after: now });
      if (wrong) throw new Unjudged(wrong[1]);
      return { record: r, before: now };
    });
    await P.setup('the line drops and the same page is back', async () => {
      const how = await sameBack(a, Number(await a.eval('window.omw.state.playerId')));
      if (how !== 'resume') throw new Unjudged(`A came back by "${how}", not as the same page`);
    });
    await P.setup('back in the woods', () => side(-1, WOODS));
    await ctx.sleep(8_000); // the cell's record has come, and the script has run on it
    const after = pick3(await notesOf(a)), wrong = judgeNotes({ record, before, after });
    ctx.log(`   back in the woods the page reads ${JSON.stringify(after)}`);

    // The second way, whatever the notes say: it is what a player sees of them.
    await P.setup("Sattir's death told", async () => { await stageByHook(ctx, a, HUNT, 40, 'Sattir is found'); await stageByHook(ctx, a, HUNT, 45, "Rolf's word"); });
    const walk = await S.trail(a, ROLF, () => S.at(a, HUNT, 50, 500), { ms: 420_000, beside: ['grerid axe-wife'], from: { x: STOPS.first[0], y: STOPS.first[1], z: 802 } });
    await closeAll(a).catch(() => {});
    const { at } = walk, unseen = wayUnseen(walk);
    ctx.log(`   ${ROLF} spoke after ${Math.round(walk.secs)} s ${unseen ? 'and was never seen on the way: only the notes are judged' : `at ${at ? [at.x, at.y, at.z].map(Math.round) : '(not seen)'}`}`);
    ofPlayer(ctx, P, 252701, a, [wrong?.[1], unseen ? null : judgeWay(at)].filter(Boolean).join('; ') || null, `the notes stayed as they were${unseen ? '; where Rolf spoke was not seen' : ', and Rolf spoke at the end of the second way'}`);
  },

  252702: async (ctx, P) => {
    const { cs: [a, b] } = await P.setup('two friends in the inn', () => players(ctx, P, 'wives', INN));
    const S = Object.assign(new Story(ctx, { anchors: {}, start: INN }, { add: (m) => ctx.log(`   (${m})`) }), { a, b }), filed = (ms, v) => recordOf(ctx, a.name, (d) => Object.keys(d.memberVars ?? {}).some((cell) => keptOf(d, cell, WIFE.key)[WIFE.local] === v), ms);
    await P.setup('A is not understood', async () => {
      await partyUp(ctx, a, [[b, 'wives-b']]);
      for (const c of [a, b]) {
        await stageByHook(ctx, c, HOME, 220, 'the second phase of the stronghold');
        await S.stand([c], { x: WIFE.at[0] + (c === a ? 70 : -70), y: WIFE.at[1], z: WIFE.at[2] + 10 });
        await c.waitFor(standingExpr(WIFE.rec), LONG, `${c.name} sees ${WIFE.rec}`);
        await teachTopic(c, TOPIC);
        await ensureDisposition(ctx, c, WIFE.rec, 95);
      }
      await converse(ctx, a, WIFE.rec, [{ topic: TOPIC, expectInfo: INFO.asks }, { choice: 2, expectInfo: INFO.refused }], { side: 0 });
      await closeAll(a).catch(() => {});
      if (!await filed(20_000, 2)) throw new Unjudged(`A's own answer (${WIFE.local} 2) is not in the record`);
    });
    const id0 = Number(await a.eval('window.omw.state.playerId'));
    await P.setup('B convinces her while A hears nothing', async () => {
      await S.stir(); // both at the keyboard: the credit asks for it
      await converse(ctx, b, WIFE.rec, [{ topic: TOPIC, expectInfo: INFO.asks }], { side: Math.PI, keepOpen: true });
      seam(ctx, a, 'the line falls silent both ways; the socket stays open');
      await fallSilent(a); // for less than 12 s: then A's page hangs up by itself (net.lua LIVENESS_SECONDS), and B's step would wait for A instead of being credited
      await choose(b, 1, { expectInfo: INFO.agreed });
      if (!await stageWithin(b, HOME, 232, STEP)) throw new Unjudged(`B's talk did not write ${HOME} 232`);
      await closeAll(b).catch(() => {});
      if (!await filed(20_000, 1)) throw new Unjudged("B's step was not credited to A while A's line was silent");
      const has = (await localsOf(a, WIFE.rec)).vars[WIFE.local];
      if (has !== 2 || Number(await stageNow(a, HOME)) >= 232) throw new Unjudged(`A's page knows of it already (${WIFE.local} ${has}): the line was not silent`);
    });
    await P.setup('the line drops and the same page is back', async () => {
      const how = await sameBack(a, id0);
      if (how !== 'resume') throw new Unjudged(`A came back by "${how}", not as the same page`);
    });
    const reads = async () => (await localsOf(a, WIFE.rec)).vars[WIFE.local];
    const first = await until(ctx, async () => (await reads()) === 1, 20_000, 1_000) ? 1 : await reads();
    await until(ctx, async () => Number(await stageNow(a, HOME)) >= 232, 20_000, 500); // the journal's mirror is a moment behind the script's number
    const stage = Number(await stageNow(a, HOME));
    await P.setup('another room and back', async () => {
      await S.move(a, AWAY.cell, AWAY.at, 'out of the inn for a moment');
      await ctx.sleep(4_000);
      await S.move(a, INN, [WIFE.at[0] + 70, WIFE.at[1], WIFE.at[2] + 10], 'and back');
      await a.waitFor(standingExpr(WIFE.rec), LONG, `A sees ${WIFE.rec} again`);
      await ctx.sleep(6_000);
    });
    const then = await reads(), said = await converse(ctx, a, WIFE.rec, [{ topic: TOPIC, expectInfo: INFO.comes }], { side: 0 }).then(() => null, (e) => String(e?.message ?? e).split('\n')[0].slice(0, 240));
    const wrong = [stage >= 232 ? null : `the journal reads ${HOME} ${stage}, not 232`, first === 1 ? null : `${WIFE.local} reads ${first} after the line came back`, then === 1 ? null : `${WIFE.local} reads ${then} after the other room`,
      said && `she does not say that she will come: ${said}`].filter(Boolean).join('; ');
    ofPlayer(ctx, P, 252702, a, wrong || null, `${HOME} 232, and she will come, before and after the other room`);
    ofPlayer(ctx, P, 252702, b, Number(await stageNow(b, HOME)) >= 232 ? null : 'B lost the stage', 'B keeps the stage');
  },
};

export default (ctx) => runParts(ctx, WOODS, { id: 's2393', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2393_ONLY);
