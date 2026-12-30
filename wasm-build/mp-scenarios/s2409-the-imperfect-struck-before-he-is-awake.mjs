// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2409: THE IMPERFECT IS KILLED BEFORE HE IS AWAKE, AND THE DOOR BEHIND HIM OPENS (OT3-3551, finding 2625). Tribunal, the Dome of the Imperfect. Two strangers, script classes on.
//   A comes in, as from the Hall of Mileitho, and strikes from there: he sleeps until somebody has been within 1500 units of him for 8 s. The fight is private, he dies, and the world has lost nobody.
//     Wanted: the door to the Dome of Sotha Sil lets A through.
//   B, who has not killed him, comes in afterwards. Wanted: he stands for B, and the door is shut. B wakes him, kills him, and the door lets B through.
// s2031 plays B's half, and waits until he is awake on purpose.
// CONTROL on images without the mend (the server's quest tables): A's line red, "the door stays shut", and B's line HELD: B's kill is one in everybody's world, whose count the old door asks. An old build is red here only for
//   the first kill of him in a world; the harness starts each run with a new one.
// NOT JUDGED: no private fight began, or not for A; A did not kill him; the world's count of him was not 0 when A stood at the door (that opens it on every build); A's own count never came; A or B fell on the way; B found
//   him asleep to the end, and so had a private fight too.
// SEAMS (logged): the ways by PositionCell and snapto:, the health, the blows by hitn: (400 of his 2000 each), the door by activate:. NOT PLAYED: a friend in the party, an arrow or a sword in the hand, somebody
//   without a kill at the door after the world's count has risen (the old door lets them walk through; deathgate694.test.ts and questscan.test.ts).
// THE MEND IS IN THE JOIN: where it is not in the tree the part is played only when named, S2409_ONLY=262501. The quest tables are made from the tree, so for the control either this
//   file and its helpers are laid over the old tree, or, easier, today's tree and images get HARNESS_PHASE_TABLES=<tables built by the old scan-quests.mjs>, a directory in the checkout, named as the container sees it. The log then says
//   "world class" for the door's script; "client class" means that it was no control.
// RETAIL DATA with Tribunal, phase tables, managed peer, TEST_HOOKS. About 9 minutes, a guess from s2031. Unrun at commit time. Pinned by server/test/s2409plan.test.ts, the places also by s2031plan.test.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCRIPT_CLASSES_RULES, killTally, killUntil, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { LONG } from './_journey.mjs';
import { cellOf, snapTo } from './_dayone.mjs';
import { TRIBUNAL, jump, runLine, seam } from './_trib.mjs';
import { Unjudged, first, inTree, low, ofPlayer, players, runParts, strong, tablesEnv, until } from './_parts.mjs';
import { PREP_CELL as SHOP } from './_heart.mjs';
import { AT, BEYOND, BOSS, BOSS_DOOR, BOSS_SCRIPT, DOME, VIA } from './s2031-heart-and-clockwork.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 22 * 60_000;
export const CLAIMS = { 262501: 'whoever has killed the Imperfect, asleep or awake, gets through the door behind him, and nobody else' };
export const NEEDS = { 262501: ['server/tools/scan-quests.mjs', 'export function deadCountGate(text)'] };
export const { ORDER, EXTRA } = inTree([262501], NEEDS);
export const LIMIT_MS = { 262501: 20 * 60_000 };
export const LOOKS = { 262501: [[], [BOSS], /imperfect|phase\.fork|player\.death/i] };

/** Where the door of the Hall of Mileitho sets a player down: outside the 1500 units at which he begins to wake. HALFWAY: one snap (1024) from there and from the door behind him. */
export const ENTRY = { x: 3904, y: 3328, z: 12384 }, HALFWAY = { x: 3904, y: 4150, z: 12300 };
export const BLOW = 400, STEPS = 10, SHUT_MS = 12_000;

/** A's scene: null when it was the one meant, else why nothing can be judged. `forks`: the private fights of his that began; `a`: A's id then; `world`: how many of him the world has lost; `own`: how many A has. */
export function notTheScene({ forks, a, world, own }) {
  if (!forks.length) return 'no private fight began: he was awake already';
  if (!forks.some((e) => Number(e.attacker) === Number(a))) return `the private fight is not A's (${forks.map((e) => e.attacker).join(', ')}, A is ${a})`;
  if (world !== 0) return `the world has lost ${world} of him: the door opens for everybody then`;
  if (!(own >= 1)) return "A's own count of him never came";
  return null;
}

