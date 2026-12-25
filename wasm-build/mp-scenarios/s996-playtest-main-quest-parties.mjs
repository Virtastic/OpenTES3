// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s996 (OT3-159): THE PLAYTEST WITH MIXED-PROGRESS PARTIES ON THE MAIN QUEST'S EARLY STAGES AND A
// FACTION'S FIRST CONTRACT, PLAYED TOGETHER BY THE HARNESS'S REAL BROWSER CLIENTS. The maintainer
// decided on 2026-11-30 that Claude simulates the ticket's human session with bots. s995 plays two
// faction contracts (FG_RatHunt, MG_BCShrooms) with trade, revive and relog beats; this one plays
// the story: the captain's package, Caius Cosades (the Blades, the 200 gold, the Antabolis orders),
// Hasphat Antabolis, and Ajira's mushrooms, with every member at a different place on both lines.
// A session, not a gate: it SKIPS unless PLAYTEST_ON=1, like s995. Retail, the managed sim peer,
// the real phase tables, WebGL2 clients ON THE GPU (HARNESS_GPU=intel; a software renderer fails).
//
// THE LAYOUT (wasm-build/playtest-mq.mjs planMq, pinned by server/test/playtest-mq.test.ts).
// Default: two parties of four (S996_SIZE, 2-5), both at once (PLAYTEST_SEQUENTIAL=1: one after
// the other, never more than one party's clients at a time).
//   m1, from Seyda Neen: lead (on neither line); ahead (A1_1 18, A1_2 5, a Blade; MG 100);
//       behind (A1_1 1 still carrying the package; MG 10); outside (neither line, no guild);
//       (5) fresh (in the Mages Guild, never started).
//   m2, from the Balmora Mages Guild: lead (A1_1 1 and the package, as if from the captain);
//       behind (A1_1 12: handed the package over and said "No"; MG 10); fresh; outside; (5) ahead.
// Progress is set before the party exists with the test hooks (quest:, faction:, give:), so it
// credits and pays nobody (s198, s406).
//
// THE SCRIPT (playtest-mq.mjs mqScript; each beat a screenshot per member and a beats.jsonl line):
//   m1: setup, party, kill (a Bitter Coast creature in -2,-7 killed by the leader with REAL swings,
//       hitn: only as a logged seam; the kill judged on every client: s995's rule), captain (into
//       the census office: SEAM; "morrowind" then "duties": A1_1 1, 87 gold, the package, the
//       directions), report (into Caius's house: SEAM; the package handed over, "Yes": A1_1 14 and
//       the Blades -- behind at 1, where the leader stood, is CREDITED 14 and joined to the Blades,
//       its own package still in its pack: findings 471, 088), orders (A1_1 18, 200 gold: behind is
//       CREDITED 18, without the gold), orders2 ("Continue": A1_2 1), catch-up (behind asks Caius
//       for orders itself: A1_2 1), hasphat (into the Fighters Guild: SEAM; "favor": A1_2 5: behind
//       CREDITED 5), mg-hall (SEAM), mg-join, mg-take (MG 10), mg-hand (mushrooms given: SEAM; 100,
//       four potions, +5 guild reputation -- behind is CREDITED 100 with four potions and the
//       reputation of its own: findings 095, 086), and every member who never started takes it then
//       (an outside member joins the guild by real dialogue first).
//   m2: setup, party, mg-join, mg-take, mg-hand, mg-fresh-takes, mg-outside-takes, relog (behind on
//       a fresh browser: its CREDITED 100, every journal line, gold, factions, cell, party kept),
//       report (into Caius's house: SEAM; behind at 12 told him "No": "Yes" is its own answer to give,
//       so 14 does not move it: finding 094), orders (18: behind, at 12 with the leader gone on from
//       14, is a GAP: not moved, helper gold, told to catch up), catch-up (behind tells Caius "Yes"
//       itself: 14 and the Blades), orders2, hasphat (behind, never on A1_2, is paid as a helper).
// A CREDITED WRITE (s995's): every member made "at the keyboard" (a short walk), each one's stage,
// gold and cell read, the server's rule applied (playtest.mjs expectWrite: credit / gap / own / helper /
// absent, exact gold, the daily cap); the game does the write by real dialogue; each member's OWN
// engine is read and judged. Then the REWARDS (playtest-mq.mjs judgeRewards): the writer's gold exactly
// its reward, the package, the directions, the potions and the mushrooms; a CREDITED member gets the
// line's items, its faction and its reputation, never its gold (creditGives), and gives up nothing;
// nobody else's pack, factions or reputation move.
//
// NOT BLOCKED: everyone who was behind or never started plays their own step after the party is
// past it (catch-up, mg-*-takes) and is judged the same way: talk (Caius, the captain and Ajira
// answer each by their own journal, two parties in the same rooms), quest items (each package is
// the carrier's), kill credit (kill). Escorts are not in these quests: s123, s340 and s900 cover
// an escort shared by a party.
//
// OUTPUT: <OUT>/<party>-<role>-<beat>.png, beats.jsonl, report.json, report.html (playtest.mjs
// reportHtml: the contact sheet, every check, block, anomaly line and soft finding, the renderer
// of every client). OUT = <PLAYTEST_OUT or wasm-build/harness-out/playtest>-s996.
// PASS only if every check holds, no beat failed (a failed beat is a BLOCK, and the beats that
// need it are blocks too), nobody was kicked, no hard anomaly line and every client on a GPU.
//
//   PLAYTEST_ON=1 HARNESS_GPU=intel HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS="s996" \
//     SRC=<wt> HOST_SRC=<wt> ENGINE_TAG=morrowind:<tag> PEER_TAG=openmw-mp:<tag> \
//     LOG=<file> bash ci/jenkins/run-harness.sh
//
// SIZED for about 45 minutes of harness time with eight clients (boot about 8 min, m1 about 30,
// m2 about 25, at once); S996_TIMEOUT_MIN (default 60) is the ceiling.
// WRITTEN WITHOUT A RUN (an authoring agent never runs the harness). Every step is one an existing
// scenario uses (named beside it). What only a run can confirm: eight retail clients hold in one
// lane on the Arc (PLAYTEST_SEQUENTIAL=1 if not); PositionCell into the census office from Seyda
// Neen's street and between the Balmora interiors (s995's seam, other vias); Hasphat's "favor"
// is taught by his greeting (else the topic: hook, logged); a level-1 leader gets Caius's 18
// line (level 4 and up gets 22: the write then fails naming the stage).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, quest:, faction:, give:, topic:, mwscript:,
// snapto:, hitn:, sethpbase:, count:).
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  budgetOf, classifyClient, classifyServer, expectKill, expectWrite, globalsDelta, gpuModeVerdict, invDelta, judgeKill, judgeWrite,
  namesIn, pickWildMark, playtestRules, questRows, readEach, rendererVerdict, reportHtml, verdict, createLedger,
} from '../playtest.mjs';
import { ANTABOLIS, BLADES, FIND, ITEMS, MAGES, MQ_QUESTS, ROLE_TEXT, SHROOMS, TALK, inFaction, judgeRewards, planMq, readMqConfig, talkOf } from '../playtest-mq.mjs';
import { BOOT, RETAIL, STEP, hitUntil, partyUp, realTables } from './_phase.mjs';
import { GOLD, cellOf, countOf, countUntil, give, mirror, partySizeExpr, poseOf, relogFresh, stageOf, toughen } from './_journey.mjs';
import { raisePool, settledTallyOf, snapTo, tallyAtLeastExpr } from './_dayone.mjs';
import { goodbye, stageExpr } from './_dialogue.mjs';
import { converse, handOver, joined } from './_contract.mjs';
import { runLine } from './_trib.mjs';
import { armMelee, focus, swingUntil } from './_realfight.mjs';
import { rowExpr, rowOf } from './_markpick.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const CFG = readMqConfig(process.env);
const OUT = `${CFG.out || join(ROOT, 'wasm-build', 'harness-out', 'playtest')}-s996`;
const PLAN = planMq(CFG);

