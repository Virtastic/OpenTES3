// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Shared helpers for the per-character world scenarios (OT3-278: s206 onward). Library, not a
// scenario (leading underscore). Everything here reads the SERVER's side where it can: its
// structured log (one JSON object per line, server/src/log.ts), its /metrics, and the admin API.
import { execSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
export const RETAIL = existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'));
export const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const STEP = 30_000;
export const NL = String.fromCharCode(10);

// ---------------------------------------------------------------- the server's log
/** Every server log entry named `event` (e.g. 'phase.fork'), parsed, oldest first. */
export function srvEvents(ctx, event, n = 400_000) {
  const out = [];
  for (const line of String(ctx.serverLogTail(n)).split(NL)) {
    const at = line.indexOf('{');
    if (at < 0 || !line.includes(`"event":"${event}"`)) continue;
    try { out.push(JSON.parse(line.slice(at))); } catch { /* a torn line */ }
  }
  return out;
}
/** Waits until `pred(srvEvents(...))` is truthy; returns that value. */
export async function waitSrv(ctx, event, pred, timeoutMs, what) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const v = pred(srvEvents(ctx, event));
    if (v) return v;
    if (Date.now() > until) throw new Error(`timeout (${timeoutMs} ms) waiting for server ${event}: ${what}`);
    await ctx.sleep(500);
  }
}

/** OT3-278 diagnostic for a missing capture: did the server load the tables and re-key them into
 *  the world's content list? (Both are boot/hello lines, far above the FAIL's 40-line tail.) */
export function tablesNote(ctx) {
  const pick = (ev) => JSON.stringify(srvEvents(ctx, ev).at(-1) ?? null);
  return ` [tables: phase_refs=${pick('content_table.phase_refs')} phase_rekeyed=${pick('content_table.phase_rekeyed')}]`;
}

/** The sim peer's "[mp]" narration: a hand-started peer's stdout (ctx.peerLogTail) plus a
 *  server-managed peer's lines, which the server logs as simpeer.output (deduplicated: a line
 *  repeated verbatim is logged once). */
export function peerLines(ctx) {
  const own = String(ctx.peerLogTail ? ctx.peerLogTail(200_000) : '').split(NL);
  return own.concat(srvEvents(ctx, 'simpeer.output').map((e) => String(e.text ?? '')));
}

// ---------------------------------------------------------------- /metrics
export const METRICS_TOKEN = 'ot3-278-metrics';
export const METRICS_RULES = `\n[metrics]\nenabled = true\ntoken = "${METRICS_TOKEN}"\n`;
/** Sum of every sample of metric `name` whose label text matches `labelRe` (null = absent). */
export async function metric(ctx, name, labelRe = /.*/) {
  const r = await fetch(`http://127.0.0.1:${ctx.serverPort}/metrics`, { headers: { authorization: `Bearer ${METRICS_TOKEN}` } });
  if (!r.ok) return null;
  let sum = null;
  for (const l of (await r.text()).split(NL)) {
    if (l.startsWith('#')) continue;
    const m = /^([a-zA-Z_:][\w:]*)(\{[^}]*\})?\s+(\S+)/.exec(l);
    if (!m || m[1] !== name || !labelRe.test(m[2] ?? '')) continue;
    sum = (sum ?? 0) + Number(m[3]);
  }
  return sum;
}

// ---------------------------------------------------------------- phase tables
/** A phase-tables dir holding only the files given ({ 'phase-refs.json': {...} }). Lazily, from
 *  a serverEnv FUNCTION, so the full-suite import that only checks `standalone` writes nothing. */
export function tinyTables(files) {
  const dir = mkdtempSync(join(tmpdir(), 'ot3-278-tables-'));
  for (const [f, body] of Object.entries(files)) writeFileSync(join(dir, f), JSON.stringify(body));
  return dir;
}
let fullTables = null;
/** The scanner's real tables from play/mwdata (server/tools/build-phase-tables.sh, ~5 s), once
 *  per harness process; HARNESS_PHASE_TABLES (a dir) wins. Null without retail data. */
