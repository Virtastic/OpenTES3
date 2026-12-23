# 1864: a second guard arrested a player who had just paid the first one

- **Where:** `server/src/net/connection.ts` (`PlayerArrest`).
- **What:** two guards saw the same crime. The player pays the first one, the window closes, and the second one opens his: "you do not have the 0 gold", with jail or a fight to
  choose from. Whoever answers wrongly in that moment sits a day in prison or has a real fight, for nothing.
- **Why:** the guards walk on the simulator. It hears of a paid fine from the server, and a guard who reaches the player before that word arrives is reported as an
  arrest. The server passed it on without a look at its own record, which said 0 already. The page takes every arrest for one (finding 015).
- **How likely:** low. The second guard must arrive in the moment between the payment and the simulator's hearing of it, and after the window has closed;
  while it is open the page keeps the first guard (finding 1305). A slow line or a busy simulator makes it longer. Nobody has reported it.
- **Who:** a player who paid one of two guards. **Severity:** low. **Live:** 8093645c passes it on as well, by its source.
- **Fix:** the bounty is the server's. It drops the arrest of somebody who owes nothing.
- **Proof:** `server/test/lawtown1864.test.ts` on the real server (failed before). Six older tests arrested characters without a bounty and now give them one.
- **Checked in the same test,** twenty characters round two guards, script classes on: bounty, arrest and pardon reach only the one they belong to. A page cannot give
  somebody else a crime, an arrest or a guard. A bounty is still there after a login and can be paid to a guard of another town.
- **Needs:** server rebuild only. **Ticket:** OT3-3099.