export const retailWorld = true;
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = CFG.timeoutMin * 60_000;
// The shipped party rules (adjacent credit, duels, revive by anyone), downed off as live has it.
export const serverRules = playtestRules({ downed: false });
// The 'adjacent' rule needs the stage lists (s406): the scanner's real tables. Not built for a skip.
export const serverEnv = () => { if (!CFG.on) return {}; const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };

const NL = String.fromCharCode(10);
const SEYDA = '-2,-9';
const WILD_SPOT = { x: -12500, y: -53100, z: 512 }; // s198/s995: inside -2,-7, the Bitter Coast's levelled spawns
const PURSE = 50;
const CATCH_UP = 'Catch up on your own'; // l10n srv.party.quest_behind
const TRACK = [GOLD, ITEMS.package, ITEMS.directions, ITEMS.potion, ...ITEMS.shrooms];

// Where each place's outer door lands a player (Morrowind.esm: the DODT of the door that leads in,
// read for this scenario), and the records a PositionCell may run on, by where the party stands.
const reEscape = (t) => t.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
const room = (cell, at) => ({ cell, at, re: new RegExp(`^${reEscape(cell.toLowerCase()).replace(/'/g, '.')}$`, 'i') });
const PLACES = {
  // "chargen door captain" (-2,-9) -> the captain's side of the office
  census: room('Seyda Neen, Census and Excise Office', { x: 1173, y: -391, z: 272 }),
  caius: room("Balmora, Caius Cosades' House", { x: 163, y: -228, z: 192 }),
  fighters: room('Balmora, Guild of Fighters', { x: 255, y: 242, z: 215 }),
  mages: room('Balmora, Guild of Mages', { x: -253, y: 8, z: 97 }),
};
const VIAS = [
  { re: /^-?\d+,-?\d+$/, vias: ['darvame hleran', 'vodunius nuccius', 'fargoth'] }, // Seyda Neen's street (s995, _phase.mjs)
  { re: PLACES.census.re, vias: ['chargen captain', 'ex_nord_door_01'] },
  { re: PLACES.caius.re, vias: ['caius cosades', 'in_hlaalu_loaddoor_01'] },
  { re: PLACES.fighters.re, vias: ['hasphat antabolis', 'eydis fire-eye', 'in_hlaalu_door'] },
  { re: PLACES.mages.re, vias: ['ajira', 'ranis athrys', 'in_hlaalu_loaddoor_01'] },
];
const viasFrom = (cell) => VIAS.find((v) => v.re.test(String(cell)))?.vias ?? VIAS.flatMap((v) => v.vias);
const positionLine = (r, i) => `Player->PositionCell ${r.at.x + 45 * i} ${r.at.y} ${r.at.z} 0 "${r.cell}"`;