export function realTables() {
  if (process.env.HARNESS_PHASE_TABLES && process.env.HARNESS_PHASE_TABLES !== 'auto') return process.env.HARNESS_PHASE_TABLES;
  if (fullTables) return fullTables;
  if (!RETAIL) return null;
  const out = mkdtempSync(join(tmpdir(), 'ot3-278-real-tables-'));
  execSync(`sh ${JSON.stringify(join(ROOT, 'server', 'tools', 'build-phase-tables.sh'))} ${JSON.stringify(join(ROOT, 'play', 'mwdata'))} ${JSON.stringify(out)}`, { stdio: 'inherit' });
  fullTables = out;
  return out;
}

// ---------------------------------------------------------------- Seyda Neen (-2,-9), Morrowind.esm
// Content refs as the scanner keys them (`ref`: phase-refs.json "c:<refnum>:<file index>", for
// tables a scenario writes) and as the wire, the server's log and the facts name them (`key`).
// They differ (OT3-278): the engine's content list starts with builtin.omwscripts, so
// Morrowind.esm is file 0 to the scanner and contentFile 1 everywhere else; the server re-keys
// the tables into the world's list (ContentTable.adoptContentList).
export const SEYDA = '-2,-9';
/** OT3-278 (editions): a content ref by record id + cell instead of a hard-coded key, from the
 *  real tables (phase-refs.json: phase-relevant refs only). `ref` = the scanner's key, `key` =
 *  the wire's (the scanner's file index + `offset`, 1 = builtin.omwscripts before the masters).
 *  Null without tables or when the record has no phase-relevant ref in that cell; throws when it
 *  has several (pass `nth`). */
export function resolveRef(recordId, cellKey, { tables = realTables(), offset = 1, nth } = {}) {
  if (!tables) return null;
  const refs = JSON.parse(readFileSync(join(tables, 'phase-refs.json'), 'utf8'));
  const cell = Object.entries(refs).find(([c]) => c.toLowerCase() === String(cellKey).toLowerCase())?.[1] ?? {};
  const hits = Object.entries(cell).filter(([, row]) => String(row?.id ?? '').toLowerCase() === String(recordId).toLowerCase()).map(([k]) => k).sort();
  if (hits.length > 1 && nth === undefined) throw new Error(`resolveRef ${recordId} in ${cellKey}: ${hits.length} refs (${hits.join(', ')}); pass nth`);
  const ref = hits[nth ?? 0];
  if (!ref) return null;
  const [, num, idx] = /^c:(\d+):(\d+)$/.exec(ref) ?? [];
  return { ref, key: num !== undefined ? `c:${num}:${Number(idx) + offset}` : ref };
}
/** OT3-278 (editions): fail a retail scenario early when the constants below are not this data's. */
export function checkVanillaRefs() {
  for (const r of [VODUNIUS, FARGOTH]) {
    const got = resolveRef(r.id, SEYDA);
    if (got && got.ref !== r.ref) throw new Error(`unsupported data edition: ${r.id} is ${got.ref} in these tables, the scenarios expect ${r.ref}`);
  }
}
export const VODUNIUS = { id: 'vodunius nuccius', ref: 'c:128962:0', key: 'c:128962:1', quest: 'ms_nuccius', stage: 100 };
export const FARGOTH = { id: 'fargoth', ref: 'c:128964:0', key: 'c:128964:1' };
// Peaceful unique townsfolk no quest names (Fight 30-40, not Respawn-flagged): a player's blow
// FORKS (forkrule.lua). In order of preference; none is a guard or behind a counter.
export const PEACEFUL = ['darvame hleran', 'eldafire', 'erene llenim', 'teleri helvi', 'indrele rathryon'];
// Hostile unique (Fight 83, not Respawn, no quest): a SHARED death that stands again after 72 h.
export const SHARED_MARK = 'mudcrab';

