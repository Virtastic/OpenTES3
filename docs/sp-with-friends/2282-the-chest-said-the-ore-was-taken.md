# 2282: after a login Maryn's chest wrote "I've taken all the ore" with the ore still in it

- **Where:** Raven Rock, Uryn Maren's house, for Carnius (CO_6a); `ColonyChestMaryn` and what a login sends (`sendFarContainers`).
- **What the player sees:** they have been in the house, so the ore is in the chest, and log out before taking it. After the login, at the first step into
  the house, the journal says that they have taken all the ore and should report back. It still lies in the chest.
- **Cause:** `ColonyChestMaryn` puts five raw ebony into its own chest once and writes CO_6a 20 when it counts none. Since finding
  [1390](1390-scripts-start-from-nothing-at-login.md) a new page knows from the login on that the ore was put in. What lies in the chest came with the
  state of the room, some frames after the script had asked. Finding [498](498-far-chest-count-after-relog.md) is the same for a chest in another room.
- **Who:** whoever logs in again between the first step into the house and taking the ore. Alone or with friends. **Severity:** low: the quest goes on, and the
  chest can still be emptied. New with the Christmas build: on the live build the chest got five more (1390).
- **Seen:** the retail script on the page's side against the real server, with script classes on and off: the entry is written while the ore is there. Not seen in
  the game. That the quest goes on is read from its script and stages.
- **Fix (January, from the unfinished ebc7b951c):** the login message of finding 498 names this chest too: the scan takes in a chest whose own script asks whether it
  is empty (over the three files only this one). The message now also says what a quest's script has laid into a chest: added to the character's
  own copy, or alone when nobody on the server has opened the chest yet, and then the page lays it over what the game files put there, once.
  Once per page, not per login: the page forgot at every reconnect what it had laid, and laid it again (since OT3-272 for every person and chest that nobody had opened). If the simulator did not answer the first opening, the doubled
  list became real for everybody. Found by the review of this mend. The page keeps the amounts, so what a friend's
  quest lays in or takes out while the line is down is corrected by the difference. It keeps what it really moved: five asked of a chest that holds two are two
  (what its own scripts take out it knows only as the number they asked for). One limit: the page goes on asking for the three that were not there, so three that a friend's quest lays in later do not appear, as the server's sum does not
  know how many there were. No script of the three games does that to a chest (looked through all of them: the one that takes more than there is and lays the same thing in again is `SadriFight`, with the arrows in her own pack). Not once the player has put something in or taken something out there; from then on the server has a list of its own for the chest.
- **Proof:** `server/test/chestcount2282.test.ts` (the game's own script on the page's side against the real server; opened before and never opened, script
  classes on and off) and the Lua runner, "finding 2282". Not played. **Needs:** engine image (client Lua) and peer image with its tables.
- Plane OT3-3399.
