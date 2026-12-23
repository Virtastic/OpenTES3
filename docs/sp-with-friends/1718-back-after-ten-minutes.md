# 1718: back after ten minutes, the page gave up on the sign-in while the network was still waking up

- **Where:** `play/index.html`: `watchTicketRescue`, `rebootIntoWorld`, the watcher of the Failed state, the hold of the
  reconnect screen.
- **What:** the server keeps the way back open for 5 minutes (`[login] resumeWindowSec`). Whoever is away for longer (a
  closed laptop, a long tunnel), or whose world crashed, comes back with a new ticket that the page fetches. On that way
  1. the page asked three times, but the game waits 10 s for it. A server or a line that was slower ended in "Your
     sign-in was not accepted, or it ran out while the game loaded", which nobody had said, with the game stopped; a
     moment later the page could still get its ticket and reload under the message;
  2. a line that was still down used up the three tries in 3 s: "Could not change world. The server did not give this
     session a seat in the new world";
  3. the same words for a sign-in that really had ended, then the message of 1 on top of it;
  4. the screen said "Changing world. Getting you a seat…" to somebody who had only opened the lid;
  5. "too many requests" counted as a refusal.
- **How to reproduce:** close the laptop for more than 5 minutes and open it on a slow or late network; or restart a
  crashed world with the gateway slow.
- **Who:** anybody who is away for longer than 5 minutes with the game open. **Severity:** medium (the character is
  safe; the words are wrong and the way back takes another click and another load).
- **Root cause:** two limits that did not know of each other, and words from the time there were several worlds.
- **Fix (OT3-2921):** the page fetches the ticket first: asks every 2 to 4 s for up to 60 s (30 s before the first join),
  and only a refusal ends that. Meanwhile the game's own limit neither shows its message nor gives the controls back;
  the screen stays "Reconnecting. Putting you back in the world…". A sign-in that ended says "Your session has ended"
  with "Sign in". No answer in all that time: "The server did not answer", with Reload.
- **Proof:** `ticketinplace.test.ts` (both new tests fail on the old page). In Chromium with a stand-in server and
  the page without its engine: three 502, then a ticket: "Reconnecting" throughout, then the new page; a refusal: "Your
  session has ended", Sign in, the sign-in page. Not run with the engine.
- **Ships with:** the page (engine image). The live build 8093645c has it.
