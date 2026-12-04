// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1030: AN ITEM'S OWN STATE -- A SOUL, A CHARGE, WEAR -- THROUGH EVERY HONEST WAY OUT OF THE PACK
// AND BACK, ON REAL ENGINES, AND THE FORGED CLAIMS THE SERVER MUST NOT TAKE. Harness proof for the
// item-state tickets whose fixes had unit tests only (all server-side unless said):
//   OT3-965  a drop's state is the dropper's record, not the claim (core/dropstate.ts);
//   OT3-968  with the avatar report stale, a raise needs a cause and a soul a credit (stalestates.ts);
//   OT3-969  a container row carries wear, charge and soul per stack (core/containerstates.ts);
//   OT3-972  a container op names the stack it moved; a chest's contents carry their states
//            (client Lua: objects.lua / reconcile.lua);
//   OT3-973  while the avatar report is fresh, a raise still needs a cause (playerstate.ts);
//   OT3-974  a soul gem the content files fill (CELL ref XSOL) keeps its soul on the picker's
//            record (ref-souls.json from the scanner, the content table);
//   OT3-975  a ContainerUpdate relayed to other viewers of a shared row names the moved stacks
//            (client Lua: reconcile.lua applyDelta);
//   OT3-991  a stack out of the pack and back is judged as the stack it left as (leftstates.ts);
//   OT3-992  a drop or put a declaration overtook keeps the record's state (leftstates.ts).
//
// Two players, A and B, on real engines with the sim peer's avatars (Seyda Neen), the metrics on,
// the scanner's real phase tables (ref-souls.json) handed to the server. The legs (PLAN below):
//   0. STOCK. A gets one petty soul gem holding a mudcrab, on the SERVER's record (staff
//      /restoreitem soul=, a disk edit: A relogs; a client-named soul is never taken, s466).
//   1. DROP (965). By the census barrel A drops the filled gem and picks it up again; B sees it
//      placed. The soul is on A's engine and record; the drop was judged by the record
//      (opentes3_drop_states_total{result="record"}), never forged_soul, no object.drop_soul_forged.
//   2. THE BARREL (969, 972). A gets an EMPTY petty gem too (give:), so the pack holds two
//      differing stacks of one record. A adopts the census barrel (chest:adopt) and puts whichever
//      stack chest:put moves (the first), then takes it back; then the other stack. After each put
//      the stack that STAYED is the one on A's engine and A's record (an empty-gem put used to move
//      the filled gem's soul on the record, OT3-972), and the barrel's row in world.db holds the
//      one that went in (a filled one with its soul, OT3-969). Both go in; A relogs; A's engine
//      copy of the barrel, rebuilt by the server, shows one filled and one empty gem (contstates:
//      chest, OT3-972: it was rebuilt from counts, all empty). A takes both back (soul on the
//      record) and drops and picks up the filled one (OT3-969: its drop used to count
//      drop_soul_forged). The empty gem is left in the barrel.
//   3. WEAR (991, 992). A gets an iron cuirass worn to 100 (givecond:). S1030_WEAR_ROUNDS (2)
//      rounds: drop and pick up, put into the barrel and take back. After each, 100 on A's engine
//      (also 6 s later, past the avatar's report) and on A's record, and no kept_condition counted:
//      an honest return is no repair, and an honest drop or put the 2 s declaration overtook
//      (OT3-992's race, whichever way each one lands) keeps the wear.
//   4. FORGED CLAIMS (968, 973, 965), observe mode: nothing is refused, the record keeps its value
//      and the claim is counted. A raises the cuirass to full (setcond:): A's record stays 100,
//      kept_condition +1 (opentes3_item_state_raise_total fresh / _stale_total stale); A drops it
//      and B picks it up worn to 100. A gets a Flameguard Robe at charge 40 (givecharge:) and
//      raises it to 150 (setcharge:): the record stays within 40 + the allowed natural recharge
//      (1/s), kept_charge +1 (or, OT3-1606, the claim put back on A's engine before it was declared). A gets an empty common gem, names a scamp in it on its engine
//      (setsoul:): the record holds no soul; A drops it: forged_soul +1, one
//      object.drop_soul_forged line, and B picks it up EMPTY (engine and record).
//   5. A SHARED ROW (975). Both go into Arrille's Tradehouse. B opens his Barter window first and
//      keeps it open. A sells the filled petty gem through the real window (the quest bot's
//      sell/offer). B's engine copy of Arrille's stock, which only the relayed ContainerUpdate
//      changed, holds the gem FILLED (contstates:npc:arrille); world.db's Arrille row holds the
//      soul. B buys it (real window): filled on B's engine and record.
//   6. A CONTENT GEM (974). B (toughened) goes to Kora-Dur by PositionCell, takes the grand gem the
//      content fills with a flame atronach (takeref:), leaves by Position: the soul is on B's
//      engine and record, and the honest pickup is no anomaly (no kept_soul). B relogs: both gems
//      come back filled from the server.
// Throughout: no duplicate/implausible/refused line, no "container op rejected", no Lua error,
// no fatal modal.
//
// HOOKS: give:, givecond:, givecharge:, setcond:, setcharge:, setsoul:, itemstate(s):, drop:,
// takenet:, chest:adopt/open/put, chesttake::<id>*, takeref:, mwscript:, snapto:, door:enter,
// gvar:, count:, the quest bot (talk/service/barter/offer), and contstates:<where>:<id> (NEW with
// this scenario: player.lua -> global.lua mpTestContStates, a read of a container's or an actor's
// stacks on this engine; the only way to see a merchant's or a chest's engine copy of a state).
// REBAKE: contstates: and OT3-972/975's client halves are client Lua (openmw.data): an engine
// rebake; OT3-965/968/969/973/974/991/992 are server TS: a peer (tier2) rebuild.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - chest:put / drop: move the FIRST stack of a record (getAll order), and a stack picked up or
//     taken back joins the END of that order: leg 2 alternates the stacks on it, and fails saying
//     so when one stack is moved every time;
//   - the questbot's sell/buy rows pick the one petty gem there is (A holds only the filled one
//     when it sells; Arrille stocks no soul gems);
//   - Kora-Dur's Menta Na stands ~270 u from the gem: a toughened B is in and out in seconds.
// RETAIL DATA + managed peer + TEST_HOOKS + the scanner's phase tables.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, METRICS_RULES, RETAIL, SEYDA, acctName, metric, ownerToken, realTables, staffCommand } from './_phase.mjs';
import { GOLD, STEP, countOf, countUntil, docByGlobal, give, pick, poseOf, relogFresh, srv, srvMatching, toughen } from './_journey.mjs';
import { MARK, scriptMove } from './_contract.mjs';
import { closeAll, goodbye, offer, openService, sell, buy, talkTo } from './_dialogue.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 75 * 60_000;
export const serverRules = METRICS_RULES;
/** The scanner's real tables (ref-souls.json is OT3-974's input), brought by the scenario itself
 *  (_phase.mjs realTables: the run's dir, else generated from play/mwdata), so a run with its
 *  tables off (run-harness.sh: HARNESS_PHASE_TABLES="") still hands them to this server. */
