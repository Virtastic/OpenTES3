// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2219: ONE FRIEND IS SEEN BY TAREN ANDOREN, THE OTHER IS NOT (OT3-1063 finding 1851; OT3-3051).
// Two friends in a party follow Taren Andoren through Godsreach for his wife (MS_Adulterer 20). A comes closer than 500 units until
// he turns round and says so (110: A's quest has gone wrong). B stays 600 to 1000 units behind him all the time.
// JUDGED, one verdict: B is still at 20 after that, Taren walks on for B, and B sees his meeting with Velyna Seran (30).
// The tables' side is proven (server/test/slips1851.test.ts). What only a running game shows is the walk: his greeting to A ends his
// sneaking and gives him another order, in A's page.
// NOT JUDGED, and red: A never got 110; B was within 500 units of him at any time (then it is B's own mistake); the server
// never weighed A's 110 for B (no quest.party_credit_slip line), so that B's 20 proves nothing.
// LOGGED about once a second: how far each friend is from the Taren on their own screen, which body that is (its id and its number
// on the wire), where he is and what each journal says. A FAIL says whether he stood still or went elsewhere on B's screen.
// SEAMS: 10 by the quest: hook; the friends are put on their places behind him (snapto:); if he does not greet A by himself within
// 45 s, ForceGreeting is run on him in A's page. [sharing] scriptClasses is on, as in s2067 (the same walk, nobody seen).
// Two clients, managed peer, retail with Tribunal, phase tables, TEST_HOOKS. About 10 minutes. Unrun at commit time.
import { closeAll } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import { mirror, poseOf } from './_journey.mjs';
import { RETAIL, SCRIPT_CLASSES_RULES, partyUp, realTables, srvEvents } from './_phase.mjs';
import { W } from './_realfight.mjs';
import { STORY_RULES, storyEnv } from './_story.mjs';
import { TRIBUNAL, pair, runLine, seam, stageNow } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES;
export const serverEnv = storyEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

export const Q = 'ms_adulterer', TAREN = 'taren andoren', STREET = 'Mournhold, Godsreach';
export const START = [-60, -512, 80];           // 680 units from where he stands: farther than SEEN, nearer than 1024 (20)
export const SEEN = 500, NEAR = 600, FAR = 1000; // his script's distance; the band B keeps to
export const MEETING = [-866, -3052];            // where his last walk ends
const CATCH_MS = 150_000, HELP_MS = 45_000, WALK_MS = 330_000, STILL = 60;

/** The newest place of `path` at least `gap` from `at`: ground he has walked. */
export const behindHim = (path, at, gap) => [...path].reverse().find((p) => Math.hypot(p.x - at.x, p.y - at.y) >= gap);

/** r: { caught, slip, bNearest, bStage, path: his places on B's screen after A was seen, last: B's distance }. ['ok' | 'bad' | 'skip', why]. */
export function judge(r) {
  if (!r.caught) return ['skip', `A was never seen (no ${Q} 110)`];
  if (!(r.bNearest > SEEN)) return ['skip', `B came within ${Math.round(r.bNearest ?? 0)} units of him themselves`];
  const stage = r.bStage ?? 0;
  if (stage >= 110) return ['bad', `A was seen and B's quest went wrong with it: B reads ${stage}, never nearer than ${Math.round(r.bNearest)} units`];
  if (!r.slip) return ['skip', 'the server never weighed the 110 of A for B (no quest.party_credit_slip): away, or not near enough'];
  if (stage >= 30) return ['ok', `B kept 20, he walked on, and B saw the meeting (${stage})`];
  const p = r.path, end = p.at(-1);
  if (!end) return ['bad', `B reads ${stage} and saw no ${TAREN} any more after A was seen`];
  const way = p.slice(1).reduce((n, q, i) => n + Math.hypot(q.x - p[i].x, q.y - p[i].y), 0);
  const left = Math.round(Math.hypot(end.x - MEETING[0], end.y - MEETING[1]));
  const how = way < STILL ? 'he stands still' : left < 200 ? 'he came to the meeting and it was not written' : 'he went elsewhere, or was still on his way';
  return ['bad', `B reads ${stage}: ${how} on B's screen (${Math.round(way)} units after A was seen, ends at ${Math.round(end.x)},${Math.round(end.y)}, ${left} from the meeting, B ${Math.round(r.last)} from him)`];
}

