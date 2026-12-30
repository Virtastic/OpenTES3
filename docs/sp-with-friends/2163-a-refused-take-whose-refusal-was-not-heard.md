# 2163: two reached for the same last piece, and the one who was too late kept it as well

- **What the player notices:** two friends take the same last piece out of a companion's pack or a merchant's shelf in the same moment, or the same thing off the ground with a window open. One is too late. If their
  line fails just then, they never read that it was gone, and have the thing all the same: there are two.
- **Who:** whoever shares a chest or a floor with others on a failing line. **Severity:** medium, rare.
- **Root cause, the same as 2168:** the page moves a thing first and moves it back when it is refused. A pack told in between is the pack with the refused move in it, and the server believed it, because it
  did not know whether the page had heard the refusal.
- **Mend:** `server/src/core/refusalheard.ts`. Each refusal of a take, a put or a drop gets a number the page already sends back with its pack (`SelfItemStates` `seq`, `statesSeen`). Until that number has come, a told
  pack is put right by what was refused, and the ids are marked as the server's, so a page that comes back takes their count from the record.
- **From the review (ot3-january):** they are marked at the refusal itself, not only with the next pack: a page whose line died before that kept what was not its own.
- **What a page may still say meanwhile:** another one of the same thing that it reports as gained is its own at once.
- **Left:** a gain the page does not report (none is known with today's page) of the same thing in the same moment is on the record only with the next change of the pack after the refusal was heard.
- **Proof:** `server/test/refusalheard2168.test.ts`. Not played. **Needs:** the server image. OT3-3290.
