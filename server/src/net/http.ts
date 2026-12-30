// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Plain HTTP endpoints on the same server the WSS attaches to:
// /healthz -> "ok", /status -> public JSON snapshot, /metrics -> token-gated scrape,
// and (Phase B) an optional /auth/* group supplied by src/auth/routes.ts.
//
// The query/cookie/redirect helpers live here because this file owns the raw request:
// routes get a parsed URL and these three primitives, and nothing else.

import { msSince } from '../core/clock';
import { createServer, type IncomingMessage, type ServerResponse, type Server } from 'node:http';
import { clientLogLevel } from '../core/clientquirks';
import { timingSafeEqual } from 'node:crypto';
import { BlockList, isIP } from 'node:net';
import { renderMetrics, metrics } from '../metrics';
import { log } from '../log';
import { guarded } from '../core/beat';

// M8 lobby payload: everything a launcher needs to list a server and offer join-by-URL,
// and NOTHING more. Deliberately absent: IP addresses, account names (the `name` here is
// the in-game display name a player chose to show to every other player anyway), ranks,
// bans, and any per-player identifier beyond the transient session playerId.
interface StatusSnapshot {
  name: string;
  motd: string;
  players: { id: number; name: string; cellKey: string | null; level?: number }[];
  playerCount: number; // humans IN A CELL — the lobby's "who's playing" number
  // F3: humans CONNECTED (authed), whether in a cell yet or still at the menu / in character
  // creation. The gateway reaps an idle world on THIS, not playerCount — otherwise a player
  // creating a character (not in a cell yet) reads as idle and their world is killed under them.
  connectedCount: number;
  // SIM PEERS THIS WORLD IS RUNNING. One engine per OCCUPIED CELL, so this is not a constant
  // per world -- it is the number that actually spends the host's RAM, at roughly 487 MB each.
  peerCount: number;
  maxPlayers: number;
  contentPolicy: 'names' | 'sizes' | 'strict' | 'off';
  enginePolicy: 'warn' | 'refuse' | 'off';
  requiresPassword: boolean; // a launcher can prompt before connecting
  allowsRegistration: boolean; // false when registration is off OR invite-only
  pvp: boolean;
  mode?: 'public'; // OT3-31: one world, always public
  uptime: number; // seconds
  version: string;
  unsaved?: { characters: number; places: number }; // OT3-3767: whose last write failed; a stop would lose what is new of them
}

// enabled=false or an empty token makes /metrics indistinguishable from any other unknown
// path (404, not 401) — a prober must not learn that the endpoint exists here.
interface MetricsOptions {
  enabled: boolean;
  token: string;
}

// Returns true when the route consumed the request. Rejections are caught by the caller.
export type HttpRoute = (req: IncomingMessage, res: ServerResponse, url: URL) => boolean | Promise<boolean>;

function bearerOk(header: string | undefined, token: string): boolean {
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  const got = Buffer.from(header.slice(7));
  const want = Buffer.from(token);
  // Length is compared separately because timingSafeEqual throws on a mismatch; token
  // length is not the secret.
  return got.length === want.length && timingSafeEqual(got, want);
}

// ------------------------------------------------------------------- helpers

// Set by the gateway when it splices a client through to a world (gateway/directory.ts). The
// gateway strips any client-supplied copy before stamping its own.
export const CLIENT_IP_HEADER = 'x-omw-client-ip';
/** OT3-322 (L1): honour the gateway's stamp at all? Only a world process (spawned by the gateway,
 *  gateway/worlds.ts sets OMW_WORLD_ID). Mutable for tests. */
export const clientIpStamp = { honour: process.env.OMW_WORLD_ID !== undefined && process.env.OMW_WORLD_ID !== '' };

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
/** The socket peer is this machine. The one address a gateway-stamped header may come from. */
export const isLoopback = (addr: string): boolean => LOOPBACK.has(addr);

// THE TRUST BOUNDARY FOR EVERY FORWARDED-FOR HEADER. A reverse proxy is the only way a request
// reaches us in production (deploy/openmw-mp.caddy publishes no host ports), and a proxy always
// sits on a private network: loopback on a bare host, a docker bridge in the compose deploy. So
// a forwarding header is trustworthy exactly when the PEER is private. A client on the public
// internet that reaches the origin directly has a public peer address, and every address header
// it sends is ignored.
//
// This is what makes the headers safe to read at all. Trusting a vendor header such as
// cf-connecting-ip from any peer (which is what this used to do) let a client pick its own
// address: evading IP bans and maxConnsPerIp, and attributing its failed logins to a victim's
// address to lock THEM out. v2 is self-deployed with no CDN in front, so no such header is read.
function proxyIsTrusted(peer: string): boolean {
  return isPrivateAddress(peer);
}

/**
 * Is this address on the same machine or the same private network?
 *
 * Used for the trusted-proxy boundary above, and by first-run setup to tell "the person who
 * just started this server" from "whoever found it on the internet". Those are the same
 * question — can this address only exist on the near side of a router — so they share one
 * definition rather than two that could drift apart.
 *
 * Note this must be given a REAL client address, i.e. the output of clientIp(), not the raw
 * socket peer. Behind the bundled Caddy every socket peer is the proxy's own private address,
 * so testing the peer would answer "private" for the entire internet.
 */
export function isPrivateAddress(addr: string): boolean {
  // EXACTLY the ranges proxyIsTrusted has always accepted, and no more. Sharing one
  // predicate between "is this a trusted proxy" and "is this requester on our network" is
  // right — they are the same question — but only as long as sharing does not quietly widen
  // either. An earlier version of this refactor added link-local (169.254/16 and fe80::)
  // because they are private in the ordinary sense; that also made a link-local peer a
  // TRUSTED PROXY, which would have let a directly-connected machine forge its own client
  // address and buy itself a fresh rate-limit budget. Widening a security boundary is a
  // decision, not a tidy-up. If link-local ever needs to be local-for-setup, split the two
  // predicates rather than growing this one.
  if (LOOPBACK.has(addr)) return true;
  const v4 = addr.startsWith('::ffff:') ? addr.slice(7) : addr;
  if (/^(10|127)\./.test(v4)) return true;
  if (/^192\.168\./.test(v4)) return true;
  if (/^172\.(1[6-9]|2[0-9]|3[01])\./.test(v4)) return true;
  return /^f[cd]/i.test(addr); // fc00::/7 unique-local
}