// ---------------------------------------------------------------- client probes
export const probeAll = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
export const rowOf = async (c, rec) => (await probeAll(c))[rec] ?? null;
export const deadExpr = (rec) => `((JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}]||{}).dead === true)`;
/** Not on this screen any more: absent from the active actors (disabled / hidden by a fact). */
export const goneExpr = (rec) => `!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}]`;
/** Killed on this screen: a corpse, or already hidden by the viewer's `dead` fact (a fork's end
 *  writes it, and the fact delta can take the body away before a probe tick sees the corpse). */
export const deadOrGoneExpr = (rec) => `((${deadExpr(rec)}) || (${goneExpr(rec)}))`;
/** OT3-278: DISABLED on this screen (not merely absent): out of the active actors and listed as a
 *  disabled content actor of the player's cell (actorProbeOff, test builds). */
export const disabledExpr = (rec) => `(${goneExpr(rec)} && ((JSON.parse(window.omw.state.actorProbeOff||"{}")[${JSON.stringify(rec)}]||{}).enabled === false))`;
export const standingExpr = (rec) => `(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}];return !!r&&r.dead!==true;})()`;
export const killTally = async (c) => {
  const m = String(await c.eval('window.omw.state.killCountOf||""')).match(/^(.*)=(\d+)$/);
  return m ? { rec: m[1].toLowerCase(), n: Number(m[2]) } : null;
};

/** Both clients in Seyda Neen with the peer holding it and the cell's actors puppeted. */
export async function seydaPair(ctx, names = ['pw-a', 'pw-b']) {
  const a = await ctx.launchClient(names[0], '', BOOT);
  const b = await ctx.launchClient(names[1], '', BOOT);
  for (const c of [a, b]) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors (the peer holds Seyda Neen)`);
    await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 120_000, `${c.name}: the cell has a holder`);
  }
  return [a, b];
}

/** The first of `list` both clients see standing, alone of its record in the cell. */
export async function pickShared(ctx, clients, list, timeoutMs = 60_000) {
  const until = Date.now() + timeoutMs;
  let probes = [];
  for (;;) {
    probes = await Promise.all(clients.map(probeAll));
    const hit = list.find((r) => probes.every((p) => p[r] && !p[r].dead && (p[r].n ?? 1) === 1));
    if (hit) return hit;
    if (Date.now() > until) throw new Error(`none of ${JSON.stringify(list)} stands for every client: ${JSON.stringify(probes.map((p) => Object.keys(p)))}`);
    await ctx.sleep(2_000);
  }
}

/** Hits `rec` from `c` (hitn: relay hook) until `doneExpr` holds on `c` or the budget runs out. */
export async function hitUntil(ctx, c, rec, doneExpr, { dmg = 60, every = 1_500, budgetMs = 90_000 } = {}) {
  const until = Date.now() + budgetMs;
  let n = 0;
  while (Date.now() < until) {
    if (await c.eval(doneExpr)) return n;
    await c.cmd(`hitn:${rec}:${dmg}`);
    n++;
    await ctx.sleep(every);
  }
  return (await c.eval(doneExpr)) ? n : -1;
}

/** Relog the way s203 does: the tab closed, the same account back in. */
export async function relog(ctx, c, label, boot = BOOT) {
  c.close();
  await ctx.sleep(3_000);
  const c2 = await ctx.launchClient(label, '', boot);
  await c2.waitFor('window.omw.state.restored === "1"', 120_000, `${label} rejoin restore applied`);
  await c2.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${label} puppets the cell actors again`);
  return c2;
}

