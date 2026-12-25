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
- **Open, for January:** the login message of finding 498 would have to name this chest too, and with it what a quest's script has laid into it. That
  message goes to everybody at every login, so it is not touched two days before a release. Both halves lie on the branch `ot3-fan-mp-maryn2282`: the table's half
  has run and is not enough alone, the server's half has not run yet. Known limit: a chest that nobody on the server has opened yet would stay as it is.
- Plane OT3-3399.
