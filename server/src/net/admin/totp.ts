// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// RFC 6238 TOTP over node:crypto. Sixty lines beats a dependency here: the standard is
// frozen, the whole algorithm is one HMAC plus a base32 alphabet, and this repo already
// refuses CDN/vendor weight everywhere else in the admin surface.
//
// Second factor for the PASSWORD path, which is the only way to an owner's or a moderator's
// dashboard session (H6, auth/routes.ts: single sign-on gives a viewer's at most, and none
// under [admin] requireTotp). This file is the arithmetic; where the secret is kept, replay
// and recovery codes are totp-store.ts, the sign-in is auth.ts passwordLogin (OT3-638).

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** 160-bit secret, the RFC 4226 recommendation, base32 for the authenticator app. */
export function generateSecret(): string {
  let bits = '';
  for (const b of randomBytes(20)) bits += b.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}

function decode(secret: string): Buffer {
  let bits = '';
  for (const c of secret.toUpperCase()) {
    const idx = B32.indexOf(c);
    if (idx === -1) continue; // spaces, hyphens and '=' padding people paste in: ignore
    bits += idx.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/** One time step (RFC 6238 X), in milliseconds. */
export const TOTP_STEP_MS = 30_000;

/** The six-digit code of time step `counter` (RFC 4226 dynamic truncation over HMAC-SHA-1). */
export function totpCode(secret: string, counter: number): string {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac('sha1', decode(secret)).update(buf).digest();
  const off = mac[mac.length - 1]! & 0x0f;
  return String((mac.readUInt32BE(off) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/**
 * The time step a 6-digit code belongs to, or null when it matches none. One step (30 s) of
 * drift either way is accepted: the standard allowance, because a phone's clock is never
 * exactly ours and people take a moment to type. The caller keeps the step it accepted and
 * refuses that step and every earlier one afterwards (OT3-638, totp-store.ts): a code read
 * over a shoulder or off the wire is otherwise good for up to 90 s.
 */
export function matchTotpStep(secret: string, token: string, nowMs = Date.now()): number | null {
  const cleaned = token.replace(/\D/g, '');
  if (cleaned.length !== 6 || secret === '') return null;
  const now = Math.floor(nowMs / TOTP_STEP_MS);
  const want = Buffer.from(cleaned);
  let hit: number | null = null;
  // No early return: check every step so a wrong code always costs the same three HMACs.
  for (const step of [now - 1, now, now + 1]) {
    const got = Buffer.from(totpCode(secret, step));
    if (got.length === want.length && timingSafeEqual(got, want)) hit = step;
  }
  return hit;
}

/** True when the code is inside the window. No replay protection: see matchTotpStep. */
export function verifyTotp(secret: string, token: string, nowMs = Date.now()): boolean {
  return matchTotpStep(secret, token, nowMs) !== null;
}

/** otpauth:// URI an authenticator app scans as a QR code. */
export function totpUri(secret: string, account: string, issuer = 'OpenTES3'): string {
  return `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}` +
    `?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}