/** Is `addr` (a clientIp() result) in `allow`: exact addresses, or IPv4 CIDRs like
 *  "10.0.0.0/8". Used for [admin] allowFrom (H6). IPv6 entries match exactly only. */
export function addressAllowed(addr: string, allow: readonly string[]): boolean {
  const v4 = addr.startsWith('::ffff:') ? addr.slice(7) : addr;
  const n = (ip: string): number | undefined => {
    const p = ip.split('.').map(Number);
    return p.length === 4 && p.every((x) => Number.isInteger(x) && x >= 0 && x <= 255)
      ? ((p[0]! << 24) | (p[1]! << 16) | (p[2]! << 8) | p[3]!) >>> 0 : undefined;
  };
  return allow.some((entry) => {
    const [net, bits] = entry.trim().split('/');
    if (bits === undefined) return net === addr || net === v4;
    const a = n(v4), b = n(net!), len = Number(bits);
    if (a === undefined || b === undefined || !Number.isInteger(len) || len < 0 || len > 32) return false;
    const mask = len === 0 ? 0 : (~0 << (32 - len)) >>> 0;
    return ((a & mask) >>> 0) === ((b & mask) >>> 0);
  });
}

function header(req: IncomingMessage, name: string): string | undefined {
  const v = req.headers[name];
  const first = Array.isArray(v) ? v[0] : v;
  return typeof first === 'string' && first.length > 0 ? first : undefined;
}

// ------------------------------------------------------- proxy trust (OT3-278)
//
// The default trusts exactly one hop: the directly connected peer, when it is private (the
// proxy in front of us), and takes the LAST X-Forwarded-For entry it added. That is right for
// "one Caddy in front of the gateway" and wrong for CDN -> edge Caddy -> engine Caddy ->
// gateway: the engine Caddy's entry is the EDGE container, so every player became one address
// and loginPerMinPerIp / maxConnsPerIp turned into server-wide limits.
//
// [limits] trustedProxies lists the further hops (CIDRs, IPv4 or IPv6) whose X-Forwarded-For
// entries may be walked through, right to left, until the first address that is NOT a trusted
// proxy: that is the client. [limits] cdnClientIpHeader (e.g. "cf-connecting-ip") is honoured
// only when the walk ends on an address inside [limits] cdnRanges, i.e. the request really
// arrived from the CDN through trusted hops; a client reaching any hop directly cannot use it.
//
// INVARIANT: no address read from a header is ever a loopback address. isLoopback() grants
// system-peer and harness trust, so a forwarded "127.0.0.1" is treated as malformed and the
// walk stops at the hop that sent it. Only a real loopback SOCKET (or the gateway's stamp,
// which is itself a clientIp() result) can be loopback.
export interface ProxyTrust {
  trustedProxies: readonly string[];
  cdnClientIpHeader: string;
  cdnRanges: readonly string[];
}

function blockList(cidrs: readonly string[], what: string): BlockList {
  const bl = new BlockList();
  for (const raw of cidrs) {
    const entry = raw.trim();
    const [net, bits] = entry.split('/');
    const fam = isIP(net ?? '');
    if (!fam) throw new Error(`${what}: "${entry}" is not an IP address or CIDR`);
    const type = fam === 6 ? 'ipv6' : 'ipv4';
    if (bits === undefined) { bl.addAddress(net!, type); continue; }
    const len = Number(bits);
    if (!Number.isInteger(len) || len < 0 || len > (fam === 6 ? 128 : 32)) {
      throw new Error(`${what}: "${entry}" has a bad prefix length`);
    }
    bl.addSubnet(net!, len, type);
  }
  return bl;
}

let trustedHops = new BlockList();
let cdnHeader = '';
let cdnNets = new BlockList();

/** The checks configureProxyTrust applies, without applying anything: throws on a bad entry.
 *  tools/check-config.ts and the boot profile check (src/configcheck.ts) call this, so they
 *  refuse exactly what boot refuses. */
export function validateProxyTrust(t: ProxyTrust): { hops: BlockList; cdn: BlockList; header: string } {
  const hops = blockList(t.trustedProxies, '[limits].trustedProxies');
  const cdn = blockList(t.cdnRanges, '[limits].cdnRanges');
  const header = t.cdnClientIpHeader.trim().toLowerCase();
  if (header && t.cdnRanges.length === 0) {
    throw new Error('[limits].cdnClientIpHeader needs [limits].cdnRanges (the CDN\'s own addresses)');
  }
  return { hops, cdn, header };
}

/** Applied once at boot from [limits] (gateway/main.ts, server.ts). Throws on a bad entry. */
export function configureProxyTrust(t: ProxyTrust): void {
  const { hops, cdn, header } = validateProxyTrust(t);
  trustedHops = hops; cdnHeader = header; cdnNets = cdn;
}

/** "::ffff:1.2.3.4" -> "1.2.3.4"; anything else unchanged. */
function unmap(addr: string): string {
  return /^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(addr) ? addr.slice(7) : addr;
}

function inList(bl: BlockList, addr: string): boolean {
  const a = unmap(addr);
  const fam = isIP(a);
  return fam !== 0 && bl.check(a, fam === 6 ? 'ipv6' : 'ipv4');
}

/** A header-supplied address we accept at all: a syntactically valid IP, never loopback. */
function usableForwarded(addr: string | undefined): string | undefined {
  if (!addr) return undefined;
  const a = unmap(addr.trim());
  if (!isIP(a)) return undefined;
  if (isLoopback(a) || /^127\./.test(a)) return undefined;
  return a;
}