// ---------------------------------------------------------------- party (s198's handshake)
export const acctName = (ctx, label) => `${label}-${ctx.runId}`;
/** `lead` invites each of `others` (by their launch label) and they accept. */
export async function partyUp(ctx, lead, others) {
  for (const [x, label] of others) {
    await lead.eval("window.omw.state.socialResult = ''; 'cleared'");
    await lead.cmd(`social:PartyInvite:${acctName(ctx, label)}`);
    await lead.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'PartyInvite'`, STEP, `the invite to ${label} was answered`);
    const res = JSON.parse(await lead.eval('window.omw.state.socialResult'));
    if (!res.ok) throw new Error(`PartyInvite ${label} refused: ${res.detail}`);
    await x.waitFor(`JSON.parse(window.omw.state.partyInvites||'[]').length > 0`, STEP, `${label} got the invite`);
    const from = JSON.parse(await x.eval("window.omw.state.partyInvites||'[]'"))[0].acct;
    await x.cmd(`social:PartyAccept:${from}`);
  }
  const n = others.length + 1;
  for (const x of [lead, ...others.map(([c]) => c)]) {
    await x.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length === ${n}`, STEP, `${x.name} sees a party of ${n}`);
  }
}
/** The party member's account key as PartyState lists it (by display name). */
export async function memberAcct(c, displayName) {
  const p = JSON.parse(await c.eval("window.omw.state.party||'{}'"));
  const m = (p.members || []).find((x) => String(x.name).toLowerCase() === displayName.toLowerCase());
  return m ? m.acct : null;
}

// ---------------------------------------------------------------- staff (admin API, s93's route)
/** First-run owner on this server's own admin API (loopback needs no setup key); the token. */
export async function ownerToken(ctx) {
  const base = `http://127.0.0.1:${ctx.serverPort}/admin/api`;
  const r = await fetch(`${base}/setup/owner`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: `owner-${ctx.runId}@example.com`, password: 'a-long-enough-passphrase' }) });
  if (r.status !== 200) throw new Error(`owner creation on the admin API answered ${r.status}: ${await r.text()}`);
  return (await r.json()).token;
}
/** One console line through POST /admin/api/command (the one door operator commands use). */
export async function staffCommand(ctx, token, line) {
  const r = await fetch(`http://127.0.0.1:${ctx.serverPort}/admin/api/command`, { method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ line }) });
  const body = await r.json().catch(() => ({}));
  return { status: r.status, ...body };
}
/** GET /admin/api/facts?who= -- a character's facts as the dashboard lists them. */
export async function factsOf(ctx, token, who) {
  const r = await fetch(`http://127.0.0.1:${ctx.serverPort}/admin/api/facts?who=${encodeURIComponent(who)}`,
    { headers: { authorization: `Bearer ${token}` } });
  return r.ok ? r.json() : { error: `HTTP ${r.status}` };
}
/** True when `facts` (factsOf's answer) holds a fact of kind `t` on `refKey` in `cellKey`. */
export function hasFact(facts, cellKey, refKey, t) {
  const s = JSON.stringify(facts ?? {});
  // Shape-tolerant: the listing nests cells -> facts; match the triple anywhere in it.
  for (const c of (facts?.cells ?? [])) {
    if (c.cellKey !== cellKey) continue;
    for (const f of (c.facts ?? [])) if (f.refKey === refKey && (!t || f.fact?.t === t)) return true;
  }
  return t ? false : s.includes(refKey);
}

// ---------------------------------------------------------------- [sharing] scriptClasses (OT3-282)
// The switch is OFF in config.default.toml; these scenarios turn it on for their own server and
// hand it the scanner's real script-class table (script-classes.json), without which the switch
// does nothing ("no table in the image = every engine runs every script").
export const SCRIPT_CLASSES_RULES = '\n[sharing]\nscriptClasses = true\n';
export const scriptClassesEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
/** The client logged the class table it applied ("[mp] script classes: N world ..."). */
export async function waitClasses(c, timeoutMs = 60_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const l = c.logMatches(/\[mp\] script classes: \d+ world/);
    if (l.length) return l[l.length - 1];
    if (Date.now() > until) throw new Error(`${c.name} never applied a script-class table: is [sharing] scriptClasses on and script-classes.json in OMW_PHASE_TABLES?`);
    await new Promise((r) => setTimeout(r, 500));
  }
}
