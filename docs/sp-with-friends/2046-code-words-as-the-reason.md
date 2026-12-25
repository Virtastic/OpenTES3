# 2046: "no_account", "bad json", "internal error" as the reason

- **Where:** `play/launcher.html`: the username, a new character, Delete, Delete my account, Play.
- **What:** what the server answers a program was shown to the player as it is. Play added "The multiplayer server may be
  unreachable" to an answer of that same server. A server closed for work was titled "The server is busy", with "the server is in
  maintenance" below it, and nothing about when to come back.
- **Who:** players who meet a fault or the maintenance switch. **Severity:** low.
- **Fix (OT3-3092):** a whole sentence of the server is shown ("That username is taken."), a code word is not: the page says what
  did not work and to try again. Maintenance is titled "Down for maintenance", with the staff's own words if they wrote any
  (shown as text, no longer read as markup).
- **Proof:** `wayin1711.test.ts` (four places times five answers; Play with seven); seen in Chromium.
- **Ships with:** the page (engine image). The live build 8093645c has the fault.
