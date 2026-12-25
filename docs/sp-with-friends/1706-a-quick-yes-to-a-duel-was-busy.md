# 1706: a quick yes to a duel was refused, because the challenger was "busy"

- **Where:** `server/src/core/pvp-consent.ts` (`duel`).
- **What:** A presses Duel on B's row in the Social panel. B is told, and presses Duel on A's row to accept. B is answered
  "A is busy right now", and there is no duel. It worked only once A had closed the panel, and within A's 30 seconds.
- **How to reproduce:** challenge somebody and leave the panel open while they answer.
- **Who:** everybody who duels. The button is in the panel, and pressing it does not close the panel.
- **Severity:** medium: the ordinary way to accept a duel fails.
- **Root cause:** "busy" (a window open) keeps challenges away from a player who is in a menu. The answer to that player's own
  challenge was held to the same rule. Accepting a trade never was.
- **Fix (OT3-2795):** a live challenge from them is answered whatever they have open. The shield itself is untouched: while
  their panel is open they cannot be struck.
- **Proof:** `pvp-consent.test.ts` ("finding 1706", failing before). Not played.
- **Ships with:** the server image. The live build 8093645c has the fault.