// The address to rate-limit, ban and log by.
//
// This used to return `req.socket.remoteAddress` bare. Behind Caddy that is the PROXY for every
// request, so `loginPerMinPerIp` (5) was one bucket for the entire server: the sixth person to
// click "sign in" in any given minute was refused, and stayed refused. Every caller in
// src/auth/routes.ts keys its limiter on this.
export function clientIp(req: IncomingMessage): string {
  const peer = req.socket.remoteAddress ?? '';
  // LOOPBACK, not merely private. The gateway splices a client through to a world over
  // 127.0.0.1 and stamps this header itself, so loopback is the only place it can legitimately
  // come from. Accepting it from any private address — which is what this briefly did — let a
  // client send its own copy through the reverse proxy and be believed, because the proxy
  // forwards request headers untouched and the proxy IS a private peer.
  // The stamp is the gateway's clientIp(), so it is loopback only when the gateway's own
  // socket peer was.
  // OT3-322 (L1): ...and only in a WORLD process (the gateway spawns it with OMW_WORLD_ID), and
  // only a usable address. A gateway or a standalone server behind a loopback proxy took the
  // stamp unvalidated, so a client's own copy (forwarded untouched) picked its rate-limit and
  // ban key -- "127.0.0.1" included.
  if (LOOPBACK.has(peer) && clientIpStamp.honour) {
    const stamped = usableForwarded(header(req, CLIENT_IP_HEADER));
    if (stamped) return stamped;
  }
  if (!proxyIsTrusted(peer)) return peer;
  // Walk X-Forwarded-For from the RIGHT. A proxy appends the peer it saw, so anything a client
  // put in the header itself stays to the left of the entries our own proxies added. Taking
  // [0] — which data/locker-routes.ts once did — reads the client's forgery by preference.
  // Every value of a repeated header counts, in order.
  const raw = req.headers['x-forwarded-for'];
  const entries = (Array.isArray(raw) ? raw.join(',') : raw ?? '').split(',').map((e) => e.trim()).filter(Boolean);
  let addr = peer;
  let viaTrustedHop = false;
  while (entries.length > 0) {
    const next = usableForwarded(entries.pop());
    if (next === undefined) return addr; // malformed or loopback: stop at the hop that sent it
    addr = next;
    if (!inList(trustedHops, addr)) break; // the first untrusted address is the client
    viaTrustedHop = true;
  }
  // The CDN's client header, only when the walk ended ON the CDN (an address in cdnRanges)
  // after at least the direct proxy. A client that reaches the edge directly ends the walk on
  // its own address, which is not in cdnRanges, so its copy of the header is ignored.
  if (cdnHeader && inList(cdnNets, addr) && (viaTrustedHop || addr !== peer)) {
    const viaCdn = usableForwarded(header(req, cdnHeader));
    if (viaCdn) return viaCdn;
  }
  return addr;
}

// True when the browser reached us over TLS, directly or through a terminating proxy.
// Only used to decide whether a Secure cookie is safe to set: setting Secure on a plain
// http:// dev listener makes the browser DROP the cookie, which breaks the state check.
// OT3-39: the header counts only from a trusted proxy (the same boundary as clientIp); a
// client reaching us directly cannot pick its own scheme.
export function isSecureRequest(req: IncomingMessage): boolean {
  if (proxyIsTrusted(req.socket.remoteAddress ?? '')) {
    const proto = req.headers['x-forwarded-proto'];
    const first = (Array.isArray(proto) ? proto[0] : proto)?.split(',')[0]?.trim();
    if (first) return first === 'https';
  }
  return 'encrypted' in req.socket;
}

export function readCookie(req: IncomingMessage, name: string): string {
  const header = req.headers.cookie;
  if (typeof header !== 'string') return '';
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      return ''; // malformed percent-encoding: treat as absent, never throw on input
    }
  }
  return '';
}

interface CookieOptions {
  maxAgeSec: number; // 0 clears the cookie
  path: string;
  secure: boolean;
}

// httpOnly + SameSite=Lax: the state cookie must survive the provider's top-level GET
// redirect back to us (Lax does; Strict would not) and must be unreadable from script.
export function setCookie(res: ServerResponse, name: string, value: string, opts: CookieOptions): void {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${opts.path}`,
    `Max-Age=${opts.maxAgeSec}`,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (opts.secure) parts.push('Secure');
  const existing = res.getHeader('set-cookie');
  const all = Array.isArray(existing) ? [...existing] : typeof existing === 'string' ? [existing] : [];
  all.push(parts.join('; '));
  res.setHeader('set-cookie', all);
}

export function redirect(res: ServerResponse, location: string): void {
  // 302 + no-store: the ticket-bearing location must never be cached or revalidated.
  res.writeHead(302, { location, 'cache-control': 'no-store', 'content-type': 'text/plain' });
  res.end('redirecting');
}

export function sendText(res: ServerResponse, code: number, text: string): void {
  res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
  res.end(text);
}

/** H6 for the single-world server: /admin and /admin/* from outside `allow` answer 404, as
 *  if there were no dashboard; everything else `route` claims (/, /play) passes. Empty = all. */
export function gateAdmin(route: HttpRoute, allow: () => readonly string[]): HttpRoute {
  return (req, res, url) => {
    const p = url.pathname;
    if ((p === '/admin' || p.startsWith('/admin/')) && allow().length
        && !addressAllowed(clientIp(req), allow())) {
      sendJson(res, 404, { error: 'not found' }); return true;
    }
    return route(req, res, url);
  };
}

/** A JSON response with an exact length and no caching or CORS headers: the route sets those. */
export function json(res: ServerResponse, code: number, body: unknown): void {
  const s = JSON.stringify(body);
  res.writeHead(code, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(s) });
  res.end(s);
}

/** Read a JSON request body of at most `limit` bytes. Throws when it is larger or not JSON;
 *  an empty body reads as {}. Every route states its own cap. */
export async function readJsonBody(req: IncomingMessage, limit: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > limit) throw new Error('too large');
    chunks.push(c as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

// OT3-42: CORS for the authed APIs (locker, front door, /auth/password, the directory). Only
// the origin the request arrived on -- the page and the gateway are one origin in every
// deployment -- or a loopback page (local dev serves play/ on its own port) is allowed; any
// other Origin gets no Access-Control-Allow-Origin at all.
// OT3-586: the loopback exception holds only when the request itself was addressed to a
// loopback host (local dev: page on localhost:A, gateway on localhost:B). On the public site
// the Host is play.opentes3.com, and a page some local program serves on localhost (or an
// attacker's tunnel that resolves there) is just another foreign origin: before, it got its
// Origin echoed on every authenticated API and could read the answers with a stolen bearer.
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
function hostnameOfHostHeader(h: string): string {
  try { return new URL('http://' + h).hostname; } catch { return ''; }
}
const corsDecided = new WeakSet<ServerResponse>();
export function corsOrigin(req: IncomingMessage, res: ServerResponse): void {
  corsDecided.add(res);
  res.setHeader('vary', 'Origin');
  const origin = header(req, 'origin');
  if (!origin) return;
  let host = '';
  try { host = new URL(origin).hostname; } catch { return; }
  const hostHeader = header(req, 'host') ?? '';
  const self = `${isSecureRequest(req) ? 'https' : 'http'}://${hostHeader}`;
  const localDev = LOOPBACK_HOSTS.has(host) && LOOPBACK_HOSTS.has(hostnameOfHostHeader(hostHeader));
  if (origin === self || localDev) {
    res.setHeader('access-control-allow-origin', origin);
  }
}

