# 2038: the ban button on the Players page never banned anybody

- **Where:** `server/web/app.js` `pageConsole`, the button "ban" beside a player's name.
- **What:** the page sent who, and no reason. `/ban` refuses a ban without a reason, so the operator got a red line with the command's usage and the
  player went on. The same command typed under "Anything else" worked.
- **How to reproduce:** Players, ban, confirm.
- **Who:** the operator, with somebody who has to go at once. **Severity:** high. The version on the live server has the same lines; there, type
  `ban <name> 1d <reason>` under "Anything else".
- **Fix (OT3-3162, page):** the dialog asks for how long (an hour, a day, seven days, for good; a day is set) and why. It cannot be sent without a
  reason, and says that the player reads it.
- **Proof:** `server/test/banbutton2038.test.ts` presses what the dialog builds, for each of the four, through the front door; the player is sent away
  with the reason.
