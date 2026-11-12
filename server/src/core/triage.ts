// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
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
const PEER_TRIAGE = /\[mp\] (avatar hit roll:|avatar doc stats:|OnDeath watch )/;

export function isPeerTriageLine(text: string): boolean {
  return PEER_TRIAGE.test(text);
}

/** The level a triage-only line is logged at. */
export function triageLevel(): 'info' | 'debug' {
  return enabled ? 'info' : 'debug';
}