export function sendJson(res: ServerResponse, code: number, value: unknown): void {
  res.writeHead(code, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    // A route that ran corsOrigin already decided; '*' here would undo a refusal.
    ...(corsDecided.has(res) ? {} : { 'access-control-allow-origin': '*' }),
  });
  res.end(JSON.stringify(value));
}

// ------------------------------------------------------------------- server

// Bounds for /clientlog. Generous enough for a real burst of engine warnings on a bad boot,
// small enough that the endpoint cannot be used as storage or a flood vector.
const MAX_CLIENT_LOG_BYTES = 64 * 1024; // OT3-586: was 256 KiB a request
const MAX_CLIENT_LOG_LINES = 500;
const MAX_CLIENT_LOG_LINE = 2000;
// Per-IP budget: a token bucket refilling at 4 batches/sec with a burst of 40. A client shipping
// on a 5 s timer never notices; something looping does.
// Finding 1029: a page posts every 5 s and never sends a refused batch again, so eight friends in one house
// (1.6 a second) lost whole batches, errors included. The bytes below are the limit that matters.
const CLIENT_LOG_BURST = 40, CLIENT_LOG_POSTS_PER_S = 4;
const clientLogBuckets = new Map<string, { tokens: number; at: number }>();
// OT3-586: what reaches the log, in bytes: 20 requests of 256 KiB a second per address was
// ~256 KB/s per IP into stdout and the log file. Per address 4 KiB/s (burst 64 KiB), and the
// whole endpoint 96 KiB/s (burst 1 MiB); lines past either are counted, not logged.
// Finding 1029: errors and warnings have room of their own, as much again for each address and 64 KiB/s
// for all, and take what the rest left before one is dropped: chatter can never push them out.
const CLIENT_LOG_IP_BPS = 4 * 1024, CLIENT_LOG_IP_BURST = 64 * 1024;
const CLIENT_LOG_ALL_BPS = 96 * 1024, CLIENT_LOG_URGENT_BPS = 64 * 1024, CLIENT_LOG_ALL_BURST = 1024 * 1024;
type Bucket = { tokens: number; at: number };
interface LogRoom { ip: Map<string, Bucket>; all: Bucket; bps: number }
const logRoom = (bps: number): LogRoom => ({ ip: new Map(), all: { tokens: CLIENT_LOG_ALL_BURST, at: Date.now() }, bps });
const urgentRoom = logRoom(CLIENT_LOG_URGENT_BPS), chatterRoom = logRoom(CLIENT_LOG_ALL_BPS);
function takeBytes(b: { tokens: number; at: number }, rate: number, burst: number, n: number, now: number): boolean {
  b.tokens = Math.min(burst, b.tokens + Math.max(0, now - b.at) / 1000 * rate);
  b.at = Math.max(b.at, now);
  if (b.tokens < n) return false;
  b.tokens -= n;
  return true;
}
function takeRoom(room: LogRoom, ip: string, n: number, now: number): boolean {
  let b = room.ip.get(ip);
  if (!b) {
    if (room.ip.size >= 4096) for (const [k, v] of room.ip) if (now - v.at > 60_000) room.ip.delete(k);
    b = { tokens: CLIENT_LOG_IP_BURST, at: now };
    room.ip.set(ip, b);
  }
  // The address first: one sender out of budget must not spend the shared one.
  if (!takeBytes(b, CLIENT_LOG_IP_BPS, CLIENT_LOG_IP_BURST, n, now)) return false;
  if (!takeBytes(room.all, room.bps, CLIENT_LOG_ALL_BURST, n, now)) { b.tokens += n; return false; }
  return true;
}
/** OT3-586: may `n` more bytes from `ip` be logged? Exported for the test. */
export function clientLogBytesAllowed(ip: string, n: number, now = Date.now(), level: 'error' | 'warn' | 'info' | 'debug' = 'info'): boolean {
  return ((level === 'error' || level === 'warn') && takeRoom(urgentRoom, ip, n, now)) || takeRoom(chatterRoom, ip, n, now);
}

