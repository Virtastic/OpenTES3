# 2666: behind an open menu the server raises a spriggan before her script has read the death, and the death does not count

- **Where:** `server/src/core/leftdead.ts` (the 15 seconds of finding 1464).
- **What:** the four spriggans of Raven Rock's grove die three times (CO_10), the innocent of the Rite of the Wolf Giver twice. Where the
  script has not raised them, the server gives the order itself after 15 seconds. That was made for characters who had played there with
  script classes off. But the scripts do nothing while a menu is open on the page: whoever opens the pack at the moment she falls, and
  leaves it open for 15 seconds, sees her raised by the server first. The rise takes the unread death away, so the script counts one
  death too few.
- **Reproduce:** CO_10 at 10 or 20, fell a spriggan of the grove, open the pack at once and leave it open for 20 seconds.
- **Who is affected:** anybody who does that, alone or with friends. **Severity:** low. She has to be felled once more; nothing is lost
  for good. The server's one late rise for that visit is used up as well. Live has it.
- **Fix (OT3-3636):** the 15 seconds do not run while the page says that a window is open; they start when it is closed. The script then
  reads the death within a frame and raises her itself after a second. The same signal as in finding 2663.
- **Left as it is:** a friend in the party who has a menu open while the leader has none: on an engine without OT3-3612 their page loses
  the death; with it the page keeps it (by reading).
- **Proof:** one test in `server/test/leftdead1464.test.ts`: dead behind the open window, up again once it is closed. Written, not run.
  Not played.
- **Needs:** a server rebuild.
