// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// WebSocket layer: subprotocol enforcement, permessage-deflate, protocol-level ping
// keepalive (2 missed pongs -> drop), client IP extraction (net/http.ts clientIp).

import { randomBytes } from 'node:crypto';
import type { Server, IncomingMessage } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { log } from '../log';
import { metrics } from '../metrics';

// "omw-mp.2", not the "omw-mp/2" older docs name: "/" is not an RFC 6455 token character and
// the browser WebSocket constructor throws on it. v2 ships client, peer and server together,
// so the old raw-header spelling is no longer accepted (CL15): it gets the same refusal as
// any other unknown subprotocol.
export const SUBPROTOCOL = 'omw-mp.2';
// Keepalive deadline, unchanged in effect: a socket that has not ponged or said anything for this long is
// dead. (Chromium does not pong for a page that is stuck while data keeps coming, Firefox does: 75 s, measured.) Expressed as a deadline rather than a missed-pong count because the probe interval
// below is now independent of it.
const PONG_DEADLINE_MS = 25_000 * 2;
// Every ping carries a monotonic stamp the client echoes in its pong, so the RTT is the
// server's OWN measurement — the only latency number that cannot be forged by a modified
// client (M4 authority election runs off it). 5 s rather than the old 25 s because a
// degradation gate needs several samples inside its sustain window; the cost is 2 control
// frames (~14 bytes on the wire) per socket per 5 s — under 6 B/s/player, ~0.4 KB/s at 64
// players, which is noise next to a single pose batch.
const DEFAULT_PROBE_MS = 5_000;

interface SocketRtt {
  rttMs?: number;
  lastPongAt: number;
  sentStamp?: number; // the one stamp an echo may carry; anything else is forged or stale
}

// A pong yields an RTT only when it echoes the exact stamp this server last sent, so a
// client cannot shorten its measured latency by echoing a later (forged) stamp.
export function pongRtt(st: SocketRtt, data: Buffer, now: number): number | undefined {
  if (data.length !== 8 || st.sentStamp === undefined) return undefined;
  if (data.readDoubleLE(0) !== st.sentStamp) return undefined;
  st.sentStamp = undefined; // one sample per nonce
  return now - data.readDoubleLE(0);
}
const rttState = new WeakMap<WebSocket, SocketRtt>();
// OT3-1063 (finding 032): the sockets the keepalive gave up on. terminate() closes with 1006,
// the same code a socket cut under both ends gets, so the connection's close line asks here
// which of the two it was.
const pongDropped = new WeakMap<WebSocket, number>();

/** How long the socket had not ponged when the keepalive dropped it, or undefined. */
export function pongTimeoutSilenceMs(ws: WebSocket): number | undefined {
  return pongDropped.get(ws);
}

// Last measured round-trip for a socket, undefined until the first pong.
export function socketRttMs(ws: WebSocket): number | undefined {
  return rttState.get(ws)?.rttMs;
}

/** Finding 2203: `then` is called when everything the far end had said by now has been heard: its answer to a ping comes behind it on the same
 *  line. After `maxMs` in any case, or when the socket closes. (Nine bytes: no sample for pongRtt.) */
export function whenHeard(ws: WebSocket, maxMs: number, then: () => void): void {
  const say = guarded('when_heard', then); // called from the socket's own events too, where a throw would end the process
  if (ws.readyState !== ws.OPEN) { say(); return; }
  const stamp = randomBytes(9);
  const pong = (data: Buffer): void => { if (stamp.equals(data)) end(); };
  const end = (): void => { clearTimeout(timer); ws.off('pong', pong); ws.off('close', end); say(); };
  const timer = guardedTimeout('when_heard', end, maxMs);
  timer.unref();
  ws.on('pong', pong);
  ws.on('close', end);
  ws.ping(stamp);
}

/** Finding 1875: the largest message of the simulator. [limits] maxMsgBytes is a bound on strangers, and the simulator speaks
 *  for every player at once: the packs of 48 players in one frame are more than 256 KB, and the socket was closed on it. */
export const PEER_MAX_MSG_BYTES = 16 * 1024 * 1024;

/** Raise the bound of ONE socket, once it has proved to be the simulator. `ws` takes the bound at the upgrade only, before
 *  anybody has said who they are, and reads these two fields at every message (peerbigreport1875.test.ts holds it to that). */