const firstLines = (s, n = 14) => String(s ?? '').split(NL).slice(0, n).join(NL);
const cut = (s, n = 600) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)}…` : t; };

// ---------------------------------------------------------------- the session's record (s995's)
function newSession(ctx) {
  const labels = PLAN.flatMap((p) => p.members.map((m) => m.label));
  const S = {
    ctx, labels, clients: new Map(), prev: new Map(), ledger: createLedger(), phase: {}, beatNow: {},
    srvLine: 0, clientLine: new Map(), anCursor: new Map(), worldCursor: 0, home: {}, rows: {}, dropped: 0, away: new Set(),
    report: {
      scenario: 's996', title: 's996 agent playtest: the main quest and the Mages Guild in mixed-progress parties (OT3-159)', ticket: 'OT3-159',
      runId: ctx.runId, startedAt: new Date().toISOString(), finishedAt: null,
      config: { parties: CFG.parties, size: CFG.size, sequential: CFG.sequential, timeoutMin: CFG.timeoutMin },
      rules: serverRules.trim().replace(/\n/g, '; '),
      layout: PLAN.map((p) => ({ ...p, members: p.members.map((m) => ({ ...m, text: ROLE_TEXT[m.role] })) })),
      gpu: null, renderers: {}, coast: [], beats: [], checks: [], blocks: [], anomalies: [], soft: [], verdict: null,
    },
  };
  S.c = (label) => { const c = S.clients.get(label); if (!c) throw new Error(`${label} has no client`); return c; };
  S.present = () => [...S.clients.keys()].filter((label) => !S.away.has(label));
  S.partyOf = (label) => PLAN.find((p) => p.members.some((m) => m.label === label))?.id ?? null;
  S.check = (P, beat, rows) => { for (const r of [].concat(rows)) S.report.checks.push({ party: P?.id ?? null, beat, ...r }); };
  S.ok = (P, beat, id, ok, why, label = null) => S.check(P, beat, { id, label, kind: 'check', ok: !!ok, why });
  S.block = (P, beat, who, why) => { S.report.blocks.push({ party: P?.id ?? null, beat, who, why }); ctx.log(`BLOCK ${P?.id ?? ''}/${beat} ${who}: ${firstLines(why, 3)}`); };
  S.soft = (P, beat, kind, text) => { S.report.soft.push({ party: P?.id ?? null, beat, kind, text }); ctx.log(`soft ${P?.id ?? ''}/${beat} ${kind}: ${cut(text, 300)}`); };
  S.anomaly = (a) => { if (S.report.anomalies.length >= 3000 && !a.hard) { S.dropped++; return; } S.report.anomalies.push(a); };
  return S;
}

/** Every new server log line, classified and attributed (s995's scanServer). */
function scanServer(S) {
  const lines = String(S.ctx.serverLogTail(1e9)).split(NL);
  const end = lines.length - 1;
  const booted = PLAN.filter((p) => S.phase[p.id] !== undefined);
  const allPlaying = booted.length > 0 && booted.every((p) => S.phase[p.id] === 'play');
  for (let i = S.srvLine; i < end; i++) {
    const line = lines[i];
    const at = line.indexOf('{');
    if (at < 0 || !line.includes('"event"')) continue;
    let e;
    try { e = JSON.parse(line.slice(at)); } catch { continue; }
    const k = classifyServer(e);
    if (!k || k.cls === 'expected') continue;
    const who = namesIn(line, S.labels, S.ctx.runId);
    const party = who.length ? S.partyOf(who[0]) : null;
    let { hard, why } = k;
    if (hard && ((party && S.phase[party] !== 'play') || (!party && !allPlaying))) { hard = false; why += ' (during the test-hook setup, not judged)'; }
    S.anomaly({ source: 'server', cls: k.cls, hard, party, who: who.join(','), beat: party ? S.beatNow[party] ?? null : null, ts: e.ts ?? null, text: cut(line.slice(at)), why });
  }
  S.srvLine = Math.max(S.srvLine, end);
}

function scanClient(S, label) {
  const c = S.clients.get(label);
  if (!c) return [];
  const lines = c.logMatches(/./);
  const from = S.clientLine.get(label) ?? 0;
  const out = [];
  for (let i = from; i < lines.length; i++) {
    const k = classifyClient(lines[i]);
    if (!k) continue;
    const party = S.partyOf(label);
    S.anomaly({ source: 'client', cls: k.cls, hard: k.hard, party, who: label, beat: S.beatNow[party] ?? null, ts: new Date().toISOString(), text: cut(lines[i], 400), why: k.why });
    out.push(`${k.cls}: ${cut(lines[i], 200)}`);
  }
  S.clientLine.set(label, lines.length);
  return out;
}

// ---------------------------------------------------------------- the GPU (s995's guard)
function pageRenderer() {
  const q = (g) => { try { const d = g.getExtension('WEBGL_debug_renderer_info'); return String(g.getParameter(d ? d.UNMASKED_RENDERER_WEBGL : g.RENDERER) || ''); } catch (e) { return ''; } };
  const out = { engine: '', page: '', fresh: '' };
  try { const cv = document.getElementById('canvas'); const g = cv && cv.getContext('webgl2'); if (g) out.engine = q(g); } catch (e) { /* not a WebGL2 canvas */ }
  try {
    const t = (document.getElementById('log') || {}).textContent || '';
    const at = t.lastIndexOf('[gl] renderer: ');
    if (at >= 0) out.page = t.slice(at + 15).split(String.fromCharCode(10))[0].replace(/ \(powerPreference.*$/, '').trim();
  } catch (e) { /* no DOM log */ }
  try { const g2 = document.createElement('canvas').getContext('webgl2'); if (g2) { out.fresh = q(g2); const l = g2.getExtension('WEBGL_lose_context'); if (l) l.loseContext(); } } catch (e) { /* none */ }
  return JSON.stringify(out);
}
async function checkRenderer(S, key, c) {
  let r = { engine: '', page: '', fresh: '' };
  try { r = JSON.parse(await c.eval(`(${pageRenderer.toString()})()`)); } catch { /* unreadable: judged empty */ }
  const renderer = r.engine || r.page || r.fresh;
  const v = rendererVerdict(renderer);
  const bad = [r.engine, r.page, r.fresh].filter(Boolean).map(rendererVerdict).find((x) => !x.ok);
  const ok = v.ok && !bad;
  S.report.renderers[key] = { renderer, engine: r.engine || null, page: r.page || null, fresh: r.fresh || null, harness: c.renderer?.tag ?? null, ok, why: bad ? bad.why : v.why };
  S.ctx.log(`renderer ${key}: ${renderer || '(none)'} -> ${ok ? 'GPU' : 'NOT A GPU'}`);
  if (!ok) throw new Error(`${key} does not render on a GPU: ${(bad ?? v).why}. The playtest runs on the GPU only (HARNESS_GPU=intel).`);
}

// ---------------------------------------------------------------- per-member readings
async function shoot(c, path) {
  const vp = await c.eval('JSON.stringify({w: innerWidth, h: innerHeight})').then(JSON.parse).catch(() => ({ w: 1280, h: 720 }));
  const shot = await c.cdp('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: vp.w, height: vp.h, scale: 0.5 } });
  writeFileSync(path, Buffer.from(shot.data, 'base64'));
}
async function counts(c, ids) {
  const out = {};
  for (const id of ids) out[id] = await countOf(c, id);
  return out;
}
function serverLinesOf(S, label) {
  const all = S.report.anomalies;
  const from = S.anCursor.get(label) ?? 0;
  S.anCursor.set(label, all.length);
  return all.slice(from).filter((a) => a.source === 'server' && String(a.who).split(',').includes(label))
    .map((a) => `${a.hard ? 'HARD ' : ''}${a.cls}: ${cut(a.text, 240)}`);
}
const factionsNow = async (c) => {
  const f = await mirror(c, 'factions').catch(() => ({}));
  return [BLADES, MAGES].filter((x) => inFaction(f, x));
};

/** One member's reading at the end of a beat, its screenshot, and its line in beats.jsonl. */
async function reading(S, P, beat, m) {
  const c = S.c(m.label);
  const file = `${P.id}-${m.role}-${beat}.png`;
  let shot = file;
  await shoot(c, join(OUT, file)).catch((e) => { shot = null; S.soft(P, beat, 'screenshot', `${m.label}: ${e.message}`); });
  const journal = await mirror(c, 'journalEngine').catch(() => ({}));
  const globals = await mirror(c, 'globalVars').catch(() => ({}));
  const inv = await counts(c, TRACK).catch(() => ({}));
  const prev = S.prev.get(m.label) ?? { globals: {}, inv: {} };
  const rec = {
    party: P.id, beat, member: m.label, role: m.role, t: new Date().toISOString(),
    cell: await cellOf(c).catch(() => '?'), pose: await poseOf(c).catch(() => null), journal, factions: await factionsNow(c),
    globals: globalsDelta(prev.globals, globals), gold: inv[GOLD], inv, invDelta: invDelta(prev.inv, inv),
    busy: String(await c.eval('String(window.omw.state.uiMode||"none")').catch(() => '?')),
    lines: scanClient(S, m.label).concat(serverLinesOf(S, m.label)), shot,
  };
  S.prev.set(m.label, { globals, inv });
  appendFileSync(join(OUT, 'beats.jsonl'), JSON.stringify(rec) + NL);
  return rec;
}

/** A beat: run it (a throw is a BLOCK naming who), then a reading of every member. A beat that
 *  needs one that failed is not played and is a block itself (s995's beat). */
async function beat(S, P, name, fn, { needs = [] } = {}) {
  const { ctx } = S;
  S.beatNow[P.id] = name;
  const t0 = Date.now();
  let ok = true;
  const missing = needs.filter((n) => P.done[n] !== true);
  if (missing.length) {
    ok = false;
    S.block(P, name, 'party', `not played: it needs ${missing.join(', ')}, which did not complete`);
  } else {
    ctx.log(`[${P.id}] beat ${name} ...`);
    try { await fn(); } catch (e) {
      ok = false;
      const who = namesIn(e.message, S.labels, ctx.runId);
      const named = P.members.filter((m) => e.message.includes(m.label)).map((m) => m.label);
      S.block(P, name, (who.length ? who : named).join(',') || 'party', firstLines(e.message));
    }
  }
  const ms = Date.now() - t0;
  if (ms > budgetOf(name)) S.soft(P, name, 'slow', `${name} took ${Math.round(ms / 1000)} s (soft budget ${Math.round(budgetOf(name) / 1000)} s)`);
  scanServer(S);
  const members = {};
  for (const m of P.members) members[m.label] = await reading(S, P, name, m).catch((e) => ({ error: firstLines(e.message, 3) }));
  const world = S.report.anomalies.slice(S.worldCursor).filter((a) => a.source === 'server' && !a.who).map((a) => `${a.hard ? 'HARD ' : ''}${a.cls}: ${cut(a.text, 240)}`);
  S.worldCursor = S.report.anomalies.length;
  if (world.length) appendFileSync(join(OUT, 'beats.jsonl'), JSON.stringify({ party: P.id, beat: name, member: null, t: new Date().toISOString(), world }) + NL);
  S.report.beats.push({ party: P.id, beat: name, ok, ms, at: new Date(t0).toISOString(), members, world });
  P.done[name] = ok;
  ctx.log(`[${P.id}] beat ${name}: ${ok ? 'ok' : 'FAILED'} in ${Math.round(ms / 1000)} s`);
  return ok;
}

// ---------------------------------------------------------------- shared steps
const lead = (S, P) => S.c(P.members[0].label);
const labelOf = (P, role) => P.members.find((m) => m.role === role)?.label ?? null;
let walkSign = 1;
/** Every member but `except` shows input (creditParty skips a member idle for 5 min). */
async function keepPresent(S, P, except) {
  walkSign = -walkSign;
  await Promise.all(P.members.filter((m) => m.label !== except).map((m) => S.c(m.label).walk(0, walkSign, 500, 1, 1).catch(() => {})));
  await S.ctx.sleep(1_000);
}

/** The engine's "<rank>|<reputation>|<expelled>" for `faction`, as numbers (s995's). */
const standingOf = async (c, faction) => {
  const fs = await mirror(c, 'factions');
  const k = Object.keys(fs).find((x) => x.toLowerCase() === faction);
  const [rank, rep] = String(k === undefined ? '' : fs[k]).split('|').map(Number);
  return { rank, rep };
};
const itemsOf = async (c, ids) => { const o = {}; for (const id of ids) o[id] = await countOf(c, id); return o; };

/**
 * One journal write the party shares, judged per member (s995's creditedWrite), then the writer's
 * own rewards (judgeRewards) and the factions and reputation that only the writer's own result
 * script moves. `step` is the script's step; `act` plays it.
 */
async function creditedWrite(S, P, step, act) {
  const { ctx } = S;
  const { quest, idx } = step.write;
  const writerLabel = labelOf(P, step.write.by);
  await keepPresent(S, P, writerLabel);
  const writer = S.c(writerLabel);
  const itemIds = [...new Set([GOLD, ...Object.keys(step.gets ?? {}), ...Object.keys(step.takes ?? {}), ...Object.keys(S.rows[quest].items?.[idx] ?? {})])];
  const before = {}, items0 = {}, members = [], chat0 = {}, fac0 = {}, rep0 = {};
  for (const m of P.members) {
    const c = S.c(m.label);
    const stage = await stageOf(c, quest);
    before[m.label] = { stage, gold: await countOf(c, GOLD) };
    items0[m.label] = await itemsOf(c, itemIds);
    fac0[m.label] = await factionsNow(c);
    if (step.rep) rep0[m.label] = await standingOf(c, step.rep.faction);
    members.push({ label: m.label, cell: await cellOf(c), stage, factions: fac0[m.label], level: 1 });
    chat0[m.label] = String(await c.eval('String(window.omw.state.chatLog||"")')).length;
  }
  const w = members.find((m) => m.label === writerLabel);
  const apart = members.filter((m) => m.cell.toLowerCase() !== w.cell.toLowerCase());
  if (apart.length) S.soft(P, step.beat, 'apart', `${apart.map((m) => `${m.label} in "${m.cell}"`).join(', ')}: not beside the writer in "${w.cell}" (judged absent)`);
  const rows = expectWrite({ quest, idx, row: S.rows[quest], writer: w, members, ledger: S.ledger });
  const gives = Object.fromEntries(rows.filter((r) => r.kind === 'credit').map((r) => [r.label, r.gives]));
  ctx.log(`[${P.id}] ${step.beat}: ${writerLabel} -> ${quest} ${idx}; expected ${rows.map((r) => `${r.label} ${r.kind}${r.gold ? ` +${r.gold}` : ''}`).join(', ')}`);
  await act();
  await writer.waitFor(stageExpr(quest, idx), STEP, `${writerLabel}'s own journal reached ${quest} ${idx} (now ${await stageOf(writer, quest)})`);
  const read = async () => {
    const o = {};
    for (const m of P.members) {
      const c = S.c(m.label);
      const chat = String(await c.eval('String(window.omw.state.chatLog||"")'));
      o[m.label] = { stage: await stageOf(c, quest), goldDelta: (await countOf(c, GOLD)) - before[m.label].gold, told: chat.slice(chat0[m.label]).includes(CATCH_UP) };
    }
    return o;
  };
  let observed = await read();
  const met = (o) => rows.every((r) => (o[r.label]?.stage ?? null) === (r.stageAfter ?? null) && (r.gold === null || o[r.label]?.goldDelta >= r.gold) && (!r.told || o[r.label]?.told));
  for (const until = Date.now() + STEP; Date.now() < until && !met(observed); await ctx.sleep(1_500)) observed = await read();
  // The faction mirror is a beat behind the journal (s444, OT3-618): wait for the writer's join.
  for (const [label, g] of Object.entries(gives)) {
    for (const [id, n] of Object.entries(g.items)) await countUntil(ctx, S.c(label), id, (have) => have >= items0[label][id] + n, STEP).catch(() => {});
  }
  if (step.joins) await writer.waitFor(`(function(){var f=JSON.parse(window.omw.state.factions||"{}");for(var k in f)if(k.toLowerCase()===${JSON.stringify(step.joins)}&&f[k]!==null&&String(f[k])!=="")return true;return false;})()`, STEP, `${writerLabel} joined ${step.joins}`).catch(() => {});
  await ctx.sleep(4_000); // what must NOT arrive has had its chance (s406's settle)
  observed = await read();
  S.check(P, step.beat, judgeWrite(quest, idx, rows, observed));
  // What each one got: the writer its reward, a credited member what the credit brings.
  const items1 = {};
  for (const m of P.members) items1[m.label] = await itemsOf(S.c(m.label), itemIds);
  S.check(P, step.beat, judgeRewards(step, writerLabel, P.members.map((m) => m.label), items0, items1, rows));
  for (const m of P.members) {
    const now = await factionsNow(S.c(m.label));
    const want = [...fac0[m.label]];
    if (m.label === writerLabel && step.joins && !want.includes(step.joins)) want.push(step.joins);
    want.push(...(gives[m.label]?.join ?? []));
    const who = m.label === writerLabel ? 'the writer' : gives[m.label] ? 'credited' : 'not the writer';
    const same = want.length === now.length && want.every((f) => now.includes(f));
    S.ok(P, step.beat, `factions ${step.beat} ${m.label}`, same,
      `${who}: in [${now.join(', ')}], want [${want.join(', ')}]${step.joins ? ` (${step.joins} is joined by the writer's result script and by a credit of its stage)` : ''}`, m.label);
    if (step.rep) {
      const r = await standingOf(S.c(m.label), step.rep.faction);
      const wantRep = (rep0[m.label].rep || 0) + (m.label === writerLabel ? step.rep.by : gives[m.label]?.rep[step.rep.faction] ?? 0);
      S.ok(P, step.beat, `${step.rep.faction} reputation ${m.label}`, (r.rep || 0) === wantRep,
        `rep ${r.rep || 0} (was ${rep0[m.label].rep || 0}; want ${wantRep}: ModPCFacRep ${step.rep.by} is the speaker's and a credited member's)`, m.label);
    }
  }
  return { rows, observed, before };
}

/** Join the Mages Guild by the real dialogue; the faction: hook only when that did not (s995). */
async function joinGuild(S, P, beatName, label) {
  const c = S.c(label);
  if (await joined(c, MAGES)) return 'already';
  await converse(S.ctx, c, TALK.join.npc, TALK.join.steps, { keepOpen: true }).catch((e) => S.soft(P, beatName, 'dialogue', `${label}: the join conversation stopped: ${firstLines(e.message, 2)}`));
  for (const until = Date.now() + 10_000; Date.now() < until && !(await joined(c, MAGES));) await S.ctx.sleep(500);
  await goodbye(c).catch(() => {});
  if (await joined(c, MAGES)) return 'dialogue';
  S.soft(P, beatName, 'seam', `${label}: the real join did not make them a member of ${MAGES} (the rank-0 requirement refusal?): joined through the faction: hook`);
  await c.cmd(`faction:${MAGES}:1`);
  for (const until = Date.now() + STEP; Date.now() < until && !(await joined(c, MAGES));) await S.ctx.sleep(500);
  if (!(await joined(c, MAGES))) throw new Error(`${label} is not a member of ${MAGES} even after the faction: hook`);
  return 'hook';
}

/** One member into `r` by a PositionCell run on a ref near it (s995's placeInto; the vias by
 *  where the member stands). A move the client's restore undoes (OT3-511) is made again. */
async function placeInto(S, label, r, i) {
  const { ctx } = S;
  const c = S.c(label);
  await c.waitFor('String(window.omw.state.restoreHold||"") !== "1"', 20_000, `${label}: the restore hold lapsed`).catch(() => {});
  const here = `${r.re}.test(String(window.omw.state.cell||""))`;
  if (await c.eval(here)) return 'already';
  const vias = viasFrom(await cellOf(c));
  const tried = [];
  for (const via of vias) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const ran = await runLine(ctx, c, via, positionLine(r, i), 20_000).then(() => true, (e) => { tried.push(`${via}: ${firstLines(e.message, 1)}`); return false; });
      if (!ran) break;
      if (await c.waitFor(here, 60_000, 'placed').then(() => true, () => false)) {
        await ctx.sleep(3_000);
        if (await c.eval(here)) return via;
        tried.push(`${via}: moved, then back in "${await cellOf(c)}"`);
        await ctx.sleep(9_000);
        continue;
      }
      tried.push(`${via}: the line ran, no move (cell "${await cellOf(c)}")`);
    }
  }
  throw new Error(`${label} could not be placed in ${r.cell}: ${tried.join(' | ')}`);
}