export default async function run(ctx) {
  if (!RETAIL || !TRIBUNAL) { ctx.log('SKIP: play/mwdata has no Morrowind.esm and Tribunal.esm (retail data required)'); return; }
  if (!realTables()) { ctx.log('SKIP: no phase tables (party credit reads the lists of the scanner)'); return; }
  if (!ctx.startSimPeer(STREET)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, { 1851: 'one friend is seen by Taren Andoren, the other goes on after him to the meeting' });
  await v.play(async () => {
    const r = { caught: false, slip: false, bNearest: Infinity, bStage: null, path: [], last: -1 };
    const [a, b] = await v.need('two friends behind him', async () => {
      const both = await pair(ctx, 'tar', STREET);
      await partyUp(ctx, both.a, [[both.b, 'tar-b']]);
      const cs = [both.a, both.b];
      for (const [i, c] of cs.entries()) {
        await c.dismissTour(10_000).catch((e) => ctx.log(`${c.name}: ${e.message}`));
        await c.keyHold(W, 250); // at the keyboard: party credit asks for that
        await snapTo(ctx, c, { x: START[0] + 45 * i, y: START[1], z: START[2] }, { cell: STREET, within: 200, what: 'their place, far from him' });
      }
      // From where they stand his script writes 20 in the same moment (65b8c54f, 24 December: 7 ms later), so 10 may never be read.
      await Promise.all(cs.map(async (c) => {
        seam(ctx, c, `${Q} 10 by the quest: hook (the talk with his wife is s2067's)`);
        await c.cmd(`quest:${Q}:10`);
        for (const until = Date.now() + 30_000; !((await stageNow(c, Q)) >= 10); await ctx.sleep(500)) if (Date.now() > until) throw new Error(`${c.name}'s engine journal never read ${Q} 10 (quest: hook)`);
      }));
      return cs;
    });

    const path = []; // his way, on B's screen
    /** One look at both screens, logged; keeps what judge() reads. */
    const look = async () => {
      const [pa, pb, ma, mb, ja, jb] = await Promise.all([mirror(a, 'actorProbe'), mirror(b, 'actorProbe'), poseOf(a), poseOf(b), stageNow(a, Q), stageNow(b, Q)]);
      const ta = pa[TAREN], tb = pb[TAREN], d = (m, t) => (m && t ? Math.hypot(m.x - t.x, m.y - t.y) : null);
      const da = d(ma, ta), db = d(mb, tb), say = (n, x, t, j) => `${n} ${j ?? '-'} ${t ? `${Math.round(x ?? -1)} u from ${Math.round(t.x)},${Math.round(t.y)} (id ${t.id}, net ${t.net ?? '-'}, ${t.n} of him${t.dead ? ', dead' : ''})` : 'does not see him'}`;
      ctx.log(`  ${say('A', da, ta, ja)} | ${say('B', db, tb, jb)}`);
      if (db !== null) { r.bNearest = Math.min(r.bNearest, db); r.last = db; }
      if (tb) {
        if (!path.length || Math.hypot(path.at(-1).x - tb.x, path.at(-1).y - tb.y) > 40) path.push({ x: tb.x, y: tb.y, z: tb.z });
        if (r.caught) r.path.push({ x: tb.x, y: tb.y });
      }
      r.bStage = jb;
      r.slip ||= srvEvents(ctx, 'quest.party_credit_slip').some((e) => String(e.questId).toLowerCase() === Q && e.index === 110 && e.to === b.name);
      return { ta, tb, da, db, ja, jb };
    };
    /** `c` onto his own way, `gap` behind him. */
    const follow = async (c, t, gap) => { const p = behindHim(path, t, gap); if (p) await c.cmd(`snapto:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z + 10)}`); };
    const keepB = async (s) => { if (s.tb && s.db !== null && (s.db > FAR - 100 || s.db < NEAR)) await follow(b, s.tb, NEAR + 100); };

    await v.need('he is seen from afar by both (20)', async () => {
      for (const until = Date.now() + 90_000; ; await ctx.sleep(700)) {
        const s = await look();
        if (s.ja >= 20 && s.jb >= 20) return;
        if (Date.now() > until) throw new Error(`A reads ${s.ja}, B reads ${s.jb}`);
      }
    });

    // A comes too near, and stays there until he turns round.
    let helped = false;
    for (const t0 = Date.now(); Date.now() - t0 < CATCH_MS; await ctx.sleep(500)) {
      const s = await look();
      if (s.ja >= 110) { r.caught = true; break; }
      await keepB(s);
      if (s.ta && s.da > 300) await a.cmd(`snapto:${Math.round(s.ta.x)},${Math.round(s.ta.y + 180)},${Math.round(s.ta.z + 10)}`);
      if (!helped && Date.now() - t0 > HELP_MS) {
        helped = true;
        seam(ctx, a, 'ForceGreeting on him: he did not turn round by himself');
        await runLine(ctx, a, TAREN, 'ForceGreeting', 20_000).catch((e) => ctx.log(`  ${e.message}`));
      }
    }
    if (r.caught) {
      ctx.log(`A was seen; B, never nearer than ${Math.round(r.bNearest)} units, goes on`);
      await closeAll(a).catch((e) => ctx.log(`${a.name}: ${e.message}`));
      for (const t0 = Date.now(); Date.now() - t0 < WALK_MS; await ctx.sleep(700)) {
        const s = await look();
        // A few seconds even at 30: the credit of A's 110 must have had its time.
        if (s.jb >= 30 && (r.slip || Date.now() - t0 > 10_000)) break;
        await keepB(s);
      }
    }
    const [how, why] = judge(r);
    if (how === 'ok') v.ok(1851, why); else if (how === 'bad') v.fail(1851, why); else v.skip(1851, why);
  });
}
