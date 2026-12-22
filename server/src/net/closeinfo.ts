// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-1063 (finding 032): EVERY CLOSED SOCKET SAYS HOW IT CLOSED. The server logged
// conn.disconnect only for the closes it made itself, so on release 3c seven of ten
// player.leave_world lines had no reason at all: a browser freezing a background tab, the
// edge timing out an idle socket, a wifi hop and a closed tab all looked the same. The close
// line carries the WebSocket close code and reason, who closed (the server with its own code,
// the keepalive, or the far end), whether the tab was hidden, and how long the socket had been
// silent, so those can be told apart from the log alone.

/** RFC 6455 close codes a browser or the edge gives, named for the log. */
const CLOSE_NAMES: Record<number, string> = {
  1000: 'normal',
  1001: 'going_away', // the tab closed or navigated, or the edge restarted
  1002: 'protocol_error',
  1003: 'unsupported_data',
  1005: 'no_status', // a close frame with no code
  1006: 'abnormal', // no close frame: the TCP connection ended under the socket
  1007: 'invalid_payload',
  1008: 'policy_violation',
  1009: 'message_too_big',
  1011: 'server_error',
  1012: 'service_restart',
  1013: 'try_again_later',
  1015: 'tls_handshake',
};

export interface CloseFacts {
  code: number;
  reason: Buffer | string;
  /** The DisconnectCode this server sent before closing, if it closed the session itself. */
  serverCode?: string;
  /** Set when the keepalive terminated the socket: how long it had not ponged. */
  pongSilentMs?: number;
  /** Session state when the socket went (before the teardown). */
  state: string;
  player?: string;
  ip: string;
  hidden: boolean;
  /** PlayerLeaving was received: the page said it was leaving. */
  leaving: boolean;
  now: number;
  openedAt: number;
  lastInAt: number;
}

export type ClosedBy = 'server' | 'keepalive' | 'client';

export function closedBy(f: Pick<CloseFacts, 'serverCode' | 'pongSilentMs'>): ClosedBy {
  if (f.serverCode !== undefined) return 'server';
  if (f.pongSilentMs !== undefined) return 'keepalive';
  return 'client';
}

/** The conn.close log fields. The reason is the peer's own text, so it is cut to the 123 bytes
 *  a close frame can carry and stripped of control characters. */
export function closeFields(f: CloseFacts): Record<string, unknown> {
  const raw = typeof f.reason === 'string' ? f.reason : f.reason.toString('utf8');
  // eslint-disable-next-line no-control-regex
  const reason = raw.slice(0, 123).replace(/[\u0000-\u001f\u007f]/g, ' ');
  const by = closedBy(f);
  return {
    ip: f.ip,
    ...(f.player !== undefined ? { player: f.player } : {}),
    code: f.code,
    codeName: CLOSE_NAMES[f.code] ?? (f.code >= 4000 && f.code <= 4999 ? 'application' : 'other'),
    ...(reason !== '' ? { reason } : {}),
    by,
    ...(f.serverCode !== undefined ? { serverCode: f.serverCode } : {}),
    ...(f.pongSilentMs !== undefined ? { pongSilentMs: f.pongSilentMs } : {}),
    state: f.state,
    hidden: f.hidden,
    ...(f.leaving ? { leaving: true } : {}),
    silentMs: Math.max(0, f.now - f.lastInAt),
    ageMs: Math.max(0, f.now - f.openedAt),
  };
}