/** Everyone of the party into the step's place (a SEAM, logged). From the Bitter Coast, the
 *  party first goes back to its Seyda Neen street (snapto), where the vias stand. */
async function allInto(S, P, beatName, placeKey) {
  const r = PLACES[placeKey];
  S.soft(P, beatName, 'seam', `into "${r.cell}" by PositionCell (the walk there is not played)`);
  const home = S.home[P.id];
  await Promise.all(P.members.map(async (m, i) => {
    const c = S.c(m.label);
    if (home && /^-?\d+,-?\d+$/.test(await cellOf(c)) && (await cellOf(c)) !== SEYDA) {
      await snapTo(S.ctx, c, { x: home.x + 90 * i, y: home.y, z: home.z }, { within: 700, what: 'Seyda Neen, back from the coast' });
    }
    await placeInto(S, m.label, r, i);
  }));
  await lead(S, P).waitFor(`Object.keys(JSON.parse(window.omw.state.actorProbe||"{}")).length > 0`, 120_000, `${P.members[0].label} sees the people of ${r.cell}`).catch(() => {});
}

// ---------------------------------------------------------------- the beats
async function setup(S, P) {
  const { ctx } = S;
  await Promise.all(P.members.map(async (m) => {
    const c = S.c(m.label);
    await c.dismissTour().catch(() => {});
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${m.label}: JournalSync consumed`);
    for (const f of m.factions) {
      await c.cmd(`faction:${f}:1`);
      for (const until = Date.now() + STEP; Date.now() < until && !(await joined(c, f));) await ctx.sleep(500);
      if (!(await joined(c, f))) throw new Error(`${m.label}: the faction: hook did not make them a member of ${f}`);
    }
    for (const [q, idx] of Object.entries(m.journal)) {
      await c.cmd(`quest:${q}:${idx}`);
      await c.waitFor(stageExpr(q, idx), STEP, `${m.label}: the quest: hook wrote ${q} ${idx}`);
    }
    for (const [id, n] of Object.entries(m.items)) await give(ctx, c, id, n);
    // A small purse: nothing in this session costs gold; it proves gold reads before the first write.
    const had = await countOf(c, GOLD);
    await c.evalAsync(`Promise.all(Array.from({ length: ${PURSE} }, () => window.omw.send('give:gold_001'))).then(() => 'sent')`);
    await countUntil(ctx, c, GOLD, (n) => n >= had + PURSE, 30_000);
    await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `the server acknowledged ${m.label}'s setup`);
    if (m.role === 'lead' && P.script.some((s) => s.kill)) await toughen(ctx, c, 2);
    else await raisePool(c).catch((e) => S.soft(P, 'setup', 'pool', `${m.label}: the bigger health pool did not take: ${firstLines(e.message, 2)}`));
  }));
  await ctx.sleep(2_000); // the inventory declaration lag (s465)
  S.home[P.id] = await poseOf(lead(S, P));
  for (const m of P.members) {
    const c = S.c(m.label);
    const j = await mirror(c, 'journalEngine').catch(() => ({}));
    const facs = await factionsNow(c);
    const pkg = await countOf(c, ITEMS.package);
    const okJ = [FIND, ANTABOLIS, SHROOMS].every((q) => (stageOfMirror(j, q) ?? null) === (m.journal[q] ?? null));
    const okF = [BLADES, MAGES].every((f) => facs.includes(f) === m.factions.includes(f));
    S.ok(P, 'setup', `role ${m.label}`, okJ && okF && pkg === (m.items[ITEMS.package] ?? 0),
      `${m.role}: ${[FIND, ANTABOLIS, SHROOMS].map((q) => `${q} ${stageOfMirror(j, q) ?? 'none'} (want ${m.journal[q] ?? 'none'})`).join(', ')}; in [${facs.join(', ')}] (want [${m.factions.join(', ')}]); package ${pkg}`, m.label);
  }
}
const stageOfMirror = (j, q) => { for (const [k, v] of Object.entries(j ?? {})) if (k.toLowerCase() === q) return Number(v); return undefined; };

