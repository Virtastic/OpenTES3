// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Phase 3.5: the storage locker's HTTP surface.
//
//   POST /locker/attest            record the ownership attestation (before any bytes)
//   POST /locker/authorize-upload  -> presigned PUT for one recognized file, or a refusal
//   POST /locker/uploaded          confirm a file landed (records it in the manifest)
//   GET  /locker/files             list this account's stored files
//   GET  /locker/download?name=    -> presigned GET (owner only)
//   POST /locker/erase             delete-my-data
//
// AUTH is a locker session, NOT the game's WebSocket session: the whole point is to upload
// your data BEFORE you can join a world. The SSO callback mints a locker session and hands
// it to the browser in the login-return fragment; the browser sends it as a Bearer header.
// A cookie would not work — the game page is a different origin than the server, and a
// SameSite=Lax cookie is not sent on a cross-origin fetch. The account is read from the
// token, NEVER from the request body, which a client could forge.

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Locker, LockerFile } from './locker';
import { clientIp, corsOrigin, isSecureRequest, json, readCookie, readJsonBody, setCookie } from '../net/http';
import { log } from '../log';
import { IpRateLimiter } from '../net/ratelimit';

interface LockerSessions {
  resolve(token: string): string | undefined; // token -> accountKey
  resolveFiles?(token: string): string | undefined; // finding 1837: for reading game files, a signed-out one too
}

interface LockerRouteDeps {
  locker: Locker;
  sessions: LockerSessions;
  // The content files the server's own worlds actually run, in load order. The launcher must
  // enforce THIS, not its own idea of what Morrowind needs: the local-folder path treated the
  // expansions as optional, so a base-game player was let all the way into character creation
  // and only refused when they reached the shared world, which is far too late to be useful.
  requiredContent?: () => string[];
  /** Delete-my-data must take the savegames with it; supplied where saveRoutes is mounted. */
  eraseSaves?: (accountKey: string) => Promise<number>;
  /** Origin for links minted during this request; absent keeps the storage's own base. */
  baseFor?: (req: IncomingMessage) => string;
  /** OT3-700 / OT3-1011: the hosted-files grant (hostedFilesGrant below): such an account is
   *  `owned` without an upload, and /locker/needed names the grant's reason. */
  hostedGrant?: (accountKey: string) => Promise<HostedGrant | false>;
}

// Filesystem blob URLs are `<base>/locker/blob/...`; swap the base for the request's.
const rebase = (u: string, b?: string): string => {
  const i = u.indexOf('/locker/blob/');
  return b && i >= 0 ? b + u.slice(i) : u;
};

// The server streams the server's own copy through /mwdata/*. Those reads come from
// the engine's StreamFS worker as plain same-origin Range fetches that cannot carry a Bearer
// header, so sign-in also drops the locker token into this HttpOnly cookie (auth/routes.ts).
export const MWDATA_COOKIE = 'omw_mw';

export function setMwdataCookie(req: IncomingMessage, res: ServerResponse, token: string): void {
  if (token) setCookie(res, MWDATA_COOKIE, token, { maxAgeSec: 24 * 60 * 60, path: '/', secure: isSecureRequest(req) });
}

/** Why an account reads the hosted game without an upload: it redeemed the invite code
 *  ([content] serveToInvited, OT3-700), or the server hands it to every signed-in account
 *  ([content] serveToAll, OT3-1011). */
export type HostedGrant = 'invited' | 'all';

/** OT3-700 / OT3-1011: may this account read the hosted game WITHOUT uploading its ESMs?
 *  - [content] serveToAll on: yes, for every account that exists and is not banned (the open
 *    beta: no invite, no upload).
 *  - [content] serveToInvited on: yes, for an account that redeemed the invite code
 *    (Account.invitedAt).
 *  Both switches are read on every call, so turning one off stops the next request. The account
 *  facts are remembered for 30 s per account: StreamFS reads the library as thousands of Range
 *  requests. A deleted account has no document (and its sessions are revoked), so it never
 *  holds a grant; a banned one neither. Returns the grant's reason, or false. */
export function hostedFilesGrant(
  accounts: { get(name: string): Promise<{ invitedAt?: string; banned?: boolean } | undefined> },
  switches: () => { serveToInvited: boolean; serveToAll: boolean },
) {
  const seen = new Map<string, { exists: boolean; invited: boolean; at: number }>();
  return async (accountKey: string): Promise<HostedGrant | false> => {
    const sw = switches();
    if (!sw.serveToInvited && !sw.serveToAll) return false;
    const now = Date.now();
    let facts = seen.get(accountKey);
    if (!facts || now - facts.at >= 30_000) {
      const doc = await accounts.get(accountKey);
      facts = { exists: doc !== undefined && doc.banned !== true, invited: doc?.invitedAt !== undefined, at: now };
      if (seen.size > 10_000) seen.clear();
      seen.set(accountKey, facts);
    }
    if (!facts.exists) return false;
    if (sw.serveToInvited && facts.invited) return 'invited';
    return sw.serveToAll ? 'all' : false;
  };
}

