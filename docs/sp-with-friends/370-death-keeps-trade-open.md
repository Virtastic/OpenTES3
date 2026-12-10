# 370: a death did not end an open trade (default config)

- **Where:** server, `server/src/server.ts` (onPlayerDeath, the Trades deps), `core/trade.ts`.
- **What:** with `[rules] downed = false` (the default), a player killed during a trade kept the
  trade open for the whole death wait (60 s, OT3-1076). The friend could still change the trade
  and accept it against the corpse. A dead player could also be asked to trade, and could accept.
  Only the downed machine (`onDown`, `[rules] downed = true`) ended a trade, and only it fed the
  Trades `downed` check.
- **Reproduce:** A and B open a trade, and A puts an item in it. An NPC kills A. B's card stays
  open, and B can still accept the trade.
- **Who:** any two friends who trade near a fight. **Severity:** medium (a trade completes
  with a corpse, and the dead player is left with a stale card).
- **Root cause:** the death path of the default mode had no trade hook. The death wait was not
  counted as down.
- **Fix:** a new death (`deathWait.onDeathReport` gives `'new'`) calls
  `trades.end(player, 'downed')`, which says "The trade ended: one of you went down." The Trades
  `downed` dep is now `isDowned(id) || deathWait.isWaiting(id)`, so a corpse cannot be asked to
  trade and cannot accept.
- **Proof:** `server/test/tradedeath.test.ts`. It failed before the fix and passes after. The
  `trade*`, `downed*`, deathwait and respawn tests also pass. Needs a peer (tier2) rebuild; no
  engine rebake. OT3-1749. Scenario: none (s1780-s1789 unused).