// Finding 1029: the WebGPU renderer's own counters were 60 % of the live log's bytes (one line or more every 5 s from
// every page). The first three of a page and one a minute say the same. Never a line that reads as an error or a warning.
const COUNTERS_RE = /^\[gpu\] (perf )?frame \d+( by name)?[ :(]/;
const COUNTERS_FIRST = 3, COUNTERS_EVERY_MS = 60_000, COUNTERS_PAGES = 4096;
const countersSeen = new Map<string, { n: number; at: number }>();
/** Is this one more of the counters this page sent a moment ago? */
export function clientLogRepeats(ip: string, session: string, text: string, now = Date.now()): boolean {
  const m = COUNTERS_RE.exec(text);
  if (!m || ['error', 'warn'].includes(clientLogLevel(text))) return false;
  const key = `${ip}|${session}|${m[1] ?? ''}${m[2] ?? ''}`, seen = countersSeen.get(key);
  if (seen && seen.n >= COUNTERS_FIRST && now - seen.at < COUNTERS_EVERY_MS) return true;
  countersSeen.delete(key); // the page heard last goes last: the oldest is first out
  countersSeen.set(key, { n: (seen?.n ?? 0) + 1, at: now });
  if (countersSeen.size > COUNTERS_PAGES) countersSeen.delete(countersSeen.keys().next().value!);
  return false;
}

function clientLogAllowed(ip: string): boolean {
  const now = Date.now();
  const b = clientLogBuckets.get(ip) ?? { tokens: CLIENT_LOG_BURST, at: now };
  b.tokens = Math.min(CLIENT_LOG_BURST, b.tokens + msSince(b.at, now) / 1000 * CLIENT_LOG_POSTS_PER_S);
  b.at = now;
  if (b.tokens < 1) { clientLogBuckets.set(ip, b); return false; }
  b.tokens -= 1;
  clientLogBuckets.set(ip, b);
  // Bounded: without this the map is a slow memory leak keyed by attacker-controlled IPs.
  if (clientLogBuckets.size > 4096) {
    for (const [k, v] of clientLogBuckets) if (now - v.at > 60_000) clientLogBuckets.delete(k);
  }
  return true;
}

// OT3-642: the page's 5 s telemetry line carries ` tier=<low|mid|high|-> ... heapMb=<n>`; a
// `[mem] warn|critical|oom ...` line is one memory event (play/index.html omwMemory, onAbort).
// Unauthenticated like the rest of /clientlog: labels are a closed set and values are clamped.
const MEM_TIERS = new Set(['low', 'mid', 'high']);
const MEM_EVENT_RE = /^\[mem\] (warn|critical|oom)\b/;
const HEAP_RE = /\btier=(\S+) .*?\bheapMb=(\d+)\b/;
const USED_RE = /\busedMb=(\d+)\b/;
export function observeClientMemory(text: string): string | undefined {
  const ev = MEM_EVENT_RE.exec(text);
  if (ev) { metrics.clientMemoryEvents.inc({ kind: ev[1]! }); return ev[1]; }
  if (!text.startsWith('[telemetry]')) return undefined;
  const m = HEAP_RE.exec(text);
  if (!m) return undefined;
  const mb = Math.min(Number(m[2]), 65536);
  if (!(mb > 0)) return undefined;
  const tier = MEM_TIERS.has(m[1]!) ? m[1]! : 'unknown';
  metrics.clientHeap.observe({ tier }, mb);
  // OT3-1547: ` usedMb=<n>` (the allocator's break), absent from older engines.
  const used = USED_RE.exec(text);
  // Finding 424: past the 16 GiB ceiling it is a count that went below zero, read unsigned by an older page.
  if (used) { const u = Number(used[1]); if (u > 0 && u <= 16384) metrics.clientHeapUsed.observe({ tier }, u); }
  return 'heap';
}

// Finding 1211: `[boot] last run end=<how> doing=<what> hidden=<0|1> ...`, one line per finished run, at the page's next
// start. A closed set of labels like the rest: the endpoint is unauthenticated.
const LAST_RUN_RE = /^\[boot\] last run end=(\S+) doing=(\S+) hidden=([01])\b/;
const RUN_ENDS = new Set(['killed', 'discarded', 'player', 'page', 'exit', 'gpu']);
const RUN_DOING = new Set(['start', 'loading', 'menu', 'crossing', 'world', 'stopped']);
export function observeClientLastRun(text: string): string | undefined {
  const m = LAST_RUN_RE.exec(text);
  if (!m) return undefined;
  const end = RUN_ENDS.has(m[1]!) ? m[1]! : 'unknown';
  metrics.clientLastRuns.inc({ end, doing: RUN_DOING.has(m[2]!) ? m[2]! : 'unknown', hidden: m[3]! });
  return end;
}

// Finding 1393: a start that stood still (`[boot] stuck stage=<where> act=<again|button> ...`) and an engine worker the page
// had to replace (`[boot] worker replaced ...`), said by the page's watch on its own start. Closed labels like the rest.
const BOOT_STUCK_RE = /^\[boot\] (?:stuck stage=(\S+) act=(\S+)|worker replaced why=(\S+))/;
const BOOT_STAGES = new Set(['workers', 'files', 'compile', 'download']);
const BOOT_ACTS = new Set(['again', 'button']);
export function observeClientBootStuck(text: string): string | undefined {
  const m = BOOT_STUCK_RE.exec(text);
  if (!m) return undefined;
  const stage = m[3] !== undefined ? 'workers' : BOOT_STAGES.has(m[1]!) ? m[1]! : 'unknown';
  metrics.clientBootStuck.inc({ stage, act: m[3] !== undefined ? 'replaced' : BOOT_ACTS.has(m[2]!) ? m[2]! : 'unknown' });
  return stage;
}

// Finding 1397, 1775: `[renderer] boot|step|back to=<webgpu|webgl2|lighter|panel> why=<reason> fam=<browser family>`: what each page
// started on, every step down from WebGPU, and why. The reasons are the page's own (play/index.html RENDERER,
// RENDERER_BOOT); `failed-this-tab:<why>` and `failed-this-browser:<why>` keep the fault that put the player there.
const RENDERER_RE = /^\[renderer\] (boot|step|back) to=([a-z0-9]+) why=(\S+)/;
const RENDERER_TO = new Set(['webgpu', 'webgl2', 'lighter', 'panel']);
const RENDERER_WHY = new Set(['url', 'setting', 'policy', 'default', 'no-webgl2', 'disabled-by-server', 'engine-without-webgpu', 'wgsl-miss',
  'no-navigator-gpu', 'no-probe', 'no-adapter', 'no-device', 'request-adapter-threw', 'request-adapter-failed', 'request-adapter-timeout',
  'request-device-timeout', 'missing-feature', 'missing-wgsl', 'software-adapter', 'device-lost', 'rt-oom-lost', 'rt-oom', 'gpu-oom',
  'gpu-errors', 'gpu-errors-pipeline', 'gpu-stuck', 'start-failed', 'start-refused', 'boot-killed', 'lost-again', 'context-lost']);
export function observeClientRenderer(text: string): string | undefined {
  const m = RENDERER_RE.exec(text);
  if (!m) return undefined;
  const [, mark = '', fault] = /^(failed-this-(?:tab|browser):)?([^:]*)/.exec(m[3]!)!;
  const to = RENDERER_TO.has(m[2]!) ? m[2]! : 'other', why = RENDERER_WHY.has(fault!) ? mark + fault : 'other';
  metrics.clientRenderer.inc({ what: m[1]!, to, why });
  return `${m[1]} ${to} ${why}`;
}

// Finding 1212: THE BROWSER'S OWN CRASH REPORTS. Chrome and Edge post why a page died to the address its
// Reporting-Endpoints header names (deploy/Caddyfile): body.reason 'oom' or 'unresponsive', none for any other crash.
// One line each, without the page's address (its query may carry what the page was opened with) and with only the
// browser's name and version. Other kinds of report (deprecations, interventions) are dropped.
const CRASH_REASONS = new Set(['oom', 'unresponsive']);
function crashReportLines(reports: unknown[]): string[] {
  const out: string[] = [];
  for (const r of reports.slice(0, MAX_CLIENT_LOG_LINES)) {
    const rep = r as { type?: unknown; age?: unknown; user_agent?: unknown; body?: { reason?: unknown; visibility_state?: unknown } } | null;
    if (rep?.type !== 'crash') continue;
    const said = String(rep.body?.reason ?? '');
    const reason = CRASH_REASONS.has(said) ? said : 'crash', hidden = rep.body?.visibility_state === 'hidden' ? '1' : '0';
    const ua = String(rep.user_agent ?? ''), browser = (/\b(?:Edg|OPR)\/\d{1,4}/.exec(ua) ?? /\bChrome\/\d{1,4}/.exec(ua))?.[0] ?? '-';
    metrics.clientCrashReports.inc({ reason, hidden });
    out.push(`[crash] reason=${reason} hidden=${hidden} ago=${typeof rep.age === 'number' ? Math.round(rep.age / 1000) : '-'}s browser=${browser}`);
  }
  return out;
}

// OT3-1074: the page's telemetry line carries ` draws=<n>` (draw calls per frame, both renderers)
// and ` gpuMs=<ms>` where the browser has the timer query ('-' otherwise; WebGPU since OT3-1893); filed by
// renderer (` renderer=webgpu` on a WebGPU boot, WebGL2 otherwise) and tier. Clamped like the rest.
const DRAWS_RE = /\bdraws=(\d+)\b/;
const GPU_MS_RE = /\bgpuMs=(\d+(?:\.\d+)?)\b/;
const TIER_RE = /\btier=(\S+)/;
export function observeClientDraws(text: string): boolean {
  if (!text.startsWith('[telemetry]')) return false;
  const d = DRAWS_RE.exec(text);
  if (!d) return false;
  const t = TIER_RE.exec(text)?.[1] ?? '';
  const tier = MEM_TIERS.has(t) ? t : 'unknown';
  const renderer = /\brenderer=webgpu\b/.test(text) ? 'webgpu' : 'webgl2';
  metrics.clientDraws.observe({ renderer, tier }, Math.min(Number(d[1]), 100_000));
  const g = GPU_MS_RE.exec(text);
  if (g) metrics.clientGpuMs.observe({ renderer, tier }, Math.min(Number(g[1]), 10_000));
  return true;
}

// OT3-1340 (U6): the telemetry line carries ` uw=<0..1>` (the window's share of frames under water);
// filed by tier, clamped to 0..1.
const UW_RE = /\buw=(\d(?:\.\d+)?)\b/;
export function observeClientUnderwater(text: string): boolean {
  if (!text.startsWith('[telemetry]')) return false;
  const m = UW_RE.exec(text);
  if (!m) return false;
  const t = TIER_RE.exec(text)?.[1] ?? '';
  const tier = MEM_TIERS.has(t) ? t : 'unknown';
  metrics.clientUnderwater.observe({ tier }, Math.min(Number(m[1]), 1));
  return true;
}

// Finding 1769: what the game stood still for. ` stops=<n>/<ms>:<moment><s>,<ms>,<reads>,<0|1>,<net|dev>,<file>;...` in the telemetry line, or
// in `[sfs] last` when the page is left (300 ms and more, the three longest of a window), and
// `[sfs] waits part=<part> n=.. s=.. archive=<n>/<s> ...`, the sums of a part of the page's life (play/streamfs.js stops,
// waits). The lines keep the file; the metrics only its kind, a closed set, with clamped values.
const STOPS_RE = /^\[(?:telemetry|sfs)\] .*?\bstops=\d+\/\d+:(\S+)/;
const STOP_RE = /^(start|cell|place)\d+,(\d+),\d+,([01]),(net|dev),([a-z0-9_.\/()-]{1,64})$/;
const STOP_FILES = new Set(['textures', 'meshes', 'sound', 'music', 'icons', 'bookart', 'video', 'splash']);
const WAITS_RE = /^\[sfs\] waits part=(start|screen|play) /;
const WAIT_KIND_RE = / (archive|content|sound|video|other)=\d+\/(\d+(?:\.\d+)?)\b/g;
export function observeClientFileWaits(text: string): number {
  let seen = 0;
  for (const one of STOPS_RE.exec(text)?.[1]!.split(';').slice(0, 3) ?? []) {
    const m = STOP_RE.exec(one);
    if (!m) continue;
    const folder = m[5]!.split('/')[0]!;
    const file = m[5] === 'own' ? 'own' : STOP_FILES.has(folder) ? folder : /\.es[mp]$/.test(m[5]!) ? 'content' : 'other';
    metrics.clientFileStops.observe({ when: m[1]!, file, asked: m[3]!, from: m[4]! }, Math.min(Number(m[2]), 600_000) / 1000);
    seen++;
  }
  const part = WAITS_RE.exec(text)?.[1];
  if (part) for (const m of [...text.matchAll(WAIT_KIND_RE)].slice(0, 5)) {
    metrics.clientFileWaits.inc({ part, kind: m[1]! }, Math.min(Number(m[2]), 3600));
    seen++;
  }
  return seen;
}

// OT3-1499 IG4: the page's telemetry line carries ` gpu=<igpu|dgpu|apple|sw|->` (the adapter class
// that capped the tier, play/index.html omwGpuClass); its frameMs= is filed by class and tier, so live
// data says how many players are on integrated GPUs and how they run. An older page files nothing.
const GPU_CLASSES = new Set(['igpu', 'dgpu', 'apple', 'sw']);
const GPU_CLASS_RE = /\bgpu=(\S+)/;
const FRAME_MS_RE = /\bframeMs=(\d+(?:\.\d+)?)\b/;
export function observeClientGpuClass(text: string): boolean {
  if (!text.startsWith('[telemetry]')) return false;
  const g = GPU_CLASS_RE.exec(text);
  const f = FRAME_MS_RE.exec(text);
  if (!g || !f) return false;
  const gpu = GPU_CLASSES.has(g[1]!) ? g[1]! : 'unknown';
  const t = TIER_RE.exec(text)?.[1] ?? '';
  const tier = MEM_TIERS.has(t) ? t : 'unknown';
  metrics.clientFrameMsByGpu.observe({ gpu, tier }, Math.min(Number(f[1]), 60_000));
  return true;
}

// OT3-1793: the WebGPU telemetry line carries window sums ` missModules=<n> missTextures=<n>
// missUniforms=<n> skippedDraws=<n> keptDraws=<n> pendingPipelines=<n> asyncFail=<n> texSkipped=<n>`
// (play/index.html omwWgpuHealthTelemetry). The text itself is logged as client.log like every line;
// here each window is counted once (kind="all") and once per kind that is above zero, by renderer.
const HEALTH_RE = /\bmissModules=(\d+) missTextures=(\d+) missUniforms=(\d+) skippedDraws=(\d+)\b/;
const HEALTH_EXTRA = [['texSkipped', /\btexSkipped=(\d+)\b/], ['asyncFail', /\basyncFail=(\d+)\b/]] as const;
export function observeClientRenderHealth(text: string): string[] | undefined {
  if (!text.startsWith('[telemetry]')) return undefined;
  const m = HEALTH_RE.exec(text);
  if (!m) return undefined;
  const renderer = /\brenderer=webgpu\b/.test(text) ? 'webgpu' : 'webgl2';
  const kinds = ['all'];
  if (Number(m[2]) > 0) kinds.push('missTextures');
  if (Number(m[1]) > 0) kinds.push('missModules');
  if (Number(m[4]) > 0) kinds.push('skippedDraws');
  for (const [k, re] of HEALTH_EXTRA) { const x = re.exec(text); if (x && Number(x[1]) > 0) kinds.push(k); }
  for (const kind of kinds) metrics.clientRenderHealthWindows.inc({ renderer, kind });
  return kinds;
}

// OT3-1108: the page's telemetry line carries ` actorDraws=<n> actorShadowDraws=<n>` (the render
// leaves the actors' subgraphs added per frame to the main view and to the shadow maps,
// mwrender/objects.cpp), filed by pass and tier: the count that decides OT3-1114.
const ACTOR_DRAWS_RE = /\bactorDraws=(\d+) actorShadowDraws=(\d+)\b/;
export function observeClientActorDraws(text: string): boolean {
  if (!text.startsWith('[telemetry]')) return false;
  const m = ACTOR_DRAWS_RE.exec(text);
  if (!m) return false;
  const t = TIER_RE.exec(text)?.[1] ?? '';
  const tier = MEM_TIERS.has(t) ? t : 'unknown';
  metrics.clientActorDraws.observe({ pass: 'main', tier }, Math.min(Number(m[1]), 100_000));
  metrics.clientActorDraws.observe({ pass: 'shadow', tier }, Math.min(Number(m[2]), 100_000));
  return true;
}

// OT3-278: the page's telemetry line carries ` puppetDrift p50=.. p95=.. max=.. n=.. delayMs=..
// late=.. resets=..` (drift.lua, one 10 s window); filed into histograms. Values are clamped:
// the endpoint is unauthenticated, so one client may skew the histograms but never break them.
const DRIFT_RE = /\bpuppetDrift p50=(\d+) p95=(\d+) max=(\d+) n=(\d+) delayMs=(\d+) late=(\d+) resets=(\d+)/;
export function observePuppetDrift(text: string): boolean {
  if (!text.startsWith('[telemetry]')) return false;
  const m = DRIFT_RE.exec(text);
  if (!m) return false;
  const [p50, p95, max, n, delayMs, late, resets] = m.slice(1).map((v) => Math.min(Number(v), 1e6)) as number[];
  if (!n) return false;
  metrics.puppetDrift.observe({ q: 'p50' }, p50!);
  metrics.puppetDrift.observe({ q: 'p95' }, p95!);
  metrics.puppetDrift.observe({ q: 'max' }, max!);
  metrics.puppetDelay.observe({}, Math.min(delayMs!, 10_000) / 1000);
  metrics.puppetLate.inc({}, Math.min(late!, 1000));
  metrics.puppetResets.inc({}, Math.min(resets!, 1000));
  return true;
}

// The page's error reporter. Exported because it must answer on BOTH programs: a world's
// port (where it began) and the gateway directory -- on the deployed site every /clientlog
// the page sends arrives at the gateway, and while only the world knew the path the gateway
// answered 404 and every client-side failure report was lost. Returns true when claimed.
export function clientLogRoute(req: IncomingMessage, res: ServerResponse, path: string): boolean {
  if (req.method === 'POST' && path === '/clientlog') {
    res.setHeader('access-control-allow-origin', '*');
    // clientIp, not the raw socket: behind the reverse proxy every request has the PROXY's
    // address, so a raw-socket bucket would be one shared budget for the whole internet --
    // the same bug that once made loginPerMinPerIp refuse the sixth person to sign in.
    const ip = clientIp(req);
    if (!clientLogAllowed(ip)) {
      // 429 rather than a silent drop: a client shipping too fast should back off, and a
      // silent success would have it keep going forever.
      sendText(res, 429, 'slow down');
      return true;
    }
    let body = '';
    let tooBig = false;
    req.on('data', (chunk: Buffer) => {
      if (tooBig) return;
      body += chunk.toString('utf8');
      if (body.length > MAX_CLIENT_LOG_BYTES) { tooBig = true; body = ''; }
    });
    req.on('end', guarded('client_log', () => { // finding 568: anybody can post here
      if (tooBig) { sendText(res, 413, 'too large'); return; }
      let lines: unknown;
      let session = '';
      try {
        const parsed = JSON.parse(body) as { lines?: unknown; session?: unknown };
        const reports = String(req.headers['content-type'] ?? '').startsWith('application/reports+json'); // finding 1212
        lines = !reports ? parsed.lines : Array.isArray(parsed) ? crashReportLines(parsed) : undefined;
        session = typeof parsed.session === 'string' ? parsed.session.slice(0, 64) : '';
      } catch { sendText(res, 400, 'bad json'); return; }
      if (!Array.isArray(lines)) { sendText(res, 400, 'lines must be an array'); return; }
      for (const raw of lines.slice(0, MAX_CLIENT_LOG_LINES)) {
        if (typeof raw !== 'string') continue;
        const text = raw.slice(0, MAX_CLIENT_LOG_LINE);
        // Level is INFERRED here rather than taken from the client: a caller could otherwise
        // mark everything 'error' and drown the operator's real alerts. OT3-1091: the game data's
        // own known quirks, said by every client on every boot, at debug (core/clientquirks.ts).
        const level = clientLogLevel(text);
        if (level === 'error') metrics.clientErrors.inc();
        observePuppetDrift(text); // OT3-278
        observeClientMemory(text); // OT3-642
        observeClientLastRun(text); // finding 1211
        observeClientBootStuck(text); // finding 1393
        observeClientRenderer(text); // finding 1397
        observeClientDraws(text); // OT3-1074
        observeClientActorDraws(text); // OT3-1108
        observeClientGpuClass(text); // OT3-1499 IG4
        observeClientUnderwater(text); // OT3-1340
        observeClientFileWaits(text); // finding 1769
        observeClientRenderHealth(text); // OT3-1793
        if (clientLogRepeats(ip, session, text)) { metrics.clientLogThinned.inc(); continue; } // finding 1029
        if (!clientLogBytesAllowed(ip, text.length + session.length + 64, undefined, level)) { metrics.clientLogDropped.inc(); continue; } // OT3-586
        log(level, 'client.log', { ip, session, text });
      }
      res.writeHead(204);
      res.end();
    }));
    return true;
  }
  return false;
}

/** How long a client may spend uploading one request: see the note in createHttpServer. */
export const UPLOAD_REQUEST_TIMEOUT_MS = 6 * 60 * 60 * 1000;

export function createHttpServer(
  status: () => StatusSnapshot,
  metricsOpts: MetricsOptions,
  extraRoutes?: HttpRoute,
  /** Reasons this server cannot host a world yet; empty means healthy. See /healthz. */
  notReady?: () => string[],
): Server {
  const metricsOn = metricsOpts.enabled && metricsOpts.token !== '';
  const server = createServer((req, res) => {
    // A base is required to parse a request-target; the host is never used.
    let url: URL;
    try {
      url = new URL(req.url ?? '/', 'http://server.invalid');
    } catch {
      sendText(res, 400, 'bad request');
      return;
    }
    const path = url.pathname;
    if (req.method === 'GET' && path === '/healthz') {
      // A server in setup mode is RUNNING but cannot host a world, so it must not answer
      // "ok" — a container that reports itself healthy while turning every player away is
      // exactly the silent failure the old boot-time refusal existed to prevent. 503 keeps
      // the process alive (so the operator can fix it in the dashboard) while still failing
      // the Docker healthcheck and any monitor watching this endpoint.
      const blockers = notReady?.() ?? [];
      if (blockers.length > 0) {
        // The reasons name filesystem paths and configuration keys, and this endpoint is
        // reachable from the internet on the shipped self-host topology. A container
        // healthcheck only reads the status code, and the dashboard reads the detail through
        // its own authenticated route — so anonymous callers get the status and nothing else.
        sendText(res, 503, 'not ready\n');
        return;
      }
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('ok');
      return;
    }
    if (req.method === 'GET' && path === '/status') {
      // Public by design (launchers poll it cross-origin); read-only and cheap.
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify(status()));
      return;
    }
    // CLIENT LOGS, INTO THE SAME STREAM AS EVERYTHING ELSE.
    //
    // Every client-side fault this project has chased was invisible from the server: a Lua
    // handler that threw and silently disabled a subsystem, a double loading overlay, an
    // OpenAL enum error, a WebGL warning. They were only ever found by someone watching their
    // own console, which does not scale past one person and leaves nothing to read afterwards.
    // Server events already land in journald as structured JSON; this puts client events beside
    // them so one query covers both halves of the conversation.
    //
    // Deliberately unauthenticated, because the most valuable reports come from a client that
    // FAILED TO JOIN and therefore has no session to authenticate with. That makes it an open
    // POST endpoint on the public internet, so it is bounded on every axis that matters:
    // body size, line count, line length, and a per-IP rate limit. Nothing here is trusted --
    // it is recorded as `client.log` with the reporting IP, never interpreted.
    if (clientLogRoute(req, res, path)) return;
    if (req.method === 'OPTIONS' && path === '/clientlog') {
      res.writeHead(204, {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'content-type',
      });
      res.end();
      return;
    }
    if (req.method === 'GET' && path === '/metrics' && metricsOn) {
      if (!bearerOk(req.headers.authorization, metricsOpts.token)) {
        res.writeHead(401, { 'content-type': 'text/plain', 'www-authenticate': 'Bearer' });
        res.end('unauthorized');
        return;
      }
      // No CORS header: this is a scraper endpoint, never a browser one.
      res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' });
      res.end(renderMetrics());
      return;
    }
    if (extraRoutes) {
      let handled: boolean | Promise<boolean>;
      try {
        handled = extraRoutes(req, res, url);
      } catch (err) {
        log('error', 'http.route_threw', { path, error: String(err) });
        if (!res.headersSent) sendText(res, 500, 'internal error');
        return;
      }
      if (handled === true) return;
      if (handled !== false) {
        void handled.then(
          (done) => {
            if (done) return;
            if (!res.headersSent) sendText(res, 404, 'not found');
          },
          (err) => {
            // Never swallow: an auth route failing silently would look like a hung login.
            log('error', 'http.route_rejected', { path, error: String(err) });
            if (!res.headersSent) sendText(res, 500, 'internal error');
            else res.end();
          },
        );
        return;
      }
    }
    // /ws upgrades never reach here; everything else is not ours.
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  });

  // NODE CAPS A REQUEST AT FIVE MINUTES BY DEFAULT, AND THIS SERVER RECEIVES MODS.
  //
  // requestTimeout is measured from the first byte to the last byte of the request, so it is a
  // cap on how long a client may spend UPLOADING. Five minutes is generous for an API call and
  // far too little for the files this dashboard exists to accept: Tamriel Data ships at 2.7GB,
  // and 2.7GB over a 20 Mbit/s home uplink is nearer twenty minutes. The upload would be cut
  // off at exactly five, every time, and reach the operator as "the connection dropped" — a
  // failure that looks like their network and is actually this line.
  //
  // headersTimeout is deliberately LEFT at its default. That is the one that stops a client
  // dribbling headers forever, and it costs a real upload nothing: the headers of an 8GB POST
  // are the same few hundred bytes as any other. So the slow-client guard stays where it can
  // do its job, and the cap that only ever punished big legitimate bodies goes.
  //
  // The body is still bounded by MAX_UPLOAD_BYTES, which is the limit that actually matters
  // here: a hostile client cannot send more than the cap however long it takes.
  server.requestTimeout = UPLOAD_REQUEST_TIMEOUT_MS;
  return server;
}
