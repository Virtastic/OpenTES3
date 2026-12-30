# 3863: in a fight with one guard, a second one's window tied the outlaw's hands

- **Where:** `openmw/apps/openmw/mwmechanics/actors.cpp` (`updateCrimePursuit`), `mwmp/arrestprompt.hpp`.
- **What the player sees:** with 5,000 gold or more on their head a guard has only his death warrant to say, and attacks. Another guard who notices them later runs up, and his window opens
  over the fight. Until it is closed nobody draws a bow, blocks or walks away, and the first guard goes on striking.
- **Who:** an outlaw with a price of 5,000 to 9,999 and two guards who do not see them at the same moment. **Severity:** medium: it can cost a life.
- **How it was found:** s2481 part 278603 (28 December): the shot after the lost line never left the bow; the picture shows the warrant open, the health falling behind it.
- **Cause:** the original stops the game in a window, so nothing is lost there. Guards already on their way join when the first one attacks (`startCombat`); one who sees the outlaw only
  afterwards began an arrest of his own.
- **Fix:** a guard who sees a player of that price fighting another guard joins the fight, as he does from 10,000 on, and opens no window. The first guard still says his line. Below 5,000 every
  guard still makes his offer (a fine, jail), and single player is as it was.
- **Proof:** `server/test/arrestprompt.test.ts` "finding 3863". s2481 part 278603 has to pass on the final build. The server's simulator only.
- **Ticket:** OT3-3863.