export function allowLargeMessages(ws: WebSocket, bytes = PEER_MAX_MSG_BYTES): void {
  // An operator's own larger bound stands.
  const s = ws as unknown as { _receiver?: { _maxPayload: number }; _extensions?: Record<string, { _maxPayload: number }> };
  if (s._receiver) s._receiver._maxPayload = Math.max(bytes, s._receiver._maxPayload);
  const deflate = s._extensions?.['permessage-deflate'];
  if (deflate) deflate._maxPayload = Math.max(bytes, deflate._maxPayload);
}

// ONE implementation, in net/http.ts. There used to be three — this one, http.ts's (which read
// the raw socket peer and so made the login rate limit global), and a third in
// data/locker-routes.ts that trusted x-forwarded-for[0] from anybody. Re-exported rather than
// moved so every existing `from '../net/ws'` import keeps working.
import { clientIp, CLIENT_IP_HEADER } from './http';
import { guarded, guardedInterval, guardedTimeout } from '../core/beat';
export { clientIp, CLIENT_IP_HEADER };

export function attachWss(
  httpServer: Server,
  maxMsgBytes: number,
  onSocket: (ws: WebSocket, ip: string) => void,
  probeIntervalMs = DEFAULT_PROBE_MS,
  deadlineMs = PONG_DEADLINE_MS,
  compress = true, // [limits] compressMessages
): WebSocketServer {
  const probeMs =
    Number.isFinite(probeIntervalMs) && probeIntervalMs >= 1_000 ? probeIntervalMs : DEFAULT_PROBE_MS;
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws',
    handleProtocols: (protocols) =>
      protocols.has(SUBPROTOCOL) ? SUBPROTOCOL : false,
    maxPayload: maxMsgBytes,
    perMessageDeflate: compress && {
      threshold: 512,
      serverNoContextTakeover: true,
      clientNoContextTakeover: true,
    },
  });

  const heartbeat = guardedInterval('ws_heartbeat', () => {
    const now = performance.now(); // finding 2117: a clock set a minute ahead dropped every line at once
    for (const ws of wss.clients) {
      const st = rttState.get(ws);
      if (st && now - st.lastPongAt > deadlineMs) {
        pongDropped.set(ws, now - st.lastPongAt);
        log('info', 'ws.pong_timeout_drop', { silentMs: now - st.lastPongAt });
        metrics.pongTimeouts.inc();
        ws.terminate();
        continue;
      }
      // performance.now() (not Date.now) so a wall-clock step cannot fabricate an RTT.
      // Fresh buffer per frame: `ws` may queue the payload past this tick.
      const stamp = Buffer.allocUnsafe(8);
      const sent = performance.now();
      stamp.writeDoubleLE(sent, 0);
      if (st) st.sentStamp = sent;
      ws.ping(stamp);
    }
  }, probeMs);
  heartbeat.unref();

  wss.on('connection', (ws, req) => {
    // handleProtocols only runs when the client offers protocols; a client offering
    // none is accepted by ws with an empty protocol — PROTOCOL.md says reject.
    if (ws.protocol !== SUBPROTOCOL) {
      log('info', 'ws.no_subprotocol_refused', { ip: clientIp(req) });
      metrics.connRefused.inc({ reason: 'no_subprotocol' });
      ws.close(1002, 'subprotocol required');
      return;
    }
    rttState.set(ws, { lastPongAt: performance.now() });
    // Whatever they say is a sign of life: our ping waits behind a message that is being compressed (ws keeps the order of
    // control frames too), so in a full world the pong of somebody who was playing came too late, and they were dropped.
    ws.on('message', () => { const st = rttState.get(ws); if (st) st.lastPongAt = performance.now(); });
    ws.on('pong', (data: Buffer) => {
      const st = rttState.get(ws);
      if (!st) return;
      st.lastPongAt = performance.now();
      // A client that echoes garbage (or nothing) still counts as alive, it just yields no
      // RTT sample — warn+drop, never throw, and never fall back to a client-supplied value.
      const rtt = pongRtt(st, data, performance.now());
      if (rtt !== undefined) st.rttMs = rtt;
    });
    ws.on('close', () => rttState.delete(ws));
    onSocket(ws, clientIp(req));
  });
  wss.on('close', () => clearInterval(heartbeat));
  return wss;
}