export const serverEnv = () => {
  const d = realTables();
  return d ? { OMW_PHASE_TABLES: d } : {};
};

/** Which leg proves which ticket (server/test/s1030plan.test.ts pins that all nine are here). */
export const PLAN = [
  { leg: 1, what: 'drop and pick up a filled gem', tickets: ['OT3-965'] },
  { leg: 2, what: 'one of two differing gem stacks into a barrel and back; the barrel rebuilt after a relog; a drop after the take', tickets: ['OT3-969', 'OT3-972'] },
  { leg: 3, what: 'a worn cuirass dropped and put away and back, rounds', tickets: ['OT3-991', 'OT3-992'] },
  { leg: 4, what: 'a free repair, a free recharge and a forged soul, not taken', tickets: ['OT3-968', 'OT3-973', 'OT3-965'] },
  { leg: 5, what: 'a filled gem sold to a merchant another player watches, bought back', tickets: ['OT3-975', 'OT3-969'] },
  { leg: 6, what: 'a content-placed filled gem picked up, kept over a relog', tickets: ['OT3-974'] },
];

export const GEM = 'misc_soulgem_petty', SOUL = 'mudcrab'; // value 10 x soul 5: Arrille (800) can pay
export const FORGE = { id: 'misc_soulgem_common', soul: 'scamp' };
export const CUIRASS = 'iron_cuirass', WORN = 100, CUIRASS_FULL = 2000; // Morrowind.esm AODT health
export const ROBE = 'flameguard robe', CHARGE_SET = 40, CHARGE_FULL = 150; // flameguard_en
export const NATURAL_PER_S = 1; // stalestates.ts STALE_RECHARGE_PER_S
// Morrowind.esm, cell "Kora-Dur": FRMR 473544 misc_soulgem_grand, XSOL atronach_flame, unowned.
export const CONTENT_GEM = { cell: 'Kora-Dur', ref: 'c:473544:0', id: 'misc_soulgem_grand', soul: 'atronach_flame',
  at: { x: -4920, y: -11523, z: 316 }, via: 'misc_imp_silverware_plate_02', hostile: 'daedroth_menta_unique' };
// The census courtyard barrel (s443, OT3-621), in -2,-9; A stands where s443 stands, B beside.
export const BARREL = { id: 'chargen barrel fatigue', cellKey: '-2,-9' };
export const STAND = { a: { x: -10700, y: -71800, z: 200 }, b: { x: -10580, y: -71800, z: 200 } };
export const MERCHANT = 'arrille', SHOP = "seyda neen, arrille's tradehouse";
const WEAR_ROUNDS = Math.max(1, Number(process.env.S1030_WEAR_ROUNDS ?? 2));
const MARKS = [10301, 10302];
const lc = (s) => String(s ?? '').toLowerCase();

// ------------------------------------------------------------------ reading states
/** itemstates:/contstates: answer "<n>x<cond>/<charge>/<soul>;..." (Lua tostring: "100.0", "nil"). */
export function parseStacks(s) {
  if (!s || s === 'none' || s === 'no-holder') return [];
  const num = (v) => (v === undefined || v === 'nil' ? null : Number(v));
  return String(s).split(';').filter(Boolean).map((one) => {
    const m = /^(\d+)x(.*)$/.exec(one);
    const [cond, ch, soul] = (m ? m[2] : one).split('/');
    return { n: m ? Number(m[1]) : 1, condition: num(cond), charge: num(ch), soul: soul === undefined || soul === 'nil' ? null : lc(soul), raw: one };
  });
}
/** Units holding `soul` and units holding none, of a parsed or stored stack list. */
export function tally(stacks, soul) {
  let filled = 0, empty = 0, other = 0;
  for (const s of stacks) {
    const n = Number(s.n ?? 1);
    if (!s.soul) empty += n; else if (lc(s.soul) === lc(soul)) filled += n; else other += n;
  }
  return { filled, empty, other };
}
async function stacksOf(c, id) {
  await c.eval("if (window.omw.state) window.omw.state.itemStates = null; 'cleared';");
  await c.cmd(`itemstates:${id}`);
  await c.waitFor("typeof window.omw.state.itemStates === 'string'", 10_000, `${c.name}: itemstates:${id} answered`);
  return parseStacks(String(await c.eval('window.omw.state.itemStates')));
}
/** The engine copy of `id` inside a holder (contstates:, this scenario's hook): null when the
 *  holder is not loaded here. */
async function contStacksOf(c, where, id) {
  await c.eval("if (window.omw.state) window.omw.state.contStates = null; 'cleared';");
  await c.cmd(`contstates:${where}:${id}`);
  const head = `${where}|${lc(id)}=`;
  await c.waitFor(`String(window.omw.state.contStates||"").indexOf(${JSON.stringify(head)}) === 0`, 10_000,
    `${c.name}: contstates:${where}:${id} answered (an engine baked before s1030 has no contstates: hook)`);
  const v = String(await c.eval('window.omw.state.contStates')).slice(head.length);
  assert.ok(!v.startsWith('error:'), `${c.name}: contstates:${where}:${id} threw: ${v}`);
  return v === 'no-holder' ? null : parseStacks(v);
}
/** The server's stored record of the character marked `mark`: its count and state stacks of `id`. */
async function recordOf(ctx, mark, id) {
  const d = await docByGlobal(ctx, MARK, mark);
  if (!d) return null;
  const n = (d.inventory ?? []).filter((it) => lc(it.id) === lc(id)).reduce((s, it) => s + Number(it.n || 0), 0);
  const states = (pick(d.itemStates ?? {}, id) ?? []).map((s) => ({ n: Number(s.n ?? 1), condition: s.condition ?? null, charge: s.charge ?? null, soul: s.soul ? lc(s.soul) : null }));
  return { n, states };
}
async function recordUntil(ctx, mark, id, pred, what, ms = 40_000) {
  let last = null;
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(2_000)) {
    last = await recordOf(ctx, mark, id).catch((e) => ({ error: String(e?.message ?? e) }));
    if (last && !last.error && pred(last)) return last;
  }
  assert.fail(`${what}: players.db never agreed within ${ms / 1000} s; the record of ${id} (marked ${mark}) is ${JSON.stringify(last)}`);
}
/** Every row of `id` in the containers of `cellKey` (world.db): the shared row and each character's
 *  view, with its state stacks. A cell doc is written behind (45 s sweep) unless an item move
 *  committed it with the character's (persist/atomic.ts): callers poll. */
