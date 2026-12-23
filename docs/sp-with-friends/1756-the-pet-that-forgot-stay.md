# 1756: a pet told to stay walked after its owner again at the next login

- **Where:** `server/src/core/worldstate.ts` (`followClaim`, `notePet`), `server/src/persist/cellstore.ts` (`owner.stays`).
- **What:** the pack rat and the rat Rerlas Mon sells answer "Stay" and "Come". Told to stay, they stood there only as long as the page
  lived. After a reload, a login, a second computer, or a walk away and back, the rat came along again with all it carried.
- **How to reproduce:** buy the pack rat, say "Stay", reload the page.
- **Who:** everybody with one of the two rats. The scrib has no such lines. **Severity:** medium.
- **Root cause:** these animals are born following the player: it stands in their record. A page that builds its copy anew reads that and
  reports it, and since [271](271-bought-pet-follow-claim-never-filed.md) the server takes the owner's claim on their own pet without a talk.
- **Fix:** the server writes down with the pet when it was told to stay. From then on only a talk with it takes it along. A claim without one
  is refused, no mark is made against the player, nothing is said to them, and the page takes the follow off its copy, so that a later "Come" is
  a change and is reported at once.
- **What counts as "Stay":** an end of the follow that comes out of a talk with the animal. Any other end leaves things as they were.
- **A talk that was cut** (the line died) may still bring a "Come" (finding 1442), unless "Stay" was said within the last two minutes: that
  was the same talk.
- **Left as it is:** whoever opens the talk within the first second after the copy was built has the record's report taken for "Come". Pets told
  to stay before this version are not known as such; they follow once more and have to be told again.
- **Seen on the way, not looked into:** a script that starts and ends a follow of an ordinary NPC (no private copy) between two looks of the
  page, one second, leaves the server with a claim whose end nobody says. No line or script of the game is known to do it; not searched for.
- **Proof:** `server/test/petstays1756.test.ts` on a real server: reload, restart of the server, a talk cut by the reload, "Come" at once
  (the first two fail before). A second computer is the same path as the reload. Not run with an engine.
- **Needs:** server. **Ticket:** OT3-2966.
