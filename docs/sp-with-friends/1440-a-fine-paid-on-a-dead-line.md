# 1440: a fine paid on a line that died: the gold and the stolen goods gone, and still wanted

- **Where:** `server/src/core/quests.ts` (`crime`), new `lawtalk.ts`, `net/connection.ts` (the leave); `quests.lua` (`diffCrime`, `reset`).
- **What the player notices:** a guard stops them and they pay. The connection stalls in that moment and comes back by itself.
  The gold is gone, the stolen goods are gone, and the next guard stops them for the same bounty.
- **The same without a stall:** a page closed or reloaded within a second of paying.
- **Who:** everybody, alone or with friends. **Severity:** high for the one it hits, uncommon. Not looked for in the live log.
- **Root cause:**
  - The server lowers a bounty only out of a conversation or an arrest. It knew of those in the session alone. The page that
    came back said "paid", the new session knew of no conversation, refused it and handed the bounty back.
  - The page looked at its bounty once a second, and at its gold four times a second. A fine paid in the last second before the page gave
    the line up was never said.
- **Fix (OT3-2649):** a wanted character's last conversation or arrest is on their record. It admits one lowered bounty in the first
  minute of the next session, over a dropped line, a restart or a killed server. The page looks at the bounty ten times a
  second, and once more when it gives the line up.
- **Proof:** `deadfine1440.test.ts` on the wire: an arrest, a guard spoken to, a guard let go of just before; four of its five tests failed
  before (the fifth: nobody spoken to, still refused). Lua runner, "finding 1440". A killed server was only read. Not played.
- **Left:** up to a tenth of a second between the gold and the bounty.
- **Needs:** a server rebuild for the refusal, an engine rebake for the last second; either half helps alone.
