// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1568: A CHEST NOBODY OPENED STILL KEEPS WHAT A FRIEND OR A QUEST DID TO IT (OT3-1063 findings
// 159, 160, 161: the engine fills a container lazily). A content chest that nobody on this engine
// has opened holds an UNRESOLVED store; the first resolve() (a window, a Lua remove's delayed
// removal, an add) zeroes every ref and refills the record's list. Before the fixes:
//   160 (OT3-1633): a friend's take, applied as a delta to a chest this engine never opened, was
//       undone by the removal's own resolve(): the item came back on the friend's screen.
//   161 (OT3-1634): a quest's invDelta (a RemoveItem the character's own world holds) laid on an
//       unopened chest after a fresh load was undone the same way.
//   159 (OT3-1630): a merchant crate's row written on cell entry was wiped by the Barter window's
//       first resolve(): a bought item was for sale again after a relog.
//
// Arrille's Tradehouse (Seyda Neen; Morrowind.esm, every ref unlocked and of a record unique in
// the cell; the plan test reads them from the ESM):
//   SACK     com_sack_01_saltrice_10  c:331570:0  10 ingred_saltrice_01      (cellar)
//   CUPBOARD com_cupboard_01_glasses  c:331496:0   4 misc_de_glass_green_01  (upper floor)
//   CRATE    crate_01_iron_weapons2   c:331576:0   the shop's only iron tanto (Arrille's Barter)
// The tables are the scanner's real ones plus CUPBOARD as a ref a quest removes from (questTables,
// as s209 adds its door): retail has no quest RemoveItem on an unopened chest in reach.
//
//   0. A and B (two characters, no party) boot in the shop. Neither opens anything yet.
//   1. A goes beside SACK and takes all 10 saltrice (chest:open + chesttake, A's engine). Loot is
//      per character (OT3-82): B never opened SACK, and B's own engine copy (contstates, a read that
//      does not resolve) still holds its 10, before and after B opens it (B's ContainerState view
//      10), and B's take gets B's own 10. (OT3-1633: the first version asserted B saw 0, a shared-
//      loot rule v2 does not have; finding 160 is the shared-row case, pinned by the Lua runner.)
//   2. 161. A's quest removes 2 green glasses from CUPBOARD (the mwscript: hook runs RemoveItem on
//      the content ref, a dialogue-result line): A's facts hold invDelta -2 on it, B's nothing. A
//      relogs (a fresh engine: the cell state carries invDeltas). A's engine copy of the still
//      unopened cupboard holds 2 after the wait, B's holds 4. Each opens it: A's view 2, B's 4.
//   3. 159. A buys the iron tanto through Arrille's Barter window. B's window still offers B's own
//      (crate stock is per character, OT3-640/OT3-82; OT3-1635 proof 13).
//      A relogs: A still holds it, and A's window does not offer it again.
// HOOKS (TEST_HOOKS): chest:adopt/open, chesttake, contstates, mwscript:, count:, give:, the quest
// bot's talk:/service:/barter: rows. RETAIL DATA + managed peer + the scanner's tables + an engine
// baked with 5697dfd35/270c45f35/c34ed2fc2 (findings 159-161). Unrun at commit time.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: taking Albecius' saltrice raises no fight (a small
// theft bounty is fine); the invDelta capture keys the item lower-cased; contstates reads a cupboard B
// never opened without resolving it (the Lua getAll does not resolve).
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BOOT, RETAIL, STEP, factsOf, ownerToken, realTables } from './_phase.mjs';
import { buy, closeAll, goodbye, offer, openService, talkTo } from './_dialogue.mjs';
import { countOf, countUntil, relogFresh } from './_journey.mjs';
import { scriptMove, seam } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;

export const SHOP = "Seyda Neen, Arrille's Tradehouse";
export const SHOP_KEY = SHOP.toLowerCase();
export const SACK = { id: 'com_sack_01_saltrice_10', ref: 'c:331570:0', item: 'ingred_saltrice_01', n: 10, at: { x: -231, y: -5604, z: -398 } };
// ref: the phase table's row key (content refs end :0 there); key: the refKey the per-character
// facts carry (:1, as VODUNIUS in _phase.mjs). Proof 16cdd7c5 read the facts by ref and missed A's
// invDelta -2, which was there under c:331496:1 (OT3-1635).
export const CUPBOARD = { id: 'com_cupboard_01_glasses', ref: 'c:331496:0', key: 'c:331496:1', item: 'misc_de_glass_green_01', n: 4, take: 2 };
export const CRATE = { id: 'crate_01_iron_weapons2', ref: 'c:331576:0', item: 'iron tanto' };
export const MERCHANT = 'arrille';
const SHOP_RE = /^seyda neen, arrille's tradehouse$/i;
const SETTLE_MS = 20_000; // the barter settle (10 s) plus round trips
const RESOLVE_WAIT_MS = 6_000; // past a Lua remove's delayed removal (the frame after) on a loaded client

