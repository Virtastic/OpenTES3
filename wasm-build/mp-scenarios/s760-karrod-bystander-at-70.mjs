// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s760: A BYSTANDER IN THE SAME DUEL STAGE DOES NOT RUN THE FOUGHT ACTOR'S YIELD SCRIPT (OT3-718).
// s714 has B beside A's duel without the quest, so karrodScript's gate (TR_Champion >= 70) never
// opens on B's engine. Here B is at TR_Champion 70 when A beats Karrod. Karrod's health is the peer's
// and is the same on every screen. Before OT3-718, B's copy of karrodScript saw him beaten and set
// B's per-character story global KarrodBeaten = 1. It also ordered StopCombat, and the OT3-715 block
// stopped only its ForceGreeting. B's own duel then never yielded, because the KarrodBeaten == 0
// gate had already passed. Now the server tells B's client that it is a bystander of that fight
// (ForcedGreeting {mine:false}), and B's engine holds Karrod's local script.
// What it proves:
//   1. A plays s714's duel for real (both topics, real blows, the yield greeting, the reward).
//   2. B, at TR_Champion 70 and beside A the whole time: KarrodBeaten stays 0 on B's engine and in
//      B's stored record, and no greeting opens on B's screen.
//   3. B then lands blows on Karrod. B becomes a fighter, the hold lifts, and the yield plays for
//      B: KarrodBeaten reaches 1 or more, and his greeting opens on B's screen.
// THE HOOKS: quest: (TR_Bamz 100, B's TR_Champion 70), gvar: KarrodFightStart 2, toughen, hitn:.
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import { hitUntil } from './_phase.mjs';
import { LONG, globalOf, toughen } from './_journey.mjs';
import { goodbye } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import { MARKS, findings, globalByHook, inDialogue, pair, relogBoth, skipped, stageByHook, stored, storedGlobal } from './_trib.mjs';
import { KARROD, KARROD_AT, THRONE, duel } from './s714-tribunal-karrod-duel.mjs';

export { managedPeer, serverEnv, bootTimeoutMs } from './s714-tribunal-karrod-duel.mjs';
export const timeoutMs = 30 * 60_000;

const beatenExpr = (min) => `(function(){var g=JSON.parse(window.omw.state.globalVars||"{}");for(var k in g)if(k.toLowerCase()==="karrodbeaten"&&Number(g[k])>=${min})return true;return false;})()`;

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  const { a, b, boot } = await pair(ctx, 'kby', THRONE);
  await Promise.all([toughen(ctx, a, 4), toughen(ctx, b, 4)]);

  // --- 2 (set up). B is in the duel stage, so karrodScript's gate is open on B's engine.
  await stageByHook(ctx, b, 'tr_champion', 70, "karrodScript's gate is open on B's engine");
  // Retail cannot reach stage 70 without KarrodFightStart 2 (A gets it from duel()'s hook). Without it
  // karrodScript resets Karrod to 634 health on every blow B lands, and he kills B (d28601ee, diag/s760.md).
  await globalByHook(ctx, b, 'KarrodFightStart', 2, "B's KarrodFightStart is 2, as retail sets it before stage 70");
  if (Number(await globalOf(b, 'karrodbeaten')) !== 0) f.add(`B's KarrodBeaten is ${await globalOf(b, 'karrodbeaten')} before anyone fought`);

  // --- 1. A's duel, B beside it.
  await duel(ctx, a, 0, f);
  await ctx.sleep(8_000);
  if (await inDialogue(b)) { f.add("Karrod's yield greeting opened on B's screen"); await goodbye(b).catch(() => {}); }
  const bBeaten = Number(await globalOf(b, 'karrodbeaten'));
  if (bBeaten !== 0) f.add(`B's KarrodBeaten is ${bBeaten} after A's duel: B's copy of karrodScript ran the beat B did not fight`);

  // --- 3. B fights the beaten Karrod: B is now a fighter, the hold lifts, the yield is B's.
  await snapTo(ctx, b, { x: KARROD_AT.x + 160, y: KARROD_AT.y + 120, z: KARROD_AT.z }, { cell: THRONE, within: 700, what: 'facing Karrod' });
  // B's blows as A's (s714 duel: 60 every 1.5 s, 300 s). Karrod has 634 health and "regenerate
  // [ability]"; karrodScript yields at <= 100. In B's world he was never beaten (A's duel was A's
  // fork, the copy @0x4c), so B starts against a full Karrod, and 20 a blow (sweep of 468af73c,
  // both tries) never outran his regeneration in 180 s: the finding blamed the hold.
  const n = await hitUntil(ctx, b, KARROD, `(${beatenExpr(1)}||window.omw.state.uiMode==="Dialogue")`, { dmg: 60, every: 1_500, budgetMs: 300_000 });
  if (n < 0) f.add(`Karrod never yielded to B once B fought him (KarrodBeaten ${await globalOf(b, 'karrodbeaten')}; Karrod on B's screen ${await b.eval(`JSON.stringify(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(KARROD)}]||null)`)}): his health never fell to 100, or the hold did not lift`);
  else {
    await b.waitFor('window.omw.state.uiMode==="Dialogue"', LONG, 'x').catch(() => f.add("Karrod's yield greeting never opened on B's screen after B fought him"));
    if (await inDialogue(b)) await goodbye(b).catch(() => {});
  }

  // --- The stored records, read after a relog (the write-behind flushed).
  await ctx.sleep(6_000);
  await relogBoth(ctx, a, b, 'kby', boot);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  if (Number(storedGlobal(sa, 'karrodbeaten')) !== 2) f.add(`A's stored KarrodBeaten: ${storedGlobal(sa, 'karrodbeaten')}`);
  if (n >= 0 && !(Number(storedGlobal(sb, 'karrodbeaten')) >= 1)) f.add(`B's stored KarrodBeaten after B's own yield: ${storedGlobal(sb, 'karrodbeaten')}`);
  f.check('a bystander at the same duel stage');
  ctx.log("PASS: A's beat of Karrod never ran on B's engine; B's own blows played the yield for B");
}