async function formParty(S, P) {
  const L = lead(S, P);
  await partyUp(S.ctx, L, P.members.slice(1).map((m) => [S.c(m.label), m.label]));
  for (const m of P.members) S.ok(P, 'party', `party size ${m.label}`, await S.c(m.label).eval(partySizeExpr(P.members.length)), `sees a party of ${P.members.length}`, m.label);
}

const READ_MS = 8_000;
async function readTallies(S, labels, rec, settleMs) {
  return readEach(labels, (label) => settledTallyOf(S.c(label), rec, settleMs), settleMs + READ_MS);
}

/** m1: a creature in -2,-7 killed for real by the leader with the party beside it (s995's
 *  wildFight: the mark is a living netted creature of the LEADER'S probe, pinned to its body). */
async function wildKill(S, P) {
  const { ctx } = S;
  const L = lead(S, P), lLabel = P.members[0].label;
  await Promise.all(P.members.map((m, i) => snapTo(ctx, S.c(m.label), { x: WILD_SPOT.x + (i - 1) * 120, y: WILD_SPOT.y, z: WILD_SPOT.z }, { within: 700, what: 'the fight spot in -2,-7' })));
  const netObjs = async (c) => JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'));
  for (const m of P.members) await S.c(m.label).waitFor('Object.keys(JSON.parse(window.omw.state.netObjects||"{}")).length > 0', 120_000, `${m.label} built a named creature in -2,-7`);
  await L.waitFor('Number(window.omw.state.puppetedActors||0) > 0', STEP, `${lLabel} puppets the cell's actors`);
  let mark = null;
  for (const until = Date.now() + 90_000; Date.now() < until && !mark; await ctx.sleep(2_000)) {
    const nets = await Promise.all(P.members.map((m) => netObjs(S.c(m.label))));
    mark = pickWildMark(nets, JSON.parse(await L.eval('window.omw.state.actorProbe||"{}"')), await poseOf(L));
  }
  if (!mark) throw new Error(`${lLabel}: no living named creature in the leader's cell (${await cellOf(L)}) that every member of ${P.id} sees`);
  const victim = mark.rec;
  ctx.log(`  the mark: "${victim}" in ${await cellOf(L)}, ${Math.round(mark.d)} u off` + (mark.n > 1 ? ` (one of ${mark.n}, pinned to body ${mark.id})` : ''));
  const markRow = async () => rowOf(JSON.parse(await L.eval('window.omw.state.actorProbe||"{}"')), mark);
  const r0 = await readTallies(S, S.present(), victim, 4_000);
  const before = r0.got;
  if (before[lLabel] === undefined) before[lLabel] = await settledTallyOf(L, victim, 4_000);
  const markDead = `(((${rowExpr(mark)})||{}).dead === true) || (${tallyAtLeastExpr(victim, before[lLabel] + 1)})`;
  const cells = (await readEach(Object.keys(before), (label) => cellOf(S.c(label)), READ_MS)).got;
  await focus(L); await armMelee(L);
  const fight = await swingUntil(ctx, L, markRow, async () => (await L.eval(markDead)) === true, { budgetMs: 240_000 });
  ctx.log(`[${P.id}] kill: ${victim} (${mark.id}): ${fight.swings} real swing(s), done=${fight.done}${fight.died ? ', the leader DIED' : ''}`);
  if (!fight.done) {
    S.soft(P, 'kill', 'seam', `the ${victim} did not fall to ${fight.swings} real swings: finished with hitn: blows`);
    const n = await hitUntil(ctx, L, victim, markDead, { dmg: 60, budgetMs: 90_000 });
    if (n < 0) throw new Error(`${lLabel}: the ${victim} never died (real swings and hitn: blows)`);
  }
  await L.waitFor(tallyAtLeastExpr(victim, before[lLabel] + 1), STEP, `${lLabel}'s own kill tally for ${victim}`).catch(() => {});
  await ctx.sleep(3_000);
  const labels = Object.keys(before).filter((label) => !S.away.has(label) && S.clients.has(label));
  const r1 = await readTallies(S, labels, victim, 10_000);
  const read = labels.filter((label) => r1.got[label] !== undefined);
  const unread = [...new Set([...r0.missed, ...labels.filter((label) => r1.got[label] === undefined)])];
  if (unread.length) S.soft(P, 'kill', 'unread', `${victim}: no tally read from ${unread.join(', ')}: not judged there`);
  const observed = {};
  for (const label of read) observed[label] = r1.got[label] - before[label];
  const rows = expectKill({ killer: lLabel, killCell: cells[lLabel] ?? '?', party: P.members.map((m) => m.label), clients: read.map((label) => ({ label, cell: cells[label] ?? '?' })) });
  S.check(P, 'kill', judgeKill(victim, rows, observed));
  await L.cmd('stance:none').catch(() => {});
}