const his = (ctx, event) => srvEvents(ctx, event, 1e9).filter((e) => low(e.refId ?? e.recordId) === BOSS);
const inCell = (cell) => `String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(low(cell))}`;
const deaths = (ctx, c) => srvEvents(ctx, 'player.death', 1e9).filter((e) => e.name === c.name).length;
/** The world's count of him (world.db, written with the kill). */
async function worldLost(ctx) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(ctx.serverDataDir, 'world', 'world.db'), { readOnly: true });
  try { return db.prepare('SELECT COALESCE(SUM(n), 0) AS n FROM kill WHERE lower(ref_id) = ?').get(BOSS).n; } finally { db.close(); }
}
/** Into the Dome, where the door from the Hall sets one down. No pause: he is asleep, but others may have woken him. */
async function enter(ctx, c) {
  seam(ctx, c, `into "${DOME}" by PositionCell`);
  await runLine(ctx, c, VIA[low(SHOP)], `Player->PositionCell ${ENTRY.x} ${ENTRY.y} ${ENTRY.z} 0 "${DOME}"`);
  await c.waitFor(inCell(DOME), LONG, `${c.name} is in the Dome`);
  await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 180_000, `${c.name}: the simulator holds the Dome`);
}
const toDoor = async (ctx, c) => {
  await snapTo(ctx, c, HALFWAY, { cell: DOME, what: 'halfway to the door' });
  await snapTo(ctx, c, AT.bossDoor, { cell: DOME, what: 'the door to Sotha Sil' });
};
/** Does the door let `c` through within `ms`? Used once more after a while, as one does. */
async function letsThrough(ctx, c, ms) {
  for (const end = Date.now() + ms; Date.now() < end;) {
    await c.cmd(`activate:${BOSS_DOOR}`);
    if (await until(ctx, () => c.eval(inCell(BEYOND)), Math.min(15_000, end - Date.now()))) return true;
  }
  return false;
}
async function kill(ctx, c) {
  const n = deaths(ctx, c), k = await killUntil(ctx, c, BOSS, { dmg: BLOW, every: 1_500, budgetMs: 90_000 });
  if (k.n < 0) throw new Unjudged(`${c.name} did not kill him (${k.how}${k.why ? `: ${k.why}` : ''})`);
  if (deaths(ctx, c) > n) throw new Unjudged(`${c.name} fell in the fight`);
  ctx.log(`   ${c.name} killed him in ${k.n} blows (${k.how})`);
}
const ownCount = async (ctx, c) => (await until(ctx, async () => { const t = await killTally(c); return t?.rec === BOSS && t.n >= 1 ? t : null; }, 20_000))?.n ?? 0;

async function theDoor(ctx, P, n) {
  const [a, b] = await P.setup('two strangers, strong enough for him', async () => {
    const { cs } = await players(ctx, P, 's09', SHOP, 2);
    for (const c of cs) await waitClasses(c);
    try { ctx.log(`   the door's script is ${JSON.parse(readFileSync(join(tablesEnv().OMW_PHASE_TABLES, 'script-classes.json'), 'utf8')).sothaimperfectdoor.run} class in the tables used`); } catch (e) { ctx.log(`   the class of the door's script: ${first(e)}`); }
    await strong(ctx, P, cs, STEPS);
    return cs;
  });

  // --- A, before he is awake
  await P.setup('A kills him before he is awake', async () => {
    const forks = his(ctx, 'phase.fork').length;
    await enter(ctx, a);
    await a.waitFor(standingExpr(BOSS), 120_000, 'A sees him');
    seam(ctx, a, `the Imperfect killed by hitn: blows of ${BLOW}, from the way in`);
    await kill(ctx, a);
    const own = await ownCount(ctx, a), world = await worldLost(ctx);
    ctx.log(`   A has ${own} of him, the world has lost ${world}`);
    const why = notTheScene({ forks: his(ctx, 'phase.fork').slice(forks), a: await a.eval('window.omw.state.playerId'), world, own });
    if (why) throw new Unjudged(why);
    await toDoor(ctx, a);
  });
  const through = await letsThrough(ctx, a, LONG);
  const now = await P.setup("the world's count once more", () => worldLost(ctx));
  if (now !== 0) throw new Unjudged(`the world lost ${now} of him while A was at the door`);
  ofPlayer(ctx, P, n, a, through ? null : 'killed him in a private fight, and the door stays shut', 'killed him before he was awake, and the door let A through');

  // --- B, who has not killed him
  await P.setup('A is away again', async () => { const here = low(await cellOf(a)); await jump(ctx, a, VIA[here], SHOP, AT.shop, 'the way back is not played'); });
  await P.setup('B is in the Dome', () => enter(ctx, b));
  if (!await b.waitFor(standingExpr(BOSS), 120_000, 'he stands').then(() => true, () => false)) { ofPlayer(ctx, P, n, b, 'has not killed him, and he is not there'); return; }
  const orders = srvEvents(ctx, 'world.script_order', 1e9).length;
  await P.setup('B is at the door', () => toDoor(ctx, b));
  if (await letsThrough(ctx, b, SHUT_MS)) { ofPlayer(ctx, P, n, b, 'has not killed him, and the door let B through'); return; }
  await P.setup('B wakes him and kills him', async () => {
    const forks = his(ctx, 'phase.fork').length;
    if (!await until(ctx, () => srvEvents(ctx, 'world.script_order', 1e9).slice(orders).some((e) => e.kind === 'aisetting' && low(e.script) === BOSS_SCRIPT), 45_000)) ctx.log('   NOTE: no order of his script to wake reached the server in 45 s; struck all the same');
    await ctx.sleep(3_000);
    if (!await b.eval(standingExpr(BOSS))) throw new Unjudged('he was gone from B before B struck him');
    seam(ctx, b, `the Imperfect killed by hitn: blows of ${BLOW}, at the door`);
    await kill(ctx, b);
    if (his(ctx, 'phase.fork').length > forks) throw new Unjudged("B's fight was private too: he was not awake");
    if (!await ownCount(ctx, b)) throw new Unjudged("B's own count of him never came");
    ctx.log(`   the world has lost ${await worldLost(ctx)} of him now`);
    await snapTo(ctx, b, AT.bossDoor, { cell: DOME, what: 'the door to Sotha Sil' });
  });
  ofPlayer(ctx, P, n, b, await letsThrough(ctx, b, LONG) ? null : 'killed him awake, and the door stays shut', 'had him standing and the door shut, killed him awake, and the door let B through');
}

export const PARTS = { 262501: (ctx, P) => theDoor(ctx, P, 262501) };

export default async (ctx) => {
  if (!TRIBUNAL) { ctx.log('SKIP: Morrowind.esm + Tribunal.esm required in play/mwdata'); return; }
  await runParts(ctx, SHOP, { id: 's2409', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2409_ONLY);
};