export const serverEnv = () => { const d = questTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };

/** Adds CUPBOARD to a phase-refs object as a ref some quest removes from (what the scanner writes). */
export function withQuestRef(refs) {
  const out = { ...refs, [SHOP_KEY]: { ...(refs[SHOP_KEY] ?? {}) } };
  out[SHOP_KEY][CUPBOARD.ref] = { id: CUPBOARD.id, ops: ['removeitem'], stages: [] };
  return out;
}
let tablesDir;
function questTables() {
  if (tablesDir !== undefined) return tablesDir;
  const d = realTables();
  if (!d) return (tablesDir = null);
  const out = mkdtempSync(join(tmpdir(), 's1568-tables-'));
  for (const f of readdirSync(d)) copyFileSync(join(d, f), join(out, f));
  let refs = {};
  try { refs = JSON.parse(readFileSync(join(out, 'phase-refs.json'), 'utf8')); } catch { /* none */ }
  writeFileSync(join(out, 'phase-refs.json'), JSON.stringify(withQuestRef(refs)));
  return (tablesDir = out);
}

/** The count of `item` in a contstates answer ('chest|<id>=3x.../...;1x...', 'none', 'no-holder', 'error:...').
 *  null when the answer is not a read of the holder. */
export function contCount(answer, item) {
  const s = String(answer ?? '');
  const eq = s.indexOf('=');
  if (eq < 0 || s.slice(0, eq).split('|')[1]?.toLowerCase() !== item.toLowerCase()) return null;
  const v = s.slice(eq + 1);
  if (v === 'none') return 0;
  if (v === 'no-holder' || v.startsWith('error:')) return null;
  return v.split(';').reduce((n, one) => n + Number(one.split('x')[0] || 0), 0);
}
/** The count of `item` in the server's ContainerState view of `key`, or null before any state. */
export function viewCount(items, key, item) {
  const v = items?.[key];
  if (!v) return null;
  let t = 0;
  for (const k of Object.keys(v)) if (k.toLowerCase() === item.toLowerCase()) t += Number(v[k] || 0);
  return t;
}