/** A credited write beat: the party into its place first when the step says so, the writer's
 *  conversation (and an outside member's join), the judges. */
async function writeBeat(S, P, step) {
  if (step.place) await allInto(S, P, step.beat, step.place);
  const label = labelOf(P, step.write.by);
  const c = S.c(label);
  if (step.joinFirst) {
    const how = await joinGuild(S, P, step.beat, label);
    S.ok(P, step.beat, `${label} could join ${step.joinFirst}`, true, `joined by ${how === 'dialogue' ? 'real dialogue' : how}`, label);
  }
  const st = await stageOf(c, step.write.quest);
  if (/^mg-.*-takes$/.test(step.beat) && st !== undefined) {
    S.ok(P, step.beat, `${label} never on ${step.write.quest}`, false, `already at ${step.write.quest} ${st} before taking it: someone else's progress was written into this journal`, label);
    return;
  }
  if (step.seam && step.beat === 'mg-hand') for (const s of ITEMS.shrooms) await handOver(S.ctx, c, s, 1, 'the four mushrooms Ajira asks for are not gathered on the Bitter Coast');
  if (step.seam) S.soft(P, step.beat, 'seam', step.seam);
  const talk = talkOf(step.beat, step.write.quest);
  await creditedWrite(S, P, step, () => converse(S.ctx, c, talk.npc, talk.steps));
}

