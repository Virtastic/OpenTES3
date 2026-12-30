// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2476: FALCO GALENUS FALLS IN THE ATTACK THE PLAYER GUARDS HIM AGAINST, AND THE EAST EMPIRE COMPANY GOES ON (OT3-3715, finding 2695). One player.
//   269501  CO_12: Falco asks for a guard, ColonyAssassin sets Baslod and then Capiton Popillius and Cimber Valerius on him. He falls while the stage is 20: his script writes 200. Then the player kills the two.
//           WANTED: two game hours (four real minutes) later he stands again, CO_12 reads 100, and his own line pays and gives 110. The player stays in the place all the while; when he is not to be seen, once more after a new login.
//           Without the mend he is dead for good and CO_12 reads 200: a line of some twelve quests is over.
// WHO KILLS HIM. The two, and never the player: whoever killed him on purpose has lost him (comeback.ts ownHand), and one blow at him is an assault. He has 500 health and they seldom manage it, so his own script sets his health to WEAK.
// NOT JUDGED: the attack was not ordered; his health did not go down; he still stands KILL_MS after the order; CO_12 did not read 200 after his death (more than two minutes after the order he counts as killed by nobody the player fought: he comes back the same way, falcoagain2695.test.ts); the two were not counted
//   as dead; the hours did not pass.
// PRINTED, not judged: how far from the post the colony's script had given him he stands.
// SEAMS (logged): the company, CO_Choice 40, ColonySide 1, ColonyState 20 (as s1341), Falco put at his post by the colony script's own line, more health for the player, Falco's health by SetHealth, hitn: blows at the two.
// NOT PLAYED: friends at different stages, a second loss, the switch off, Carnius's side (falcoagain2695.test.ts).
// SERVER ONLY. RETAIL DATA with Bloodmoon + phase tables + managed peer + TEST_HOOKS, script classes on. About 13 minutes, a guess. Unrun at commit time. server/test/s2476plan.test.ts.
import { tallyAtLeastExpr } from './_dayone.mjs';
import { LONG, joinFresh } from './_journey.mjs';
import { SCRIPT_CLASSES_RULES, hitUntil, killedExpr, peerLines, rowOf, srvEvents, standingExpr } from './_phase.mjs';
import { RESET_REAL_MS, SHARED_RESET_HOURS } from './_qmrun.mjs';
import { BLOODMOON, goOut, seamGlobal, seamStage, stageIs, talkLines } from './_solstheim.mjs';
import { inDialogue, runLine, seam, stageNow, stageWithin } from './_trib.mjs';
import { closeAll, goodbye } from './_dialogue.mjs';
import { Unjudged, inTree, ofPlayer, players, runParts, strong, tablesEnv, until } from './_parts.mjs';
import { CAPITON, CARNIUS, CIMBER, COLONY, COLONY_STATE, FALCO, FALCO_POST, LINES, SHRINE, START } from './s1341-raven-rock-falco-attack.mjs';
import { weaken } from './_orders.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = SCRIPT_CLASSES_RULES + '\n[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
export const CLAIMS = { 269501: 'Falco, lost in the attack, comes back once, and his quest goes on' };
export const NEEDS = { 269501: ['server/src/phase/comeback.ts', 'export const ownHand = (d: {'] };
export const { ORDER, EXTRA } = inTree([269501], NEEDS);
export const LIMIT_MS = { 269501: 32 * 60_000 };
export const QUEST = 'co_12', LOST = 200, AGAIN = 100, PAID = 110, WEAK = 40, KILL_MS = 110_000;
export const LOOKS = { 269501: [[QUEST], [FALCO, CAPITON, CIMBER], /phase\.(needed_dead|respawned|fork)|quest\.(stage_back|ondeath)|script_order|player\.death/] };
/** Falco's two lines about the attack: the request (CO_12 10) and the thanks at 100 (110). */
export const [ASKS, PAYS] = LINES.filter((l) => l.npc === FALCO).map((l) => l.info);
const COMPANY = 'east empire company';

/** What the end says: null = as it should be, else what is wrong. */
export function judge({ stands, stage, paid, relogged }) {
  if (!stands) return `Falco is dead and stays dead, and ${QUEST} reads ${stage} for good`;
  if (stage !== AGAIN) return `Falco stands again and ${QUEST} reads ${stage}, not ${AGAIN}: he has nothing to say`;
  if (paid !== PAID) return `Falco stands again at ${AGAIN}, and his thanks did not come (${QUEST} ${paid})`;
  return relogged ? 'Falco came back, but this page showed him only after a new login' : null;
}
const hoursOf = async (c) => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"')) || '{}').abs);
const ordersOn = (ctx, who) => peerLines(ctx).filter((l) => new RegExp(`\\[mp\\] script order combat on ${who} by player \\S+ \\(colonyassassin\\)`, 'i').test(l)).length;
const needed = (ctx) => srvEvents(ctx, 'phase.needed_dead', 1e9).length;
const deaths = (ctx) => srvEvents(ctx, 'player.death', 1e9).length;

export const PARTS = {
  async 269501(ctx, P) {
    let { c, boot, fell } = await P.setup('Falco falls in the attack, and then the two who attacked him', async () => {
      if (!BLOODMOON) throw new Unjudged('no Bloodmoon.esm');
      const { cs: [c], boot } = await players(ctx, P, 'guard', SHRINE, 1);
      seam(ctx, c, `faction:${COMPANY}:1`);
      await c.cmd(`faction:${COMPANY}:1`);
      for (const [q, n] of Object.entries(START.b.journal)) await seamStage(ctx, c, q, n, 'the side taken at the crossroads (s1220)');
      await seamGlobal(ctx, c, 'ColonySide', START.b.globals.colonyside, 'the same');
      await seamGlobal(ctx, c, 'ColonyState', COLONY_STATE, 'the colony built up to this quest');
      await strong(ctx, P, [c], 8);
      await goOut(ctx, c, CARNIUS, { x: FALCO_POST.x + 150, y: FALCO_POST.y, z: FALCO_POST.z }, COLONY);
      await c.waitFor(standingExpr(FALCO), LONG, 'Falco stands in the colony');
      seam(ctx, c, "Falco to his post by ColonyTimer's own line");
      await runLine(ctx, c, FALCO, 'Position -199788.719 160287.656 995.345 90');
      await ctx.sleep(5_000);
      const [orders, died] = [[CAPITON, CIMBER].map((w) => ordersOn(ctx, w)), deaths(ctx)];
      await talkLines(ctx, c, FALCO, { steps: [{ topic: 'assassinated', info: ASKS }], keepOpen: true });
      // Said aloud: ColonyAssassin stands still while a menu is open, and on 28 December the talk stayed open after its goodbye.
      const bye = await goodbye(c).then(() => 'closed', (e) => `FAILED: ${String(e.message).slice(0, 500)}`);
      await ctx.sleep(2_000);
      ctx.log(`   the goodbye: ${bye}; still in the conversation 2 s later: ${await inDialogue(c)}, mode "${await c.eval('window.omw.state.uiMode||""')}"`);
      if (await inDialogue(c)) { ctx.log('   A CONVERSATION THAT DID NOT CLOSE: closed by the bot, to go on'); await closeAll(c); }
      await stageIs(c, QUEST, 10, "Falco's request");
      // He calls whoever stands more than 512 units off back to him (ColonyFalco's ForceGreeting), and ColonyAssassin waits while he talks:
      // on 28 December the bot stood in that second talk until the end. A player says goodbye.
      const attacked = async () => {
        if (await inDialogue(c)) { ctx.log('   Falco called: goodbye'); await goodbye(c).catch(() => closeAll(c)); }
        return [CAPITON, CIMBER].every((w, i) => ordersOn(ctx, w) > orders[i]);
      };
      if (!await until(ctx, attacked, 90_000)) throw new Unjudged('the simulator never got the order to attack Falco');
      const ordered = Date.now(), before = needed(ctx);
      if (await stageNow(c, QUEST) !== 20) throw new Unjudged(`${QUEST} ${await stageNow(c, QUEST)} as the attack begins`);
      if (await inDialogue(c)) await closeAll(c).catch(() => {});
      const fallen = () => c.eval(killedExpr(FALCO));
      await weaken(ctx, c, 'colonyfalco', FALCO, WEAK, fallen);
      if (!await until(ctx, fallen, Math.max(0, ordered + KILL_MS - Date.now()))) throw new Unjudged(`the two did not kill Falco within ${KILL_MS / 1000} s of the order`);
      ctx.log(`   Falco fell to the two ${Math.round((Date.now() - ordered) / 1000)} s after the order`);
      if (!await stageWithin(c, QUEST, LOST, 30_000)) throw new Unjudged(`${QUEST} reads ${await stageNow(c, QUEST)} after his death, not ${LOST}`);
      for (const w of [CAPITON, CIMBER]) {
        if (await hitUntil(ctx, c, w, killedExpr(w), { dmg: 400, budgetMs: 90_000 }) < 0) throw new Unjudged(`${w} did not fall`);
        // The page names the last death only; the server's word that his two hours run says that both are counted.
        if (!await until(ctx, async () => await c.eval(tallyAtLeastExpr(w, 1)) || needed(ctx) > before, 30_000)) throw new Unjudged(`${w} is not counted as dead`);
      }
      if (deaths(ctx) > died) throw new Unjudged('the player died in the attack');
      if (await stageNow(c, QUEST) !== LOST) throw new Unjudged(`${QUEST} reads ${await stageNow(c, QUEST)} with both attackers dead`);
      return { c, boot, fell: await hoursOf(c) };
    });
    const over = (h) => P.setup(`${h} game hours later`, async () => {
      if (!await until(ctx, async () => await hoursOf(c) >= fell + h, RESET_REAL_MS, 5_000)) throw new Unjudged(`the clock did not come to ${h} hours`);
    });
    const stood = () => until(ctx, () => c.eval(standingExpr(FALCO)), 45_000);
    await over(SHARED_RESET_HOURS + 0.3);
    let stands = !!await stood(), relogged = false;
    if (!stands) {
      c = await P.setup('a new login', async () => { P.off(c); await c.close(); await ctx.sleep(4_000); const n = await joinFresh(ctx, 'guard-a', boot); P.on(n); return n; });
      stands = relogged = !!await stood();
    }
    // The stage goes back as he rises; a page that was still loading gets it a real minute later.
    if (stands) await stageWithin(c, QUEST, AGAIN, 90_000);
    const stage = await stageNow(c, QUEST);
    let paid = null;
    if (stands && stage === AGAIN) {
      const at = await rowOf(c, FALCO);
      if (at?.x !== undefined) ctx.log(`   he stands ${Math.round(Math.hypot(at.x - FALCO_POST.x, at.y - FALCO_POST.y))} units from his post`);
      await P.setup('a talk with him', () => talkLines(ctx, c, FALCO, { steps: [{ topic: 'assassinated', info: PAYS }] }));
      await stageWithin(c, QUEST, PAID, 30_000);
      paid = await stageNow(c, QUEST);
    }
    ofPlayer(ctx, P, 269501, c, judge({ stands, stage, paid, relogged }), `Falco stood again after two hours, ${QUEST} went back to ${AGAIN}, and he paid (${PAID})`);
  },
};

export default (ctx) => runParts(ctx, COLONY, { id: 's2476', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2476_ONLY);
