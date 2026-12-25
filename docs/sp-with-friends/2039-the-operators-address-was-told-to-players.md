# 2039: whoever was kicked, muted, moved or given something back was told the operator's sign-in name

- **Where:** `server/src/core/admin.ts` (every `actor.name` in a text for a player), `core/restart.ts` `cancel`, `net/connection.ts` (the name of an
  account without a handle).
- **What:** at the dashboard `actor.name` is the name the operator signs in with, which is an e-mail address. A kick without a reason read "kicked by
  <address>", a mute "muted by <address>", and so did a journal set, an item given back, a move, a new handle, a restored character. A cancelled restart
  told the address to **everybody in the world**. The test counted 27 such messages in one round of all commands.
- **The other way round:** an account that has no handle yet was shown to the others by its sign-in name, address and all. Accounts from Google and
  Discord are named "Outlander-..." and the page asks for a handle first, so only an account made at the desk with an address could be hit.
- **Who:** the operator, and every player told. **Severity:** high (private data). The version on the live server has the same lines.
- **Fix (OT3-3163, server):** what a player reads says "The server"; a kick without a reason says only that the server ended the session; a mute without
  one says that no reason was given. The name stays in the audit, the log and the operator's own answer. An address is never a public name: such an account
  is called "Outlander-" and six signs.
- **Proof:** `server/test/staffname2039.test.ts`: fifteen players, every command of the table and every button through the front door, and every frame the
  players receive searched for the address. A command or a button added later must be added there, or the test fails. Red before (27 of 697 frames), green now.
  Such an account can be befriended and blocked by the name that is shown (the test asks for a friend by it).
- **Left:** a reason the operator types is shown to the player as typed.