async function adopt(c, rec) {
  await c.eval('window.omw.state.chestAdopted = ""; 1');
  await c.cmd(`chest:adopt:${rec}`);
  await c.waitFor('String(window.omw.state.chestAdopted||"") !== ""', STEP, `${c.name}: chest:adopt:${rec} ran`);
  const key = String(await c.eval('window.omw.state.chestAdopted'));
  assert.notEqual(key, 'none', `${c.name}: no ${rec} in ${SHOP}`);
  return key;
}
/** The adopted chest's count of `item` on c's OWN engine (no open, no resolve). */
async function engineCount(c, item) {
  await c.eval('window.omw.state.contStates = ""; 1');
  await c.cmd(`contstates:chest:${item}`);
  await c.waitFor('String(window.omw.state.contStates||"") !== ""', STEP, `${c.name}: contstates answered`);
  const ans = String(await c.eval('window.omw.state.contStates'));
  const n = contCount(ans, item);
  assert.notEqual(n, null, `${c.name}: contstates could not read the chest: ${ans}`);
  return n;
}
/** Opens the adopted chest and returns the server view's count of `item` once a state arrived. */
async function openView(c, key, item) {
  await c.eval('window.omw.state.containerItems = "{}"; 1');
  await c.cmd('chest:open');
  const has = `Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.containerItems||"{}"), ${JSON.stringify(key)})`;
  await c.waitFor(has, STEP, `${c.name}: no ContainerState for ${key} after chest:open`);
  return viewCount(JSON.parse(String(await c.eval('window.omw.state.containerItems||"{}"'))), key, item);
}
async function inShop(c) {
  await c.waitFor(`${SHOP_RE}.test(String(window.omw.state.cell||""))`, STEP, `${c.name} is in "${SHOP}"`);
  await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
  await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(MERCHANT)}]`, 300_000, `${c.name} sees ${MERCHANT} (the peer holds the shop)`);
}
async function offered(ctx, c, id) {
  await talkTo(ctx, c, MERCHANT);
  await openService(c, 'Barter');
  await ctx.sleep(5_000); // the crate's ContainerState has arrived
  return buy(c, id, 1, { allowFail: true });
}
const factOn = (facts, ref) => {
  for (const c of (facts?.cells ?? [])) if (String(c.cellKey).toLowerCase() === SHOP_KEY) for (const f of (c.facts ?? [])) if (f.refKey === ref) return f.fact;
  return undefined;
};
const deltaOf = (fact, item) => {
  if (fact?.t !== 'invDelta') return 0;
  for (const [k, v] of Object.entries(fact.items ?? {})) if (k.toLowerCase() === item) return Number(v);
  return 0;
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: SHOP };
  let a = await ctx.launchClient('uc-a', '', boot);
  let b = await ctx.launchClient('uc-b', '', boot);
  const nameA = `uc-a-${ctx.runId}`, nameB = `uc-b-${ctx.runId}`;
  for (const c of [a, b]) await inShop(c);
  const token = await ownerToken(ctx);
  ctx.log('ok 0: A and B in the shop, nothing opened');

  // --- 1. Finding 160: A's take reaches B's never-opened copy of the sack.
  const sackA = await adopt(a, SACK.id);
  const sackB = await adopt(b, SACK.id);
  assert.equal(await engineCount(b, SACK.item), SACK.n, `B's untouched sack does not hold its ${SACK.n} saltrice`);
  seam(ctx, a, `beside ${SACK.id} by PositionCell (the walk is not played)`);
  await scriptMove(ctx, a, MERCHANT, `Player->PositionCell ${SACK.at.x + 80} ${SACK.at.y} ${SACK.at.z + 10} 90 "${SHOP}"`, SHOP_RE, 'beside the sack');
  assert.equal(await adopt(a, SACK.id), sackA, 'A adopted another sack after the move');
  assert.equal(await openView(a, sackA, SACK.item), SACK.n, "A's first open of the sack does not show its saltrice");
  const before = await countOf(a, SACK.item);
  await a.eval('window.omw.state.chestTakeAll = ""; 1');
  await a.cmd(`chesttake::${SACK.item}*`);
  await a.waitFor('String(window.omw.state.chestTakeAll||"") !== ""', STEP, 'A: the take ran');
  assert.equal(await countUntil(ctx, a, SACK.item, (n) => n === before + SACK.n), before + SACK.n, 'A did not get the 10 saltrice');
  await ctx.sleep(5_000 + RESOLVE_WAIT_MS);
  // OT3-1633 (hotfix 11 proof, 4c0a9004): a content chest's loot is PER CHARACTER (OT3-82,
  // containerView): A's take lands on A's own copy and the server relays it to nobody (only a
  // shared row, a merchant's stock or the peer's, is relayed as a ContainerUpdate). So B's sack
  // keeps its 10 and B loots their own 10, as in B's single-player game. The old step asserted B
  // saw 0, a shared-loot rule v2 does not have. Finding 160 (a delta undone by resolve()) is the
  // shared-row case; the Lua runner pins it.
  assert.equal(await engineCount(b, SACK.item), SACK.n,
    "B never opened the sack, and B's own copy lost saltrice A took (loot is per character, OT3-82)");
  const viewB = await openView(b, sackB, SACK.item);
  assert.equal(viewB, SACK.n, `B's open of the sack shows ${viewB} saltrice, not B's own ${SACK.n}`);
  await ctx.sleep(RESOLVE_WAIT_MS);
  assert.equal(await engineCount(b, SACK.item), SACK.n, "after B's open, B's engine copy of the sack does not hold B's own saltrice");
  const bBefore = await countOf(b, SACK.item);
  await b.eval('window.omw.state.chestTakeAll = ""; 1');
  await b.cmd(`chesttake::${SACK.item}*`);
  await b.waitFor('String(window.omw.state.chestTakeAll||"") !== ""', STEP, 'B: the take ran');
  assert.equal(await countUntil(ctx, b, SACK.item, (n) => n === bBefore + SACK.n), bBefore + SACK.n, "B did not get B's own 10 saltrice");
  await ctx.sleep(6_000);
  assert.equal(await countOf(b, SACK.item), bBefore + SACK.n, "B's take of B's own saltrice was undone");
  assert.equal(await countOf(a, SACK.item), before + SACK.n, "B's take changed A's pack");
  ctx.log("ok 1: A's take stayed A's; B's never-opened sack kept B's 10 saltrice, and B looted them");

  // --- 2. Finding 161: a quest's removal from a chest nobody opened, for A only.
  await adopt(a, CUPBOARD.id);
  await adopt(b, CUPBOARD.id);
  seam(ctx, a, `a quest's RemoveItem on ${CUPBOARD.id} (mwscript: runs the line with the content ref as its own, as a dialogue result)`);
  await a.cmd(`mwscript:${CUPBOARD.id}:RemoveItem "${CUPBOARD.item}" ${CUPBOARD.take}`);
  let fa;
  for (const until = Date.now() + 2 * STEP; Date.now() < until; await ctx.sleep(1_000)) {
    fa = await factsOf(ctx, token, nameA);
    if (deltaOf(factOn(fa, CUPBOARD.key), CUPBOARD.item) === -CUPBOARD.take) break;
  }
  assert.equal(deltaOf(factOn(fa, CUPBOARD.key), CUPBOARD.item), -CUPBOARD.take,
    `A holds no invDelta -${CUPBOARD.take} on the cupboard (console: ${a.logMatches(/mpTestRunScript|nearestContentRef/).slice(-2).join(' | ')}): ${JSON.stringify(fa).slice(0, 500)}`);
  assert.equal(factOn(await factsOf(ctx, token, nameB), CUPBOARD.key), undefined, "B's world holds A's quest removal");
  a = await relogFresh(ctx, a, 'uc-a', boot);
  await inShop(a);
  await adopt(a, CUPBOARD.id);
  await ctx.sleep(RESOLVE_WAIT_MS);
  const left = CUPBOARD.n - CUPBOARD.take;
  assert.equal(await engineCount(a, CUPBOARD.item), left,
    "after the relog A's unopened cupboard holds the glasses A's quest removed (finding 161: the invDelta's remove was undone by resolve())");
  assert.equal(await engineCount(b, CUPBOARD.item), CUPBOARD.n, "B's cupboard lost glasses to A's quest");
  const cupKeyA = String(await a.eval('window.omw.state.chestAdopted'));
  const cupKeyB = String(await b.eval('window.omw.state.chestAdopted'));
  assert.equal(await openView(a, cupKeyA, CUPBOARD.item), left, "A's open of the cupboard does not show A's quest removal");
  assert.equal(await openView(b, cupKeyB, CUPBOARD.item), CUPBOARD.n, "B's open of the cupboard shows A's quest removal");
  ctx.log(`ok 2: A's quest removal stands on A's unopened cupboard after a relog (${left}); B keeps ${CUPBOARD.n}`);

  // --- 3. Finding 159: a crate sale stays sold, for the buyer after a relog and for the friend.
  for (let i = 0; i < 2; i++) await a.cmd('give:gold_100');
  await countUntil(ctx, a, 'gold_001', (n) => n >= 200, 20_000);
  const r = await offered(ctx, a, CRATE.item);
  assert.ok(r.ok, `${MERCHANT}'s window did not offer the ${CRATE.item} from ${CRATE.id}: ${JSON.stringify(r)}`);
  await offer(a);
  await ctx.sleep(SETTLE_MS);
  await goodbye(a);
  assert.equal(await countOf(a, CRATE.item), 1, `A does not hold the ${CRATE.item} after buying it`);
  // OT3-1635 (proof 13, and live): a merchant's crates and owned shelves are per character
  // (DECISIONS-V2 OT3-640: "per character already", OT3-82/OT3-165), so B's window still offers B's
  // own tanto. The first version asserted the shared-stock rule, which holds only for the
  // merchant's own pack.
  const rb = await offered(ctx, b, CRATE.item);
  await closeAll(b);
  assert.ok(rb.ok, `${MERCHANT} did not offer B its own ${CRATE.item} after A bought A's (crate stock is per character): ${JSON.stringify(rb)}`);
  a = await relogFresh(ctx, a, 'uc-a', boot);
  await inShop(a);
  assert.equal(await countOf(a, CRATE.item), 1, `after the relog A holds no ${CRATE.item}`);
  const again = await offered(ctx, a, CRATE.item);
  await closeAll(a);
  assert.ok(!again.ok, `after the relog ${MERCHANT} offered the ${CRATE.item} again (finding 159: the crate row was wiped by the first resolve())`);
  ctx.log('ok 3: the crate sale stayed sold for A after a relog; B kept its own tanto');

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log("PASS: unopened chests keep a friend's take and a quest's removal, and a crate keeps its sale");
}