/** May this request read the hosted game? A live locker session (Bearer or the cookie) whose
 *  account has verified ownership of all three ESMs, or holds the hosted-files grant (OT3-700
 *  invited, OT3-1011 everyone). */
export function esmOwnerGate(locker: Locker, sessions: LockerSessions, grant?: (accountKey: string) => Promise<HostedGrant | false>) {
  return async (req: IncomingMessage): Promise<boolean> => {
    const auth = req.headers.authorization ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : readCookie(req, MWDATA_COOKIE);
    const accountKey = token ? (sessions.resolveFiles?.(token) ?? sessions.resolve(token)) : undefined;
    if (accountKey === undefined) return false;
    return await locker.ownsGame(accountKey) || (grant !== undefined && (await grant(accountKey)) !== false);
  };
}

const BODY_LIMIT = 65536;
// OT3-50: the client attests the handful of core files it is about to upload; 256 leaves
// headroom for any install while keeping the stored attestation small.
const MAX_ATTEST_FILES = 256;

function parseFile(v: unknown): LockerFile | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const o = v as Record<string, unknown>;
  if (typeof o.name !== 'string' || o.name === '' || o.name.length > 256) return undefined;
  if (typeof o.size !== 'number' || !Number.isFinite(o.size) || o.size < 0) return undefined;
  if (typeof o.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(o.sha256)) return undefined;
  // No path traversal into another account's prefix, ever.
  if (o.name.includes('..') || o.name.includes('\0')) return undefined;
  return { name: o.name, size: o.size, sha256: o.sha256 };
}

