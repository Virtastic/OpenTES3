# 2071: "unban" on the Accounts page said it worked, and the person stayed banned

- **Where:** `server/src/gateway/admin.ts` `action`, `server/src/core/admin.ts` `/unban`, `server/src/persist/banstore.ts` `unbanAccount`.
- **What:** a ban for good leaves two marks, a row in bans.db and `banned` on the account, and every sign-in reads both. The Accounts page's button took
  away only the row. The page still said "banned", the person was still refused, and a second press answered "was not banned". After a restart of the
  world `/unban` said the same, because it looked for the row first: no button was left that could let the person in.
- **Also:** a ban with an end did not show on the Accounts page at all; and `/ban` takes the name people see, while `/unban` took only the account's name.
- **How to reproduce:** ban somebody without a span, unban them on the Accounts page, let them sign in.
- **Who:** anybody banned by mistake or let off. **Severity:** high. The version on the live server has the same lines; there, lift a ban on the
  Players page (Bans, Unban) and never on the Accounts page.
- **Fix (OT3-3164, server):** one function, `liftAccountBan`, for both pages. It takes both marks, whichever is left, and takes the account's name or the
  name people see. Bans with an end show on the Accounts page.
- **Proof:** `server/test/unban2071.test.ts`, front door and world as on the live server, with a real sign-in after each step. It also shows that a ban
  holds over a new sign-in and over a restart.
