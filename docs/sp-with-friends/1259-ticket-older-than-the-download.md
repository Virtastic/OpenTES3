# 1259: the login ticket ran out while the game downloaded

- **Where:** `net.lua` (`askPageForFreshTicket`, `net.tick`), `mwmp/luabindings.cpp` (`getLoginTicket`),
  `play/index.html` (`watchTicketRescue`).
- **What:** the ticket a player starts the game with lives 15 minutes. When the first download takes longer (roughly
  below 8 Mbit/s), or the wait in line for a full world does (finding 1258), the world refuses it and the page
  reloaded with a new one: the whole start a second time, and for a player in line the end of the waiting.
- **Seen** in Chromium with today's engine, a line of 40 Mbit/s and tickets of 45 s: refused at the first dial, a
  second page load. The game data was kept (184 MB "from this device"), and so was the chosen character.
- **Could it go round for ever?** Seen with tickets of 45 s and starts of about 50 s: three reloads, then the join
  failed (240 s, four starts). The limit is three reloads in ten minutes, so starts of more than ten minutes each would
  never reach it (a browser that keeps nothing of the download): read, not run.
- **Who:** slow lines on their first visit. Live, 12 days: no expired ticket, 79 s the longest from ticket to joining.
  **Severity:** medium.
- **Fix (OT3-2408):** before the first join nothing of a world is in memory, only the ticket is too old. The page puts
  a new one where the running game reads it, and the game dials with it: no reload. A new ticket refused as well is a
  real refusal and says so. After a join, the middle of character creation included, the page reloads as before. The
  life of a ticket is unchanged.
- **Proof:** Lua runner and `ticketinplace.test.ts` (failed before). In Chromium the page's half was seen: a
  new ticket for the running game and no second page load. The engine's half (reading it) needs the bake. Engine rebake (with the page).
