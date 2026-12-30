# 2690: Helseth's assassins never come for whoever shuts a door that somebody else had left open

- **Where:** Tribunal's main quest, `TR_Assassins` 80 to 85, Barenziah's chambers. Retail scripts `bardoor1Script` and `bardoor2Script` on the two inner doors, `barAssScript` on the place behind the screens.
- **What:** the king asks the player to shut the doors of the anteroom and to hide. The scene does not begin while a door counts as open. The two door scripts do not look at the door. They count their player's
  clicks: the first is "open", the second "shut".
- **In the original:** nobody else touches the doors, so the count is right.
- **Here:** a door's position is everybody's, and the server keeps it for good. Whoever finds a door open and shuts it has clicked once. For the script it is open now, and the assassins come on no night.
- **How often:** probably for most players after the first. The assassins come in through the first of the two doors, and the simulator opens it on their way. Nobody shuts it after the fight.
  A friend who shuts or opens a door while you wait does the same.
- **Who:** everybody on this quest, alone or with friends. **Severity:** high for the quest, but it can be undone in play: one more click on that door, and they come although it is open. The live game has it.
- **Fix:** `openmw/files/data/scripts/mp/quests.lua`, `countClickDoors`: twice a second the page sets both counts to the door as it stands, when it is not swinging. Whoever is waiting there already is helped too.
- **What changes for players:** whoever finds a door open and never touches it gets the scene today. With the mend they must shut it first, as the king asked. The same if somebody else's assassins open the first
  door while you wait: shut it, and yours come.
- **All others looked at:** every script on a door in the three files. Only these two keep such a count.
- **Proof:** read, from the retail scripts, the pages' and the server's door code. A second reader found the same cause. Lua runner, "finding 2690": written, not run. Scenario s2453 (two pages): written. **Not played:** to be seen are the first assassin at the door, and the second player's night.
- **Needs:** engine image (Lua). OT3-3691.