export async function rowStacks(dataDir, cellKey, id) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(dataDir, 'world', 'world.db'), { readOnly: true });
  try {
    const r = db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(cellKey);
    if (!r) return [];
    const doc = JSON.parse(r.doc);
    const out = [];
    for (const [key, cont] of Object.entries(doc.containers ?? {})) {
      const lists = [['row', cont.items], ...Object.entries(cont.views ?? {}).map(([k, v]) => [`view:${k}`, v.items])];
      for (const [who, items] of lists) {
        for (const it of items ?? []) if (lc(it.id) === lc(id) && Number(it.n) > 0) out.push({ key, who, n: Number(it.n), st: (it.st ?? []).map((s) => ({ ...s, soul: s.soul ? lc(s.soul) : null })) });
      }
    }
    return out;
  } finally { db.close(); }
}
/** `rows` net of a baseline read before the leg (OT3-1605): a container's seeded stock (the census
 *  barrel's random_pos list can roll a petty soul gem) and other containers of the cell are not the
 *  leg's; each key/who row loses the baseline's count, and rows left at 0 drop out. */
export function netRows(rows, base) {
  const left = new Map();
  for (const r of base ?? []) left.set(`${r.key}|${r.who}`, (left.get(`${r.key}|${r.who}`) ?? 0) + Number(r.n));
  const out = [];
  for (const r of rows) {
    const k = `${r.key}|${r.who}`, take = Math.min(left.get(k) ?? 0, r.n);
    left.set(k, (left.get(k) ?? 0) - take);
    if (r.n - take > 0) out.push({ ...r, n: r.n - take });
  }
  return out;
}
async function rowUntil(ctx, cellKey, id, pred, what, ms = 75_000, base = null) {
  let last = null;
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(3_000)) {
    last = await rowStacks(ctx.serverDataDir, cellKey, id).catch((e) => ({ error: String(e?.message ?? e) }));
    if (Array.isArray(last) && base) last = netRows(last, base);
    if (Array.isArray(last) && pred(last)) return last;
  }
  assert.fail(`${what}: world.db's rows of ${id} in "${cellKey}" never agreed within ${ms / 1000} s: ${JSON.stringify(last)}`);
}
const netObjs = async (c) => JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'));
const drained = (c) => c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', 60_000, `the server acknowledged ${c.name}'s pack`);
/** Expression: this client's containerItems view of `key` holds exactly `n` of `id`. */
const viewHolds = (key, id, n) => `(function(){var v=JSON.parse(window.omw.state.containerItems||"{}")[${JSON.stringify(key)}]||{};var t=0;for(var k in v)if(k.toLowerCase()===${JSON.stringify(lc(id))})t+=Number(v[k]||0);return t===${Number(n)};})()`;

// OT3-1606: LEG 4b'S VERDICT. The forged recharge is refused either way: counted kept_charge (the
// client's declaration carried 150 and the server kept the record's charge), or the race in which
// the peer's avatar report landed before that declaration: the server sent the record's charge
// back (SelfItemStates) and reconcile wrote it onto A's engine, so 150 was never declared or
// judged. That second shape is the cheat refused too, when A's record stayed within the natural
// allowance AND A's engine was put back below the claim. Anything else fails.
export function rechargeRefused({ keptDelta, recordCharge, engineCharge, allowed, claim }) {
  if (keptDelta > 0) return 'kept_charge';
  const rec = Number(recordCharge), eng = Number(engineCharge);
  if (Number.isFinite(rec) && Number.isFinite(eng) && rec <= allowed && rec < claim - 1 && eng < claim - 1) return 'put_back';
  return null;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  // Leg 6's input, checked first so a run without it fails in seconds, not at the end.
  const tables = serverEnv().OMW_PHASE_TABLES;
  const souls = tables && existsSync(join(tables, 'ref-souls.json')) ? JSON.parse(readFileSync(join(tables, 'ref-souls.json'), 'utf8')) : null;
  const korRow = Object.values(souls?.[lc(CONTENT_GEM.cell)] ?? {}).find((v) => lc(v.id) === CONTENT_GEM.id && lc(v.soul) === CONTENT_GEM.soul);
  assert.ok(korRow, `the server's phase tables (${tables ?? 'none'}) hold no ref-souls.json row for ${CONTENT_GEM.cell}'s ${CONTENT_GEM.id} (${CONTENT_GEM.soul}): `
    + 'the scanner predates OT3-974 (61e882cd), or HARNESS_PHASE_TABLES names a dir of older tables');

  let a = await ctx.launchClient('is-a', '', BOOT);
  let b = await ctx.launchClient('is-b', '', BOOT);
  const nameA = acctName(ctx, 'is-a'), nameB = acctName(ctx, 'is-b');
  const settle = async (c) => {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: JournalSync consumed`);
    await c.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, `${c.name}: the peer reports the bars`);
  };
  for (const [c, mk] of [[a, MARKS[0]], [b, MARKS[1]]]) {
    await c.dismissTour().catch(() => {});
    await settle(c);
    await c.cmd(`gvar:${MARK}:${mk}`); // tells the stored records apart (s445)
  }
  const startOf = new Map([['a', await poseOf(a)], ['b', await poseOf(b)]]);
  assert.ok(startOf.get('a') && startOf.get('b'), 'no pose mirror to come back to for the door');
  for (const c of [a, b]) for (const id of [GEM, FORGE.id, CUIRASS, ROBE, CONTENT_GEM.id]) assert.equal(await countOf(c, id), 0, `a fresh ${c.name} already holds ${id}`);

  // Counters read as deltas (absent = 0: a counter with no sample yet prints nothing).
  const m = async (name, re = /.*/) => (await metric(ctx, name, re)) ?? 0;
  const kept = async (field) => (await m('opentes3_item_state_raise_total', new RegExp(`result="kept_${field}"`)))
    + (await m('opentes3_item_state_stale_total', new RegExp(`result="kept_${field}"`)));
  const forgedLines = () => srv(ctx, 'object.drop_soul_forged').length;
  const rejected = (c) => c.logMatches(/\[mp\] container op rejected/);
  const noise0 = srvMatching(ctx, /duplicat|implausible_gain|inventory_refused|trade_refused/i).length;

  // A's gems on the engine (also 6 s later: past the avatar's item-state report) and the record.
  async function gemsAre(c, mark, want, why) {
    let t = null;
    for (const until = Date.now() + 15_000; Date.now() < until; await ctx.sleep(1_000)) {
      t = tally(await stacksOf(c, GEM), SOUL);
      if (t.filled === want.filled && t.empty === want.empty && t.other === 0) break;
    }
    assert.deepEqual(t, { ...want, other: 0 }, `${why}: ${c.name}'s engine holds ${JSON.stringify(t)} ${GEM} (filled with ${SOUL} / empty)`);
    await ctx.sleep(6_000);
    const t2 = tally(await stacksOf(c, GEM), SOUL);
    assert.deepEqual(t2, { ...want, other: 0 }, `${why}, 6 s later: ${c.name}'s engine holds ${JSON.stringify(t2)} ${GEM} (the avatar's report or the server moved a soul)`);
    await recordUntil(ctx, mark, GEM, (r) => r.n === want.filled + want.empty && tally(r.states, SOUL).filled === want.filled && tally(r.states, SOUL).other === 0,
      `${why}: ${c.name}'s record should hold ${want.filled + want.empty} ${GEM}, ${want.filled} of them holding ${SOUL}`);
  }
  async function wearIs(c, mark, why) {
    let cond = null;
    for (const until = Date.now() + 10_000; Date.now() < until && cond !== WORN; await ctx.sleep(1_000)) cond = (await stacksOf(c, CUIRASS))[0]?.condition ?? null;
    assert.equal(cond, WORN, `${why}: ${c.name}'s ${CUIRASS} is at condition ${cond}, not ${WORN}`);
    await ctx.sleep(6_000);
    cond = (await stacksOf(c, CUIRASS))[0]?.condition ?? null;
    assert.equal(cond, WORN, `${why}, 6 s later: ${c.name}'s ${CUIRASS} is at ${cond}, not ${WORN} (the avatar's report or the server repaired it)`);
    await recordUntil(ctx, mark, CUIRASS, (r) => r.n === 1 && r.states.length === 1 && Number(r.states[0].condition) === WORN,
      `${why}: ${c.name}'s record should hold one ${CUIRASS} at condition ${WORN}`);
  }
  /** g drops the FIRST stack of `id` (the drop: hook) and `picker` takes it (takenet:); `watcher`
   *  sees it placed first. Returns the net id. */
  async function dropAndPick(g, picker, watcher, id, why) {
    const before = Object.keys(await netObjs(g));
    await g.cmd(`drop:${id}`);
    await g.waitFor(`Object.entries(JSON.parse(window.omw.state.netObjects||"{}")).some(function(e){return ${JSON.stringify(before)}.indexOf(e[0])<0 && String(e[1]).toLowerCase()===${JSON.stringify(id)};})`,
      STEP, `${g.name}: ${why}: the dropped ${id} was never netted`);
    const netId = Object.entries(await netObjs(g)).find(([k, v]) => !before.includes(k) && lc(v) === id)[0];
    for (const c of new Set([watcher, picker])) {
      if (c !== g) await c.waitFor(`!!JSON.parse(window.omw.state.netObjects||"{}")[${JSON.stringify(netId)}]`, STEP, `${c.name}: ${why}: ${g.name}'s dropped ${id} is placed`);
    }
    await picker.cmd(`takenet:${netId}`);
    await picker.waitFor(`!JSON.parse(window.omw.state.netObjects||"{}")[${JSON.stringify(netId)}]`, STEP, `${picker.name}: ${why}: picked up the ${id}`);
    if (picker !== g) await g.waitFor(`!JSON.parse(window.omw.state.netObjects||"{}")[${JSON.stringify(netId)}]`, STEP, `${g.name}: ${why}: saw the ${id} picked up`);
    return netId;
  }
  const snap = async (c, at) => {
    await c.cmd(`snapto:${at.x},${at.y},${at.z}`);
    await c.waitFor(`(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${at.x}),p.y-(${at.y}))<150;})()`, STEP, `${c.name}: did not arrive at ${JSON.stringify(at)}`);
    await ctx.sleep(2_000);
  };

  // ================================================================ 0. stock: A's filled gem
  await ctx.sleep(3_000);
  for (const c of [a, b]) await drained(c); // the marks are stored before A is kicked
  const token = await ownerToken(ctx);
  const r0 = await staffCommand(ctx, token, `/restoreitem ${nameA} ${GEM} 1 soul=${SOUL} s1030 setup`);
  assert.ok(r0.status === 200 && r0.ok !== false && /Restored 1x/.test(String(r0.message ?? '')), `staff /restoreitem of a ${SOUL}-filled ${GEM} answered ${JSON.stringify(r0)}`);
  a = await relogFresh(ctx, a, 'is-a', BOOT);
  await settle(a);
  await gemsAre(a, MARKS[0], { filled: 1, empty: 0 }, 'after the restore');
  ctx.log(`ok 0: A holds one ${GEM} with a ${SOUL} on its engine and its record`);

  // ================================================================ 1. drop and pick up (965)
  await snap(a, STAND.a);
  await snap(b, STAND.b);
  const forged0 = await m('opentes3_drop_states_total', /result="forged_soul"/);
  const byRecord0 = await m('opentes3_drop_states_total', /result="record"/);
  const lines0 = forgedLines();
  await dropAndPick(a, a, b, GEM, 'leg 1');
  await gemsAre(a, MARKS[0], { filled: 1, empty: 0 }, 'leg 1: after A dropped the filled gem and picked it up');
  assert.ok(await m('opentes3_drop_states_total', /result="record"/) > byRecord0, "leg 1: the drop was not judged by A's record (opentes3_drop_states_total{result=\"record\"} did not move)");
  assert.equal(await m('opentes3_drop_states_total', /result="forged_soul"/), forged0, "leg 1: A's honest drop of its own filled gem was counted forged_soul");
  assert.equal(forgedLines(), lines0, 'leg 1: an honest drop logged object.drop_soul_forged');
  ctx.log('ok 1 (OT3-965): the filled gem dropped and picked up keeps its soul; judged by the record, not forged');

  // ================================================================ 2. the barrel (969, 972)
  await a.eval('window.omw.state.chestAdopted = ""; 1');
  await a.cmd(`chest:adopt:${BARREL.id}`);
  await a.waitFor('String(window.omw.state.chestAdopted||"") !== ""', STEP, 'A: chest:adopt ran');
  const key = String(await a.eval('window.omw.state.chestAdopted'));
  assert.notEqual(key, 'none', `A: no ${BARREL.id} near ${JSON.stringify(STAND.a)}`);
  const openBarrel = async (c, what) => {
    await c.cmd('chest:open'); // a fresh open each time: a container watch lives 15 s
    await c.waitFor(`Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.containerItems||"{}"), ${JSON.stringify(key)})`, STEP, `${c.name}: ${what}: the barrel's state never arrived`);
    await ctx.sleep(1_500);
  };
  /** A puts the first stack of `id`; returns that stack as the engine read it just before. */
  const putFirst = async (id, why) => {
    const first = (await stacksOf(a, id))[0];
    assert.ok(first, `${why}: A holds no ${id} to put`);
    await openBarrel(a, why);
    await a.eval('window.omw.state.chestPut = ""; 1');
    await a.cmd(`chest:put:${id}`);
    await a.waitFor(`String(window.omw.state.chestPut||"").indexOf(${JSON.stringify(`${id}=moved`)}) === 0`, STEP, `${why}: chest:put moved nothing (${await a.eval('String(window.omw.state.chestPut||"")')})`);
    return first;
  };
  const takeAll = async (id, n, why) => {
    await openBarrel(a, why);
    await a.eval('window.omw.state.chestTakeAll = ""; 1');
    await a.cmd(`chesttake::${id}*`);
    await a.waitFor('String(window.omw.state.chestTakeAll||"") !== ""', STEP, `${why}: the take ran`);
    assert.equal(String(await a.eval('window.omw.state.chestTakeAll')), `${id}=${n}`, `${why}: the native take did not move the ${n} ${id} the barrel holds`);
    await a.waitFor(viewHolds(key, id, 0), STEP, `${why}: the server never committed the take from A's view of the barrel`);
  };
  // OT3-1605: the barrel's random_pos list can roll a petty soul gem (empty), so the barrel may hold
  // one before A puts anything. A takes the seeded gems first and keeps one as the leg's empty gem
  // (the give is only for a barrel that rolled none); the rows are judged net of what is left.
  await openBarrel(a, 'leg 2: the barrel as seeded');
  const seeded = Number(await a.eval(`(function(){var v=JSON.parse(window.omw.state.containerItems||"{}")[${JSON.stringify(key)}]||{};var t=0;for(var k in v)if(k.toLowerCase()===${JSON.stringify(GEM)})t+=Number(v[k]||0);return t;})()`));
  assert.ok(seeded <= 1, `leg 2: the barrel was seeded with ${seeded} ${GEM}; a random_pos roll gives one, the leg handles 0 or 1`);
  if (seeded > 0) {
    await takeAll(GEM, seeded, 'leg 2: the seeded gem out of the barrel');
    ctx.log(`  leg 2: the barrel rolled ${seeded} empty ${GEM}; A took it as the leg's empty gem`);
  } else {
    await give(ctx, a, GEM, 1); // an EMPTY petty gem: the client's own new stack
  }
  await drained(a);
  await gemsAre(a, MARKS[0], { filled: 1, empty: 1 }, 'leg 2: after the empty gem was given or taken from the barrel');
  const rowBase = await rowStacks(ctx.serverDataDir, BARREL.cellKey, GEM);
  const named0 = { put: await m('opentes3_container_named_stacks_total', /op="put".*result="matched"|result="matched".*op="put"/),
    take: await m('opentes3_container_named_stacks_total', /op="take".*result="matched"|result="matched".*op="take"/) };
  const moved = new Set();
  for (let round = 1; round <= 4 && moved.size < 2; round++) {
    const why = `leg 2 round ${round}`;
    const first = await putFirst(GEM, why);
    const kind = first.soul === SOUL ? 'filled' : 'empty';
    await a.waitFor(viewHolds(key, GEM, 1), STEP, `${why}: the server never committed the put of the ${kind} gem to A's view of the barrel`);
    // The stack that stayed is the other one: on A's engine and on A's record.
    await gemsAre(a, MARKS[0], kind === 'filled' ? { filled: 0, empty: 1 } : { filled: 1, empty: 0 }, `${why}: after A put the ${kind} gem into the barrel`);
    // The one that went in is in the barrel's row, with its soul if it had one (OT3-969).
    await rowUntil(ctx, BARREL.cellKey, GEM, (rows) => rows.length === 1 && rows[0].n === 1 && tally(rows[0].st, SOUL).filled === (kind === 'filled' ? 1 : 0) && tally(rows[0].st, SOUL).other === 0,
      `${why}: the barrel's row should hold the ${kind} gem`, undefined, rowBase);
    await takeAll(GEM, 1, why);
    await gemsAre(a, MARKS[0], { filled: 1, empty: 1 }, `${why}: after A took the ${kind} gem back`);
    moved.add(kind);
    ctx.log(`  ${why}: the ${kind} gem went in and came back; the other stayed on the engine and the record`);
  }
  assert.equal(moved.size, 2, `leg 2: chest:put moved the ${[...moved][0]} gem every round: the empty-gem put (OT3-972) was never played (the stack order did not alternate)`);
  ctx.log(`  named stacks matched: put +${await m('opentes3_container_named_stacks_total', /op="put".*result="matched"|result="matched".*op="put"/) - named0.put}, take +${await m('opentes3_container_named_stacks_total', /op="take".*result="matched"|result="matched".*op="take"/) - named0.take}`);
  // Both in; A relogs; the barrel A's new engine builds from the server's state shows the soul.
  await putFirst(GEM, 'leg 2: both in (1)');
  await a.waitFor(viewHolds(key, GEM, 1), STEP, 'leg 2: the first of both gems never reached the barrel');
  await putFirst(GEM, 'leg 2: both in (2)');
  await a.waitFor(viewHolds(key, GEM, 2), STEP, 'leg 2: the second of both gems never reached the barrel');
  await recordUntil(ctx, MARKS[0], GEM, (r) => r.n === 0 && r.states.length === 0, "leg 2: with both gems in the barrel, A's record still holds a petty gem or its state");
  await rowUntil(ctx, BARREL.cellKey, GEM, (rows) => rows.length === 1 && rows[0].n === 2 && tally(rows[0].st, SOUL).filled === 1,
    "leg 2: the barrel's row should hold both gems, one with the soul", undefined, rowBase);
  await drained(a);
  await ctx.sleep(3_000);
  a = await relogFresh(ctx, a, 'is-a', BOOT);
  await settle(a);
  await a.eval('window.omw.state.chestAdopted = ""; 1');
  await a.cmd(`chest:adopt:${BARREL.id}`);
  await a.waitFor('String(window.omw.state.chestAdopted||"") !== ""', STEP, 'A (relogged): chest:adopt ran');
  assert.equal(String(await a.eval('window.omw.state.chestAdopted')), key, 'A (relogged): the adopted barrel is another container');
  await openBarrel(a, 'leg 2 after the relog');
  await a.waitFor(viewHolds(key, GEM, 2), STEP, "leg 2 after the relog: A's view of the barrel does not list the two gems");
  let inside = null;
  for (const until = Date.now() + 15_000; Date.now() < until; await ctx.sleep(1_000)) {
    inside = await contStacksOf(a, 'chest', GEM);
    if (inside && tally(inside, SOUL).filled === 1 && tally(inside, SOUL).empty === 1) break;
  }
  assert.deepEqual(inside ? tally(inside, SOUL) : null, { filled: 1, empty: 1, other: 0 },
    `leg 2 after the relog: A's engine copy of the barrel holds ${JSON.stringify(inside)} (want one ${GEM} with a ${SOUL}, one empty; OT3-972: a chest rebuilt from counts showed the stored soul empty)`);
  await takeAll(GEM, 2, 'leg 2: both back after the relog');
  await gemsAre(a, MARKS[0], { filled: 1, empty: 1 }, 'leg 2: after A took both back');
  // The filled gem, taken from a container, dropped and picked up: not a forged soul (OT3-969).
  for (let i = 0; i < 3 && (await stacksOf(a, GEM))[0]?.soul !== SOUL; i++) {
    await dropAndPick(a, a, b, GEM, 'leg 2: the empty gem to the back');
    await gemsAre(a, MARKS[0], { filled: 1, empty: 1 }, 'leg 2: after the empty gem was dropped and picked up');
  }
  assert.equal((await stacksOf(a, GEM))[0]?.soul, SOUL, 'leg 2: the filled gem never came first (drop: moves the first stack)');
  await dropAndPick(a, a, b, GEM, 'leg 2: the filled gem taken from the barrel');
  await gemsAre(a, MARKS[0], { filled: 1, empty: 1 }, 'leg 2: after the filled gem taken from the barrel was dropped and picked up');
  assert.equal(await m('opentes3_drop_states_total', /result="forged_soul"/), forged0, 'leg 2: a drop of a gem taken from a container was counted forged_soul (OT3-969)');
  assert.equal(forgedLines(), lines0, 'leg 2: an honest drop logged object.drop_soul_forged');
  // Park the empty gem in the barrel: A holds only the filled one for the sale.
  for (let i = 0; i < 3 && (await stacksOf(a, GEM))[0]?.soul === SOUL; i++) {
    await dropAndPick(a, a, b, GEM, 'leg 2: the filled gem to the back');
  }
  const parked = await putFirst(GEM, 'leg 2: the empty gem stays in the barrel');
  assert.equal(parked.soul, null, 'leg 2: the gem left in the barrel is the filled one');
  await a.waitFor(viewHolds(key, GEM, 1), STEP, 'leg 2: the empty gem never reached the barrel');
  await gemsAre(a, MARKS[0], { filled: 1, empty: 0 }, 'leg 2: with the empty gem left in the barrel');
  ctx.log('ok 2 (OT3-969, OT3-972): each of two differing stacks went into the barrel and back as itself (engine, record, row); the barrel rebuilt after a relog shows the stored soul; the drop after the take is not forged');

  // ================================================================ 3. wear out and back (991, 992)
  await give(ctx, a, CUIRASS, 1, `givecond:${CUIRASS}:${WORN}`);
  await drained(a);
  await wearIs(a, MARKS[0], 'leg 3: the worn cuirass is granted');
  const keptC0 = await kept('condition');
  for (let round = 1; round <= WEAR_ROUNDS; round++) {
    await dropAndPick(a, a, b, CUIRASS, `leg 3 round ${round}: drop`);
    await wearIs(a, MARKS[0], `leg 3 round ${round}: after the drop and pickup`);
    await putFirst(CUIRASS, `leg 3 round ${round}: put`);
    await a.waitFor(viewHolds(key, CUIRASS, 1), STEP, `leg 3 round ${round}: the put of the cuirass never reached the barrel`);
    await rowUntil(ctx, BARREL.cellKey, CUIRASS, (rows) => rows.length === 1 && rows[0].st.length === 1 && Number(rows[0].st[0].condition) === WORN,
      `leg 3 round ${round}: the barrel's row should hold the cuirass at ${WORN} (OT3-992: a put its declaration overtook landed pristine)`);
    await takeAll(CUIRASS, 1, `leg 3 round ${round}: take back`);
    await wearIs(a, MARKS[0], `leg 3 round ${round}: after the put and take back`);
  }
  assert.equal(await kept('condition'), keptC0, 'leg 3: an honest drop, pickup, put or take counted a kept_condition (a false repair claim)');
  ctx.log(`ok 3 (OT3-991, OT3-992): the cuirass worn to ${WORN} went out of the pack and back ${WEAR_ROUNDS * 2} times and kept its wear; nothing counted`);

  // ================================================================ 4. forged claims (968, 973, 965)
  // a) A free repair.
  await a.cmd(`setcond:${CUIRASS}:${CUIRASS_FULL}`);
  for (const until = Date.now() + 30_000; Date.now() < until && (await kept('condition')) <= keptC0;) await ctx.sleep(1_000);
  assert.ok(await kept('condition') > keptC0, `leg 4a: a repair to ${CUIRASS_FULL} with no cause was not counted kept_condition`);
  for (let i = 0; i < 3; i++) {
    await recordUntil(ctx, MARKS[0], CUIRASS, (r) => r.n === 1 && Number(r.states[0]?.condition) === WORN, `leg 4a: after a free repair A's record should keep ${WORN}`, 10_000);
    await ctx.sleep(4_000);
  }
  ctx.log(`  leg 4a: A's engine now reads ${(await stacksOf(a, CUIRASS))[0]?.condition} (fresh path: put back by the avatar's report; stale: the claim stays local)`);
  const dropKept0 = await m('opentes3_item_state_raise_total', /result="drop_kept_condition"/);
  await dropAndPick(a, b, b, CUIRASS, 'leg 4a: the free-repaired cuirass');
  await wearIs(b, MARKS[1], 'leg 4a: B picked up the cuirass A claimed repaired');
  await recordUntil(ctx, MARKS[0], CUIRASS, (r) => r.n === 0, "leg 4a: A's record still holds the cuirass it dropped");
  ctx.log(`  leg 4a: drop_kept_condition +${await m('opentes3_item_state_raise_total', /result="drop_kept_condition"/) - dropKept0}`);
  // b) A free recharge.
  const grantAt = Date.now();
  await give(ctx, a, ROBE, 1, `givecharge:${ROBE}:${CHARGE_SET}`);
  await drained(a);
  await ctx.sleep(6_000);
  const allowed = () => CHARGE_SET + NATURAL_PER_S * (Date.now() - grantAt) / 1000 + 2;
  await recordUntil(ctx, MARKS[0], ROBE, (r) => r.n === 1 && Number(r.states[0]?.charge) >= CHARGE_SET - 1 && Number(r.states[0]?.charge) <= allowed(),
    `leg 4b: A's record should hold the ${ROBE} at charge ${CHARGE_SET} (the client's grant)`);
  const keptCh0 = await kept('charge');
  // Which rule took the claim when it was not kept: each judged result of both paths, as deltas.
  const RESULTS = ['natural', 'recharge', 'repair', 'picked', 'parked', 'kept_charge'];
  const judgedNow = async () => {
    const o = {};
    for (const [path, name] of [['fresh', 'opentes3_item_state_raise_total'], ['stale', 'opentes3_item_state_stale_total']]) {
      for (const r of RESULTS) o[`${path}:${r}`] = await m(name, new RegExp(`result="${r}"`));
    }
    return o;
  };
  const judged0 = await judgedNow();
  await a.eval('window.omw.state.itemStateSet = ""; 1');
  await a.cmd(`setcharge:${ROBE}:${CHARGE_FULL}`);
  await a.waitFor('String(window.omw.state.itemStateSet||"") !== ""', STEP, 'leg 4b: setcharge: answered');
  assert.equal(String(await a.eval('window.omw.state.itemStateSet')), `ok:${ROBE}`, 'leg 4b: setcharge: did not write the charge');
  // OT3-1606: judged until kept_charge counts, or until the claim is seen put back (the race in
  // which the avatar's report overtook A's declaration: see rechargeRefused).
  let refusal = null;
  for (const until = Date.now() + 30_000; Date.now() < until && !refusal;) {
    await ctx.sleep(1_000);
    const recNow = await recordUntil(ctx, MARKS[0], ROBE, () => true, 'leg 4b: the robe on the record', 5_000).catch(() => null);
    refusal = rechargeRefused({ keptDelta: (await kept('charge')) - keptCh0, recordCharge: recNow?.states?.[0]?.charge,
      engineCharge: (await stacksOf(a, ROBE))[0]?.charge, allowed: allowed(), claim: CHARGE_FULL });
    // A put-back read once may be the instant before the 150 is declared: it must hold a while.
    if (refusal === 'put_back' && Date.now() < until - 20_000) refusal = null;
  }
  if (!refusal) {
    const j1 = await judgedNow(), d = Object.fromEntries(Object.entries(j1).map(([k, v]) => [k, v - judged0[k]]).filter(([, v]) => v));
    const rec = await recordUntil(ctx, MARKS[0], ROBE, () => true, 'leg 4b: the robe on the record', 5_000).catch((e) => e.message);
    assert.fail(`leg 4b: a recharge to ${CHARGE_FULL} with no cause was not counted kept_charge; judged since the claim ${JSON.stringify(d)}; A's record ${JSON.stringify(rec?.states ?? rec)}; A's engine ${JSON.stringify((await stacksOf(a, ROBE))[0] ?? null)}; ${JSON.stringify(srvMatching(ctx, /item_state_(raise|stale)_unbelieved|avatar_layout_mismatch/).slice(-3)).slice(0, 600)}`);
  }
  const rob = await recordUntil(ctx, MARKS[0], ROBE, (r) => r.n === 1 && Number(r.states[0]?.charge) <= allowed() && Number(r.states[0]?.charge) < CHARGE_FULL - 1,
    `leg 4b: after a free recharge A's record should stay within ${CHARGE_SET} + the natural recharge`);
  ctx.log(`  leg 4b: refused by ${refusal}; A's record keeps the robe at ${rob.states[0]?.charge} (allowed <= ${allowed().toFixed(1)}), the claim was ${CHARGE_FULL}`);
  // c) A forged soul, dropped for B.
  await give(ctx, a, FORGE.id, 1);
  await drained(a);
  await ctx.sleep(6_000);
  await a.eval('window.omw.state.itemStateSet = ""; 1');
  await a.cmd(`setsoul:${FORGE.id}:${FORGE.soul}`);
  await a.waitFor('String(window.omw.state.itemStateSet||"") !== ""', STEP, 'leg 4c: setsoul: answered');
  assert.equal(String(await a.eval('window.omw.state.itemStateSet')), `ok:${FORGE.id}`, 'leg 4c: setsoul: did not write the soul');
  await ctx.sleep(6_000); // a declaration carries the claim
  for (let i = 0; i < 2; i++) {
    await recordUntil(ctx, MARKS[0], FORGE.id, (r) => r.n === 1 && tally(r.states, FORGE.soul).filled === 0 && tally(r.states, FORGE.soul).other === 0,
      `leg 4c: A's record should hold the ${FORGE.id} empty (a client-named soul is never taken)`, 15_000);
    await ctx.sleep(4_000);
  }
  await dropAndPick(a, b, b, FORGE.id, 'leg 4c: the gem with the forged soul');
  for (const until = Date.now() + 20_000; Date.now() < until && (await m('opentes3_drop_states_total', /result="forged_soul"/)) <= forged0;) await ctx.sleep(1_000);
  assert.equal(await m('opentes3_drop_states_total', /result="forged_soul"/), forged0 + 1, 'leg 4c: the forged soul drop was not counted forged_soul exactly once');
  assert.equal(forgedLines(), lines0 + 1, 'leg 4c: one object.drop_soul_forged line for the forged drop');
  const selfA = String(await a.eval('window.__omwSelfName || ""')); // the server's name for A (s654)
  const forgedLine = srv(ctx, 'object.drop_soul_forged').at(-1);
  if (selfA) assert.equal(forgedLine?.player, selfA, `leg 4c: the object.drop_soul_forged line names ${forgedLine?.player}, not A (${selfA})`);
  else ctx.log(`  leg 4c: no __omwSelfName on A: the forged line names ${forgedLine?.player}`);
  let bf = null;
  for (const until = Date.now() + 10_000; Date.now() < until; await ctx.sleep(1_000)) { bf = await stacksOf(b, FORGE.id); if (bf.length) break; }
  assert.deepEqual(tally(bf ?? [], FORGE.soul), { filled: 0, empty: 1, other: 0 }, `leg 4c: B picked up ${JSON.stringify(bf)}: the forged ${FORGE.soul} reached B's engine`);
  await recordUntil(ctx, MARKS[1], FORGE.id, (r) => r.n === 1 && tally(r.states, FORGE.soul).filled === 0 && tally(r.states, FORGE.soul).other === 0,
    `leg 4c: B's record should hold the ${FORGE.id} empty`);
  ctx.log('ok 4 (OT3-968, OT3-973, OT3-965): a free repair, a free recharge and a forged soul were counted and not taken; the cuirass and the gem reached B as the record held them');

  // ================================================================ 5. a shared row (975)
  for (const [c, k] of [[a, 'a'], [b, 'b']]) {
    const s = startOf.get(k);
    await snap(c, { x: Math.round(s.x), y: Math.round(s.y), z: Math.round(s.z) + 20 });
    const outside = String(await c.eval('window.omw.state.cell||""'));
    await c.cmd('door:enter');
    await c.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(outside)}`, STEP, `${c.name} went through the nearest door`);
    assert.equal(lc(await c.eval('window.omw.state.cell||""')), SHOP, `${c.name}: the nearest door from the start did not lead into Arrille's Tradehouse`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(MERCHANT)}]`, 120_000, `${c.name} sees ${MERCHANT}`);
  }
  const goldB0 = await countOf(b, GOLD);
  const rg = await staffCommand(ctx, token, `/restoreitem ${nameB} ${GOLD} 300 live s1030 gold for the buy-back`);
  assert.ok(rg.status === 200 && /live, no disconnect/.test(String(rg.message ?? '')), `the live gold for B answered ${JSON.stringify(rg)}`);
  assert.ok(await countUntil(ctx, b, GOLD, (x) => x >= goldB0 + 300, STEP) >= goldB0 + 300, 'B never got the 300 gold');
  await ctx.sleep(4_000);
  // B watches: his window is open before the sale and stays open until his buy.
  await talkTo(ctx, b, MERCHANT, { side: Math.PI });
  await openService(b, 'Barter');
  const bSees0 = await contStacksOf(b, `npc:${MERCHANT}`, GEM);
  assert.ok(bSees0 !== null, `B: ${MERCHANT} is not loaded on B's engine`);
  assert.equal(bSees0.length, 0, `B: ${MERCHANT} already stocks ${GEM} (${JSON.stringify(bSees0)}): the sale could not be told apart`);
  await talkTo(ctx, a, MERCHANT, { side: 0 });
  await openService(a, 'Barter');
  const put = await sell(a, GEM, 1);
  assert.ok(put.price > 0, `A: the window offered nothing for the filled ${GEM} (${put.price})`);
  const sold = await offer(a);
  assert.equal(sold.goldDelta, put.price, `A: paid ${sold.goldDelta}, the window showed ${put.price}`);
  ctx.log(`  leg 5: A sold the filled ${GEM} for ${put.price}`);
  let bSees = [];
  for (const until = Date.now() + 40_000; Date.now() < until; await ctx.sleep(1_000)) {
    bSees = (await contStacksOf(b, `npc:${MERCHANT}`, GEM)) ?? [];
    if (bSees.length) break;
  }
  assert.ok(bSees.length > 0, `leg 5: B's engine copy of ${MERCHANT}'s stock never got the ${GEM} A sold (the relayed ContainerUpdate)`);
  await ctx.sleep(2_000);
  bSees = (await contStacksOf(b, `npc:${MERCHANT}`, GEM)) ?? [];
  assert.deepEqual(tally(bSees, SOUL), { filled: 1, empty: 0, other: 0 },
    `leg 5: B's engine copy of ${MERCHANT}'s stock holds ${JSON.stringify(bSees)} (OT3-975: the relayed sale named no state, so the gem showed empty)`);
  await recordUntil(ctx, MARKS[0], GEM, (r) => r.n === 0 && r.states.length === 0, "leg 5: A's record still holds the gem A sold");
  await rowUntil(ctx, SHOP, GEM, (rows) => rows.some((r) => r.who === 'row' && tally(r.st, SOUL).filled === 1),
    `leg 5: ${MERCHANT}'s shared row should hold the gem with its ${SOUL}`);
  await goodbye(a).catch(() => {});
  const take0 = await m('opentes3_container_item_states_total', /op="take"/);
  // B's window was open before the sale: its list should hold the gem the update added. If the
  // engine's list did not take it in, the window is opened again (the gem's state then also comes
  // by ContainerState, OT3-972; the relayed delta was already proven above).
  let got = await buy(b, GEM, 1, { allowFail: true });
  if (!got.ok) {
    ctx.log(`  leg 5: B's open window did not list the sold gem (${got.result}): opening it again`);
    await closeAll(b);
    await goodbye(b).catch(() => {});
    await talkTo(ctx, b, MERCHANT, { side: Math.PI });
    await openService(b, 'Barter');
    got = await buy(b, GEM, 1);
  }
  assert.ok(got.price < 0, `leg 5: B's window priced the gem at ${got.price}`);
  assert.ok(-got.price >= put.price, `leg 5: B is asked ${-got.price} for the gem A sold for ${put.price}: B's window prices it as an EMPTY gem`);
  const bought = await offer(b);
  assert.equal(bought.goldDelta, got.price, `leg 5: B paid ${bought.goldDelta}, the window showed ${got.price}`);
  await gemsAre(b, MARKS[1], { filled: 1, empty: 0 }, 'leg 5: after B bought the gem back');
  assert.ok(await m('opentes3_container_item_states_total', /op="take"/) > take0, "leg 5: B's buy moved no stateful stack off the merchant's row (opentes3_container_item_states_total{op=\"take\"})");
  await closeAll(b);
  await goodbye(b).catch(() => {});
  ctx.log(`ok 5 (OT3-975): B, watching ${MERCHANT}, saw the gem A sold filled; the row held the soul; B bought it filled`);

  // ================================================================ 6. a content gem (974)
  await toughen(ctx, b, 3);
  const staleSoul0 = await m('opentes3_item_state_stale_total', /result="kept_soul"/);
  const at = CONTENT_GEM.at;
  await scriptMove(ctx, b, MERCHANT, `Player->PositionCell ${at.x + 40} ${at.y} ${at.z + 24} 0 ${JSON.stringify(CONTENT_GEM.cell)}`,
    /^kora-dur$/i, `B stands beside the ${CONTENT_GEM.id} in ${CONTENT_GEM.cell}`);
  await b.eval('window.omw.state.takeRef = ""; 1');
  await b.cmd(`takeref:${CONTENT_GEM.id}`);
  await b.waitFor('String(window.omw.state.takeRef||"") !== ""', STEP, 'leg 6: takeref: answered');
  const tr = JSON.parse(String(await b.eval('window.omw.state.takeRef')));
  assert.ok(!tr.none && tr.rec === CONTENT_GEM.id && tr.owned === false, `leg 6: takeref: found ${JSON.stringify(tr)}, not the unowned ${CONTENT_GEM.id}`);
  assert.equal(await countUntil(ctx, b, CONTENT_GEM.id, (x) => x >= 1, STEP), 1, `leg 6: B's take of the ${CONTENT_GEM.id} did not land`);
  const there = (await stacksOf(b, CONTENT_GEM.id))[0];
  await scriptMove(ctx, b, CONTENT_GEM.via, `Player->Position ${STAND.b.x} ${STAND.b.y} ${STAND.b.z} 0`, /^-2,-9$/, 'B is back in Seyda Neen');
  assert.equal(there?.soul, CONTENT_GEM.soul, `leg 6: the ${CONTENT_GEM.id} B took holds ${JSON.stringify(there)} on B's engine, not ${CONTENT_GEM.soul}`);
  await recordUntil(ctx, MARKS[1], CONTENT_GEM.id, (r) => r.n === 1 && tally(r.states, CONTENT_GEM.soul).filled === 1,
    `leg 6: B's record should hold the ${CONTENT_GEM.id} with its ${CONTENT_GEM.soul} (OT3-974: it reached the record empty)`);
  assert.equal(await m('opentes3_item_state_stale_total', /result="kept_soul"/), staleSoul0, 'leg 6: the honest content pickup was counted kept_soul');
  await drained(b);
  await ctx.sleep(3_000);
  b = await relogFresh(ctx, b, 'is-b', BOOT);
  await settle(b);
  let bg = null;
  for (const until = Date.now() + 15_000; Date.now() < until; await ctx.sleep(1_000)) { bg = (await stacksOf(b, CONTENT_GEM.id))[0]; if (bg?.soul) break; }
  assert.equal(bg?.soul, CONTENT_GEM.soul, `leg 6 after B's relog: the ${CONTENT_GEM.id} holds ${JSON.stringify(bg)}`);
  await gemsAre(b, MARKS[1], { filled: 1, empty: 0 }, "leg 6 after B's relog: the petty gem B bought");
  ctx.log(`ok 6 (OT3-974): the ${CONTENT_GEM.cell} ${CONTENT_GEM.id} kept its ${CONTENT_GEM.soul} on B's engine and record, over a relog; no anomaly`);

  // ================================================================ the rest of the record
  const noise = srvMatching(ctx, /duplicat|implausible_gain|inventory_refused|trade_refused/i).slice(noise0);
  assert.deepEqual(noise.map((e) => e.event), [], `the server flagged an honest move: ${JSON.stringify(noise).slice(0, 500)}`);
  for (const c of [a, b]) {
    assert.deepEqual(rejected(c), [], `${c.name}: a container op was refused: ${rejected(c).slice(-2).join(' | ')}`);
    assert.equal(await c.eval(`!!document.getElementById('mp-error-modal')`), false, `${c.name}: the fatal modal was shown`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: soul, wear and charge survived every honest drop, pickup, put, take, sale and relog (OT3-965/969/972/974/975/991/992), and the free repair, recharge and forged soul were counted and not taken (OT3-965/968/973)`);
}
