// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278: TRIAGE DIAGNOSTICS, on for the harness and off on a real server.
//
// Some lines exist only so a harness scenario can say where a fault is (the peer's per-swing
// "[mp] avatar hit roll", "[mp] avatar doc stats", "[mp] OnDeath watch"; the server's
// state.avatar_skills). On a public server with a party in combat the hit-roll line alone is one
// distinct info line per avatar swing, which the per-second dedupe cannot fold. Off, they are
// logged at debug (LOG_LEVEL=debug still shows them). On: the harness ([login] allowHarnessAuth,
// set on every server it starts) or OMW_TRIAGE_DIAG=1 for a one-off investigation.
let enabled = process.env.OMW_TRIAGE_DIAG === '1';

export function setTriageDiagnostics(on: boolean): void {
  enabled = on || process.env.OMW_TRIAGE_DIAG === '1';
}

export function triageDiagnostics(): boolean {
  return enabled;
}

/** Peer output lines that are triage-only (see above). */
// OT3-1077: "aggro hit:" is one line per blow on a threat-tracked NPC (mechanics/threat.cpp).
// Finding 1750: "combat way:" is what an enemy's way was planned by (mechanics/aicombat.cpp sayWay).
// Finding 2533: "phase marks in use:" is how many phase keys the engine has bits taken for (actors.lua marksTick).
const PEER_TRIAGE = /\[mp\] (avatar hit roll:|avatar doc stats:|OnDeath watch |aggro hit:|combat way:|phase marks in use:)/;

export function isPeerTriageLine(text: string): boolean {
  return PEER_TRIAGE.test(text);
}

/** The level a triage-only line is logged at. */
export function triageLevel(): 'info' | 'debug' {
  return enabled ? 'info' : 'debug';
}

// OT3-1078: A SAMPLE OF THE PEER'S HIT ROLLS ON A REAL SERVER. With every roll at debug, a live
// report of "my blows do nothing" (125 of 127 avatar blows missed on 2026-12-01) had no number to
// read: whether the avatar rolled at its owner's skill, or at a default body's, was invisible.
// One hit-roll line per HIT_ROLL_SAMPLE_MS rides at info (a party in combat swings a few times a
// second: this keeps a sample, not a flood); the rest stay at debug. The avatar's doc stats line
// is said once per doc change per body (avatar.lua), so it always rides at info: it is the other
// half of the same question (what skills the body was given). OnDeath watch stays triage-only.
export const HIT_ROLL_SAMPLE_MS = 2_000;
let lastHitRollAt = -Infinity;
const HIT_ROLL = /\[mp\] avatar hit roll:/;
const DOC_STATS = /\[mp\] avatar doc stats:/;

/** The level of a triage-only PEER line (isPeerTriageLine): info when diagnostics are on, else a
 *  sampled hit roll and every doc-stats line at info, everything else at debug. */
export function peerTriageLevel(text: string, now = Date.now()): 'info' | 'debug' {
  if (enabled) return 'info';
  if (DOC_STATS.test(text)) return 'info';
  if (HIT_ROLL.test(text) && now - lastHitRollAt >= HIT_ROLL_SAMPLE_MS) {
    lastHitRollAt = now;
    return 'info';
  }
  return 'debug';
}

/** Tests: forget the last sampled hit roll. */
export function resetTriageSampling(): void {
  lastHitRollAt = -Infinity;
}