export function lockerRoutes(deps: LockerRouteDeps) {
  // OT3-586: each /locker/uploaded re-reads and hashes up to 128 MB of the account's own blob,
  // and /locker/authorize-upload mints a fresh 128 MB PUT: per ACCOUNT, an honest upload of the
  // three ESMs needs a handful of each.
  const uploadLimiter = new IpRateLimiter(10, 12);
  return async (req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> => {
    if (!url.pathname.startsWith('/locker/')) return false;
    // The game page is served from a different origin than the server, so the locker is a
    // cross-origin API: allow it, and allow the Authorization header the token rides in.
    corsOrigin(req, res);
    res.setHeader('access-control-allow-headers', 'authorization, content-type');
    res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return true; }
    if (!deps.locker.enabled) {
      json(res, 503, { error: 'locker_disabled' }); // no storage configured
      return true;
    }
    // Bearer token (minted at SSO login), not a cookie: the token is delivered in the
    // login-return fragment and the browser sends it as a header, which is what a
    // cross-origin fetch can actually do (a SameSite=Lax cookie would not be sent here).
    const auth = req.headers.authorization ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const accountKey = deps.sessions.resolve(token);
    if (!accountKey) {
      json(res, 401, { error: 'sign_in_first' });
      return true;
    }

    try {
      if (req.method === 'POST' && url.pathname === '/locker/attest') {
        const body = (await readJsonBody(req, BODY_LIMIT)) as { files?: unknown };
        if (Array.isArray(body.files) && body.files.length > MAX_ATTEST_FILES) { json(res, 400, { error: 'too_many_files' }); return true; }
        const files = Array.isArray(body.files) ? body.files.map(parseFile) : [];
        if (files.some((f) => f === undefined)) { json(res, 400, { error: 'bad_files' }); return true; }
        const att = await deps.locker.attest(accountKey, files as LockerFile[], clientIp(req));
        json(res, 200, { ok: true, statement: att.statement, at: att.at });
        return true;
      }

      if (req.method === 'POST' && (url.pathname === '/locker/uploaded' || url.pathname === '/locker/authorize-upload')
          && !uploadLimiter.allow(accountKey)) {
        json(res, 429, { error: 'slow_down' });
        return true;
      }

      if (req.method === 'POST' && url.pathname === '/locker/authorize-upload') {
        const file = parseFile((await readJsonBody(req, BODY_LIMIT)) as unknown);
        if (!file) { json(res, 400, { error: 'bad_file' }); return true; }
        // Register THIS origin with the bucket before handing back a presigned URL. The
        // browser PUTs straight to the bucket, so an unlisted origin is blocked client-side
        // and the failure never reaches us — the page shows "failed" and the log stays clean.
        //
        // Trust the Origin header only when it matches the host the request arrived on. The
        // page and this API are one origin by design, so a legitimate caller always matches;
        // a forged header therefore cannot make us add somebody else's origin to the policy.
        const claimed = req.headers.origin;
        if (typeof claimed === 'string' && claimed !== '') {
          const self = `${isSecureRequest(req) ? 'https' : 'http'}://${req.headers.host ?? ''}`;
          const storage = deps.locker.storage;
          if (claimed === self && storage && typeof storage.ensureCorsOrigin === 'function') {
            await storage.ensureCorsOrigin(claimed);
          }
        }
        const r = await deps.locker.authorizeUpload(accountKey, file);
        if (!r.ok) { json(res, 200, { ok: false, reason: r.reason, ...(r.detail ? { detail: r.detail } : {}) }); return true; }
        json(res, 200, { ok: true, url: rebase(r.url, deps.baseFor?.(req)), key: r.key });
        return true;
      }

      if (req.method === 'POST' && url.pathname === '/locker/uploaded') {
        const file = parseFile((await readJsonBody(req, BODY_LIMIT)) as unknown);
        if (!file) { json(res, 400, { error: 'bad_file' }); return true; }
        const rec = await deps.locker.recordUploaded(accountKey, file);
        json(res, 200, rec.ok ? { ok: true } : { ok: false, reason: rec.reason, ...(rec.detail ? { detail: rec.detail } : {}) });
        return true;
      }

      if (req.method === 'GET' && url.pathname === '/locker/files') {
        json(res, 200, { files: await deps.locker.filesOf(accountKey) });
        return true;
      }

      // The upload wizard's checklist: which files the server expects, required vs optional.
      if (req.method === 'GET' && url.pathname === '/locker/needed') {
        // The checklist is the three ESMs; `hosted` tells the page to boot the server's data
        // once `owned` (verified, not merely uploaded) is true. `content` is what the world
        // LOADS, and a client whose content does not match is refused at the door.
        // The cookie is re-issued here too, so a page restored from a saved token (F5, a new
        // tab) still gets the cookie the hosted-file reads need.
        setMwdataCookie(req, res, token);
        // OT3-700 / OT3-1011: an account holding the hosted-files grant (invited, with [content]
        // serveToInvited on; or any account, with [content] serveToAll on) is owned without an
        // upload, and `grant` ('invited' | 'all') tells the page to skip the upload wizard and
        // boot the hosted copy. The upload stays available, never required.
        const ownsGame = await deps.locker.ownsGame(accountKey);
        const grant = ownsGame || deps.hostedGrant === undefined ? false : await deps.hostedGrant(accountKey);
        json(res, 200, {
          files: deps.locker.requiredManifest(),
          hosted: true,
          owned: ownsGame || grant !== false,
          ...(grant !== false ? { grant } : {}),
          // What the world runs. A client missing any of these cannot join it, so the
          // launcher refuses to start rather than letting them find out three screens later.
          content: deps.requiredContent?.() ?? [],
          // OT3-643: which copies prove ownership here (English, French, German...) and that the
          // world is the server's own, whatever the language of the player's copy.
          editions: deps.locker.acceptedEditionsText(),
        });
        return true;
      }

      if (req.method === 'GET' && url.pathname === '/locker/download') {
        const name = url.searchParams.get('name') ?? '';
        // The same traversal guard parseFile applies on the way in. It was missing here and
        // was covered only by authorizeDownload's exact-match test against the stored list —
        // fine while a key was an opaque S3 string, not fine now that a filesystem backend
        // turns it into a real path.
        if (name === '' || name.length > 256 || name.includes('..') || name.includes('\0')) {
          json(res, 404, { error: 'not_yours' });
          return true;
        }
        const dl = await deps.locker.authorizeDownload(accountKey, name);
        if (!dl) { json(res, 404, { error: 'not_yours' }); return true; }
        json(res, 200, { url: rebase(dl, deps.baseFor?.(req)) });
        return true;
      }

      if (req.method === 'POST' && url.pathname === '/locker/erase') {
        await deps.locker.erase(accountKey);
        // Savegames are this account's data too. Erasing the library and leaving the saves
        // is not an erasure, and this is the only path that can reach S3-backed bytes.
        const saves = await deps.eraseSaves?.(accountKey);
        json(res, 200, { ok: true, saves: saves ?? 0 });
        return true;
      }

      json(res, 404, { error: 'not_found' });
      return true;
    } catch (err) {
      // OT3-50: an oversize or malformed body is the client's fault, not a 500.
      if (err instanceof Error && err.message === 'too large') { json(res, 413, { error: 'too_large' }); return true; }
      if (err instanceof SyntaxError) { json(res, 400, { error: 'bad_body' }); return true; }
      log('error', 'locker.route_threw', { path: url.pathname, error: String(err) });
      json(res, 500, { error: 'internal' });
      return true;
    }
  };
}