async function relogBeat(S, P) {
  const { ctx } = S;
  const label = P.jobs.relog;
  const c = S.c(label);
  const snap = async (x) => {
    const journal = {};
    for (const q of [FIND, ANTABOLIS, SHROOMS]) journal[q] = (await stageOf(x, q)) ?? null;
    return { journal, gold: await countOf(x, GOLD), cell: await cellOf(x), factions: await factionsNow(x) };
  };
  const b = await snap(c);
  scanClient(S, label);
  S.away.add(label);
  // A returning character: no start cell (the server puts it where it logged out, s995).
  const c2 = await relogFresh(ctx, c, label, BOOT);
  S.clients.set(label, c2);
  S.away.delete(label);
  S.clientLine.set(label, 0);
  await checkRenderer(S, `${label}#relog`, c2);
  await c2.dismissTour().catch(() => {});
  await c2.waitFor('window.omw.state.journalSynced === "true"', STEP, `${label}: JournalSync consumed after the relog`).catch(() => {});
  await c2.waitFor(partySizeExpr(P.members.length), STEP, `${label} is in the party of ${P.members.length} again after the relog`).catch(() => {});
  await ctx.sleep(2_000);
  const a = await snap(c2);
  for (const q of [FIND, ANTABOLIS, SHROOMS]) S.ok(P, 'relog', `relog journal ${q} ${label}`, a.journal[q] === b.journal[q], `${q} ${a.journal[q] ?? 'none'} (was ${b.journal[q] ?? 'none'})`, label);
  S.ok(P, 'relog', `relog gold ${label}`, a.gold === b.gold, `gold ${a.gold} (was ${b.gold})`, label);
  S.ok(P, 'relog', `relog cell ${label}`, a.cell.toLowerCase() === b.cell.toLowerCase(), `in "${a.cell}" (logged out in "${b.cell}")`, label);
  S.ok(P, 'relog', `relog factions ${label}`, a.factions.join(',') === b.factions.join(','), `in [${a.factions.join(', ')}] (was [${b.factions.join(', ')}])`, label);
  S.ok(P, 'relog', `relog party ${label}`, await c2.eval(partySizeExpr(P.members.length)), `sees a party of ${P.members.length}`, label);
  await raisePool(c2).catch(() => {});
}

