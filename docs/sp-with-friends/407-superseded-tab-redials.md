# 407: a tab superseded on a dead link redialled and kicked the newer tab

- **Where:** server `src/core/resume.ts`, `src/net/connection.ts` (handleResume); client `scripts/mp/net.lua` (onClose).
- **What:** tab A sits on a dead link; the player opens tab B, which supersedes A at the server (the SUPERSEDED frame never reaches A). A's liveness timer fires and A redials on its resume token. B's login had revoked that token, so the server answered AUTH_FAILED; the client read that as a spent credential, asked the page for a fresh ticket and logged in again: B was kicked by the tab the player had already replaced (and B, on a live socket, got "this character logged in from somewhere else"). Separately, a verdict (SUPERSEDED, KICKED, BANNED) that reached a tab already in a reconnect cycle set Failed, and the close behind it still took the reconnect branch (`reconnecting` latched): it redialled for ever.
- **Reproduce:** server/test/supersededresume.test.ts; Lua runner "finding 407".
- **Who:** anyone with two tabs (or a laptop and a phone) on one character.
- **Severity:** high (the newer session is kicked; the stale tab's outbox replays into the character).
- **Fix:** `ResumeStore.revokeChar` keeps the revoked tokens until their window ends; a resume on such a token is answered SUPERSEDED (metric `auth{op=resume,result=superseded}`, log `conn.resume_superseded`). `net.onClose` returns at once when the state is already Failed. The kicked tab shows the existing "this character logged in from somewhere else".
- **Proof:** both tests failed first (AUTH_FAILED; 1 redial). Server rebuild + engine rebake. OT3-1805.

**Game proof:** s2147 (not run by the harness yet). Its steps ran on 2026-12-22 in headless Chromium against a real server without a sim peer,
with the engine of e737b7183: the replaced page, on a link that died at the word, stayed out, and the newer page kept its session.
The fault was not put back (it is in the client Lua, not in the page).
