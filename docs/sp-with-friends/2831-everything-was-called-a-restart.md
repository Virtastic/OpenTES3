# 2831: maintenance and too many games from one address were called a restart

- **Where:** `play/index.html` (the screen while the connection is away, and the box when a join fails), `server/src/server.ts`.
- **What:** the client marks every passing refusal as "the server is restarting", and the page said that for all of them.
  1. Maintenance: whoever was inside when the staff closed the doors read "The server is restarting. Putting you back in…" for as long
     as it lasted. The operator's page promises "the message is shown instead"; it was sent and thrown away. Who dialled for the first
     time in that moment got a box after a minute: "The server is restarting. Wait a minute, then reload."
  2. The ninth game from one internet address (`[limits] maxConnsPerIp`, 8: a school, a big household) read the same, and in the end
     "The connection to the server was lost. Reload to try again", in a box without a Reload button. Reloading does not help there.
  3. A tab that had slept too long to read (BACKLOG) blamed the server for a moment.
- **How to reproduce:** stand in the world and switch on maintenance with a sentence; or open nine games from one address.
- **Severity:** medium: the player is told something untrue and waits, or reloads, for nothing.
- **Fix (OT3-3749):** "Closed for maintenance", the staff's own words, and that the player is let in when it opens again, which is so:
  the client goes on asking, before its first join too. Too many games: that, and what to do; the waiting game goes on by itself when one
  is closed (who was not in the world yet gets the box after 45 seconds and reloads). What stands on the screen follows what the server says last. Every box that says Reload has the button.
- **Works only as a pair:** the server marks maintenance (`maintenance: <words>`), the page knows the mark. An old page with the new
  server says "The world is recovering"; a new page with the old server says what it said before.
- **Proof:** `maintenance2831.test.ts`, `ticketinplace.test.ts`, `failurescreen.test.ts`: written, not run. Not played.
- **Ships with:** the server image and the page (engine image). After 1 January.