async function leadJoins(S, P) {
  const how = await joinGuild(S, P, 'mg-join', P.members[0].label);
  S.ok(P, 'mg-join', `the leader joined ${MAGES}`, true, `by ${how === 'dialogue' ? 'real dialogue' : how}`, P.members[0].label);
}

// ---------------------------------------------------------------- the session
async function bootParty(S, P) {
  const boot = P.start === 'seyda' ? BOOT : { ...BOOT, startCell: P.start };
  for (const m of P.members) {
    S.phase[P.id] = 'setup';
    const c = await S.ctx.launchClient(m.label, '', boot);
    S.clients.set(m.label, c);
    await checkRenderer(S, m.label, c);
  }
}

async function playParty(S, P) {
  P.done = {};
  S.phase[P.id] = 'setup';
  for (const step of P.script) {
    const opts = { needs: step.needs ?? [] };
    let fn;
    if (step.beat === 'setup') fn = () => setup(S, P);
    else if (step.beat === 'party') fn = () => formParty(S, P);
    else if (step.kill) fn = () => wildKill(S, P);
    else if (step.relog) fn = () => relogBeat(S, P);
    else if (step.joinsLead) fn = () => leadJoins(S, P);
    else if (step.write) fn = () => writeBeat(S, P, step);
    else if (step.place) fn = () => allInto(S, P, step.beat, step.place);
    else throw new Error(`s996: no handler for the beat ${step.beat}`);
    await beat(S, P, step.beat, fn, opts);
    if (step.beat === 'party') { scanServer(S); S.phase[P.id] = 'play'; }
  }
}

/** The quests' rows as the server reads them (the run's phase tables), else playtest-mq.mjs's. */
function loadRows(S) {
  const dir = realTables();
  let table = null;
  try { if (dir && existsSync(join(dir, 'phase-quests.json'))) table = JSON.parse(readFileSync(join(dir, 'phase-quests.json'), 'utf8')); } catch { table = null; }
  const { rows, notes } = questRows(MQ_QUESTS, table, dir ?? 'none');
  S.rows = rows;
  for (const n of notes) S.soft(null, 'boot', 'tables', n);
}

function writeReport(S) {
  const r = S.report;
  r.finishedAt = new Date().toISOString();
  if (S.dropped) r.soft.push({ party: null, beat: null, kind: 'report', text: `${S.dropped} soft anomaly lines past the first 3000 were not kept` });
  r.verdict = verdict(r);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(r, null, 2) + NL);
  writeFileSync(join(OUT, 'report.html'), reportHtml(r));
  return r.verdict;
}

export default async function run(ctx) {
  if (!CFG.on) { ctx.log('SKIP: the playtest runs only with PLAYTEST_ON=1 (docs/MEASUREMENTS.md)'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const S = newSession(ctx);
  ctx.log(`playtest s996: ${PLAN.map((p) => `${p.id} [${p.members.map((m) => m.label).join(', ')}]: ${p.script.map((s) => s.beat).join(' > ')}`).join('; ')}; ${CFG.sequential ? 'one party after the other' : 'both parties at once'}; rules: ${S.report.rules}`);
  let fatal = null;
  try {
    S.report.gpu = gpuModeVerdict(process.env.SMOKE_GL);
    if (!S.report.gpu.ok) throw new Error(`the playtest runs on the GPU only: ${S.report.gpu.why}`);
    loadRows(S);
    const parties = PLAN.map((p) => ({ ...p, done: {} }));
    if (CFG.sequential) {
      for (const P of parties) {
        await bootParty(S, P);
        await playParty(S, P);
        for (const m of P.members) { scanClient(S, m.label); await S.clients.get(m.label)?.close?.(); S.clients.delete(m.label); }
      }
    } else {
      for (const P of parties) await bootParty(S, P);
      await Promise.all(parties.map((P) => playParty(S, P).catch((e) => S.block(P, 'party', 'party', `the party's play stopped: ${firstLines(e.message)}`))));
    }
  } catch (e) {
    fatal = e;
    S.block(null, S.report.beats.length ? 'session' : 'boot', 'session', firstLines(e.message));
  } finally {
    try { scanServer(S); for (const label of S.clients.keys()) scanClient(S, label); } catch { /* the report still goes out */ }
    const v = writeReport(S);
    ctx.log(`playtest report: ${join(OUT, 'report.html')} (${S.report.checks.length} checks, ${S.report.checks.filter((c) => !c.ok).length} failed; `
      + `${S.report.blocks.length} blocks; ${S.report.anomalies.filter((a) => a.hard).length} hard / ${S.report.anomalies.filter((a) => !a.hard).length} soft anomaly lines; ${S.report.soft.length} soft findings): ${v.pass ? 'PASS' : 'FAIL'}`);
    for (const s of S.report.soft.slice(0, 60)) ctx.log(`  soft ${s.party ?? ''}/${s.beat ?? ''} ${s.kind}: ${cut(s.text, 240)}`);
  }
  if (fatal && !S.report.verdict) throw fatal;
  const v = S.report.verdict;
  if (!v.pass) throw new Error(`the playtest found ${v.reasons.length} problem(s) (report.html has them all):${NL}${v.reasons.slice(0, 30).map((r) => `  - ${cut(r, 300)}`).join(NL)}`);
  ctx.log('PASS: every journal write, reward, faction, kill and relog check held for every member of both parties; nobody blocked or kicked; no hard anomaly; every client on a GPU');
}
