// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-774: THE PLAY SERVER IS CHECKED, NOT ASSUMED. On 2026-11-18 a host `pkill -f "python3
// server.py"` killed both lanes' play/server.py (:8910) mid-sweep; the harness had spawned it once
// and never looked again, so every later boot loaded Chrome's error page and waited out a 420 s
// join timeout with "EVAL NEVER SUCCEEDED" (opentes3-work/diag/boot-joined.md). Pure helpers, so
// server/test/harness-health.test.ts can run them without a browser.

/** null when `url` answers 2xx within `timeoutMs`, else why not (the error, or the HTTP status). */
export async function httpProblem(url, timeoutMs = 3_000, fetchImpl = globalThis.fetch) {
  try {
    const r = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    try { await r.body?.cancel?.(); } catch { /* the body is not needed */ }
    return r.ok ? null : `HTTP ${r.status}`;
  } catch (e) {
    return String((e && (e.cause?.code || e.name === 'TimeoutError' && `no answer in ${timeoutMs} ms` || e.message)) || e);
  }
}

/** The page is Chrome's own error page (the URL never loaded): its href, else null. A page that
 *  is there cannot come back from this by itself, so a wait on it fails at once. */
export function errorPageOf(href) {
  const h = String(href ?? '');
  return /^chrome-error:\/\//i.test(h) || /^about:neterror/i.test(h) ? h : null;
}

/** The harness lane's play/server.py port: OMW_PLAY_PORT, else 8910 (passed on to server.py as PORT). */
export function playPort(env = process.env) {
  const n = Number(env.OMW_PLAY_PORT ?? '');
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : 8910;
}
